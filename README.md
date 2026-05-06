# hi-volume-demo

High-throughput demo stack using:

- Go ingest API
- Redis for fast acknowledgement state
- Redpanda (Kafka API) for event streaming
- Kubernetes manifests for local `kind` deployment
- Go load generator for burst testing

```mermaid
flowchart LR
    U[Client / Load Generator] -->|POST /ingest| I[Go Ingest Service]
    I -->|Set req:id + timestamp| R[(Redis)]
    I -->|Publish event| K[(Redpanda / Kafka)]
    D[Dashboard] -->|GET /stats| I

    subgraph Kubernetes demo namespace
      I
      R
      K
    end

    subgraph Load paths
      H1[Host-based loadgen via NodePort]
      H2[In-cluster loadgen Job]
    end

    H1 --> U
    H2 --> U
```

## Project Files

- `main.go` - ingest service (`/ingest`, `/health`, `/stats`)
- `manifests.yaml` - Redis + ingest deployments/services + HPA
- `redpanda-values.yaml` - Redpanda Helm values for local demo usage
- `setup.sh` - setup helper script
- `scripts/teardown.sh` - tear down kind cluster or only the demo namespace
- `mnt/user-data/outputs/demo-stack/loadgen/main.go` - load generator

## Prerequisites

Install and verify:

- `docker`
- `kind`
- `kubectl`
- `helm`
- `go` (1.22+ recommended)

## Recommended Run Flow

### 1) Make scripts executable

```bash
chmod +x setup.sh scripts/run-demo.sh scripts/run-demo-incluster.sh scripts/open-dashboard.sh scripts/teardown.sh
```

### 2) Setup local stack

```bash
./setup.sh
```

To remove the demo afterwards (deletes the `demo` kind cluster):

```bash
./scripts/teardown.sh
```

Use `./scripts/teardown.sh --yes` to skip confirmation, or `./scripts/teardown.sh --namespace-only` to keep the cluster and only drop the Helm release plus `demo` namespace.

### 3) Run load test (2M requests)

Recommended (best performance): run load generator inside the cluster:

```bash
./scripts/run-demo-incluster.sh
```

Alternative (from host machine):

```bash
./scripts/run-demo.sh
```

## Manual Load Test

If you want to run the generator directly:

```bash
cd mnt/user-data/outputs/demo-stack/loadgen
TOTAL_REQUESTS=2000000 WORKERS=200 TARGET_URL=http://localhost:8080/ingest go run main.go
```

For top-end benchmark numbers, prefer the in-cluster script:

```bash
TOTAL_REQUESTS=2000000 WORKERS=800 HTTP_TIMEOUT_MS=15000 ./scripts/run-demo-incluster.sh
```

## Baseline Result (This Setup)

On the current local `kind` setup, using in-cluster loadgen:

- `TOTAL_REQUESTS=2000000`
- `WORKERS=800`
- `HTTP_TIMEOUT_MS=15000`
- Result: `2.00M` success, `0` failed, `29.31s` elapsed, `~68k RPS` avg

## Endpoints

When the ingest service is reachable on localhost:

- Health: `http://localhost:8080/health`
- Ingest: `http://localhost:8080/ingest` (POST)
- Stats: `http://localhost:8080/stats`

## Load The Dashboard Page

The dashboard reads live counters from `http://localhost:8080/stats`.

1) Start the backend stack first:

```bash
./setup.sh
```

2) In a second terminal, run the load:

```bash
./scripts/run-demo.sh
```

3) In a third terminal, serve this repo as static files:

```bash
python3 -m http.server 9000
```

Or use the helper script:

```bash
./scripts/open-dashboard.sh
```

4) Open this URL in your browser:

`http://localhost:9000/dashboard.html`

Optional: point the dashboard to a different stats endpoint with a query param:

`http://localhost:9000/dashboard.html?stats=http://localhost:8080/stats`

## Notes

- This repo currently contains standalone root-level manifests and source files.
- If your setup uses different file locations, update paths in `setup.sh` and `scripts/run-demo.sh` accordingly.
