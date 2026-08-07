package com.starfish.client

import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * A built `pool/enter` request: the wire [payload] plus the [optimisticPool] to
 * route events to before the response resolves. The optimistic name is `null`
 * for a default-policy entry, whose pool name is unknown until the server reply.
 */
internal data class EnterRequest(
    val payload: JsonObject,
    val optimisticPool: String?,
)

/**
 * The pool matchmaking plane (§7). A client enters a pool to be matched into a
 * session; on a `matched` event it joins the server-minted session (§7.9).
 * Events for a pool are accepted only while it is the current pool.
 */
class Pool(
    private val connection: Connection,
) {
    private var currentPool: String? = null
    private val roster = PoolRoster()

    private val matchedEvents = EventStream<PoolMatchedEvent>()
    private val proposalEvents = EventStream<PoolProposalEvent>()
    private val claimRejectedEvents = EventStream<PoolClaimRejectedEvent>()

    /** Read-only view of the current pool's members. */
    val members: StateFlow<List<PoolMember>> get() = roster.flow
    val matched: SharedFlow<PoolMatchedEvent> get() = matchedEvents.flow
    val proposals: SharedFlow<PoolProposalEvent> get() = proposalEvents.flow
    val claimRejected: SharedFlow<PoolClaimRejectedEvent> get() = claimRejectedEvents.flow

    /**
     * Ad-hoc enter: name the pool and supply its config (§7.3). Works in implicit
     * and non-lockdown declared Projects; rejected with `project.lockdown` in a
     * locked-down Project.
     */
    suspend fun enter(
        poolName: String,
        options: PoolEnterOptions,
    ): PoolEnterResult = sendEnter(buildAdHocEnter(poolName, options))

    /**
     * Policy-based enter: reference a declared policy by name, or omit [options]
     * to use the Project's default policy (§7.3, §26.4).
     */
    suspend fun enter(options: PoolPolicyEnterOptions = PoolPolicyEnterOptions()): PoolEnterResult = sendEnter(buildPolicyEnter(options))

    private suspend fun sendEnter(request: EnterRequest): PoolEnterResult {
        val frame = poolRequest("enter", request.payload)
        // Set currentPool before awaiting so an immediate "matched" (dropped by
        // handleFrame unless it matches currentPool) isn't lost; roll back on error.
        val previousPool = currentPool
        currentPool = request.optimisticPool
        try {
            val response = connection.sendAndWait(frame)
            val payload = response.payload
            // A default-policy entry learns its pool name from the response.
            payload?.str("pool")?.let { currentPool = it }
            val members = payload?.let { decodePoolMembers(it.element("members")) }.orEmpty()
            roster.addAll(members)
            val resolved = currentPool ?: request.optimisticPool
            return PoolEnterResult(pool = resolved ?: "", members = members)
        } catch (e: Throwable) {
            if (currentPool == request.optimisticPool) {
                currentPool = previousPool
                if (previousPool == null) roster.clear()
            }
            throw e
        }
    }

    fun leave(poolName: String) {
        requireIdentifier(poolName, "Pool name")
        connection.send(poolRequest("leave", buildJsonObject { put("pool", poolName) }))
        if (currentPool == poolName) clearState()
    }

    fun claim(
        poolName: String,
        targetId: String,
    ) {
        requireIdentifier(poolName, "Pool name")
        requireIdentifier(targetId, "Target id")
        connection.send(
            poolRequest(
                "claim",
                buildJsonObject {
                    put("pool", poolName)
                    put("target", targetId)
                },
            ),
        )
    }

    fun accept(
        poolName: String,
        fromId: String,
    ) {
        requireIdentifier(poolName, "Pool name")
        requireIdentifier(fromId, "From id")
        connection.send(
            poolRequest(
                "accept",
                buildJsonObject {
                    put("pool", poolName)
                    put("from", fromId)
                },
            ),
        )
    }

    fun reject(
        poolName: String,
        fromId: String,
    ) {
        requireIdentifier(poolName, "Pool name")
        requireIdentifier(fromId, "From id")
        connection.send(
            poolRequest(
                "reject",
                buildJsonObject {
                    put("pool", poolName)
                    put("from", fromId)
                },
            ),
        )
    }

    suspend fun assign(
        poolName: String,
        groups: List<List<String>>,
    ): PoolAssignResult {
        requireIdentifier(poolName, "Pool name")
        requireGroups(groups, "groups")
        val payload =
            buildJsonObject {
                put("pool", poolName)
                put(
                    "groups",
                    buildJsonArray {
                        groups.forEach { group -> add(buildJsonArray { group.forEach { add(JsonPrimitive(it)) } }) }
                    },
                )
            }
        val response = connection.sendAndWait(poolRequest("assign", payload))
        return decodeAssignResult(poolName, response.payload)
    }

    fun handleFrame(frame: StarfishFrame) {
        if (frame.header.resource != "pool") return
        val payload = frame.payload ?: return
        val pool = payload.str("pool") ?: return
        if (pool != currentPool) return
        when (frame.header.method) {
            "member-joined" -> payload.obj("member")?.let { roster.add(decodePoolMember(it)) }
            "member-left" -> payload.str("memberId")?.let { roster.remove(it) }
            "matched" -> {
                matchedEvents.emit(decodeMatchedEvent(pool, payload))
                clearState()
            }
            "proposal" -> proposalEvents.emit(decodeProposalEvent(pool, payload))
            "claim-rejected" -> claimRejectedEvents.emit(decodeClaimRejectedEvent(pool, payload))
        }
    }

    /** Clears pool membership on disconnect/leave without sending a leave frame. */
    fun clear() = clearState()

    private fun clearState() {
        currentPool = null
        roster.clear()
    }

    private fun poolRequest(
        method: String,
        payload: JsonObject,
    ): StarfishFrame =
        StarfishFrame(
            header =
                StarfishHeader(
                    id = connection.idGen.nextId("pool"),
                    resource = "pool",
                    method = method,
                    kind = FrameKind.REQUEST,
                ),
            payload = payload,
        )
}
