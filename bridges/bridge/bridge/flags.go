package bridge

import (
	"flag"
	"io"
)

// Common flag names, shared by every connector and parsed before any
// connector-specific logic runs.
const (
	FlagServer        = "server"
	FlagProject       = "project"
	FlagSession       = "session"
	FlagPolicy        = "policy"
	FlagTopic         = "topic"
	FlagCreateSession = "create-session"
	FlagReliability   = "reliability"
	FlagTransport     = "transport"
	FlagLogLevel      = "log-level"
	FlagLabel         = "label"
)

// CommonFlags are the flags every invocation accepts, regardless of connector
// or direction. They are validated the same way as connector flags.
//
// A bridge connects under a Project and reaches its target session one of two
// ways: a fixed --session (the default — a bridge typically owns a room), or a
// --policy that matchmakes it into a session. Exactly one is required; the
// mutual-exclusivity rule lives in Validate, not in per-flag Required.
func CommonFlags() []Flag {
	return []Flag{
		{Name: FlagServer, Usage: "starfish server URL (ws://host:port/starfish)", Required: true},
		{Name: FlagProject, Usage: "project to connect under (empty uses the default project)"},
		{Name: FlagSession, Usage: "fixed session name to join (mutually exclusive with --policy)"},
		{Name: FlagPolicy, Usage: "matchmaking policy to join instead of a fixed session (empty policy name uses the project default)"},
		{Name: FlagTopic, Usage: "topic to bridge", Required: true},
		{Name: FlagCreateSession, Usage: "create the session if it does not exist (applies to --session)", Bool: true},
		{Name: FlagReliability, Usage: "delivery reliability: reliable|unreliable|latest", Default: "reliable"},
		{Name: FlagTransport, Usage: "preferred transport: ws|rtc|auto", Default: "auto"},
		{Name: FlagLogLevel, Usage: "log verbosity: trace|debug|info|warn|error (debug logs each event)", Default: "info"},
		{Name: FlagLabel, Usage: "human-readable source label surfaced in presence (e.g. stage-left-launchpad)"},
	}
}

// parsedFlags holds pointers to the values a flag.FlagSet parsed into, and
// implements the Flags interface handed to connectors.
type parsedFlags struct {
	strings map[string]*string
	bools   map[string]*bool
}

func (p *parsedFlags) String(name string) string {
	if v, ok := p.strings[name]; ok {
		return *v
	}
	return ""
}

func (p *parsedFlags) Bool(name string) bool {
	if v, ok := p.bools[name]; ok {
		return *v
	}
	return false
}

// FlagSet is the parsed outcome of an invocation's flags: the resolved values,
// the set of flags actually provided, plus the specs used to validate them.
type FlagSet struct {
	Values Flags
	set    map[string]bool // flags the user actually provided
	specs  []Flag          // common + connector specs, by declaration order
	byName map[string]Flag
}

// BuildFlagSet registers common + connector flags, parses args, and records
// which flags were provided. It does not yet enforce direction relevance or
// required-ness — call Validate for that.
func BuildFlagSet(connectorFlags []Flag, args []string) (*FlagSet, error) {
	specs := append(CommonFlags(), connectorFlags...)

	fs := flag.NewFlagSet("starfish-bridge", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	fs.Usage = func() {} // help is rendered by help.go, not the flag package

	parsed := &parsedFlags{strings: map[string]*string{}, bools: map[string]*bool{}}
	byName := map[string]Flag{}
	for _, spec := range specs {
		byName[spec.Name] = spec
		if spec.Bool {
			parsed.bools[spec.Name] = fs.Bool(spec.Name, false, spec.Usage)
		} else {
			parsed.strings[spec.Name] = fs.String(spec.Name, spec.Default, spec.Usage)
		}
	}

	if err := fs.Parse(args); err != nil {
		return nil, friendlyFlagError(err)
	}

	set := map[string]bool{}
	fs.Visit(func(f *flag.Flag) { set[f.Name] = true })

	return &FlagSet{Values: parsed, set: set, specs: specs, byName: byName}, nil
}
