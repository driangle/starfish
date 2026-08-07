package com.starfish.client

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

/** Matchmaking mode of a pool (§7). A policy owns this for policy-based entry. */
@Serializable
enum class PoolMode {
    @SerialName("auto")
    AUTO,

    @SerialName("claim")
    CLAIM,

    @SerialName("mutual")
    MUTUAL,

    @SerialName("propose")
    PROPOSE,

    @SerialName("delegated")
    DELEGATED,
}

/** A participant's role in a pool: an ordinary member, or a matchmaker (§7.8). */
@Serializable
enum class PoolRole {
    @SerialName("member")
    MEMBER,

    @SerialName("matchmaker")
    MATCHMAKER,
}

/**
 * A participant in a pool. Part of the shared identity model: structurally a
 * [ClientInfo] minus the session-only `presence`, so a matched peer is usable
 * against `peers`/[ClientInfo] with no field reconciliation. On the wire the pool
 * plane names the metadata bag `attributes`; the SDK exposes it as `meta`.
 */
data class PoolMember(
    val id: String,
    val name: String? = null,
    val role: String? = null,
    val meta: JsonObject? = null,
)

/**
 * Options for the ad-hoc `pool/enter` form: the client names the pool and
 * supplies its config. Works in implicit and non-lockdown declared Projects
 * (§7.3); rejected with `project.lockdown` in a locked-down Project.
 */
data class PoolEnterOptions(
    val groupSize: Int,
    val mode: PoolMode? = null,
    val role: PoolRole? = null,
    val meta: JsonObject? = null,
    val filter: Map<String, String>? = null,
    val create: Boolean? = null,
)

/**
 * Options for the policy-based `pool/enter` form: the client references a declared
 * matchmaking policy by name (or omits it to use the Project's default policy).
 * The policy owns `mode`/`groupSize`/`filter`, so the client cannot set them
 * (§7.3, §26.4).
 */
data class PoolPolicyEnterOptions(
    /** Declared policy name. Omit to use the Project's `default` policy. */
    val policy: String? = null,
    val role: PoolRole? = null,
    val meta: JsonObject? = null,
)

/** The result of entering a pool (§7.3): the resolved pool name and its roster. */
data class PoolEnterResult(
    val pool: String,
    val members: List<PoolMember>,
)

/** A `pool/matched` event (§7.9): the minted session and the matched peers. */
data class PoolMatchedEvent(
    val pool: String,
    val session: String,
    val peers: List<PoolMember>,
)

/** A `pool/proposal` event (§7.6): `from` proposes matching within `pool`. */
data class PoolProposalEvent(
    val pool: String,
    val from: String,
    val meta: JsonObject? = null,
)

/** A `pool/claim-rejected` event (§7.6): a claim on `target` in `pool` was rejected. */
data class PoolClaimRejectedEvent(
    val pool: String,
    val target: String,
)

/** One group produced by a matchmaker `assign` (§7.8): member ids and their session. */
data class PoolAssignment(
    val group: List<String>,
    val session: String,
)

/** The result of a matchmaker `assign` (§7.8): the pool and the groups it minted. */
data class PoolAssignResult(
    val pool: String,
    val matched: List<PoolAssignment>,
)
