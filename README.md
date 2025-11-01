# Log Search MCP Server

A Model Context Protocol (MCP) server for searching and analyzing WhatsApp connector platform logs using natural language queries. Built with NestJS and designed to work with Claude Code.

## Features

- 🔍 **Natural Language Search**: Query logs using plain English
- 🏗️ **Architecture-Aware**: Understands your 4-service WhatsApp connector platform
- 📊 **Status Analytics**: Track delivered, failed, and sent message counts
- 🔄 **Request Journey Tracking**: Trace messages across all services
- 📈 **Hourly Statistics**: Performance analysis and peak time identification
- 🎯 **Template Filtering**: Search by WhatsApp template names
- ⚡ **Fast**: Streaming log processing with caching

## System Architecture

This server is designed for a WhatsApp messaging platform with 4 microservices:

1. **INBOUND-SERVICE**: Receives messages from CRMs (CleverTap, Moengage, Leadsquared, Webengage)
2. **PROCESSOR-SERVICE**: Transforms CRM payloads to Meta WhatsApp API format
3. **CALLBACK-SERVICE**: Receives webhook callbacks from Meta (status updates, user replies)
4. **OUTBOUND-SERVICE**: Sends callbacks back to CRMs

## Prerequisites

- Node.js >= 18.x
- npm or yarn
- Log files in gzipped JSON format (NDJSON)

## Installation

```bash
# Clone the repository
git clone <repository-url>
cd log-search-mcp-server

# Install dependencies
npm install

# Configure environment
cp .env.example .env
# Edit .env and set LOG_DIRECTORY to your logs location

# Build the project
npm run build
```

## Configuration

### Environment Variables

Create a `.env` file:

```env
LOG_DIRECTORY=/path/to/your/logs
CACHE_TTL=300
DEFAULT_SEARCH_LIMIT=100
```

### Log File Structure

Logs should be organized as:
```
{LOG_DIRECTORY}/
  ├── inbound-service/
  │   └── 2025-10-30.gz
  ├── processor-service/
  │   └── 2025-10-30.gz
  ├── callback-service/
  │   └── 2025-10-30.gz
  └── outbound-service/
      └── 2025-10-30.gz
```

Each log file should contain newline-delimited JSON (NDJSON):
```json
{"level":"INFO","message":"...","timestamp":"2025-10-30T10:30:00Z","requestId":"req-123"}
```

## Usage with Claude Code CLI

### Global Installation

```bash
# Add MCP server globally
claude mcp add --scope user --transport stdio log-search \
  --env LOG_DIRECTORY=/path/to/logs \
  -- node /path/to/dist/src/main.js

# Verify installation
claude mcp list
```

### Example Queries

```
✅ "delivered status count for WABA 919116006453 on 2025-10-30"
✅ "show errors for template view_cart_whatsapp_2"
✅ "how many messages failed today"
✅ "user replies received on 2025-10-30"
✅ "processing errors in processor service"
```

## MCP Tools

The server exposes 4 MCP tools:

### 1. search_logs
Search logs with natural language queries.

**Parameters:**
- `query` (required): Natural language search query
- `startDate` (optional): Start date (YYYY-MM-DD)
- `endDate` (optional): End date (YYYY-MM-DD)
- `service` (optional): Service type
- `phoneNumber` (optional): Filter by phone number
- `logLevel` (optional): INFO, ERROR, WARN, DEBUG
- `connector` (optional): clevertap, moengage, leadsquared, webengage
- `limit` (optional): Max results (default: 10, max: 100)

### 2. get_log_summary
Get statistical summary of logs.

**Parameters:**
- `startDate` (required): Start date
- `endDate` (required): End date
- `service` (required): Service type

### 3. track_request_journey
Track a request across all services.

**Parameters:**
- `requestId` (required): Request ID to track
- `startDate` (optional): Start date

### 4. get_hourly_stats
Get hourly breakdown of log statistics.

**Parameters:**
- `date` (required): Date (YYYY-MM-DD)
- `service` (required): Service type

## Development

```bash
# Run tests
npm test

# Run tests with coverage
npm test -- --coverage

# Run tests in watch mode
npm test -- --watch

# Build with watch mode
npm run build -- --watch
```

## Testing

### Generate Test Logs

```bash
./scripts/setup-test-logs.sh
```

This creates a `test-logs/` directory with sample gzipped JSON logs for testing.

## Architecture Details

See [CLAUDE.md](./CLAUDE.md) for detailed architecture documentation, service inference logic, and development guidelines.

For additional documentation, check the `MD/` directory:
- [ARCHITECTURE.md](./MD/ARCHITECTURE.md) - Detailed architecture
- [QUICK_START.md](./MD/QUICK_START.md) - Quick start guide
- [CLAUDE_DESKTOP_SETUP.md](./MD/CLAUDE_DESKTOP_SETUP.md) - Claude Desktop setup

## Performance

- **Streaming**: Line-by-line processing (no full-file loading)
- **Caching**: 5-minute TTL on search results
- **Early Termination**: Stops when limit is reached
- **Default Limits**: 500k lines max to prevent timeouts

## Troubleshooting

### "No MCP servers configured"
Run from within the project directory or add with `--scope user` flag.

### "LOG_DIRECTORY not found"
Ensure the path in `.env` is absolute and readable.

### "Service type is required"
Either specify service in dropdown or use keywords like "callback", "inbound", etc. in your query.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Run tests: `npm test`
5. Submit a pull request

## License

ISC

## Author

Rutvik Raut
