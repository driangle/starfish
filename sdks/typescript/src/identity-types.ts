/**
 * The shared participant identity model. Every participant descriptor in the SDK
 * derives from this base — the session-plane {@link ClientInfo} and
 * {@link JoinOptions}, and the pool-plane {@link PoolMember} — so the
 * `name`/`role`/`meta` triple is defined in exactly one place and cannot drift
 * between planes.
 */
export interface ClientIdentity {
  name?: string;
  role?: string;
  /**
   * Opaque, application-defined metadata about the participant. One name across
   * every plane: the session/messaging planes carry it as `meta` on the wire,
   * and the pool plane carries it as `attributes` on the wire (spec §7) — the
   * pool (de)serialization bridges that wire name to this unified field.
   */
  meta?: Record<string, unknown>;
}
