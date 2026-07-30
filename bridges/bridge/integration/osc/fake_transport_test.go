package osc_test

import (
	"sync"

	"github.com/driangle/starfish/bridges/bridge/connectors"
)

// fakeTransport implements connectors.OSCTransport with an in-memory listening
// socket the test drives and a sending socket it inspects. It is safe for the
// connector's listener goroutine and the test to touch concurrently.
type fakeTransport struct {
	in  *fakeIn
	out *fakeOut
}

func newFakeTransport() *fakeTransport {
	return &fakeTransport{in: &fakeIn{}, out: &fakeOut{}}
}

func (t *fakeTransport) OpenIn(int) (connectors.OSCIn, error)           { return t.in, nil }
func (t *fakeTransport) OpenOut(string, int) (connectors.OSCOut, error) { return t.out, nil }

type fakeIn struct {
	mu       sync.Mutex
	onPacket func([]byte)
}

func (in *fakeIn) Listen(fn func([]byte)) error {
	in.mu.Lock()
	defer in.mu.Unlock()
	in.onPacket = fn
	return nil
}

func (in *fakeIn) Close() error { return nil }

// emit simulates a datagram arriving on the connector's listening socket.
func (in *fakeIn) emit(packet []byte) {
	in.mu.Lock()
	fn := in.onPacket
	in.mu.Unlock()
	if fn != nil {
		fn(packet)
	}
}

type fakeOut struct {
	mu   sync.Mutex
	sent [][]byte
}

func (out *fakeOut) Send(packet []byte) error {
	out.mu.Lock()
	defer out.mu.Unlock()
	out.sent = append(out.sent, append([]byte(nil), packet...))
	return nil
}

func (out *fakeOut) Close() error { return nil }

// packets returns a copy of everything sent to the target so far.
func (out *fakeOut) packets() [][]byte {
	out.mu.Lock()
	defer out.mu.Unlock()
	return append([][]byte(nil), out.sent...)
}
