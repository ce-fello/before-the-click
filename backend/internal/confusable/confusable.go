package confusable

import (
	_ "embed"
	"strconv"
	"strings"

	"golang.org/x/text/unicode/norm"
)

//go:embed data/confusables.txt
var data string

var mappings = parse(data)

func parse(data string) map[rune]string {
	mapping := make(map[rune]string)
	for _, line := range strings.Split(data, "\n") {
		fields := strings.Split(strings.SplitN(line, "#", 2)[0], ";")
		if len(fields) < 3 {
			continue
		}
		key, err := strconv.ParseInt(strings.TrimSpace(fields[0]), 16, 32)
		if err != nil {
			panic("invalid embedded confusables source")
		}
		var value strings.Builder
		for _, hex := range strings.Fields(fields[1]) {
			r, err := strconv.ParseInt(hex, 16, 32)
			if err != nil {
				panic("invalid embedded confusables target")
			}
			value.WriteRune(rune(r))
		}
		mapping[rune(key)] = value.String()
	}
	return mapping
}

func Skeleton(text string) string {
	var skeleton strings.Builder
	// В доменных шрифтах палочка часто похожа на l, хотя таблица заменяет её на i.
	for _, c := range norm.NFD.String(strings.ReplaceAll(text, "ӏ", "l")) {
		if replacement, ok := mappings[c]; ok {
			skeleton.WriteString(replacement)
		} else {
			skeleton.WriteRune(c)
		}
	}
	return norm.NFD.String(skeleton.String())
}
