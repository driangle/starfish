package starfish

import (
	"log"
	"strings"
)

// LogLevel controls how much the server logs. Levels are ordered from least to
// most verbose; a logger emits a message when its level is at least as verbose
// as the message's level.
type LogLevel int

const (
	LogError LogLevel = iota // errors only
	LogWarn                  // + recoverable problems (dropped messages, timeouts)
	LogInfo                  // + lifecycle events (startup, disconnects)
	LogDebug                 // + one line per frame in/out (header only)
	LogTrace                 // + full frame JSON per frame
)

// ParseLogLevel maps a level name to a LogLevel. The second return value is
// false if the name is not recognized.
func ParseLogLevel(s string) (LogLevel, bool) {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "error":
		return LogError, true
	case "warn", "warning":
		return LogWarn, true
	case "info":
		return LogInfo, true
	case "debug":
		return LogDebug, true
	case "trace":
		return LogTrace, true
	}
	return LogInfo, false
}

func (l LogLevel) String() string {
	switch l {
	case LogError:
		return "error"
	case LogWarn:
		return "warn"
	case LogInfo:
		return "info"
	case LogDebug:
		return "debug"
	case LogTrace:
		return "trace"
	}
	return "unknown"
}

// Logger is a minimal leveled logger over the standard library log package.
type Logger struct {
	level LogLevel
}

// NewLogger returns a Logger that emits messages at or below the given level.
func NewLogger(level LogLevel) *Logger {
	return &Logger{level: level}
}

func (lg *Logger) logf(level LogLevel, format string, args ...any) {
	if lg.level >= level {
		log.Printf("["+level.String()+"] "+format, args...)
	}
}

func (lg *Logger) Errorf(format string, args ...any) { lg.logf(LogError, format, args...) }
func (lg *Logger) Warnf(format string, args ...any)  { lg.logf(LogWarn, format, args...) }
func (lg *Logger) Infof(format string, args ...any)  { lg.logf(LogInfo, format, args...) }

// Frame logs a single frame moving in or out. At LogDebug it logs the header
// fields; at LogTrace it logs the full raw JSON. dir is a short direction label
// such as "in" or "out".
func (lg *Logger) Frame(dir, clientID string, f *Frame, raw []byte) {
	switch {
	case lg.level >= LogTrace:
		log.Printf("[trace] %-3s client=%s %s", dir, clientID, raw)
	case lg.level >= LogDebug:
		log.Printf("[debug] %-3s client=%s id=%s %s/%s/%s session=%s",
			dir, clientID, f.Header.ID, f.Header.Resource, f.Header.Method, f.Header.Kind, f.Header.Session)
	}
}
