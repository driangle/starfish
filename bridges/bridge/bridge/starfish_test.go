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
			if d.Reliability != tt.wantReliability {
				t.Fatalf("reliability: got %q want %q", d.Reliability, tt.wantReliability)
			}
			if d.PreferTransport != tt.wantTransport {
				t.Fatalf("transport: got %q want %q", d.PreferTransport, tt.wantTransport)
			}
		})
	}
}

func TestCommonConfigFrom(t *testing.T) {
	fs, err := BuildFlagSet(nil, []string{
		"--server", "ws://h:8080/starfish", "--session", "show", "--topic", "notes",
		"--create-session", "--reliability", "unreliable", "--transport", "ws",
	})
	if err != nil {
		t.Fatalf("build flags: %v", err)
	}
	cfg := CommonConfigFrom(fs.Values)
	want := CommonConfig{
		Server: "ws://h:8080/starfish", Session: "show", Topic: "notes",
		CreateSession: true, Reliability: "unreliable", Transport: "ws",
	}
	if cfg != want {
		t.Fatalf("got %+v want %+v", cfg, want)
	}
}
