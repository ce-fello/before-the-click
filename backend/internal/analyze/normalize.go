package analyze

import (
	"errors"
	"net"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"unicode"

	"golang.org/x/net/idna"
)

func normalizeURL(raw string) (*url.URL, string, string, error) {
	parsed, err := parseInputURL(raw)
	if err != nil {
		return nil, "", "", err
	}
	host := strings.TrimSuffix(strings.ToLower(parsed.Hostname()), ".")
	ascii, decoded, err := normalizeHost(host)
	if err != nil {
		return nil, "", "", err
	}
	if strings.HasSuffix(parsed.Host, ":") {
		return nil, "", "", errors.New("Некорректный порт")
	}
	port := parsed.Port()
	if parsed.Scheme == "https" && port == "443" || parsed.Scheme == "http" && port == "80" {
		port = ""
	}
	parsed.Host = ascii
	if strings.Contains(ascii, ":") {
		parsed.Host = "[" + ascii + "]"
	}
	if port != "" {
		parsed.Host = net.JoinHostPort(ascii, port)
	}
	parsed.Fragment = ""
	return parsed, ascii, decoded, nil
}

func parseInputURL(raw string) (*url.URL, error) {
	raw = strings.Trim(raw, " \t\r\n")
	if len(raw) > 4096 {
		return nil, errors.New("Адрес длиннее 4096 байт")
	}
	for _, c := range raw {
		if unicode.IsControl(c) {
			return nil, errors.New("В адресе есть управляющие символы")
		}
	}
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, errors.New("Введите адрес")
	}
	if !strings.Contains(raw, "://") {
		if strings.Contains(raw, ":") {
			return nil, errors.New("Укажите полный HTTP или HTTPS адрес")
		}
		raw = "https://" + raw
	}
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" || (u.Scheme != "https" && u.Scheme != "http") {
		return nil, errors.New("Нужна корректная ссылка HTTP или HTTPS")
	}
	if u.User != nil {
		return nil, errors.New("Ссылки с логином или паролем не поддерживаются")
	}
	if u.Port() != "" {
		port, err := strconv.Atoi(u.Port())
		if err != nil || port < 1 || port > 65535 {
			return nil, errors.New("Некорректный порт")
		}
	}
	return u, nil
}

func normalizeHost(host string) (string, string, error) {
	var ascii, decoded string
	var err error
	if ip, e := netip.ParseAddr(host); e == nil {
		if ip.Zone() != "" {
			return "", "", errors.New("Адреса с идентификатором сетевого интерфейса не поддерживаются")
		}
		ascii = ip.String()
		decoded = ascii
	} else {
		ascii, err = idna.Lookup.ToASCII(host)
		if err != nil || len(ascii) > 253 {
			return "", "", errors.New("Некорректный домен")
		}
		for _, label := range strings.Split(ascii, ".") {
			if len(label) == 0 || len(label) > 63 {
				return "", "", errors.New("Некорректный домен")
			}
		}
		decoded, err = idna.Lookup.ToUnicode(ascii)
		if err != nil {
			return "", "", errors.New("Некорректный IDN-домен")
		}
		// Обратное преобразование должно сохранить адрес назначения.
		roundtrip, e := idna.Lookup.ToASCII(decoded)
		if e != nil || roundtrip != ascii {
			return "", "", errors.New("Некорректный IDN-домен")
		}
		for _, label := range strings.Split(strings.NewReplacer("。", ".", "．", ".", "｡", ".").Replace(host), ".") {
			if strings.HasPrefix(label, "xn--") {
				unicodeLabel, e := idna.Lookup.ToUnicode(label)
				encoded, e2 := idna.Lookup.ToASCII(unicodeLabel)
				if e != nil || e2 != nil || encoded != label || unicodeLabel == label {
					return "", "", errors.New("Некорректная Punycode-метка")
				}
			}
		}
	}
	return ascii, decoded, nil
}
