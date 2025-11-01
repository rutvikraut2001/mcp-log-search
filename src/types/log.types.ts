// src/types/log.types.ts

export interface RawLogEntry {
  level: string;
  message: string;
  logger_name?: string;
  thread_name?: string;
  connector?: string;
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
  connector?: string;
  requestId?: string;
  service?: string;
  timestamp: string;
  phoneNumbers?: string[];
  raw?: string;
  patterns?: string[];
  [key: string]: any;
}

export interface LogFilter {
  startDate?: Date;
  endDate?: Date;
  service?: string;
  phoneNumber?: string;
  logLevel?: string;
  messagePattern?: string;
  requestId?: string;
  connector?: string;
  level?: string;
  templateName?: string;
  templateNamespace?: string;
}

export interface SearchParams {
  query: string;
  startDate?: string;
  endDate?: string;
  service?: string;
  phoneNumber?: string;
  logLevel?: string;
  connector?: string; // CRM name: clevertap, moengage, leadsquared, webengage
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
  byConnector: Record<string, number>;
  errorCount: number;
  uniquePhoneNumbers: number;
  topErrors: Array<{ message: string; count: number }>;
  sampleRequests?: ParsedLogEntry[];
}

export type ServiceType = 'inbound-service' | 'processor-service' | 'callback-service' | 'outbound-service';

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
  uniquePhoneNumbers: number;
  averageEntriesPerHour: number;
}