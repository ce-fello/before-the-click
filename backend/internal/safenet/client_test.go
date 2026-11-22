package safenet

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestIPPolicy(t *testing.T) {
	for _, s := range []string{"0.0.0.0", "10.0.0.1", "100.100.100.200", "127.0.0.1", "169.254.169.254", "172.16.1.1", "192.168.0.1", "192.0.0.9", "192.0.2.1", "192.88.99.1", "198.18.0.1", "198.51.100.1", "203.0.113.1", "224.0.0.1", "255.255.255.255", "168.63.129.16", "::", "::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::7f00:1", "64:ff9b:1::a00:1", "fc00::1", "fe80::1", "fe80::1%en0", "ff02::1", "2001::1", "2001:db8::1", "2002:7f00:1::", "3fff::1"} {
		t.Run(s, func(t *testing.T) {
			if publicIP(netip.MustParseAddr(s)) {
				t.Fatal("accepted reserved IP")
			}
		})
	}
	for _, s := range []string{"1.1.1.1", "8.8.8.8", "93.184.216.34", "2606:4700:4700::1111", "2001:4860:4860::8888"} {
		if !publicIP(netip.MustParseAddr(s)) {
			t.Fatal(s)
		}
	}
}
func TestURLPolicy(t *testing.T) {
	for _, raw := range []string{"ftp://example.com", "http://user:pass@example.com", "http://example.com:8080", "https://example.com:80", "http://localhost", "http://foo.local", "http://metadata.google.internal", "http://2130706433", "http://127.1", "http://0177.0.0.1", "http://0x7f000001", "http://0x7f.0.0.1", "http://[::1]", "http://[::ffff:127.0.0.1]", "http://example.com:", "http://example.com/#fragment"} {
		t.Run(raw, func(t *testing.T) {
			u, e := url.Parse(raw)
			if e == nil && ValidateURL(u) == nil {
				t.Fatal("accepted", raw)
			}
		})
	}
	for _, raw := range []string{"https://example.com/path?x=1", "http://1.1.1.1", "https://[2606:4700:4700::1111]"} {
		u, _ := url.Parse(raw)
		if e := ValidateURL(u); e != nil {
			t.Fatal(raw, e)
		}
	}
}

type peerConn struct {
	net.Conn
	peer string
}

func (c peerConn) RemoteAddr() net.Addr { a, _ := net.ResolveTCPAddr("tcp", c.peer); return a }
func TestRebindingPinsAddressAndRechecks(t *testing.T) {
	calls, dials := 0, 0
	g := gate{lookup: func(ctx context.Context, network, host string) ([]netip.Addr, error) {
		calls++
		if host != "example.com." || network != "ip" {
			t.Fatalf("lookup %s %s", network, host)
		}
		if calls == 1 {
			return []netip.Addr{netip.MustParseAddr("93.184.216.34")}, nil
		}
		return []netip.Addr{netip.MustParseAddr("127.0.0.1")}, nil
	}, dial: func(ctx context.Context, network, addr string) (net.Conn, error) {
		dials++
		if addr != "93.184.216.34:443" {
			t.Fatal("hostname was re-resolved or wrong address", addr)
		}
		a, b := net.Pipe()
		b.Close()
		return peerConn{a, addr}, nil
	}}
	conn, e := g.dialContext(context.Background(), "tcp", "example.com:443")
	if e != nil {
		t.Fatal(e)
	}
	conn.Close()
	_, e = g.dialContext(context.Background(), "tcp", "example.com:443")
	if !errors.Is(e, ErrBlocked) || calls != 2 || dials != 1 {
		t.Fatalf("calls=%d dials=%d error=%v", calls, dials, e)
	}
}
func TestDNSAnswersFailClosed(t *testing.T) {
	for _, ips := range [][]netip.Addr{nil, {netip.MustParseAddr("8.8.8.8"), netip.MustParseAddr("10.0.0.1")}, {netip.MustParseAddr("8.8.8.8"), netip.MustParseAddr("::ffff:127.0.0.1")}, {netip.MustParseAddr("fc00::1")}} {
		g := gate{lookup: func(context.Context, string, string) ([]netip.Addr, error) { return ips, nil }, dial: func(context.Context, string, string) (net.Conn, error) {
			t.Fatal("dial on unsafe DNS answer")
			return nil, nil
		}}
		if _, e := g.dialContext(context.Background(), "tcp", "example.com:443"); e == nil {
			t.Fatal("accepted unsafe answer")
		}
	}
}
func TestNoDNSForLiteralAndPeerMismatch(t *testing.T) {
	g := gate{lookup: func(context.Context, string, string) ([]netip.Addr, error) {
		t.Fatal("unexpected DNS")
		return nil, nil
	}, dial: func(context.Context, string, string) (net.Conn, error) {
		a, b := net.Pipe()
		b.Close()
		return peerConn{a, "127.0.0.1:80"}, nil
	}}
	if _, e := g.dialContext(context.Background(), "tcp", "8.8.8.8:80"); !errors.Is(e, ErrBlocked) {
		t.Fatal(e)
	}
	if _, e := g.dialContext(context.Background(), "tcp", "127.0.0.1:80"); !errors.Is(e, ErrBlocked) {
		t.Fatal(e)
	}
}
func TestCancellationAndDNSFailure(t *testing.T) {
	g := gate{lookup: func(ctx context.Context, _, _ string) ([]netip.Addr, error) { <-ctx.Done(); return nil, ctx.Err() }, dial: func(context.Context, string, string) (net.Conn, error) {
		t.Fatal("dial after cancelled DNS")
		return nil, nil
	}}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, e := g.dialContext(ctx, "tcp", "example.com:443"); !errors.Is(e, context.Canceled) {
		t.Fatal(e)
	}
	g.lookup = func(context.Context, string, string) ([]netip.Addr, error) { return nil, errors.New("not found") }
	if _, e := g.dialContext(context.Background(), "tcp", "example.com:443"); !errors.Is(e, ErrDNS) {
		t.Fatal(e)
	}
}
func TestTransportTLSHostProxyAndRedirect(t *testing.T) {
	t.Setenv("HTTP_PROXY", "http://127.0.0.1:1")
	t.Setenv("HTTPS_PROXY", "http://127.0.0.1:1")
	var receivedHost, sni string
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		receivedHost = r.Host
		sni = r.TLS.ServerName
		w.Header().Set("Location", "http://127.0.0.1/")
		w.Header().Set("Set-Cookie", "session=secret")
		w.WriteHeader(302)
	}))
	defer server.Close()
	g := gate{lookup: func(context.Context, string, string) ([]netip.Addr, error) {
		return []netip.Addr{netip.MustParseAddr("93.184.216.34")}, nil
	}, dial: func(ctx context.Context, network, addr string) (net.Conn, error) {
		if addr != "93.184.216.34:443" {
			t.Fatal(addr)
		}
		conn, e := (&net.Dialer{}).DialContext(ctx, network, server.Listener.Addr().String())
		if e != nil {
			return nil, e
		}
		return peerConn{conn, addr}, nil
	}}
	base := transport(g)
	if base.Proxy != nil || !base.DisableKeepAlives || base.TLSClientConfig.InsecureSkipVerify {
		t.Fatal("unsafe transport configuration")
	}
	client := &http.Client{Transport: guardedTransport{base}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }, Timeout: time.Second}
	_, e := client.Get("https://example.com")
	var certificate *tls.CertificateVerificationError
	if !errors.As(e, &certificate) {
		t.Fatalf("untrusted certificate accepted: %v", e)
	}
	roots := x509.NewCertPool()
	roots.AddCert(server.Certificate())
	base.TLSClientConfig.RootCAs = roots
	r, e := client.Get("https://example.com")
	if e != nil {
		t.Fatal(e)
	}
	r.Body.Close()
	if receivedHost != "example.com" || sni != "example.com" || r.StatusCode != 302 {
		t.Fatalf("host=%s SNI=%s status=%d", receivedHost, sni, r.StatusCode)
	}
	_, e = client.Get("https://wrong-host.com")
	if !errors.As(e, &certificate) {
		t.Fatalf("hostname verification bypassed: %v", e)
	}
}
func TestResponseHeaderLimit(t *testing.T) {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Huge", strings.Repeat("x", 20000))
		io.WriteString(w, "ok")
	}))
	defer s.Close()
	g := gate{lookup: func(context.Context, string, string) ([]netip.Addr, error) {
		return []netip.Addr{netip.MustParseAddr("8.8.8.8")}, nil
	}, dial: func(ctx context.Context, n, a string) (net.Conn, error) {
		c, e := (&net.Dialer{}).DialContext(ctx, n, s.Listener.Addr().String())
		if e != nil {
			return nil, e
		}
		return peerConn{c, a}, nil
	}}
	c := &http.Client{Transport: guardedTransport{transport(g)}, Timeout: time.Second}
	if _, e := c.Get("http://example.com"); e == nil {
		t.Fatal("oversized headers accepted")
	}
}

func TestNewClientRefusesLocalHTTPServer(t *testing.T) {
	hit := false
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { hit = true }))
	defer s.Close()
	_, err := NewClient().Get(s.URL)
	if !errors.Is(err, ErrBlocked) || hit {
		t.Fatalf("err=%v hit=%v", err, hit)
	}
}
func TestRoundTripRejectsUnsafeRequestBeforeDial(t *testing.T) {
	g := gate{lookup: func(context.Context, string, string) ([]netip.Addr, error) {
		t.Fatal("unsafe request reached DNS")
		return nil, nil
	}}
	tr := guardedTransport{transport(g)}
	for _, raw := range []string{"http://127.0.0.1/", "http://169.254.169.254/", "http://[::1]/", "https://example.com:8080/", "https://user:pass@example.com/"} {
		req, _ := http.NewRequest("GET", raw, nil)
		if _, e := tr.RoundTrip(req); !errors.Is(e, ErrBlocked) {
			t.Fatal(raw, e)
		}
	}
	req, _ := http.NewRequest("GET", "https://example.com", nil)
	req.Host = "private.internal"
	if _, e := tr.RoundTrip(req); !errors.Is(e, ErrBlocked) {
		t.Fatal(e)
	}
}

func TestRebindingOnNextHTTPConnection(t *testing.T) {
	lookups, hits := 0, 0
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		w.Header().Set("Location", "/next")
		w.WriteHeader(302)
	}))
	defer s.Close()
	g := gate{lookup: func(context.Context, string, string) ([]netip.Addr, error) {
		lookups++
		ip := "93.184.216.34"
		if lookups > 1 {
			ip = "127.0.0.1"
		}
		return []netip.Addr{netip.MustParseAddr(ip)}, nil
	}, dial: func(ctx context.Context, n, a string) (net.Conn, error) {
		if a != "93.184.216.34:80" {
			t.Fatal(a)
		}
		c, e := (&net.Dialer{}).DialContext(ctx, n, s.Listener.Addr().String())
		if e != nil {
			return nil, e
		}
		return peerConn{c, a}, nil
	}}
	c := &http.Client{Transport: guardedTransport{transport(g)}, Timeout: time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	first, e := c.Get("http://example.com/start")
	if e != nil {
		t.Fatal(e)
	}
	first.Body.Close()
	next, e := first.Location()
	if e != nil {
		t.Fatal(e)
	}
	_, e = c.Get(next.String())
	if !errors.Is(e, ErrBlocked) || hits != 1 || lookups != 2 {
		t.Fatalf("hits=%d lookups=%d error=%v", hits, lookups, e)
	}
}

func TestAddressFamilyFallbackUsesOnlyValidatedIPs(t *testing.T) {
	addresses := []string{}
	g := gate{lookup: func(context.Context, string, string) ([]netip.Addr, error) {
		return []netip.Addr{netip.MustParseAddr("2606:4700:4700::1111"), netip.MustParseAddr("2001:4860:4860::8888"), netip.MustParseAddr("8.8.8.8")}, nil
	}, dial: func(ctx context.Context, n, a string) (net.Conn, error) {
		if _, ok := ctx.Deadline(); !ok {
			t.Fatal("unbounded connection")
		}
		addresses = append(addresses, a)
		if len(addresses) == 1 {
			return nil, errors.New("IPv4 unreachable")
		}
		x, y := net.Pipe()
		y.Close()
		return peerConn{x, a}, nil
	}}
	c, e := g.dialContext(context.Background(), "tcp", "example.com:443")
	if e != nil {
		t.Fatal(e)
	}
	c.Close()
	if len(addresses) != 2 || addresses[0] != "8.8.8.8:443" || addresses[1] != "[2606:4700:4700::1111]:443" {
		t.Fatal(addresses)
	}
}
