package starfish

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"
)

// fakePoolConn is a poolTransport double: it records sent frames and returns a
// queued response (or error) for sendAndWait.
type fakePoolConn struct {
	mu       sync.Mutex
	frames   []*Frame
	response *Frame
	waitErr  error
	sendErr  error
}

func (f *fakePoolConn) send(_ context.Context, frame *Frame) error {
	f.mu.Lock()
	f.frames = append(f.frames, frame)
	f.mu.Unlock()
	return f.sendErr
}

func (f *fakePoolConn) sendAndWait(_ context.Context, frame *Frame, _ time.Duration) (*Frame, error) {
	f.mu.Lock()
	f.frames = append(f.frames, frame)
	f.mu.Unlock()
	if f.waitErr != nil {
		return nil, f.waitErr
	}
	return f.response, nil
}

func (f *fakePoolConn) sent() []*Frame {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := make([]*Frame, len(f.frames))
	copy(out, f.frames)
	return out
}

func (f *fakePoolConn) lastFrame() *Frame {
	frames := f.sent()
	if len(frames) == 0 {
		return nil
	}
	return frames[len(frames)-1]
}

func newTestPool(response *Frame) (*Pool, *fakePoolConn) {
	conn := &fakePoolConn{response: response}
	return newPool(conn, &IDGenerator{}), conn
}

func enterResponse(extra map[string]any) *Frame {
	payload := map[string]any{"status": "ok", "pool": "lobby"}
	for k, v := range extra {
		payload[k] = v
	}
	return &Frame{Header: Header{Resource: "pool", Method: "enter", Kind: "response"}, Payload: payload}
}

func poolEvent(method string, payload map[string]any) *Frame {
	return &Frame{Header: Header{Resource: "pool", Method: method, Kind: "event"}, Payload: payload}
}

func ctx() context.Context { return context.Background() }

func TestPool_StartsEmpty(t *testing.T) {
	pool, _ := newTestPool(nil)
	if len(pool.Members()) != 0 {
		t.Fatalf("expected empty members, got %v", pool.Members())
	}
}

func TestPool_EnterSendsFrameAndReturnsResponse(t *testing.T) {
	resp := enterResponse(map[string]any{"mode": "auto", "groupSize": float64(2)})
	pool, conn := newTestPool(resp)

	got, err := pool.Enter(ctx(), "lobby", &PoolEnterOptions{GroupSize: 2})
	if err != nil {
		t.Fatalf("Enter: %v", err)
	}
	if got != resp {
		t.Fatalf("expected the enter response to be returned")
	}
	frame := conn.lastFrame()
	if frame.Header.Resource != "pool" || frame.Header.Method != "enter" {
		t.Fatalf("unexpected frame header: %+v", frame.Header)
	}
	if frame.Payload["pool"] != "lobby" || frame.Payload["groupSize"] != 2 {
		t.Fatalf("unexpected enter payload: %v", frame.Payload)
	}
}

func TestPool_EnterPopulatesMembersInClaimModes(t *testing.T) {
	resp := enterResponse(map[string]any{
		"mode":      "claim",
		"groupSize": float64(2),
		"members": []any{
			map[string]any{"id": "alice", "attributes": map[string]any{"mood": "calm"}},
			map[string]any{"id": "bob", "attributes": map[string]any{"mood": "wild"}},
		},
	})
	pool, _ := newTestPool(resp)

	if _, err := pool.Enter(ctx(), "lobby", &PoolEnterOptions{GroupSize: 2, Mode: PoolModeClaim}); err != nil {
		t.Fatalf("Enter: %v", err)
	}

	members := pool.Members()
	if len(members) != 2 || members[0].ID != "alice" || members[1].ID != "bob" {
		t.Fatalf("unexpected members: %+v", members)
	}
	if members[0].Attributes["mood"] != "calm" {
		t.Fatalf("expected alice's attributes to be populated")
	}
}

func TestPool_EnterSendsAllOptions(t *testing.T) {
	pool, conn := newTestPool(enterResponse(nil))

	_, err := pool.Enter(ctx(), "lobby", &PoolEnterOptions{
		GroupSize:  3,
		Mode:       PoolModeDelegated,
		Role:       PoolRoleMatchmaker,
		Attributes: map[string]any{"region": "us"},
		Filter:     map[string]string{"language": "@self"},
		Create:     true,
	})
	if err != nil {
		t.Fatalf("Enter: %v", err)
	}

	p := conn.lastFrame().Payload
	if p["pool"] != "lobby" || p["groupSize"] != 3 || p["mode"] != "delegated" ||
		p["role"] != "matchmaker" || p["create"] != true {
		t.Fatalf("unexpected payload: %v", p)
	}
	if attrs, ok := p["attributes"].(map[string]any); !ok || attrs["region"] != "us" {
		t.Fatalf("unexpected attributes: %v", p["attributes"])
	}
	if filter, ok := p["filter"].(map[string]string); !ok || filter["language"] != "@self" {
		t.Fatalf("unexpected filter: %v", p["filter"])
	}
}

func TestPool_EnterRestoresCurrentPoolOnFailure(t *testing.T) {
	pool, conn := newTestPool(nil)
	conn.waitErr = errors.New("timeout")

	if _, err := pool.Enter(ctx(), "lobby", &PoolEnterOptions{GroupSize: 2}); err == nil {
		t.Fatal("expected Enter to fail")
	}

	// currentPool rolled back to "", so a late event for the never-entered pool
	// must be dropped rather than mutating the roster (M7).
	pool.handleFrame(poolEvent("member-joined", map[string]any{"pool": "lobby", "member": map[string]any{"id": "ghost"}}))
	if len(pool.Members()) != 0 {
		t.Fatalf("expected roster to stay empty, got %v", pool.Members())
	}
}

func TestPool_EnterPolicySendsPolicyAndAttributes(t *testing.T) {
	pool, conn := newTestPool(enterResponse(map[string]any{"pool": "duos", "mode": "auto"}))

	_, err := pool.EnterPolicy(ctx(), &PoolPolicyEnterOptions{Policy: "duos", Attributes: map[string]any{"language": "en"}})
	if err != nil {
		t.Fatalf("EnterPolicy: %v", err)
	}

	p := conn.lastFrame().Payload
	if p["policy"] != "duos" {
		t.Fatalf("expected policy in payload, got %v", p)
	}
	if _, ok := p["pool"]; ok {
		t.Fatalf("policy enter must not send a client pool name: %v", p)
	}
	if attrs, ok := p["attributes"].(map[string]any); !ok || attrs["language"] != "en" {
		t.Fatalf("unexpected attributes: %v", p["attributes"])
	}
}

func TestPool_EnterPolicyNamedRoutesMatched(t *testing.T) {
	pool, _ := newTestPool(enterResponse(map[string]any{"pool": "duos"}))
	if _, err := pool.EnterPolicy(ctx(), &PoolPolicyEnterOptions{Policy: "duos"}); err != nil {
		t.Fatalf("EnterPolicy: %v", err)
	}

	var events []PoolMatchedEvent
	pool.OnMatched(func(e PoolMatchedEvent) { events = append(events, e) })
	pool.handleFrame(poolEvent("matched", map[string]any{"pool": "duos", "session": "dt-1", "peers": []any{}}))

	if len(events) != 1 || events[0].Session != "dt-1" {
		t.Fatalf("expected one matched event for dt-1, got %+v", events)
	}
}

func TestPool_EnterDefaultPolicyAdoptsServerPool(t *testing.T) {
	// enterResponse defaults to pool "lobby" — the server-resolved default policy.
	pool, conn := newTestPool(enterResponse(nil))
	if _, err := pool.EnterPolicy(ctx(), &PoolPolicyEnterOptions{}); err != nil {
		t.Fatalf("EnterPolicy: %v", err)
	}
	if len(conn.lastFrame().Payload) != 0 {
		t.Fatalf("default-policy enter must send an empty payload, got %v", conn.lastFrame().Payload)
	}

	// currentPool was reconciled from the response, so the match routes.
	var events []PoolMatchedEvent
	pool.OnMatched(func(e PoolMatchedEvent) { events = append(events, e) })
	pool.handleFrame(poolEvent("matched", map[string]any{"pool": "lobby", "session": "dt-2", "peers": []any{}}))
	if len(events) != 1 {
		t.Fatalf("expected the match to route, got %+v", events)
	}
}

func TestPool_LeaveSendsFrameAndClears(t *testing.T) {
	pool, conn := newTestPool(enterResponse(map[string]any{"members": []any{map[string]any{"id": "alice"}}}))
	if _, err := pool.Enter(ctx(), "lobby", &PoolEnterOptions{GroupSize: 2, Mode: PoolModeClaim}); err != nil {
		t.Fatalf("Enter: %v", err)
	}

	if err := pool.Leave(ctx(), "lobby"); err != nil {
		t.Fatalf("Leave: %v", err)
	}
	frame := conn.lastFrame()
	if frame.Header.Method != "leave" || frame.Payload["pool"] != "lobby" {
		t.Fatalf("unexpected leave frame: %+v", frame)
	}
	if len(pool.Members()) != 0 {
		t.Fatalf("expected roster cleared after leaving the current pool")
	}
}

func TestPool_InteractiveFrames(t *testing.T) {
	cases := []struct {
		name    string
		call    func(p *Pool) error
		method  string
		payload map[string]any
	}{
		{"claim", func(p *Pool) error { return p.Claim(ctx(), "lobby", "alice") }, "claim", map[string]any{"pool": "lobby", "target": "alice"}},
		{"accept", func(p *Pool) error { return p.Accept(ctx(), "lobby", "alice") }, "accept", map[string]any{"pool": "lobby", "from": "alice"}},
		{"reject", func(p *Pool) error { return p.Reject(ctx(), "lobby", "alice") }, "reject", map[string]any{"pool": "lobby", "from": "alice"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			pool, conn := newTestPool(nil)
			if err := tc.call(pool); err != nil {
				t.Fatalf("%s: %v", tc.name, err)
			}
			frame := conn.lastFrame()
			if frame.Header.Method != tc.method {
				t.Fatalf("expected method %q, got %q", tc.method, frame.Header.Method)
			}
			for k, v := range tc.payload {
				if frame.Payload[k] != v {
					t.Fatalf("payload[%q] = %v, want %v", k, frame.Payload[k], v)
				}
			}
		})
	}
}

func TestPool_AssignSendsFrameAndReturnsResponse(t *testing.T) {
	resp := &Frame{
		Header:  Header{Resource: "pool", Method: "assign", Kind: "response"},
		Payload: map[string]any{"status": "ok", "pool": "lobby"},
	}
	pool, conn := newTestPool(resp)

	got, err := pool.Assign(ctx(), "lobby", [][]string{{"alice", "bob"}})
	if err != nil {
		t.Fatalf("Assign: %v", err)
	}
	if got != resp {
		t.Fatalf("expected assign response returned")
	}
	frame := conn.lastFrame()
	if frame.Header.Method != "assign" || frame.Payload["pool"] != "lobby" {
		t.Fatalf("unexpected assign frame: %+v", frame)
	}
	if groups, ok := frame.Payload["groups"].([][]string); !ok || groups[0][0] != "alice" {
		t.Fatalf("unexpected groups: %v", frame.Payload["groups"])
	}
}

func TestPool_MembersUpdateOnJoinAndLeave(t *testing.T) {
	pool, _ := newTestPool(enterResponse(map[string]any{"mode": "claim", "groupSize": float64(2),
		"members": []any{map[string]any{"id": "alice"}, map[string]any{"id": "bob"}}}))
	if _, err := pool.Enter(ctx(), "lobby", &PoolEnterOptions{GroupSize: 2, Mode: PoolModeClaim}); err != nil {
		t.Fatalf("Enter: %v", err)
	}

	pool.handleFrame(poolEvent("member-left", map[string]any{"pool": "lobby", "memberId": "alice", "reason": "left"}))
	if members := pool.Members(); len(members) != 1 || members[0].ID != "bob" {
		t.Fatalf("expected only bob after member-left, got %+v", members)
	}

	pool.handleFrame(poolEvent("member-joined", map[string]any{"pool": "lobby", "member": map[string]any{"id": "carol"}}))
	if members := pool.Members(); len(members) != 2 || members[1].ID != "carol" {
		t.Fatalf("expected carol appended, got %+v", members)
	}
}

func TestPool_MatchedEmitsAndClears(t *testing.T) {
	pool, _ := newTestPool(enterResponse(map[string]any{"members": []any{map[string]any{"id": "alice"}}}))
	if _, err := pool.Enter(ctx(), "lobby", &PoolEnterOptions{GroupSize: 2, Mode: PoolModeClaim}); err != nil {
		t.Fatalf("Enter: %v", err)
	}

	var got PoolMatchedEvent
	pool.OnMatched(func(e PoolMatchedEvent) { got = e })
	pool.handleFrame(poolEvent("matched", map[string]any{
		"pool": "lobby", "session": "dt-abc",
		"peers": []any{map[string]any{"id": "me"}, map[string]any{"id": "alice"}},
	}))

	if got.Session != "dt-abc" || len(got.Peers) != 2 {
		t.Fatalf("unexpected matched event: %+v", got)
	}
	if len(pool.Members()) != 0 {
		t.Fatalf("expected state cleared after matching, got %v", pool.Members())
	}
}

func TestPool_ProposalAndClaimRejected(t *testing.T) {
	pool, _ := newTestPool(enterResponse(nil))
	if _, err := pool.Enter(ctx(), "lobby", &PoolEnterOptions{GroupSize: 2, Mode: PoolModePropose}); err != nil {
		t.Fatalf("Enter: %v", err)
	}

	var proposal PoolProposalEvent
	var rejected PoolClaimRejectedEvent
	pool.OnProposal(func(e PoolProposalEvent) { proposal = e })
	pool.OnClaimRejected(func(e PoolClaimRejectedEvent) { rejected = e })

	pool.handleFrame(poolEvent("proposal", map[string]any{"pool": "lobby", "from": "alice", "attributes": map[string]any{"mood": "calm"}}))
	if proposal.From != "alice" || proposal.Attributes["mood"] != "calm" {
		t.Fatalf("unexpected proposal: %+v", proposal)
	}

	pool.handleFrame(poolEvent("claim-rejected", map[string]any{"pool": "lobby", "target": "bob"}))
	if rejected.Target != "bob" {
		t.Fatalf("unexpected claim-rejected: %+v", rejected)
	}
}

func TestPool_IgnoresOtherPoolsAndMissingPool(t *testing.T) {
	pool, _ := newTestPool(enterResponse(nil))
	if _, err := pool.Enter(ctx(), "lobby", &PoolEnterOptions{GroupSize: 2}); err != nil {
		t.Fatalf("Enter: %v", err)
	}

	pool.handleFrame(poolEvent("member-joined", map[string]any{"pool": "other", "member": map[string]any{"id": "alice"}}))
	pool.handleFrame(poolEvent("member-joined", map[string]any{"member": map[string]any{"id": "bob"}}))
	if len(pool.Members()) != 0 {
		t.Fatalf("expected roster untouched, got %v", pool.Members())
	}
}

func TestPool_OnMembersChangeNotifies(t *testing.T) {
	pool, _ := newTestPool(enterResponse(nil))
	if _, err := pool.Enter(ctx(), "lobby", &PoolEnterOptions{GroupSize: 2, Mode: PoolModeClaim}); err != nil {
		t.Fatalf("Enter: %v", err)
	}

	var updates [][]PoolMember
	pool.OnMembersChange(func(m []PoolMember) { updates = append(updates, m) })

	pool.handleFrame(poolEvent("member-joined", map[string]any{"pool": "lobby", "member": map[string]any{"id": "alice"}}))
	pool.handleFrame(poolEvent("member-joined", map[string]any{"pool": "lobby", "member": map[string]any{"id": "bob"}}))

	if len(updates) != 2 || len(updates[0]) != 1 || len(updates[1]) != 2 {
		t.Fatalf("unexpected member updates: %+v", updates)
	}
}

func TestPool_ClearResetsMembers(t *testing.T) {
	pool, _ := newTestPool(enterResponse(map[string]any{"members": []any{map[string]any{"id": "alice"}}}))
	if _, err := pool.Enter(ctx(), "lobby", &PoolEnterOptions{GroupSize: 2, Mode: PoolModeClaim}); err != nil {
		t.Fatalf("Enter: %v", err)
	}
	if len(pool.Members()) != 1 {
		t.Fatalf("expected one member before clear")
	}
	pool.clear()
	if len(pool.Members()) != 0 {
		t.Fatalf("expected members cleared")
	}
}

func TestPool_Validation(t *testing.T) {
	pool, conn := newTestPool(nil)

	if _, err := pool.Enter(ctx(), "", &PoolEnterOptions{GroupSize: 2}); err == nil {
		t.Fatal("expected empty pool name to error")
	}
	if _, err := pool.Enter(ctx(), "lobby", &PoolEnterOptions{GroupSize: 1}); err == nil {
		t.Fatal("expected groupSize < 2 to error")
	}
	if _, err := pool.Assign(ctx(), "lobby", nil); err == nil {
		t.Fatal("expected empty groups to error")
	}
	if _, err := pool.Assign(ctx(), "lobby", [][]string{{}}); err == nil {
		t.Fatal("expected an empty group to error")
	}
	if err := pool.Claim(ctx(), "", "alice"); err == nil {
		t.Fatal("expected empty pool name to error")
	}
	if err := pool.Accept(ctx(), "lobby", ""); err == nil {
		t.Fatal("expected empty from id to error")
	}
	if len(conn.sent()) != 0 {
		t.Fatalf("no frames should be sent on validation failure, got %d", len(conn.sent()))
	}
}
