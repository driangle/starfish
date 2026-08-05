package com.starfish.client

import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SerializationTest {
    @Test
    fun `header omits null optional fields`() {
        val frame =
            StarfishFrame(
                header = StarfishHeader(id = "1", resource = "topic", method = "publish", kind = FrameKind.REQUEST),
            )
        val json = encodeFrame(frame)
        assertTrue("\"id\":\"1\"" in json)
        assertTrue("replyTo" !in json)
        assertTrue("session" !in json)
        assertTrue("payload" !in json)
    }

    @Test
    fun `frame kind serializes lowercase`() {
        val json = StarfishJson.encodeToString(FrameKind.EVENT)
        assertEquals("\"event\"", json)
    }

    @Test
    fun `single target serializes as a string, multiple as an array`() {
        val single = StarfishJson.encodeToString(FrameTarget.serializer(), FrameTarget.Single("a"))
        assertEquals("\"a\"", single)
        val multiple =
            StarfishJson.encodeToString(FrameTarget.serializer(), FrameTarget.Multiple(listOf("a", "b")))
        assertEquals("[\"a\",\"b\"]", multiple)
    }

    @Test
    fun `to header round-trips both forms`() {
        val header =
            StarfishHeader(
                id = "1",
                resource = "message",
                method = "send",
                kind = FrameKind.REQUEST,
                to = FrameTarget.Multiple(listOf("x", "y")),
            )
        val decoded = decodeFrame(encodeFrame(StarfishFrame(header)))
        assertEquals(FrameTarget.Multiple(listOf("x", "y")), decoded.header.to)
    }

    @Test
    fun `state ops use dotted wire values`() {
        assertEquals("\"set.add\"", StarfishJson.encodeToString(StateOp.SET_ADD))
        assertEquals("\"counter.add\"", StarfishJson.encodeToString(StateOp.COUNTER_ADD))
    }

    @Test
    fun `unknown server fields are ignored on decode`() {
        val text =
            """{"header":{"id":"1","resource":"topic","method":"message","kind":"event","futureField":true},""" +
                """"payload":{"text":"hi"}}"""
        val frame = decodeFrame(text)
        assertEquals("message", frame.header.method)
        assertEquals(
            "hi",
            frame.payload
                ?.get("text")
                ?.jsonPrimitive
                ?.content,
        )
    }

    @Test
    fun `delivered topic message carries rewritten method and server from`() {
        // The server rewrites topic/publish -> topic/message (event), adds `from`,
        // preserves the original id and payload. Verify the SDK decodes that shape.
        val delivered =
            """{"header":{"id":"msg_1","resource":"topic","method":"message","kind":"event","from":"client_a","topic":"chat","session":"room"},"payload":{"text":"hey"}}"""
        val frame = decodeFrame(delivered)
        assertEquals(FrameKind.EVENT, frame.header.kind)
        assertEquals("message", frame.header.method)
        assertEquals("client_a", frame.header.from)
        assertEquals("msg_1", frame.header.id)
    }

    @Test
    fun `payloadObject wraps scalars under data`() {
        val wrapped = payloadObject(JsonPrimitive("hello"))
        assertEquals("hello", wrapped["data"]?.jsonPrimitive?.content)
        val passthrough = payloadObject(buildJsonObject { put("k", "v") })
        assertEquals("v", passthrough["k"]?.jsonPrimitive?.content)
    }

    @Test
    fun `initial hello payload declares identity and version`() {
        val payload =
            buildHelloPayload(
                StarfishClientOptions(server = "ws://x", namespace = "ns", client = ClientIdentity(name = "app", role = "user")),
                resumeToken = null,
            )
        assertEquals(1, (payload["versions"] as JsonArray).first().jsonPrimitive.int())
        assertEquals("ns", payload["namespace"]?.jsonPrimitive?.content)
        assertNull(payload["resumeToken"])
    }

    @Test
    fun `resume hello carries only the token`() {
        val payload = buildHelloPayload(StarfishClientOptions(server = "ws://x", namespace = "ns"), resumeToken = "rt_9")
        assertEquals("rt_9", payload["resumeToken"]?.jsonPrimitive?.content)
        assertNull(payload["client"])
        assertNull(payload["namespace"])
    }
}

private fun JsonPrimitive.int(): Int = content.toInt()
