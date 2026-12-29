# Learning Go in Browser Link

The server was rewritten in Go. The extension is written in TypeScript and compiled to JavaScript, which uses browser APIs. After compilation, the server runs as a Linux executable in WSL. Go and Node do not need to be installed on a machine that only runs the compiled executable.

## 1. Start at the entrypoint

Open [`cmd/browser-link-mcp/main.go`](../cmd/browser-link-mcp/main.go). A Go executable uses `package main` and a `main()` function.

Here, `main()` calls `run()`, which returns an `error`. This centralizes error handling while allowing `defer` inside `run()` to release resources before returning. `os.Exit` terminates immediately without running pending deferred functions, so it belongs in the outer function.

The normal flow is: read configuration, open the WebSocket bridge, register tools, and serve MCP over stdio. The `--generate-token` and `--version` flags exit before starting the server.

## 2. Types and structs instead of unrestricted objects

In [`internal/config/config.go`](../internal/config/config.go), `Config` is a struct with `Token string`, `Port int`, and `Browser string`. You define the fields and their types. The compiler rejects assigning a string to `Port`, for example.

Names starting with an uppercase letter are exported from the package, such as `Config`, `Load`, and `Request`. Lowercase names such as `pendingCall` remain private to the package.

[`internal/server/server.go`](../internal/server/server.go) defines the `arguments` struct. Tags such as `json:"tabId,omitempty"` specify JSON field names and when to omit empty values. Go's `TabID` corresponds to `tabId` in the extension.

Some fields are pointers, such as `Value *string`. This distinguishes a missing value (`nil`) from an empty string (`""`). The fill tool must accept an empty string to clear an input while rejecting a missing argument.

## 3. Errors are return values

Go functions can return more than one value. `config.Load` returns `(Config, error)`. The `if err != nil` pattern handles a failure explicitly before using the result.

A `nil` error indicates success. Normal configuration and network failures do not use exceptions. `fmt.Errorf` with `%w` wraps an underlying error so callers can inspect it with `errors.Is`.

## 4. Interfaces describe what a component needs

`BrowserBridge` in `internal/server/server.go` requires only two methods: `Status` and `Request`. The MCP server does not need to know how the WebSocket connection works.

The `Bridge` type implements those methods. In tests, `fakeBridge` implements the same methods and returns predictable responses. Go recognizes that implementation automatically; there is no `implements` keyword.

This separates the tool contract from networking and lets tests use a simulated bridge.

## 5. Goroutines and channels coordinate concurrency

In [`internal/bridge/bridge.go`](../internal/bridge/bridge.go), `go p.heartbeat()` starts a goroutine: a function executing concurrently, managed by the Go runtime.

Each call gets an ID and a response channel. The WebSocket reader finds the pending call by its ID and sends the result to that channel. `Request` uses `select` to wait for one of three events:

- A response arrives.
- The connection closes.
- The context is cancelled or reaches its deadline.

The response channel has capacity 1. If a caller stops waiting before a late response arrives, the reader can deliver the result without blocking.

A goroutine is not a dedicated operating system thread. Shared state still requires synchronization.

## 6. A mutex protects maps

The bridge stores connected browsers and pending calls in maps. Connections and MCP calls may access those maps concurrently.

`sync.Mutex` protects reads and writes. Acquire it with `Lock` and release it with `Unlock`. Unsynchronized concurrent map access can cause races and runtime failures.

The `writeMu` field specifically protects WebSocket writes because the library allows one data-message writer per connection. `sync.Once` ensures that closing the connection and its `done` channel happens only once.

## 7. Context and defer manage lifetimes

`context.Context` carries cancellation and deadlines. The SDK gives the tool handler an MCP request context; the bridge adds a 15-second timeout with `context.WithTimeout`.

`defer cancel()` releases timeout resources when the function returns. `defer b.Close()` closes the bridge when the server exits. `signal.NotifyContext` cancels the process context on an interrupt or SIGTERM.

Cancelling the wait does not undo an action the browser has already started. That is why the server warns that a click may have happened before a disconnection and never retries it automatically.

## 8. Libraries, modules, and executables

[`go.mod`](../go.mod) defines the module name, minimum Go version, and direct dependencies. `go mod tidy` resolves used packages and generates `go.sum`, which records dependency checksums. Review and commit the resulting module files.

The official SDK implements MCP. Gorilla WebSocket provides the channel to the extension. This project implements authentication, argument validation, and routing; the extension checks tab sharing and site permissions.

`CGO_ENABLED=0 go build -trimpath -o bin/browser-link-mcp ./cmd/browser-link-mcp` builds for the operating system and architecture used for compilation. A Linux amd64 executable does not automatically run on Windows or Linux arm64; each target needs its own build.

## 9. Guided exercise

With Go installed, start with the configuration tests:

```sh
go mod tidy
gofmt -w cmd internal
go test -v ./internal/config
go test -v ./internal/server
go test -race -v ./internal/bridge
go test -v ./cmd/browser-link-mcp
```

Read `TestLoad` first, followed by `TestParseArguments` and `TestMCPHandshakeToolsAndErrors`. They show the difference between testing a function, testing arguments, and testing an MCP conversation.

As an exercise, add a case for port `-1` to `TestLoad`. Run the test before changing the implementation and notice that the existing validation already rejects it. Then explore `TestTimeoutCancellationAndDisconnect` to follow a network call's lifecycle.

Go was unavailable in the initial local development environment. The [initial GitHub Actions run](https://github.com/lucastakeo-dev/browser-link/actions/runs/52588120267) subsequently passed Go vet, race-enabled tests, and compilation. These automated results do not replace manual validation of the complete Edge/Windows integration.

## References

- [A Tour of Go](https://go.dev/tour/)
- [Effective Go](https://go.dev/doc/effective_go)
- [Official MCP Go SDK](https://github.com/modelcontextprotocol/go-sdk)
