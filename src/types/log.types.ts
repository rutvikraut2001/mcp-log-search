// src/types/log.types.ts

export interface RawLogEntry {
  level: string;
  message: string;
  logger_name?: string;
  thread_name?: string;
  source?: string;
  requestId?: string;
  service?: string;
  level_value?: number;
  '@timestamp'?: string;
  timestamp?: string;
  [key: string]: any;
}

export interface ParsedLogEntry {
  level: string;
  message: string;
  logger_name?: string;
  thread_name?: string;
  source?: string;
  requestId?: string;
  service?: string;
  timestamp: string;
  identifiers?: string[];
  raw?: string;
  patterns?: string[];
  [key: string]: any;
}

export interface LogFilter {
  startDate?: Date;
  endDate?: Date;
  service?: string;
  identifier?: string;
  logLevel?: string;
  messagePattern?: string;
  requestId?: string;
  source?: string;
  level?: string;
  keyword?: string;
}

export interface SearchParams {
  query: string;
  startDate?: string;
  endDate?: string;
  service?: string;
  identifier?: string;
  logLevel?: string;
  source?: string; // Source system name for filtering
  limit?: number;
}

export interface SearchResult {
  query: string;
  filter: string;
  totalMatches: number;
  results: ParsedLogEntry[];
  filesSearched: number;
  executionTimeMs: number;
  limitApplied?: number;
  limitCapped?: boolean;
  linesProcessed?: number;
  hitLineLimit?: boolean;
  // Aggregation fields
  aggregation?: {
    field: string;
    counts: Record<string, number>;
  };
}

export interface LogSummary {
  dateRange: string;
  service: string;
  totalLogs: number;
  byLevel: Record<string, number>;
  bySource: Record<string, number>;
  errorCount: number;
  uniqueIdentifiers: number;
  topErrors: Array<{ message: string; count: number }>;
  sampleRequests?: ParsedLogEntry[];
}

// Generic service type - users can customize based on their microservices
export type ServiceType = string;

export type LogLevel = 'INFO' | 'ERROR' | 'WARN' | 'DEBUG';

export interface DateRange {
  start: Date;
  end: Date;
}

export interface LogStats {
  totalEntries: number;
  errorCount: number;
  warnCount: number;
  infoCount: number;
  uniqueRequestIds: number;
  uniqueIdentifiers: number;
  averageEntriesPerHour: number;
}
