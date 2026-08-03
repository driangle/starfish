package starfish

import "testing"

func TestScheduledSendAndBroadcastOptionsSetExecAt(t *testing.T) {
	execAt := int64(1783440002000)
	header := Header{}
	applySendOptions(&header, &SendOptions{ExecAt: &execAt})
	if header.ExecAt == nil || *header.ExecAt != execAt {
		t.Fatalf("send/broadcast execAt = %v, want %d", header.ExecAt, execAt)
	}

	zero := int64(0)
	header = Header{}
	applySendOptions(&header, &SendOptions{ExecAt: &zero})
	if header.ExecAt == nil || *header.ExecAt != 0 {
		t.Fatalf("zero execAt = %v, want pointer to zero", header.ExecAt)
	}
}

func TestScheduledPublishOptionsSetExecAt(t *testing.T) {
	execAt := int64(1783440002000)
	header := Header{}
	applyPublishOptions(&header, &PublishOptions{ExecAt: &execAt})
	if header.ExecAt == nil || *header.ExecAt != execAt {
		t.Fatalf("publish execAt = %v, want %d", header.ExecAt, execAt)
	}
}
