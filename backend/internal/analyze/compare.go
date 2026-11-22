package analyze

import (
	"errors"
	"fmt"
	"net/netip"
	"strings"
	"unicode"

	"golang.org/x/net/publicsuffix"

	"qr-inspector/internal/confusable"
)

type Difference struct {
	Position int    `json:"position"` // Позиция с единицы по символам Unicode, не по байтам.
	Actual   string `json:"actual"`
	Expected string `json:"expected"`
	Message  string `json:"message"`
}

type Comparison struct {
	Severity     string       `json:"severity"`
	Stage        string       `json:"stage"`
	Step         int          `json:"step"`
	Status       string       `json:"status"`
	ExpectedHost string       `json:"expected_host"`
	ActualHost   string       `json:"actual_host"`
	Message      string       `json:"message"`
	Differences  []Difference `json:"differences"`
}

func NormalizeExpected(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	invalid := errors.New("Укажите домен или полную HTTP/HTTPS ссылку на ожидаемый сайт")
	if raw == "" || len(raw) > 4096 || strings.Contains(raw, "\\") {
		return "", invalid
	}
	for _, char := range raw {
		if unicode.IsSpace(char) || unicode.IsControl(char) {
			return "", invalid
		}
	}
	fullURL := strings.Contains(raw, "://")
	if !fullURL && strings.ContainsAny(raw, "/:@?#%") {
		return "", invalid
	}
	r, err := Analyze(raw)
	if err != nil {
		return "", invalid
	}
	if _, err := netip.ParseAddr(r.ASCIIHost); err == nil {
		return "", invalid
	}
	if _, err := publicsuffix.EffectiveTLDPlusOne(r.ASCIIHost); err != nil {
		return "", invalid
	}
	return r.ASCIIHost, nil
}

func CompareDomain(actual Result, expectedASCII, stage string) Comparison {
	expected, _ := Analyze("https://" + expectedASCII)
	comparison := Comparison{Severity: "info", Stage: stage, ExpectedHost: expected.UnicodeHost, ActualHost: actual.UnicodeHost, Differences: []Difference{}}
	switch {
	case actual.ASCIIHost == expectedASCII:
		comparison.Status, comparison.Message = "match", "Домен совпадает с ожидаемым. Это не подтверждает безопасность содержимого сайта."
		return comparison
	case strings.HasSuffix(actual.ASCIIHost, "."+expectedASCII):
		comparison.Status, comparison.Message = "subdomain", "Это поддомен ожидаемого сайта. Совпадение не подтверждает безопасность его содержимого."
		return comparison
	}
	comparison.Severity = "warning"
	comparison.Status, comparison.Message = "different", "Адрес ведёт на другой домен. Сверьте его с адресом из доверенного источника."
	actualLabels, expectedLabels := strings.Split(actual.UnicodeHost, "."), strings.Split(expected.UnicodeHost, ".")
	compared, offset := actual.UnicodeHost, 0
	if len(actualLabels) > len(expectedLabels) {
		compared = strings.Join(actualLabels[len(actualLabels)-len(expectedLabels):], ".")
		offset = len([]rune(actual.UnicodeHost)) - len([]rune(compared))
	}
	if confusable.Skeleton(compared) == confusable.Skeleton(expected.UnicodeHost) {
		comparison.Status, comparison.Message = "lookalike", "Домен выглядит как ожидаемый, но записан другими символами. Это разные адреса."
	} else if strings.Contains("."+actual.ASCIIHost, "."+expectedASCII+".") {
		comparison.Status, comparison.Message = "embedded", "Ожидаемый домен спрятан в поддомене другого сайта. Название слева не делает его официальным адресом."
		compared, offset = actual.UnicodeHost, 0
	}
	comparison.Differences = differences(compared, expected.UnicodeHost, offset)
	return comparison
}

func character(s string) string {
	if s == "" {
		return "нет символа"
	}
	r := []rune(s)[0]
	alphabet := ""
	switch {
	case unicode.In(r, unicode.Cyrillic):
		alphabet = ", кириллица"
	case unicode.In(r, unicode.Greek):
		alphabet = ", греческий алфавит"
	case unicode.In(r, unicode.Latin):
		alphabet = ", латиница"
	}
	return fmt.Sprintf("«%s» (U+%04X%s)", s, r, alphabet)
}

func differences(actual, expected string, offset int) []Difference {
	actualRunes, expectedRunes := []rune(actual), []rune(expected)
	distance := make([][]int, len(actualRunes)+1)
	for i := range distance {
		distance[i] = make([]int, len(expectedRunes)+1)
		distance[i][0] = i
	}
	for j := range distance[0] {
		distance[0][j] = j
	}
	for i := 1; i <= len(actualRunes); i++ {
		for j := 1; j <= len(expectedRunes); j++ {
			cost := 0
			if actualRunes[i-1] != expectedRunes[j-1] {
				cost = 1
			}
			distance[i][j] = min(distance[i-1][j]+1, distance[i][j-1]+1, distance[i-1][j-1]+cost)
		}
	}
	reversed := []Difference{}
	i, j := len(actualRunes), len(expectedRunes)
	for i > 0 || j > 0 {
		if i > 0 && j > 0 && actualRunes[i-1] == expectedRunes[j-1] {
			i--
			j--
			continue
		}
		change := Difference{}
		switch {
		case i > 0 && j > 0 && distance[i][j] == distance[i-1][j-1]+1:
			i--
			j--
			change.Actual = string(actualRunes[i])
			change.Expected = string(expectedRunes[j])
		case i > 0 && distance[i][j] == distance[i-1][j]+1:
			i--
			change.Actual = string(actualRunes[i])
		default:
			j--
			change.Expected = string(expectedRunes[j])
		}
		change.Position = i + offset + 1
		change.Message = fmt.Sprintf("Позиция %d: %s, в ожидаемом домене %s.", change.Position, character(change.Actual), character(change.Expected))
		reversed = append(reversed, change)
	}
	out := make([]Difference, 0, len(reversed))
	for i := len(reversed) - 1; i >= 0; i-- {
		out = append(out, reversed[i])
	}
	return out
}

func (r *Result) CompareExpected(expected, stage string) {
	r.ExpectedChecked = true
	comparison := CompareDomain(*r, expected, stage)
	r.Comparisons = append(r.Comparisons, comparison)
	if comparison.Status != "match" && comparison.Status != "subdomain" {
		f := Finding{Code: "expected_domain_" + stage, Severity: "warning", Message: comparison.Message, Domain: r.UnicodeHost, Stage: stage}
		for _, difference := range comparison.Differences {
			if difference.Actual != "" {
				f.Positions = append(f.Positions, difference.Position)
				f.Characters = append(f.Characters, difference.Message)
			}
		}
		r.Findings = append(r.Findings, f)
		r.Verdict = "caution"
		r.Risk = "caution"
	}
}
