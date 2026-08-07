package starfish

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"time"
)

// StateScope defines the visibility scope of a state key.
type StateScope string

const (
	// ScopeSelf keeps a state key private to the writing client.
	ScopeSelf StateScope = "self"
	// ScopeSession shares a state key with every client in the session.
	ScopeSession StateScope = "session"
)

// StateOp defines the operation to perform on a state key.
type StateOp string

const (
	// OpReplace overwrites the key's value outright.
	OpReplace StateOp = "replace"
	// OpMerge shallow-merges an object value into the existing one.
	OpMerge StateOp = "merge"
	// OpSetAdd adds an element to a set-valued key.
	OpSetAdd StateOp = "set.add"
	// OpSetRemove removes an element from a set-valued key.
	OpSetRemove StateOp = "set.remove"
	// OpListAdd appends an element to a list-valued key.
	OpListAdd StateOp = "list.add"
	// OpListRemove removes an element from a list-valued key.
	OpListRemove StateOp = "list.remove"
	// OpCounterAdd atomically increments a numeric counter key by the given delta.
	OpCounterAdd StateOp = "counter.add"
	// OpDelete removes the key entirely.
	OpDelete StateOp = "delete"
)

// SetOptions configures a state/set request.
type SetOptions struct {
	Key             string
	Scope           StateScope
	Op              StateOp
	Value           any
	ExpectedVersion *int
}

// GetOptions configures a state/get request.
type GetOptions struct {
	Key   string
	Scope StateScope
}

// StateSubscribeOptions selects the keys and/or prefixes for a per-key state
// subscription (§12.4). At least one key or prefix must be present when passed to
// SubscribeState; UnsubscribeState with an empty value clears all subscriptions.
type StateSubscribeOptions struct {
	Keys     []string
	Prefixes []string
}

// StateResult is the response from a state operation.
type StateResult struct {
	Key     string
	Scope   StateScope
	Value   any `json:"value"`
	Version int
	Op      StateOp // only set in change notifications
	From    string  // only set in change notifications
}

// stateTransport is the subset of the connection the state manager uses to send
// frames and await correlated replies. *connection satisfies it; tests supply a
// fake.
type stateTransport interface {
	send(ctx context.Context, f *Frame) error
	sendAndWait(ctx context.Context, f *Frame, timeout time.Duration) (*Frame, error)
}

// stateManager handles shared state operations: set/get plus per-key subscription
// tracking (§12.4) and routing of state/changed events to registered handlers.
type stateManager struct {
	conn    stateTransport
	idg     *idGenerator
	session func() string

	mu       sync.RWMutex
	keys     map[string]struct{}
	prefixes map[string]struct{}
	handlers map[uint64]Handler
	nextID   uint64
}

func newStateManager(conn stateTransport, idg *idGenerator, session func() string) *stateManager {
	return &stateManager{
		conn:     conn,
		idg:      idg,
		session:  session,
		keys:     make(map[string]struct{}),
		prefixes: make(map[string]struct{}),
		handlers: make(map[uint64]Handler),
	}
}

// set writes a value to the shared state store.
func (d *stateManager) set(ctx context.Context, opts *SetOptions) (*StateResult, error) {
	// Validate value size for replace/merge operations
	if opts.Value != nil {
		value, err := json.Marshal(opts.Value)
		if err != nil {
			return nil, err
		}
		if err := ValidatePayloadSize(value, MaxStateValueSize, "state value"); err != nil {
			return nil, err
		}
	}

	ts := time.Now().UnixMilli()
	payload := map[string]any{
		"key":   opts.Key,
		"scope": string(opts.Scope),
		"op":    string(opts.Op),
	}
	if opts.Value != nil {
		payload["value"] = opts.Value
	}
	if opts.ExpectedVersion != nil {
		payload["expectedVersion"] = *opts.ExpectedVersion
	}

	frame := &Frame{
		Header: Header{
			V:        1,
			ID:       d.idg.Next("state"),
			Resource: "state",
			Method:   "set",
			Kind:     "request",
			Session:  d.session(),
			Ts:       &ts,
		},
		Payload: payload,
	}

	reply, err := d.conn.sendAndWait(ctx, frame, 0)
	if err != nil {
		return nil, err
	}

	return parseStateResult(reply.Payload), nil
}

// get reads a value from the shared state store.
func (d *stateManager) get(ctx context.Context, opts *GetOptions) (*StateResult, error) {
	ts := time.Now().UnixMilli()
	frame := &Frame{
		Header: Header{
			V:        1,
			ID:       d.idg.Next("state"),
			Resource: "state",
			Method:   "get",
			Kind:     "request",
			Session:  d.session(),
			Ts:       &ts,
		},
		Payload: map[string]any{
			"key":   opts.Key,
			"scope": string(opts.Scope),
		},
	}

	reply, err := d.conn.sendAndWait(ctx, frame, 0)
	if err != nil {
		return nil, err
	}

	return parseStateResult(reply.Payload), nil
}

// subscribe registers a per-key/prefix subscription (§12.4). It requires at least
// one key or prefix, sends a state/subscribe request, and — on success — unions the
// keys/prefixes into the connection's subscription set. Repeated calls are
// additive, matching the spec.
func (d *stateManager) subscribe(ctx context.Context, opts *StateSubscribeOptions) error {
	if opts == nil || (len(opts.Keys) == 0 && len(opts.Prefixes) == 0) {
		return ErrInvalidSubscription
	}

	frame := d.subscriptionFrame("subscribe", opts.Keys, opts.Prefixes)
	if _, err := d.conn.sendAndWait(ctx, frame, 0); err != nil {
		return err
	}

	d.mu.Lock()
	for _, k := range opts.Keys {
		d.keys[k] = struct{}{}
	}
	for _, p := range opts.Prefixes {
		d.prefixes[p] = struct{}{}
	}
	d.mu.Unlock()
	return nil
}

// unsubscribe removes specific keys and/or prefixes from the subscription set.
// Omitting both clears all state subscriptions for the connection. Delivery is
// fire-and-forget (mirroring topic unsubscribe); the local set is updated
// regardless. Idempotent (§12.4).
func (d *stateManager) unsubscribe(ctx context.Context, opts *StateSubscribeOptions) error {
	var keys, prefixes []string
	if opts != nil {
		keys, prefixes = opts.Keys, opts.Prefixes
	}

	frame := d.subscriptionFrame("unsubscribe", keys, prefixes)
	err := d.conn.send(ctx, frame)

	d.mu.Lock()
	if len(keys) == 0 && len(prefixes) == 0 {
		d.keys = make(map[string]struct{})
		d.prefixes = make(map[string]struct{})
	} else {
		for _, k := range keys {
			delete(d.keys, k)
		}
		for _, p := range prefixes {
			delete(d.prefixes, p)
		}
	}
	d.mu.Unlock()
	return err
}

// resubscribe re-establishes the current subscription set on a new connection.
// Subscriptions are per-connection (§12.4), so this runs after a reconnect/resume.
// It sends a single additive state/subscribe carrying the full set and is
// best-effort: a failure does not abort reconnection.
func (d *stateManager) resubscribe(ctx context.Context) {
	d.mu.RLock()
	keys := make([]string, 0, len(d.keys))
	for k := range d.keys {
		keys = append(keys, k)
	}
	prefixes := make([]string, 0, len(d.prefixes))
	for p := range d.prefixes {
		prefixes = append(prefixes, p)
	}
	d.mu.RUnlock()

	if len(keys) == 0 && len(prefixes) == 0 {
		return
	}
	frame := d.subscriptionFrame("subscribe", keys, prefixes)
	_, _ = d.conn.sendAndWait(ctx, frame, 0)
}

// subscriptionFrame builds a state/subscribe or state/unsubscribe request. Keys and
// prefixes are included only when non-empty; scope is always "session" (§12.4).
func (d *stateManager) subscriptionFrame(method string, keys, prefixes []string) *Frame {
	ts := time.Now().UnixMilli()
	payload := map[string]any{"scope": string(ScopeSession)}
	if len(keys) > 0 {
		payload["keys"] = keys
	}
	if len(prefixes) > 0 {
		payload["prefixes"] = prefixes
	}
	return &Frame{
		Header: Header{
			V:        1,
			ID:       d.idg.Next("state"),
			Resource: "state",
			Method:   method,
			Kind:     "request",
			Session:  d.session(),
			Ts:       &ts,
		},
		Payload: payload,
	}
}

// onChanged registers a handler for state/changed events. Returns an unsubscribe
// function. Handlers fire only for keys the client is subscribed to once a
// subscription is active (see handleChanged); with no subscription they receive
// every change (the firehose).
func (d *stateManager) onChanged(handler Handler) Unsubscribe {
	d.mu.Lock()
	id := d.nextID
	d.nextID++
	d.handlers[id] = handler
	d.mu.Unlock()

	return func() {
		d.mu.Lock()
		delete(d.handlers, id)
		d.mu.Unlock()
	}
}

// handleChanged routes an incoming state/changed frame to registered handlers,
// applying the subscription filter (§12.4).
func (d *stateManager) handleChanged(f *Frame) {
	key, _ := f.Payload["key"].(string)
	scope, _ := f.Payload["scope"].(string)

	if !d.delivers(key, scope) {
		return
	}

	d.mu.RLock()
	handlers := make([]Handler, 0, len(d.handlers))
	for _, h := range d.handlers {
		handlers = append(handlers, h)
	}
	d.mu.RUnlock()

	for _, h := range handlers {
		h(f)
	}
}

// delivers reports whether a state/changed event should reach handlers given the
// current subscription set (§12.4): no subscription is the firehose; self-scoped
// changes are always delivered; otherwise the key must match a subscribed key
// exactly or start with a subscribed prefix.
func (d *stateManager) delivers(key, scope string) bool {
	if scope == string(ScopeSelf) {
		return true
	}
	d.mu.RLock()
	defer d.mu.RUnlock()
	if len(d.keys) == 0 && len(d.prefixes) == 0 {
		return true
	}
	if _, ok := d.keys[key]; ok {
		return true
	}
	for p := range d.prefixes {
		if strings.HasPrefix(key, p) {
			return true
		}
	}
	return false
}

func parseStateResult(payload map[string]any) *StateResult {
	if payload == nil {
		return &StateResult{}
	}
	r := &StateResult{}
	if v, ok := payload["key"].(string); ok {
		r.Key = v
	}
	if v, ok := payload["scope"].(string); ok {
		r.Scope = StateScope(v)
	}
	if v, ok := payload["version"].(float64); ok {
		r.Version = int(v)
	}
	if v, ok := payload["op"].(string); ok {
		r.Op = StateOp(v)
	}
	if v, ok := payload["updatedBy"].(string); ok {
		r.From = v
	}
	r.Value = payload["value"]
	return r
}
