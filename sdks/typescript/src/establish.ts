import { StarfishError, type StarfishFrame, type WebSocketLike } from "./types.js";

export interface EstablishParams {
  ws: WebSocketLike;
  /** How long the socket has to open and finish the handshake before giving up. */
  timeoutMs: number;
  /** Runs on `onopen`; resolves with the welcome frame once the handshake succeeds. */
  handshake: () => Promise<StarfishFrame>;
  /** Live-connection message handler; stays attached only after a successful open. */
  onMessage: (ev: any) => void;
  /** Live-connection close handler; stays attached only after a successful open. */
  onClose: () => void;
}

/**
 * Drives a freshly created socket through the establishment race: whichever of
 * open+handshake, error, or timeout settles first wins. On any failure the
 * socket's handlers are detached and it is closed, so an orphaned socket can no
 * longer mutate shared state. On success the live `onMessage`/`onClose` handlers
 * remain attached for the rest of the connection's life.
 */
export function establishConnection(params: EstablishParams): Promise<StarfishFrame> {
  const { ws, timeoutMs, handshake, onMessage, onClose } = params;

  return new Promise<StarfishFrame>((resolve, reject) => {
    let settled = false;

    const detach = () => {
      ws.onopen = null;
      ws.onclose = null;
      ws.onmessage = null;
      ws.onerror = null;
    };

    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      detach();
      try {
        ws.close(1000, "connect aborted");
      } catch {
        // ignore — closing a not-yet-open socket can throw in some runtimes
      }
      reject(err);
    };

    const succeed = (frame: StarfishFrame) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(frame);
    };

    const timer = setTimeout(() => {
      fail(
        new StarfishError(
          "CONNECTION_TIMEOUT",
          `Connection establishment timed out after ${timeoutMs}ms`,
        ),
      );
    }, timeoutMs);

    ws.onopen = () => {
      handshake().then(succeed).catch(fail);
    };
    ws.onerror = () => {
      fail(new StarfishError("CONNECTION_FAILED", "WebSocket connection failed"));
    };
    ws.onclose = onClose;
    ws.onmessage = onMessage;
  });
}
