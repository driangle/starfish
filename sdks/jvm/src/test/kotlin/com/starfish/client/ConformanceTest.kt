package com.starfish.client

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * Conformance round-trip against the shared language-neutral vector corpus at
 * protocol/schema/vectors/. For every vector, decoding its canonical frame and
 * re-encoding it must reproduce the vector's `encoded` wire form (compared as
 * parsed [kotlinx.serialization.json.JsonObject]s, so key order is not
 * significant).
 *
 * This is the frame/envelope guard: it exercises the kotlinx header
 * (de)serialization, the [FrameTarget] string|array union serializer, and
 * null-omission (`explicitNulls = false`) — the places the JVM wire layer can
 * drift from the other SDKs.
 */
class ConformanceTest {
    private val parser = Json { ignoreUnknownKeys = true }

    private fun vectorsDir(): File {
        var dir: File? = File(System.getProperty("user.dir")).absoluteFile
        while (dir != null) {
            val candidate = File(dir, "protocol/schema/vectors")
            if (candidate.isDirectory) return candidate
            dir = dir.parentFile
        }
        error("could not locate protocol/schema/vectors from ${System.getProperty("user.dir")}")
    }

    @Test
    fun `all conformance vectors round-trip`() {
        val dir = vectorsDir()
        val files =
            dir
                .walkTopDown()
                .filter { it.isFile && it.extension == "json" }
                .sorted()
                .toList()
        assertTrue(files.isNotEmpty(), "no vectors found under $dir")

        for (file in files) {
            val vector = parser.parseToJsonElement(file.readText()).jsonObject
            val expected = vector.getValue("encoded").jsonObject
            for (form in listOf("decoded", "encoded")) {
                val src = vector.getValue(form).jsonObject
                val frame = decodeFrame(src.toString())
                val reencoded = parser.parseToJsonElement(encodeFrame(frame)).jsonObject
                assertEquals(expected, reencoded, "${file.name} [$form] round-trip mismatch")
            }
        }
    }
}
