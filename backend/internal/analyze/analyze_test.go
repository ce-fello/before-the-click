package analyze

import "testing"

func TestAnalyze(t *testing.T) {
	cases := []struct{ input, host, verdict string }{
		{"example.com", "example.com", "no_signals"},
		{"http://example.com", "example.com", "caution"},
		{"https://sberbаnk.example", "xn--sberbnk-6fg.example", "caution"},
		{"https://пример.рф", "xn--e1afmkfd.xn--p1ai", "no_signals"},
	}
	for _, tt := range cases {
		t.Run(tt.input, func(t *testing.T) {
			r, e := Analyze(tt.input)
			if e != nil {
				t.Fatal(e)
			}
			if r.ASCIIHost != tt.host || r.Verdict != tt.verdict {
				t.Fatalf("got %+v", r)
			}
		})
	}
}
func TestReject(t *testing.T) {
	for _, s := range []string{"", "javascript:alert(1)", "file:///etc/passwd", "https://user:secret@example.com", "https://example.com:99999", "https://exa\nmple.com", "https://a..com"} {
		t.Run(s, func(t *testing.T) {
			if _, err := Analyze(s); err == nil {
				t.Fatal("accepted invalid input")
			}
		})
	}
}
func TestPunycodeAndPort(t *testing.T) {
	a, e := Analyze("https://sberbаnk.example:443/path?q=1#fragment")
	if e != nil {
		t.Fatal(e)
	}
	b, e := Analyze(a.URL)
	if e != nil {
		t.Fatal(e)
	}
	if a.URL != b.URL || a.Verdict != b.Verdict {
		t.Fatalf("normalization changed result: %+v %+v", a, b)
	}
	if a.URL != "https://xn--sberbnk-6fg.example/path?q=1" {
		t.Fatal(a.URL)
	}
}

func TestIPAndURLCanonicalization(t *testing.T) {
	for _, tt := range []struct{ in, out string }{
		{"https://[2606:4700:4700::1111]:443/a", "https://[2606:4700:4700::1111]/a"},
		{"https://EXAMPLE.COM.:443/a#fragment", "https://example.com/a"},
		{"http://127.0.0.1:80/", "http://127.0.0.1/"},
		{"https://[::ffff:127.0.0.1]/", "https://[::ffff:127.0.0.1]/"},
	} {
		r, e := Analyze(tt.in)
		if e != nil || r.URL != tt.out {
			t.Fatalf("%s: %+v %v", tt.in, r, e)
		}
	}
	for _, s := range []string{"https://example.com:", "https://[fe80::1%25en0]/"} {
		if _, e := Analyze(s); e == nil {
			t.Fatal(s)
		}
	}
}
