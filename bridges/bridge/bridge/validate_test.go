package bridge

import (
	"strings"
	"testing"
)

// common returns the three required common flags, so validation tests can focus
// on direction/connector-flag behavior without tripping the common requireds.
func common(extra ...string) []string {
	return append([]string{"--server", "ws://x", "--session", "s", "--topic", "t"}, extra...)
}

// connectorFlags used by the validation tests: in-host is required for `in`,
// out-host is optional for `out`.
func connectorFlags() []Flag {
	return []Flag{
		{Name: "in-host", Usage: "source host", Required: true, Directions: []Direction{In}},
		{Name: "out-host", Usage: "sink host", Directions: []Direction{Out}},
	}
}

func buildValidate(t *testing.T, dir Direction, args []string) error {
	t.Helper()
	fs, err := BuildFlagSet(connectorFlags(), args)
	if err != nil {
		return err
	}
	return fs.Validate(dir)
}

func TestValidate(t *testing.T) {
	tests := []struct {
		name    string
		dir     Direction
		args    []string
		wantErr string // substring; "" means expect success
	}{
		{name: "in path valid", dir: In, args: common("--in-host", "192.168.0.5")},
		{name: "both path valid", dir: Both, args: common("--in-host", "h", "--out-host", "k")},
		{
			name:    "flag irrelevant to direction rejected",
			dir:     In,
			args:    common("--in-host", "h", "--out-host", "k"),
			wantErr: "--out-host is not valid for direction",
		},
		{
			name:    "missing connector required flag",
			dir:     In,
			args:    common(),
			wantErr: "missing required flag --in-host",
		},
		{
			name:    "missing common required flag",
			dir:     In,
			args:    []string{"--server", "ws://x", "--session", "s", "--in-host", "h"},
			wantErr: "missing required flag --topic",
		},
		{
			name:    "in-host irrelevant under out",
			dir:     Out,
			args:    common("--in-host", "h"),
			wantErr: "--in-host is not valid for direction",
		},
		{
			name:    "unknown flag",
			dir:     In,
			args:    common("--in-host", "h", "--bogus", "x"),
			wantErr: "unknown flag --bogus",
		},
		{
			name:    "invalid reliability",
			dir:     In,
			args:    common("--in-host", "h", "--reliability", "sometimes"),
			wantErr: "invalid --reliability",
		},
		{
			name:    "invalid transport",
			dir:     In,
			args:    common("--in-host", "h", "--transport", "carrier-pigeon"),
			wantErr: "invalid --transport",
		},
		{
			name: "policy join valid",
			dir:  In,
			args: []string{"--server", "ws://x", "--policy", "qm", "--topic", "t", "--in-host", "h"},
		},
		{
			name:    "session and policy mutually exclusive",
			dir:     In,
			args:    common("--in-host", "h", "--policy", "qm"),
			wantErr: "mutually exclusive",
		},
		{
			name:    "neither session nor policy",
			dir:     In,
			args:    []string{"--server", "ws://x", "--topic", "t", "--in-host", "h"},
			wantErr: "one of --session or --policy",
		},
		{
			name:    "create-session with policy rejected",
			dir:     In,
			args:    []string{"--server", "ws://x", "--policy", "qm", "--topic", "t", "--in-host", "h", "--create-session"},
			wantErr: "--create-session applies to --session",
		},
		{
			name:    "empty session rejected",
			dir:     In,
			args:    []string{"--server", "ws://x", "--session", "", "--topic", "t", "--in-host", "h"},
			wantErr: "--session must name a session",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := buildValidate(t, tt.dir, tt.args)
			if tt.wantErr == "" {
				if err != nil {
					t.Fatalf("unexpected error: %v", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
				t.Fatalf("want error containing %q, got %v", tt.wantErr, err)
			}
		})
	}
}
