package bridge

import (
	"fmt"
	"log/slog"
)

// LevelTrace is a custom slog level one step below Debug, used for the noisiest
// output — raw bytes and unmodeled/skipped events. slog defines Debug/Info/
// Warn/Error natively; Trace fills in the finest tier.
const LevelTrace slog.Level = slog.LevelDebug - 4

// ParseLogLevel maps a --log-level token to its slog.Level. It is
// case-insensitive and returns an error for anything outside the known set.
func ParseLogLevel(s string) (slog.Level, error) {
	switch s {
	case "trace":
		return LevelTrace, nil
	case "debug":
		return slog.LevelDebug, nil
	case "info", "":
		return slog.LevelInfo, nil
	case "warn", "warning":
		return slog.LevelWarn, nil
	case "error":
		return slog.LevelError, nil
	default:
		return 0, fmt.Errorf("invalid log level %q (want trace|debug|info|warn|error)", s)
	}
}
