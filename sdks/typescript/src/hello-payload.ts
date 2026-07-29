import type { StarfishClientOptions } from "./types.js";

/**
 * Builds the `hello` handshake payload (§3). A resume hello carries only the
 * resume token — it already binds the connection to its namespace (§3.5.1) — so
 * an initial hello instead declares the client identity, capabilities, auth, and
 * (optionally) the requested namespace.
 */
export function buildHelloPayload(params: {
  options: StarfishClientOptions;
  resumeToken: string | null;
}): Record<string, unknown> {
  const { options, resumeToken } = params;
  const capabilities = { rtc: !!options.rtc };

  if (resumeToken) {
    return { versions: [1], resumeToken, capabilities };
  }

  const payload: Record<string, unknown> = {
    versions: [1],
    client: {
      name: options.client?.name ?? "starfish-client",
      role: options.client?.role ?? "default",
      meta: options.client?.meta ?? {},
    },
    capabilities,
    auth: options.auth ?? { type: "none" },
  };
  // Omit when undefined — the frame validator rejects undefined values, and the
  // server treats a missing namespace as "default".
  if (options.namespace !== undefined) {
    payload.namespace = options.namespace;
  }
  return payload;
}
