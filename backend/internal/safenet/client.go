package safenet

import (
	"context"
	"crypto/tls"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"time"
)

const (
	maxDialAttempts    = 3
	dialAttemptTimeout = 1500 * time.Millisecond
)

type gate struct {
	lookup func(context.Context, string, string) ([]netip.Addr, error)
	dial   func(context.Context, string, string) (net.Conn, error)
}

func (g gate) dialContext(ctx context.Context, network, address string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(address)
	if err != nil || (port != "80" && port != "443") || !validHost(host) {
		return nil, ErrBlocked
	}
	ips, err := g.resolvePublicAddresses(ctx, host)
	if err != nil {
		return nil, err
	}
	ordered := interleaveAddressFamilies(ips)
	for i, ip := range ordered {
		if i == maxDialAttempts {
			break
		}
		attempt, cancel := context.WithTimeout(ctx, dialAttemptTimeout)
		conn, e := g.dial(attempt, "tcp", net.JoinHostPort(ip.String(), port))
		cancel()
		if e != nil {
			err = e
			continue
		}
		peer, _, e := net.SplitHostPort(conn.RemoteAddr().String())
		peerIP, pErr := netip.ParseAddr(peer)
		if e != nil || pErr != nil || peerIP.Unmap() != ip.Unmap() {
			conn.Close()
			return nil, ErrBlocked
		}
		return conn, nil
	}
	return nil, err
}

type guardedTransport struct{ base *http.Transport }

func (t guardedTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	if err := ValidateURL(r.URL); err != nil {
		return nil, err
	}
	if r.Method != http.MethodGet || r.Body != nil || r.Host != "" && r.Host != r.URL.Host {
		return nil, ErrBlocked
	}
	return t.base.RoundTrip(r)
}
func transport(g gate) *http.Transport {
	return &http.Transport{
		Proxy:                  nil,
		DialContext:            g.dialContext,
		DisableKeepAlives:      true,
		DisableCompression:     true,
		ForceAttemptHTTP2:      false,
		TLSNextProto:           map[string]func(string, *tls.Conn) http.RoundTripper{},
		TLSClientConfig:        &tls.Config{MinVersion: tls.VersionTLS12},
		TLSHandshakeTimeout:    3 * time.Second,
		ResponseHeaderTimeout:  4 * time.Second,
		MaxResponseHeaderBytes: 16 * 1024,
		MaxConnsPerHost:        4,
	}
}
func NewClient() *http.Client {
	resolverGate := gate{dial: (&net.Dialer{Timeout: 3 * time.Second}).DialContext}
	resolverClient := newDoHClient(resolverGate)
	return newClient(dohLookup(resolverClient))
}

func NewSystemClient() *http.Client { return newClient(net.DefaultResolver.LookupNetIP) }
func newClient(lookup func(context.Context, string, string) ([]netip.Addr, error)) *http.Client {
	g := gate{lookup: lookup, dial: (&net.Dialer{Timeout: 3 * time.Second}).DialContext}
	return &http.Client{
		Transport: guardedTransport{transport(g)},
		Timeout:   6 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
}

func (g gate) resolvePublicAddresses(ctx context.Context, host string) ([]netip.Addr, error) {
	var err error
	var ips []netip.Addr
	if ip, e := netip.ParseAddr(host); e == nil {
		ips = []netip.Addr{ip}
	} else {
		dnsCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		// Точка в конце исключает поиск имени через локальные DNS-суффиксы.
		ips, err = g.lookup(dnsCtx, "ip", host+".")
		cancel()
		if err != nil {
			return nil, fmt.Errorf("%w: %w", ErrDNS, err)
		}
	}
	if len(ips) == 0 || len(ips) > 64 {
		return nil, ErrDNS
	}
	// Смешанный ответ с внутренним IP отклоняется целиком до первого соединения.
	for _, ip := range ips {
		if !publicIP(ip) {
			return nil, ErrBlocked
		}
	}
	return ips, nil
}

func interleaveAddressFamilies(ips []netip.Addr) []netip.Addr {
	// Недоступный IPv6 не должен занимать все попытки подключения.
	var v4, v6 []netip.Addr
	for _, ip := range ips {
		if ip.Is4() {
			v4 = append(v4, ip)
		} else {
			v6 = append(v6, ip)
		}
	}
	ordered := make([]netip.Addr, 0, len(ips))
	for len(v4) > 0 || len(v6) > 0 {
		if len(v4) > 0 {
			ordered = append(ordered, v4[0])
			v4 = v4[1:]
		}
		if len(v6) > 0 {
			ordered = append(ordered, v6[0])
			v6 = v6[1:]
		}
	}
	return ordered
}
