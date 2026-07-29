import { DEFAULT_NAMESPACE } from "./keys.js";
import { ERR_AUTH_FAILED, ERR_AUTH_REQUIRED, ERR_NAMESPACE_FORBIDDEN } from "./errors.js";

/**
 * Authentication seam (protocol spec §3.4, §3.4.6).
 *
 * Authentication and namespace isolation (§3.5) are separate concerns. The
 * protocol defines the opaque `auth` envelope and the point where a
 * server-supplied authenticator runs; it does NOT prescribe a credential
 * scheme. An authenticator validates the credential (if any) and resolves the
 * effective namespace — it MAY derive/override the namespace from the
 * credential, or simply honor the client's declared value.
 *
 * The default is allow-all: no credentials required, declared namespace honored.
 */

export type HelloAuth = { type?: string } & Record<string, unknown>;

export type AuthRequest = {
  /** The opaque `auth` envelope from the hello payload, if any. */
  auth?: HelloAuth;
  /** The namespace the client declared (or `"default"` when omitted). */
  namespace: string;
};

export type AuthResult =
  | { ok: true; namespace: string }
  | { ok: false; code: typeof ERR_AUTH_REQUIRED | typeof ERR_AUTH_FAILED | typeof ERR_NAMESPACE_FORBIDDEN };

export interface Authenticator {
  authenticate(req: AuthRequest): AuthResult;
}

/** Requires no credentials and honors the client's declared namespace. */
export class AllowAllAuthenticator implements Authenticator {
  authenticate(req: AuthRequest): AuthResult {
    return { ok: true, namespace: req.namespace || DEFAULT_NAMESPACE };
  }
}
