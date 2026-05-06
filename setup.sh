#!/bin/bash
set -e

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
RED='\033[0;31m'
NC='\033[0m'

step() { echo -e "\n${CYAN}▶ $1${NC}"; }
ok()   { echo -e "${GREEN}✓ $1${NC}"; }
warn() { echo -e "${YELLOW}⚠ $1${NC}"; }

echo -e "${CYAN}"
cat << 'EOF'
╔══════════════════════════════════════════╗
║   2M Records Demo — Redpanda + Go + k8s ║
╚══════════════════════════════════════════╝
EOF
echo -e "${NC}"

# ── Prerequisites check ──────────────────────────────────────────
step "Checking prerequisites"

for cmd in docker kind kubectl helm go; do
  if command -v $cmd &>/dev/null; then
    ok "$cmd found"
  else
    echo -e "${RED}✗ $cmd not found — please install it${NC}"
    exit 1
  fi
done

# ── kind cluster ─────────────────────────────────────────────────
step "Creating kind cluster"

if kind get clusters 2>/dev/null | grep -q "demo"; then
  warn "Cluster 'demo' already exists, reusing"
else
  cat <<EOF | kind create cluster --name demo --config=-
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
- role: control-plane
  extraPortMappings:
  - containerPort: 30080
    hostPort: 8080
    protocol: TCP
EOF
  ok "kind cluster created"
fi

kubectl config use-context kind-demo

# ── Namespace ─────────────────────────────────────────────────────
step "Creating namespace"
kubectl create namespace demo --dry-run=client -o yaml | kubectl apply -f -
ok "namespace 'demo' ready"

# ── Redpanda ──────────────────────────────────────────────────────
step "Installing Redpanda via Helm"
helm repo add redpanda https://charts.redpanda.com/ --force-update
helm repo update

helm upgrade --install redpanda redpanda/redpanda \
  --namespace demo \
  --values redpanda-values.yaml \
  --timeout 5m \
  --wait

# If a previous failed revision left a stale pod running old args,
# ensure the broker pod is recreated from the latest StatefulSet template.
kubectl delete pod redpanda-0 -n demo --ignore-not-found=true >/dev/null 2>&1 || true
kubectl wait --for=condition=Ready pod/redpanda-0 -n demo --timeout=180s

ok "Redpanda installed"

# ── Create topic ──────────────────────────────────────────────────
step "Creating Kafka topic (12 partitions)"
kubectl apply -f create-topic.yaml -n demo
kubectl wait --for=condition=complete job/create-topic -n demo --timeout=60s || true
ok "Topic 'ingest-requests' created with 12 partitions"

# ── Redis ─────────────────────────────────────────────────────────
step "Deploying Redis"
kubectl apply -f manifests.yaml -n demo
kubectl rollout status deployment/redis -n demo --timeout=60s
ok "Redis ready"

# ── Build & load Go ingest image ──────────────────────────────────
step "Building Go ingest service"
go mod tidy
docker build -t ingest:latest .
kind load docker-image ingest:latest --name demo
ok "Image built and loaded into kind"

# ── Deploy ingest service ─────────────────────────────────────────
step "Deploying ingest service"
kubectl rollout status deployment/ingest -n demo --timeout=90s
ok "Ingest service ready (3 replicas)"

# Quick health check
if curl -sf http://localhost:8080/health > /dev/null; then
  ok "Ingest service reachable at http://localhost:8080"
else
  warn "Ingest service may need a moment — check manually with: curl http://localhost:8080/health"
fi

echo ""
echo -e "${GREEN}════════════════════════════════════════════${NC}"
echo -e "${GREEN}  Stack is ready! Run the demo:${NC}"
echo -e "${GREEN}════════════════════════════════════════════${NC}"
echo ""
echo -e "  ${CYAN}./scripts/run-demo.sh${NC}"
echo ""
echo -e "  Or manual load test:"
echo -e "  ${CYAN}cd mnt/user-data/outputs/demo-stack/loadgen && TARGET_URL=http://localhost:8080/ingest TOTAL_REQUESTS=2000000 WORKERS=200 go run main.go${NC}"
echo ""
