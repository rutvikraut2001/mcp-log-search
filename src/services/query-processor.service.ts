
import { Injectable } from '@nestjs/common';

@Injectable()
export class QueryProcessorService {
  // Default service keywords - can be extended based on your microservices
  private readonly serviceKeywords = [
    'gateway', 'api', 'auth', 'user', 'notification',
    'payment', 'order', 'inventory', 'email', 'sms'
  ];

  process(query: string) {
    const lowerCaseQuery = query.toLowerCase();
    const tokens = lowerCaseQuery.split(' ');

    const service = tokens.find((t) =>
      this.serviceKeywords.includes(t),
    );
    const level = tokens.find((t) =>
      ['info', 'error', 'warn', 'debug'].includes(t),
    );

    return {
      service,
      level,
    };
  }
}
