package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"qr-inspector/internal/analyze"
	"qr-inspector/internal/redirect"
)

func TestAPI(t *testing.T) {
	for _, tt := range []struct {
		body   string
		status int
	}{
		{`{"url":"https://example.com"}`, 200},
		{`{"url":"https://example.com","follow_redirects":true}`, 400},
		{`{"url":"https://example.com","unknown":1}`, 400},
		{`{"url":"https://example.com"}{}`, 400},
		{`{"url":"javascript:alert(1)"}`, 400},
		{`{"url":"` + strings.Repeat("a", 17000) + `"}`, 413},
	} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("POST", "/api/v1/analyze", strings.NewReader(tt.body))
		r.Header.Set("Content-Type", "application/json")
		Handler().ServeHTTP(w, r)
		if w.Code != tt.status {
			t.Fatalf("expected %d got %d: %s", tt.status, w.Code, w.Body.String())
		}
		if w.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("missing cache control")
		}
	}
}

func TestNetworkResultAndExamples(t *testing.T) {
	h := WithChecker(stubChecker{})
	for _, path := range []string{"/loop", "/blocked", "/broken", "/error"} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("POST", "/api/v1/analyze", strings.NewReader(`{"url":"`+"https://example.com"+path+`","follow_redirects":true}`))
		r.Header.Set("Content-Type", "application/json")
		h.ServeHTTP(w, r)
		var result struct {
			Verdict string `json:"verdict"`
		}
		json.Unmarshal(w.Body.Bytes(), &result)
		if w.Code != 200 || result.Verdict != "incomplete" {
			t.Fatalf("%d %s", w.Code, w.Body.String())
		}
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/examples", nil))
	if w.Code != 200 || !strings.Contains(w.Body.String(), "http://github.com") {
		t.Fatal(w.Body.String())
	}
}
func TestRejectCrossSiteAndMediaType(t *testing.T) {
	for _, tt := range []struct {
		media, site string
		status      int
	}{{"text/plain", "", 415}, {"application/json", "cross-site", 403}} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest(http.MethodPost, "/api/v1/analyze", strings.NewReader(`{"url":"https://example.com"}`))
		r.Header.Set("Content-Type", tt.media)
		r.Header.Set("Sec-Fetch-Site", tt.site)
		Handler().ServeHTTP(w, r)
		if w.Code != tt.status {
			t.Fatal(w.Code)
		}
	}
}

type stubChecker struct{}

func (stubChecker) Check(context.Context, string) redirect.Result {
	return redirect.Result{Status: "blocked"}
}

func TestLocalHostProtection(t *testing.T) {
	h := LocalHostOnly(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	for _, tt := range []struct {
		host string
		code int
	}{{"127.0.0.1:8080", 204}, {"localhost:8080", 204}, {"attacker.com:8080", 403}, {"127.0.0.1.attacker.com", 403}} {
		r := httptest.NewRequest("GET", "http://"+tt.host+"/", nil)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != tt.code {
			t.Fatal(tt.host, w.Code)
		}
	}
	r := httptest.NewRequest("POST", "http://localhost:8080/api/v1/analyze", strings.NewReader(`{"url":"https://example.com"}`))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Origin", "http://attacker.com:8080")
	w := httptest.NewRecorder()
	Handler().ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatal(w.Code)
	}
}

func TestExpectedDomainAPI(t *testing.T) {
	for _, tt := range []struct {
		body   string
		status int
		want   string
	}{
		{`{"url":"https://exаmple.com","expected_domain":"example.com"}`, 200, `"status":"lookalike"`},
		{`{"url":"https://example.com","expected_domain":"javascript://example.com"}`, 400, `"error"`},
		{`{"url":"https://example.com","expected_domain":"example.com","follow_redirects":true}`, 200, `"status":"different"`},
	} {
		r := httptest.NewRequest("POST", "/api/v1/analyze", strings.NewReader(tt.body))
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		WithChecker(finalChecker{}).ServeHTTP(w, r)
		if w.Code != tt.status || !strings.Contains(w.Body.String(), tt.want) {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	r := httptest.NewRequest("POST", "/api/v1/analyze", strings.NewReader(`{"url":"https://example.com","expected_domain":"example.com","follow_redirects":true}`))
	r.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	WithChecker(stubChecker{}).ServeHTTP(w, r)
	if strings.Contains(w.Body.String(), `"stage":"final"`) || !strings.Contains(w.Body.String(), `"verdict":"incomplete"`) {
		t.Fatal(w.Body.String())
	}
}

type finalChecker struct{}

func (finalChecker) Check(context.Context, string) redirect.Result {
	return redirect.Result{Status: "complete", FinalURL: "https://other.com"}
}

func TestHTTPSOriginHost(t *testing.T) {
	h := OriginHostOnly(Handler(), "192.168.1.50:8443")
	for _, tt := range []struct {
		host, origin string
		want         int
	}{
		{"192.168.1.50:8443", "https://192.168.1.50:8443", 200},
		{"evil.com:8443", "https://evil.com:8443", 403},
		{"192.168.1.50:8443", "http://192.168.1.50:8443", 403},
		{"192.168.1.50:8443", "https://other.com", 403},
		{"192.168.1.50:8444", "https://192.168.1.50:8444", 403},
	} {
		r := httptest.NewRequest("POST", "https://"+tt.host+"/api/v1/analyze", strings.NewReader(`{"url":"https://example.com"}`))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Origin", tt.origin)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != tt.want {
			t.Fatal(tt, w.Code, w.Body.String())
		}
	}
}

type resultChecker struct{ result redirect.Result }

func (c resultChecker) Check(context.Context, string) redirect.Result { return c.result }
func TestRiskSurvivesNetworkFailure(t *testing.T) {
	for _, tt := range []struct{ url, expected, status, risk, verdict string }{
		{"https://exаmple.com", "example.com", "failed", "caution", "caution"},
		{"https://example.com", "example.com", "failed", "no_signals", "incomplete"},
		{"https://short.example", "https://example.com/login", "complete", "no_signals", "no_signals"},
		{"https://example.com", "", "complete", "no_signals", "no_signals"},
	} {
		payload, _ := json.Marshal(map[string]any{"url": tt.url, "expected_domain": tt.expected, "follow_redirects": true})
		r := httptest.NewRequest("POST", "/api/v1/analyze", strings.NewReader(string(payload)))
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		chain := redirect.Result{Status: tt.status, Findings: []analyze.Finding{{Code: "domain_changed", Severity: "info"}}}
		if tt.status == "complete" {
			chain.FinalURL = "https://example.com"
		}
		WithChecker(resultChecker{chain}).ServeHTTP(w, r)
		var got analyze.Result
		if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		if w.Code != 200 || got.Risk != tt.risk || got.Verdict != tt.verdict || got.RedirectStatus != tt.status {
			t.Fatal(tt, w.Code, w.Body.String())
		}
	}
}

func TestEveryDiscoveredDomainCompared(t *testing.T) {
	for _, tt := range []struct {
		name      string
		chain     redirect.Result
		wantStage string
	}{
		{"intermediate", redirect.Result{Status: "complete", FinalURL: "https://microsoft.com", Targets: []redirect.Target{{URL: "https://short.example.net", Step: 0, Reached: true}, {URL: "https://rnicrosoft.com", Step: 1, Reached: true}, {URL: "https://microsoft.com", Step: 2, Reached: true}}}, "hop"},
		{"http403", redirect.Result{Status: "failed", Code: "http_error", LastResponseURL: "https://rnicrosoft.com", Targets: []redirect.Target{{URL: "https://microsoft.com", Step: 0, Reached: true}, {URL: "https://rnicrosoft.com", Step: 1, Reached: true}}}, "hop"},
		{"not_reached", redirect.Result{Status: "blocked", Code: "network_policy", PendingURL: "https://rnicrosoft.com", Targets: []redirect.Target{{URL: "https://microsoft.com", Step: 0, Reached: true}, {URL: "https://rnicrosoft.com", Step: 1}}}, "hop"},
		{"limit", redirect.Result{Status: "limit", Code: "redirect_limit", Targets: []redirect.Target{{URL: "https://microsoft.com", Step: 0, Reached: true}, {URL: "https://rnicrosoft.com", Step: 9}}}, "hop"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			body, _ := json.Marshal(map[string]any{"url": tt.chain.Targets[0].URL, "expected_domain": "microsoft.com", "follow_redirects": true})
			r := httptest.NewRequest("POST", "/api/v1/analyze", strings.NewReader(string(body)))
			r.Header.Set("Content-Type", "application/json")
			w := httptest.NewRecorder()
			WithChecker(resultChecker{tt.chain}).ServeHTTP(w, r)
			var got analyze.Result
			if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
				t.Fatal(err)
			}
			found := false
			for _, c := range got.Comparisons {
				if c.ActualHost == "rnicrosoft.com" && c.Status == "lookalike" && c.Stage == tt.wantStage && c.Severity == "warning" {
					found = true
				}
			}
			if w.Code != 200 || got.Risk != "caution" || !found {
				t.Fatal(w.Code, w.Body.String())
			}
		})
	}
}
func TestMalformedACENeverReachesChecker(t *testing.T) {
	r := httptest.NewRequest("POST", "/api/v1/analyze", strings.NewReader(`{"url":"https://xn--example-.com","expected_domain":"example.com","follow_redirects":true}`))
	r.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	WithChecker(panicChecker{}).ServeHTTP(w, r)
	if w.Code != 400 || !strings.Contains(w.Body.String(), `"field":"url"`) {
		t.Fatal(w.Code, w.Body.String())
	}
}

type panicChecker struct{}

func (panicChecker) Check(context.Context, string) redirect.Result {
	panic("invalid URL reached network")
}
