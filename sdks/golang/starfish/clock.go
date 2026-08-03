package starfish

import (
	"context"
	"fmt"
	"math"
	"sync"
	"time"
)

const (
	defaultClockSamples = 5
	clockResyncInterval = 30 * time.Second
)

type clockSample struct {
	offset    float64
	rtt       float64
	localTime int64
}

// clockManager handles filtered clock synchronization with drift correction.
type clockManager struct {
	mu     sync.RWMutex
	syncMu sync.Mutex
	conn   *connection
	idg    *idGenerator

	offset         float64 // server-client offset at baseLocalTime, in ms
	error          float64
	baseLocalTime  int64
	driftRate      float64 // offset change per local millisecond
	synced         bool
	resyncTimer    *time.Timer
	resyncPaused   bool
	localNowMillis func() int64
}

func newClockManager(conn *connection, idg *idGenerator) *clockManager {
	return &clockManager{
		conn:           conn,
		idg:            idg,
		error:          math.Inf(1),
		localNowMillis: func() int64 { return time.Now().UnixMilli() },
	}
}

// sync performs a filtered synchronization round. At least five samples are
// taken and only samples tied for the minimum RTT contribute to the estimate.
func (c *clockManager) sync(ctx context.Context, samples int) error {
	c.syncMu.Lock()
	defer c.syncMu.Unlock()

	if samples < defaultClockSamples {
		samples = defaultClockSamples
	}
	c.clearResyncTimer()
	defer func() {
		if c.isSynced() {
			c.scheduleResync()
		}
	}()

	clockSamples := make([]clockSample, 0, samples)
	for i := 0; i < samples; i++ {
		sample, err := c.takeSample(ctx)
		if err != nil {
			return fmt.Errorf("starfish: clock sync sample %d failed: %w", i, err)
		}
		clockSamples = append(clockSamples, sample)

		if i < samples-1 {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(50 * time.Millisecond):
			}
		}
	}

	c.applySamples(clockSamples)
	return nil
}

func (c *clockManager) takeSample(ctx context.Context) (clockSample, error) {
	t1 := c.localNowMillis()
	ts := t1
	frame := &Frame{Header: Header{
		V: 1, ID: c.idg.Next("clock"), Resource: "clock", Method: "sync", Kind: "request", Ts: &ts,
	}}

	reply, err := c.conn.sendAndWait(ctx, frame, 5*time.Second)
	if err != nil {
		return clockSample{}, err
	}
	t4 := c.localNowMillis()

	serverTime, ok := numberPayload(reply.Payload, "serverTime")
	if !ok {
		return clockSample{}, fmt.Errorf("starfish: clock.sync missing serverTime")
	}

	rtt := float64(t4 - t1)
	offset := serverTime - (float64(t1) + rtt/2)
	if t2, okRecv := numberPayload(reply.Payload, "serverRecvTime"); okRecv {
		if t3, okSend := numberPayload(reply.Payload, "serverSendTime"); okSend {
			rtt = float64(t4-t1) - (t3 - t2)
			offset = ((t2 - float64(t1)) + (t3 - float64(t4))) / 2
		}
	}
	if math.IsNaN(rtt) || math.IsInf(rtt, 0) || rtt < 0 || math.IsNaN(offset) || math.IsInf(offset, 0) {
		return clockSample{}, fmt.Errorf("starfish: clock.sync returned invalid timestamps")
	}
	return clockSample{offset: offset, rtt: rtt, localTime: (t1 + t4) / 2}, nil
}

func numberPayload(payload map[string]any, key string) (float64, bool) {
	switch value := payload[key].(type) {
	case float64:
		return value, true
	case int64:
		return float64(value), true
	case int:
		return float64(value), true
	default:
		return 0, false
	}
}

func (c *clockManager) applySamples(samples []clockSample) {
	minRTT := samples[0].rtt
	for _, sample := range samples[1:] {
		if sample.rtt < minRTT {
			minRTT = sample.rtt
		}
	}
	var offsetSum float64
	var localSum int64
	var bestCount int64
	for _, sample := range samples {
		if sample.rtt == minRTT {
			offsetSum += sample.offset
			localSum += sample.localTime
			bestCount++
		}
	}
	nextOffset := offsetSum / float64(bestCount)
	nextLocalTime := localSum / bestCount

	c.mu.Lock()
	if c.synced && nextLocalTime > c.baseLocalTime {
		c.driftRate = (nextOffset - c.offset) / float64(nextLocalTime-c.baseLocalTime)
	}
	c.offset = nextOffset
	c.baseLocalTime = nextLocalTime
	c.error = minRTT / 2
	c.synced = true
	c.mu.Unlock()
}

// now returns the drift-corrected estimated server time.
func (c *clockManager) now() int64 {
	localNow := c.localNowMillis()
	c.mu.RLock()
	offset := c.offset + float64(localNow-c.baseLocalTime)*c.driftRate
	c.mu.RUnlock()
	return localNow + int64(math.Round(offset))
}

func (c *clockManager) delayUntil(serverTime int64) time.Duration {
	c.mu.RLock()
	clockRate := math.Max(math.SmallestNonzeroFloat64, 1+c.driftRate)
	c.mu.RUnlock()
	delayMillis := math.Max(0, float64(serverTime-c.now())/clockRate)
	return time.Duration(delayMillis * float64(time.Millisecond))
}

func (c *clockManager) getOffset() int64 {
	localNow := c.localNowMillis()
	c.mu.RLock()
	offset := c.offset + float64(localNow-c.baseLocalTime)*c.driftRate
	c.mu.RUnlock()
	return int64(math.Round(offset))
}

func (c *clockManager) getError() float64 {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.error
}

func (c *clockManager) isSynced() bool {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.synced
}

// setInitialOffset seeds Now from the welcome timestamp but deliberately does
// not mark the clock synchronized; scheduled frames surface immediately until
// a filtered sync round succeeds.
func (c *clockManager) setInitialOffset(serverTime int64) {
	localNow := c.localNowMillis()
	c.mu.Lock()
	c.offset = float64(serverTime - localNow)
	c.baseLocalTime = localNow
	c.mu.Unlock()
}

func (c *clockManager) scheduleResync() {
	c.mu.Lock()
	if c.resyncPaused || c.resyncTimer != nil || !c.synced {
		c.mu.Unlock()
		return
	}
	c.resyncTimer = time.AfterFunc(clockResyncInterval, func() {
		c.mu.Lock()
		c.resyncTimer = nil
		paused := c.resyncPaused
		c.mu.Unlock()
		if paused {
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = c.sync(ctx, defaultClockSamples)
	})
	c.mu.Unlock()
}

func (c *clockManager) clearResyncTimer() {
	c.mu.Lock()
	if c.resyncTimer != nil {
		c.resyncTimer.Stop()
		c.resyncTimer = nil
	}
	c.mu.Unlock()
}

func (c *clockManager) pause() {
	c.mu.Lock()
	c.resyncPaused = true
	if c.resyncTimer != nil {
		c.resyncTimer.Stop()
		c.resyncTimer = nil
	}
	c.mu.Unlock()
}

func (c *clockManager) resume() {
	c.mu.Lock()
	c.resyncPaused = false
	c.mu.Unlock()
	c.scheduleResync()
}
