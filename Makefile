.PHONY: setup fmt check test build

setup:
	go mod tidy
	npm ci

fmt:
	gofmt -w cmd internal

check:
	go vet ./...
	npm run check

test:
	go test -race -count=1 -timeout=60s ./...
	npm test

build:
	mkdir -p bin
	CGO_ENABLED=0 go build -trimpath -o bin/browser-link-mcp ./cmd/browser-link-mcp
	npm run build
