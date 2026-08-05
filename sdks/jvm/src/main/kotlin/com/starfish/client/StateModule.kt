package com.starfish.client

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.util.concurrent.ConcurrentHashMap

/**
 * Selects exact keys and/or literal prefixes for a session-scoped shared-state
 * subscription (§12.4). An empty value passed to unsubscribe clears all.
 */
data class StateSubscribeOptions(
    val keys: List<String> = emptyList(),
    val prefixes: List<String> = emptyList(),
)

/** Server-authoritative shared state (§12). All operations use the WebSocket. */
class StateModule(
    private val connection: Connection,
    private val session: Session,
    private val scope: CoroutineScope,
) {
    val changes = EventStream<StateResult>()

    private val keyStreams = ConcurrentHashMap<String, EventStream<StateResult>>()
    private val subscribedKeys = ConcurrentHashMap.newKeySet<String>()
    private val subscribedPrefixes = ConcurrentHashMap.newKeySet<String>()

    suspend fun set(options: SetOptions): StateResult {
        options.value?.let {
            validatePayloadSize(StarfishJson.encodeToString(it), Limits.MAX_STATE_VALUE_SIZE, "State value")
        }
        val payload =
            buildJsonObject {
                put("key", options.key)
                put("scope", options.scope.wire())
                put("op", options.op.wire())
                options.value?.let { put("value", it) }
                options.expectedVersion?.let { put("expectedVersion", it) }
            }
        val frame = buildRequest(connection.idGen, "sset", "state", "set", session = session.require(), payload = payload)
        return parseResult(connection.sendAndWait(frame).payload)
    }

    suspend fun get(
        key: String,
        scope: StateScope,
    ): StateResult {
        val payload =
            buildJsonObject {
                put("key", key)
                put("scope", scope.wire())
            }
        val frame = buildRequest(connection.idGen, "sget", "state", "get", session = session.require(), payload = payload)
        return parseResult(connection.sendAndWait(frame).payload)
    }

    fun stream(key: String): EventStream<StateResult> = keyStreams.getOrPut(key) { EventStream() }

    fun flow(key: String): SharedFlow<StateResult> = stream(key).flow

    /** Registers additive exact-key and prefix subscriptions for session state. */
    suspend fun subscribe(options: StateSubscribeOptions) {
        if (options.keys.isEmpty() && options.prefixes.isEmpty()) {
            throw StarfishException(ErrorCode.VALIDATION_ERROR, "state.subscribe requires at least one key or prefix")
        }
        val frame = subscriptionFrame("subscribe", options)
        connection.sendAndWait(frame)
        subscribedKeys.addAll(options.keys)
        subscribedPrefixes.addAll(options.prefixes)
    }

    /** Removes selected subscriptions; an empty value clears all subscriptions. */
    fun unsubscribe(options: StateSubscribeOptions = StateSubscribeOptions()) {
        connection.send(subscriptionFrame("unsubscribe", options))
        if (options.keys.isEmpty() && options.prefixes.isEmpty()) {
            subscribedKeys.clear()
            subscribedPrefixes.clear()
        } else {
            subscribedKeys.removeAll(options.keys.toSet())
            subscribedPrefixes.removeAll(options.prefixes.toSet())
        }
    }

    /** Replays the connection-local subscription set after reconnect/resume. */
    internal fun resubscribe() {
        val options = StateSubscribeOptions(subscribedKeys.toList(), subscribedPrefixes.toList())
        if (options.keys.isEmpty() && options.prefixes.isEmpty() || session.current == null) return
        scope.launch { runCatching { connection.sendAndWait(subscriptionFrame("subscribe", options)) } }
    }

    fun handleFrame(frame: StarfishFrame) {
        if (frame.header.resource != "state" || frame.header.method != "changed") return
        val result = parseResult(frame.payload)
        if (!delivers(result)) return
        changes.emit(result)
        keyStreams[result.key]?.emit(result)
    }

    private fun delivers(result: StateResult): Boolean {
        if (result.scope == StateScope.SELF) return true
        if (subscribedKeys.isEmpty() && subscribedPrefixes.isEmpty()) return true
        return result.key in subscribedKeys || subscribedPrefixes.any(result.key::startsWith)
    }

    private fun subscriptionFrame(
        method: String,
        options: StateSubscribeOptions,
    ): StarfishFrame {
        val payload =
            buildJsonObject {
                put("scope", "session")
                if (options.keys.isNotEmpty()) put("keys", JsonArray(options.keys.map(::JsonPrimitive)))
                if (options.prefixes.isNotEmpty()) put("prefixes", JsonArray(options.prefixes.map(::JsonPrimitive)))
            }
        return buildRequest(connection.idGen, "ssub", "state", method, session = session.require(), payload = payload)
    }

    private fun parseResult(payload: JsonObject?): StateResult {
        val p = payload ?: throw StarfishException(ErrorCode.SERVER_ERROR, "Missing state payload.")
        return StateResult(
            key = p.str("key") ?: "",
            scope = if (p.str("scope") == "self") StateScope.SELF else StateScope.SESSION,
            value = p.element("value"),
            version = p.int("version") ?: 0,
        )
    }
}

private fun StateScope.wire(): String = if (this == StateScope.SELF) "self" else "session"

private fun StateOp.wire(): String =
    when (this) {
        StateOp.REPLACE -> "replace"
        StateOp.MERGE -> "merge"
        StateOp.SET_ADD -> "set.add"
        StateOp.SET_REMOVE -> "set.remove"
        StateOp.LIST_ADD -> "list.add"
        StateOp.LIST_REMOVE -> "list.remove"
        StateOp.COUNTER_ADD -> "counter.add"
        StateOp.DELETE -> "delete"
    }
