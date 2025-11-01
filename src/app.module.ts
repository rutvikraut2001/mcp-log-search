// src/app.module.ts
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { LogSearchService } from "./services/log-search.service";
import { LogReaderService } from "./services/log-reader.service";
import { LogParserService } from "./services/log-parser.service";
import { QueryProcessorService } from "./services/query-processor.service";
import { CacheService } from "./services/cache.service";
import { LogExportService } from "./services/log-export.service";
import { LogTailService } from "./services/log-tail.service";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ".env",
    }),
  ],
  providers: [
    LogSearchService,
    LogReaderService,
    LogParserService,
    QueryProcessorService,
    CacheService,
    LogExportService,
    LogTailService,
  ],
  exports: [
    LogSearchService,
    LogReaderService,
    LogParserService,
    QueryProcessorService,
    CacheService,
    LogExportService,
    LogTailService,
  ],
})
export class AppModule {}
