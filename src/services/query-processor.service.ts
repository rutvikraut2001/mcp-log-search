
import { Injectable } from '@nestjs/common';

@Injectable()
export class QueryProcessorService {
  process(query: string) {
    const lowerCaseQuery = query.toLowerCase();
    const tokens = lowerCaseQuery.split(' ');

    const service = tokens.find((t) =>
      ['incoming', 'processor', 'callback', 'outbound'].includes(t),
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
