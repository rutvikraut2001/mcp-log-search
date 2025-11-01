
import { Injectable } from '@nestjs/common';
import { ParsedLogEntry } from '../types/log.types';
import * as fs from 'fs';

@Injectable()
export class LogExportService {
  async exportToCSV(
    logs: ParsedLogEntry[],
    outputPath: string,
  ): Promise<void> {
    const headers = [
      'Timestamp',
      'Level',
      'Service',
      'Connector',
      'RequestID',
      'Message',
      'PhoneNumbers',
    ];

    const csvLines = [headers.join(',')];

    logs.forEach((log) => {
      const row = [
        log.timestamp,
        log.level,
        log.service || '',
        log.connector || '',
        log.requestId || '',
        this.escapeCsvValue(log.message),
        (log.phoneNumbers || []).join(';'),
      ];
      csvLines.push(row.join(','));
    });

    await fs.promises.writeFile(outputPath, csvLines.join('\n'));
  }

  async exportToJSON(
    logs: ParsedLogEntry[],
    outputPath: string,
  ): Promise<void> {
    const data = {
      exportDate: new Date().toISOString(),
      totalLogs: logs.length,
      logs: logs,
    };

    await fs.promises.writeFile(
      outputPath,
      JSON.stringify(data, null, 2),
    );
  }

  private escapeCsvValue(value: string): string {
    if (value.includes(',') || value.includes('"') || value.includes('\n')) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  }
}
