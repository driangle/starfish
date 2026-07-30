package connectors

// This file translates between OSC messages and the structured topic payloads
// carried over starfish. The in path (messagePayload) turns a decoded message
// into a JSON-friendly map; the out path (encodePayload) turns a topic payload
// back into OSC wire bytes. Both are pure and depend only on the wire codec.
//
// Payload shape — a message is { address, args }, where each arg is a
// self-describing { type, value } object:
//
//	{ "address": "/synth/freq", "args": [ {"type": "f", "value": 440.0} ] }
//
// A bundle (out path only) is { elements: [...], timetag? }, where each element
// is itself a message (or nested bundle) payload.

import (
	"encoding/base64"
	"errors"
	"fmt"
)

// immediateTimetag is the OSC "now" timetag (fractional part 1), used when a
// bundle payload omits an explicit timetag.
const immediateTimetag uint64 = 1

// messagePayload converts a decoded OSC message into a topic payload. It is the
// in path: every message published carries the canonical { type, value } args
// so an out path can round-trip it back to identical wire bytes.
func messagePayload(m oscMessage) map[string]any {
	args := make([]any, len(m.Args))
	for i, a := range m.Args {
		args[i] = map[string]any{"type": string(a.Type), "value": argValue(a)}
	}
	return map[string]any{"address": m.Address, "args": args}
}

// argValue renders an arg's decoded value as a JSON-friendly Go value. Blobs
// become base64 strings; T/F carry their boolean; N/I carry null.
func argValue(a oscArg) any {
	switch a.Type {
	case oscTrue:
		return true
	case oscFalse:
		return false
	case oscNil, oscInfinit:
		return nil
	case oscBlob:
		if data, ok := a.Value.([]byte); ok {
			return base64.StdEncoding.EncodeToString(data)
		}
		return nil
	default:
		return a.Value
	}
}

// encodePayload converts a topic payload into OSC wire bytes. It is the out
// path: a payload with an "elements" array becomes a bundle; otherwise it is a
// single message keyed by "address".
func encodePayload(payload map[string]any) ([]byte, error) {
	if _, ok := payload["elements"]; ok {
		return encodeBundlePayload(payload)
	}
	m, err := payloadMessage(payload)
	if err != nil {
		return nil, err
	}
	return encodeMessage(m)
}

// encodeBundlePayload builds a bundle from an "elements" array, recursively
// encoding each element (a message or nested bundle).
func encodeBundlePayload(payload map[string]any) ([]byte, error) {
	raw, ok := payload["elements"].([]any)
	if !ok {
		return nil, errors.New("osc: bundle \"elements\" must be an array")
	}
	timetag := immediateTimetag
	if tt, ok := asInt64(payload["timetag"]); ok {
		timetag = uint64(tt)
	}
	elements := make([][]byte, 0, len(raw))
	for i, el := range raw {
		m, ok := el.(map[string]any)
		if !ok {
			return nil, fmt.Errorf("osc: bundle element %d is not an object", i)
		}
		encoded, err := encodePayload(m)
		if err != nil {
			return nil, err
		}
		elements = append(elements, encoded)
	}
	return encodeBundle(timetag, elements), nil
}

// payloadMessage builds an oscMessage from a message payload, resolving each
// arg's type from its { type, value } object or, for a bare scalar, by
// inference.
func payloadMessage(payload map[string]any) (oscMessage, error) {
	address, ok := payload["address"].(string)
	if !ok || address == "" {
		return oscMessage{}, errors.New("osc: payload missing \"address\"")
	}

	rawArgs, err := payloadArgs(payload["args"])
	if err != nil {
		return oscMessage{}, err
	}
	args := make([]oscArg, len(rawArgs))
	for i, ra := range rawArgs {
		a, err := resolveArg(ra)
		if err != nil {
			return oscMessage{}, fmt.Errorf("osc: arg %d: %w", i, err)
		}
		args[i] = a
	}
	return oscMessage{Address: address, Args: args}, nil
}

// payloadArgs normalizes the "args" field to a slice, treating a missing field
// as no args.
func payloadArgs(v any) ([]any, error) {
	if v == nil {
		return nil, nil
	}
	args, ok := v.([]any)
	if !ok {
		return nil, errors.New("\"args\" must be an array")
	}
	return args, nil
}

// resolveArg turns one payload arg into an oscArg. A { type, value } object uses
// its declared tag; a bare scalar has its type inferred.
func resolveArg(raw any) (oscArg, error) {
	if obj, ok := raw.(map[string]any); ok {
		tag, ok := obj["type"].(string)
		if !ok || len(tag) != 1 {
			return oscArg{}, errors.New("\"type\" must be a single-character tag")
		}
		return oscArg{Type: tag[0], Value: coerceValue(tag[0], obj["value"])}, nil
	}
	return inferArg(raw)
}

// coerceValue decodes a base64 blob string to bytes; other values pass through
// for the wire encoder to validate against the tag.
func coerceValue(tag byte, v any) any {
	if tag == oscBlob {
		if s, ok := v.(string); ok {
			if data, err := base64.StdEncoding.DecodeString(s); err == nil {
				return data
			}
		}
	}
	return v
}

// inferArg picks an OSC type for a bare scalar value: bool → T/F, string → s,
// null → N, integral number → i, fractional number → f.
func inferArg(v any) (oscArg, error) {
	switch n := v.(type) {
	case bool:
		if n {
			return oscArg{Type: oscTrue}, nil
		}
		return oscArg{Type: oscFalse}, nil
	case string:
		return oscArg{Type: oscString, Value: n}, nil
	case nil:
		return oscArg{Type: oscNil}, nil
	case float64:
		if n == float64(int64(n)) {
			return oscArg{Type: oscInt32, Value: n}, nil
		}
		return oscArg{Type: oscFloat32, Value: n}, nil
	default:
		return oscArg{}, fmt.Errorf("cannot infer OSC type for %T", v)
	}
}
