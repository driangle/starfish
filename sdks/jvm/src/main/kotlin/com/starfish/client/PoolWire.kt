package com.starfish.client

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * Decodes pool-plane wire shapes into the SDK's public types. The pool plane
 * carries a member's metadata bag under `attributes` on the wire (§7); this is
 * the single place that bridges it to the unified identity field `meta` (shared
 * with the session-plane [ClientInfo]), so a matched peer is usable against
 * `peers`/[ClientInfo] without manual field reconciliation.
 */
internal fun decodePoolMember(raw: JsonObject): PoolMember =
    PoolMember(
        id = raw.str("id") ?: "",
        name = raw.str("name"),
        role = raw.str("role"),
        meta = raw.obj("attributes"),
    )

/** Decodes a wire member list (pool roster, matched peers) into [PoolMember]s. */
internal fun decodePoolMembers(raw: JsonElement?): List<PoolMember> =
    (raw as? JsonArray).orEmpty().mapNotNull { (it as? JsonObject)?.let(::decodePoolMember) }

/** Decodes a `pool/matched` event payload (§7.9) into a [PoolMatchedEvent]. */
internal fun decodeMatchedEvent(
    pool: String,
    payload: JsonObject,
): PoolMatchedEvent =
    PoolMatchedEvent(
        pool = pool,
        session = payload.str("session") ?: "",
        peers = decodePoolMembers(payload.element("peers")),
    )

/** Decodes a `pool/proposal` event payload (§7.6) into a [PoolProposalEvent]. */
internal fun decodeProposalEvent(
    pool: String,
    payload: JsonObject,
): PoolProposalEvent =
    PoolProposalEvent(
        pool = pool,
        from = payload.str("from") ?: "",
        // Wire name is `attributes` (§7); exposed as the unified `meta`.
        meta = payload.obj("attributes"),
    )

/** Decodes a `pool/claim-rejected` event payload (§7.6) into a [PoolClaimRejectedEvent]. */
internal fun decodeClaimRejectedEvent(
    pool: String,
    payload: JsonObject,
): PoolClaimRejectedEvent = PoolClaimRejectedEvent(pool = pool, target = payload.str("target") ?: "")

/** Decodes a `pool/assign` response payload (§7.8) into a [PoolAssignResult]. */
internal fun decodeAssignResult(
    pool: String,
    payload: JsonObject?,
): PoolAssignResult {
    val matched =
        (payload?.element("matched") as? JsonArray).orEmpty().mapNotNull { element ->
            val group = element as? JsonObject ?: return@mapNotNull null
            val ids =
                (group.element("group") as? JsonArray)
                    .orEmpty()
                    .mapNotNull { (it as? JsonPrimitive)?.contentOrNull() }
            PoolAssignment(group = ids, session = group.str("session") ?: "")
        }
    return PoolAssignResult(pool = pool, matched = matched)
}

private fun JsonPrimitive.contentOrNull(): String? = if (isString) content else null

private fun JsonArray?.orEmpty(): JsonArray = this ?: JsonArray(emptyList())
