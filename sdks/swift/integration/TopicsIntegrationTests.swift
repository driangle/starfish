import XCTest

import StarfishClient

final class TopicsIntegrationTests: XCTestCase {
    func testTopicPubSub() async throws {
        let url = try Integration.serverURL()
        let publisher = Integration.makeClient(url: url, name: "publisher")
        let subscriber = Integration.makeClient(url: url, name: "subscriber")
        _ = try await publisher.connect()
        _ = try await subscriber.connect()
        defer { publisher.disconnect(); subscriber.disconnect() }

        let session = Integration.uniqueSession("pubsub")
        _ = try await publisher.join(session: session, options: JoinOptions(create: true))
        _ = try await subscriber.join(session: session, options: JoinOptions(create: true))

        let topic = "test-topic"
        _ = try await subscriber.topics.subscribe(topic: topic)

        let waiter = listen(on: subscriber) {
            $0.header.resource == "topic" && $0.header.method == "message" && $0.header.topic == topic
        }

        // Give the subscription time to propagate before publishing.
        try await Task.sleep(nanoseconds: 100_000_000)
        try publisher.topics.publish(topic: topic, payload: AnyCodable(["hello": "world"]))

        let frame = await waiter.value()
        XCTAssertNotNil(frame, "timed out waiting for topic message")
        // Topic payload is the raw object -- not wrapped in a `data` envelope.
        XCTAssertEqual(frame?.payloadString("hello"), "world")
    }
}
