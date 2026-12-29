package bridge

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

const testOrigin = "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

var testToken = strings.Repeat("ab", 32)

func setup(t *testing.T) (*Bridge, string) {
	t.Helper()
	b := New(testToken, 300*time.Millisecond)
	srv := httptest.NewServer(b)
	t.Cleanup(srv.Close)
	t.Cleanup(func() { _ = b.Close() })
	return b, "ws" + strings.TrimPrefix(srv.URL, "http")
}

func connect(t *testing.T, address, token, browser string) (*websocket.Conn, error) {
	t.Helper()
	c, _, err := websocket.DefaultDialer.Dial(address, http.Header{"Origin": []string{testOrigin}})
	if err != nil {
		return nil, err
	}
	t.Cleanup(func() { _ = c.Close() })
	_ = c.SetReadDeadline(time.Now().Add(3 * time.Second))
	if err := c.WriteJSON(map[string]string{"type": "auth", "token": token, "browser": browser}); err != nil {
		return c, err
	}
	var message struct { Type string `json:"type"` }
	err = c.ReadJSON(&message)
	if err == nil && message.Type != "ready" {
		t.Fatalf("unexpected handshake: %q", message.Type)
	}
	return c, err
}

func TestAuthenticationAndOrigin(t *testing.T) {
	b, address := setup(t)
	if _, err := connect(t, address, "wrong", "edge"); !websocket.IsCloseError(err, websocket.ClosePolicyViolation) {
		t.Fatalf("bad token error = %v", err)
	}
	if _, err := connect(t, address, testToken, "firefox"); !websocket.IsCloseError(err, websocket.ClosePolicyViolation) {
		t.Fatalf("unsupported browser error = %v", err)
	}
	if _, err := connect(t, address, testToken, "edge"); err != nil {
		t.Fatal(err)
	}
	if _, err := connect(t, address, testToken, "edge"); !websocket.IsCloseError(err, websocket.ClosePolicyViolation) {
		t.Fatalf("duplicate peer error = %v", err)
	}
	for _, origin := range []string{"https://example.com", "", "chrome-extension://invalid", testOrigin + ".evil.example"} {
		conn, reply, err := websocket.DefaultDialer.Dial(address, http.Header{"Origin": []string{origin}})
		if conn != nil { _ = conn.Close() }
		if reply != nil { _ = reply.Body.Close() }
		if err == nil || reply == nil || reply.StatusCode != http.StatusForbidden {
			t.Fatalf("origin %q accepted: %v", origin, err)
		}
	}
	if got := b.Status().Browsers; !reflect.DeepEqual(got, []string{"edge"}) {
		t.Fatalf("status = %v", got)
	}
}

func TestRouteAndHeartbeat(t *testing.T) {
	b, address := setup(t)
	edge, err := connect(t, address, testToken, "edge")
	if err != nil { t.Fatal(err) }
	chrome, err := connect(t, address, testToken, "chrome")
	if err != nil { t.Fatal(err) }
	if err := edge.WriteJSON(map[string]string{"type": "ping"}); err != nil { t.Fatal(err) }
	var pong struct { Type string `json:"type"` }
	if err := edge.ReadJSON(&pong); err != nil || pong.Type != "pong" {
		t.Fatalf("heartbeat = %v, %v", pong, err)
	}
	go func() {
		var request struct { ID string `json:"id"`; Method string `json:"method"` }
		if edge.ReadJSON(&request) == nil {
			_ = edge.WriteJSON(map[string]any{"id": request.ID, "result": []map[string]any{{"id": 42, "method": request.Method}}})
		}
	}()
	go func() {
		var request struct { ID string `json:"id"` }
		if chrome.ReadJSON(&request) == nil {
			_ = chrome.WriteJSON(map[string]string{"id": request.ID, "error": "Tab is not shared"})
		}
	}()
	result, err := b.Request(context.Background(), "edge", "tabs", map[string]any{})
	if err != nil { t.Fatal(err) }
	var tabs []struct { ID int `json:"id"`; Method string `json:"method"` }
	if err := json.Unmarshal(result, &tabs); err != nil || len(tabs) != 1 || tabs[0].ID != 42 || tabs[0].Method != "tabs" {
		t.Fatalf("result = %s, error = %v", result, err)
	}
	if _, err := b.Request(context.Background(), "chrome", "read", nil); err == nil || err.Error() != "Tab is not shared" {
		t.Fatalf("browser error = %v", err)
	}
}

func TestTimeoutCancellationAndDisconnect(t *testing.T) {
	b, address := setup(t)
	if _, err := b.Request(context.Background(), "edge", "tabs", nil); err == nil { t.Fatal("missing peer accepted") }
	c, err := connect(t, address, testToken, "edge")
	if err != nil { t.Fatal(err) }
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := b.Request(ctx, "edge", "click", nil); err == nil { t.Fatal("cancelled request accepted") }
	if _, err := b.Request(context.Background(), "edge", "click", nil); err == nil || !strings.Contains(err.Error(), "timed out") {
		t.Fatalf("timeout error = %v", err)
	}
	var oldRequest map[string]any
	if err := c.ReadJSON(&oldRequest); err != nil { t.Fatal(err) }
	result := make(chan error, 1)
	go func() { _, err := b.Request(context.Background(), "edge", "click", nil); result <- err }()
	var request map[string]any
	if err := c.ReadJSON(&request); err != nil { t.Fatal(err) }
	_ = c.Close()
	if err := <-result; err == nil || !strings.Contains(err.Error(), "disconnected") { t.Fatalf("disconnect error = %v", err) }
	b.mu.Lock()
	defer b.mu.Unlock()
	if len(b.pending) != 0 { t.Fatalf("leaked %d requests", len(b.pending)) }
}

func TestPeerCannotAnswerOtherBrowsersRequest(t *testing.T) {
	b, address := setup(t)
	edge, err := connect(t, address, testToken, "edge")
	if err != nil { t.Fatal(err) }
	chrome, err := connect(t, address, testToken, "chrome")
	if err != nil { t.Fatal(err) }
	result := make(chan error, 1)
	go func() { _, err := b.Request(context.Background(), "edge", "click", nil); result <- err }()
	var request struct { ID string `json:"id"` }
	if err := edge.ReadJSON(&request); err != nil { t.Fatal(err) }
	if err := chrome.WriteJSON(map[string]string{"id": request.ID, "result": "forged"}); err != nil { t.Fatal(err) }
	if err := <-result; err == nil || !strings.Contains(err.Error(), "timed out") { t.Fatalf("forged reply accepted: %v", err) }
}

func TestInFlightCancellationDoesNotDisconnectPeer(t *testing.T) {
	b, address := setup(t)
	c, err := connect(t, address, testToken, "edge")
	if err != nil { t.Fatal(err) }
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	result := make(chan error, 1)
	go func() { _, err := b.Request(ctx, "edge", "read", nil); result <- err }()
	var request map[string]any
	if err := c.ReadJSON(&request); err != nil { t.Fatal(err) }
	cancel()
	if err := <-result; err == nil || !strings.Contains(err.Error(), "cancelled") { t.Fatalf("cancel error = %v", err) }
	if got := b.Status().Browsers; !reflect.DeepEqual(got, []string{"edge"}) { t.Fatalf("peer disconnected: %v", got) }
}

func TestCloseUnblocksPendingCall(t *testing.T) {
	b, address := setup(t)
	c, err := connect(t, address, testToken, "edge")
	if err != nil { t.Fatal(err) }
	result := make(chan error, 1)
	go func() { _, err := b.Request(context.Background(), "edge", "read", nil); result <- err }()
	var request map[string]any
	if err := c.ReadJSON(&request); err != nil { t.Fatal(err) }
	if err := b.Close(); err != nil { t.Fatal(err) }
	if err := <-result; err == nil || !strings.Contains(err.Error(), "disconnected") { t.Fatalf("close error = %v", err) }
	if err := b.Close(); err != nil { t.Fatal(err) }
}
