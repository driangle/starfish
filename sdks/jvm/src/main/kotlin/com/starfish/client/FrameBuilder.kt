package com.starfish.client

import kotlinx.serialization.json.JsonObject

/** Builds an outbound request frame, folding in optional per-message header overrides. */
internal fun buildRequest(
    idGen: FrameIdGenerator,
    prefix: String,
    resource: String,
    method: String,
    session: String? = null,
    topic: String? = null,
    to: FrameTarget? = null,
    options: HeaderOptions? = null,
    payload: JsonObject? = null,
    retain: Boolean = false,
): StarfishFrame =
    StarfishFrame(
        header =
            StarfishHeader(
                id = idGen.nextId(prefix),
                resource = resource,
                method = method,
                kind = FrameKind.REQUEST,
                session = session,
                topic = topic,
                to = to,
                delivery = options?.delivery,
                priority = options?.priority,
                ttl = options?.ttl,
                execAt = options?.execAt,
                meta = options?.meta,
                // Omit when false so an ordinary publish carries no retain key.
                retain = if (retain) true else null,
            ),
        payload = payload,
    )
