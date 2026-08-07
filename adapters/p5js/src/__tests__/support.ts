import { vi } from "vitest";
import { StarfishP5 } from "../starfish-p5.js";
import { Observable, EventStream } from "@driangle/starfish-client";
import type { StarfishFrame, StateResult, PoolMatchedEvent } from "@driangle/starfish-client";

export function createMockClient() {
  const connectionState$ = new Observable<string>("disconnected");
  const presence$ = new Observable<Map<string, any>>(new Map());
  const changes$ = new EventStream<StateResult>();
  const clients$ = new Observable<any[]>([]);
  const peers$ = new Observable<any[]>([]);
  const presence = { set: vi.fn(), clear: vi.fn() } as any;

  const topicStreams = new Map<string, EventStream<StarfishFrame>>();
  const keyStreams = new Map<string, EventStream<StateResult>>();
  const poolMatched$ = new EventStream<PoolMatchedEvent>();

  const state = {
    changes$,
    set: vi.fn(async () => ({
      key: "",
      scope: "session",
      value: null,
      version: 1,
    })),
    get: vi.fn(async () => ({
      key: "",
      scope: "session",
      value: undefined,
      version: 0,
    })),
    keyChanges$: vi.fn((key: string) => {
      if (!keyStreams.has(key)) keyStreams.set(key, new EventStream());
      return keyStreams.get(key)!;
    }),
  };

  return {
    connectionState$,
    presence$,
    clients$,
    peers$,
    presence,
    state,
    clientId: "test-client-id",
    connect: vi.fn(async () => {
      connectionState$.set("connected");
    }),
    disconnect: vi.fn(async () => {
      connectionState$.set("disconnected");
    }),
    join: vi.fn(async () => ({})),
    joinProject: vi.fn(async () => ({})),
    leave: vi.fn(async () => {}),
    topics: {
      subscribe: vi.fn(async () => ({})),
      unsubscribe: vi.fn(async () => {}),
      publish: vi.fn(),
      topic$: vi.fn((topic: string) => {
        if (!topicStreams.has(topic)) topicStreams.set(topic, new EventStream());
        return topicStreams.get(topic)!;
      }),
    },
    messaging: {
      send: vi.fn(),
      broadcast: vi.fn(),
    },
    onFrame: vi.fn(() => () => {}),
    pool: {
      enter: vi.fn(async () => ({})),
      leave: vi.fn(),
      matched$: poolMatched$,
    },
    _topicStreams: topicStreams,
    _keyStreams: keyStreams,
    _poolMatched$: poolMatched$,
  };
}

export type MockClient = ReturnType<typeof createMockClient>;

export function createStarfishP5(mockClient: MockClient) {
  const sf = new StarfishP5({ url: "ws://test", session: "test-session" });
  // Replace the internal client with our mock
  (sf as any).client = mockClient;
  // Re-subscribe observables to mock
  (sf as any).subscriptions = [];
  (sf as any).subscriptions.push(
    mockClient.connectionState$.subscribe((state: string) => {
      (sf as any)._connected = state === "connected";
    }),
  );
  (sf as any).subscriptions.push(
    mockClient.presence$.subscribe((presenceMap: Map<string, any>) => {
      const peers: any[] = [];
      for (const [id, data] of presenceMap) {
        if (id === mockClient.clientId) continue;
        peers.push({ id, name: data?.name, presence: data ?? {} });
      }
      (sf as any)._peers = peers;
    }),
  );
  // Shared-state change tracking is owned by the SharedState collaborator, which
  // reads the client lazily and subscribes to `changes$` in `start()`.
  return sf;
}
