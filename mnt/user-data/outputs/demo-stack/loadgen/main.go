package main

import (
	"bytes"
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"sync"
	"sync/atomic"
	"time"
)

func main() {
	target := getEnv("TARGET_URL", "http://localhost:8080/ingest")
	totalStr := getEnv("TOTAL_REQUESTS", "2000000")
	workersStr := getEnv("WORKERS", "200")
	timeoutMsStr := getEnv("HTTP_TIMEOUT_MS", "15000")
	maxConnsStr := getEnv("MAX_CONNS_PER_HOST", "0")

	total, _ := strconv.Atoi(totalStr)
	workers, _ := strconv.Atoi(workersStr)
	timeoutMs, _ := strconv.Atoi(timeoutMsStr)
	maxConnsPerHost, _ := strconv.Atoi(maxConnsStr)
	if maxConnsPerHost <= 0 {
		maxConnsPerHost = workers * 2
	}

	fmt.Printf("🚀 Load Generator\n")
	fmt.Printf("   Target:   %s\n", target)
	fmt.Printf("   Total:    %s requests\n", formatInt(total))
	fmt.Printf("   Workers:  %d goroutines\n", workers)
	fmt.Printf("   Timeout:  %dms\n", timeoutMs)
	fmt.Printf("   MaxConn:  %d\n\n", maxConnsPerHost)

	payload := []byte(`{"payload":{"demo":true,"source":"loadgen"}}`)
	
	var (
		issued  atomic.Int64
		sent    atomic.Int64
		success atomic.Int64
		failed  atomic.Int64
	)

	start := time.Now()

	// Progress reporter
	done := make(chan struct{})
	go func() {
		ticker := time.NewTicker(1 * time.Second)
		defer ticker.Stop()
		var lastSent int64
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				now := sent.Load()
				rps := now - lastSent
				elapsed := time.Since(start).Seconds()
				pct := float64(now) / float64(total) * 100
				eta := ""
				if rps > 0 {
					remaining := float64(total-int(now)) / float64(rps)
					eta = fmt.Sprintf(" ETA: %.0fs", remaining)
				}
				fmt.Printf("\r⚡ %s / %s (%.1f%%) | %.0f RPS | elapsed: %.0fs%s    ",
					formatInt(int(now)), formatInt(total), pct, float64(rps), elapsed, eta)
				lastSent = now
			}
		}
	}()

	var wg sync.WaitGroup
	client := &http.Client{
		Transport: &http.Transport{
			MaxIdleConns:          maxConnsPerHost,
			MaxIdleConnsPerHost:   maxConnsPerHost,
			MaxConnsPerHost:       maxConnsPerHost,
			IdleConnTimeout:       90 * time.Second,
			TLSHandshakeTimeout:   5 * time.Second,
			ExpectContinueTimeout: 1 * time.Second,
			DisableCompression:    true,
			DisableKeepAlives:   false,
		},
		Timeout: time.Duration(timeoutMs) * time.Millisecond,
	}

	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				if issued.Add(1) > int64(total) {
					return
				}
				resp, err := client.Post(target, "application/json", bytes.NewReader(payload))
				sent.Add(1)
				if err != nil {
					failed.Add(1)
					continue
				}
				resp.Body.Close()
				if resp.StatusCode == 202 {
					success.Add(1)
				} else {
					failed.Add(1)
				}
			}
		}()
	}

	wg.Wait()
	close(done)

	elapsed := time.Since(start)
	fmt.Printf("\n\n✅ Complete!\n")
	fmt.Printf("   Total sent:    %s\n", formatInt(int(sent.Load())))
	fmt.Printf("   Success (202): %s\n", formatInt(int(success.Load())))
	fmt.Printf("   Failed:        %s\n", formatInt(int(failed.Load())))
	fmt.Printf("   Elapsed:       %.2fs\n", elapsed.Seconds())
	fmt.Printf("   Avg RPS:       %.0f\n", float64(success.Load())/elapsed.Seconds())

	if elapsed.Seconds() < 60 {
		fmt.Printf("\n🎉 DEMO SUCCESS: %s records in %.2fs (under 60s target!)\n", formatInt(total), elapsed.Seconds())
	} else {
		fmt.Printf("\n⚠️  Elapsed %.2fs exceeded 60s target\n", elapsed.Seconds())
	}
}

func formatInt(n int) string {
	if n >= 1_000_000 {
		return fmt.Sprintf("%.2fM", float64(n)/1_000_000)
	}
	if n >= 1_000 {
		return fmt.Sprintf("%.1fk", float64(n)/1_000)
	}
	return strconv.Itoa(n)
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func init() {
	log.SetFlags(0)
}
