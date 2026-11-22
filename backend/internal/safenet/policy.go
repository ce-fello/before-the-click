package safenet

import (
	"errors"
	"net/netip"
	"net/url"
	"strings"
)

var ErrBlocked = errors.New("destination blocked by network policy")
var ErrDNS = errors.New("DNS resolution failed")

// Специальные диапазоны IANA от 16.11.2026 исключены даже при глобальной доступности.
var denied = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"), netip.MustParsePrefix("10.0.0.0/8"), netip.MustParsePrefix("100.64.0.0/10"),
	netip.MustParsePrefix("127.0.0.0/8"), netip.MustParsePrefix("169.254.0.0/16"), netip.MustParsePrefix("172.16.0.0/12"),
	netip.MustParsePrefix("192.0.0.0/24"), netip.MustParsePrefix("192.0.2.0/24"), netip.MustParsePrefix("192.31.196.0/24"),
	netip.MustParsePrefix("192.52.193.0/24"), netip.MustParsePrefix("192.88.99.0/24"), netip.MustParsePrefix("192.168.0.0/16"),
	netip.MustParsePrefix("192.175.48.0/24"), netip.MustParsePrefix("198.18.0.0/15"), netip.MustParsePrefix("198.51.100.0/24"),
	netip.MustParsePrefix("203.0.113.0/24"), netip.MustParsePrefix("224.0.0.0/4"), netip.MustParsePrefix("240.0.0.0/4"),
	netip.MustParsePrefix("168.63.129.16/32"), // Azure platform virtual IP.
	netip.MustParsePrefix("2001::/23"), netip.MustParsePrefix("2001:db8::/32"), netip.MustParsePrefix("2002::/16"),
	netip.MustParsePrefix("2620:4f:8000::/48"), netip.MustParsePrefix("3fff::/20"),
}
var v6Global = netip.MustParsePrefix("2000::/3")

func publicIP(ip netip.Addr) bool {
	if !ip.IsValid() || ip.Zone() != "" || ip.Is4In6() || !ip.IsGlobalUnicast() {
		return false
	}
	if ip.Is6() && !v6Global.Contains(ip) {
		return false
	}
	for _, p := range denied {
		if p.Contains(ip) {
			return false
		}
	}
	return true
}
func validHost(host string) bool {
	if ip, err := netip.ParseAddr(host); err == nil {
		return publicIP(ip)
	}
	if len(host) > 253 || !strings.Contains(host, ".") {
		return false
	}
	for _, suffix := range []string{"localhost", "local", "internal", "home.arpa", "test", "invalid", "example", "onion", "alt"} {
		if host == suffix || strings.HasSuffix(host, "."+suffix) {
			return false
		}
	}
	numeric := true
	for _, label := range strings.Split(host, ".") {
		if len(label) == 0 || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return false
		}
		hex := strings.HasPrefix(label, "0x")
		for _, c := range label {
			if !((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-') {
				return false
			}
			if (c < '0' || c > '9') && !hex {
				numeric = false
			}
		}
	}
	return !numeric
}

func ValidateURL(u *url.URL) error {
	if u == nil || u.User != nil || u.Opaque != "" || u.Fragment != "" || u.Host == "" {
		return ErrBlocked
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return ErrBlocked
	}
	if u.Port() != "" && ((u.Scheme == "http" && u.Port() != "80") || (u.Scheme == "https" && u.Port() != "443")) {
		return ErrBlocked
	}
	if strings.HasSuffix(u.Host, ":") || !validHost(strings.ToLower(u.Hostname())) {
		return ErrBlocked
	}
	return nil
}

func DeniedNetworks() []string {
	out := make([]string, len(denied))
	for i, p := range denied {
		out[i] = p.String()
	}
	return out
}
