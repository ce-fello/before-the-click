package redirect

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"time"

	"golang.org/x/net/publicsuffix"

	"qr-inspector/internal/analyze"
	"qr-inspector/internal/safenet"
)

const (
	maxRedirects = 8
	chainTimeout = 12 * time.Second
)

type Hop struct {
	URL    string `json:"url"`
	Status int    `json:"status"`
}
type Target struct {
	URL     string `json:"url"`
	Step    int    `json:"step"`
	Reached bool   `json:"reached"`
}
type Result struct {
	Status          string            `json:"status"`
	Code            string            `json:"code"`
	Reason          string            `json:"reason"`
	Hops            []Hop             `json:"hops"`
	Findings        []analyze.Finding `json:"findings"`
	FinalURL        string            `json:"final_url,omitempty"`
	LastResponseURL string            `json:"last_response_url,omitempty"`
	PendingURL      string            `json:"pending_url,omitempty"`
	Targets         []Target          `json:"targets"`
	DurationMS      int64             `json:"duration_ms"`
}
type doer interface {
	Do(*http.Request) (*http.Response, error)
}
type Checker struct{ client doer }

func New() *Checker              { return &Checker{client: safenet.NewClient()} }
func NewWithSystemDNS() *Checker { return &Checker{client: safenet.NewSystemClient()} }
func (c *Checker) Check(ctx context.Context, raw string) (out Result) {
	started := time.Now()
	defer func() { out.DurationMS = time.Since(started).Milliseconds() }()
	ctx, cancel := context.WithTimeout(ctx, chainTimeout)
	defer cancel()
	out = Result{Status: "failed", Hops: []Hop{}, Findings: []analyze.Finding{}}
	seen := map[string]bool{}
	findingCodes := map[string]bool{}
	add := func(f analyze.Finding) {
		key := f.Code + "|" + f.Domain + "|" + fmt.Sprint(f.Step)
		if !findingCodes[key] {
			out.Findings = append(out.Findings, f)
			findingCodes[key] = true
		}
	}
	var previous *url.URL
	for i := 0; i <= maxRedirects+1; i++ {
		out.PendingURL = raw
		out.Targets = append(out.Targets, Target{URL: raw, Step: i})
		a, err := analyze.Analyze(raw)
		if err != nil {
			out.Status = "blocked"
			out.Code = "invalid_redirect"
			out.Reason = "Переход содержит недопустимый адрес"
			return
		}
		out.PendingURL = a.URL
		out.Targets[i].URL = a.URL
		a.At("hop", i)
		for _, f := range a.Findings {
			add(f)
		}
		u, _ := url.Parse(a.URL)
		if i == maxRedirects+1 {
			out.Status, out.Code, out.Reason = "limit", "redirect_limit", "Превышен предел в восемь переадресаций"
			return
		}
		if err = safenet.ValidateURL(u); err != nil {
			out.Status = "blocked"
			out.Code = "network_policy"
			out.Reason = "Этот адрес нельзя проверить: разрешены только публичные сайты по HTTP/80 и HTTPS/443"
			return
		}
		if previous != nil {
			if previous.Scheme == "https" && u.Scheme == "http" {
				add(analyze.Finding{
					Code:     "https_downgrade",
					Severity: "warning",
					Message:  "Переход переводит соединение с HTTPS на незашифрованный HTTP",
					Domain:   a.UnicodeHost,
					Stage:    "hop",
					Step:     i,
				})
			}
			if site(previous.Hostname()) != site(u.Hostname()) {
				add(analyze.Finding{
					Code:     "domain_changed",
					Severity: "info",
					Message:  "Во время переадресации изменился основной домен. Сверьте конечный адрес с ожидаемым",
					Domain:   a.UnicodeHost,
					Stage:    "hop",
					Step:     i,
				})
			}
		}
		if seen[a.URL] {
			out.Status = "limit"
			out.Code = "redirect_loop"
			out.Reason = "Обнаружен цикл переадресаций"
			return
		}
		seen[a.URL] = true
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, a.URL, nil)
		if err != nil {
			out.Code = "invalid_redirect"
			out.Reason = "Не удалось разобрать адрес перехода"
			return
		}
		req.Header.Set("User-Agent", "DoKlika-LinkChecker/1.0")
		response, err := c.client.Do(req)
		if err != nil {
			out.setConnectionError(err)
			return
		}
		response.Body.Close()
		out.Targets[i].Reached = true
		out.LastResponseURL = a.URL
		out.PendingURL = ""
		out.Hops = append(out.Hops, Hop{a.URL, response.StatusCode})
		switch response.StatusCode {
		case 301, 302, 303, 307, 308:
			target, e := response.Location()
			if e != nil {
				out.Code = "invalid_redirect"
				out.Reason = "Сайт вернул переадресацию без корректного адреса"
				return
			}
			raw = target.String()
			previous = u
		default:
			if response.StatusCode < 200 || response.StatusCode >= 300 {
				out.Code = "http_error"
				out.Reason = "Сайт не разрешил проверку или вернул ошибку. Это не определяет его безопасность"
				return
			}
			out.Status = "complete"
			out.Code = "complete"
			out.FinalURL = a.URL
			out.Reason = "Цепочка HTTP-переадресаций проверена. Содержимое страницы не анализировалось"
			return
		}
	}
	out.Status = "limit"
	out.Code = "redirect_limit"
	out.Reason = "Превышен предел в восемь переадресаций"
	return
}
func site(host string) string {
	if s, e := publicsuffix.EffectiveTLDPlusOne(host); e == nil {
		return s
	}
	return host
}

func (out *Result) setConnectionError(err error) {
	out.Code = "connection_failed"
	out.Reason = "Не удалось связаться с сайтом. Попробуйте позже"
	var timeout net.Error
	var certificate *tls.CertificateVerificationError
	switch {
	case errors.Is(err, safenet.ErrBlocked):
		out.Status = "blocked"
		out.Code = "network_policy"
		out.Reason = "Сайт указывает на внутренний или служебный адрес. Запрос заблокирован"
	case errors.Is(err, context.Canceled):
		out.Code = "cancelled"
		out.Reason = "Проверка отменена"
	case errors.As(err, &timeout) && timeout.Timeout():
		out.Code = "timeout"
		out.Reason = "Сайт не ответил за отведённое время"
	case errors.Is(err, safenet.ErrDNS):
		out.Code = "dns_failed"
		out.Reason = "Не удалось определить адрес сайта. Проверьте написание домена"
	case errors.As(err, &certificate):
		out.Code = "tls_invalid"
		out.Reason = "Сертификат сайта не прошёл проверку. Соединение остановлено"
	}
}
