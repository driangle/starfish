package starfish

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

// Conformance round-trip against the shared, language-neutral vector corpus at
// protocol/schema/vectors/. For every vector, decoding its canonical frame and
// re-encoding it must reproduce the vector's `encoded` wire form (compared as
// parsed JSON, so key order is not significant). This is the frame/envelope
// guard: it locks the header wire contract (field casing, null-omission, the
// `to` string|string[] union) as a single source shared across all SDKs.

const vectorsRelPath = "../../../protocol/schema/vectors"

func loadConformanceVectors(t *testing.T) map[string]map[string]json.RawMessage {
	t.Helper()
	out := map[string]map[string]json.RawMessage{}
	err := filepath.WalkDir(vectorsRelPath, func(path string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || filepath.Ext(path) != ".json" {
			return nil
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		var v map[string]json.RawMessage
		if err := json.Unmarshal(data, &v); err != nil {
			return err
		}
		rel, _ := filepath.Rel(vectorsRelPath, path)
		out[filepath.ToSlash(rel)] = v
		return nil
	})
	if err != nil {
		t.Fatalf("load vectors: %v", err)
	}
	if len(out) == 0 {
		t.Fatalf("no vectors found under %s", vectorsRelPath)
	}
	return out
}

// normalize parses JSON bytes into an order-independent Go value for comparison.
func normalize(t *testing.T, data []byte) any {
	t.Helper()
	var v any
	if err := json.Unmarshal(data, &v); err != nil {
		t.Fatalf("normalize: %v", err)
	}
	return v
}

func TestConformanceVectors(t *testing.T) {
	for name, vector := range loadConformanceVectors(t) {
		encoded, ok := vector["encoded"]
		if !ok {
			t.Errorf("%s: vector has no \"encoded\" form", name)
			continue
		}
		want := normalize(t, encoded)

		for _, form := range []string{"decoded", "encoded"} {
			src, ok := vector[form]
			if !ok {
				t.Errorf("%s: vector has no %q form", name, form)
				continue
			}
			frame, err := unmarshalFrame(src)
			if err != nil {
				t.Errorf("%s [%s]: decode: %v", name, form, err)
				continue
			}
			reencoded, err := marshalFrame(frame)
			if err != nil {
				t.Errorf("%s [%s]: encode: %v", name, form, err)
				continue
			}
			got := normalize(t, reencoded)
			if !reflect.DeepEqual(got, want) {
				t.Errorf("%s [%s]: round-trip mismatch\n got: %s\nwant: %s", name, form, reencoded, encoded)
			}
		}
	}
}
