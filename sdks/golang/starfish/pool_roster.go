package starfish

// poolRoster tracks the members of the currently-entered pool, keeping
// membership bookkeeping out of the Pool protocol orchestration. It preserves
// insertion order so snapshots are stable and match the server's ordering.
type poolRoster struct {
	order   []string
	members map[string]PoolMember
}

func newPoolRoster() *poolRoster {
	return &poolRoster{members: make(map[string]PoolMember)}
}

// add inserts or updates a member, preserving first-seen order.
func (r *poolRoster) add(m PoolMember) {
	if _, ok := r.members[m.ID]; !ok {
		r.order = append(r.order, m.ID)
	}
	r.members[m.ID] = m
}

// addAll inserts or updates a batch of members.
func (r *poolRoster) addAll(members []PoolMember) {
	for _, m := range members {
		r.add(m)
	}
}

// remove drops a member from the roster.
func (r *poolRoster) remove(id string) {
	if _, ok := r.members[id]; !ok {
		return
	}
	delete(r.members, id)
	for i, oid := range r.order {
		if oid == id {
			r.order = append(r.order[:i], r.order[i+1:]...)
			break
		}
	}
}

// clear empties the roster.
func (r *poolRoster) clear() {
	r.order = nil
	r.members = make(map[string]PoolMember)
}

// snapshot returns the members in insertion order.
func (r *poolRoster) snapshot() []PoolMember {
	out := make([]PoolMember, 0, len(r.order))
	for _, id := range r.order {
		out = append(out, r.members[id])
	}
	return out
}
