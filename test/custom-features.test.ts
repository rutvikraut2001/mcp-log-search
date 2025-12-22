
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { LogSearchService } from '../src/services/log-search.service';
import { LogReaderService } from '../src/services/log-reader.service';
import { LogParserService } from '../src/services/log-parser.service';
import { CacheService } from '../src/services/cache.service';

describe('Custom Features', () => {
  let logSearchService: LogSearchService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
    .overrideProvider(LogReaderService)
    .useValue({
      getLogFilesInRange: () => Promise.resolve(['mock-log-file.gz']),
      streamGzippedLog: async function* () {
        yield 'mock log line';
      },
    })
    .overrideProvider(LogParserService)
    .useValue({
      parseLogLine: (line: string) => ({ timestamp: new Date().toISOString(), level: 'INFO', message: line, requestId: 'test-request-id' }),
    })
    .overrideProvider(CacheService)
    .useValue({
      get: () => null,
      set: () => {},
    })
    .compile();

    logSearchService = moduleRef.get(LogSearchService);
  });

  it('should track request journey', async () => {
    const journey = await logSearchService.trackRequestJourney(
      'test-request-id',
      '2025-10-30',
    );

    expect(journey).toBeDefined();
    expect(journey.requestId).toBe('test-request-id');
    expect(journey.journey.length).toBeGreaterThan(0);
  });

  it('should get hourly stats', async () => {
    const stats = await logSearchService.getHourlyStats(
      '2025-10-30',
      'api-gateway',
    );

    expect(stats.hourlyBreakdown).toHaveLength(24);
    expect(stats.service).toBe('api-gateway');
  });
});
