package analyze

import "testing"

func TestExpectedDomainComparison(t *testing.T) {
	for _, tt := range []struct{ actual, expected, status string }{
		{"EXAMPLE.com.", "example.com", "match"},
		{"login.example.com", "example.com", "subdomain"},
		{"badexample.com", "example.com", "different"},
		{"example.com.evil.net", "example.com", "embedded"},
		{"login.example.com.evil.net", "example.com", "embedded"},
		{"exаmple.com", "example.com", "lookalike"},
		{"login.exаmple.com", "example.com", "lookalike"},
		{"gοοgle.com", "google.com", "lookalike"},
		{"аррӏе.com", "apple.com", "lookalike"},
		{"rnicrosoft.com", "microsoft.com", "lookalike"},
		{"paypa1.com", "paypal.com", "lookalike"},
		{"exampl.com", "example.com", "different"},
		{"xn--e1afmkfd.xn--p1ai", "пример.рф", "match"},
		{"café.fr", "cafe\u0301.fr", "match"},
		{"café.fr", "cafe.fr", "different"},
		{"other.github.io", "my.github.io", "different"},
		{"example.com", "login.example.com", "different"},
	} {
		t.Run(tt.actual+"/"+tt.expected, func(t *testing.T) {
			a, err := Analyze("https://" + tt.actual)
			if err != nil {
				t.Fatal(err)
			}
			e, err := NormalizeExpected(tt.expected)
			if err != nil {
				t.Fatal(err)
			}
			got := CompareDomain(a, e, "input")
			if got.Status != tt.status {
				t.Fatalf("got %+v", got)
			}
			if got.Status != "match" && got.Status != "subdomain" && len(got.Differences) == 0 {
				t.Fatal("missing explanation")
			}
		})
	}
}

func TestDifferencePositions(t *testing.T) {
	a, _ := Analyze("https://login.sberbаnk.com")
	c := CompareDomain(a, "sberbank.com", "input")
	if len(c.Differences) != 1 {
		t.Fatal(c)
	}
	d := c.Differences[0]
	if d.Position != 12 || d.Actual != "а" || d.Expected != "a" {
		t.Fatal(d)
	}
	for _, tt := range []struct {
		actual, expected string
		position         int
		char             string
	}{
		{"exampl.com", "example.com", 7, ""},
		{"exxample.com", "example.com", 2, "x"},
	} {
		d := differences(tt.actual, tt.expected, 0)
		if len(d) != 1 || d[0].Position != tt.position || d[0].Actual != tt.char {
			t.Fatal(d)
		}
	}
}

func TestInvalidExpectedDomain(t *testing.T) {
	for _, raw := range []string{"", "javascript://example.com", "com", "co.uk", "github.io", "example.com/path", "example.com:443", "a@b.com", "127.0.0.1", "::1", "example.com?x", "a b.com", "example.com\n.evil.com"} {
		if _, err := NormalizeExpected(raw); err == nil {
			t.Fatalf("accepted %q", raw)
		}
	}
}

func TestExpectedURL(t *testing.T) {
	for _, tt := range []struct{ input, host string }{
		{"https://Example.com/account?next=evil.net#login", "example.com"},
		{"http://пример.рф:80/path", "xn--e1afmkfd.xn--p1ai"},
		{"https://example.com:8443/path", "example.com"},
		{"https://good.com.evil.net/good.com", "good.com.evil.net"},
	} {
		got, err := NormalizeExpected(tt.input)
		if err != nil || got != tt.host {
			t.Fatal(tt, got, err)
		}
	}
	for _, input := range []string{"https://user@example.com", "https://example.com:bad", "https://example.com\\@evil.net", "https://127.0.0.1/path", "example.com/path"} {
		if _, err := NormalizeExpected(input); err == nil {
			t.Fatal("accepted", input)
		}
	}
}
