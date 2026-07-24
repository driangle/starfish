package starfish

// Topic membership on a session: the subscriber set (receive-intent) and the
// publisher set (send-intent, §17.2). topic/peers is delivered to their union
// while published payloads reach only subscribers.

// Subscribe adds a client to a topic. Returns the current subscriber list.
func (s *Session) Subscribe(topicName string, c *Client) []string {
	s.mu.Lock()
	defer s.mu.Unlock()

	subs, ok := s.topics[topicName]
	if !ok {
		subs = make(map[string]*Client)
		s.topics[topicName] = subs
	}
	subs[c.id] = c

	ids := make([]string, 0, len(subs))
	for id := range subs {
		ids = append(ids, id)
	}
	return ids
}

// Unsubscribe removes a client from a topic. Returns the current subscriber list.
func (s *Session) Unsubscribe(topicName string, clientID string) []string {
	s.mu.Lock()
	defer s.mu.Unlock()

	subs, ok := s.topics[topicName]
	if !ok {
		return nil
	}
	delete(subs, clientID)
	if len(subs) == 0 {
		delete(s.topics, topicName)
		return nil
	}

	ids := make([]string, 0, len(subs))
	for id := range subs {
		ids = append(ids, id)
	}
	return ids
}

// IsSubscribed returns whether a client is subscribed to a topic.
func (s *Session) IsSubscribed(topicName string, clientID string) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	subs, ok := s.topics[topicName]
	if !ok {
		return false
	}
	_, ok = subs[clientID]
	return ok
}

// GetSubscribers returns the clients subscribed to a topic.
func (s *Session) GetSubscribers(topicName string) []*Client {
	s.mu.RLock()
	defer s.mu.RUnlock()

	subs, ok := s.topics[topicName]
	if !ok {
		return nil
	}

	clients := make([]*Client, 0, len(subs))
	for _, c := range subs {
		clients = append(clients, c)
	}
	return clients
}

// GetTopicSubscriberIDs returns the subscriber IDs for a topic.
func (s *Session) GetTopicSubscriberIDs(topicName string) []string {
	s.mu.RLock()
	defer s.mu.RUnlock()

	subs, ok := s.topics[topicName]
	if !ok {
		return nil
	}

	ids := make([]string, 0, len(subs))
	for id := range subs {
		ids = append(ids, id)
	}
	return ids
}

// Register records a client as a publisher for a topic (§17.2). Publishers
// receive the topic/peers map but are not added to the subscriber list.
func (s *Session) Register(topicName string, c *Client) {
	s.mu.Lock()
	defer s.mu.Unlock()

	pubs, ok := s.publishers[topicName]
	if !ok {
		pubs = make(map[string]*Client)
		s.publishers[topicName] = pubs
	}
	pubs[c.id] = c
}

// Unregister removes a client from a topic's publisher set.
func (s *Session) Unregister(topicName string, clientID string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	pubs, ok := s.publishers[topicName]
	if !ok {
		return
	}
	delete(pubs, clientID)
	if len(pubs) == 0 {
		delete(s.publishers, topicName)
	}
}

// GetTopicRecipients returns the clients that should receive the topic/peers
// event for a topic: the union of subscribers and registered publishers (§17.2).
func (s *Session) GetTopicRecipients(topicName string) []*Client {
	s.mu.RLock()
	defer s.mu.RUnlock()

	subs := s.topics[topicName]
	pubs := s.publishers[topicName]

	recipients := make(map[string]*Client, len(subs)+len(pubs))
	for id, c := range subs {
		recipients[id] = c
	}
	for id, c := range pubs {
		recipients[id] = c
	}

	clients := make([]*Client, 0, len(recipients))
	for _, c := range recipients {
		clients = append(clients, c)
	}
	return clients
}
