package config

import (
	"encoding/hex"
	"errors"
	"strconv"
)

const DefaultPort = 18765

type Config struct {
	Token   string
	Port    int
	Browser string
}

func Load(getenv func(string) string) (Config, error) {
	cfg := Config{Token: getenv("BROWSER_LINK_TOKEN"), Port: DefaultPort, Browser: "edge"}
	if _, err := hex.DecodeString(cfg.Token); err != nil || len(cfg.Token) != 64 {
		return Config{}, errors.New("BROWSER_LINK_TOKEN must contain 64 hexadecimal characters; run browser-link-mcp --generate-token")
	}
	if value := getenv("BROWSER_LINK_PORT"); value != "" {
		port, err := strconv.Atoi(value)
		if err != nil || port < 1 || port > 65535 {
			return Config{}, errors.New("BROWSER_LINK_PORT must be an integer between 1 and 65535")
		}
		cfg.Port = port
	}
	if value := getenv("BROWSER_LINK_BROWSER"); value != "" {
		if value != "edge" && value != "chrome" {
			return Config{}, errors.New("BROWSER_LINK_BROWSER must be edge or chrome")
		}
		cfg.Browser = value
	}
	return cfg, nil
}
