package main

import (
	"errors"
	"net"
	"net/netip"
	"net/url"
	"strconv"
)

type serverConfig struct {
	Address string
	Origin  string
	Cert    string
	Key     string
}

func loadConfig(getenv func(string) string) (serverConfig, error) {
	config := serverConfig{Cert: getenv("TLS_CERT"), Key: getenv("TLS_KEY"), Origin: getenv("PUBLIC_ORIGIN")}
	bind, port := getenv("BIND_IP"), getenv("PORT")
	if bind == "" {
		bind = "127.0.0.1"
	}
	if port == "" {
		port = "8080"
	}
	ip, err := netip.ParseAddr(bind)
	if err != nil || ip.Zone() != "" {
		return config, errors.New("BIND_IP должен быть IP-адресом интерфейса")
	}
	portNumber, err := strconv.Atoi(port)
	if err != nil || portNumber < 1 || portNumber > 65535 {
		return config, errors.New("PORT должен быть числом от 1 до 65535")
	}
	if (config.Cert == "") != (config.Key == "") {
		return config, errors.New("задайте вместе TLS_CERT и TLS_KEY")
	}
	if !ip.IsLoopback() && (config.Cert == "" || config.Origin == "") {
		return config, errors.New("для доступа с другого устройства нужны HTTPS, TLS_CERT, TLS_KEY и PUBLIC_ORIGIN")
	}
	config.Address = net.JoinHostPort(bind, port)
	if config.Origin != "" {
		origin, err := url.Parse(config.Origin)
		if err != nil || origin.Scheme != "https" || origin.Hostname() == "" ||
			origin.User != nil || origin.Path != "" || origin.RawQuery != "" ||
			origin.Fragment != "" || config.Cert == "" {
			return config, errors.New("PUBLIC_ORIGIN должен быть HTTPS origin без пути, например https://192.168.1.50:8443, с настроенным TLS")
		}
		if origin.Hostname() == "0.0.0.0" || origin.Hostname() == "::" {
			return config, errors.New("PUBLIC_ORIGIN должен содержать адрес, который откроет пользователь")
		}
		originPort := origin.Port()
		if originPort == "" {
			originPort = "443"
		}
		originPortNumber, err := strconv.Atoi(originPort)
		if err != nil || originPortNumber != portNumber {
			return config, errors.New("порт PUBLIC_ORIGIN должен совпадать с PORT для прямого HTTPS-доступа")
		}
	}
	return config, nil
}
