
import { Injectable } from '@nestjs/common';
import { ParsedLogEntry, LogFilter } from '../types/log.types';

@Injectable()
export class LogParserService {
  parseLogLine(line: string): ParsedLogEntry | null {
    try {
      if (!line || !line.trim()) {
        return null;
      }

      const parsed = JSON.parse(line);

      // Validate required fields
      if (!parsed.level || !parsed.message) {
        console.warn('Log entry missing required fields (level, message)');
        return null;
      }

      // Ensure timestamp exists
      if (!parsed.timestamp && !parsed['@timestamp']) {
        parsed.timestamp = new Date().toISOString();
      } else if (parsed['@timestamp'] && !parsed.timestamp) {
        parsed.timestamp = parsed['@timestamp'];
      }

      return parsed as ParsedLogEntry;
    } catch (error) {
      console.warn(`Failed to parse log line: ${error.message}`);
      return null;
    }
  }

  detectLogPattern(entry: ParsedLogEntry): string[] {
    const patterns: string[] = [];
    const message = entry.message.toLowerCase();

    // Generic patterns that can be customized
    if (message.includes('payment') || message.includes('transaction')) {
      patterns.push('payment');
    }
    if (message.includes('success')) {
      patterns.push('success');
    }
    if (message.includes('fail') || message.includes('error')) {
      patterns.push('failure');
    }
    if (message.includes('timeout')) {
      patterns.push('timeout');
    }
    if (message.includes('auth') || message.includes('login')) {
      patterns.push('authentication');
    }

    return patterns;
  }

  extractTransactionInfo(entry: ParsedLogEntry): {
    transactionId?: string;
    amount?: number;
    currency?: string;
    status?: string;
  } {
    const message = entry.message;

    return {
      transactionId: this.extractPattern(
        message,
        /transaction[_\s]?id[:\s]+([A-Za-z0-9-]+)/i,
      ),
      amount: this.extractAmount(message),
      currency:
        this.extractPattern(message, /currency[:\s]+([A-Z]{3})/i) || 'USD',
      status: this.extractPattern(message, /status[:\s]+(\w+)/i),
    };
  }

  matchesFilter(entry: ParsedLogEntry, filter: LogFilter): boolean {
    if (filter.level && entry.level !== filter.level) {
      return false;
    }
    if (filter.service && entry.service !== filter.service) {
      return false;
    }
    if (filter.source && entry.source !== filter.source) {
      return false;
    }
    if (filter.requestId && entry.requestId !== filter.requestId) {
      return false;
    }
    if (filter.keyword) {
      const hasKeyword = entry.message.toLowerCase().includes(filter.keyword.toLowerCase());
      if (!hasKeyword) {
        return false;
      }
    }

    return true;
  }

  /**
   * Extract status from log messages
   * Handles multiple formats:
   * - status=value
   * - "status":"value"
   * - status: value
   */
  extractStatus(message: string): string | undefined {
    // Try key=value format first: status=value
    let status = this.extractPattern(message, /status=([^,}\s]+)/);
    if (status) return status.trim();

    // Try escaped JSON format: \"status\":\"value\"
    status = this.extractPattern(message, /\\"status\\":\\"([^\\\"]+)\\"/);
    if (status) return status.trim();

    // Try standard JSON format: "status":"value"
    status = this.extractPattern(message, /"status"\s*:\s*"([^"]+)"/);
    if (status) return status.trim();

    // Try colon-separated format: status: value
    status = this.extractPattern(message, /status:\s*(\w+)/i);
    if (status) return status.trim();

    return undefined;
  }

  /**
   * Extract identifier from log messages
   * Handles format: [identifier: value] or identifier=value
   */
  extractIdentifier(message: string): string | undefined {
    // Try bracket format: [identifier: 123456789]
    let id = this.extractPattern(message, /\[(?:identifier|id|userId|accountId):\s*([^\]]+)\]/i);
    if (id) return id.trim();

    // Try key=value format
    id = this.extractPattern(message, /(?:identifier|userId|accountId)=([^,}\s]+)/i);
    if (id) return id.trim();

    // Try JSON format
    id = this.extractPattern(message, /"(?:identifier|userId|accountId)"\s*:\s*"?([^",}]+)"?/i);
    if (id) return id.trim();

    return undefined;
  }

  private extractComponents(message: string): string[] {
    const components: string[] = [];
    const componentMatch = message.match(/type=(\w+)/g);
    if (componentMatch) {
      componentMatch.forEach((match) => {
        const type = match.split('=')[1];
        components.push(type);
      });
    }
    return components;
  }

  private extractPattern(
    text: string,
    regex: RegExp,
  ): string | undefined {
    const match = text.match(regex);
    return match ? match[1] : undefined;
  }

  private extractAmount(text: string): number | undefined {
    const match = text.match(/(?:amount|price|total)[:\s]+[$€£]?(\d+(?:\.\d{2})?)/i);
    return match ? parseFloat(match[1]) : undefined;
  }
}
