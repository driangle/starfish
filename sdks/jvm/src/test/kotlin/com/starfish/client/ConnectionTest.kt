package com.starfish.client

import com.starfish.client.testing.MockWebSocketTransport
import com.starfish.client.testing.clientWith
import com.starfish.client.testing.defaultResponder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class ConnectionTest {
    @Test
    fun `handshake sends hello and applies welcome`() =
        runBlocking {
            val mock = MockWebSocketTransport(defaultResponder(clientId = "client_x", project = "proj-1"))
            val client = clientWith(mock)

            client.connect()

            assertEquals("client_x", client.clientId)
            assertEquals("proj-1", client.project)
            assertEquals(ConnectionState.CONNECTED, client.connectionState.value)

            val hello = mock.sentWith("client", "hello")!!
            assertEquals(1, hello.header.v)
            assertEquals(FrameKind.REQUEST, hello.header.kind)

            client.disconnect()
            assertEquals(ConnectionState.DISCONNECTED, client.connectionState.value)
        }

    @Test
    fun `sending before connect throws NOT_CONNECTED`() {
        val scope = CoroutineScope(SupervisorJob())
        val connection = Connection(StarfishClientOptions(server = "ws://x"), scope)
        val frame = buildRequest(connection.idGen, "x", "topic", "publish", session = "room", topic = "t")
        val ex = assertFailsWith<StarfishException> { connection.send(frame) }
        assertEquals(ErrorCode.NOT_CONNECTED.name, ex.code)
    }
}
