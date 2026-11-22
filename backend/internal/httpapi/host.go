package httpapi

import (
	"net"
	"net/http"
	"strings"
)

func LocalHostOnly(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host := r.Host
		if h, _, e := net.SplitHostPort(host); e == nil {
			host = h
		}
		if host != "127.0.0.1" && host != "localhost" && host != "[::1]" && host != "::1" {
			http.Error(w, "Unrecognized host", http.StatusForbidden)
			return
		}
		if strings.ContainsAny(r.Host, "/@\\") {
			http.Error(w, "Unrecognized host", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func OriginHostOnly(next http.Handler, authority string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.EqualFold(r.Host, authority) {
			http.Error(w, "Unrecognized host", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}
