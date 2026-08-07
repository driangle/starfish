package com.starfish.client

import kotlinx.coroutines.flow.StateFlow

/**
 * Tracks the members of the currently-entered pool as a reactive list, keeping
 * membership bookkeeping out of the [Pool] protocol orchestration.
 */
internal class PoolRoster {
    private val members = LinkedHashMap<String, PoolMember>()
    private val observable = Observable<List<PoolMember>>(emptyList())

    /** Read-only view of the current pool's members. */
    val flow: StateFlow<List<PoolMember>> get() = observable.flow

    fun add(member: PoolMember) {
        members[member.id] = member
        publish()
    }

    fun addAll(list: List<PoolMember>) {
        list.forEach { members[it.id] = it }
        publish()
    }

    fun remove(id: String) {
        members.remove(id)
        publish()
    }

    fun clear() {
        members.clear()
        observable.value = emptyList()
    }

    private fun publish() {
        observable.value = members.values.toList()
    }
}
