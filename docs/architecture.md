# Architecture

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
