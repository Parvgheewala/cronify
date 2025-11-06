// scheduler.ts
/**
 * Minimal scheduler helpers.
 * If this file already computes next_run_at / jitter etc., keep that logic.
 * Below are safe utilities you can reuse. No UUID changes needed here,
 * but we expose the same UUID assertion for consistency.
 */

const UUID_RE = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function assertUuid(v: string, name = "id"): string {
  if (typeof v !== "string" || !UUID_RE.test(v)) {
    throw new Error(`${name} must be a valid UUID (got: ${String(v)})`);
  }
  return v;
}

/**
 * Backoff series utilities (ms) for retries.
 */
export const BACKOFF_MS = [500, 1_000, 2_000, 5_000, 10_000];

/**
 * Clamp helper for array index bounds.
 */
export function clamp<T>(arr: T[], idx: number): T {
  return arr[Math.min(Math.max(idx, 0), arr.length - 1)];
}
