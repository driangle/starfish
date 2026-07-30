package com.starfish.client.testing

import com.starfish.client.FrameKind
import com.starfish.client.StarfishClient
import com.starfish.client.StarfishClientOptions
import com.starfish.client.StarfishFrame
import com.starfish.client.StarfishHeader
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Builds a client wired to [mock] as its transport. */
fun clientWith(mock: MockWebSocketTransport): StarfishClient =
    StarfishClient(StarfishClientOptions(server = "ws://mock/starfish", webSocketFactory = { mock }))

/** A responder that answers `client/hello` with a welcome and echoes ok to requests. */
fun defaultResponder(
    clientId: String = "client_test",
    namespace: String = "default",
): (StarfishFrame) -> List<StarfishFrame> =
    { req ->
        when {
            req.header.resource == "client" && req.header.method == "hello" ->
                listOf(welcomeFor(req, clientId, namespace))
            req.header.kind == FrameKind.REQUEST -> listOf(okResponse(req))
            else -> emptyList()
        }
    }

fun welcomeFor(
    hello: StarfishFrame,
    clientId: String = "client_test",
    namespace: String = "default",
    resumed: Boolean = false,
): StarfishFrame =
    StarfishFrame(
        header =
            StarfishHeader(
                id = "srv_welcome",
                resource = "client",
                method = "welcome",
                kind = FrameKind.RESPONSE,
                replyTo = hello.header.id,
            ),
        payload =
            buildJsonObject {
                put("status", "ok")
                put("version", 1)
                put("clientId", clientId)
                put("namespace", namespace)
                put("resumeToken", "rt_test")
                put("heartbeatInterval", 15000)
                put("serverTime", 1_000_000L)
                put("sessionRequired", true)
                if (resumed) put("resumed", true)
            },
    )

/** A generic ok response echoing the request's resource/method, merging [extra] into the payload. */
fun okResponse(
    request: StarfishFrame,
    extra: JsonObject = JsonObject(emptyMap()),
): StarfishFrame =
    StarfishFrame(
        header =
            StarfishHeader(
                id = "srv_${request.header.id}",
                resource = request.header.resource,
                method = request.header.method,
                kind = FrameKind.RESPONSE,
                replyTo = request.header.id,
            ),
        payload =
            buildJsonObject {
                put("status", "ok")
                extra.forEach { (k, v) -> put(k, v) }
            },
    )

fun errorResponse(
    request: StarfishFrame,
    code: String,
    message: String,
    retry: Boolean = false,
): StarfishFrame =
    StarfishFrame(
        header =
            StarfishHeader(
                id = "srv_${request.header.id}",
                resource = request.header.resource,
                method = request.header.method,
                kind = FrameKind.RESPONSE,
                replyTo = request.header.id,
            ),
        payload =
            buildJsonObject {
                put("status", "error")
                put(
                    "error",
                    buildJsonObject {
                        put("code", code)
                        put("message", message)
                        put("resource", request.header.resource)
                        put("retry", retry)
                    },
                )
            },
    )

/** A server-delivered event frame (e.g. topic/message, presence/updated). */
fun event(
    resource: String,
    method: String,
    from: String? = null,
    session: String? = null,
    topic: String? = null,
    payload: JsonObject? = null,
): StarfishFrame =
    StarfishFrame(
        header =
            StarfishHeader(
                id = "evt_1",
                resource = resource,
                method = method,
                kind = FrameKind.EVENT,
                from = from,
                session = session,
                topic = topic,
            ),
        payload = payload,
    )

fun obj(vararg pairs: Pair<String, JsonElement>): JsonObject = JsonObject(pairs.toMap())
