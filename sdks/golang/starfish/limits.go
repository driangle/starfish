package starfish

import "fmt"

const (
	// MaxWSMessageSize is the maximum serialized size of a single WebSocket frame.
	MaxWSMessageSize = 64 * 1024
	// MaxPresenceSize bounds a client's serialized presence payload.
	MaxPresenceSize = 8 * 1024
	// MaxStateValueSize bounds a single serialized shared-state value.
	MaxStateValueSize = 256 * 1024
	// MaxTopicNameLength is the maximum length, in bytes, of a topic name.
	MaxTopicNameLength = 128
	// MaxClientMetaSize bounds a client's serialized identity metadata.
	MaxClientMetaSize = 16 * 1024

	// MaxRTCControlSize bounds frames on the reliable control and state
	// data channels.
	MaxRTCControlSize = 64 * 1024
	// MaxRTCStreamSize bounds frames on the unreliable stream data channel.
	MaxRTCStreamSize = 16 * 1024
)

// ValidatePayloadSize checks that a serialized payload does not exceed the given limit.
func ValidatePayloadSize(data []byte, limit int, label string) error {
	if len(data) > limit {
		return fmt.Errorf("starfish: %s exceeds size limit: %d bytes > %d bytes", label, len(data), limit)
	}
	return nil
}

// ValidateTopicName checks that a topic name does not exceed the maximum length.
func ValidateTopicName(topic string) error {
	if len(topic) > MaxTopicNameLength {
		return fmt.Errorf("starfish: topic name exceeds %d characters: %q", MaxTopicNameLength, topic)
	}
	return nil
}
