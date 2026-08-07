package starfish

// PoolMode is the matchmaking mode of a pool (§7.3). It governs how members of a
// pool are grouped into a session.
type PoolMode string

const (
	// PoolModeAuto pairs members automatically as soon as a full group forms.
	PoolModeAuto PoolMode = "auto"
	// PoolModeClaim lets a member claim a specific target from the roster.
	PoolModeClaim PoolMode = "claim"
	// PoolModeMutual requires both members to claim each other before matching.
	PoolModeMutual PoolMode = "mutual"
	// PoolModePropose lets a member propose to another, who then accepts/rejects.
	PoolModePropose PoolMode = "propose"
	// PoolModeDelegated hands grouping to a matchmaker member via Assign.
	PoolModeDelegated PoolMode = "delegated"
)

// PoolRole is a member's role within a pool.
type PoolRole string

const (
	// PoolRoleMember is an ordinary pool participant.
	PoolRoleMember PoolRole = "member"
	// PoolRoleMatchmaker delegates grouping decisions (delegated mode).
	PoolRoleMatchmaker PoolRole = "matchmaker"
)

// PoolMember is a participant in a pool's roster.
type PoolMember struct {
	// ID is the member's client ID.
	ID string `json:"id"`
	// Attributes are the member's opaque matching attributes, when it supplied any.
	Attributes map[string]any `json:"attributes,omitempty"`
}

// PoolEnterResult is the outcome of entering a pool. Pool is the server-resolved
// pool name — which may differ from the requested name when entering by default
// policy — and Members is the roster snapshot at entry time.
type PoolEnterResult struct {
	// Pool is the server-resolved pool name.
	Pool string
	// Members is the roster snapshot at entry time.
	Members []PoolMember
}

// PoolEnterOptions configures the ad-hoc (legacy) pool/enter form: the client
// names the pool and supplies its config. Works in implicit and non-lockdown
// declared Projects (§7.3); rejected with project.lockdown in a locked-down
// Project.
type PoolEnterOptions struct {
	// GroupSize is the number of members per match. Required, must be >= 2.
	GroupSize int
	// Mode is the matchmaking mode. Empty defaults to auto server-side.
	Mode PoolMode
	// Role is the member's role. Empty defaults to member server-side.
	Role PoolRole
	// Attributes are opaque member attributes used for filtering/matching.
	Attributes map[string]any
	// Filter constrains which members can be grouped together.
	Filter map[string]string
	// Create requests that the pool be created if it does not exist.
	Create bool
}

// PoolPolicyEnterOptions configures the policy-based pool/enter form: the client
// references a declared matchmaking policy by name (or omits it to use the
// Project's default policy). The policy owns mode/groupSize/filter, so the
// client cannot set them (§7.3, §26.4).
type PoolPolicyEnterOptions struct {
	// Policy is the declared policy name. Empty uses the Project's default policy.
	Policy string
	// Role is the member's role. Empty defaults to member server-side.
	Role PoolRole
	// Attributes are opaque member attributes used for filtering/matching.
	Attributes map[string]any
}

// PoolMatchedEvent is emitted when the server matches the client into a session
// (§7.9). Peers are the other members of the matched group.
type PoolMatchedEvent struct {
	// Pool is the pool the match came from.
	Pool string
	// Session is the server-minted session name to join.
	Session string
	// Peers are the other members of the matched group.
	Peers []PoolMember
}

// PoolProposalEvent is emitted when another member proposes a match (propose mode).
type PoolProposalEvent struct {
	// Pool is the pool the proposal came from.
	Pool string
	// From is the client ID of the proposing member.
	From string
	// Attributes are the proposing member's opaque matching attributes.
	Attributes map[string]any
}

// PoolClaimRejectedEvent is emitted when a claim the client made is rejected.
type PoolClaimRejectedEvent struct {
	// Pool is the pool the claim was made in.
	Pool string
	// Target is the client ID of the member whose claim was rejected.
	Target string
}
