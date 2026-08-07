package com.starfish.client

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.onSubscription
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject

/** Options for [StarfishClient.joinProject]. */
data class JoinProjectOptions(
    /** Declared policy name. Omit to use the Project's default policy. */
    val policy: String? = null,
    val meta: JsonObject? = null,
)

/**
 * Joins a Project and lands in a session in one call (§7.12) — the "join a
 * Project, not a Session" ergonomic. Connects (declaring `project`) if not
 * already connected, enters the named policy (or the Project's default policy
 * when omitted), waits for the server to match and mint a session, then joins it.
 *
 * This awaits a match, so it is meant for `auto` policies. Interactive policies
 * (claim/mutual/propose/delegated) should use `pool.enter(policy = …)` plus the
 * explicit claim/assign flow.
 */
internal suspend fun joinProject(
    client: StarfishClient,
    project: String,
    options: JoinProjectOptions?,
): StarfishFrame =
    coroutineScope {
        if (client.connectionState.value != ConnectionState.CONNECTED) {
            client.connect(project)
        }
        // Subscribe before entering so an immediate match isn't missed: `ready`
        // completes only once the collector is registered on the matched stream.
        val matched = CompletableDeferred<PoolMatchedEvent>()
        val ready = CompletableDeferred<Unit>()
        val collector =
            launch {
                client.pool.matched
                    .onSubscription { ready.complete(Unit) }
                    .collect { matched.complete(it) }
            }
        ready.await()
        client.pool.enter(PoolPolicyEnterOptions(policy = options?.policy, meta = options?.meta))
        val event = matched.await()
        collector.cancel()
        // The matched session is minted at match time but created lazily on first
        // join, so `create` makes this create-or-join (§7.9).
        client.join(event.session, JoinOptions(create = true))
    }
