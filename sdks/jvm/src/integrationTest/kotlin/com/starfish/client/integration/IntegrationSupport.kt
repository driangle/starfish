package com.starfish.client.integration

import com.starfish.client.AuthConfig
import com.starfish.client.ClientIdentity
import com.starfish.client.ReconnectOptions
import com.starfish.client.StarfishClient
import com.starfish.client.StarfishClientOptions
import org.junit.jupiter.api.Assumptions.assumeTrue
import java.util.concurrent.atomic.AtomicLong

/**
 * Shared setup for integration tests, which run against a live server pointed to
 * by `STARFISH_SERVER_URL`. When the variable is unset the tests are skipped, so
 * `./gradlew integrationTest` is a no-op without a server (mirrors the other SDKs).
 *
 * Clients use `role=test`, `auth=none`, and reconnect disabled; session and
 * namespace names are made unique so a long-lived shared server won't collide.
 */
object IntegrationSupport {
    private val counter = AtomicLong(0)

    fun serverUrl(): String = System.getenv("STARFISH_SERVER_URL").orEmpty()

    /** Skips the test unless a server URL is configured. */
    fun requireServer(): String {
        val url = serverUrl()
        assumeTrue(url.isNotEmpty(), "STARFISH_SERVER_URL not set; skipping integration test")
        return url
    }

    fun uniqueName(prefix: String): String = "$prefix-${System.nanoTime()}-${counter.incrementAndGet()}"

    fun newClient(namespace: String? = null): StarfishClient =
        StarfishClient(
            StarfishClientOptions(
                server = requireServer(),
                namespace = namespace,
                client = ClientIdentity(name = "jvm-test", role = "test"),
                auth = AuthConfig(type = "none"),
                reconnect = ReconnectOptions(enabled = false),
            ),
        )
}
