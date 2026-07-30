package com.starfish.client.testing

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout

/** Suspends until [flow] emits a value matching [predicate], or fails after [timeoutMs]. */
suspend fun <T> awaitValue(
    flow: StateFlow<T>,
    timeoutMs: Long = 1000,
    predicate: (T) -> Boolean,
): T = withTimeout(timeoutMs) { flow.first(predicate) }

/**
 * Starts collecting [flow] and returns a handle whose [FirstValue.await] yields the
 * next emission. Collection begins before this returns, so an injection made after
 * the call is not missed (needed for replay-0 [kotlinx.coroutines.flow.SharedFlow]s).
 */
suspend fun <T> CoroutineScope.collectFirst(flow: Flow<T>): FirstValue<T> {
    val deferred = CompletableDeferred<T>()
    val job = launch { flow.collect { if (!deferred.isCompleted) deferred.complete(it) } }
    delay(50)
    return FirstValue(deferred, job)
}

class FirstValue<T>(
    private val deferred: CompletableDeferred<T>,
    private val job: kotlinx.coroutines.Job,
) {
    suspend fun await(timeoutMs: Long = 1000): T =
        try {
            withTimeout(timeoutMs) { deferred.await() }
        } finally {
            job.cancel()
        }
}
