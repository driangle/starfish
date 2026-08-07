"""Integration tests: topic pub/sub."""

from __future__ import annotations

import asyncio

import pytest

from starfish import JoinOptions, StarfishClient, StarfishFrame

from .conftest import create_client, unique_session


@pytest.mark.asyncio
class TestTopics:
    async def test_subscribe_returns_confirmation(self, clients: list[StarfishClient]):
        session = unique_session()
        client = create_client("subscriber")
        clients.append(client)
        await client.connect()
        await client.join(session, JoinOptions(create=True))

        response = await client.subscribe("lights")

        assert response.header.resource == "topic"
        assert response.header.method == "subscribe"
        assert response.header.kind == "response"

    async def test_topic_stream_receives_published_messages(self, clients: list[StarfishClient]):
        session = unique_session()

        subscriber = create_client("subscriber")
        clients.append(subscriber)
        await subscriber.connect()
        await subscriber.join(session, JoinOptions(create=True))
        await subscriber.subscribe("lights")

        publisher = create_client("publisher")
        clients.append(publisher)
        await publisher.connect()
        await publisher.join(session, JoinOptions(create=True))

        received: asyncio.Future[StarfishFrame] = asyncio.get_event_loop().create_future()
        subscriber.topic_stream("lights").subscribe(
            lambda f: received.set_result(f) if not received.done() else None
        )

        await publisher.publish("lights", {"cue": "blackout"})

        message = await asyncio.wait_for(received, timeout=5.0)
        assert message.header.topic == "lights"
        assert message.payload == {"cue": "blackout"}
        assert message.header.from_ == publisher.client_id

    async def test_subscribe_with_callback(self, clients: list[StarfishClient]):
        session = unique_session()

        subscriber = create_client("subscriber")
        clients.append(subscriber)
        await subscriber.connect()
        await subscriber.join(session, JoinOptions(create=True))

        received: asyncio.Future[StarfishFrame] = asyncio.get_event_loop().create_future()
        await subscriber.subscribe(
            "events", lambda f: received.set_result(f) if not received.done() else None
        )

        publisher = create_client("publisher")
        clients.append(publisher)
        await publisher.connect()
        await publisher.join(session, JoinOptions(create=True))

        await publisher.publish("events", {"action": "fire"})

        message = await asyncio.wait_for(received, timeout=5.0)
        assert message.payload == {"action": "fire"}

    async def test_unsubscribe_stops_delivery(self, clients: list[StarfishClient]):
        session = unique_session()

        subscriber = create_client("subscriber")
        clients.append(subscriber)
        await subscriber.connect()
        await subscriber.join(session, JoinOptions(create=True))
        await subscriber.subscribe("lights")
        await subscriber.unsubscribe("lights")

        publisher = create_client("publisher")
        clients.append(publisher)
        await publisher.connect()
        await publisher.join(session, JoinOptions(create=True))

        messages: list[StarfishFrame] = []
        subscriber.topic_stream("lights").subscribe(lambda f: messages.append(f))

        await publisher.publish("lights", {"cue": "go"})

        await asyncio.sleep(0.5)
        assert len(messages) == 0

    async def test_multiple_subscribers_receive_message(self, clients: list[StarfishClient]):
        session = unique_session()

        sub1 = create_client("sub1")
        clients.append(sub1)
        await sub1.connect()
        await sub1.join(session, JoinOptions(create=True))
        await sub1.subscribe("events")

        sub2 = create_client("sub2")
        clients.append(sub2)
        await sub2.connect()
        await sub2.join(session, JoinOptions(create=True))
        await sub2.subscribe("events")

        publisher = create_client("publisher")
        clients.append(publisher)
        await publisher.connect()
        await publisher.join(session, JoinOptions(create=True))

        f1: asyncio.Future[StarfishFrame] = asyncio.get_event_loop().create_future()
        f2: asyncio.Future[StarfishFrame] = asyncio.get_event_loop().create_future()
        sub1.topic_stream("events").subscribe(lambda f: f1.set_result(f) if not f1.done() else None)
        sub2.topic_stream("events").subscribe(lambda f: f2.set_result(f) if not f2.done() else None)

        await publisher.publish("events", {"action": "go"})

        msg1, msg2 = await asyncio.wait_for(asyncio.gather(f1, f2), timeout=5.0)
        assert msg1.payload == {"action": "go"}
        assert msg2.payload == {"action": "go"}

    async def test_topic_peers_map(self, clients: list[StarfishClient]):
        session = unique_session()

        peer1 = create_client("peer1")
        clients.append(peer1)
        await peer1.connect()
        await peer1.join(session, JoinOptions(create=True))

        # Collect every topic.peers event peer1 receives.
        peers_frames: list[StarfishFrame] = []
        peer1.on(
            lambda f: (
                peers_frames.append(f)
                if f.header.resource == "topic" and f.header.method == "peers"
                else None
            )
        )

        def latest_subscribers() -> set[str]:
            return set(peers_frames[-1].payload.get("subscribers", [])) if peers_frames else set()

        async def wait_until(predicate, timeout: float = 3.0, interval: float = 0.05) -> bool:
            elapsed = 0.0
            while elapsed < timeout:
                if predicate():
                    return True
                await asyncio.sleep(interval)
                elapsed += interval
            return False

        await peer1.subscribe("music")

        # After subscribing, peer1 appears in its own topic.peers map.
        assert await wait_until(lambda: peer1.client_id in latest_subscribers())

        peer2 = create_client("peer2")
        clients.append(peer2)
        await peer2.connect()
        await peer2.join(session, JoinOptions(create=True))
        await peer2.subscribe("music")

        # Both subscribers appear once peer2 joins the topic.
        assert await wait_until(lambda: {peer1.client_id, peer2.client_id} <= latest_subscribers())

        latest = peers_frames[-1]
        assert latest.header.topic == "music"
        assert peer1.client_id in latest.payload["subscribers"]
        assert peer2.client_id in latest.payload["subscribers"]
