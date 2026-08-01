import XCTest

import StarfishClient

final class MessagingIntegrationTests: XCTestCase {
    private let isDirectMessage: @Sendable (StarfishFrame) -> Bool = {
        $0.header.resource == "message" && $0.header.method == "message"
    }
    private let isBroadcast: @Sendable (StarfishFrame) -> Bool = {
        $0.header.resource == "session" && $0.header.method == "broadcast"
    }

    /// Connects two clients into a fresh session and returns them with a cleanup.
    private func connectedPair(_ url: URL, _ prefix: String) async throws -> (StarfishClient, StarfishClient) {
        let c1 = Integration.makeClient(url: url, name: "sender")
        let c2 = Integration.makeClient(url: url, name: "receiver")
        _ = try await c1.connect()
        _ = try await c2.connect()
        let session = Integration.uniqueSession(prefix)
        _ = try await c1.join(session: session, options: JoinOptions(create: true))
        _ = try await c2.join(session: session, options: JoinOptions(create: true))
        return (c1, c2)
    }

    func testDirectMessageDelivered() async throws {
        let url = try Integration.serverURL()
        let (sender, receiver) = try await connectedPair(url, "messaging")
        defer { sender.disconnect(); receiver.disconnect() }

        guard let target = receiver.clientId else { return XCTFail("receiver has no client ID") }

        let waiter = listen(on: receiver, where: isDirectMessage)
        try sender.messaging.send(to: target, payload: AnyCodable(["gesture": "wave"]))

        let frame = await waiter.value()
        XCTAssertNotNil(frame, "timed out waiting for direct message")
        // The payload is the raw application object -- not wrapped in a `data` envelope.
        XCTAssertEqual(frame?.payloadString("gesture"), "wave")
        XCTAssertEqual(frame?.header.from, sender.clientId)
    }

    func testDirectMessageToMultipleRecipients() async throws {
        let url = try Integration.serverURL()
        let sender = Integration.makeClient(url: url, name: "sender")
        let recv1 = Integration.makeClient(url: url, name: "recv1")
        let recv2 = Integration.makeClient(url: url, name: "recv2")
        _ = try await sender.connect()
        _ = try await recv1.connect()
        _ = try await recv2.connect()
        defer { sender.disconnect(); recv1.disconnect(); recv2.disconnect() }

        let session = Integration.uniqueSession("multi")
        _ = try await sender.join(session: session, options: JoinOptions(create: true))
        _ = try await recv1.join(session: session, options: JoinOptions(create: true))
        _ = try await recv2.join(session: session, options: JoinOptions(create: true))

        guard let id1 = recv1.clientId, let id2 = recv2.clientId else {
            return XCTFail("receivers missing client IDs")
        }

        let w1 = listen(on: recv1, where: isDirectMessage)
        let w2 = listen(on: recv2, where: isDirectMessage)
        try sender.messaging.send(to: .multiple([id1, id2]), payload: AnyCodable(["command": "stop"]))

        let m1 = await w1.value()
        let m2 = await w2.value()
        XCTAssertEqual(m1?.payloadString("command"), "stop")
        XCTAssertEqual(m2?.payloadString("command"), "stop")
    }

    func testBroadcastDelivered() async throws {
        let url = try Integration.serverURL()
        let (broadcaster, listener) = try await connectedPair(url, "broadcast")
        defer { broadcaster.disconnect(); listener.disconnect() }

        let waiter = listen(on: listener, where: isBroadcast)
        try broadcaster.messaging.broadcast(payload: AnyCodable(["alert": "go"]))

        let frame = await waiter.value()
        XCTAssertNotNil(frame, "timed out waiting for broadcast")
        XCTAssertEqual(frame?.payloadString("alert"), "go")
        XCTAssertEqual(frame?.header.from, broadcaster.clientId)
    }

    func testBroadcastIncludeSelfDeliversToSender() async throws {
        let url = try Integration.serverURL()
        let client = Integration.makeClient(url: url, name: "self-bcast")
        _ = try await client.connect()
        defer { client.disconnect() }
        _ = try await client.join(session: Integration.uniqueSession("self"), options: JoinOptions(create: true))

        let waiter = listen(on: client, where: isBroadcast)
        try client.messaging.broadcast(
            payload: AnyCodable(["echo": true]),
            options: HeaderOptions(delivery: DeliveryOptions(includeSelf: true))
        )

        let frame = await waiter.value()
        XCTAssertNotNil(frame, "sender should receive its own broadcast with includeSelf")
        XCTAssertEqual(frame?.payload?["echo"]?.value as? Bool, true)
    }
}
