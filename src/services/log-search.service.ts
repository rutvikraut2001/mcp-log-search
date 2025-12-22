
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LogReaderService } from './log-reader.service';
import { LogParserService } from './log-parser.service';
import { CacheService } from './cache.service';
import {
  ParsedLogEntry,
  ServiceType,
  DateRange,
  SearchResult,
  SearchParams,
} from '../types/log.types';

@Injectable()
export class LogSearchService {
  // Default services - users can customize based on their microservices architecture
  private readonly defaultServices: string[] = [
    'api-gateway',
    'auth-service',
    'user-service',
    'notification-service',
  ];

  constructor(
    private readonly logReaderService: LogReaderService,
    private readonly logParserService: LogParserService,
    private readonly cacheService: CacheService,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Get the list of services to search across
   * Can be configured via SERVICES environment variable (comma-separated)
   */
  private getServices(): string[] {
    const configuredServices = this.configService.get<string>('SERVICES');
    if (configuredServices) {
      return configuredServices.split(',').map(s => s.trim());
    }
    return this.defaultServices;
  }

  async trackRequestJourney(
    requestId: string,
    startDateStr?: string,
  ): Promise<{
    requestId: string;
    journey: Array<{
      service: string;
      timestamp: string;
      event: string;
      details: any;
    }>;
    duration: number;
    status: 'completed' | 'in_progress' | 'failed';
  }> {
    const startDate = startDateStr
      ? new Date(startDateStr)
      : new Date(Date.now() - 24 * 60 * 60 * 1000);
    const endDate = new Date();

    const services = this.getServices();
    const journey: any[] = [];

    for (const service of services) {
      const logs = await this.searchByRequestId(requestId, service, {
        start: startDate,
        end: endDate,
      });

      logs.forEach((log) => {
        journey.push({
          service,
          timestamp: log.timestamp,
          event: this.extractEventType(log.message),
          details: {
            level: log.level,
            source: log.source,
            message: log.message.substring(0, 200),
          },
        });
      });
    }

    journey.sort(
      (a, b) =>
        new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
    );

    const duration =
      journey.length > 1
        ? new Date(journey[journey.length - 1].timestamp).getTime() -
          new Date(journey[0].timestamp).getTime()
        : 0;

    const lastEvent = journey[journey.length - 1];
    const status =
      lastEvent?.event.includes('error') || lastEvent?.event.includes('fail')
        ? 'failed'
        : journey.length > 0
        ? 'completed'
        : 'in_progress';

    return {
      requestId,
      journey,
      duration,
      status,
    };
  }

  private extractEventType(message: string): string {
    const lower = message.toLowerCase();
    if (lower.includes('request received') || lower.includes('incoming')) return 'request_received';
    if (lower.includes('queued') || lower.includes('kafka') || lower.includes('queue')) return 'queued';
    if (lower.includes('processing')) return 'processing';
    if (lower.includes('completed') || lower.includes('success')) return 'completed';
    if (lower.includes('sent') || lower.includes('delivered')) return 'sent';
    if (lower.includes('error')) return 'error';
    if (lower.includes('fail')) return 'failed';
    if (lower.includes('response')) return 'response';
    return 'event';
  }

  async getHourlyStats(
    dateStr: string,
    service: string,
  ): Promise<{
    date: string;
    service: string;
    hourlyBreakdown: Array<{
      hour: number;
      totalLogs: number;
      errors: number;
      requests: number;
      avgProcessingTime?: number;
    }>;
  }> {
    const date = new Date(dateStr);
    const logFiles = await this.logReaderService.getLogFilesInRange(
      date,
      date,
      service as ServiceType,
    );

    const hourlyData = new Map<
      number,
      {
        totalLogs: number;
        errors: number;
        requests: number;
        processingTimes: number[];
      }
    >();

    for (let hour = 0; hour < 24; hour++) {
      hourlyData.set(hour, {
        totalLogs: 0,
        errors: 0,
        requests: 0,
        processingTimes: [],
      });
    }

    for (const logFile of logFiles) {
      for await (const line of this.logReaderService.streamGzippedLog(
        logFile,
      )) {
        const entry = this.logParserService.parseLogLine(line);
        if (!entry) continue;

        const timestamp = new Date(entry.timestamp);
        const hour = timestamp.getHours();
        const data = hourlyData.get(hour)!;

        data.totalLogs++;

        if (entry.level === 'ERROR') {
          data.errors++;
        }

        if (entry.message.includes('request received') || entry.message.includes('incoming')) {
          data.requests++;
        }

        const timeMatch = entry.message.match(/(\d+)ms/);
        if (timeMatch) {
          data.processingTimes.push(parseInt(timeMatch[1]));
        }
      }
    }

    const hourlyBreakdown = Array.from(hourlyData.entries()).map(
      ([hour, data]) => ({
        hour,
        totalLogs: data.totalLogs,
        errors: data.errors,
        requests: data.requests,
        avgProcessingTime:
          data.processingTimes.length > 0
            ? data.processingTimes.reduce((a, b) => a + b, 0) /
              data.processingTimes.length
            : undefined,
      }),
    );

    return {
      date: dateStr,
      service,
      hourlyBreakdown,
    };
  }

  async searchLogs(params: SearchParams): Promise<SearchResult> {
    const cached = this.cacheService.get<SearchResult>(params);
    if (cached) {
      return cached;
    }

    // Check if this is an aggregation query
    const isAggregationQuery = this.shouldUseAggregation(params.query);

    const result = isAggregationQuery
      ? await this.performSearchWithAggregation(params)
      : await this.performSearch(params);

    this.cacheService.set(params, result, 300);

    return result;
  }

  private async performSearch(params: SearchParams): Promise<SearchResult> {
    const startTime = Date.now();
    const results: ParsedLogEntry[] = [];

    // Set default limit to 10 if not specified, cap at maximum of 100
    const requestedLimit = params.limit || 10;
    const limit = Math.min(requestedLimit, 100);

    // Parse dates
    const startDate = params.startDate
      ? new Date(params.startDate)
      : new Date(Date.now() - 24 * 60 * 60 * 1000); // Default: last 24 hours

    const endDate = params.endDate
      ? new Date(params.endDate)
      : params.startDate
      ? new Date(params.startDate) // If startDate provided but no endDate, search only that day
      : new Date(); // If neither provided, search up to today

    // Get service from query or use provided service
    const queryInfo = this.extractQueryInfo(params.query);
    const service = (params.service || queryInfo.service) as ServiceType;

    console.error(`[DEBUG] Service detection: params.service="${params.service}", inferred="${queryInfo.service}", final="${service}"`);

    if (!service) {
      throw new Error('Could not determine service type from query. Please specify the service explicitly or include service context in your query (e.g., "errors in api-gateway", "auth-service logs")');
    }

    // Get log files in range
    const logFiles = await this.logReaderService.getLogFilesInRange(
      startDate,
      endDate,
      service,
    );

    // Extract identifier from query if not provided
    const identifier = params.identifier || this.extractIdentifier(params.query);

    // Extract keyword from query
    const keyword = this.extractKeyword(params.query);

    // Build filter from params
    const filter = {
      logLevel: params.logLevel || queryInfo.logLevel,
      identifier: identifier,
      source: params.source,
      messagePattern: this.extractSearchPattern(params.query),
      keyword: keyword,
    };

    // Debug logging
    console.error(`[DEBUG] Search filter:`, JSON.stringify(filter));
    console.error(`[DEBUG] Service: ${service}, Log files: ${logFiles.length}, Limit: ${limit}`);

    // Add max lines to prevent timeout on huge files
    const MAX_LINES_TO_PROCESS = 500000; // Stop after 500k lines to prevent timeout
    let totalLinesProcessed = 0;

    // Search through logs
    for (const logFile of logFiles) {
      let fileLineCount = 0;

      for await (const line of this.logReaderService.streamGzippedLog(logFile)) {
        totalLinesProcessed++;
        fileLineCount++;

        // Timeout prevention: stop if we've processed too many lines
        if (totalLinesProcessed > MAX_LINES_TO_PROCESS) {
          console.error(`[DEBUG] Stopped after processing ${totalLinesProcessed} lines (timeout prevention)`);
          break;
        }

        // Progress logging every 50k lines
        if (totalLinesProcessed % 50000 === 0) {
          console.error(`[DEBUG] Processed ${totalLinesProcessed} lines, found ${results.length} matches`);
        }

        const entry = this.logParserService.parseLogLine(line);

        if (!entry) continue;

        // Apply filters
        if (filter.logLevel && entry.level !== filter.logLevel.toUpperCase()) {
          continue;
        }

        // Source filter - case insensitive
        if (filter.source) {
          const entrySource = (entry.source || '').toLowerCase();
          const filterSource = filter.source.toLowerCase();
          if (entrySource !== filterSource) {
            continue;
          }
        }

        // Identifier search - case insensitive
        if (filter.identifier) {
          const messageLower = entry.message.toLowerCase();
          const identifierLower = filter.identifier.toLowerCase();
          if (!messageLower.includes(identifierLower)) {
            continue;
          }
        }

        // Keyword filter - search for keyword in message
        if (filter.keyword) {
          const messageLower = entry.message.toLowerCase();
          const keywordLower = filter.keyword.toLowerCase();
          if (!messageLower.includes(keywordLower)) {
            continue;
          }
        }

        // Message pattern filter - split into keywords and check if ALL keywords appear
        if (filter.messagePattern && filter.messagePattern.length > 0) {
          const messageLower = entry.message.toLowerCase();
          const keywords = filter.messagePattern.split(/\s+/).filter(k => k.length > 0);

          // Check if ALL keywords appear in the message (not necessarily as exact phrase)
          const allKeywordsFound = keywords.every(keyword =>
            messageLower.includes(keyword)
          );

          if (!allKeywordsFound) {
            continue;
          }
        }

        results.push(entry);

        // Apply limit - stop early to avoid processing huge files
        if (results.length >= limit) {
          console.error(`[DEBUG] Reached limit of ${limit} results after ${totalLinesProcessed} lines`);
          break;
        }
      }

      if (results.length >= limit || totalLinesProcessed > MAX_LINES_TO_PROCESS) {
        break;
      }
    }

    const executionTimeMs = Date.now() - startTime;
    const hitLineLimit = totalLinesProcessed > MAX_LINES_TO_PROCESS;

    console.error(`[DEBUG] Search complete: Found ${results.length} results in ${executionTimeMs}ms (processed ${totalLinesProcessed} lines)`);

    return {
      query: params.query,
      filter: JSON.stringify(filter),
      totalMatches: results.length,
      results: results,
      filesSearched: logFiles.length,
      executionTimeMs,
      limitApplied: limit,
      limitCapped: requestedLimit > 100,
      linesProcessed: totalLinesProcessed,
      hitLineLimit: hitLineLimit,
    };
  }

  /**
   * Perform search with aggregation (e.g., count by status)
   * Much more efficient than performSearch for counting operations
   */
  private async performSearchWithAggregation(params: SearchParams): Promise<SearchResult> {
    const startTime = Date.now();

    // Parse dates
    const startDate = params.startDate
      ? new Date(params.startDate)
      : new Date(Date.now() - 24 * 60 * 60 * 1000);

    const endDate = params.endDate
      ? new Date(params.endDate)
      : params.startDate
      ? new Date(params.startDate)
      : new Date();

    // Get service from query or use provided service
    const queryInfo = this.extractQueryInfo(params.query);
    const service = (params.service || queryInfo.service) as ServiceType;

    console.error(`[DEBUG] Aggregation - Service detection: params.service="${params.service}", inferred="${queryInfo.service}", final="${service}"`);

    if (!service) {
      throw new Error('Could not determine service type from query. Please specify the service explicitly');
    }

    // Get log files in range
    const logFiles = await this.logReaderService.getLogFilesInRange(
      startDate,
      endDate,
      service,
    );

    // Extract identifier from query if not provided
    const identifier = params.identifier || this.extractIdentifier(params.query);

    // Extract keyword from query
    const keyword = this.extractKeyword(params.query);

    // Build filter from params
    const filter = {
      logLevel: params.logLevel || queryInfo.logLevel,
      identifier: identifier,
      source: params.source,
      messagePattern: this.extractSearchPattern(params.query),
      keyword: keyword,
    };

    console.error(`[DEBUG] Aggregation filter:`, JSON.stringify(filter));
    console.error(`[DEBUG] Service: ${service}, Log files: ${logFiles.length}`);

    // Aggregation counters
    const statusCounts: Record<string, number> = {};
    let totalMatches = 0;
    let totalLinesProcessed = 0;
    const MAX_LINES_TO_PROCESS = 1000000; // Higher limit for aggregation since we're not storing results

    // Sample results to show (limit to 5 examples)
    const sampleResults: ParsedLogEntry[] = [];
    const SAMPLE_LIMIT = 5;

    // Search through logs and aggregate
    for (const logFile of logFiles) {
      for await (const line of this.logReaderService.streamGzippedLog(logFile)) {
        totalLinesProcessed++;

        if (totalLinesProcessed > MAX_LINES_TO_PROCESS) {
          console.error(`[DEBUG] Stopped after processing ${totalLinesProcessed} lines (timeout prevention)`);
          break;
        }

        if (totalLinesProcessed % 100000 === 0) {
          console.error(`[DEBUG] Processed ${totalLinesProcessed} lines, found ${totalMatches} matches`);
        }

        const entry = this.logParserService.parseLogLine(line);
        if (!entry) continue;

        // Apply filters
        if (filter.logLevel && entry.level !== filter.logLevel.toUpperCase()) {
          continue;
        }

        if (filter.source) {
          const entrySource = (entry.source || '').toLowerCase();
          const filterSource = filter.source.toLowerCase();
          if (entrySource !== filterSource) {
            continue;
          }
        }

        // Identifier filtering
        if (filter.identifier) {
          const messageLower = entry.message.toLowerCase();
          const identifierLower = filter.identifier.toLowerCase();

          if (!messageLower.includes(identifierLower)) {
            continue;
          }
        }

        // Keyword filter
        if (filter.keyword) {
          const messageLower = entry.message.toLowerCase();
          const keywordLower = filter.keyword.toLowerCase();
          if (!messageLower.includes(keywordLower)) {
            continue;
          }
        }

        // Message pattern filter
        if (filter.messagePattern && filter.messagePattern.length > 0) {
          const messageLower = entry.message.toLowerCase();
          const keywords = filter.messagePattern.split(/\s+/).filter(k => k.length > 0);
          const allKeywordsFound = keywords.every(keyword =>
            messageLower.includes(keyword)
          );
          if (!allKeywordsFound) {
            continue;
          }
        }

        // Extract status from the message
        const status = this.logParserService.extractStatus(entry.message);

        if (status) {
          statusCounts[status] = (statusCounts[status] || 0) + 1;
          totalMatches++;

          // Collect sample results
          if (sampleResults.length < SAMPLE_LIMIT) {
            sampleResults.push(entry);
          }
        }
      }

      if (totalLinesProcessed > MAX_LINES_TO_PROCESS) {
        break;
      }
    }

    const executionTimeMs = Date.now() - startTime;

    console.error(`[DEBUG] Aggregation complete: Found ${totalMatches} matches with ${Object.keys(statusCounts).length} unique statuses in ${executionTimeMs}ms`);

    return {
      query: params.query,
      filter: JSON.stringify(filter),
      totalMatches,
      results: sampleResults,
      filesSearched: logFiles.length,
      executionTimeMs,
      linesProcessed: totalLinesProcessed,
      hitLineLimit: totalLinesProcessed > MAX_LINES_TO_PROCESS,
      aggregation: {
        field: 'status',
        counts: statusCounts,
      },
    };
  }

  /**
   * Determine if query should use aggregation (counting) instead of returning raw results
   */
  private shouldUseAggregation(query: string): boolean {
    const lowerQuery = query.toLowerCase();

    // Explicit count keywords
    const countKeywords = ['count', 'how many', 'number of', 'total'];
    const hasCountKeyword = countKeywords.some(keyword => lowerQuery.includes(keyword));

    // Status-related keywords (specific values that suggest counting by status)
    const statusValueKeywords = ['success', 'failed', 'pending', 'completed', 'error'];
    const hasStatusValueKeyword = statusValueKeywords.some(keyword => lowerQuery.includes(keyword));

    // Aggregation keywords
    const aggregationKeywords = ['breakdown', 'distribution', 'summary'];
    const hasAggregationKeyword = aggregationKeywords.some(keyword => lowerQuery.includes(keyword));

    // Pattern matching for status-focused queries
    const hasStatusWord = lowerQuery.includes('status');

    // Use aggregation if:
    // 1. Has count keyword + status-related keyword (e.g., "count success")
    // 2. Has aggregation keyword (e.g., "breakdown by status")
    // 3. Query pattern suggests counting (e.g., "status count")
    return (hasCountKeyword && (hasStatusWord || hasStatusValueKeyword)) ||
           hasAggregationKeyword ||
           (hasStatusWord && hasCountKeyword);
  }

  /**
   * SERVICE INFERENCE FROM QUERY
   *
   * This method extracts service names and log levels from natural language queries.
   * Users can customize the service list via the SERVICES environment variable.
   */
  private extractQueryInfo(query: string): { service?: string; logLevel?: string } {
    const lowerQuery = query.toLowerCase();

    // Get configured services
    const services = this.getServices();

    let service: string | undefined;

    // Check for explicit service names in the query
    for (const svc of services) {
      // Check for exact match or partial match (e.g., "api-gateway" or just "gateway")
      const serviceParts = svc.toLowerCase().split('-');
      if (lowerQuery.includes(svc.toLowerCase())) {
        service = svc;
        break;
      }
      // Also check for partial matches (e.g., "gateway" matches "api-gateway")
      for (const part of serviceParts) {
        if (part.length > 3 && lowerQuery.includes(part)) {
          service = svc;
          break;
        }
      }
      if (service) break;
    }

    // Common service keyword patterns
    if (!service) {
      const serviceKeywords: Record<string, string[]> = {
        'api-gateway': ['gateway', 'api', 'incoming', 'request'],
        'auth-service': ['auth', 'login', 'authentication', 'token', 'session'],
        'user-service': ['user', 'profile', 'account'],
        'notification-service': ['notification', 'notify', 'alert', 'email', 'sms'],
      };

      for (const [svc, keywords] of Object.entries(serviceKeywords)) {
        if (services.includes(svc)) {
          for (const keyword of keywords) {
            if (lowerQuery.includes(keyword)) {
              service = svc;
              break;
            }
          }
        }
        if (service) break;
      }
    }

    const levels = ['error', 'warn', 'info', 'debug'];
    const logLevel = levels.find(l => lowerQuery.includes(l));

    return { service, logLevel };
  }

  /**
   * Extract identifier from query (e.g., user ID, transaction ID, phone number)
   * Looks for patterns like: 123456789, user-123, txn-abc-123
   */
  private extractIdentifier(query: string): string | undefined {
    // Remove common separators and look for identifiers
    const cleaned = query.replace(/[\s\-+]/g, ' ');

    // Look for numeric identifiers (10+ digits - could be phone, ID, etc.)
    const numericMatch = cleaned.match(/\b(\d{10,15})\b/);
    if (numericMatch) {
      return numericMatch[1];
    }

    // Look for UUID-like patterns
    const uuidMatch = query.match(/\b([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\b/i);
    if (uuidMatch) {
      return uuidMatch[1];
    }

    // Look for ID patterns like "user-123" or "txn-abc123"
    const idMatch = query.match(/\b([a-z]+[-_][a-z0-9]+)\b/i);
    if (idMatch) {
      return idMatch[1];
    }

    return undefined;
  }

  /**
   * Extract keyword from query for filtering
   */
  private extractKeyword(query: string): string | undefined {
    // Look for keyword patterns like: keyword:value or "quoted phrase"
    const keywordMatch = query.match(/keyword[:\s]+([^\s,]+)/i);
    if (keywordMatch) {
      return keywordMatch[1];
    }

    // Look for quoted phrases
    const quotedMatch = query.match(/"([^"]+)"/);
    if (quotedMatch) {
      return quotedMatch[1];
    }

    return undefined;
  }

  private extractSearchPattern(query: string): string {
    // Get configured services for exclusion
    const services = this.getServices();
    const serviceWords = services.flatMap(s => s.toLowerCase().split('-'));

    // Remove common words, service/level keywords, dates, and prepositions
    const stopWords = ['show', 'get', 'find', 'search', 'logs', 'log', 'for', 'in', 'with', 'the',
                       'error', 'errors', 'warn', 'warning', 'info', 'debug',
                       'on', 'at', 'from', 'to', 'of', 'a', 'an', 'and', 'or',
                       'status', 'count', 'number', 'tell', 'me', 'this', 'that',
                       'service', 'name', 'by', ...serviceWords];

    const words = query.toLowerCase().split(/\s+/);
    const pattern = words
      .filter(w => {
        // Remove stopwords
        if (stopWords.includes(w)) return false;
        // Remove dates (YYYY-MM-DD format)
        if (/^\d{4}-\d{2}-\d{2}$/.test(w)) return false;
        // Remove service names with hyphens
        if (w.includes('-service')) return false;
        // Remove numeric identifiers
        if (/^\d{10,15}$/.test(w)) return false;
        return true;
      })
      .join(' ');

    return pattern.trim();
  }

  async searchByRequestId(
    requestId: string,
    service: ServiceType,
    dateRange: DateRange,
  ): Promise<ParsedLogEntry[]> {
    const logFiles = await this.logReaderService.getLogFilesInRange(
      dateRange.start,
      dateRange.end,
      service,
    );
    const results: ParsedLogEntry[] = [];
    for (const logFile of logFiles) {
      for await (const line of this.logReaderService.streamGzippedLog(
        logFile,
      )) {
        const entry = this.logParserService.parseLogLine(line);
        if (entry && entry.requestId === requestId) {
          results.push(entry);
        }
      }
    }
    return results;
  }

  async getLogSummary(args: { startDate: string; endDate: string; service: ServiceType; }): Promise<any> {
    const startDate = new Date(args.startDate);
    const endDate = new Date(args.endDate);
    const logFiles = await this.logReaderService.getLogFilesInRange(
      startDate,
      endDate,
      args.service,
    );

    let totalLogs = 0;
    const byLevel = {};

    for (const logFile of logFiles) {
      for await (const line of this.logReaderService.streamGzippedLog(logFile)) {
        const entry = this.logParserService.parseLogLine(line);
        if (!entry) continue;

        totalLogs++;
        byLevel[entry.level] = (byLevel[entry.level] || 0) + 1;
      }
    }

    return {
      totalLogs,
      byLevel,
    };
  }
}
