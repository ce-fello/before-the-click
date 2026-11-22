package analyze

import (
	"strings"
	"testing"
)

func TestRejectMalformedACEAndStableNormalization(t *testing.T) {
	for _, host := range []string{"xn--example-.com", "xn--.com", "xn--abc-.com", "xn--a.com", "login.xn--example-.com"} {
		if got, err := Analyze("https://" + host); err == nil {
			t.Errorf("accepted %s as %+v", host, got)
		}
		if _, err := NormalizeExpected(host); err == nil {
			t.Errorf("accepted expected %s", host)
		}
	}
	for _, raw := range []string{"https://bücher.de/a?b=c", "https://xn--bcher-kva.de/a", "https://EXAMPLE.COM.:443/a", "https://пример.рф", "https://xn--bcher-kva。de"} {
		a, err := Analyze(raw)
		if err != nil {
			t.Fatal(raw, err)
		}
		b, err := Analyze(a.URL)
		if err != nil || a.URL != b.URL || a.ASCIIHost != b.ASCIIHost || a.UnicodeHost != b.UnicodeHost {
			t.Fatal(raw, a, b, err)
		}
	}
}
func TestCopiedWhitespaceAndEmbeddedControls(t *testing.T) {
	a, err := Analyze(" \t\r\nhttps://example.com\n\r\t ")
	if err != nil || a.URL != "https://example.com" {
		t.Fatal(a, err)
	}
	for _, raw := range []string{"https://exam\nple.com", "https://example.com/a\tb", "\x00https://example.com", "https://example.com\x00"} {
		if _, err := Analyze(raw); err == nil {
			t.Fatal("accepted control", raw)
		}
	}
}
func TestFindingPositionsWithoutExpectedDomain(t *testing.T) {
	r, err := Analyze("https://login.sberbаnk.example")
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, f := range r.Findings {
		if f.Code == "mixed_scripts" {
			found = true
			if f.Domain != r.UnicodeHost || len(f.Positions) != 1 || f.Positions[0] != 12 || !strings.Contains(f.Characters[0], "U+0430") {
				t.Fatal(f)
			}
		}
	}
	if !found {
		t.Fatal(r)
	}
	if got := RegisteredDomain("example.com.evil.net"); got != "evil.net" {
		t.Fatal(got)
	}
}

func TestIPHasNoRegistrableDomain(t *testing.T) {
	for _, raw := range []string{"https://127.0.0.1", "https://[::1]"} {
		r, err := Analyze(raw)
		if err != nil || r.RegisteredDomain != "" {
			t.Fatal(r, err)
		}
	}
}
