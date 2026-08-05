package bridge

import "testing"

func TestBuildDelivery(t *testing.T) {
	tests := []struct {
		name            string
		reliability     string
		transport       string
		wantNil         bool
		wantReliability string
		wantTransport   string
	}{
		{name: "defaults collapse to nil", reliability: "reliable", transport: "auto", wantNil: true},
		{name: "empty collapses to nil", reliability: "", transport: "", wantNil: true},
		{name: "unreliable over ws", reliability: "unreliable", transport: "ws", wantReliability: "unreliable", wantTransport: "ws"},
		{name: "latest only", reliability: "latest", transport: "auto", wantReliability: "latest"},
		{name: "transport only", reliability: "reliable", transport: "rtc", wantTransport: "rtc"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			d := buildDelivery(tt.reliability, tt.transport)
			if tt.wantNil {
				if d != nil {
					t.Fatalf("want nil delivery, got %+v", d)
				}
				return
			}
			if d == nil {
				t.Fatalf("want non-nil delivery")
			}
			if string(d.Reliability) != tt.wantReliability {
				t.Fatalf("reliability: got %q want %q", d.Reliability, tt.wantReliability)
			}
			if string(d.PreferTransport) != tt.wantTransport {
				t.Fatalf("transport: got %q want %q", d.PreferTransport, tt.wantTransport)
			}
		})
	}
}

func TestCommonConfigFrom(t *testing.T) {
	t.Run("fixed session", func(t *testing.T) {
		fs, err := BuildFlagSet(nil, []string{
			"--server", "ws://h:8080/starfish", "--project", "acme", "--session", "show",
			"--topic", "notes", "--create-session", "--reliability", "unreliable", "--transport", "ws",
		})
		if err != nil {
			t.Fatalf("build flags: %v", err)
		}
		cfg := CommonConfigFrom(fs.Values)
		want := CommonConfig{
			Server: "ws://h:8080/starfish", Project: "acme", Session: "show", Topic: "notes",
			CreateSession: true, Reliability: "unreliable", Transport: "ws",
		}
		if cfg != want {
			t.Fatalf("got %+v want %+v", cfg, want)
		}
	})

	t.Run("policy join", func(t *testing.T) {
		fs, err := BuildFlagSet(nil, []string{
			"--server", "ws://h:8080/starfish", "--project", "acme", "--policy", "quickmatch",
			"--topic", "notes",
		})
		if err != nil {
			t.Fatalf("build flags: %v", err)
		}
		cfg := CommonConfigFrom(fs.Values)
		want := CommonConfig{
			Server: "ws://h:8080/starfish", Project: "acme", Policy: "quickmatch", Topic: "notes",
			Reliability: "reliable", Transport: "auto",
		}
		if cfg != want {
			t.Fatalf("got %+v want %+v", cfg, want)
		}
	})
}

func TestIdentity(t *testing.T) {
	t.Run("default name and meta", func(t *testing.T) {
		id := identity(CommonConfig{Connector: "midi", Direction: In, Topic: "notes"})
		if id.Name != "starfish-bridge/midi" {
			t.Fatalf("name = %q, want starfish-bridge/midi", id.Name)
		}
		if id.Role != "bridge" {
			t.Fatalf("role = %q, want bridge", id.Role)
		}
		want := map[string]any{"connector": "midi", "direction": "in", "topic": "notes"}
		if !metaEqual(id.Meta, want) {
			t.Fatalf("meta = %v, want %v", id.Meta, want)
		}
	})

	t.Run("label overrides name and appears in meta", func(t *testing.T) {
		id := identity(CommonConfig{Connector: "midi", Direction: Both, Topic: "notes", Label: "stage-left"})
		if id.Name != "stage-left" {
			t.Fatalf("name = %q, want stage-left", id.Name)
		}
		if id.Meta["label"] != "stage-left" {
			t.Fatalf("meta.label = %v, want stage-left", id.Meta["label"])
		}
	})

	t.Run("empty fields are omitted", func(t *testing.T) {
		id := identity(CommonConfig{})
		if id.Name != "starfish-bridge" {
			t.Fatalf("name = %q, want starfish-bridge", id.Name)
		}
		if len(id.Meta) != 0 {
			t.Fatalf("meta = %v, want empty", id.Meta)
		}
	})
}

func metaEqual(got, want map[string]any) bool {
	if len(got) != len(want) {
		return false
	}
	for k, v := range want {
		if got[k] != v {
			return false
		}
	}
	return true
}
