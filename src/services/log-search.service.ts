
import { Injectable } from '@nestjs/common';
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
  constructor(
    private readonly logReaderService: LogReaderService,
    private readonly logParserService: LogParserService,
    private readonly cacheService: CacheService,
  ) {}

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

    const services: ServiceType[] = [
      'inbound-service',
      'processor-service',
      'callback-service',
      'outbound-service',
    ];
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
            connector: log.connector,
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
        : lastEvent?.service === 'outbound-service'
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
    if (lower.includes('incoming request received')) return 'request_received';
    if (lower.includes('sent message to kafka')) return 'queued_to_kafka';
    if (lower.includes('processing')) return 'processing';
    if (lower.includes('callback')) return 'callback';
    if (lower.includes('sent')) return 'sent';
    if (lower.includes('error')) return 'error';
    if (lower.includes('fail')) return 'failed';
    return 'unknown';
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

        if (entry.message.includes('incoming request received')) {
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
      throw new Error('Could not determine service type from query. Please specify the service explicitly (inbound-service, processor-service, callback-service, outbound-service) or include service context in your query (e.g., "errors in processor", "delivered in callback")');
    }

    // Get log files in range
    const logFiles = await this.logReaderService.getLogFilesInRange(
      startDate,
      endDate,
      service,
    );

    // Extract phone number from query if not provided
    const phoneNumber = params.phoneNumber || this.extractPhoneNumber(params.query);

    // Extract template name from query
    const templateName = this.extractTemplateName(params.query);

    // Build filter from params
    const filter = {
      logLevel: params.logLevel || queryInfo.logLevel,
      phoneNumber: phoneNumber,
      connector: params.connector,
      messagePattern: this.extractSearchPattern(params.query),
      templateName: templateName,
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

        // Connector/CRM filter - case insensitive
        if (filter.connector) {
          const entryConnector = (entry.connector || '').toLowerCase();
          const filterConnector = filter.connector.toLowerCase();
          if (entryConnector !== filterConnector) {
            continue;
          }
        }

        // Phone number search - case insensitive
        if (filter.phoneNumber) {
          const messageLower = entry.message.toLowerCase();
          const phoneNumberLower = filter.phoneNumber.toLowerCase();
          if (!messageLower.includes(phoneNumberLower)) {
            continue;
          }
        }

        // Template name filter - search for template namespace in message
        if (filter.templateName) {
          const messageLower = entry.message.toLowerCase();
          const templateNameLower = filter.templateName.toLowerCase();
          // Check for template name in various formats:
          // - "namespace=view_cart_whatsapp_2_aug2025"
          // - "template":{..."name":"view_cart_whatsapp_2_aug2025"
          // - just the template name itself
          if (!messageLower.includes(templateNameLower)) {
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

    // Extract phone number from query if not provided
    const phoneNumber = params.phoneNumber || this.extractPhoneNumber(params.query);

    // Extract template name from query
    const templateName = this.extractTemplateName(params.query);

    // Build filter from params
    const filter = {
      logLevel: params.logLevel || queryInfo.logLevel,
      phoneNumber: phoneNumber,
      connector: params.connector,
      messagePattern: this.extractSearchPattern(params.query),
      templateName: templateName,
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

        if (filter.connector) {
          const entryConnector = (entry.connector || '').toLowerCase();
          const filterConnector = filter.connector.toLowerCase();
          if (entryConnector !== filterConnector) {
            continue;
          }
        }

        // Phone number/WABA number filtering
        if (filter.phoneNumber) {
          const messageLower = entry.message.toLowerCase();
          const phoneNumberLower = filter.phoneNumber.toLowerCase();

          // Also try to extract WABA number from message
          const wabaNumber = this.logParserService.extractWabaNumber(entry.message);

          if (!messageLower.includes(phoneNumberLower) && wabaNumber !== filter.phoneNumber) {
            continue;
          }
        }

        // Template name filter
        if (filter.templateName) {
          const messageLower = entry.message.toLowerCase();
          const templateNameLower = filter.templateName.toLowerCase();
          if (!messageLower.includes(templateNameLower)) {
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
    const statusValueKeywords = ['delivered', 'failed', 'sent', 'read', 'undelivered'];
    const hasStatusValueKeyword = statusValueKeywords.some(keyword => lowerQuery.includes(keyword));

    // Aggregation keywords
    const aggregationKeywords = ['breakdown', 'distribution', 'summary'];
    const hasAggregationKeyword = aggregationKeywords.some(keyword => lowerQuery.includes(keyword));

    // Pattern matching for status-focused queries
    const hasStatusWord = lowerQuery.includes('status');
    const hasWabaOrPhoneNumber = lowerQuery.includes('waba') || lowerQuery.includes('phone');

    // Use aggregation if:
    // 1. Has count keyword + status-related keyword (e.g., "count delivered")
    // 2. Has aggregation keyword (e.g., "breakdown by status")
    // 3. Query pattern suggests counting (e.g., "delivered status", "status count")
    // 4. Query is asking about statuses for a WABA/phone number (common pattern)
    return (hasCountKeyword && (hasStatusWord || hasStatusValueKeyword)) ||
           hasAggregationKeyword ||
           (hasStatusWord && hasCountKeyword) ||
           (hasStatusWord && hasStatusValueKeyword && hasWabaOrPhoneNumber);
  }

  /**
   * ARCHITECTURE-AWARE SERVICE INFERENCE
   *
   * System Architecture (4 services in message flow):
   *
   * 1. INBOUND-SERVICE: Receives incoming messages from CRMs (CleverTap, Moengage, Leadsquared, Webengage)
   *    - CRMs send WhatsApp messages they want to deliver to customers
   *    - Receives payload, validates, produces to Kafka
   *    - Keywords: "incoming", "received from CRM", "template request", "CRM sent", "received request"
   *
   * 2. PROCESSOR-SERVICE: Transforms CRM payload to Meta WhatsApp API format
   *    - Consumes from Kafka
   *    - Transforms payload to Meta format
   *    - Sends to Meta's WhatsApp API
   *    - Keywords: "processing", "transform", "kafka consume", "sending to meta", "meta api"
   *
   * 3. CALLBACK-SERVICE: Receives webhook callbacks from Meta
   *    - Meta sends status updates: sent, delivered, read, failed
   *    - Meta sends user interactions: text replies, images, videos, etc.
   *    - Receives callback, produces to Kafka
   *    - Keywords: "delivered", "failed", "sent", "read", "status", "callback", "waba", "user reply"
   *
   * 4. OUTBOUND-SERVICE: Sends callbacks back to CRMs
   *    - Consumes callbacks from Kafka
   *    - Transforms to CRM-specific format
   *    - Sends to CRM endpoints
   *    - Keywords: "outbound", "sending to CRM", "CRM callback", "notifying CRM"
   */
  private extractQueryInfo(query: string): { service?: string; logLevel?: string } {
    const lowerQuery = query.toLowerCase();

    // Check for both old and new service names for backward compatibility
    const serviceMap = {
      'inbound': 'inbound-service',
      'incoming': 'inbound-service',
      'processor': 'processor-service',
      'callback': 'callback-service',
      'outbound': 'outbound-service'
    };

    let service: string | undefined;

    // First check explicit service names
    for (const [key, value] of Object.entries(serviceMap)) {
      if (lowerQuery.includes(key)) {
        service = value;
        break;
      }
    }

    // If no service found, infer from workflow context
    if (!service) {
      // CALLBACK-SERVICE: Status updates and user interactions from Meta
      // Most common queries: status counts, delivery reports, user replies
      if (lowerQuery.includes('delivered') || lowerQuery.includes('failed') ||
          lowerQuery.includes('status') || lowerQuery.includes('waba') ||
          lowerQuery.includes('callback') || lowerQuery.includes('sent') ||
          lowerQuery.includes('read') || lowerQuery.includes('user reply') ||
          lowerQuery.includes('user sent') || lowerQuery.includes('received from meta')) {
        service = 'callback-service';
      }
      // PROCESSOR-SERVICE: Message transformation and Meta API interaction
      else if (lowerQuery.includes('processing') || lowerQuery.includes('transform') ||
               lowerQuery.includes('kafka consume') || lowerQuery.includes('sending to meta') ||
               lowerQuery.includes('meta api')) {
        service = 'processor-service';
      }
      // OUTBOUND-SERVICE: Sending callbacks to CRMs
      else if (lowerQuery.includes('outbound') || lowerQuery.includes('sending to crm') ||
               lowerQuery.includes('crm callback') || lowerQuery.includes('notifying crm')) {
        service = 'outbound-service';
      }
      // INBOUND-SERVICE: Receiving requests from CRMs
      // Template-related queries typically start here
      else if (lowerQuery.includes('received') || lowerQuery.includes('request') ||
               lowerQuery.includes('incoming') || lowerQuery.includes('template') ||
               lowerQuery.includes('from crm') || lowerQuery.includes('crm sent')) {
        service = 'inbound-service';
      }
    }

    const levels = ['error', 'warn', 'info', 'debug'];
    const logLevel = levels.find(l => lowerQuery.includes(l));

    return { service, logLevel };
  }

  /**
   * Extract phone/WABA number from query
   * Looks for patterns like: 919116006453, 91-9116006453, +919116006453
   */
  private extractPhoneNumber(query: string): string | undefined {
    // Remove common separators and extract digits
    const cleaned = query.replace(/[\s\-+]/g, '');

    // Look for 10-15 digit phone numbers
    const phoneMatch = cleaned.match(/(\d{10,15})/);
    if (phoneMatch) {
      return phoneMatch[1];
    }

    return undefined;
  }

  /**
   * Extract template name from query
   * Template names follow patterns like: view_cart_whatsapp_2_aug2025
   */
  private extractTemplateName(query: string): string | undefined {
    // Look for template name patterns (usually snake_case with alphanumeric and underscores)
    const templateMatch = query.match(/template[:\s]+([a-z0-9_]+)/i);
    if (templateMatch) {
      return templateMatch[1];
    }

    // Look for standalone template-like patterns (e.g., view_cart_whatsapp_2_aug2025)
    const standaloneMatch = query.match(/\b([a-z]+_[a-z0-9_]{5,})\b/i);
    if (standaloneMatch) {
      return standaloneMatch[1];
    }

    return undefined;
  }

  private extractSearchPattern(query: string): string {
    // Remove common words, service/level keywords, dates, and prepositions
    const stopWords = ['show', 'get', 'find', 'search', 'logs', 'log', 'for', 'in', 'with', 'the',
                       'incoming', 'inbound', 'processor', 'callback', 'outbound', 'service',
                       'error', 'errors', 'warn', 'warning', 'info', 'debug',
                       'on', 'at', 'from', 'to', 'of', 'a', 'an', 'and', 'or',
                       'status', 'count', 'number', 'tell', 'me', 'this', 'that', 'waba',
                       'template', 'name', 'by'];

    const words = query.toLowerCase().split(/\s+/);
    const pattern = words
      .filter(w => {
        // Remove stopwords
        if (stopWords.includes(w)) return false;
        // Remove dates (YYYY-MM-DD format)
        if (/^\d{4}-\d{2}-\d{2}$/.test(w)) return false;
        // Remove service names with hyphens
        if (w.includes('-service')) return false;
        // Remove phone numbers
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
