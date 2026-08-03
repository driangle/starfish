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
 * Selects exact keys and/or literal prefixes for a session-scoped shared-data
 * subscription (§12.4). An empty value passed to unsubscribe clears all.
 */
data class DataSubscribeOptions(
    val keys: List<String> = emptyList(),
    val prefixes: List<String> = emptyList(),
)

/** Server-authoritative shared data (§12). All operations use the WebSocket. */
class DataModule(
    private val connection: Connection,
    private val session: Session,
    private val scope: CoroutineScope,
) {
    val changes = EventStream<DataResult>()

    private val keyStreams = ConcurrentHashMap<String, EventStream<DataResult>>()
    private val subscribedKeys = ConcurrentHashMap.newKeySet<String>()
    private val subscribedPrefixes = ConcurrentHashMap.newKeySet<String>()

    suspend fun save(options: SaveOptions): DataResult {
        options.data?.let {
            validatePayloadSize(StarfishJson.encodeToString(it), Limits.MAX_DATA_VALUE_SIZE, "Data value")
        }
        val payload =
            buildJsonObject {
                put("key", options.key)
                put("scope", options.scope.wire())
                put("op", options.op.wire())
                options.data?.let { put("data", it) }
                options.expectedVersion?.let { put("expectedVersion", it) }
            }
        val frame = buildRequest(connection.idGen, "dsave", "data", "save", session = session.require(), payload = payload)
        return parseResult(connection.sendAndWait(frame).payload)
    }

    suspend fun get(
        key: String,
        scope: DataScope,
    ): DataResult {
        val payload =
            buildJsonObject {
                put("key", key)
                put("scope", scope.wire())
            }
        val frame = buildRequest(connection.idGen, "dget", "data", "get", session = session.require(), payload = payload)
        return parseResult(connection.sendAndWait(frame).payload)
    }

    fun stream(key: String): EventStream<DataResult> = keyStreams.getOrPut(key) { EventStream() }

    fun flow(key: String): SharedFlow<DataResult> = stream(key).flow

    /** Registers additive exact-key and prefix subscriptions for session data. */
    suspend fun subscribe(options: DataSubscribeOptions) {
        if (options.keys.isEmpty() && options.prefixes.isEmpty()) {
            throw StarfishException(ErrorCode.VALIDATION_ERROR, "data.subscribe requires at least one key or prefix")
        }
        val frame = subscriptionFrame("subscribe", options)
        connection.sendAndWait(frame)
        subscribedKeys.addAll(options.keys)
        subscribedPrefixes.addAll(options.prefixes)
    }

    /** Removes selected subscriptions; an empty value clears all subscriptions. */
    fun unsubscribe(options: DataSubscribeOptions = DataSubscribeOptions()) {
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
        val options = DataSubscribeOptions(subscribedKeys.toList(), subscribedPrefixes.toList())
        if (options.keys.isEmpty() && options.prefixes.isEmpty() || session.current == null) return
        scope.launch { runCatching { connection.sendAndWait(subscriptionFrame("subscribe", options)) } }
    }

    fun handleFrame(frame: StarfishFrame) {
        if (frame.header.resource != "data" || frame.header.method != "changed") return
        val result = parseResult(frame.payload)
        if (!delivers(result)) return
        changes.emit(result)
        keyStreams[result.key]?.emit(result)
    }

    private fun delivers(result: DataResult): Boolean {
        if (result.scope == DataScope.SELF) return true
        if (subscribedKeys.isEmpty() && subscribedPrefixes.isEmpty()) return true
        return result.key in subscribedKeys || subscribedPrefixes.any(result.key::startsWith)
    }

    private fun subscriptionFrame(
        method: String,
        options: DataSubscribeOptions,
    ): StarfishFrame {
        val payload =
            buildJsonObject {
                put("scope", "session")
                if (options.keys.isNotEmpty()) put("keys", JsonArray(options.keys.map(::JsonPrimitive)))
                if (options.prefixes.isNotEmpty()) put("prefixes", JsonArray(options.prefixes.map(::JsonPrimitive)))
            }
        return buildRequest(connection.idGen, "dsub", "data", method, session = session.require(), payload = payload)
    }

    private fun parseResult(payload: JsonObject?): DataResult {
        val p = payload ?: throw StarfishException(ErrorCode.SERVER_ERROR, "Missing data payload.")
        return DataResult(
            key = p.str("key") ?: "",
            scope = if (p.str("scope") == "self") DataScope.SELF else DataScope.SESSION,
            data = p.element("data"),
            version = p.int("version") ?: 0,
        )
    }
}

private fun DataScope.wire(): String = if (this == DataScope.SELF) "self" else "session"

private fun DataOp.wire(): String =
    when (this) {
        DataOp.REPLACE -> "replace"
        DataOp.MERGE -> "merge"
        DataOp.SET_ADD -> "set.add"
        DataOp.SET_REMOVE -> "set.remove"
        DataOp.LIST_ADD -> "list.add"
        DataOp.LIST_REMOVE -> "list.remove"
        DataOp.COUNTER_ADD -> "counter.add"
        DataOp.DELETE -> "delete"
    }
