package starfish

// snapshotOpt is the join request's opt-in snapshot selector (§6.5). An empty
// State (absent request) means no state snapshot.
type snapshotOpt struct {
	State string `json:"state"`
}

// buildJoinSnapshot builds the opt-in join-time state snapshot (§6.5). It returns
// nil for the default "none" (or an omitted request); "manifest" yields
// {key, version} per session-scoped key, "values" adds the inline value.
// self-scoped values are never included.
func buildJoinSnapshot(sess *Session, mode string) map[string]any {
	if mode != "manifest" && mode != "values" {
		return nil
	}
	entries := sess.state.SessionEntries()
	items := make([]map[string]any, 0, len(entries))
	for _, e := range entries {
		item := map[string]any{"key": e.Key, "version": e.Version}
		if mode == "values" {
			item["value"] = e.Value
		}
		items = append(items, item)
	}
	return map[string]any{"state": items}
}
