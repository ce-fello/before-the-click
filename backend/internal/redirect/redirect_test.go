package redirect

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"

	"qr-inspector/internal/safenet"
)

type fakeDo func(*http.Request) (*http.Response, error)

func (f fakeDo) Do(r *http.Request) (*http.Response, error) { return f(r) }
func reply(r *http.Request, status int, location string) *http.Response {
	h := http.Header{}
	if location != "" {
		h.Set("Location", location)
	}
	return &http.Response{StatusCode: status, Header: h, Body: io.NopCloser(strings.NewReader("unused")), Request: r}
}
func TestChains(t *testing.T) {
	for _, tt := range []struct {
		name, location, status, code string
		httpStatus                   int
		hops                         int
	}{
		{"relative", "/finish", "complete", "complete", 302, 2},
		{"loop", "/start", "limit", "redirect_loop", 302, 1},
		{"metadata", "http://169.254.169.254/latest/meta-data", "blocked", "network_policy", 302, 1},
		{"privateIPv6", "http://[::ffff:127.0.0.1]/", "blocked", "network_policy", 302, 1},
		{"port", "https://example.com:8080/", "blocked", "network_policy", 302, 1},
		{"credentials", "https://user:pass@example.com/", "blocked", "invalid_redirect", 302, 1},
		{"scheme", "file:///etc/passwd", "blocked", "invalid_redirect", 302, 1},
		{"missing", "", "failed", "invalid_redirect", 302, 1},
		{"status503", "", "failed", "http_error", 503, 1},
		{"status304", "", "failed", "http_error", 304, 1},
	} {
		t.Run(tt.name, func(t *testing.T) {
			calls := 0
			c := &Checker{client: fakeDo(func(r *http.Request) (*http.Response, error) {
				calls++
				if calls > 1 {
					return reply(r, 200, ""), nil
				}
				return reply(r, tt.httpStatus, tt.location), nil
			})}
			got := c.Check(context.Background(), "https://example.com/start")
			if got.Status != tt.status || got.Code != tt.code || len(got.Hops) != tt.hops || calls != tt.hops {
				t.Fatalf("%+v calls=%d", got, calls)
			}
		})
	}
}
func TestHopLimitsHeadersAndDowngrade(t *testing.T) {
	count := 0
	c := &Checker{client: fakeDo(func(r *http.Request) (*http.Response, error) {
		count++
		if r.Method != "GET" || r.Header.Get("Cookie") != "" || r.Header.Get("Authorization") != "" || r.Header.Get("Referer") != "" {
			t.Fatal("unsafe request", r)
		}
		if count == 1 {
			return reply(r, 302, "http://other.net/end"), nil
		}
		return reply(r, 200, ""), nil
	})}
	got := c.Check(context.Background(), "https://example.com/start")
	if got.Status != "complete" || got.FinalURL != "http://other.net/end" {
		t.Fatal(got)
	}
	codes := map[string]bool{}
	for _, f := range got.Findings {
		codes[f.Code] = true
	}
	if !codes["https_downgrade"] || !codes["domain_changed"] {
		t.Fatal(got)
	}
	count = 0
	c.client = fakeDo(func(r *http.Request) (*http.Response, error) { count++; return reply(r, 302, r.URL.String()+"x"), nil })
	got = c.Check(context.Background(), "https://example.com/a")
	if got.Code != "redirect_limit" || count != 9 {
		t.Fatal(got, count)
	}
}
func TestDNSBlockPropagates(t *testing.T) {
	c := &Checker{client: fakeDo(func(*http.Request) (*http.Response, error) { return nil, safenet.ErrBlocked })}
	if got := c.Check(context.Background(), "https://example.com"); got.Status != "blocked" || got.Code != "network_policy" {
		t.Fatal(got)
	}
	c.client = fakeDo(func(*http.Request) (*http.Response, error) { return nil, context.DeadlineExceeded })
	if got := c.Check(context.Background(), "https://example.com"); got.Code != "timeout" {
		t.Fatal(got)
	}
	c.client = fakeDo(func(*http.Request) (*http.Response, error) {
		return nil, errors.Join(safenet.ErrDNS, errors.New("NXDOMAIN"))
	})
	if got := c.Check(context.Background(), "https://example.com"); got.Code != "dns_failed" {
		t.Fatal(got)
	}
}

func TestLastResponseAndUnreachedTargets(t *testing.T) {
	c := &Checker{client: fakeDo(func(r *http.Request) (*http.Response, error) { return reply(r, 302, "http://127.0.0.1/private"), nil })}
	got := c.Check(context.Background(), "https://example.com")
	if got.LastResponseURL != "https://example.com" || got.PendingURL != "http://127.0.0.1/private" || len(got.Targets) != 2 || !got.Targets[0].Reached || got.Targets[1].Reached {
		t.Fatal(got)
	}
	c.client = fakeDo(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host == "example.com" {
			return reply(r, 302, "https://rnicrosoft.com"), nil
		}
		return reply(r, 403, ""), nil
	})
	got = c.Check(context.Background(), "https://example.com")
	if got.LastResponseURL != "https://rnicrosoft.com" || got.PendingURL != "" || !got.Targets[1].Reached || got.FinalURL != "" {
		t.Fatal(got)
	}
}
