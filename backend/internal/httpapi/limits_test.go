package httpapi

import (
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestClientQuotasAndRecovery(t *testing.T) {
	u := newUsage()
	now := time.Now()
	release, ok := u.acquire("203.0.113.1:42", now)
	if !ok {
		t.Fatal("first denied")
	}
	if _, ok := u.acquire("203.0.113.1:43", now); ok {
		t.Fatal("same client took multiple slots")
	}
	other, ok := u.acquire("203.0.113.2:42", now)
	if !ok {
		t.Fatal("other client starved")
	}
	other()
	release()
	release()
	for range 9 {
		release, ok = u.acquire("203.0.113.1:42", now)
		if !ok {
			t.Fatal("burst prematurely denied")
		}
		release()
	}
	if _, ok := u.acquire("203.0.113.1:42", now); ok {
		t.Fatal("burst exceeded")
	}
	release, ok = u.acquire("203.0.113.1:42", now.Add(2*time.Second))
	if !ok {
		t.Fatal("quota never recovers")
	}
	release()
	if u.active != 0 {
		t.Fatal("slot leak", u.active)
	}
}
func TestQuotaMemoryAndMetricsPrivacy(t *testing.T) {
	u := newUsage()
	now := time.Now()
	for i := 0; i < 1024; i++ {
		release, ok := u.acquire(fmt.Sprintf("10.0.%d.%d:42", i/256, i%256), now)
		if !ok {
			t.Fatal(i)
		}
		release()
	}
	if _, ok := u.acquire("203.0.113.1:42", now); ok {
		t.Fatal("unbounded memory")
	}
	release, ok := u.acquire("203.0.113.1:42", now.Add(6*time.Minute))
	if !ok {
		t.Fatal("old clients never expire")
	}
	release()
	r := httptest.NewRequest("GET", "/metrics", nil)
	r.RemoteAddr = "127.0.0.1:42"
	w := httptest.NewRecorder()
	u.metrics(w, r)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "doklika_requests_total") || strings.Contains(w.Body.String(), "203.0.113") || strings.Contains(w.Body.String(), "http") {
		t.Fatal(w.Body.String())
	}
	r.RemoteAddr = "203.0.113.2:42"
	r.Header.Set("X-Forwarded-For", "127.0.0.1")
	w = httptest.NewRecorder()
	u.metrics(w, r)
	if w.Code != 404 {
		t.Fatal("public metrics exposed")
	}
}
