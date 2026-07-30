package bridge

import (
	"errors"
	"reflect"
	"testing"
)

func TestParse(t *testing.T) {
	tests := []struct {
		name     string
		args     []string
		wantHelp bool        // expect ErrGlobalHelp
		wantErr  bool        // expect a non-help error
		want     *Invocation // expected invocation (when no error)
	}{
		{name: "no args -> global help", args: nil, wantHelp: true},
		{name: "--help -> global help", args: []string{"--help"}, wantHelp: true},
		{name: "-h -> global help", args: []string{"-h"}, wantHelp: true},
		{name: "connector without direction errors", args: []string{"midi"}, wantErr: true},
		{name: "connector help", args: []string{"midi", "--help"}, want: &Invocation{Connector: "midi", ConnectorHelp: true}},
		{name: "invalid direction errors", args: []string{"midi", "sideways"}, wantErr: true},
		{
			name: "connector + direction + flags",
			args: []string{"midi", "in", "--server", "ws://x", "--topic", "notes"},
			want: &Invocation{Connector: "midi", Direction: In, FlagArgs: []string{"--server", "ws://x", "--topic", "notes"}},
		},
		{name: "both direction, no flags", args: []string{"osc", "both"}, want: &Invocation{Connector: "osc", Direction: Both, FlagArgs: []string{}}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := Parse(tt.args)
			switch {
			case tt.wantHelp:
				if !errors.Is(err, ErrGlobalHelp) {
					t.Fatalf("want ErrGlobalHelp, got %v", err)
				}
			case tt.wantErr:
				if err == nil || errors.Is(err, ErrGlobalHelp) {
					t.Fatalf("want a plain error, got %v", err)
				}
			default:
				if err != nil {
					t.Fatalf("unexpected error: %v", err)
				}
				if !reflect.DeepEqual(got, tt.want) {
					t.Fatalf("got %+v, want %+v", got, tt.want)
				}
			}
		})
	}
}
