package starfish

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"time"
)

// DataScope defines the visibility scope of a data key.
type DataScope string

const (
	ScopeSelf    DataScope = "self"
	ScopeSession DataScope = "session"
)

// DataOp defines the operation to perform on a data key.
type DataOp string

const (
	OpReplace    DataOp = "replace"
	OpMerge      DataOp = "merge"
	OpSetAdd     DataOp = "set.add"
	OpSetRemove  DataOp = "set.remove"
	OpListAdd    DataOp = "list.add"
	OpListRemove DataOp = "list.remove"
	OpCounterAdd DataOp = "counter.add"
	OpDelete     DataOp = "delete"
)

// SaveOptions configures a data.save request.
type SaveOptions struct {
	Key             string
	Scope           DataScope
	Op              DataOp
	Data            any
	ExpectedVersion *int
}

// GetOptions configures a data.get request.
type GetOptions struct {
	Key   string
	Scope DataScope
}

// DataSubscribeOptions selects the keys and/or prefixes for a per-key data
// subscription (§12.4). At least one key or prefix must be present when passed to
// SubscribeData; UnsubscribeData with an empty value clears all subscriptions.
type DataSubscribeOptions struct {
	Keys     []string
	Prefixes []string
}

// DataResult is the response from a data operation.
type DataResult struct {
	Key     string
	Scope   DataScope
	Data    any
	Version int
	Op      DataOp // only set in change notifications
	From    string // only set in change notifications
}

// dataTransport is the subset of the connection the data manager uses to send
// frames and await correlated replies. *connection satisfies it; tests supply a
// fake.
type dataTransport interface {
	send(ctx context.Context, f *Frame) error
	sendAndWait(ctx context.Context, f *Frame, timeout time.Duration) (*Frame, error)
}

// dataManager handles shared data operations: save/get plus per-key subscription
// tracking (§12.4) and routing of data/changed events to registered handlers.
type dataManager struct {
	conn    dataTransport
	idg     *idGenerator
	session func() string

	mu       sync.RWMutex
	keys     map[string]struct{}
	prefixes map[string]struct{}
	handlers map[uint64]Handler
	nextID   uint64
}

func newDataManager(conn dataTransport, idg *idGenerator, session func() string) *dataManager {
	return &dataManager{
		conn:     conn,
		idg:      idg,
		session:  session,
		keys:     make(map[string]struct{}),
		prefixes: make(map[string]struct{}),
		handlers: make(map[uint64]Handler),
	}
}

// save writes a value to the shared data store.
func (d *dataManager) save(ctx context.Context, opts *SaveOptions) (*DataResult, error) {
	// Validate data size for replace/merge operations
	if opts.Data != nil {
		data, err := json.Marshal(opts.Data)
		if err != nil {
			return nil, err
		}
		if err := ValidatePayloadSize(data, MaxDataValueSize, "data value"); err != nil {
			return nil, err
		}
	}

	ts := time.Now().UnixMilli()
	payload := map[string]any{
		"key":   opts.Key,
		"scope": string(opts.Scope),
		"op":    string(opts.Op),
	}
	if opts.Data != nil {
		payload["data"] = opts.Data
	}
	if opts.ExpectedVersion != nil {
		payload["expectedVersion"] = *opts.ExpectedVersion
	}

	frame := &Frame{
		Header: Header{
			V:        1,
			ID:       d.idg.Next("data"),
			Resource: "data",
			Method:   "save",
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

	return parseDataResult(reply.Payload), nil
}

// get reads a value from the shared data store.
func (d *dataManager) get(ctx context.Context, opts *GetOptions) (*DataResult, error) {
	ts := time.Now().UnixMilli()
	frame := &Frame{
		Header: Header{
			V:        1,
			ID:       d.idg.Next("data"),
			Resource: "data",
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

	return parseDataResult(reply.Payload), nil
}

// subscribe registers a per-key/prefix subscription (§12.4). It requires at least
// one key or prefix, sends a data/subscribe request, and — on success — unions the
// keys/prefixes into the connection's subscription set. Repeated calls are
// additive, matching the spec.
func (d *dataManager) subscribe(ctx context.Context, opts *DataSubscribeOptions) error {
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
// Omitting both clears all data subscriptions for the connection. Delivery is
// fire-and-forget (mirroring topic unsubscribe); the local set is updated
// regardless. Idempotent (§12.4).
func (d *dataManager) unsubscribe(ctx context.Context, opts *DataSubscribeOptions) error {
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
// It sends a single additive data/subscribe carrying the full set and is
// best-effort: a failure does not abort reconnection.
func (d *dataManager) resubscribe(ctx context.Context) {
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

// subscriptionFrame builds a data/subscribe or data/unsubscribe request. Keys and
// prefixes are included only when non-empty; scope is always "session" (§12.4).
func (d *dataManager) subscriptionFrame(method string, keys, prefixes []string) *Frame {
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
			ID:       d.idg.Next("data"),
			Resource: "data",
			Method:   method,
			Kind:     "request",
			Session:  d.session(),
			Ts:       &ts,
		},
		Payload: payload,
	}
}

// onChanged registers a handler for data/changed events. Returns an unsubscribe
// function. Handlers fire only for keys the client is subscribed to once a
// subscription is active (see handleChanged); with no subscription they receive
// every change (the firehose).
func (d *dataManager) onChanged(handler Handler) Unsubscribe {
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

// handleChanged routes an incoming data/changed frame to registered handlers,
// applying the subscription filter (§12.4).
func (d *dataManager) handleChanged(f *Frame) {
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

// delivers reports whether a data/changed event should reach handlers given the
// current subscription set (§12.4): no subscription is the firehose; self-scoped
// changes are always delivered; otherwise the key must match a subscribed key
// exactly or start with a subscribed prefix.
func (d *dataManager) delivers(key, scope string) bool {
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

func parseDataResult(payload map[string]any) *DataResult {
	if payload == nil {
		return &DataResult{}
	}
	r := &DataResult{}
	if v, ok := payload["key"].(string); ok {
		r.Key = v
	}
	if v, ok := payload["scope"].(string); ok {
		r.Scope = DataScope(v)
	}
	if v, ok := payload["version"].(float64); ok {
		r.Version = int(v)
	}
	if v, ok := payload["op"].(string); ok {
		r.Op = DataOp(v)
	}
	if v, ok := payload["updatedBy"].(string); ok {
		r.From = v
	}
	r.Data = payload["data"]
	return r
}
