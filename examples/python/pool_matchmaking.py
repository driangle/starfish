# Pool Matchmaking Example
# ------------------------
# Demonstrates: joining a declared Project by matchmaking policy (provision -> join-by-policy)
#
# Run: python pool_matchmaking.py
# Requires:
#   - A Starfish server started with a management key + management port, e.g.
#       python -m starfish_server --management-key <key> --management-port 8081
#   - The "starfish-matchmaking" Project provisioned with an `auto` policy named
#     "duos" (groupSize 2, default). Run the repo helper:
#       ../../scripts/provision-example-project.sh
#     (see the examples README for details).
#
# Unlike the feature examples (which use the implicit "starfish-examples"
# Project), this example targets the *declared* "starfish-matchmaking" Project.
# Each client calls join_project(policy="duos"): the SDK connects declaring the
# Project, enters the named policy, awaits the server-minted match, and joins the
# session. Two concurrent joins fill the groupSize-2 policy, so both clients land
# in ONE session and then exchange a message over pub/sub.

import asyncio
import os

from starfish import StarfishClient, StarfishClientOptions, ClientIdentity

SERVER_URL = os.environ.get("STARFISH_SERVER_URL", "ws://localhost:8080/starfish")


def create_client(name: str) -> StarfishClient:
    return StarfishClient(
        StarfishClientOptions(
            server=SERVER_URL,
            project="starfish-matchmaking",
            client=ClientIdentity(name=name),
        )
    )


async def main():
    client_a = create_client("clientA")
    client_b = create_client("clientB")

    # Join the declared Project by policy. Each call connects (declaring
    # "starfish-matchmaking"), enters the "duos" policy, awaits the match, and
    # joins the minted session. Run concurrently so the second client entering
    # triggers the match for the groupSize-2 policy.
    print("Both clients joining project 'starfish-matchmaking' via policy 'duos'...")
    join_a, join_b = await asyncio.gather(
        client_a.join_project("starfish-matchmaking", policy="duos"),
        client_b.join_project("starfish-matchmaking", policy="duos"),
    )
    print(f"clientA joined session: {join_a.header.session}")
    print(f"clientB joined session: {join_b.header.session}")
    print("Both clients matched into the same session.")

    # Set up clientB to receive a message
    await client_b.subscribe("greetings")
    received: asyncio.Future[None] = asyncio.get_event_loop().create_future()

    client_b.topic_stream("greetings").subscribe(
        lambda frame: (
            print(f"clientB received: {frame.payload}"),
            received.set_result(None) if not received.done() else None,
        )
    )

    await asyncio.sleep(0.2)

    # clientA sends a ping
    print('clientA publishing ping on "greetings" topic...')
    await client_a.publish("greetings", {"message": "ping"})

    await received

    # Clean up
    await client_a.disconnect()
    await client_b.disconnect()
    print("Done.")


if __name__ == "__main__":
    asyncio.run(main())
