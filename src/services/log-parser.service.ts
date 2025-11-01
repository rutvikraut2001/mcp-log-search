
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

    if (message.includes('payment')) {
      patterns.push('payment');
    }
    if (message.includes('transaction') && message.includes('success')) {
      patterns.push('payment_success');
    }
    if (message.includes('transaction') && message.includes('fail')) {
      patterns.push('payment_failed');
    }
    if (message.includes('refund')) {
      patterns.push('refund');
    }

    return patterns;
  }

  extractPaymentInfo(entry: ParsedLogEntry): {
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
        this.extractPattern(message, /currency[:\s]+([A-Z]{3})/i) || 'INR',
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
    if (filter.connector && entry.connector !== filter.connector) {
      return false;
    }
    if (filter.requestId && entry.requestId !== filter.requestId) {
      return false;
    }
    if (filter.templateName) {
      const hasTemplate = entry.message.includes(filter.templateName);
      if (!hasTemplate) {
        return false;
      }
    }

    if (filter.templateNamespace) {
      const hasNamespace = entry.message.includes(
        `namespace=${filter.templateNamespace}`,
      );
      if (!hasNamespace) {
        return false;
      }
    }

    return true;
  }

  extractTemplateInfo(entry: ParsedLogEntry): {
    namespace?: string;
    languageCode?: string;
    components?: string[];
  } {
    const message = entry.message;

    return {
      namespace: this.extractPattern(message, /namespace=([^,\s}]+)/),
      languageCode: this.extractPattern(message, /languageCode=([^,\s}]+)/),
      components: this.extractComponents(message),
    };
  }

  /**
   * Extract status from callback log messages
   * Handles multiple CRM formats:
   * - CleverTap: status=delivered
   * - Moengage: \"status\":\"delivered\"
   * - Others: "status":"delivered"
   */
  extractStatus(message: string): string | undefined {
    // Try CleverTap format first: status=value
    let status = this.extractPattern(message, /status=([^,}\s]+)/);
    if (status) return status.trim();

    // Try Moengage escaped JSON format: \"status\":\"value\"
    status = this.extractPattern(message, /\\"status\\":\\"([^\\\"]+)\\"/);
    if (status) return status.trim();

    // Try standard JSON format: "status":"value"
    status = this.extractPattern(message, /"status"\s*:\s*"([^"]+)"/);
    if (status) return status.trim();

    return undefined;
  }

  /**
   * Extract WABA number from log messages
   * Handles format: [wabaNumber: 123456789]
   */
  extractWabaNumber(message: string): string | undefined {
    const waba = this.extractPattern(message, /\[wabaNumber:\s*(\d{10,15})\]/);
    return waba;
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
    const match = text.match(/(?:amount|price|total)[:\s]+₹?(\d+(?:\.\d{2})?)/i);
    return match ? parseFloat(match[1]) : undefined;
  }
}
