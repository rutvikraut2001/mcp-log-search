#!/bin/bash

# Setup Test Log Files Script
# Creates sample log directory structure and test log files for development

set -e

# Configuration - customize these for your microservices
LOG_DIR="${LOG_DIRECTORY:-./test-logs}"
SERVICES=("api-gateway" "auth-service" "user-service" "notification-service")
DATES=("2025-10-30" "2025-10-31")

echo "Setting up test logs in: $LOG_DIR"

# Create directory structure
for service in "${SERVICES[@]}"; do
  mkdir -p "$LOG_DIR/$service"
  echo "Created directory: $LOG_DIR/$service"
done

# Generate sample log entries
generate_log_entry() {
  local service=$1
  local level=$2
  local message=$3
  local request_id=$4
  local timestamp=$5

  cat <<EOF
{"level":"$level","message":"$message","service":"$service","requestId":"$request_id","timestamp":"$timestamp","logger_name":"com.example.$service","thread_name":"http-nio-8080-exec-1"}
EOF
}

# Create sample logs for each service and date
for date in "${DATES[@]}"; do
  for service in "${SERVICES[@]}"; do
    log_file="$LOG_DIR/$service/$date.log"

    echo "Generating logs for $service on $date..."

    # Generate sample log entries
    {
      generate_log_entry "$service" "INFO" "Service started successfully" "req-001" "${date}T08:00:00Z"
      generate_log_entry "$service" "INFO" "Request received from client" "req-001" "${date}T08:00:01Z"
      generate_log_entry "$service" "INFO" "Processing request for user: user-12345" "req-001" "${date}T08:00:02Z"
      generate_log_entry "$service" "INFO" "Request processed successfully in 45ms" "req-001" "${date}T08:00:03Z"
      generate_log_entry "$service" "WARN" "High memory usage detected: 85%" "req-002" "${date}T09:15:00Z"
      generate_log_entry "$service" "ERROR" "Connection timeout to external service" "req-003" "${date}T10:30:00Z"
      generate_log_entry "$service" "INFO" "Request received from client" "req-004" "${date}T11:00:00Z"
      generate_log_entry "$service" "ERROR" "Failed to process request: validation error" "req-004" "${date}T11:00:05Z"
      generate_log_entry "$service" "INFO" "Request completed with status=success" "req-005" "${date}T12:00:00Z"
      generate_log_entry "$service" "DEBUG" "Cache hit for key: user-profile-123" "req-006" "${date}T13:00:00Z"
      generate_log_entry "$service" "INFO" "Authentication successful for userId=user-789" "req-007" "${date}T14:00:00Z"
      generate_log_entry "$service" "ERROR" "Database connection failed" "req-008" "${date}T15:30:00Z"
    } > "$log_file"

    # Gzip the log file
    gzip -f "$log_file"
    echo "Created: $LOG_DIR/$service/$date.gz"
  done
done

echo ""
echo "✅ Test logs setup complete!"
echo ""
echo "Directory structure:"
tree -L 2 "$LOG_DIR" 2>/dev/null || ls -lR "$LOG_DIR"

echo ""
echo "To use these logs, set LOG_DIRECTORY in your .env:"
echo "LOG_DIRECTORY=$(cd "$LOG_DIR" && pwd)"
echo ""
echo "Example search query:"
echo '{"query": "show errors in api-gateway", "startDate": "2025-10-30", "endDate": "2025-10-31"}'
