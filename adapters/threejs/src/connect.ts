import type { StarfishClient } from "@driangle/starfish-client";
import type { StarfishThreeOptions } from "./types.js";

/**
 * Connect and land in a session per the configured entry mode:
 * - `session` set → connect (declaring the Project) and join that named session
 *   directly. Works in implicit / non-lockdown Projects.
 * - `session` omitted, `project` set → join the Project via a policy: the server
 *   matches the app into a session (default policy, or the named `policy`) and it
 *   auto-joins — no client-side matchmaking (§7.12).
 */
export async function connectAndJoin(
  client: StarfishClient,
  options: StarfishThreeOptions,
): Promise<void> {
  const { session, project, policy, attributes } = options;
  if (session !== undefined) {
    await client.connect();
    await client.join(session);
  } else if (project !== undefined) {
    await client.joinProject(project, { policy, meta: attributes });
  } else {
    throw new Error(
      "starfishThree requires either a `session` (to join a named session) or a " +
        "`project` (to be matched into a session via a policy).",
    );
  }
}
