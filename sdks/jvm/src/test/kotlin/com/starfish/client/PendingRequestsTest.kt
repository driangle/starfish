package com.starfish.client

import com.starfish.client.testing.errorResponse
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class PendingRequestsTest {
    private fun response(replyTo: String) =
        StarfishFrame(
            header = StarfishHeader(id = "s", resource = "session", method = "join", kind = FrameKind.RESPONSE, replyTo = replyTo),
            payload = buildJsonObject { put("status", "ok") },
        )

    @Test
    fun `resolves a request by replyTo`() =
        runBlocking {
            val pending = PendingRequests()
            val deferred = pending.register("req_1")
            assertTrue(pending.resolve(response("req_1")))
            assertEquals("s", pending.await("req_1", deferred, 1000).header.id)
        }

    @Test
    fun `error status surfaces as an exception`() =
        runBlocking {
            val pending = PendingRequests()
            val request = StarfishFrame(StarfishHeader(id = "req_2", resource = "state", method = "set", kind = FrameKind.REQUEST))
            val deferred = pending.register("req_2")
            pending.resolve(errorResponse(request, "state.conflict", "version mismatch", retry = true))
            val ex = assertFailsWith<StarfishException> { pending.await("req_2", deferred, 1000) }
            assertEquals("state.conflict", ex.code)
            assertEquals(true, ex.retry)
        }

    @Test
    fun `await times out when no response arrives`() =
        runBlocking {
            val pending = PendingRequests()
            val deferred = pending.register("req_3")
            val ex = assertFailsWith<StarfishException> { pending.await("req_3", deferred, 50) }
            assertEquals(ErrorCode.REQUEST_TIMEOUT.name, ex.code)
        }

    @Test
    fun `rejectAll fails in-flight requests`() =
        runBlocking {
            val pending = PendingRequests()
            val deferred = pending.register("req_4")
            pending.rejectAll(StarfishException(ErrorCode.DISCONNECTED, "lost"))
            assertFailsWith<StarfishException> { pending.await("req_4", deferred, 1000) }
        }

    @Test
    fun `unmatched frame is not consumed`() {
        val event = StarfishFrame(StarfishHeader(id = "e", resource = "topic", method = "message", kind = FrameKind.EVENT))
        assertFalse(PendingRequests().resolve(event))
    }
}
