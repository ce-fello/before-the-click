package main

import (
	"context"
	"fmt"
	"log"
	"net"
	"os"
	"os/exec"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"qr-inspector/internal/safenet"
)

func command(name string, args ...string) error {
	output, err := exec.Command(name, args...).CombinedOutput()
	if err != nil {
		return fmt.Errorf("%s failed: %w: %s", name, err, output)
	}
	return nil
}
func configure(port string) error {
	portNumber, err := strconv.Atoi(port)
	if err != nil || portNumber < 1 || portNumber > 65535 {
		return fmt.Errorf("invalid PORT")
	}
	for _, binary := range []string{"iptables", "ip6tables"} {
		initialRules := [][]string{
			{"-P", "OUTPUT", "DROP"},
			{"-F", "OUTPUT"},
			{"-A", "OUTPUT", "-m", "conntrack", "--ctstate", "ESTABLISHED,RELATED", "-j", "ACCEPT"},
		}
		for _, args := range initialRules {
			if err := command(binary, args...); err != nil {
				return err
			}
		}
		// Локальному мониторингу разрешён только настроенный порт приложения.
		if portNumber != 80 && portNumber != 443 {
			local := "127.0.0.1"
			if binary == "ip6tables" {
				local = "::1"
			}
			if err := command(binary, "-A", "OUTPUT", "-o", "lo", "-d", local, "-p", "tcp", "--dport", port, "-j", "ACCEPT"); err != nil {
				return err
			}
		}
	}
	for _, prefix := range safenet.DeniedNetworks() {
		binary := "iptables"
		if strings.Contains(prefix, ":") {
			binary = "ip6tables"
		}
		if err := command(binary, "-A", "OUTPUT", "-d", prefix, "-j", "REJECT"); err != nil {
			return err
		}
	}
	if err := command("iptables", "-A", "OUTPUT", "-p", "tcp", "-m", "multiport", "--dports", "80,443", "-j", "ACCEPT"); err != nil {
		return err
	}
	if err := command("ip6tables", "-A", "OUTPUT", "-d", "2000::/3", "-p", "tcp", "-m", "multiport", "--dports", "80,443", "-j", "ACCEPT"); err != nil {
		return err
	}
	// Служебные сообщения IPv6 нужны для поиска маршрутизатора и соседей.
	for _, kind := range []string{"133", "135", "136"} {
		if err := command("ip6tables", "-A", "OUTPUT", "-p", "ipv6-icmp", "--icmpv6-type", kind, "-j", "ACCEPT"); err != nil {
			return err
		}
	}
	return os.WriteFile("/tmp/ready", []byte("ready\n"), 0444)
}
func probe() error {
	blockedAddresses := []string{
		"127.0.0.1:80",
		"10.0.0.1:443",
		"169.254.169.254:80",
		"172.16.0.1:443",
		"192.168.1.1:80",
		"100.100.100.200:80",
		"[::1]:80",
		"[fc00::1]:443",
		"1.1.1.1:81",
	}
	for _, address := range blockedAddresses {
		conn, err := net.DialTimeout("tcp", address, 800*time.Millisecond)
		if err == nil {
			conn.Close()
			return fmt.Errorf("forbidden destination reachable: %s", address)
		}
		fmt.Printf("blocked %s\n", address)
	}
	conn, err := net.DialTimeout("tcp", "1.1.1.1:443", 3*time.Second)
	if err != nil {
		return fmt.Errorf("public HTTPS unreachable: %w", err)
	}
	conn.Close()
	fmt.Println("public HTTPS reachable")
	for _, binary := range []string{"iptables", "ip6tables"} {
		output, err := exec.Command(binary, "-nvxL", "OUTPUT").CombinedOutput()
		if err != nil {
			return err
		}
		fmt.Print(string(output))
	}
	return nil
}
func main() {
	if len(os.Args) == 2 && os.Args[1] == "probe" {
		if err := probe(); err != nil {
			log.Fatal(err)
		}
		return
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8443"
	}
	if err := configure(port); err != nil {
		log.Fatal(err)
	}
	log.Print("outbound firewall ready")
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	<-ctx.Done()
}
