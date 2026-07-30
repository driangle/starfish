package bridge

import (
	"context"
	"testing"
)

// fakeConnector is a minimal Connector used across the core tests.
type fakeConnector struct {
	name  string
	dirs  []Direction
	flags []Flag
}

func (f *fakeConnector) Name() string                            { return f.name }
func (f *fakeConnector) Description() string                     { return "fake connector" }
func (f *fakeConnector) Directions() []Direction                 { return f.dirs }
func (f *fakeConnector) Flags() []Flag                           { return f.flags }
func (f *fakeConnector) Start(context.Context, RunContext) error { return nil }
func (f *fakeConnector) Stop(context.Context) error              { return nil }

func TestRegisterLookupList(t *testing.T) {
	c := &fakeConnector{name: "reg-test", dirs: AllDirections}
	Register(c)

	got, ok := Lookup("reg-test")
	if !ok || got != c {
		t.Fatalf("Lookup did not return the registered connector: %v, %v", got, ok)
	}

	if _, ok := Lookup("does-not-exist"); ok {
		t.Fatalf("Lookup returned ok for an unregistered name")
	}

	found := false
	for _, l := range List() {
		if l.Name() == "reg-test" {
			found = true
		}
	}
	if !found {
		t.Fatalf("List did not include the registered connector")
	}
}

func TestRegisterDuplicatePanics(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Fatalf("expected panic on duplicate registration")
		}
	}()
	Register(&fakeConnector{name: "dup"})
	Register(&fakeConnector{name: "dup"})
}

func TestRegisterEmptyNamePanics(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Fatalf("expected panic on empty name")
		}
	}()
	Register(&fakeConnector{name: ""})
}

func TestSupports(t *testing.T) {
	c := &fakeConnector{name: "sup", dirs: []Direction{In, Out}}
	if !Supports(c, In) || !Supports(c, Out) {
		t.Fatalf("expected in/out supported")
	}
	if Supports(c, Both) {
		t.Fatalf("did not expect both supported")
	}
}
