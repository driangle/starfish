package starfish

import (
	"sync"
	"time"
)

const maxScheduleHorizon = 5 * time.Minute

// scheduledDelivery holds synchronized cue events until their server-clock
// surface time (§22.3).
type scheduledDelivery struct {
	mu       sync.Mutex
	clock    *clockManager
	dispatch Handler
	timers   map[*scheduledTimer]struct{}
}

type scheduledTimer struct {
	timer *time.Timer
}

func newScheduledDelivery(clock *clockManager, dispatch Handler) *scheduledDelivery {
	return &scheduledDelivery{
		clock:    clock,
		dispatch: dispatch,
		timers:   make(map[*scheduledTimer]struct{}),
	}
}

func (s *scheduledDelivery) handle(f *Frame) {
	execAt := f.Header.ExecAt
	if !isSchedulableEvent(f) || execAt == nil || !s.clock.isSynced() || *execAt <= s.clock.now() {
		s.dispatch(f)
		return
	}

	target := *execAt
	maxTarget := s.clock.now() + maxScheduleHorizon.Milliseconds()
	if target > maxTarget {
		target = maxTarget
	}

	delay := s.clock.delayUntil(target)
	item := &scheduledTimer{}
	s.mu.Lock()
	item.timer = time.AfterFunc(delay, func() {
		s.mu.Lock()
		delete(s.timers, item)
		s.mu.Unlock()
		s.dispatch(f)
	})
	s.timers[item] = struct{}{}
	s.mu.Unlock()
}

func isSchedulableEvent(f *Frame) bool {
	return (f.Header.Resource == "topic" && f.Header.Method == "message") ||
		(f.Header.Resource == "message" && f.Header.Method == "message") ||
		(f.Header.Resource == "session" && f.Header.Method == "broadcast")
}

func (s *scheduledDelivery) clear() {
	s.mu.Lock()
	for item := range s.timers {
		item.timer.Stop()
	}
	clear(s.timers)
	s.mu.Unlock()
}
