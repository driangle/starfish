package com.starfish.client

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.filter

/** The raw inbound-frame stream, with optional filtering and callback delivery. */
class Events(
    private val scope: CoroutineScope,
) {
    private val stream = EventStream<StarfishFrame>()

    fun dispatch(frame: StarfishFrame) {
        stream.emit(frame)
    }

    fun flow(filter: EventFilter? = null): Flow<StarfishFrame> =
        if (filter == null) stream.flow else stream.flow.filter { it.matches(filter) }

    fun on(callback: (StarfishFrame) -> Unit): Unsubscribe = stream.flow.subscribe(scope, callback)
}

private fun StarfishFrame.matches(filter: EventFilter): Boolean {
    filter.resource?.let { if (header.resource != it) return false }
    filter.method?.let { if (header.method != it) return false }
    filter.topic?.let { if (header.topic != it) return false }
    filter.from?.let { if (header.from != it) return false }
    return true
}
