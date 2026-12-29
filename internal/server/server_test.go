package server

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"browser-link-mcp/internal/bridge"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func specFor(t *testing.T, name string) toolSpec {
	t.Helper()
	for _, spec := range tools {
		if spec.name == name { return spec }
	}
	t.Fatalf("unknown test tool %s", name)
	return toolSpec{}
}

func TestParseArguments(t *testing.T) {
	for _, tc := range []struct { name, tool, raw string; invalid bool }{
		{"default browser", "browser_tabs", `{}`, false},
		{"chrome", "browser_read", `{"browser":"chrome","tabId":1}`, false},
		{"empty fill", "browser_fill", `{"tabId":1,"selector":"#name","value":""}`, false},
		{"safe navigation", "browser_navigate", `{"tabId":1,"url":"https://example.com/"}`, false},
		{"unknown browser", "browser_tabs", `{"browser":"firefox"}`, true},
		{"null browser", "browser_tabs", `{"browser":null}`, true},
		{"null args", "browser_tabs", `null`, true},
		{"array args", "browser_tabs", `[]`, true},
		{"unknown field", "browser_status", `{"browser":"edge"}`, true},
		{"missing tab", "browser_read", `{}`, true},
		{"negative tab", "browser_read", `{"tabId":-1}`, true},
		{"fractional tab", "browser_read", `{"tabId":1.5}`, true},
		{"unsafe integer", "browser_read", `{"tabId":9007199254740992}`, true},
		{"empty selector", "browser_click", `{"tabId":1,"selector":""}`, true},
		{"missing value", "browser_fill", `{"tabId":1,"selector":"#name"}`, true},
		{"null value", "browser_fill", `{"tabId":1,"selector":"#name","value":null}`, true},
		{"non-string value", "browser_fill", `{"tabId":1,"selector":"#name","value":1}`, true},
		{"javascript URL", "browser_navigate", `{"tabId":1,"url":"javascript:alert(1)"}`, true},
		{"file URL", "browser_navigate", `{"tabId":1,"url":"file:///etc/passwd"}`, true},
		{"credential URL", "browser_navigate", `{"tabId":1,"url":"https://user:secret@example.com/"}`, true},
		{"relative URL", "browser_navigate", `{"tabId":1,"url":"/page"}`, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			args, err := parseArguments(specFor(t, tc.tool), json.RawMessage(tc.raw), "edge")
			if (err != nil) != tc.invalid { t.Fatalf("error = %v, want invalid %v", err, tc.invalid) }
			if !tc.invalid && (args.Browser == nil || (*args.Browser != "edge" && *args.Browser != "chrome")) { t.Fatal("browser default not resolved") }
		})
	}
}

func TestUnicodeLimits(t *testing.T) {
	raw, err := json.Marshal(map[string]any{"tabId": 1, "selector": strings.Repeat("😀", 501)})
	if err != nil { t.Fatal(err) }
	if _, err := parseArguments(specFor(t, "browser_click"), raw, "edge"); err == nil { t.Fatal("oversized selector accepted") }
	raw, err = json.Marshal(map[string]any{"tabId": 1, "selector": "input", "value": strings.Repeat("x", 20001)})
	if err != nil { t.Fatal(err) }
	if _, err := parseArguments(specFor(t, "browser_fill"), raw, "edge"); err == nil { t.Fatal("oversized value accepted") }
}

type fakeBridge struct{}

func (fakeBridge) Status() bridge.Status { return bridge.Status{Browsers: []string{"edge"}} }
func (fakeBridge) Request(_ context.Context, browser, method string, params any) (json.RawMessage, error) {
	if method == "click" { return nil, errors.New("Tab is not shared") }
	return json.Marshal(map[string]any{"browser": browser, "method": method, "params": params})
}

func TestMCPHandshakeToolsAndErrors(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	serverTransport, clientTransport := mcp.NewInMemoryTransports()
	serverSession, err := New(fakeBridge{}, "edge").Connect(ctx, serverTransport, nil)
	if err != nil { t.Fatal(err) }
	defer serverSession.Close()
	client := mcp.NewClient(&mcp.Implementation{Name: "test-client", Version: "1"}, nil)
	session, err := client.Connect(ctx, clientTransport, nil)
	if err != nil { t.Fatal(err) }
	defer session.Close()
	listed, err := session.ListTools(ctx, nil)
	if err != nil { t.Fatal(err) }
	if len(listed.Tools) != 6 { t.Fatalf("got %d tools", len(listed.Tools)) }
	for _, tc := range []struct { name string; args map[string]any; wantError bool; text string }{
		{"browser_status", map[string]any{}, false, `"browsers":["edge"]`},
		{"browser_tabs", map[string]any{}, false, `"browser":"edge"`},
		{"browser_tabs", map[string]any{"browser": "chrome"}, false, `"browser":"chrome"`},
		{"browser_click", map[string]any{"tabId": 1, "selector": "button"}, true, "Tab is not shared"},
		{"browser_read", map[string]any{"tabId": -1}, true, "tabId"},
	} {
		result, err := session.CallTool(ctx, &mcp.CallToolParams{Name: tc.name, Arguments: tc.args})
		if err != nil { t.Fatalf("%s: %v", tc.name, err) }
		if result.IsError != tc.wantError || len(result.Content) == 0 { t.Fatalf("%s: unexpected result %#v", tc.name, result) }
		text, ok := result.Content[0].(*mcp.TextContent)
		if !ok || !strings.Contains(text.Text, tc.text) { t.Fatalf("%s: unexpected content %#v", tc.name, result.Content) }
	}
}
