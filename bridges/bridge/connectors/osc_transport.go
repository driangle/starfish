package connectors

import (
	"fmt"
	"net"
	"strconv"
)

// OSCTransport is the small UDP-I/O surface the OSC connector depends on.
// Keeping it behind this interface (rather than reaching for net.UDPConn
// directly) is what lets the connector run against a fake in tests, with no
// sockets involved.
type OSCTransport interface {
	OpenIn(port int) (OSCIn, error)                // listen for OSC on a local UDP port
	OpenOut(host string, port int) (OSCOut, error) // send OSC to a remote host:port
}

// OSCIn is an open listening socket. Listen streams every received datagram (one
// OSC packet each) to fn until the socket is closed.
type OSCIn interface {
	Listen(fn func(packet []byte)) error
	Close() error
}

// OSCOut is an open sending socket that writes each packet as one datagram.
type OSCOut interface {
	Send(packet []byte) error
	Close() error
}

// maxDatagram bounds the read buffer. UDP payloads cannot exceed this, and OSC
// packets in practice are far smaller.
const maxDatagram = 65535

// udpTransport is the production OSCTransport, backed by the OS UDP stack. It is
// the only part of the connector that touches real sockets.
type udpTransport struct{}

// newUDPTransport constructs the real transport. It is the default factory the
// registered connector uses; tests substitute their own.
func newUDPTransport() OSCTransport { return udpTransport{} }

func (udpTransport) OpenIn(port int) (OSCIn, error) {
	conn, err := net.ListenUDP("udp", &net.UDPAddr{Port: port})
	if err != nil {
		return nil, fmt.Errorf("listen udp :%d: %w", port, err)
	}
	return &udpIn{conn: conn}, nil
}

func (udpTransport) OpenOut(host string, port int) (OSCOut, error) {
	addr, err := net.ResolveUDPAddr("udp", net.JoinHostPort(host, strconv.Itoa(port)))
	if err != nil {
		return nil, fmt.Errorf("resolve %s:%d: %w", host, port, err)
	}
	conn, err := net.DialUDP("udp", nil, addr)
	if err != nil {
		return nil, fmt.Errorf("dial udp %s: %w", addr, err)
	}
	return &udpOut{conn: conn}, nil
}

// udpIn adapts a listening UDPConn to OSCIn. Listen runs the receive loop in its
// own goroutine; Close unblocks it by closing the socket.
type udpIn struct {
	conn *net.UDPConn
}

func (in *udpIn) Listen(fn func(packet []byte)) error {
	go func() {
		buf := make([]byte, maxDatagram)
		for {
			n, _, err := in.conn.ReadFromUDP(buf)
			if err != nil {
				return // socket closed (or a fatal read error) — stop listening
			}
			packet := make([]byte, n)
			copy(packet, buf[:n])
			fn(packet)
		}
	}()
	return nil
}

func (in *udpIn) Close() error { return in.conn.Close() }

// udpOut adapts a connected UDPConn to OSCOut.
type udpOut struct {
	conn *net.UDPConn
}

func (out *udpOut) Send(packet []byte) error {
	_, err := out.conn.Write(packet)
	return err
}

func (out *udpOut) Close() error { return out.conn.Close() }
