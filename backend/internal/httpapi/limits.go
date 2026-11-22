package httpapi

import (
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"sync"
	"time"
)

const (
	maxTrackedClients = 1024
	clientIdleTimeout = 5 * time.Minute
	burstCapacity     = 10
	tokensPerSecond   = 0.5
)

type bucket struct {
	tokens  float64
	updated time.Time
	active  bool
}
type usage struct {
	mu                            sync.Mutex
	clients                       map[netip.Addr]bucket
	requests, completed, rejected uint64
	active                        int
	elapsed                       float64
}

func newUsage() *usage { return &usage{clients: map[netip.Addr]bucket{}} }
func clientIP(remote string) (netip.Addr, bool) {
	host, _, err := net.SplitHostPort(remote)
	if err != nil {
		return netip.Addr{}, false
	}
	ip, err := netip.ParseAddr(host)
	return ip.Unmap(), err == nil
}

func (u *usage) acquire(remote string, now time.Time) (func(), bool) {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.requests++
	ip, ok := clientIP(remote)
	if !ok {
		u.rejected++
		return nil, false
	}
	client, exists := u.clients[ip]
	if !exists {
		if len(u.clients) >= maxTrackedClients {
			u.evictIdleClients(now)
			if len(u.clients) >= maxTrackedClients {
				u.rejected++
				return nil, false
			}
		}
		client = bucket{tokens: burstCapacity, updated: now}
	}
	client.tokens = min(burstCapacity, client.tokens+max(0, now.Sub(client.updated).Seconds())*tokensPerSecond)
	client.updated = now
	if client.active || client.tokens < 1 {
		u.clients[ip] = client
		u.rejected++
		return nil, false
	}
	client.tokens--
	client.active = true
	u.clients[ip] = client
	u.active++
	var once sync.Once
	return func() {
		once.Do(func() {
			u.mu.Lock()
			defer u.mu.Unlock()
			current := u.clients[ip]
			current.active = false
			u.clients[ip] = current
			u.active--
			u.completed++
			u.elapsed += max(0, time.Since(now).Seconds())
		})
	}, true
}
func (u *usage) metrics(w http.ResponseWriter, r *http.Request) {
	ip, ok := clientIP(r.RemoteAddr)
	if !ok || !ip.IsLoopback() {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	u.mu.Lock()
	defer u.mu.Unlock()
	const metricsFormat = "# TYPE doklika_requests_total counter\ndoklika_requests_total %d\n" +
		"# TYPE doklika_completed_total counter\ndoklika_completed_total %d\n" +
		"# TYPE doklika_rejected_total counter\ndoklika_rejected_total %d\n" +
		"# TYPE doklika_active gauge\ndoklika_active %d\n" +
		"# TYPE doklika_duration_seconds_total counter\ndoklika_duration_seconds_total %.6f\n"
	fmt.Fprintf(w, metricsFormat, u.requests, u.completed, u.rejected, u.active, u.elapsed)
}

func (u *usage) evictIdleClients(now time.Time) {
	for key, old := range u.clients {
		if !old.active && now.Sub(old.updated) > clientIdleTimeout {
			delete(u.clients, key)
		}
	}
}
