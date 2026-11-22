package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/url"
	"strings"
	"time"

	"qr-inspector/internal/analyze"
	"qr-inspector/internal/redirect"
)

func Handler() http.Handler { return WithChecker(nil) }

type Checker interface {
	Check(context.Context, string) redirect.Result
}

func WithChecker(checker Checker) http.Handler {
	mux := http.NewServeMux()
	slots := make(chan struct{}, 4)
	usage := newUsage()
	mux.HandleFunc("GET /metrics", usage.metrics)
	mux.HandleFunc("GET /api/v1/examples", func(w http.ResponseWriter, r *http.Request) {
		type example struct {
			Expected    string `json:"expected_domain"`
			Label       string `json:"label"`
			URL         string `json:"url"`
			Follow      bool   `json:"follow"`
			Description string `json:"description"`
		}
		examples := []example{
			{"sberbank.example", "Подмена буквы", "https://sberbаnk.example", false, "Посмотрите, как выглядит похожий домен"},
			{"example.com", "Адрес без подмены", "https://example.com", false, "Как выглядит результат без найденных признаков"},
			{"github.com", "Переход на HTTPS", "http://github.com", true, "Проследите переадресацию публичного сайта"},
		}
		reply(w, 200, examples)
	})
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { reply(w, 200, map[string]string{"status": "ok"}) })
	api := &apiHandler{checker: checker, slots: slots, usage: usage}
	mux.HandleFunc("POST /api/v1/analyze", api.analyze)
	return mux
}

type apiHandler struct {
	checker Checker
	slots   chan struct{}
	usage   *usage
}

func (api *apiHandler) analyze(w http.ResponseWriter, r *http.Request) {
	if !validAnalysisHeaders(w, r) {
		return
	}
	release, allowed := api.usage.acquire(r.RemoteAddr, time.Now())
	if !allowed {
		w.Header().Set("Retry-After", "2")
		reply(w, 429, map[string]string{"error": "Слишком много проверок с этого устройства. Дождитесь завершения текущей или повторите через несколько секунд"})
		return
	}
	defer release()
	select {
	case api.slots <- struct{}{}:
		defer func() { <-api.slots }()
	default:
		reply(w, 429, map[string]string{"error": "Сейчас выполняется несколько проверок. Попробуйте через несколько секунд"})
		return
	}
	in, ok := readAnalysisRequest(w, r)
	if !ok {
		return
	}
	if in.Follow && api.checker == nil {
		reply(w, 400, map[string]string{"error": "Проверка переходов недоступна. Можно проверить написание адреса без обращения к сайту"})
		return
	}
	result, err := analyze.Analyze(in.URL)
	if err != nil {
		reply(w, 400, map[string]string{"error": err.Error(), "field": "url"})
		return
	}
	expected := ""
	if strings.TrimSpace(in.Expected) != "" {
		expected, err = analyze.NormalizeExpected(in.Expected)
		if err != nil {
			reply(w, 400, map[string]string{"error": err.Error(), "field": "expected"})
			return
		}
		result.CompareExpected(expected, "input")
	}
	if in.Follow {
		chain := api.checker.Check(r.Context(), result.URL)
		enrichWithChain(&result, chain, expected)
		result.Summarize()
		reply(w, 200, struct {
			analyze.Result
			Chain redirect.Result `json:"chain"`
		}{result, chain})
		return
	}
	result.Summarize()
	reply(w, 200, result)
}

func reply(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

type analysisRequest struct {
	URL      string `json:"url"`
	Expected string `json:"expected_domain"`
	Follow   bool   `json:"follow_redirects"`
}

func readAnalysisRequest(w http.ResponseWriter, r *http.Request) (analysisRequest, bool) {
	r.Body = http.MaxBytesReader(w, r.Body, 16*1024)
	var in analysisRequest
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(&in); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			reply(w, 413, map[string]string{"error": "Запрос слишком большой"})
			return in, false
		}
		reply(w, 400, map[string]string{"error": "Некорректный JSON"})
		return in, false
	}
	if dec.Decode(&struct{}{}) != io.EOF {
		reply(w, 400, map[string]string{"error": "Ожидается один JSON-объект"})
		return in, false
	}
	return in, true
}

func validAnalysisHeaders(w http.ResponseWriter, r *http.Request) bool {
	media, _, mediaErr := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if mediaErr != nil || media != "application/json" {
		reply(w, 415, map[string]string{"error": "Ожидается application/json"})
		return false
	}
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	origin, originErr := url.Parse(r.Header.Get("Origin"))
	if r.Header.Get("Sec-Fetch-Site") == "cross-site" || r.Header.Get("Origin") != "" && (originErr != nil || origin.Host != r.Host || origin.Scheme != scheme) {
		reply(w, 403, map[string]string{"error": "Запрос разрешён только со страницы приложения"})
		return false
	}
	return true
}
