package com.starfish.client

import kotlinx.coroutines.flow.SharedFlow
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.util.concurrent.ConcurrentHashMap

/** Server-authoritative shared data (§12). All operations use the WebSocket. */
class DataModule(
    private val connection: Connection,
    private val session: Session,
) {
    val changes = EventStream<DataResult>()

    private val keyStreams = ConcurrentHashMap<String, EventStream<DataResult>>()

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

    fun handleFrame(frame: StarfishFrame) {
        if (frame.header.resource != "data" || frame.header.method != "changed") return
        val result = parseResult(frame.payload)
        changes.emit(result)
        keyStreams[result.key]?.emit(result)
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
