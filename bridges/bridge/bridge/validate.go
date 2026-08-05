package bridge

import (
	"fmt"
	"strings"
)

// friendlyFlagError rewrites the stdlib flag package's terse messages into
// something an operator can act on.
func friendlyFlagError(err error) error {
	msg := err.Error()
	if rest, ok := strings.CutPrefix(msg, "flag provided but not defined: -"); ok {
		return fmt.Errorf("unknown flag --%s", rest)
	}
	return err
}

// Validate enforces, for the chosen direction, everything that depends on the
// flags actually provided:
//
//  1. flags irrelevant to the direction (e.g. --out-host under `in`) are rejected;
//  2. required flags that the direction activates but are missing are rejected;
//  3. common enum flags (reliability, transport) hold a valid value.
//
// It assumes the direction is already known to be supported by the connector.
func (fs *FlagSet) Validate(dir Direction) error {
	paths := dir.activePaths()

	for name := range fs.set {
		spec := fs.byName[name]
		if !spec.appliesTo(paths) {
			return fmt.Errorf("flag --%s is not valid for direction %q", name, dir)
		}
	}

	for _, spec := range fs.specs {
		if spec.Required && spec.appliesTo(paths) && !fs.set[spec.Name] {
			return fmt.Errorf("missing required flag --%s for direction %q", spec.Name, dir)
		}
	}

	if err := fs.validateSessionPolicy(); err != nil {
		return err
	}
	return fs.validateEnums()
}

// validateSessionPolicy enforces the session-landing contract: a bridge reaches
// its session either by a fixed --session (the default — it owns a room) or by a
// --policy join, and exactly one of the two must be given. --create-session
// applies only to the fixed-session path.
func (fs *FlagSet) validateSessionPolicy() error {
	hasSession := fs.set[FlagSession]
	hasPolicy := fs.set[FlagPolicy]
	switch {
	case hasSession && hasPolicy:
		return fmt.Errorf("--session and --policy are mutually exclusive: bridge a fixed session or join via a policy, not both")
	case !hasSession && !hasPolicy:
		return fmt.Errorf("one of --session or --policy is required: name a fixed session to bridge, or a matchmaking policy to join")
	case hasSession && fs.Values.String(FlagSession) == "":
		return fmt.Errorf("--session must name a session")
	case hasPolicy && fs.set[FlagCreateSession]:
		return fmt.Errorf("--create-session applies to --session, not --policy (a policy join is always create-or-join)")
	}
	return nil
}

// validateEnums checks the common flags whose values are drawn from a fixed set.
func (fs *FlagSet) validateEnums() error {
	if err := oneOf(FlagReliability, fs.Values.String(FlagReliability), "reliable", "unreliable", "latest"); err != nil {
		return err
	}
	return oneOf(FlagTransport, fs.Values.String(FlagTransport), "ws", "rtc", "auto")
}

func oneOf(flagName, value string, allowed ...string) error {
	for _, a := range allowed {
		if value == a {
			return nil
		}
	}
	return fmt.Errorf("invalid --%s %q: use one of %s", flagName, value, strings.Join(allowed, ", "))
}
