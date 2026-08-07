package com.starfish.client

import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Ad-hoc enter: the client names the pool and supplies its config (§7.3). The
 * pool plane carries participant metadata as `attributes` on the wire; the SDK
 * exposes it as the unified `meta`.
 */
internal fun buildAdHocEnter(
    poolName: String,
    options: PoolEnterOptions,
): EnterRequest {
    requireIdentifier(poolName, "Pool name")
    requireGroupSize(options.groupSize, "groupSize")

    val payload =
        buildJsonObject {
            put("pool", poolName)
            put("groupSize", options.groupSize)
            options.mode?.let { put("mode", StarfishJson.encodeToJsonElement(PoolMode.serializer(), it)) }
            options.role?.let { put("role", StarfishJson.encodeToJsonElement(PoolRole.serializer(), it)) }
            options.meta?.let { put("attributes", it) }
            options.filter?.let { filter ->
                put("filter", buildJsonObject { filter.forEach { (k, v) -> put(k, JsonPrimitive(v)) } })
            }
            options.create?.let { put("create", it) }
        }
    return EnterRequest(payload, optimisticPool = poolName)
}

/**
 * Policy-based enter: reference a declared policy by name (or omit it for the
 * Project's default policy). The policy owns `mode`/`groupSize`/`filter`, so the
 * client cannot set them (§26.4).
 */
internal fun buildPolicyEnter(options: PoolPolicyEnterOptions): EnterRequest {
    options.policy?.let { requireIdentifier(it, "Policy name") }

    val payload =
        buildJsonObject {
            options.policy?.let { put("policy", it) }
            options.role?.let { put("role", StarfishJson.encodeToJsonElement(PoolRole.serializer(), it)) }
            // Wire name is `attributes` (§7); SDK exposes `meta`.
            options.meta?.let { put("attributes", it) }
        }
    // A named policy is the declared pool's name; a default-policy entry has no
    // name yet, so leave the optimistic pool unset until the response resolves it.
    return EnterRequest(payload, optimisticPool = options.policy)
}
