#!/bin/bash

# Monitor Download Progress
# Run this in a separate terminal while the download script is running

LOCAL_LOG_DIR="${1:-./production-logs}"

# Services - customize based on your microservices
SERVICES=("api-gateway" "auth-service" "user-service" "notification-service")

echo "=== Download Monitor ==="
echo "Monitoring: $LOCAL_LOG_DIR"
echo "Press Ctrl+C to stop monitoring"
echo ""

while true; do
    clear
    echo "=== Download Progress Monitor ==="
    echo "Updated: $(date '+%H:%M:%S')"
    echo ""

    # Count files per service
    echo "Files downloaded:"
    for service in "${SERVICES[@]}"; do
        if [[ -d "$LOCAL_LOG_DIR/$service" ]]; then
            COUNT=$(find "$LOCAL_LOG_DIR/$service" -name "*.gz" 2>/dev/null | wc -l)
            SIZE=$(du -sh "$LOCAL_LOG_DIR/$service" 2>/dev/null | cut -f1)
            echo "  $service: $COUNT files, $SIZE"
        fi
    done

    echo ""
    echo "Total: $(find "$LOCAL_LOG_DIR" -name "*.gz" 2>/dev/null | wc -l) files, $(du -sh "$LOCAL_LOG_DIR" 2>/dev/null | cut -f1)"

    echo ""
    echo "Latest file:"
    LATEST=$(find "$LOCAL_LOG_DIR" -name "*.gz" -type f 2>/dev/null | xargs ls -lt 2>/dev/null | head -1)
    if [[ -n "$LATEST" ]]; then
        echo "$LATEST"
    else
        echo "  (none yet)"
    fi

    echo ""
    echo "Network activity:"
    netstat -i 2>/dev/null | grep -E "Iface|^[a-z]" || echo "  (netstat not available)"

    sleep 2
done
