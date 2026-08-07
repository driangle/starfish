package com.starfish.client

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

/**
 * The Starfish client. A façade that composes the protocol modules over a single
 * [Connection]; every inbound frame is fanned out to each module and to [events].
 *
 * Request/response calls (`connect`, `join`, `subscribe`, `state.set`, `state.get`,
 * `clock.sync`) suspend until their reply; fire-and-forget calls (`publish`,
 * `send`, `broadcast`, `presenceSet`, `unsubscribe`) return immediately.
 */
class StarfishClient(
    options: StarfishClientOptions,
) {
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    private val connection = Connection(options, scope)
    private val session = Session(connection)
    private val topics = Topics(connection, session, scope)
    private val messaging = Messaging(connection, session)
    private val presenceModule = Presence(connection, session)
    private val stateModule = StateModule(connection, session, scope)
    private val poolModule = Pool(connection)
    private val heartbeat = Heartbeat(connection, scope)
    private val eventsModule = Events(scope)

    val clock = Clock(connection, scope)

    // Holds cues carrying execAt until their synced surface time before handing
    // them to the normal dispatch path (§22.3).
    private val scheduledDelivery = ScheduledDelivery(clock) { frame -> dispatchFrameNow(frame) }

    init {
        scope.launch { connection.frames.flow.collect { scheduledDelivery.handle(it) } }
        scope.launch {
            connection.state.flow.collect { state ->
                when (state) {
                    ConnectionState.CONNECTED -> {
                        heartbeat.start()
                        clock.resume()
                        stateModule.resubscribe()
                    }
                    ConnectionState.DISCONNECTED -> {
                        heartbeat.stop()
                        clock.pause()
                        scheduledDelivery.clear()
                        session.clear()
                        presenceModule.clear()
                        poolModule.clear()
                    }
                    else -> heartbeat.stop()
                }
            }
        }
    }

    // --- Connection -----------------------------------------------------------

    val connectionState: StateFlow<ConnectionState> get() = connection.state.flow
    val clientId: String? get() = connection.clientId

    /** The effective Project bound by the server (§3.5), or null before connect. */
    val project: String? get() = connection.project

    /** Connects, optionally declaring [project] to bind at the handshake (§3.5.1). */
    suspend fun connect(project: String? = null): StarfishFrame = connection.connect(project)

    fun disconnect() = connection.disconnect()

    // --- Pool matchmaking -----------------------------------------------------

    val pool: Pool get() = poolModule

    /**
     * Joins a Project and lands in a session in one call: connect + match + join.
     * A policy-less join uses the Project's default policy. Meant for `auto`
     * policies (§7.12).
     */
    suspend fun joinProject(
        project: String,
        options: JoinProjectOptions? = null,
    ): StarfishFrame = joinProject(this, project, options)

    // --- Session --------------------------------------------------------------

    val clients: StateFlow<List<ClientInfo>> get() = session.clients.flow
    val peers: StateFlow<List<ClientInfo>> get() = session.peers.flow

    suspend fun join(
        session: String,
        options: JoinOptions? = null,
    ): StarfishFrame {
        val response = this.session.join(session, options)
        // Presence sync-on-join (§6.5): seed peer presence from the join response
        // so the presence map reflects where everyone already is without waiting
        // for the next presence/updated event.
        presenceModule.seed(this.session.clients.value)
        return response
    }

    fun leave() {
        poolModule.clear()
        session.leave()
    }

    // --- Topics ---------------------------------------------------------------

    suspend fun subscribe(
        topic: String,
        callback: ((StarfishFrame) -> Unit)? = null,
    ): StarfishFrame = topics.subscribe(topic, callback)

    fun unsubscribe(topic: String) = topics.unsubscribe(topic)

    fun publish(
        topic: String,
        payload: JsonElement,
        retain: Boolean = false,
        options: HeaderOptions? = null,
    ) = topics.publish(topic, payload, retain, options)

    fun topic(topic: String): SharedFlow<StarfishFrame> = topics.flow(topic)

    // --- Messaging ------------------------------------------------------------

    fun send(
        to: FrameTarget,
        payload: JsonElement,
        options: HeaderOptions? = null,
    ) = messaging.send(to, payload, options)

    fun send(
        clientId: String,
        payload: JsonElement,
        options: HeaderOptions? = null,
    ) = messaging.send(FrameTarget.Single(clientId), payload, options)

    fun broadcast(
        payload: JsonElement,
        options: HeaderOptions? = null,
    ) = messaging.broadcast(payload, options)

    val messages: SharedFlow<StarfishFrame> get() = messaging.messages.flow

    // --- Presence -------------------------------------------------------------

    val presence: Presence get() = presenceModule
    val presenceStream: StateFlow<Map<String, JsonObject>> get() = presenceModule.presence.flow

    fun presenceSet(payload: JsonElement) = presenceModule.set(payload)

    // --- Shared state ---------------------------------------------------------

    val state: StateModule get() = stateModule

    // --- Events & clock -------------------------------------------------------

    fun events(filter: EventFilter? = null): Flow<StarfishFrame> = eventsModule.flow(filter)

    fun on(callback: (StarfishFrame) -> Unit): Unsubscribe = eventsModule.on(callback)

    fun at(
        serverTime: Long,
        callback: () -> Unit,
    ): Job = clock.at(serverTime, callback)

    private fun dispatchFrameNow(frame: StarfishFrame) {
        eventsModule.dispatch(frame)
        session.handleFrame(frame)
        topics.handleFrame(frame)
        messaging.handleFrame(frame)
        presenceModule.handleFrame(frame)
        stateModule.handleFrame(frame)
        poolModule.handleFrame(frame)
    }
}
