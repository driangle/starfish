package midi_test

import (
	"sync"

	"github.com/driangle/starfish/bridges/bridge/connectors"
)

// fakeDriver implements connectors.MIDIDriver with an in-memory input the test
// drives and an output the test inspects. It is safe for the connector's
// listener goroutine and the test to touch concurrently.
type fakeDriver struct {
	in  *fakeIn
	out *fakeOut
}

func newFakeDriver() *fakeDriver {
	return &fakeDriver{in: &fakeIn{}, out: &fakeOut{}}
}

func (d *fakeDriver) Ins() ([]string, error)                     { return []string{"Fake MIDI"}, nil }
func (d *fakeDriver) Outs() ([]string, error)                    { return []string{"Fake MIDI"}, nil }
func (d *fakeDriver) OpenIn(string) (connectors.MIDIIn, error)   { return d.in, nil }
func (d *fakeDriver) OpenOut(string) (connectors.MIDIOut, error) { return d.out, nil }
func (d *fakeDriver) Close() error                               { return nil }

type fakeIn struct {
	mu    sync.Mutex
	onMsg func([]byte)
}

func (in *fakeIn) Listen(fn func([]byte)) error {
	in.mu.Lock()
	defer in.mu.Unlock()
	in.onMsg = fn
	return nil
}

func (in *fakeIn) Close() error { return nil }

// emit simulates the device sending a MIDI message to the connector's listener.
func (in *fakeIn) emit(msg []byte) {
	in.mu.Lock()
	fn := in.onMsg
	in.mu.Unlock()
	if fn != nil {
		fn(msg)
	}
}

type fakeOut struct {
	mu   sync.Mutex
	sent [][]byte
}

func (out *fakeOut) Send(msg []byte) error {
	out.mu.Lock()
	defer out.mu.Unlock()
	out.sent = append(out.sent, append([]byte(nil), msg...))
	return nil
}

func (out *fakeOut) Close() error { return nil }

// messages returns a copy of everything sent to the device so far.
func (out *fakeOut) messages() [][]byte {
	out.mu.Lock()
	defer out.mu.Unlock()
	return append([][]byte(nil), out.sent...)
}
