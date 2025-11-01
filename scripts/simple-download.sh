#!/bin/bash

# Simple manual download - use this if the main script keeps hanging
# This downloads ONE file at a time with full visibility

JUMP_SERVER="root@13.200.223.83"
LOG_SERVER="root@10.0.3.165"
LOG_SERVER_PATH="/root/connectors"
LOCAL_LOG_DIR="./production-logs"

# Colors
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

if [[ $# -lt 3 ]]; then
    echo "Usage: $0 <service> <date> <filename>"
    echo ""
    echo "Example: $0 inbound-service 2025-10-31 2025-10-31-inbound.log.gz"
    echo ""
    echo "To find files on server:"
    echo "  ssh -J $JUMP_SERVER $LOG_SERVER 'ls /root/connectors/inbound-service/'"
    exit 1
fi

SERVICE="$1"
DATE="$2"
FILENAME="$3"

mkdir -p "$LOCAL_LOG_DIR/$SERVICE"

echo -e "${YELLOW}Downloading:${NC}"
echo "  Service:  $SERVICE"
echo "  Date:     $DATE"
echo "  File:     $FILENAME"
echo ""

# Get file size
echo -n "Checking file size... "
REMOTE_SIZE=$(ssh -J "$JUMP_SERVER" "$LOG_SERVER" \
    "stat -c%s '$LOG_SERVER_PATH/$SERVICE/$FILENAME' 2>/dev/null || echo 0")
REMOTE_SIZE_MB=$((REMOTE_SIZE / 1024 / 1024))
echo "${REMOTE_SIZE_MB}MB"

echo ""
echo "Starting download..."
echo "Press Ctrl+C to cancel if it hangs"
echo ""

# Download with full output visible
scp -v -o ConnectTimeout=30 -o ServerAliveInterval=10 \
    -o ServerAliveCountMax=3 \
    -o ProxyJump="$JUMP_SERVER" \
    "$LOG_SERVER:$LOG_SERVER_PATH/$SERVICE/$FILENAME" \
    "$LOCAL_LOG_DIR/$SERVICE/"

if [[ -f "$LOCAL_LOG_DIR/$SERVICE/$FILENAME" ]]; then
    LOCAL_SIZE=$(du -h "$LOCAL_LOG_DIR/$SERVICE/$FILENAME" | cut -f1)
    echo ""
    echo -e "${GREEN}✓ Download successful!${NC}"
    echo "  Size: $LOCAL_SIZE"
    echo "  Path: $LOCAL_LOG_DIR/$SERVICE/$FILENAME"
else
    echo ""
    echo -e "${RED}✗ Download failed${NC}"
    exit 1
fi
