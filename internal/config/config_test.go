package config

import (
	"strings"
	"testing"
)

func TestLoad(t *testing.T) {
	token := strings.Repeat("ab", 32)
	for _, tc := range []struct {
		name    string
		env     map[string]string
		want    Config
		wantErr bool
	}{
		{"defaults", map[string]string{"BROWSER_LINK_TOKEN": token}, Config{token, 18765, "edge"}, false},
		{"chrome", map[string]string{"BROWSER_LINK_TOKEN": token, "BROWSER_LINK_BROWSER": "chrome", "BROWSER_LINK_PORT": "20000"}, Config{token, 20000, "chrome"}, false},
		{"missing token", nil, Config{}, true},
		{"short token", map[string]string{"BROWSER_LINK_TOKEN": "abc"}, Config{}, true},
		{"not hex", map[string]string{"BROWSER_LINK_TOKEN": strings.Repeat("z", 64)}, Config{}, true},
		{"unsupported browser", map[string]string{"BROWSER_LINK_TOKEN": token, "BROWSER_LINK_BROWSER": "firefox"}, Config{}, true},
		{"zero port", map[string]string{"BROWSER_LINK_TOKEN": token, "BROWSER_LINK_PORT": "0"}, Config{}, true},
		{"large port", map[string]string{"BROWSER_LINK_TOKEN": token, "BROWSER_LINK_PORT": "65536"}, Config{}, true},
		{"fractional port", map[string]string{"BROWSER_LINK_TOKEN": token, "BROWSER_LINK_PORT": "1.5"}, Config{}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := Load(func(key string) string { return tc.env[key] })
			if (err != nil) != tc.wantErr {
				t.Fatalf("Load error = %v, wantErr = %v", err, tc.wantErr)
			}
			if !tc.wantErr && got != tc.want {
				t.Errorf("Load = %#v, want %#v", got, tc.want)
			}
		})
	}
}
