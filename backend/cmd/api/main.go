package main

import (
	"context"
	"crypto/tls"
	"errors"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"syscall"
	"time"

	"qr-inspector/internal/httpapi"
	"qr-inspector/internal/redirect"
	"qr-inspector/internal/webui"
)

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	cfg, err := loadConfig(os.Getenv)
	if err != nil {
		return err
	}
	var certificate tls.Certificate
	if cfg.Cert != "" {
		certificate, err = tls.LoadX509KeyPair(cfg.Cert, cfg.Key)
		if err != nil {
			return errors.New("не удалось загрузить TLS-сертификат и ключ: " + err.Error())
		}
	}
	listener, err := net.Listen("tcp", cfg.Address)
	if err != nil {
		return errors.New("не удалось открыть " + cfg.Address + ". Возможно, приложение уже запущено. Остановите его или выберите другой PORT")
	}
	defer listener.Close()
	handler, err := newHandler(cfg, os.Getenv("DNS_MODE"))
	if err != nil {
		return err
	}
	server := &http.Server{
		Handler: handler,
		TLSConfig: &tls.Config{
			MinVersion:   tls.VersionTLS12,
			Certificates: []tls.Certificate{certificate},
		},
		ReadHeaderTimeout: 3 * time.Second,
		ReadTimeout:       5 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       30 * time.Second,
		MaxHeaderBytes:    16 * 1024,
	}
	finished := make(chan error, 1)
	go func() {
		if cfg.Cert != "" {
			finished <- server.ServeTLS(listener, "", "")
		} else {
			finished <- server.Serve(listener)
		}
	}()
	address := "http://" + listener.Addr().String()
	if cfg.Cert != "" {
		address = "https://" + listener.Addr().String()
	}
	if cfg.Origin != "" {
		address = cfg.Origin
	}
	log.Printf("До клика: %s\nДля остановки нажмите Ctrl+C.", address)
	select {
	case <-ctx.Done():
	case err := <-finished:
		if !errors.Is(err, http.ErrServerClosed) {
			server.Close()
			return err
		}
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return server.Shutdown(shutdown)
}
func main() {
	if err := run(); err != nil {
		log.Print(err)
		os.Exit(1)
	}
}

func newHandler(cfg serverConfig, dnsMode string) (http.Handler, error) {
	mux := http.NewServeMux()
	checker := redirect.New()
	if mode := dnsMode; mode == "system" {
		checker = redirect.NewWithSystemDNS()
	} else if mode != "" && mode != "cloudflare" {
		return nil, errors.New("DNS_MODE должен быть cloudflare или system")
	}
	api := httpapi.WithChecker(checker)
	mux.Handle("/api/", api)
	mux.Handle("/healthz", api)
	mux.Handle("/metrics", api)
	mux.Handle("/", webui.Handler())
	handler := httpapi.LocalHostOnly(mux)
	if cfg.Origin != "" {
		origin, _ := url.Parse(cfg.Origin)
		handler = httpapi.OriginHostOnly(mux, origin.Host)
	}
	return handler, nil
}
