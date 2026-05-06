FROM golang:1.26-alpine AS build
WORKDIR /app

COPY go.mod go.sum ./
RUN go mod download

COPY main.go ./
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o ingest main.go

FROM alpine:3.21
WORKDIR /app
COPY --from=build /app/ingest /app/ingest
EXPOSE 8080
ENTRYPOINT ["/app/ingest"]
