#!/bin/bash

# Quick Resume Download Script
# Use this if the main download script gets interrupted

set -e

# ============================================================================
# CONFIGURATION - UPDATE THESE VALUES FOR YOUR ENVIRONMENT
# ============================================================================
JUMP_SERVER="user@jump-server-ip"              # e.g., "admin@10.0.0.1"
LOG_SERVER="user@log-server-ip"                # e.g., "root@10.0.0.2"
LOG_SERVER_PATH="/var/log/services"            # Path to logs on server
LOCAL_LOG_DIR="./production-logs"

# Services - customize based on your microservices
SERVICES=("api-gateway" "auth-service" "user-service" "notification-service")
# ============================================================================

# Color codes
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

echo -e "${YELLOW}=== Resume/Manual Download ===${NC}\n"

# Get date
if [[ -z "$1" ]]; then
    echo "Usage: $0 <date> [service]"
    echo ""
    echo "Examples:"
    echo "  $0 2025-10-30                    # Download all services for this date"
    echo "  $0 2025-10-30 api-gateway        # Download only api-gateway"
    echo ""
    exit 1
fi

DATE="$1"
SPECIFIC_SERVICE="${2:-}"

if [[ -n "$SPECIFIC_SERVICE" ]]; then
    SERVICES=("$SPECIFIC_SERVICE")
fi

echo -e "Date: ${YELLOW}$DATE${NC}"
echo -e "Services: ${YELLOW}${SERVICES[@]}${NC}\n"

for service in "${SERVICES[@]}"; do
    echo -e "${GREEN}Downloading $service for $DATE${NC}"

    # Create directory
    mkdir -p "$LOCAL_LOG_DIR/$service"

    # List files
    echo "  Finding files..."
    FILES=$(ssh -J "$JUMP_SERVER" "$LOG_SERVER" \
        "ls $LOG_SERVER_PATH/$service/${DATE}*.gz 2>/dev/null || true")

    if [[ -z "$FILES" ]]; then
        echo -e "  ${YELLOW}No files found${NC}\n"
        continue
    fi

    FILE_COUNT=$(echo "$FILES" | wc -l)
    echo "  Found $FILE_COUNT file(s)"

    # Download each file
    SUCCESS=0
    for file in $FILES; do
        filename=$(basename "$file")
        echo -n "    $filename ... "

        # Check if already downloaded
        if [[ -f "$LOCAL_LOG_DIR/$service/$filename" ]]; then
            echo -e "${YELLOW}exists (skipping)${NC}"
            ((SUCCESS++))
            continue
        fi

        # Download with timeout and progress
        timeout 300 scp -o ConnectTimeout=30 -o ServerAliveInterval=10 \
            -o ProxyJump="$JUMP_SERVER" \
            "$LOG_SERVER:$LOG_SERVER_PATH/$service/$filename" \
            "$LOCAL_LOG_DIR/$service/" 2>&1 | grep -v "^$" || true

        if [[ -f "$LOCAL_LOG_DIR/$service/$filename" ]]; then
            SIZE=$(du -h "$LOCAL_LOG_DIR/$service/$filename" | cut -f1)
            echo -e "${GREEN}✓ ($SIZE)${NC}"
            ((SUCCESS++))
        else
            echo -e "${RED}✗ failed${NC}"
        fi
    done

    echo -e "  Downloaded: $SUCCESS/$FILE_COUNT\n"
done

echo -e "${GREEN}Done!${NC}"
echo ""
echo "Logs are in: $LOCAL_LOG_DIR"
