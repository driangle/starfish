import type { ReconnectOptions } from "./types.js";

const DEFAULTS = {
  enabled: true,
  maxRetries: Infinity,
  baseDelay: 1000,
  maxDelay: 30_000,
};

export function computeReconnectDelay(attempt: number, options?: ReconnectOptions): number | null {
  const opts = { ...DEFAULTS, ...options };

  if (!opts.enabled || attempt >= opts.maxRetries) return null;

  const delay = Math.min(
    opts.baseDelay * Math.pow(2, attempt) + Math.random() * opts.baseDelay,
    opts.maxDelay,
  );
  // Clamp: a misconfigured negative baseDelay/maxDelay must never yield a
  // negative setTimeout delay.
  return Math.max(0, delay);
}
