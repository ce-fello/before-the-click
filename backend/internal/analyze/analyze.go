package analyze

import (
	"net/netip"
	"strings"
	"unicode"

	"golang.org/x/net/idna"
	"golang.org/x/net/publicsuffix"

	"qr-inspector/internal/confusable"
)

type Finding struct {
	Code       string   `json:"code"`
	Severity   string   `json:"severity"`
	Message    string   `json:"message"`
	Domain     string   `json:"domain,omitempty"`
	Stage      string   `json:"stage,omitempty"`
	Step       int      `json:"step"`
	Positions  []int    `json:"positions,omitempty"`
	Characters []string `json:"characters,omitempty"`
}
type Observation struct {
	URL              string `json:"url"`
	Domain           string `json:"domain"`
	RegisteredDomain string `json:"registered_domain"`
	Step             int    `json:"step"`
	Reached          bool   `json:"reached"`
}
type Result struct {
	Domains               []Observation `json:"domains,omitempty"`
	FinalUnicodeHost      string        `json:"final_unicode_host,omitempty"`
	RegisteredDomain      string        `json:"registered_domain,omitempty"`
	FinalRegisteredDomain string        `json:"final_registered_domain,omitempty"`
	ExpectedChecked       bool          `json:"expected_checked"`
	Risk                  string        `json:"risk"`
	Comparisons           []Comparison  `json:"comparisons,omitempty"`
	URL                   string        `json:"normalized_url"`
	ASCIIHost             string        `json:"ascii_host"`
	UnicodeHost           string        `json:"unicode_host"`
	Verdict               string        `json:"verdict"`
	Findings              []Finding     `json:"findings"`
	RedirectStatus        string        `json:"redirect_status"`
}

func Analyze(raw string) (Result, error) {
	r := Result{Risk: "no_signals", Verdict: "no_signals", Findings: []Finding{}, RedirectStatus: "not_requested"}
	parsed, asciiHost, unicodeHost, err := normalizeURL(raw)
	if err != nil {
		return r, err
	}
	r.ASCIIHost = asciiHost
	r.UnicodeHost = unicodeHost
	r.RegisteredDomain = RegisteredDomain(asciiHost)
	r.URL = parsed.String()
	if parsed.Scheme == "http" {
		r.addWarning("plain_http", "Адрес использует HTTP без шифрования соединения")
	}
	r.findMixedScripts()
	r.findBrandLookalike()
	return r, nil
}

func (r *Result) addWarning(code, message string) *Finding {
	r.Findings = append(r.Findings, Finding{Code: code, Severity: "warning", Message: message, Domain: r.UnicodeHost, Stage: "input"})
	r.Verdict = "caution"
	r.Risk = "caution"
	return &r.Findings[len(r.Findings)-1]
}

func (r *Result) findMixedScripts() {
	offset := 0
	for _, label := range strings.Split(r.UnicodeHost, ".") {
		latin, cyrillic, greek := false, false, false
		for _, c := range label {
			latin = latin || unicode.In(c, unicode.Latin)
			cyrillic = cyrillic || unicode.In(c, unicode.Cyrillic)
			greek = greek || unicode.In(c, unicode.Greek)
		}
		if (latin && cyrillic) || (latin && greek) || (cyrillic && greek) {
			f := r.addWarning("mixed_scripts", "В одной части домена смешаны разные алфавиты. Проверьте написание")
			for pos, c := range []rune(label) {
				if unicode.In(c, unicode.Cyrillic, unicode.Greek) {
					f.Positions = append(f.Positions, offset+pos+1)
					f.Characters = append(f.Characters, character(string(c)))
				}
			}
		}
		offset += len([]rune(label)) + 1
	}
}

func (r *Result) findBrandLookalike() {
	offset := 0
	for _, label := range strings.Split(r.UnicodeHost, ".") {
		for _, brand := range []string{"sberbank", "paypal", "apple", "google"} {
			if label != brand && confusable.Skeleton(label) == confusable.Skeleton(brand) {
				f := r.addWarning("brand_lookalike", "Домен содержит символы, похожие на написание известного бренда. Сверьте адрес с официальным источником")
				for _, d := range differences(label, brand, offset) {
					if d.Actual != "" {
						f.Positions = append(f.Positions, d.Position)
						f.Characters = append(f.Characters, character(d.Actual))
					}
				}
				return
			}
		}
		offset += len([]rune(label)) + 1
	}
	return
}

func RegisteredDomain(ascii string) string {
	if _, err := netip.ParseAddr(ascii); err == nil {
		return ""
	}
	base, err := publicsuffix.EffectiveTLDPlusOne(ascii)
	if err != nil {
		return ascii
	}
	decoded, err := idna.Lookup.ToUnicode(base)
	if err != nil {
		return base
	}
	return decoded
}

func (r *Result) At(stage string, step int) {
	for i := range r.Findings {
		r.Findings[i].Stage = stage
		r.Findings[i].Step = step
	}
	for i := range r.Comparisons {
		r.Comparisons[i].Stage = stage
		r.Comparisons[i].Step = step
	}
}
