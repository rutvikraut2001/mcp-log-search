#!/bin/bash

# Download Logs via Jump Server Script
# This script connects through a jump server to download logs from a remote log server
#
# SETUP INSTRUCTIONS:
# 1. Update the configuration variables below with your server details
# 2. Ensure SSH key authentication is set up for both servers
# 3. Run: ./download-logs-via-jump.sh

# Don't exit on errors - we want to continue downloading even if some files fail
set +e

# ============================================================================
# CONFIGURATION - UPDATE THESE VALUES FOR YOUR ENVIRONMENT
# ============================================================================
JUMP_SERVER="user@jump-server-ip"              # e.g., "admin@10.0.0.1" or "admin@jump.example.com"
LOG_SERVER="user@log-server-ip"                # e.g., "root@10.0.0.2" or "root@logs.internal"
LOG_SERVER_PATH="/var/log/services"            # Path to logs on server
LOCAL_LOG_DIR="./production-logs"              # Local directory to store logs

# Services to download - customize based on your microservices
SERVICES=("api-gateway" "auth-service" "user-service" "notification-service")

# ============================================================================

# Color codes for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Get last N days dates in YYYY-MM-DD format
get_last_n_days() {
    local days=${1:-3}
    local dates=()
    for i in $(seq 0 $((days-1))); do
        if [[ "$OSTYPE" == "darwin"* ]]; then
            # macOS
            date=$(date -v-${i}d +%Y-%m-%d)
        else
            # Linux
            date=$(date -d "${i} days ago" +%Y-%m-%d)
        fi
        dates+=("$date")
    done
    echo "${dates[@]}"
}

# Print usage
usage() {
    cat << EOF
${GREEN}Download Logs via Jump Server${NC}

This script downloads logs from a remote server through a jump/bastion server.

${YELLOW}Before running:${NC}
1. Update the configuration variables at the top of this script:
   - JUMP_SERVER: Your jump/bastion server address
   - LOG_SERVER: Your log server address
   - LOG_SERVER_PATH: Path to logs on the server
   - SERVICES: Array of service names matching your directory structure

2. Ensure SSH key authentication is set up:
   - For jump server: ssh-copy-id \$JUMP_SERVER
   - For log server (via jump): ssh -J \$JUMP_SERVER \$LOG_SERVER

${YELLOW}Usage:${NC}
    $0 [options]

${YELLOW}Options:${NC}
    -h, --help              Show this help message
    -d, --days N            Number of days to download (default: 3)
    -s, --service NAME      Download only specific service
    -o, --output DIR        Output directory (default: ./production-logs)
    --date YYYY-MM-DD       Download specific date instead of last N days

${YELLOW}Examples:${NC}
    # Download last 3 days of all services
    $0

    # Download last 7 days
    $0 --days 7

    # Download only auth-service logs
    $0 --service auth-service

    # Download specific date
    $0 --date 2025-10-31

    # Download to custom directory
    $0 --output /tmp/logs

EOF
}

# Parse command line arguments
DAYS=3
SPECIFIC_SERVICE=""
SPECIFIC_DATE=""

while [[ $# -gt 0 ]]; do
    case $1 in
        -h|--help)
            usage
            exit 0
            ;;
        -d|--days)
            DAYS="$2"
            shift 2
            ;;
        -s|--service)
            SPECIFIC_SERVICE="$2"
            shift 2
            ;;
        -o|--output)
            LOCAL_LOG_DIR="$2"
            shift 2
            ;;
        --date)
            SPECIFIC_DATE="$2"
            shift 2
            ;;
        *)
            echo -e "${RED}Unknown option: $1${NC}"
            usage
            exit 1
            ;;
    esac
done

# Validate configuration
if [[ "$JUMP_SERVER" == "user@jump-server-ip" ]]; then
    echo -e "${RED}Error: Please update JUMP_SERVER in the script before running!${NC}"
    echo -e "${YELLOW}Edit this file and set JUMP_SERVER to your jump server address.${NC}"
    exit 1
fi

if [[ "$LOG_SERVER" == "user@log-server-ip" ]]; then
    echo -e "${RED}Error: Please update LOG_SERVER in the script before running!${NC}"
    echo -e "${YELLOW}Edit this file and set LOG_SERVER to your log server address.${NC}"
    exit 1
fi

echo -e "${GREEN}=== Log Download Configuration ===${NC}"
echo -e "Jump Server:  ${YELLOW}$JUMP_SERVER${NC}"
echo -e "Log Server:   ${YELLOW}$LOG_SERVER${NC}"
echo -e "Source Path:  ${YELLOW}$LOG_SERVER_PATH${NC}"
echo -e "Local Dir:    ${YELLOW}$LOCAL_LOG_DIR${NC}"
echo ""

# Test connectivity
echo -e "${YELLOW}Testing connectivity...${NC}"

echo -n "Testing jump server connection... "
if ssh -o ConnectTimeout=10 -o BatchMode=yes "$JUMP_SERVER" "echo 'OK'" &>/dev/null; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${RED}✗${NC}"
    echo -e "${RED}Error: Cannot connect to jump server: $JUMP_SERVER${NC}"
    echo -e "${YELLOW}Fix:${NC}"
    echo "  1. Check jump server address is correct"
    echo "  2. Set up SSH key: ssh-copy-id $JUMP_SERVER"
    echo "  3. Test manually: ssh $JUMP_SERVER"
    exit 1
fi

echo -n "Testing log server connection via jump... "
if ssh -o ConnectTimeout=10 -o BatchMode=yes -J "$JUMP_SERVER" "$LOG_SERVER" "echo 'OK'" &>/dev/null; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${RED}✗${NC}"
    echo -e "${RED}Error: Cannot connect to log server via jump server${NC}"
    echo -e "${YELLOW}Fix:${NC}"
    echo "  1. Test manually: ssh -J $JUMP_SERVER $LOG_SERVER"
    echo "  2. Check log server address is correct"
    echo "  3. Ensure you have access from jump server to log server"
    exit 1
fi

echo -e "${GREEN}Connectivity test passed!${NC}\n"

# Create local directory structure
echo -e "${YELLOW}Creating local directory structure...${NC}"
if [[ -n "$SPECIFIC_SERVICE" ]]; then
    SERVICES=("$SPECIFIC_SERVICE")
fi

for service in "${SERVICES[@]}"; do
    mkdir -p "$LOCAL_LOG_DIR/$service"
    echo "  ✓ Created $LOCAL_LOG_DIR/$service"
done
echo ""

# Get dates to download
if [[ -n "$SPECIFIC_DATE" ]]; then
    DATES=("$SPECIFIC_DATE")
    echo -e "${YELLOW}Downloading logs for specific date: $SPECIFIC_DATE${NC}\n"
else
    DATES=($(get_last_n_days $DAYS))
    echo -e "${YELLOW}Downloading logs for last $DAYS days:${NC}"
    for date in "${DATES[@]}"; do
        echo "  - $date"
    done
    echo ""
fi

# Download logs
TOTAL_FILES=0
DOWNLOADED_FILES=0
FAILED_FILES=0

for service in "${SERVICES[@]}"; do
    echo -e "${GREEN}=== Downloading $service ===${NC}"

    for date in "${DATES[@]}"; do
        echo -n "  $date: "

        # Build the file pattern (handles various naming conventions)
        PATTERN="${date}*.gz"

        # List files on remote server matching pattern
        FILES=$(ssh -J "$JUMP_SERVER" "$LOG_SERVER" \
            "ls $LOG_SERVER_PATH/$service/$PATTERN 2>/dev/null || true")

        if [[ -z "$FILES" ]]; then
            echo -e "${YELLOW}No files found${NC}"
            ((FAILED_FILES++)) || true
            continue
        fi

        # Count files
        FILE_COUNT=$(echo "$FILES" | wc -l)
        ((TOTAL_FILES += FILE_COUNT))

        # Download files using SCP via jump server
        SUCCESS=0
        FAIL=0

        for file in $FILES; do
            filename=$(basename "$file")

            # Skip if already downloaded
            if [[ -f "$LOCAL_LOG_DIR/$service/$filename" ]]; then
                SIZE=$(du -h "$LOCAL_LOG_DIR/$service/$filename" | cut -f1)
                echo -e "    ${YELLOW}↷${NC} $filename (${SIZE}, already exists - skipping)"
                ((SUCCESS++))
                ((DOWNLOADED_FILES++))
                continue
            fi

            # Get file size from remote
            REMOTE_SIZE=$(ssh -J "$JUMP_SERVER" "$LOG_SERVER" \
                "stat -f%z '$LOG_SERVER_PATH/$service/$filename' 2>/dev/null || stat -c%s '$LOG_SERVER_PATH/$service/$filename' 2>/dev/null || echo 0")
            REMOTE_SIZE_MB=$((REMOTE_SIZE / 1024 / 1024))

            echo -e "    Downloading $filename (${REMOTE_SIZE_MB}MB)..."

            # Use timeout to prevent hanging (10 minutes per file)
            timeout 600 scp -o ConnectTimeout=30 -o ServerAliveInterval=10 \
                -o ServerAliveCountMax=3 \
                -o ProxyJump="$JUMP_SERVER" \
                "$LOG_SERVER:$LOG_SERVER_PATH/$service/$filename" \
                "$LOCAL_LOG_DIR/$service/" 2>&1 | grep -E "100%|ETA|Bytes|failed|timeout" || true

            RESULT=$?

            # Check if file was actually downloaded
            if [[ -f "$LOCAL_LOG_DIR/$service/$filename" ]]; then
                LOCAL_SIZE=$(du -h "$LOCAL_LOG_DIR/$service/$filename" | cut -f1)
                ((SUCCESS++))
                ((DOWNLOADED_FILES++))
                echo -e "    ${GREEN}✓${NC} $filename (${LOCAL_SIZE})"
            else
                ((FAIL++))
                ((FAILED_FILES++))
                if [[ $RESULT -eq 124 ]]; then
                    echo -e "    ${RED}✗${NC} $filename (timeout after 10 minutes)"
                else
                    echo -e "    ${RED}✗${NC} $filename (failed)"
                fi
            fi
        done

        # Summary for this date
        echo -n "  "
        if [[ $SUCCESS -eq $FILE_COUNT ]]; then
            echo -e "${GREEN}✓ All $FILE_COUNT file(s) downloaded${NC}"
        elif [[ $SUCCESS -gt 0 ]]; then
            echo -e "${YELLOW}⚠ Downloaded $SUCCESS/$FILE_COUNT file(s)${NC}"
        else
            echo -e "${RED}✗ Failed to download${NC}"
        fi
    done
    echo ""
done

# Summary
echo -e "${GREEN}=== Download Summary ===${NC}"
echo -e "Total files found:       ${YELLOW}$TOTAL_FILES${NC}"
echo -e "Successfully downloaded: ${GREEN}$DOWNLOADED_FILES${NC}"
echo -e "Failed:                  ${RED}$FAILED_FILES${NC}"
echo ""

# Verify downloaded files
echo -e "${YELLOW}Verifying downloaded files...${NC}"
for service in "${SERVICES[@]}"; do
    count=$(find "$LOCAL_LOG_DIR/$service" -name "*.gz" 2>/dev/null | wc -l)
    size=$(du -sh "$LOCAL_LOG_DIR/$service" 2>/dev/null | cut -f1)
    echo "  $service: $count files, $size"
done
echo ""

# Test a random log file
echo -e "${YELLOW}Testing log file format...${NC}"
SAMPLE_FILE=$(find "$LOCAL_LOG_DIR" -name "*.gz" -type f | head -1)
if [[ -n "$SAMPLE_FILE" ]]; then
    echo "Sample from: $(basename $SAMPLE_FILE)"
    echo ""
    zcat "$SAMPLE_FILE" | head -3 | while read line; do
        # Check if it's valid JSON
        if echo "$line" | jq empty 2>/dev/null; then
            echo -e "  ${GREEN}✓${NC} Valid JSON: ${line:0:80}..."
        else
            echo -e "  ${RED}✗${NC} Invalid JSON: ${line:0:80}..."
        fi
    done
    echo ""
else
    echo -e "${RED}No log files found to test${NC}\n"
fi

# Update .env file
echo -e "${YELLOW}Updating .env configuration...${NC}"
ENV_FILE="$(dirname "$0")/../.env"
ABSOLUTE_LOG_DIR=$(cd "$LOCAL_LOG_DIR" && pwd)

if grep -q "^LOG_DIRECTORY=" "$ENV_FILE" 2>/dev/null; then
    # Update existing entry
    if [[ "$OSTYPE" == "darwin"* ]]; then
        sed -i '' "s|^LOG_DIRECTORY=.*|LOG_DIRECTORY=$ABSOLUTE_LOG_DIR|" "$ENV_FILE"
    else
        sed -i "s|^LOG_DIRECTORY=.*|LOG_DIRECTORY=$ABSOLUTE_LOG_DIR|" "$ENV_FILE"
    fi
    echo -e "${GREEN}✓${NC} Updated LOG_DIRECTORY in $ENV_FILE"
else
    # Add new entry
    echo "LOG_DIRECTORY=$ABSOLUTE_LOG_DIR" >> "$ENV_FILE"
    echo -e "${GREEN}✓${NC} Added LOG_DIRECTORY to $ENV_FILE"
fi
echo ""

# Final instructions
echo -e "${GREEN}=== All Done! ===${NC}"
echo ""
echo -e "${YELLOW}Next steps:${NC}"
echo "  1. Logs are downloaded to: $ABSOLUTE_LOG_DIR"
echo "  2. .env has been updated with LOG_DIRECTORY"
echo ""
echo -e "${YELLOW}To test the MCP server:${NC}"
echo "  npm run build"
echo "  node dist/src/main.js"
echo ""

exit 0
