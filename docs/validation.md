# Validation Status

## Waves — extension migration to TypeScript

| Wave | Areas | Status | Next step |
| --- | --- | --- | --- |
| 1 — Review inputs and build | WebSocket, storage, DOM, and local tooling | Complete | Contracts defined with types and runtime validation |
| 2 — Migrate and validate data | `extension/*.ts`, `test/*.ts`, tsconfigs, and build | Complete | Strict types, messages, and limits tested |
| 3 — Validate and document | Lockfile, CI, Makefile, README, and artifacts | Complete locally and in CI | Test the compiled extension in Edge with the Go server |

## Local extension evidence

- Environment: WSL/Linux, Node.js 26.13.0, TypeScript 5.9.3.
- Development tooling was installed offline from the local public npm cache. Online registry access continued failing with `EAI_AGAIN`; no network restrictions were bypassed.
- `package-lock.json` records development dependency versions and integrity hashes. The extension has no external runtime libraries.
- `npm run check` passed with `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitReturns`, unused-variable checks, and `unknown` catch values.
- `npm run build` passed and generated JavaScript and static assets in `dist/extension`. Every build cleans that output directory, which Git ignores.
- `node --test --test-isolation=none test/*.test.ts`: 36 tests passed, with no failures or skips.
- Functional coverage includes settings, shared tabs, site permissions, arguments, URLs, selectors, WebSocket validation, authentication ordering, duplicate IDs, reconnect sender validation, page results, the 1 MiB UTF-8 response limit, clicks, and filling without submission.
- Additional checks verified all 11 generated artifacts: manifest and static files were present, imports used `.js` extensions, and the compiled page function executed in isolation without its module scope.
- Extension tests use mocked browser APIs and DOM objects. They do not replace real Edge testing.
- With default process isolation, the Node runner in this environment displayed file summaries only. The explicit command above exposed the individual test results.
- No code comments were added. `docs/agents.md` does not exist.

## CI evidence and Go server status

The [initial CI run](https://github.com/lucastakeo-dev/browser-link/actions/runs/52588120267), for commit `04d76343654aac30350e51f6d1b0555a6820f76a`, completed successfully:

- Server job: `go mod tidy`, `go vet ./...`, race-enabled Go tests, and executable compilation passed.
- Extension job: `npm ci`, strict type checking, tests, and the extension build passed.

The Go server pins the official MCP Go SDK 1.9.1 and Gorilla WebSocket 1.5.3, requiring Go 1.25+. Go was unavailable locally and the official download failed because of DNS resolution, so local Go compilation, formatting, vet, and test execution were not performed. CI provided the automated Go validation. `go.sum` and indirect requirements still need to be generated, reviewed, and committed; CI currently resolves them during each run.

## Complete integration checklist

1. In WSL with a supported Go release at version 1.25 or later, run `go mod tidy` and review `go.mod` and `go.sum`.
2. Run `gofmt -w cmd internal`, `go vet ./...`, and `go test -race -count=1 -timeout=60s ./...`.
3. Compile with `CGO_ENABLED=0 go build -trimpath -o bin/browser-link-mcp ./cmd/browser-link-mcp`.
4. Run `npm ci`, `npm run check`, `npm test`, and `npm run build`. Load only `dist/extension` in Edge (Chromium 120+).
5. Generate a token with `--generate-token`, configure the executable as a stdio MCP server, and save the same token and port in the extension. Never commit generated tokens.
6. Confirm an empty browser list before connecting. An incorrect token must fail; a correct token must connect.
7. Share a test tab without real data. Verify reading, a click without external effects, and filling without submission. Confirm rejection of unshared tabs, password/file inputs, ambiguous selectors, and destinations without site permission.
8. Authorize another test site and navigate to it. Wait for loading before reading. Refresh the tab list if a tab changes while permission is being granted.
9. Revoke the tab and confirm subsequent calls fail. Restart the browser and confirm tabs must be shared again.
10. Restart the server and check reconnection. Close the MCP client and verify that the process exits and releases the port.
11. Repeat with Chrome. Connect Edge and Chrome simultaneously and verify routing through the `browser` argument. Two profiles of the same browser type must be rejected.

## Publication and documentation

The initial project was published to the public `lucastakeo-dev/browser-link` repository on `main`, with explicit user approval for that delivery. Both CI jobs passed. The project remains a prototype until manual Windows/browser integration is validated. That approval does not authorize pushes for subsequent tasks.

The user authorized publishing the shared AI instructions and English documentation updates on `docs/agent-guidelines`. Project documentation, notes, and AI instructions must remain in English. User-facing conversations use Brazilian Portuguese by default.
