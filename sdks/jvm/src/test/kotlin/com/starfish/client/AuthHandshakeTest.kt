package com.starfish.client

import com.starfish.client.testing.MockWebSocketTransport
import com.starfish.client.testing.errorResponse
import com.starfish.client.testing.welcomeFor
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

/**
 * Handshake auth tests (spec §3.4): the client sends credentials in
 * `client/hello`, and an auth-required server that rejects the handshake with a
 * welcome-error frame (`resource: "client"`, `payload.status: "error"`) surfaces
 * the `auth.*` code to the caller of `connect()` via [StarfishException.code].
 */
class AuthHandshakeTest {
    @Test
    fun `connect succeeds with a valid token`() =
        runBlocking {
            val mock = MockWebSocketTransport(authRequiredResponder(expectedToken = "s3cret"))
            val client = clientWithAuth(mock, AuthConfig(type = "token", token = "s3cret"))

            client.connect()

            assertEquals("auth-client", client.clientId)
            assertEquals(ConnectionState.CONNECTED, client.connectionState.value)

            // The auth envelope is sent verbatim in the hello (spec §3.4.1).
            val auth = mock.sentWith("client", "hello")!!.payload!!.obj("auth")!!
            assertEquals("token", auth.str("type"))
            assertEquals("s3cret", auth.str("token"))

            client.disconnect()
        }

    @Test
    fun `connect surfaces auth_required when no credentials are sent`() {
        val mock = MockWebSocketTransport(authRequiredResponder(expectedToken = "s3cret"))
        // No `auth` option -> client sends `{ type: "none" }`, which the server rejects.
        val client = clientWithAuth(mock, auth = null)

        val ex = assertFailsWith<StarfishException> { runBlocking { client.connect() } }
        assertEquals(ServerErrorCode.AUTH_REQUIRED, ex.code)
    }

    @Test
    fun `connect surfaces auth_failed when the token is wrong`() {
        val mock = MockWebSocketTransport(authRequiredResponder(expectedToken = "s3cret"))
        val client = clientWithAuth(mock, AuthConfig(type = "token", token = "wrong"))

        val ex = assertFailsWith<StarfishException> { runBlocking { client.connect() } }
        assertEquals(ServerErrorCode.AUTH_FAILED, ex.code)
    }

    private fun clientWithAuth(
        mock: MockWebSocketTransport,
        auth: AuthConfig?,
    ): StarfishClient =
        StarfishClient(
            StarfishClientOptions(
                server = "ws://mock/starfish",
                auth = auth,
                reconnect = ReconnectOptions(enabled = false),
                webSocketFactory = { mock },
            ),
        )

    /**
     * Stands in for an auth-required server (spec §3.4.3): admits the expected
     * token, rejects a missing/`none` credential with `auth.required`, and a
     * non-matching token with `auth.failed`.
     */
    private fun authRequiredResponder(expectedToken: String): (StarfishFrame) -> List<StarfishFrame> =
        { req ->
            if (req.header.resource == "client" && req.header.method == "hello") {
                val auth = req.payload?.obj("auth")
                val type = auth?.str("type")
                val token = auth?.str("token")
                when {
                    type == null || type == "none" || token == null ->
                        listOf(errorResponse(req, ServerErrorCode.AUTH_REQUIRED, "Authentication required."))
                    token != expectedToken ->
                        listOf(errorResponse(req, ServerErrorCode.AUTH_FAILED, "Authentication failed."))
                    else -> listOf(welcomeFor(req, clientId = "auth-client"))
                }
            } else {
                emptyList()
            }
        }
}
