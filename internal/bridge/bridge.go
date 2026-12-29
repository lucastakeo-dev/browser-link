package bridge

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

const (
	maxConnections = 64
	maxPending     = 64
	maxPayload     = 1024 * 1024
	writeTimeout   = 5 * time.Second
	authTimeout    = 5 * time.Second
	readTimeout    = 65 * time.Second
)

var extensionOrigin = regexp.MustCompile(`^chrome-extension://[a-p]{32}$`)

type Status struct {
	Browsers []string `json:"browsers"`
}

type response struct {
	Type    string          `json:"type"`
	Token   string          `json:"token"`
	Browser string          `json:"browser"`
	ID      string          `json:"id"`
	Result  json.RawMessage `json:"result"`
	Error   *string         `json:"error"`
}

type outcome struct {
	result json.RawMessage
	err    error
}

type pendingCall struct {
	peer   *peer
	result chan outcome
}

type peer struct {
	conn      *websocket.Conn
	writeMu   sync.Mutex
	done      chan struct{}
	closeOnce sync.Once
}

func (p *peer) close() {
	p.closeOnce.Do(func() {
		close(p.done)
		_ = p.conn.Close()
	})
}

func (p *peer) send(ctx context.Context, value any) error {
	p.writeMu.Lock()
	defer p.writeMu.Unlock()
	if err := ctx.Err(); err != nil {
		return err
	}
	deadline := time.Now().Add(writeTimeout)
	if limit, ok := ctx.Deadline(); ok && limit.Before(deadline) {
		deadline = limit
	}
	if err := p.conn.SetWriteDeadline(deadline); err != nil {
		return err
	}
	return p.conn.WriteJSON(value)
}

func (p *peer) reject(reason string) {
	_ = p.conn.WriteControl(websocket.CloseMessage,
		websocket.FormatCloseMessage(websocket.ClosePolicyViolation, reason), time.Now().Add(writeTimeout))
}

type Bridge struct {
	token   string
	timeout time.Duration
	mu      sync.Mutex
	peers   map[string]*peer
	clients map[*peer]struct{}
	pending map[string]pendingCall
	server  *http.Server
	closed  bool
}

func New(token string, timeout time.Duration) *Bridge {
	return &Bridge{
		token: token, timeout: timeout,
		peers: make(map[string]*peer), clients: make(map[*peer]struct{}), pending: make(map[string]pendingCall),
	}
}

func (b *Bridge) Listen(port int) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.closed || b.server != nil {
		return errors.New("bridge already started or closed")
	}
	listener, err := net.Listen("tcp4", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)))
	if err != nil {
		return fmt.Errorf("listen on local browser bridge: %w", err)
	}
	b.server = &http.Server{Handler: b, ReadHeaderTimeout: 5 * time.Second, WriteTimeout: 10 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 8192}
	go func() { _ = b.server.Serve(listener) }()
	return nil
}

func (b *Bridge) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" || r.URL.RawQuery != "" {
		http.NotFound(w, r)
		return
	}
	upgrader := websocket.Upgrader{
		HandshakeTimeout: authTimeout,
		CheckOrigin: func(r *http.Request) bool { return extensionOrigin.MatchString(r.Header.Get("Origin")) },
	}
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	p := &peer{conn: conn, done: make(chan struct{})}
	b.mu.Lock()
	if b.closed || len(b.clients) >= maxConnections {
		b.mu.Unlock()
		p.reject("Connection limit reached or server closed")
		p.close()
		return
	}
	b.clients[p] = struct{}{}
	b.mu.Unlock()
	defer func() {
		b.mu.Lock()
		delete(b.clients, p)
		for browser, current := range b.peers {
			if current == p {
				delete(b.peers, browser)
			}
		}
		b.mu.Unlock()
		p.close()
	}()
	conn.SetReadLimit(maxPayload)
	_ = conn.SetReadDeadline(time.Now().Add(authTimeout))
	var auth response
	if err := conn.ReadJSON(&auth); err != nil {
		p.reject("Invalid authentication message")
		return
	}
	if auth.Type != "auth" || subtle.ConstantTimeCompare([]byte(auth.Token), []byte(b.token)) != 1 || (auth.Browser != "edge" && auth.Browser != "chrome") {
		p.reject("Authentication failed")
		return
	}
	b.mu.Lock()
	if b.closed || b.peers[auth.Browser] != nil {
		b.mu.Unlock()
		p.reject("Browser already connected or server closed")
		return
	}
	err = p.send(context.Background(), map[string]string{"type": "ready"})
	if err == nil {
		b.peers[auth.Browser] = p
	}
	b.mu.Unlock()
	if err != nil {
		return
	}
	conn.SetPongHandler(func(string) error { return conn.SetReadDeadline(time.Now().Add(readTimeout)) })
	go p.heartbeat()
	for {
		_ = conn.SetReadDeadline(time.Now().Add(readTimeout))
		var message response
		if err := conn.ReadJSON(&message); err != nil {
			return
		}
		if message.Type == "ping" {
			if err := p.send(context.Background(), map[string]string{"type": "pong"}); err != nil {
				return
			}
			continue
		}
		b.mu.Lock()
		call, ok := b.pending[message.ID]
		if ok && call.peer == p {
			delete(b.pending, message.ID)
		}
		b.mu.Unlock()
		if !ok || call.peer != p {
			continue
		}
		result := outcome{result: message.Result}
		if message.Error != nil {
			result.err = errors.New(*message.Error)
		}
		call.result <- result
	}
}

func (p *peer) heartbeat() {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-p.done:
			return
		case <-ticker.C:
			if err := p.conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(writeTimeout)); err != nil {
				p.close()
				return
			}
		}
	}
}

func (b *Bridge) Status() Status {
	b.mu.Lock()
	defer b.mu.Unlock()
	status := Status{Browsers: make([]string, 0, len(b.peers))}
	for browser := range b.peers {
		status.Browsers = append(status.Browsers, browser)
	}
	sort.Strings(status.Browsers)
	return status
}

func (b *Bridge) Request(ctx context.Context, browser, method string, params any) (json.RawMessage, error) {
	ctx, cancel := context.WithTimeout(ctx, b.timeout)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	id := rand.Text()
	b.mu.Lock()
	p := b.peers[browser]
	if b.closed || p == nil {
		b.mu.Unlock()
		return nil, fmt.Errorf("no %s connected; open extension settings and connect", browser)
	}
	if len(b.pending) >= maxPending {
		b.mu.Unlock()
		return nil, errors.New("too many pending browser requests")
	}
	call := pendingCall{peer: p, result: make(chan outcome, 1)}
	b.pending[id] = call
	b.mu.Unlock()
	defer func() { b.mu.Lock(); delete(b.pending, id); b.mu.Unlock() }()
	if err := p.send(ctx, map[string]any{"id": id, "method": method, "params": params}); err != nil {
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			return nil, fmt.Errorf("request cancelled before browser write: %w", err)
		}
		p.close()
		return nil, errors.New("browser write failed; action may have already run; check the tab before retrying")
	}
	select {
	case result := <-call.result:
		if len(result.result) == 0 && result.err == nil {
			return json.RawMessage("null"), nil
		}
		return result.result, result.err
	case <-p.done:
		return nil, errors.New("browser disconnected; action may have already run; check the tab before retrying")
	case <-ctx.Done():
		return nil, fmt.Errorf("browser request cancelled or timed out (%w); action may have already run; check before retrying", ctx.Err())
	}
}

func (b *Bridge) Close() error {
	b.mu.Lock()
	b.closed = true
	clients := make([]*peer, 0, len(b.clients))
	for p := range b.clients {
		clients = append(clients, p)
	}
	server := b.server
	b.mu.Unlock()
	for _, p := range clients {
		p.close()
	}
	if server != nil {
		return server.Close()
	}
	return nil
}
