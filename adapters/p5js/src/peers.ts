import type { PeerPresence } from "./types.js";

/** Map the SDK's presence map to the adapter's peer list, excluding self. */
export function toPeers(presenceMap: Map<string, any>, selfId: string | null): PeerPresence[] {
  const peers: PeerPresence[] = [];
  for (const [id, data] of presenceMap) {
    if (id === selfId) continue;
    peers.push({ id, name: data?.name, presence: data ?? {} });
  }
  return peers;
}
