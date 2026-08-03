package starfish

// snapshotOpt is the join request's opt-in snapshot selector (§6.5). An empty
// Data (absent request) means no data snapshot.
type snapshotOpt struct {
	Data string `json:"data"`
}

// buildJoinSnapshot builds the opt-in join-time data snapshot (§6.5). It returns
// nil for the default "none" (or an omitted request); "manifest" yields
// {key, version} per session-scoped key, "values" adds the inline data.
// self-scoped values are never included.
func buildJoinSnapshot(sess *Session, mode string) map[string]any {
	if mode != "manifest" && mode != "values" {
		return nil
	}
	entries := sess.data.SessionEntries()
	data := make([]map[string]any, 0, len(entries))
	for _, e := range entries {
		item := map[string]any{"key": e.Key, "version": e.Version}
		if mode == "values" {
			item["data"] = e.Data
		}
		data = append(data, item)
	}
	return map[string]any{"data": data}
}
