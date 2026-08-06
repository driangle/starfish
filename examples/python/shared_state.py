# Shared State Example
# --------------------
# Demonstrates: collaborative state with set, get, key_stream, and optimistic concurrency
#
# Run: python shared_state.py
# Requires: Starfish server running at ws://localhost:8080/starfish
#
# Two clients share a counter and a config object, demonstrating
# replace, counter.add, and merge operations with version tracking.

import asyncio
import json
import os

from starfish import StarfishClient, StarfishClientOptions, ClientIdentity, SetOptions

SERVER_URL = os.environ.get("STARFISH_SERVER_URL", "ws://localhost:8080/starfish")


def create_client(name: str) -> StarfishClient:
    return StarfishClient(
        StarfishClientOptions(
            server=SERVER_URL,
            project="starfish-examples",
            client=ClientIdentity(name=name),
        )
    )


async def main():
    client_a = create_client("Client-A")
    client_b = create_client("Client-B")

    await client_a.connect()
    await client_b.connect()
    await client_a.join("shared-state-demo")
    await client_b.join("shared-state-demo")
    print("Both clients joined session.\n")

    # Watch all state changes from Client-B's perspective
    client_b.state.changed.subscribe(
        lambda r: print(
            f"[Client-B] State changed: {r.key} = {json.dumps(r.value)} (v{r.version})"
        )
    )

    await asyncio.sleep(0.2)

    # --- Replace operation: set a value ---
    print("Client-A sets 'config' to { theme: 'dark', fontSize: 14 }")
    r1 = await client_a.state.set(
        SetOptions(
            key="config",
            scope="session",
            op="replace",
            value={"theme": "dark", "fontSize": 14},
        )
    )
    print(f"  Set at version {r1.version}\n")
    await asyncio.sleep(0.3)

    # --- Merge operation: partial update ---
    print("Client-B merges { fontSize: 18 } into 'config'")
    r2 = await client_b.state.set(
        SetOptions(key="config", scope="session", op="merge", value={"fontSize": 18})
    )
    print(f"  Merged at version {r2.version}\n")
    await asyncio.sleep(0.3)

    # --- Get operation: read current value ---
    current = await client_a.state.get("config", "session")
    print(
        f"Client-A reads 'config': {json.dumps(current.value)} (v{current.version})\n"
    )

    # --- Counter operation ---
    print("Client-A initializes 'score' to 0")
    await client_a.state.set(
        SetOptions(key="score", scope="session", op="replace", value=0)
    )
    await asyncio.sleep(0.2)

    print("Client-A increments 'score' by 10")
    await client_a.state.set(
        SetOptions(key="score", scope="session", op="counter.add", value=10)
    )
    await asyncio.sleep(0.2)

    print("Client-B increments 'score' by 5")
    await client_b.state.set(
        SetOptions(key="score", scope="session", op="counter.add", value=5)
    )
    await asyncio.sleep(0.2)

    score = await client_a.state.get("score", "session")
    print(f"\nFinal score: {score.value} (v{score.version})")

    # --- Watch specific key ---
    print("\nClient-A watches 'status' key:")
    client_a.state.key_stream("status").subscribe(
        lambda r: print(f"  status updated to: {json.dumps(r.value)}")
    )

    await client_b.state.set(
        SetOptions(key="status", scope="session", op="replace", value="ready")
    )
    await asyncio.sleep(0.2)
    await client_b.state.set(
        SetOptions(key="status", scope="session", op="replace", value="running")
    )
    await asyncio.sleep(0.2)

    # Clean up
    await client_a.disconnect()
    await client_b.disconnect()
    print("\nDone.")


if __name__ == "__main__":
    asyncio.run(main())
