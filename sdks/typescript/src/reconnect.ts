import type { ReconnectOptions } from "./types.js";

const DEFAULTS = {
  enabled: true,
  maxRetries: Infinity,
  baseDelayMs: 1000,
  maxDelayMs: 30_000,
};

export function computeReconnectDelay(attempt: number, options?: ReconnectOptions): number | null {
  const opts = { ...DEFAULTS, ...options };

  if (!opts.enabled || attempt >= opts.maxRetries) return null;

  const delay = Math.min(
    opts.baseDelayMs * Math.pow(2, attempt) + Math.random() * opts.baseDelayMs,
    opts.maxDelayMs,
  );
  // Clamp: a misconfigured negative baseDelayMs/maxDelayMs must never yield a
  // negative setTimeout delay.
  return Math.max(0, delay);
}
