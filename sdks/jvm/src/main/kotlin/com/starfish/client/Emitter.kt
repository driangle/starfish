package com.starfish.client

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** Cancels a callback subscription. Idempotent. */
typealias Unsubscribe = () -> Unit

/** A stateful, always-current observable value (maps to a hot [StateFlow]). */
class Observable<T>(
    initial: T,
) {
    private val state = MutableStateFlow(initial)
    val flow: StateFlow<T> get() = state.asStateFlow()

    var value: T
        get() = state.value
        set(newValue) {
            state.value = newValue
        }
}

/** A stateless multicast event stream (maps to a hot [SharedFlow]). */
class EventStream<T> {
    private val shared = MutableSharedFlow<T>(extraBufferCapacity = 256)
    val flow: SharedFlow<T> get() = shared.asSharedFlow()

    fun emit(value: T) {
        shared.tryEmit(value)
    }
}

/**
 * Bridges a [Flow] to a callback, returning an [Unsubscribe] that stops delivery.
 * Used by the callback-style APIs (`on`, `subscribe(topic, callback)`).
 */
internal fun <T> Flow<T>.subscribe(
    scope: CoroutineScope,
    callback: (T) -> Unit,
): Unsubscribe {
    val job = scope.launch { collect { callback(it) } }
    return { job.cancel() }
}
