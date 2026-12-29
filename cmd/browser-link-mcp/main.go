package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"syscall"
	"time"

	"browser-link-mcp/internal/bridge"
	"browser-link-mcp/internal/config"
	"browser-link-mcp/internal/server"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "Browser Link:", err)
		os.Exit(1)
	}
}

func run() error {
	generateToken := flag.Bool("generate-token", false, "print a new local pairing token and exit")
	version := flag.Bool("version", false, "print the version and exit")
	flag.Parse()
	if flag.NArg() != 0 {
		return errors.New("unexpected positional arguments; use --help")
	}
	if *generateToken {
		var token [32]byte
		if _, err := rand.Read(token[:]); err != nil {
			return err
		}
		fmt.Println(hex.EncodeToString(token[:]))
		return nil
	}
	if *version {
		fmt.Println(server.Version)
		return nil
	}
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		return err
	}
	b := bridge.New(cfg.Token, 15*time.Second)
	if err := b.Listen(cfg.Port); err != nil {
		return err
	}
	defer b.Close()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	err = server.New(b, cfg.Browser).Run(ctx, &mcp.StdioTransport{})
	if errors.Is(err, context.Canceled) {
		return nil
	}
	return err
}
