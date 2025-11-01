# Documentation - Log Search MCP Server

Complete documentation for the Log Search MCP Server - a natural language interface for WhatsApp connector platform logs.

---

## Table of Contents

1. [Architecture](#architecture)
2. [Quick Start](#quick-start)
3. [Installation](#installation)
4. [Configuration](#configuration)
5. [MCP Tools Reference](#mcp-tools-reference)
6. [Natural Language Queries](#natural-language-queries)
7. [Development](#development)
8. [Troubleshooting](#troubleshooting)

---

## Architecture

### System Overview

The Log Search MCP Server is designed for a WhatsApp messaging platform with 4 microservices that handle the complete message lifecycle:

```
CRM (CleverTap/Moengage)
    ↓
[1. INBOUND-SERVICE] ← Receives messages from CRMs
    ↓ (Kafka)
[2. PROCESSOR-SERVICE] ← Transforms to Meta WhatsApp API format
    ↓ (Meta API)
Meta WhatsApp ← Sends messages
    ↓ (Webhooks)
[3. CALLBACK-SERVICE] ← Receives status updates & user replies
    ↓ (Kafka)
[4. OUTBOUND-SERVICE] ← Sends callbacks back to CRMs
    ↓
CRM (CleverTap/Moengage)
```

### Service Responsibilities

**1. INBOUND-SERVICE**
- **Purpose**: Entry point for CRM messages
- **Function**: Receives WhatsApp message requests from CRMs, validates, produces to Kafka
- **Logs contain**: Incoming requests, template info, CRM payloads
- **Query keywords**: "incoming", "received from CRM", "template"

**2. PROCESSOR-SERVICE**
- **Purpose**: Payload transformation
- **Function**: Consumes from Kafka, transforms CRM format to Meta API format, sends to Meta
- **Logs contain**: Processing details, transformations, Meta API calls
- **Query keywords**: "processing", "transform", "sending to meta"

**3. CALLBACK-SERVICE**
- **Purpose**: Webhook receiver from Meta
- **Function**: Receives status updates (delivered/failed/sent/read) and user interactions
- **Logs contain**: Callback events, status updates, WABA numbers, user replies
- **Query keywords**: "delivered", "failed", "status", "waba", "callback"

**4. OUTBOUND-SERVICE**
- **Purpose**: Callback forwarder to CRMs
- **Function**: Consumes callbacks from Kafka, transforms to CRM format, sends to CRM endpoints
- **Logs contain**: Outbound notifications, CRM responses
- **Query keywords**: "outbound", "sending to crm"

### Supported CRMs

- **CleverTap** (most active)
- **Moengage** (active)
- **Leadsquared**
- **Webengage**

### Log File Structure

```
{LOG_DIRECTORY}/
├── inbound-service/
│   ├── 2025-10-30.gz
│   └── 2025-10-31.gz
├── processor-service/
│   ├── 2025-10-30.gz
│   └── 2025-10-31.gz
├── callback-service/
│   ├── 2025-10-30.gz
│   └── 2025-10-31.gz
└── outbound-service/
    ├── 2025-10-30.gz
    └── 2025-10-31.gz
```

**Log Format**: Newline-delimited JSON (NDJSON)
```json
{
  "level": "INFO",
  "message": "CLEVERTAP: callback received [msgId: 123] [wabaNumber: 919116006453]...",
  "timestamp": "2025-10-30T10:30:00Z",
  "requestId": "req-123",
  "connector": "clevertap",
  "service": "callback"
}
```

**Required Fields**: `level`, `message`
**Optional**: `timestamp`, `requestId`, `service`, `connector`

---

## Quick Start

### Prerequisites

- Node.js >= 18.x
- npm or yarn
- Gzipped JSON log files

### Installation

```bash
# Clone repository
git clone https://github.com/yourusername/whatsapp-log-mcp-server.git
cd whatsapp-log-mcp-server

# Install dependencies
npm install

# Configure environment
cp .env.example .env
# Edit .env and set LOG_DIRECTORY

# Build
npm run build
```

### Usage with Claude Code CLI

```bash
# Add MCP server globally (works from any directory)
claude mcp add --scope user --transport stdio log-search \
  --env LOG_DIRECTORY=/path/to/logs \
  -- node /absolute/path/to/dist/src/main.js

# Verify
claude mcp list

# Use it
claude
> show delivered status count for WABA 919116006453 on 2025-10-30
```

---

## Configuration

### Environment Variables (.env)

```env
# Required: Path to log files
LOG_DIRECTORY=/path/to/production-logs

# Optional: Cache time-to-live in seconds (default: 300)
CACHE_TTL=300

# Optional: Default search limit (default: 100)
DEFAULT_SEARCH_LIMIT=100
```

### MCP Server Configuration

For **Claude Code CLI** (global):
```bash
claude mcp add --scope user --transport stdio log-search \
  --env LOG_DIRECTORY=/path/to/logs \
  -- node /path/to/dist/src/main.js
```

For **project-specific** use, create `mcp-config.json`:
```json
{
  "mcpServers": {
    "log-search": {
      "command": "node",
      "args": ["dist/src/main.js"],
      "env": {
        "LOG_DIRECTORY": "/path/to/logs"
      }
    }
  }
}
```

---

## MCP Tools Reference

### 1. search_logs

Search logs with natural language queries.

**Parameters:**
- `query` (required, string): Natural language query
- `startDate` (optional, string): Start date in YYYY-MM-DD format
- `endDate` (optional, string): End date in YYYY-MM-DD format
- `service` (optional, enum): `inbound-service`, `processor-service`, `callback-service`, `outbound-service`
- `phoneNumber` (optional, string): Filter by phone/WABA number
- `logLevel` (optional, enum): `INFO`, `ERROR`, `WARN`, `DEBUG`
- `connector` (optional, enum): `clevertap`, `moengage`, `leadsquared`, `webengage`
- `limit` (optional, number): Max results (default: 10, max: 100)

**Example:**
```json
{
  "query": "delivered status count for WABA 919116006453",
  "startDate": "2025-10-30",
  "endDate": "2025-10-30",
  "limit": 100
}
```

### 2. get_log_summary

Get statistical summary of logs (count by level, connector, errors).

**Parameters:**
- `startDate` (required, string): Start date
- `endDate` (required, string): End date
- `service` (required, enum): Service type

**Example:**
```json
{
  "startDate": "2025-10-30",
  "endDate": "2025-10-31",
  "service": "callback-service"
}
```

### 3. track_request_journey

Track a request's journey across all 4 services (inbound → processor → callback → outbound).

**Parameters:**
- `requestId` (required, string): Request ID to track
- `startDate` (optional, string): Start date for search

**Example:**
```json
{
  "requestId": "req-12345",
  "startDate": "2025-10-30"
}
```

**Response:**
```json
{
  "requestId": "req-12345",
  "journey": [
    {
      "service": "inbound-service",
      "timestamp": "2025-10-30T10:00:00Z",
      "event": "request_received",
      "details": {...}
    },
    ...
  ],
  "duration": 5234,
  "status": "completed"
}
```

### 4. get_hourly_stats

Get hourly breakdown of log statistics for performance analysis.

**Parameters:**
- `date` (required, string): Date in YYYY-MM-DD format
- `service` (required, enum): Service type

**Example:**
```json
{
  "date": "2025-10-30",
  "service": "callback-service"
}
```

---

## Natural Language Queries

### Architecture-Aware Service Inference

The system intelligently maps queries to the correct service based on keywords and platform architecture:

**Callback Service Queries** (status updates, user interactions):
```
✅ "delivered status count for WABA 919116006453 on 2025-10-30"
✅ "how many messages failed today"
✅ "show user replies received yesterday"
✅ "read receipts for phone 919876543210"
```

**Inbound Service Queries** (CRM messages, templates):
```
✅ "show logs for template view_cart_whatsapp_2_aug2025"
✅ "CleverTap incoming requests with errors"
✅ "messages received from CRM today"
✅ "template errors in inbound"
```

**Processor Service Queries** (transformations, Meta API):
```
✅ "processing errors on 2025-10-30"
✅ "transformation failures in processor"
✅ "messages sent to Meta API"
```

**Outbound Service Queries** (CRM callbacks):
```
✅ "outbound notifications to CRM"
✅ "sending to CRM failures"
✅ "CRM callback delivery errors"
```

### Template Name Extraction

The system automatically extracts template names from queries:
```
✅ "show delivered count for template view_cart_whatsapp_2_aug2025"
✅ "errors in view_cart_whatsapp_2"
✅ "template: abandoned_cart_reminder on 2025-10-30"
```

Template names follow the pattern: `name_description_version_date`

### Aggregation vs. Detail Queries

**Aggregation** (counting, statistics):
```
✅ "delivered status count for WABA 919116006453"
✅ "how many errors in processor"
✅ "breakdown by status"
```
→ Returns counts and summaries

**Detail Queries** (log entries):
```
✅ "show error logs from processor"
✅ "list failed messages"
```
→ Returns actual log entries (up to limit)

---

## Development

### Project Structure

```
log-search-mcp-server/
├── src/
│   ├── main.ts                      # MCP server entry point
│   ├── app.module.ts                # NestJS module
│   ├── services/
│   │   ├── log-search.service.ts    # Main orchestrator
│   │   ├── log-reader.service.ts    # File streaming
│   │   ├── log-parser.service.ts    # JSON parsing & filtering
│   │   ├── cache.service.ts         # In-memory cache
│   │   ├── query-processor.service.ts
│   │   ├── log-export.service.ts
│   │   └── log-tail.service.ts
│   └── types/
│       └── log.types.ts             # TypeScript types
├── test/
│   └── custom-features.test.ts      # Unit tests
├── scripts/
│   └── setup-test-logs.sh           # Generate test data
├── .env.example
├── package.json
├── tsconfig.json
└── README.md
```

### Running Tests

```bash
# Run all tests
npm test

# Run with coverage
npm test -- --coverage

# Run in watch mode
npm test -- --watch

# Run specific test
npm test -- test/custom-features.test.ts
```

### Generate Test Logs

```bash
./scripts/setup-test-logs.sh
```

Creates `test-logs/` with sample gzipped JSON logs.

### Building

```bash
# Production build
npm run build

# Watch mode (for development)
npm run build -- --watch
```

---

## Troubleshooting

### Common Issues

**Issue**: `No MCP servers configured`
- **Solution**: Add with `--scope user` flag for global access, or run from project directory

**Issue**: `LOG_DIRECTORY not found`
- **Solution**: Ensure `.env` has absolute path with read permissions

**Issue**: `Service type is required`
- **Solution**: Either specify service in tool parameters or use keywords in query (e.g., "callback", "delivered")

**Issue**: Count mismatch with manual grep
- **Solution**: Check that correct service is inferred. Status queries should use `callback-service`, not `outbound-service`.

**Issue**: Slow query performance
- **Solution**:
  - Specify date range to reduce files searched
  - Specify service to avoid searching all services
  - Use smaller limit values

### Performance Tips

1. **Always specify dates** when possible to limit file scanning
2. **Use specific service names** instead of relying on inference
3. **Lower the limit** for faster results (default: 10, max: 100)
4. **Use aggregation queries** for counting (more efficient than detail queries)

### Debug Logging

Check stderr output for debug information:
```
[DEBUG] Service detection: params.service="undefined", inferred="callback-service", final="callback-service"
[DEBUG] Search filter: {"logLevel":null,"phoneNumber":"919116006453","connector":null,"messagePattern":"","templateName":null}
[DEBUG] Service: callback-service, Log files: 1, Limit: 100
```

---

## Performance Characteristics

### Streaming Architecture
- **Memory efficient**: Processes logs line-by-line (no full-file loading)
- **Early termination**: Stops when limit is reached
- **Max lines**: 500k lines per query (timeout prevention)

### Caching
- **TTL**: 5 minutes (configurable via `CACHE_TTL`)
- **Key**: MD5 hash of search parameters
- **Automatic cleanup**: Expired entries removed on access

### Limits
- **Default search limit**: 10 results
- **Maximum search limit**: 100 results
- **Maximum lines processed**: 500k (aggregation: 1M)
- **Progress logging**: Every 50k lines

---

## API Examples

### Search by Phone Number
```javascript
{
  "query": "show logs for phone 919876543210",
  "startDate": "2025-10-30",
  "limit": 50
}
```

### Track Request Journey
```javascript
{
  "requestId": "213dd804-fba3-4343-a79b-44637a530bd5",
  "startDate": "2025-10-30"
}
```

### Get Hourly Stats
```javascript
{
  "date": "2025-10-30",
  "service": "callback-service"
}
```

### Filter by Connector
```javascript
{
  "query": "errors in CleverTap",
  "startDate": "2025-10-30",
  "connector": "clevertap",
  "logLevel": "ERROR"
}
```

---

## Contributing

1. Fork the repository
2. Create feature branch: `git checkout -b feature/amazing-feature`
3. Commit changes: `git commit -m 'Add amazing feature'`
4. Push to branch: `git push origin feature/amazing-feature`
5. Open Pull Request

### Code Style
- TypeScript strict mode
- NestJS best practices
- Async/await for promises
- Comprehensive error handling

---

## License

ISC

## Support

For issues and feature requests, please create an issue on GitHub.
