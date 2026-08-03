package starfish

import (
	"math"
	"testing"
	"time"
)

func TestClockManager_SetInitialOffset(t *testing.T) {
	conn := newConnection(&idGenerator{}, newEventBus())
	cm := newClockManager(conn, &idGenerator{})

	serverTime := time.Now().UnixMilli() + 500 // server is 500ms ahead
	cm.setInitialOffset(serverTime)

	offset := cm.getOffset()
	// Offset should be approximately 500ms (within 50ms tolerance)
	if offset < 450 || offset > 550 {
		t.Fatalf("unexpected offset: %d (expected ~500)", offset)
	}
}

func TestClockManager_UsesMinimumRTTSamplesAndExposesError(t *testing.T) {
	cm := newClockManager(newConnection(&idGenerator{}, newEventBus()), &idGenerator{})
	cm.applySamples([]clockSample{
		{offset: 80, rtt: 40, localTime: 1000},
		{offset: 25, rtt: 10, localTime: 1010},
		{offset: 200, rtt: 70, localTime: 1020},
		{offset: 35, rtt: 10, localTime: 1030},
		{offset: -50, rtt: 30, localTime: 1040},
	})

	if got := cm.getOffset(); got != 30 {
		t.Fatalf("offset = %d, want average minimum-RTT offset 30", got)
	}
	if got := cm.getError(); got != 5 {
		t.Fatalf("error = %v, want 5", got)
	}
	if !cm.isSynced() {
		t.Fatal("clock should be synchronized after applying a sample round")
	}
}

func TestClockManager_ExtrapolatesDrift(t *testing.T) {
	cm := newClockManager(newConnection(&idGenerator{}, newEventBus()), &idGenerator{})
	localNow := int64(1000)
	cm.localNowMillis = func() int64 { return localNow }

	cm.applySamples([]clockSample{{offset: 100, rtt: 8, localTime: 1000}})
	cm.applySamples([]clockSample{{offset: 110, rtt: 6, localTime: 2000}})
	localNow = 2500

	if got := cm.getOffset(); got != 115 {
		t.Fatalf("drift-corrected offset = %d, want 115", got)
	}
	if got := cm.now(); got != 2615 {
		t.Fatalf("drift-corrected now = %d, want 2615", got)
	}
	if math.Abs(cm.driftRate-0.01) > 1e-9 {
		t.Fatalf("driftRate = %v, want 0.01", cm.driftRate)
	}
}

func TestClockManager_InitialOffsetDoesNotMarkClockSynced(t *testing.T) {
	cm := newClockManager(newConnection(&idGenerator{}, newEventBus()), &idGenerator{})
	cm.setInitialOffset(time.Now().UnixMilli() + 100)
	if cm.isSynced() {
		t.Fatal("welcome timestamp must not enable scheduled buffering before filtered sync")
	}
	if !math.IsInf(cm.getError(), 1) {
		t.Fatalf("initial error = %v, want +Inf", cm.getError())
	}
}

func TestClockManager_PeriodicResyncPauseAndResume(t *testing.T) {
	cm := newClockManager(newConnection(&idGenerator{}, newEventBus()), &idGenerator{})
	cm.applySamples([]clockSample{{offset: 10, rtt: 4, localTime: time.Now().UnixMilli()}})
	cm.scheduleResync()
	t.Cleanup(cm.pause)

	cm.mu.RLock()
	timerScheduled := cm.resyncTimer != nil
	cm.mu.RUnlock()
	if !timerScheduled {
		t.Fatal("successful sync should schedule periodic re-sync")
	}

	cm.pause()
	cm.mu.RLock()
	pausedTimer := cm.resyncTimer
	cm.mu.RUnlock()
	if pausedTimer != nil {
		t.Fatal("pause should cancel periodic re-sync")
	}

	cm.resume()
	cm.mu.RLock()
	resumedTimer := cm.resyncTimer
	cm.mu.RUnlock()
	if resumedTimer == nil {
		t.Fatal("resume should restore periodic re-sync")
	}
}

func TestClockManager_Now(t *testing.T) {
	conn := newConnection(&idGenerator{}, newEventBus())
	cm := newClockManager(conn, &idGenerator{})

	cm.mu.Lock()
	cm.offset = 1000
	cm.mu.Unlock()

	now := cm.now()
	localNow := time.Now().UnixMilli()

	// now() should be approximately localNow + 1000
	diff := now - localNow
	if diff < 990 || diff > 1010 {
		t.Fatalf("unexpected now diff: %d (expected ~1000)", diff)
	}
}
