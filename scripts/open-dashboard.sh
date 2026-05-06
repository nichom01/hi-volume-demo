#!/bin/bash
set -euo pipefail

PORT="${PORT:-9000}"

echo "Starting static server from repo root on port ${PORT}..."
echo "Open: http://localhost:${PORT}/dashboard.html"
echo ""
echo "Press Ctrl+C to stop."

python3 -m http.server "${PORT}"
