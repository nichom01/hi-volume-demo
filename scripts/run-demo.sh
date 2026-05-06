#!/bin/bash
set -euo pipefail

LOADGEN_DIR="mnt/user-data/outputs/demo-stack/loadgen"

if [ ! -d "$LOADGEN_DIR" ]; then
  echo "Load generator directory not found: $LOADGEN_DIR"
  exit 1
fi

cd "$LOADGEN_DIR"

TOTAL_REQUESTS="${TOTAL_REQUESTS:-2000000}"
WORKERS="${WORKERS:-200}"
TARGET_URL="${TARGET_URL:-http://localhost:8080/ingest}"

echo "Running load test..."
echo "  TARGET_URL=$TARGET_URL"
echo "  TOTAL_REQUESTS=$TOTAL_REQUESTS"
echo "  WORKERS=$WORKERS"

TOTAL_REQUESTS="$TOTAL_REQUESTS" \
WORKERS="$WORKERS" \
TARGET_URL="$TARGET_URL" \
go run main.go
