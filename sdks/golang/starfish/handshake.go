package starfish

import "time"

// welcomePayload is returned by the server in response to a hello.
type welcomePayload struct {
	Status            string `json:"status"`
	Version           int    `json:"version"`
	ClientID          string `json:"clientId"`
	Project           string `json:"project"`
	ResumeToken       string `json:"resumeToken"`
	ResumeTimeout     int    `json:"resumeTimeout"`
	ServerTime        int64  `json:"serverTime"`
	HeartbeatInterval int    `json:"heartbeatInterval"`
	SessionRequired   bool   `json:"sessionRequired"`

	// ICEServers is the server-provided ICE configuration for the RTC data
	// plane, taken from payload.rtc.iceServers.
	ICEServers []ICEServer `json:"-"`
}

// newHelloFrame creates a hello frame for the initial handshake.
func newHelloFrame(gen *idGenerator, opts *ClientOptions) *Frame {
	ts := time.Now().UnixMilli()

	identity := &ClientIdentity{
		Name: "starfish-client",
		Role: "default",
		Meta: map[string]any{},
	}
	if opts.Client != nil {
		if opts.Client.Name != "" {
			identity.Name = opts.Client.Name
		}
		if opts.Client.Role != "" {
			identity.Role = opts.Client.Role
		}
		if opts.Client.Meta != nil {
			identity.Meta = opts.Client.Meta
		}
	}

	auth := &AuthOptions{Type: "none"}
	if opts.Auth != nil {
		auth = opts.Auth
	}

	payload := map[string]any{
		"versions": []int{1},
		"client": map[string]any{
			"name": identity.Name,
			"role": identity.Role,
			"meta": identity.Meta,
		},
		"auth": buildAuthEnvelope(auth),
	}
	// Send the project only when set; the server defaults a missing project to
	// the reserved "default" Project (§3.5).
	if opts.Project != "" {
		payload["project"] = opts.Project
	}

	return &Frame{
		Header: Header{
			V:        1,
			ID:       gen.Next("hello"),
			Resource: "client",
			Method:   "hello",
			Kind:     "request",
			Ts:       &ts,
		},
		Payload: payload,
	}
}

// buildAuthEnvelope renders an AuthOptions into the opaque auth envelope sent in
// client.hello (§3.4.1). The empty token is omitted, and any custom scheme
// fields are merged alongside type.
func buildAuthEnvelope(auth *AuthOptions) map[string]any {
	envelope := map[string]any{"type": auth.Type}
	if auth.Token != "" {
		envelope["token"] = auth.Token
	}
	for k, v := range auth.Fields {
		envelope[k] = v
	}
	return envelope
}

// newResumeFrame creates a hello frame for resuming a previous connection.
func newResumeFrame(gen *idGenerator, resumeToken string) *Frame {
	ts := time.Now().UnixMilli()
	return &Frame{
		Header: Header{
			V:        1,
			ID:       gen.Next("hello"),
			Resource: "client",
			Method:   "hello",
			Kind:     "request",
			Ts:       &ts,
		},
		Payload: map[string]any{
			"versions":    []int{1},
			"resumeToken": resumeToken,
		},
	}
}

// parseWelcome extracts welcome data from a response frame's payload.
// It returns an error if the payload is missing or indicates a protocol error.
func parseWelcome(f *Frame) (*welcomePayload, error) {
	if f.Payload == nil {
		return nil, &Error{
			Code:    "protocol.invalid_welcome",
			Message: "Welcome frame has no payload",
		}
	}

	if e := parseErrorPayload(f.Payload); e != nil {
		return nil, e
	}

	w := &welcomePayload{
		HeartbeatInterval: 15000,
	}

	if v, ok := f.Payload["status"].(string); ok {
		w.Status = v
	}
	if v, ok := f.Payload["version"].(float64); ok {
		w.Version = int(v)
	}
	if v, ok := f.Payload["clientId"].(string); ok {
		w.ClientID = v
	}
	if v, ok := f.Payload["project"].(string); ok {
		w.Project = v
	}
	if v, ok := f.Payload["resumeToken"].(string); ok {
		w.ResumeToken = v
	}
	if v, ok := f.Payload["resumeTimeout"].(float64); ok {
		w.ResumeTimeout = int(v)
	}
	if v, ok := f.Payload["serverTime"].(float64); ok {
		w.ServerTime = int64(v)
	}
	if v, ok := f.Payload["heartbeatInterval"].(float64); ok {
		w.HeartbeatInterval = int(v)
	}
	if v, ok := f.Payload["sessionRequired"].(bool); ok {
		w.SessionRequired = v
	}
	if rtc, ok := f.Payload["rtc"].(map[string]any); ok {
		w.ICEServers = parseICEServers(rtc["iceServers"])
	}

	return w, nil
}

// parseICEServers converts the welcome's rtc.iceServers value into typed ICE
// server descriptors. Each entry's "urls" may be a string or an array.
func parseICEServers(raw any) []ICEServer {
	list, ok := raw.([]any)
	if !ok {
		return nil
	}
	servers := make([]ICEServer, 0, len(list))
	for _, item := range list {
		obj, ok := item.(map[string]any)
		if !ok {
			continue
		}
		server := ICEServer{}
		switch urls := obj["urls"].(type) {
		case string:
			server.URLs = []string{urls}
		case []any:
			for _, u := range urls {
				if s, ok := u.(string); ok {
					server.URLs = append(server.URLs, s)
				}
			}
		}
		if s, ok := obj["username"].(string); ok {
			server.Username = s
		}
		if s, ok := obj["credential"].(string); ok {
			server.Credential = s
		}
		if len(server.URLs) > 0 {
			servers = append(servers, server)
		}
	}
	return servers
}
