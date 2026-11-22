package safenet

import (
	"context"
	"crypto/x509"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

type dnsRoundTrip func(*http.Request) (*http.Response, error)

func (f dnsRoundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestDoHRequestsBothFamiliesAndValidates(t *testing.T) {
	for _, bad := range []bool{false, true} {
		c := &http.Client{Transport: dnsRoundTrip(func(r *http.Request) (*http.Response, error) {
			if r.URL.Host != "1.1.1.1" || r.URL.Path != "/dns-query" || r.URL.Query().Get("name") != "example.com" || r.Header.Get("Accept") != "application/dns-json" {
				t.Error("wrong DNS request", r.URL)
			}
			kind := 1
			ip := "8.8.8.8"
			if r.URL.Query().Get("type") == "AAAA" {
				kind = 28
				ip = "2606:4700:4700::1111"
				if bad {
					return nil, errors.New("AAAA failed")
				}
			}
			data := fmt.Sprintf(`{"Status":0,"Question":[{"name":"example.com.","type":%d}],"Answer":[{"type":%d,"data":"%s"}]}`, kind, kind, ip)
			return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {"application/dns-json"}}, Body: io.NopCloser(strings.NewReader(data))}, nil
		})}
		ips, e := dohLookup(c)(context.Background(), "ip", "example.com.")
		if bad {
			if e == nil {
				t.Fatal("partial DNS answer accepted")
			}
		} else if e != nil || len(ips) != 2 {
			t.Fatal(ips, e)
		}
	}
}
func TestDoHRejectsMalformedOrOversizedResponses(t *testing.T) {
	for _, body := range []string{strings.Repeat("x", 65537), `{"Status":3}`, `{"Status":0,"TC":true}`, `{"Status":0,"Question":[{"name":"attacker.com","type":1}]}`, `{"Status":0,"Question":[{"name":"example.com","type":1}],"Answer":[{"type":1,"data":"bad"}]}`} {
		c := &http.Client{Transport: dnsRoundTrip(func(r *http.Request) (*http.Response, error) {
			return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {"application/dns-json"}}, Body: io.NopCloser(strings.NewReader(body))}, nil
		})}
		if _, e := dnsQuery(context.Background(), c, "example.com", "A"); e == nil {
			t.Fatal("invalid response accepted")
		}
	}
}

func TestResolverPoolReusesConnectionsAndRejectsOtherTargets(t *testing.T) {
	var connections atomic.Int32
	server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/dns-json")
		io.WriteString(w, `{"Status":0,"Question":[{"name":"example.com","type":1}],"Answer":[{"type":1,"data":"8.8.8.8"}]}`)
	}))
	server.Config.ConnState = func(_ net.Conn, state http.ConnState) {
		if state == http.StateNew {
			connections.Add(1)
		}
	}
	server.StartTLS()
	defer server.Close()
	g := gate{dial: func(ctx context.Context, network, address string) (net.Conn, error) {
		if address != "1.1.1.1:443" {
			t.Error(address)
		}
		conn, e := (&net.Dialer{}).DialContext(ctx, network, server.Listener.Addr().String())
		if e != nil {
			return nil, e
		}
		return peerConn{conn, address}, nil
	}}
	client := newDoHClient(g)
	base := client.Transport.(resolverTransport).base
	if base.TLSClientConfig.InsecureSkipVerify || base.Proxy != nil || base.DisableKeepAlives {
		t.Fatal("unsafe resolver transport")
	}
	roots := x509.NewCertPool()
	roots.AddCert(server.Certificate())
	base.TLSClientConfig.RootCAs = roots
	base.TLSClientConfig.ServerName = "example.com"
	defer base.CloseIdleConnections()
	for range 3 {
		if _, err := dnsQuery(context.Background(), client, "example.com", "A"); err != nil {
			t.Fatal(err)
		}
	}
	if connections.Load() != 1 {
		t.Fatal("resolver did not reuse TLS connection", connections.Load())
	}
	for _, u := range []string{"https://example.com/dns-query", "http://1.1.1.1/dns-query", "https://1.1.1.1/other", "https://1.1.1.1:443/dns-query"} {
		if _, err := client.Get(u); !errors.Is(err, ErrBlocked) {
			t.Fatal(u, err)
		}
	}
}
