package main

import (
	"context"
	"encoding/hex"
	"flag"
	"net"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestServerProcess(t *testing.T) {
	mode := os.Getenv("BROWSER_LINK_TEST_HELPER")
	if mode == "" { return }
	flag.CommandLine = flag.NewFlagSet("browser-link-mcp", flag.ContinueOnError)
	os.Args = []string{"browser-link-mcp"}
	if mode == "token" { os.Args = append(os.Args, "--generate-token") }
	if mode == "version" { os.Args = append(os.Args, "--version") }
	if err := run(); err != nil {
		os.Exit(1)
	}
	os.Exit(0)
}

func helper(mode string) *exec.Cmd {
	cmd := exec.Command(os.Args[0], "-test.run=^TestServerProcess$")
	cmd.Env = append(os.Environ(), "BROWSER_LINK_TEST_HELPER="+mode)
	return cmd
}

func TestTokenAndVersionFlags(t *testing.T) {
	first, err := helper("token").Output()
	if err != nil { t.Fatal(err) }
	second, err := helper("token").Output()
	if err != nil { t.Fatal(err) }
	for _, output := range [][]byte{first, second} {
		token := strings.TrimSpace(string(output))
		if decoded, err := hex.DecodeString(token); err != nil || len(decoded) != 32 { t.Fatal("invalid generated token") }
	}
	if string(first) == string(second) { t.Fatal("generated tokens are identical") }
	version, err := helper("version").Output()
	if err != nil || strings.TrimSpace(string(version)) != "0.1.0" { t.Fatalf("version output = %q, error = %v", version, err) }
}

func TestStdioLifecycle(t *testing.T) {
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil { t.Fatal(err) }
	address := listener.Addr().String()
	_, port, err := net.SplitHostPort(address)
	_ = listener.Close()
	if err != nil { t.Fatal(err) }
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	cmd := helper("server")
	cmd.Env = append(cmd.Env, "BROWSER_LINK_TOKEN="+strings.Repeat("ab", 32), "BROWSER_LINK_PORT="+port, "BROWSER_LINK_BROWSER=edge")
	client := mcp.NewClient(&mcp.Implementation{Name: "stdio-test", Version: "1"}, nil)
	session, err := client.Connect(ctx, &mcp.CommandTransport{Command: cmd}, nil)
	if err != nil { t.Fatal(err) }
	defer session.Close()
	result, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "browser_status", Arguments: map[string]any{}})
	if err != nil { t.Fatal(err) }
	if result.IsError || len(result.Content) != 1 { t.Fatalf("unexpected status: %#v", result) }
	text, ok := result.Content[0].(*mcp.TextContent)
	if !ok || text.Text != `{"browsers":[]}` { t.Fatalf("unexpected stdout content: %#v", result.Content) }
	if err := session.Close(); err != nil { t.Fatal(err) }
	deadline := time.Now().Add(3 * time.Second)
	for {
		probe, err := net.Listen("tcp4", address)
		if err == nil { _ = probe.Close(); break }
		if time.Now().After(deadline) { t.Fatal("bridge listener remained open after stdin closed") }
		time.Sleep(10 * time.Millisecond)
	}
}
