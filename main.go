package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"os"
	"runtime"
	"strconv"
	"sync"
	"sync/atomic"
	"time"

	"github.com/redis/go-redis/v9"
	"github.com/segmentio/kafka-go"
)

var (
	redisClient  *redis.Client
	kafkaWriter  *kafka.Writer
	ackCount     atomic.Int64
	idCounter    atomic.Uint64
	ctx          = context.Background()
	enableRedis  = true
	enableKafka  = true
)

type ProducerPool struct {
	ch   chan kafka.Message
	wg   sync.WaitGroup
}

type RedisPool struct {
	ch chan redisJob
	wg sync.WaitGroup
}

type redisJob struct {
	key string
	ts  int64
}

var (
	kafkaPool    *ProducerPool
	redisPool    *RedisPool
	kafkaDropped atomic.Int64
	redisDropped atomic.Int64
)

func newProducerPool(workers, bufferSize int) *ProducerPool {
	p := &ProducerPool{
		ch: make(chan kafka.Message, bufferSize),
	}
	for i := 0; i < workers; i++ {
		p.wg.Add(1)
		go func() {
			defer p.wg.Done()
			batch := make([]kafka.Message, 0, 500)
			ticker := time.NewTicker(5 * time.Millisecond)
			defer ticker.Stop()
			flush := func() {
				if len(batch) == 0 {
					return
				}
				if err := kafkaWriter.WriteMessages(ctx, batch...); err != nil {
					log.Printf("kafka write error: %v", err)
				}
				batch = batch[:0]
			}
			for {
				select {
				case msg, ok := <-p.ch:
					if !ok {
						flush()
						return
					}
					batch = append(batch, msg)
					if len(batch) >= 500 {
						flush()
					}
				case <-ticker.C:
					flush()
				}
			}
		}()
	}
	return p
}

func (p *ProducerPool) Send(msg kafka.Message) {
	select {
	case p.ch <- msg:
	default:
		kafkaDropped.Add(1)
	}
}

func newRedisPool(workers, bufferSize int) *RedisPool {
	p := &RedisPool{ch: make(chan redisJob, bufferSize)}
	for i := 0; i < workers; i++ {
		p.wg.Add(1)
		go func() {
			defer p.wg.Done()
			for job := range p.ch {
				if err := redisClient.Set(ctx, job.key, job.ts, 24*time.Hour).Err(); err != nil {
					log.Printf("redis write error: %v", err)
				}
			}
		}()
	}
	return p
}

func (p *RedisPool) Send(key string, ts int64) {
	select {
	case p.ch <- redisJob{key: key, ts: ts}:
	default:
		redisDropped.Add(1)
	}
}

func handleIngest(w http.ResponseWriter, r *http.Request) {
	id := strconv.FormatUint(idCounter.Add(1), 36)
	now := time.Now().UnixMilli()

	if enableRedis {
		// Queue persistence work off the hot request path.
		redisPool.Send("req:"+id, now)
	}

	if enableKafka {
		kafkaPool.Send(kafka.Message{
			Key:   []byte(id),
			Value: []byte(id),
		})
	}

	ackCount.Add(1)

	// Keep response minimal for load generation throughput.
	w.WriteHeader(http.StatusAccepted)
}

func handleHealth(w http.ResponseWriter, r *http.Request) {
	w.WriteHeader(http.StatusOK)
	w.Write([]byte("ok"))
}

func handleStats(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Content-Type", "application/json")
	fmt.Fprintf(
		w,
		`{"total_acked":%d,"uptime_ms":%d,"kafka_dropped":%d,"redis_dropped":%d}`,
		ackCount.Load(),
		time.Since(startTime).Milliseconds(),
		kafkaDropped.Load(),
		redisDropped.Load(),
	)
}

var startTime = time.Now()

func main() {
	runtime.GOMAXPROCS(runtime.NumCPU())

	redisAddr := getEnv("REDIS_ADDR", "localhost:6379")
	kafkaBroker := getEnv("KAFKA_BROKER", "localhost:9092")
	kafkaTopic := getEnv("KAFKA_TOPIC", "ingest-requests")
	port := getEnv("PORT", "8080")
	enableRedis = getEnv("ENABLE_REDIS_WRITE", "true") == "true"
	enableKafka = getEnv("ENABLE_KAFKA_WRITE", "true") == "true"

	redisClient = redis.NewClient(&redis.Options{
		Addr:         redisAddr,
		PoolSize:     50,
		MinIdleConns: 10,
	})

	if enableKafka {
		kafkaWriter = &kafka.Writer{
			Addr:         kafka.TCP(kafkaBroker),
			Topic:        kafkaTopic,
			Balancer:     &kafka.RoundRobin{},
			BatchSize:    1000,
			BatchTimeout: 5 * time.Millisecond,
			Async:        true,
			Compression:  kafka.Lz4,
		}
		defer kafkaWriter.Close()
		kafkaPool = newProducerPool(runtime.NumCPU()*2, 200000)
	}
	if enableRedis {
		redisPool = newRedisPool(runtime.NumCPU()*2, 200000)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/ingest", handleIngest)
	mux.HandleFunc("/health", handleHealth)
	mux.HandleFunc("/stats", handleStats)

	log.Printf(
		"Ingest service starting on :%s (CPUs: %d, redis=%t, kafka=%t)",
		port,
		runtime.NumCPU(),
		enableRedis,
		enableKafka,
	)
	if err := http.ListenAndServe(":"+port, mux); err != nil {
		log.Fatal(err)
	}
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
