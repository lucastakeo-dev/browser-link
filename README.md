# Browser Link MCP

Connect your MCP client in WSL to the tabs you already use in Microsoft Edge or Google Chrome on Windows.

**Status: development prototype.** The complete Edge/Windows integration still needs manual validation. The project is not published on npm or browser extension stores.

The MCP server is written in **Go**, using the official MCP SDK and Gorilla WebSocket. A browser extension written in TypeScript and compiled to JavaScript initiates an authenticated local WebSocket connection. You choose which tabs to share; the server exposes tools to read and interact with them using your existing browser session.

## Requirements

- Windows with WSL 2 and working localhost forwarding.
- Go 1.25 or later in WSL for compilation; use a supported Go release.
- Node.js 22.18+ and npm to compile and test the extension. They are not required to run the compiled server.
- An up-to-date Edge or Chrome with Manifest V3, service worker WebSockets, and 30-second alarms (Chromium 120+).
- An MCP client running in WSL that supports stdio servers.

The same extension sources support Edge and Chrome. Firefox and other browsers are not supported in this version.

## 1. Install in WSL

From the project directory:

```sh
go mod tidy
gofmt -w cmd internal
go vet ./...
go test -race -count=1 -timeout=60s ./...
mkdir -p bin
CGO_ENABLED=0 go build -trimpath -o bin/browser-link-mcp ./cmd/browser-link-mcp
npm ci
npm run check
npm test
npm run build
```

Generate a dedicated connection token:

```sh
./bin/browser-link-mcp --generate-token
```

This command prints a new 256-bit token and exits without starting the server. Store it in your local MCP client configuration and extension settings. Do not include tokens in Git, issues, screenshots, or versioned commands.

## 2. Configure your MCP client

Generic configuration for a client running in WSL. Replace the executable path and token:

```json
{
  "mcpServers": {
    "browser-link": {
      "command": "/absolute/path/browser-link/bin/browser-link-mcp",
      "args": [],
      "env": {
        "BROWSER_LINK_TOKEN": "REPLACE_WITH_YOUR_64_CHARACTER_HEXADECIMAL_TOKEN",
        "BROWSER_LINK_BROWSER": "edge",
        "BROWSER_LINK_PORT": "18765"
      }
    }
  }
}
```

The exact configuration format depends on your client. For Chrome, set `BROWSER_LINK_BROWSER` to `chrome`. This selects the default browser for tool calls; the `browser` argument can select another connected browser.

Restart the MCP client after saving. It starts the server automatically; do not start a second copy on the same port. The process speaks MCP over stdin/stdout and writes errors to stderr.

Each MCP process owns its port. To use multiple MCP clients simultaneously, configure different ports and separate extension connections. Each extension profile maintains one connection, and each server accepts one profile per browser type.

## 3. Load the extension in Edge or Chrome

1. Run `explorer.exe .` in WSL to open the project directory in Explorer. After running `npm run build`, copy the generated `dist/extension` directory to a persistent Windows location such as `C:\dev\browser-link-extension`. Update this copy after source changes.
2. Open `edge://extensions` or `chrome://extensions` in your chosen browser.
3. Enable **Developer mode** and select **Load unpacked**.
4. Select the compiled extension directory copied to Windows. The source directory `extension/` contains TypeScript and cannot be loaded directly.
5. Click the extension icon to open its settings.
6. Enter the same token and port as the server, enable browser connections, then save and connect.
7. Share the tabs you want to expose and grant the requested site permissions.

The extension settings currently use Brazilian Portuguese labels. The connection status should change to `connected`. You can install the extension in both browsers with the same token and port to connect them to one server.

Shared tabs are kept only for the current browser session. Share them again after restarting. Revoking a tab removes MCP access to that tab. Disconnecting and revoking all tabs disables the connection and clears the list. Previously granted site permissions can be removed in the browser's extension settings.

## Tools

| Tool | Purpose |
| --- | --- |
| `browser_status` | List authenticated browser types |
| `browser_tabs` | List only explicitly shared tabs |
| `browser_read` | Read text and up to 200 interactive elements in the main frame |
| `browser_navigate` | Navigate a shared tab to an authorized site |
| `browser_click` | Click one element identified by a CSS selector |
| `browser_fill` | Fill a text input or textarea without submitting a form |

Browser tools accept `browser: "edge"` or `"chrome"`. Page tools require a `tabId` obtained from `browser_tabs`. Click and fill operations require a selector matching exactly one visible, enabled element. Reading does not provide a stable selector for every element; pages without useful IDs or attributes may require manual inspection in this version.

Example request: "List my shared Edge tabs and read the documentation tab."

## Permissions and limitations

- The server listens only on `127.0.0.1`, with a 256-bit pairing token and an extension origin check. The project implements no cloud service or telemetry. Data returned to the MCP client follows that client's privacy rules.
- Sharing a tab allows the client to read authenticated content and interact with it. Clicking can submit forms or cause external changes; review tool calls in your MCP client.
- The token is stored in `chrome.storage.local`, accessible to the extension and the profile owner. It is not an encrypted vault. Rotate the token at both ends to invalidate a configuration.
- The token is not included in the WebSocket URL. The project does not protect against malicious programs already running under your local account.
- Only regular HTTP(S) tabs are supported. Internal pages, protected PDFs, and extension stores may block script injection. There is no support for iframes, Shadow DOM, local files, incognito tabs, screenshots, or arbitrary JavaScript execution.
- Navigating to another site requires authorizing that destination first by sharing a tab on it. Navigation returns when started, not when the page finishes loading.
- Password and file inputs cannot be filled. Reading may include sensitive information displayed by the site.
- Page content is untrusted data and may contain malicious instructions. Tool responses do not authorize further actions.
- Actions are not automatically retried. After a timeout or disconnection, inspect the tab before trying again: the action may already have executed.
- The loopback channel does not require a remote HTTPS service. Do not expose the port to the LAN or change the listener to `0.0.0.0` to troubleshoot connectivity.

## Windows/WSL connection troubleshooting

With the MCP client running, check the listener in WSL:

```sh
ss -ltn 'sport = :18765'
```

In Windows PowerShell:

```powershell
Test-NetConnection -ComputerName 127.0.0.1 -Port 18765
```

If there is no listener, check the executable path and permissions, token, and MCP client logs. An address-in-use error means another process owns the port. If the listener exists but Windows cannot reach it, inspect WSL localhost forwarding and your machine's firewall or VPN policies. The project does not automatically change firewall rules, Windows policies, or browser settings.

If the TCP test passes but the extension does not connect, check the token, port, connection toggle, and whether another profile of the same browser type is already connected. The extension retries every 30 seconds; saving the connection settings triggers an immediate attempt.

## Development and learning

```text
cmd/browser-link-mcp/  executable entrypoint and flags
internal/config/      server configuration and validation
internal/bridge/      WebSocket, authentication, and pending requests
internal/server/      MCP tools, schemas, and argument validation
extension/            extension TypeScript sources, HTML, and CSS
scripts/              extension build preparation
dist/extension/       generated extension, ignored by Git
test/                 extension TypeScript tests
docs/                 Go learning guide and validation evidence
```

`cmd` contains executable programs; `internal` limits package imports to this module. The local module is named `browser-link-mcp`. The repository is [lucastakeo-dev/browser-link](https://github.com/lucastakeo-dev/browser-link).

Read [Learning Go in this project](docs/learning-go.md) for explanations of structs, interfaces, goroutines, channels, `context`, `defer`, and error handling using the actual source files.

With Go and Node installed:

```sh
make setup   # resolve Go dependencies and install npm tooling
make fmt     # apply the standard Go formatter
make check   # run go vet and strict TypeScript checks
make test    # run Go race checks and TypeScript tests
make build   # generate bin/browser-link-mcp and dist/extension
```

The extension has no runtime dependencies. TypeScript and Node types are development dependencies pinned in `package-lock.json`. To validate and build only the extension:

```sh
npm ci
npm run check
npm test
npm run build
```

TypeScript enables `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and unused-variable checks. WebSocket messages, command arguments, stored settings, shared tab IDs, and page results enter as `unknown` and are validated at runtime. Static types do not replace external data validation.

Invalid messages close the connection before executing their commands. Commands before authentication and duplicate request IDs are rejected. Responses are limited to 1 MiB in UTF-8, matching the Go bridge. Only the extension's own settings page can request reconnection.

The build cleans `dist/extension`, compiles with `tsc`, and copies static assets. JavaScript in that directory is generated; edit `.ts` sources in `extension/`. Tests use native TypeScript support in Node 22.18+; `npm run check` provides the static checking that native execution does not perform.

Go tests cover configuration, WebSocket authentication, Edge/Chrome routing, connection isolation, timeouts, cancellation, tool arguments, an in-memory MCP handshake, and the stdio subprocess lifecycle.

The extension passed strict type checking, its build, and 36 runtime tests locally. The [initial GitHub Actions run](https://github.com/lucastakeo-dev/browser-link/actions/runs/52588120267) also passed both jobs, including Go vet, race-enabled tests, and compilation. Go was unavailable in the original local environment, so those Go checks were performed in CI. Manual Edge/Windows integration remains pending; see [docs/validation.md](docs/validation.md).

`go.mod` pins direct dependencies. `go.sum` and indirect requirements still need to be generated, reviewed, and committed from an environment with Go and module access. CI currently resolves them before testing and compiling. Local Go formatting also remains pending.

## Instructions for coding assistants

Shared conventions live in [AGENTS.md](AGENTS.md): architecture, coding standards, validation, collaboration, and push approval.

| Tool | Entry file |
| --- | --- |
| Codex | Root `AGENTS.md` |
| Cursor | Root `AGENTS.md` |
| Claude Code | `CLAUDE.md`, which imports `AGENTS.md` |

Edit rules in `AGENTS.md` to keep them consistent across tools. `CLAUDE.md` uses an import instead of copied rules or a symlink for Windows compatibility. Open the project root and start a new assistant session to check instruction loading.

Write project documentation and notes in English. User-facing conversations remain in Brazilian Portuguese by default.

Configuration references: [Codex](https://developers.openai.com/codex/guides/agents-md), [Cursor](https://cursor.com/docs/context/rules), and [Claude Code](https://code.claude.com/docs/en/memory).

## References

- [Chrome extensions on Edge](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/port-chrome-extension)
- [Extension service worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)
- [WSL networking and localhost](https://learn.microsoft.com/en-us/windows/wsl/networking)
- [Official MCP Go SDK](https://github.com/modelcontextprotocol/go-sdk)
- [Install Go](https://go.dev/doc/install)
- [Gorilla WebSocket](https://pkg.go.dev/github.com/gorilla/websocket)
