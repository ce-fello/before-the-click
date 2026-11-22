package analyze

import "testing"

func TestRiskAndCoverage(t *testing.T) {
	for _, tt := range []struct{ severity, status, risk, verdict string }{
		{"info", "complete", "no_signals", "no_signals"},
		{"info", "failed", "no_signals", "incomplete"},
		{"warning", "failed", "caution", "caution"},
		{"warning", "blocked", "caution", "caution"},
		{"warning", "complete", "caution", "caution"},
		{"", "not_requested", "no_signals", "no_signals"},
	} {
		r := Result{RedirectStatus: tt.status, Findings: []Finding{{Code: "signal", Severity: tt.severity}}}
		r.Summarize()
		if r.Risk != tt.risk || r.Verdict != tt.verdict || r.RedirectStatus != tt.status {
			t.Fatal(tt, r)
		}
	}
}
func TestShortenerVersusImitation(t *testing.T) {
	for _, tt := range []struct {
		url, status, final string
		warning            bool
	}{
		{"https://short.example", "complete", "https://example.com", false},
		{"https://short.example", "failed", "", true},
		{"https://exаmple.com", "complete", "https://example.com", true},
		{"https://example.com.evil.net", "complete", "https://example.com", true},
		{"https://short.example", "complete", "https://other.com", true},
	} {
		r, _ := Analyze(tt.url)
		r.CompareExpected("example.com", "input")
		r.RedirectStatus = tt.status
		if tt.final != "" {
			f, _ := Analyze(tt.final)
			f.CompareExpected("example.com", "final")
			r.Comparisons = append(r.Comparisons, f.Comparisons...)
			r.Findings = append(r.Findings, f.Findings...)
		}
		r.Summarize()
		if (r.Risk == "caution") != tt.warning {
			t.Fatal(tt, r)
		}
	}
}
