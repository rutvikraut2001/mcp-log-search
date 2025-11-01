import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { LogSearchService } from "./services/log-search.service";
import { z } from "zod";

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: false, // Disable NestJS logging to avoid interfering with MCP stdio protocol
  });
  const logSearchService = app.get(LogSearchService);

  const server = new Server(
    {
      name: "log-search-mcp",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  server.setRequestHandler(
    z.object({
      method: z.literal("tools/list"),
    }),
    async () => {
      return {
        tools: [
          {
            name: "search_logs",
            description:
              "Search and analyze service logs using natural language. Use this when the user wants to: find errors/warnings/logs, count occurrences, see specific log entries, filter by date/service/phone number. Examples: 'show errors in processor on 2025-10-30', 'find logs with phone 919876543210', 'count warnings yesterday'",
            inputSchema: {
              type: "object",
              properties: {
                query: {
                  type: "string",
                  description:
                    "Natural language query describing what logs to search for",
                },
                startDate: {
                  type: "string",
                  description: "Start date in YYYY-MM-DD format (optional)",
                },
                endDate: {
                  type: "string",
                  description: "End date in YYYY-MM-DD format (optional)",
                },
                service: {
                  type: "string",
                  enum: ["inbound-service", "processor-service", "callback-service", "outbound-service"],
                  description: "Service type to filter (optional)",
                },
                phoneNumber: {
                  type: "string",
                  description: "Phone number to filter (optional)",
                },
                logLevel: {
                  type: "string",
                  enum: ["INFO", "ERROR", "WARN", "DEBUG"],
                  description: "Log level to filter (optional)",
                },
                connector: {
                  type: "string",
                  enum: ["clevertap", "moengage", "leadsquared", "webengage"],
                  description: "CRM/connector name to filter (optional)",
                },
                limit: {
                  type: "number",
                  description:
                    "Maximum number of results to return (default: 10, max: 100)",
                },
              },
              required: ["query"],
            },
          },
          {
            name: "get_log_summary",
            description:
              "Get statistical summary of logs (total count, breakdown by log level). Use when user wants overall statistics or distribution. Examples: 'summarize processor logs for October', 'show log breakdown for 2025-10-30'",
            inputSchema: {
              type: "object",
              properties: {
                startDate: {
                  type: "string",
                  description: "Start date in YYYY-MM-DD format",
                },
                endDate: {
                  type: "string",
                  description: "End date in YYYY-MM-DD format",
                },
                service: {
                  type: "string",
                  enum: ["inbound-service", "processor-service", "callback-service", "outbound-service"],
                  description: "Service type",
                },
              },
              required: ["startDate", "endDate", "service"],
            },
          },
          {
            name: "track_request_journey",
            description:
              "Trace a specific request across all services (inbound→processor→callback→outbound) using its request ID. Use when debugging a specific request flow or investigating failures. Examples: 'track request abc-123', 'show journey for request xyz'",
            inputSchema: {
              type: "object",
              properties: {
                requestId: {
                  type: "string",
                  description: "Request ID to track",
                },
                startDate: {
                  type: "string",
                  description: "Start date in YYYY-MM-DD format (optional)",
                },
              },
              required: ["requestId"],
            },
          },
          {
            name: "get_hourly_stats",
            description: "Get hourly breakdown of log statistics (counts, errors, requests per hour). Use for performance analysis, identifying peak times, or hourly trends. Examples: 'show hourly stats for 2025-10-30', 'hourly breakdown processor'",
            inputSchema: {
              type: "object",
              properties: {
                date: {
                  type: "string",
                  description: "Date in YYYY-MM-DD format",
                },
                service: {
                  type: "string",
                  enum: ["inbound-service", "processor-service", "callback-service", "outbound-service"],
                },
              },
              required: ["date", "service"],
            },
          },
        ],
      };
    }
  );

  server.setRequestHandler(
    z.object({
      method: z.literal("tools/call"),
      params: z.object({
        name: z.string(),
        arguments: z.any(),
      }),
    }),
    async (request) => {
      const { name, arguments: args } = request.params;

      try {
        console.error(`[MCP] Tool called: ${name}`);

        if (name === "search_logs") {
          const results = await logSearchService.searchLogs(args);
          console.error(`[MCP] Search completed: ${results.totalMatches} matches found`);

          // Check if no results found and return friendly message
          if (results.totalMatches === 0) {
            return {
              content: [
                {
                  type: "text",
                  text: `No logs found matching your search criteria.\n\nSearch Details:\n- Query: ${results.query}\n- Filter: ${results.filter}\n- Files searched: ${results.filesSearched}\n- Execution time: ${results.executionTimeMs}ms\n\nSuggestions:\n- Try adjusting the date range\n- Check if the service name is correct\n- Remove or adjust filters (log level, phone number, etc.)\n- Try a broader search query`,
                },
              ],
            };
          }

          // Check if this is an aggregation result
          if (results.aggregation) {
            let aggText = `Status Count Summary\n${'='.repeat(50)}\n\n`;
            aggText += `Query: ${results.query}\n`;
            aggText += `Total matches: ${results.totalMatches}\n`;
            aggText += `Files searched: ${results.filesSearched}\n`;
            aggText += `Lines processed: ${results.linesProcessed}\n`;
            aggText += `Execution time: ${results.executionTimeMs}ms\n\n`;

            aggText += `Status Breakdown:\n`;
            const sortedStatuses = Object.entries(results.aggregation.counts)
              .sort(([, a], [, b]) => b - a);

            sortedStatuses.forEach(([status, count]) => {
              const percentage = ((count / results.totalMatches) * 100).toFixed(1);
              aggText += `  ${status.padEnd(20)} : ${String(count).padStart(8)} (${percentage}%)\n`;
            });

            if (results.hitLineLimit) {
              aggText += `\n⚠️ Note: Search stopped at ${results.linesProcessed} lines for performance. There may be more matching entries.`;
            }

            if (results.results.length > 0) {
              aggText += `\n\n--- Sample Log Entries ---\n`;
              results.results.forEach((log, index) => {
                aggText += `\n${index + 1}. [${log.timestamp}] ${log.level}\n`;
                if (log.connector) aggText += `   Connector: ${log.connector}\n`;
                aggText += `   Message: ${log.message.substring(0, 200)}${log.message.length > 200 ? '...' : ''}\n`;
              });
            }

            return {
              content: [
                {
                  type: "text",
                  text: aggText,
                },
              ],
            };
          }

          // Format response based on query intent
          const query = args.query.toLowerCase();
          const isCountQuery = query.includes('count') || query.includes('how many') || query.includes('number of');

          if (isCountQuery) {
            // For count queries, show concise summary
            let countText = `Found ${results.totalMatches} matching log entries\n\nQuery: ${results.query}\nFiles searched: ${results.filesSearched}\nExecution time: ${results.executionTimeMs}ms`;

            if (results.limitCapped) {
              countText += `\n\n⚠️ Note: Search was capped at ${results.limitApplied} results for performance. There may be more matching entries.`;
            }

            return {
              content: [
                {
                  type: "text",
                  text: countText,
                },
              ],
            };
          }

          // For detailed queries, show formatted log entries
          let formattedOutput = `Found ${results.totalMatches} log entries:\n`;

          if (results.limitCapped) {
            formattedOutput += `⚠️ Showing ${results.limitApplied} results (limit capped for performance)\n`;
          }
          formattedOutput += `\n`;

          results.results.forEach((log, index) => {
            formattedOutput += `--- Log Entry ${index + 1} ---\n`;
            formattedOutput += `Timestamp: ${log.timestamp}\n`;
            formattedOutput += `Level: ${log.level}\n`;
            if (log.service) formattedOutput += `Service: ${log.service}\n`;
            if (log.connector) formattedOutput += `Connector: ${log.connector}\n`;
            if (log.requestId) formattedOutput += `Request ID: ${log.requestId}\n`;
            formattedOutput += `Message: ${log.message.substring(0, 300)}${log.message.length > 300 ? '...' : ''}\n\n`;
          });

          formattedOutput += `\nSearch Stats:\n- Files searched: ${results.filesSearched}\n- Execution time: ${results.executionTimeMs}ms\n- Filter applied: ${results.filter}`;

          return {
            content: [
              {
                type: "text",
                text: formattedOutput,
              },
            ],
          };
        } else if (name === "get_log_summary") {
          const summary = await logSearchService.getLogSummary(args);
          console.error(`[MCP] Summary generated for ${args.service}`);

          let formattedSummary = `Log Summary for ${args.service}\n`;
          formattedSummary += `Period: ${args.startDate} to ${args.endDate}\n\n`;
          formattedSummary += `Total Logs: ${summary.totalLogs}\n\n`;
          formattedSummary += `Breakdown by Level:\n`;

          Object.entries(summary.byLevel).forEach(([level, count]) => {
            formattedSummary += `  ${level}: ${count} (${((count as number / summary.totalLogs) * 100).toFixed(1)}%)\n`;
          });

          return {
            content: [
              {
                type: "text",
                text: formattedSummary,
              },
            ],
          };
        } else if (name === "track_request_journey") {
          const journey = await logSearchService.trackRequestJourney(
            args.requestId,
            args.startDate
          );
          console.error(`[MCP] Journey tracked: ${journey.journey.length} events found`);

          if (journey.journey.length === 0) {
            return {
              content: [
                {
                  type: "text",
                  text: `No journey found for request ID: ${args.requestId}\n\nThis could mean:\n- The request ID doesn't exist\n- The request is outside the search date range\n- Try adjusting the start date or check the request ID`,
                },
              ],
            };
          }

          let journeyOutput = `Request Journey: ${journey.requestId}\n`;
          journeyOutput += `Status: ${journey.status.toUpperCase()}\n`;
          journeyOutput += `Total Duration: ${journey.duration}ms\n`;
          journeyOutput += `Events: ${journey.journey.length}\n\n`;
          journeyOutput += `Timeline:\n${'='.repeat(60)}\n\n`;

          journey.journey.forEach((event, index) => {
            journeyOutput += `${index + 1}. [${event.service}] ${event.event}\n`;
            journeyOutput += `   Time: ${event.timestamp}\n`;
            journeyOutput += `   Level: ${event.details.level}\n`;
            if (event.details.connector) journeyOutput += `   Connector: ${event.details.connector}\n`;
            journeyOutput += `   Message: ${event.details.message}\n\n`;
          });

          return {
            content: [
              {
                type: "text",
                text: journeyOutput,
              },
            ],
          };
        } else if (name === "get_hourly_stats") {
          const stats = await logSearchService.getHourlyStats(
            args.date,
            args.service
          );
          console.error(`[MCP] Hourly stats generated for ${args.date}`);

          let statsOutput = `Hourly Statistics for ${stats.service}\n`;
          statsOutput += `Date: ${stats.date}\n\n`;
          statsOutput += `${'Hour'.padEnd(6)} | ${'Total'.padEnd(8)} | ${'Errors'.padEnd(8)} | ${'Requests'.padEnd(10)} | Avg Time\n`;
          statsOutput += `${'-'.repeat(60)}\n`;

          stats.hourlyBreakdown.forEach(hour => {
            const hourStr = `${hour.hour}:00`.padEnd(6);
            const totalStr = hour.totalLogs.toString().padEnd(8);
            const errorsStr = hour.errors.toString().padEnd(8);
            const requestsStr = hour.requests.toString().padEnd(10);
            const avgTimeStr = hour.avgProcessingTime ? `${hour.avgProcessingTime.toFixed(1)}ms` : 'N/A';

            if (hour.totalLogs > 0) {
              statsOutput += `${hourStr} | ${totalStr} | ${errorsStr} | ${requestsStr} | ${avgTimeStr}\n`;
            }
          });

          const totalLogs = stats.hourlyBreakdown.reduce((sum, h) => sum + h.totalLogs, 0);
          const totalErrors = stats.hourlyBreakdown.reduce((sum, h) => sum + h.errors, 0);

          statsOutput += `\nSummary:\n`;
          statsOutput += `Total Logs: ${totalLogs}\n`;
          statsOutput += `Total Errors: ${totalErrors} (${totalLogs > 0 ? ((totalErrors / totalLogs) * 100).toFixed(1) : 0}%)\n`;

          return {
            content: [
              {
                type: "text",
                text: statsOutput,
              },
            ],
          };
        }

        throw new Error(`Unknown tool: ${name}`);
      } catch (error) {
        console.error(`[MCP] Error executing tool ${name}:`, error.message);
        return {
          content: [
            {
              type: "text",
              text: `Error: ${error.message}\n\nStack trace:\n${error.stack}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error("Log Search MCP Server running on stdio");
}

bootstrap();
