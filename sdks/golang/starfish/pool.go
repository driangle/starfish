package starfish

import (
	"context"
	"sync"
	"time"
)

// poolTransport is the subset of the connection the pool uses to send frames and
// await correlated replies. *connection satisfies it; tests supply a fake.
type poolTransport interface {
	send(ctx context.Context, f *Frame) error
	sendAndWait(ctx context.Context, f *Frame, timeout time.Duration) (*Frame, error)
}

// Pool is the matchmaking client (§7.3). It enters pools (ad-hoc or policy-based),
// runs the interactive claim/mutual/propose/delegated flows, tracks the member
// roster, and emits a matched event when the server mints a session. Matchmaking
// precedes session membership, so pool operations do not require an active
// session. Access it via Client.Pool.
type Pool struct {
	conn poolTransport
	idg  *idGenerator

	mu          sync.Mutex
	currentPool string
	roster      *poolRoster

	matchedHandlers  []func(PoolMatchedEvent)
	proposalHandlers []func(PoolProposalEvent)
	rejectedHandlers []func(PoolClaimRejectedEvent)
	membersHandlers  []func([]PoolMember)
}

func newPool(conn poolTransport, idg *idGenerator) *Pool {
	return &Pool{conn: conn, idg: idg, roster: newPoolRoster()}
}

// Enter joins a pool by the ad-hoc (legacy) form: the client names the pool and
// supplies its config (§7.3). Works in implicit and non-lockdown Projects; a
// locked-down Project rejects it with project.lockdown. On a matched event the
// client joins the server-minted session (§7.9). Returns the resolved pool name
// and roster.
func (p *Pool) Enter(ctx context.Context, poolName string, opts *PoolEnterOptions) (*PoolEnterResult, error) {
	payload, optimisticPool, err := buildAdHocEnter(poolName, opts)
	if err != nil {
		return nil, err
	}
	return p.enter(ctx, payload, optimisticPool)
}

// EnterPolicy joins a pool by the policy-based form: reference a declared policy
// by name, or leave Policy empty to use the Project's default policy (§7.3,
// §26.4). The policy owns mode/groupSize/filter. Returns the resolved pool name
// and roster.
func (p *Pool) EnterPolicy(ctx context.Context, opts *PoolPolicyEnterOptions) (*PoolEnterResult, error) {
	payload, optimisticPool, err := buildPolicyEnter(opts)
	if err != nil {
		return nil, err
	}
	return p.enter(ctx, payload, optimisticPool)
}

// enter sends a pool/enter request. It sets currentPool optimistically before
// awaiting so an immediate matched event (which handleFrame drops unless it
// matches currentPool) is not lost, and rolls back to the previous pool on
// failure.
func (p *Pool) enter(ctx context.Context, payload map[string]any, optimisticPool string) (*PoolEnterResult, error) {
	frame := &Frame{
		Header: Header{
			V:        1,
			ID:       p.idg.Next("pool"),
			Resource: "pool",
			Method:   "enter",
			Kind:     "request",
		},
		Payload: payload,
	}

	p.mu.Lock()
	previousPool := p.currentPool
	p.currentPool = optimisticPool
	p.mu.Unlock()

	reply, err := p.conn.sendAndWait(ctx, frame, 0)
	if err != nil {
		// Undo the optimistic currentPool (unless a concurrent enter already moved
		// it on) so handleFrame stops accepting events for a pool never entered.
		p.mu.Lock()
		if p.currentPool == optimisticPool {
			p.currentPool = previousPool
			if previousPool == "" {
				p.roster.clear()
			}
		}
		p.mu.Unlock()
		return nil, err
	}

	// For a default-policy entry the pool name is unknown until the response;
	// reconcile currentPool with the server-reported pool so events route.
	var notify bool
	p.mu.Lock()
	if resolved, ok := reply.Payload["pool"].(string); ok && resolved != "" {
		p.currentPool = resolved
	}
	if members, ok := parsePoolMembers(reply.Payload["members"]); ok {
		p.roster.addAll(members)
		notify = true
	}
	members := p.roster.snapshot()
	resolvedPool := p.currentPool
	handlers := cloneMembersHandlers(p.membersHandlers)
	p.mu.Unlock()

	if notify {
		notifyMembers(handlers, members)
	}
	return &PoolEnterResult{Pool: resolvedPool, Members: members}, nil
}

// Leave leaves a pool. If it is the current pool, local roster state is cleared.
func (p *Pool) Leave(ctx context.Context, poolName string) error {
	if err := validateIdentifier(poolName, "pool name"); err != nil {
		return err
	}
	frame := p.request("leave", map[string]any{"pool": poolName})
	err := p.conn.send(ctx, frame)

	p.mu.Lock()
	if p.currentPool == poolName {
		p.clearLocked()
	}
	p.mu.Unlock()
	return err
}

// Claim claims a target member from the roster (claim/mutual modes).
func (p *Pool) Claim(ctx context.Context, poolName, targetID string) error {
	if err := validateIdentifier(poolName, "pool name"); err != nil {
		return err
	}
	if err := validateIdentifier(targetID, "target ID"); err != nil {
		return err
	}
	return p.conn.send(ctx, p.request("claim", map[string]any{"pool": poolName, "target": targetID}))
}

// Accept accepts a proposal from another member (propose mode).
func (p *Pool) Accept(ctx context.Context, poolName, fromID string) error {
	if err := validateIdentifier(poolName, "pool name"); err != nil {
		return err
	}
	if err := validateIdentifier(fromID, "from ID"); err != nil {
		return err
	}
	return p.conn.send(ctx, p.request("accept", map[string]any{"pool": poolName, "from": fromID}))
}

// Reject rejects a proposal from another member (propose mode).
func (p *Pool) Reject(ctx context.Context, poolName, fromID string) error {
	if err := validateIdentifier(poolName, "pool name"); err != nil {
		return err
	}
	if err := validateIdentifier(fromID, "from ID"); err != nil {
		return err
	}
	return p.conn.send(ctx, p.request("reject", map[string]any{"pool": poolName, "from": fromID}))
}

// Assign groups members into sessions as a matchmaker (delegated mode). Each
// group is a list of member ids. The server acknowledges but returns no data.
func (p *Pool) Assign(ctx context.Context, poolName string, groups [][]string) error {
	if err := validateIdentifier(poolName, "pool name"); err != nil {
		return err
	}
	if len(groups) == 0 {
		return errEmptyGroups
	}
	for _, g := range groups {
		if len(g) == 0 {
			return errEmptyGroup
		}
	}
	_, err := p.conn.sendAndWait(ctx, p.request("assign", map[string]any{"pool": poolName, "groups": groups}), 0)
	return err
}

// Members returns a snapshot of the current pool's roster.
func (p *Pool) Members() []PoolMember {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.roster.snapshot()
}

// OnMatched registers a handler fired when the client is matched into a session.
func (p *Pool) OnMatched(fn func(PoolMatchedEvent)) Unsubscribe {
	return registerHandler(&p.mu, &p.matchedHandlers, fn)
}

// OnProposal registers a handler fired when another member proposes a match.
func (p *Pool) OnProposal(fn func(PoolProposalEvent)) Unsubscribe {
	return registerHandler(&p.mu, &p.proposalHandlers, fn)
}

// OnClaimRejected registers a handler fired when a claim the client made is rejected.
func (p *Pool) OnClaimRejected(fn func(PoolClaimRejectedEvent)) Unsubscribe {
	return registerHandler(&p.mu, &p.rejectedHandlers, fn)
}

// OnMembersChange registers a handler fired whenever the roster changes.
func (p *Pool) OnMembersChange(fn func([]PoolMember)) Unsubscribe {
	return registerHandler(&p.mu, &p.membersHandlers, fn)
}

// handleFrame processes inbound pool events for the current pool.
func (p *Pool) handleFrame(f *Frame) {
	if f.Header.Resource != "pool" {
		return
	}
	pool, _ := f.Payload["pool"].(string)
	if pool == "" {
		return
	}

	p.mu.Lock()
	if pool != p.currentPool {
		p.mu.Unlock()
		return
	}

	var (
		membersChanged  bool
		matchedEvent    *PoolMatchedEvent
		proposalEvent   *PoolProposalEvent
		rejectedEvent   *PoolClaimRejectedEvent
		membersHandlers = cloneMembersHandlers(p.membersHandlers)
	)

	switch f.Header.Method {
	case "member-joined":
		if m, ok := parsePoolMember(f.Payload["member"]); ok {
			p.roster.add(m)
			membersChanged = true
		}
	case "member-left":
		if id, ok := f.Payload["memberId"].(string); ok {
			p.roster.remove(id)
			membersChanged = true
		}
	case "matched":
		session, _ := f.Payload["session"].(string)
		peers, _ := parsePoolMembers(f.Payload["peers"])
		matchedEvent = &PoolMatchedEvent{Pool: pool, Session: session, Peers: peers}
		p.clearLocked()
		membersChanged = true
	case "proposal":
		from, _ := f.Payload["from"].(string)
		attrs, _ := f.Payload["attributes"].(map[string]any)
		proposalEvent = &PoolProposalEvent{Pool: pool, From: from, Attributes: attrs}
	case "claim-rejected":
		target, _ := f.Payload["target"].(string)
		rejectedEvent = &PoolClaimRejectedEvent{Pool: pool, Target: target}
	}

	members := p.roster.snapshot()
	matchedHandlers := append([]func(PoolMatchedEvent){}, p.matchedHandlers...)
	proposalHandlers := append([]func(PoolProposalEvent){}, p.proposalHandlers...)
	rejectedHandlers := append([]func(PoolClaimRejectedEvent){}, p.rejectedHandlers...)
	p.mu.Unlock()

	if matchedEvent != nil {
		for _, h := range matchedHandlers {
			if h != nil {
				h(*matchedEvent)
			}
		}
	}
	if proposalEvent != nil {
		for _, h := range proposalHandlers {
			if h != nil {
				h(*proposalEvent)
			}
		}
	}
	if rejectedEvent != nil {
		for _, h := range rejectedHandlers {
			if h != nil {
				h(*rejectedEvent)
			}
		}
	}
	if membersChanged {
		notifyMembers(membersHandlers, members)
	}
}

// clear resets local pool state (roster + currentPool).
func (p *Pool) clear() {
	p.mu.Lock()
	p.clearLocked()
	p.mu.Unlock()
}

func (p *Pool) clearLocked() {
	p.currentPool = ""
	p.roster.clear()
}

func (p *Pool) request(method string, payload map[string]any) *Frame {
	return &Frame{
		Header: Header{
			V:        1,
			ID:       p.idg.Next("pool"),
			Resource: "pool",
			Method:   method,
			Kind:     "request",
		},
		Payload: payload,
	}
}
