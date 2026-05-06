#!/bin/bash
set -euo pipefail

JOB_NAME="loadgen-$(date +%s)"
NAMESPACE="${NAMESPACE:-demo}"
TOTAL_REQUESTS="${TOTAL_REQUESTS:-2000000}"
WORKERS="${WORKERS:-800}"
HTTP_TIMEOUT_MS="${HTTP_TIMEOUT_MS:-15000}"
TARGET_URL="${TARGET_URL:-http://ingest.${NAMESPACE}.svc.cluster.local:8080/ingest}"

echo "Building in-cluster loadgen image..."
docker build -t loadgen:latest "mnt/user-data/outputs/demo-stack/loadgen"
kind load docker-image loadgen:latest --name demo

echo "Starting job: ${JOB_NAME}"
kubectl apply -f - <<EOF
apiVersion: batch/v1
kind: Job
metadata:
  name: ${JOB_NAME}
  namespace: ${NAMESPACE}
spec:
  backoffLimit: 0
  template:
    spec:
      restartPolicy: Never
      containers:
      - name: loadgen
        image: loadgen:latest
        imagePullPolicy: IfNotPresent
        env:
        - name: TARGET_URL
          value: "${TARGET_URL}"
        - name: TOTAL_REQUESTS
          value: "${TOTAL_REQUESTS}"
        - name: WORKERS
          value: "${WORKERS}"
        - name: HTTP_TIMEOUT_MS
          value: "${HTTP_TIMEOUT_MS}"
EOF

echo "Waiting for job pod..."
kubectl wait --for=condition=Ready "pod" -n "${NAMESPACE}" \
  -l "job-name=${JOB_NAME}" --timeout=120s

echo "Streaming logs..."
kubectl logs -n "${NAMESPACE}" -l "job-name=${JOB_NAME}" -f
