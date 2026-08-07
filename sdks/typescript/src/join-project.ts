import type { StarfishClient } from "./client.js";
import type { JoinResult } from "./types.js";
import type { PoolMatchedEvent } from "./pool-types.js";

export interface JoinProjectOptions {
  policy?: string;
  meta?: Record<string, unknown>;
}

/**
 * Join a Project and land in a session in one call (§7.12) — the "join a
 * Project, not a Session" ergonomic. Connects (declaring `project`) if not
 * already connected, enters the named policy (or the Project's default policy
 * when `policy` is omitted), waits for the server to match and mint a session,
 * then joins it. Resolves with the `session/join` response.
 *
 * This realizes auto-style server routing; it awaits a match, so it is meant for
 * `auto` policies. Interactive policies (claim/mutual/propose/delegated) should
 * use `pool.enter({ policy })` plus the explicit claim/assign flow.
 */
export async function joinProject(
  client: StarfishClient,
  project: string,
  options?: JoinProjectOptions,
): Promise<JoinResult> {
  if (client.connectionState$.value !== "connected") {
    await client.connect(project);
  }
  // Subscribe before entering so an immediate match isn't missed.
  const matched = new Promise<PoolMatchedEvent>((resolve) => {
    const unsubscribe = client.pool.matched$.subscribe((event) => {
      unsubscribe();
      resolve(event);
    });
  });
  await client.pool.enter({ policy: options?.policy, meta: options?.meta });
  const { session } = await matched;
  // The matched session is minted at match time but created lazily on first
  // join, so `create` makes this create-or-join: whichever matched member joins
  // first opens the session, the rest join it (§7.9).
  return client.join(session, { create: true });
}
