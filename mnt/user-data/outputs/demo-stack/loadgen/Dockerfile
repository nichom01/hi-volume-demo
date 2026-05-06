FROM golang:1.26-alpine AS build
WORKDIR /app

COPY go.mod ./
COPY main.go ./
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o loadgen main.go

FROM alpine:3.21
WORKDIR /app
COPY --from=build /app/loadgen /app/loadgen
ENTRYPOINT ["/app/loadgen"]
