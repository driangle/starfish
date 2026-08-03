package starfish

import (
	"testing"
	"time"
)

func TestScheduledDelivery_HoldsSchedulableEventsUntilExecAt(t *testing.T) {
	cm := newClockManager(newConnection(&idGenerator{}, newEventBus()), &idGenerator{})
	localNow := time.Now().UnixMilli()
	cm.mu.Lock()
	cm.synced = true
	cm.baseLocalTime = localNow
	cm.mu.Unlock()

	delivered := make(chan time.Time, 1)
	scheduler := newScheduledDelivery(cm, func(*Frame) { delivered <- time.Now() })
	t.Cleanup(scheduler.clear)
	execAt := cm.now() + 60
	started := time.Now()
	scheduler.handle(&Frame{Header: Header{
		Resource: "topic", Method: "message", ExecAt: &execAt,
	}})

	select {
	case <-delivered:
		t.Fatal("scheduled frame surfaced on arrival")
	case <-time.After(20 * time.Millisecond):
	}

	select {
	case surfaced := <-delivered:
		if elapsed := surfaced.Sub(started); elapsed < 45*time.Millisecond {
			t.Fatalf("scheduled frame surfaced after %v, want approximately 60ms", elapsed)
		}
	case <-time.After(250 * time.Millisecond):
		t.Fatal("scheduled frame did not surface")
	}
}

func TestScheduledDelivery_FiresImmediatelyWhenUnsyncedOrPast(t *testing.T) {
	cm := newClockManager(newConnection(&idGenerator{}, newEventBus()), &idGenerator{})
	delivered := make(chan string, 2)
	scheduler := newScheduledDelivery(cm, func(f *Frame) { delivered <- f.Header.ID })
	t.Cleanup(scheduler.clear)

	future := cm.now() + 10_000
	scheduler.handle(&Frame{Header: Header{
		ID: "unsynced", Resource: "message", Method: "message", ExecAt: &future,
	}})

	cm.mu.Lock()
	cm.synced = true
	cm.baseLocalTime = time.Now().UnixMilli()
	cm.mu.Unlock()
	past := cm.now() - 1
	scheduler.handle(&Frame{Header: Header{
		ID: "past", Resource: "session", Method: "broadcast", ExecAt: &past,
	}})

	for _, want := range []string{"unsynced", "past"} {
		select {
		case got := <-delivered:
			if got != want {
				t.Fatalf("delivered %q, want %q", got, want)
			}
		case <-time.After(50 * time.Millisecond):
			t.Fatalf("%s frame was buffered", want)
		}
	}
}
