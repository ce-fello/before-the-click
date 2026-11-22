package main

import "testing"

func TestListenConfiguration(t *testing.T) {
	for _, tt := range []struct {
		env map[string]string
		ok  bool
	}{
		{nil, true},
		{map[string]string{"BIND_IP": "0.0.0.0"}, false},
		{map[string]string{"TLS_CERT": "cert"}, false},
		{map[string]string{"BIND_IP": "localhost"}, false},
		{map[string]string{"PORT": "0"}, false},
		{map[string]string{"BIND_IP": "0.0.0.0", "PORT": "8443", "TLS_CERT": "cert", "TLS_KEY": "key", "PUBLIC_ORIGIN": "https://192.168.1.50:8443"}, true},
		{map[string]string{"TLS_CERT": "cert", "TLS_KEY": "key", "PUBLIC_ORIGIN": "http://site.com"}, false},
		{map[string]string{"TLS_CERT": "cert", "TLS_KEY": "key", "PUBLIC_ORIGIN": "https://site.com/path"}, false},
		{map[string]string{"TLS_CERT": "cert", "TLS_KEY": "key", "PUBLIC_ORIGIN": "https://user@site.com"}, false},
	} {
		_, err := loadConfig(func(k string) string { return tt.env[k] })
		if (err == nil) != tt.ok {
			t.Fatal(tt.env, err)
		}
	}
}

func TestDirectHTTPSPortsAgree(t *testing.T) {
	for _, tt := range []struct {
		port, origin string
		valid        bool
	}{
		{"8444", "https://192.168.1.50:8443", false},
		{"8443", "https://192.168.1.50:8443", true},
		{"443", "https://example.com", true},
		{"8443", "https://example.com", false},
		{"443", "https://example.com:65536", false},
	} {
		env := map[string]string{"BIND_IP": "0.0.0.0", "PORT": tt.port, "PUBLIC_ORIGIN": tt.origin, "TLS_CERT": "cert", "TLS_KEY": "key"}
		_, err := loadConfig(func(k string) string { return env[k] })
		if (err == nil) != tt.valid {
			t.Fatal(tt, err)
		}
	}
}
