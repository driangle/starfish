package bridgetest

import (
	"io"
	"log/slog"
	"sync"
	"testing"

	"github.com/driangle/starfish/sdks/golang/starfish"
)

// discardLogger silences connector logging in tests.
func discardLogger() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

// FrameCollector accumulates frames received on the SDK's callback goroutine.
type FrameCollector struct {
	mu     sync.Mutex
	frames []*starfish.Frame
}

// Add is the handler to register with Client.On.
func (fc *FrameCollector) Add(f *starfish.Frame) {
	fc.mu.Lock()
	defer fc.mu.Unlock()
	fc.frames = append(fc.frames, f)
}

// Len reports how many frames have arrived so far.
func (fc *FrameCollector) Len() int {
	fc.mu.Lock()
	defer fc.mu.Unlock()
	return len(fc.frames)
}

// First returns the payload of the first frame received.
func (fc *FrameCollector) First() map[string]any {
	fc.mu.Lock()
	defer fc.mu.Unlock()
	return fc.frames[0].Payload
}

// AssertString checks a string payload field.
func AssertString(t *testing.T, p map[string]any, key, want string) {
	t.Helper()
	if got, _ := p[key].(string); got != want {
		t.Fatalf("payload[%q] = %v, want %q", key, p[key], want)
	}
}

// AssertNum checks a numeric payload field. JSON decoding yields float64.
func AssertNum(t *testing.T, p map[string]any, key string, want int) {
	t.Helper()
	got, ok := p[key].(float64)
	if !ok || int(got) != want {
		t.Fatalf("payload[%q] = %v, want %d", key, p[key], want)
	}
}
