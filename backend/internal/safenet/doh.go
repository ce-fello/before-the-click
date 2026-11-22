package safenet

import (
	"context"
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"
)

const dohEndpoint = "https://1.1.1.1/dns-query"

type dnsReply struct {
	Status   int
	TC       bool
	Question []struct {
		Name string
		Type int
	}
	Answer []struct {
		Name string
		Type int
		Data string
	}
}

func dohLookup(client *http.Client) func(context.Context, string, string) ([]netip.Addr, error) {
	return func(ctx context.Context, network, host string) ([]netip.Addr, error) {
		host = strings.TrimSuffix(host, ".")
		if network != "ip" || !validHost(host) {
			return nil, ErrBlocked
		}
		type answer struct {
			ips []netip.Addr
			err error
		}
		ctx, cancel := context.WithCancel(ctx)
		defer cancel()
		answers := make(chan answer, 2)
		for _, kind := range []string{"A", "AAAA"} {
			go func(kind string) {
				ips, err := dnsQuery(ctx, client, host, kind)
				answers <- answer{ips, err}
			}(kind)
		}
		ips := []netip.Addr{}
		for range 2 {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case answer := <-answers:
				if answer.err != nil {
					return nil, answer.err
				}
				ips = append(ips, answer.ips...)
			}
		}
		return ips, nil
	}
}
func dnsQuery(ctx context.Context, client *http.Client, host, kind string) ([]netip.Addr, error) {
	request, err := http.NewRequestWithContext(ctx, "GET", dohEndpoint+"?"+url.Values{"name": {host}, "type": {kind}}.Encode(), nil)
	if err != nil {
		return nil, ErrDNS
	}
	request.Header.Set("Accept", "application/dns-json")
	response, err := client.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	media, _, _ := mime.ParseMediaType(response.Header.Get("Content-Type"))
	if response.StatusCode != 200 || media != "application/dns-json" {
		return nil, ErrDNS
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, 65537))
	if err != nil {
		return nil, err
	}
	if len(data) > 65536 {
		return nil, ErrDNS
	}
	return parseDNSReply(data, host, kind)
}

type resolverTransport struct{ base *http.Transport }

func (t resolverTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Scheme != "https" || r.URL.Host != "1.1.1.1" || r.URL.Path != "/dns-query" {
		return nil, ErrBlocked
	}
	if r.URL.RawPath != "" || r.URL.User != nil || r.Method != http.MethodGet || r.Body != nil {
		return nil, ErrBlocked
	}
	if r.Host != "" && r.Host != "1.1.1.1" {
		return nil, ErrBlocked
	}
	return t.base.RoundTrip(r)
}
func newDoHClient(g gate) *http.Client {
	base := transport(g)
	base.DisableKeepAlives = false
	base.MaxIdleConns = 2
	base.MaxIdleConnsPerHost = 2
	base.MaxConnsPerHost = 2
	base.IdleConnTimeout = 30 * time.Second
	return &http.Client{
		Transport: resolverTransport{base},
		Timeout:   2 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
}

func parseDNSReply(data []byte, host, kind string) ([]netip.Addr, error) {
	var reply dnsReply
	if json.Unmarshal(data, &reply) != nil || reply.Status != 0 || reply.TC || len(reply.Question) != 1 {
		return nil, ErrDNS
	}
	expectedType := 1
	if kind == "AAAA" {
		expectedType = 28
	}
	if strings.TrimSuffix(strings.ToLower(reply.Question[0].Name), ".") != host || reply.Question[0].Type != expectedType {
		return nil, ErrDNS
	}
	ips := []netip.Addr{}
	for _, answer := range reply.Answer {
		if answer.Type != 1 && answer.Type != 28 {
			continue
		}
		ip, err := netip.ParseAddr(answer.Data)
		if err != nil || answer.Type == 1 && !ip.Is4() || answer.Type == 28 && !ip.Is6() {
			return nil, ErrDNS
		}
		ips = append(ips, ip)
	}
	return ips, nil
}
