package com.starfish.client

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.serialization.json.JsonElement
import java.util.concurrent.ConcurrentHashMap

/** Topic pub/sub (§8). Publishing and receiving both go over the WebSocket. */
class Topics(
    private val connection: Connection,
    private val session: Session,
    private val scope: CoroutineScope,
) {
    private val topicStreams = ConcurrentHashMap<String, EventStream<StarfishFrame>>()
    private val subscriptions = ConcurrentHashMap.newKeySet<String>()
    private val topicCallbacks = ConcurrentHashMap<String, MutableList<Unsubscribe>>()

    suspend fun subscribe(
        topic: String,
        callback: ((StarfishFrame) -> Unit)? = null,
    ): StarfishFrame {
        validateTopicName(topic)
        val sessionName = session.require()
        val frame = buildRequest(connection.idGen, "sub", "topic", "subscribe", session = sessionName, topic = topic)
        val response = connection.sendAndWait(frame)
        subscriptions.add(topic)
        if (callback != null) {
            val unsub = stream(topic).flow.subscribe(scope, callback)
            topicCallbacks.getOrPut(topic) { mutableListOf() }.add(unsub)
        }
        return response
    }

    fun unsubscribe(topic: String) {
        val sessionName = session.require()
        val frame = buildRequest(connection.idGen, "unsub", "topic", "unsubscribe", session = sessionName, topic = topic)
        connection.send(frame)
        subscriptions.remove(topic)
        topicCallbacks.remove(topic)?.forEach { it() }
    }

    fun publish(
        topic: String,
        payload: JsonElement,
        options: HeaderOptions? = null,
    ) {
        validateTopicName(topic)
        val sessionName = session.require()
        val frame =
            buildRequest(
                connection.idGen,
                "pub",
                "topic",
                "publish",
                session = sessionName,
                topic = topic,
                options = options,
                payload = payloadObject(payload),
            )
        connection.send(frame)
    }

    fun stream(topic: String): EventStream<StarfishFrame> = topicStreams.getOrPut(topic) { EventStream() }

    fun flow(topic: String): SharedFlow<StarfishFrame> = stream(topic).flow

    fun handleFrame(frame: StarfishFrame) {
        if (frame.header.resource != "topic") return
        if (frame.header.method == "message") {
            val topic = frame.header.topic ?: return
            topicStreams[topic]?.emit(frame)
        }
    }
}
