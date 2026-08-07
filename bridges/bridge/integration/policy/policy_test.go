// Package policy_test is the bridge's policy-landing end-to-end suite. Where the
// midi/osc suites join a fixed --session, this suite exercises the bridge's
// --policy path: the bridge enters a declared matchmaking policy and the server
// mints the session. It provisions the Project + policy through the control-plane
// admin API, so it skips cleanly when the runner started no management-keyed
// server. It reuses the real MIDI connector (with a fake driver) to assert a
// topic message flows once the bridge and peer are matched together.
package policy_test

import (
	"context"
	"testing"
	"time"

	bt "github.com/driangle/starfish/bridges/bridge/integration/bridgetest"

	"github.com/driangle/starfish/bridges/bridge/bridge"
	"github.com/driangle/starfish/bridges/bridge/connectors"
	"github.com/driangle/starfish/sdks/golang/starfish"
)

const (
	project = "bridge-policy"
	policy  = "pair"
	topic   = "midi"
)

// deviceFlags selects the fake device the connector opens.
var deviceFlags = bt.MapFlags{"device": "Fake"}

func newConnector(drv *fakeDriver) bridge.Connector {
	return connectors.NewWithDriver(func() (connectors.MIDIDriver, error) { return drv, nil })
}

// TestPolicyJoin drives the bridge's --policy landing against a real server: the
// bridge enters a groupSize-2 auto policy and a peer enters the same pool, so the
// server matches them into one minted session. Once co-located, a MIDI note at
// the bridge's fake device is published to the topic and observed by the peer —
// proving both landed in the same server-minted session and a topic message
// flows across it.
func TestPolicyJoin(t *testing.T) {
	url := bt.ServerURL(t)
	admin := bt.RequireAdmin(t)

	// Bound the run so a failed match fails fast instead of hanging the bridge's
	// (blocking) policy join and the peer's for the full test timeout.
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	bt.ProvisionPairProject(t, admin, project, policy, 2)

	// The peer enters the same pool and blocks until the server pairs it with the
	// bridge. Start it first so it is already waiting when the bridge enters.
	peer := bt.NewPolicyPeer(t, ctx, url, project, policy)

	drv := newFakeDriver()
	bt.StartConnector(t, ctx, bt.Run{
		URL: url, Project: project, Policy: policy, Topic: topic,
		Direction: bridge.In, Flags: deviceFlags, Connector: newConnector(drv),
	})

	// The bridge has matched (StartConnector returned); confirm the peer did too.
	peer.AwaitMatch(t)

	// The peer sees the bridge in its session roster — direct proof the server
	// landed both in the one minted session.
	bt.WaitFor(t, "bridge in the peer's session roster", func() bool {
		for _, c := range peer.Client.Clients() {
			if c.Role == "bridge" {
				return true
			}
		}
		return false
	})

	// A topic message flows across the minted session.
	frames := &bt.FrameCollector{}
	if err := peer.Client.Subscribe(ctx, topic); err != nil {
		t.Fatalf("peer subscribe: %v", err)
	}
	peer.Client.On(starfish.EventFilter{Resource: "topic", Method: "message", Topic: topic}, frames.Add)
	bt.Settle()

	drv.in.emit([]byte{0x90, 60, 127}) // noteOn C4, full velocity

	bt.WaitFor(t, "published noteOn frame", func() bool { return frames.Len() >= 1 })
	got := frames.First()
	bt.AssertString(t, got, "type", "noteOn")
	bt.AssertNum(t, got, "channel", 0)
	bt.AssertNum(t, got, "note", 60)
	bt.AssertNum(t, got, "velocity", 127)
}
