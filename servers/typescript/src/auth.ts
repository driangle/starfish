import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";
import { DEFAULT_PROJECT } from "./keys.js";
import { ERR_AUTH_FAILED, ERR_AUTH_REQUIRED, ERR_PROJECT_FORBIDDEN } from "./errors.js";

/**
 * Authentication seam (protocol spec §3.4, §3.4.6).
 *
 * Authentication and Project isolation (§3.5) are separate concerns. The
 * protocol defines the opaque `auth` envelope and the point where a
 * server-supplied authenticator runs; it does NOT prescribe a credential
 * scheme. An authenticator validates the credential (if any) and resolves the
 * effective Project — it MAY derive/override the Project from the credential, or
 * simply honor the client's declared value.
 *
 * The default is allow-all: no credentials required, declared Project honored.
 */

export type HelloAuth = { type?: string } & Record<string, unknown>;

export type AuthRequest = {
  /** The opaque `auth` envelope from the hello payload, if any. */
  auth?: HelloAuth;
  /** The Project the client declared (or `"default"` when omitted). */
  project: string;
};

export type AuthResult =
  | { ok: true; project: string }
  | {
      ok: false;
      code: typeof ERR_AUTH_REQUIRED | typeof ERR_AUTH_FAILED | typeof ERR_PROJECT_FORBIDDEN;
    };

export interface Authenticator {
  /**
   * Whether this authenticator demands credentials. Surfaced to clients as
   * `auth.required` in the welcome payload (§3.4.2); clients treat a missing
   * `auth` object as `{ required: false }`.
   */
  readonly required: boolean;
  /**
   * Validates the credential (if any) and resolves the effective Project. May
   * return synchronously or as a Promise; an async result finishes the
   * fresh-hello handshake without blocking frame dispatch (§3.4.3).
   */
  authenticate(req: AuthRequest): AuthResult | Promise<AuthResult>;
}

/** Requires no credentials and honors the client's declared Project. */
export class AllowAllAuthenticator implements Authenticator {
  readonly required = false;

  authenticate(req: AuthRequest): AuthResult {
    return { ok: true, project: req.project || DEFAULT_PROJECT };
  }
}

/**
 * Admits clients that present a matching bearer token in the auth envelope's
 * `token` field (the conventional `token` scheme, §3.4.1). It honors the
 * client's declared Project. Missing credentials (omitted `auth` or
 * `type: "none"`) are rejected with `auth.required` and a non-matching token
 * with `auth.failed`; the comparison is constant-time to avoid leaking the
 * token through timing (§3.4.5).
 */
export class TokenAuthenticator implements Authenticator {
  readonly required = true;
  private readonly expected: Buffer;

  constructor(expected: string) {
    this.expected = Buffer.from(expected, "utf8");
  }

  authenticate(req: AuthRequest): AuthResult {
    const auth = req.auth;
    if (!auth || auth.type === "none") {
      return { ok: false, code: ERR_AUTH_REQUIRED };
    }
    const token = auth.token;
    if (typeof token !== "string" || token === "") {
      return { ok: false, code: ERR_AUTH_REQUIRED };
    }
    const presented = Buffer.from(token, "utf8");
    // timingSafeEqual requires equal-length buffers; a length mismatch is itself
    // a non-match, so guard the length before the constant-time compare.
    if (presented.length !== this.expected.length || !timingSafeEqual(presented, this.expected)) {
      return { ok: false, code: ERR_AUTH_FAILED };
    }
    return { ok: true, project: req.project || DEFAULT_PROJECT };
  }
}
