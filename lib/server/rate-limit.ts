import "server-only";

// ---------------------------------------------------------------------------
// Best-effort, in-memory, fixed-window rate limiter.
//
// This slows down accidental floods and simple scripts. It is NOT a complete
// abuse defence: counters live in this process only (not shared between
// instances), and the per-client key comes from proxy headers that are only
// trustworthy behind a proxy you control. Before taking real cash-on-delivery
// orders, add proper protection (for example phone/OTP verification, a
// CAPTCHA, or a shared rate-limit store).
// ---------------------------------------------------------------------------

type Bucket = { count: number; resetAt: number };

const MAX_TRACKED_KEYS = 10_000;

const globalForLimits = globalThis as typeof globalThis & {
  __stillFormRateLimits?: Map<string, Bucket>;
};

function buckets(): Map<string, Bucket> {
  globalForLimits.__stillFormRateLimits ??= new Map();
  return globalForLimits.__stillFormRateLimits;
}

export type RateLimitResult = {
  allowed: boolean;
  /** Seconds until the caller may try again (0 when allowed). */
  retryAfterSeconds: number;
};

/**
 * Count one request against `key`. At most `limit` requests are allowed per
 * `windowMs`.
 */
export function consumeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
): RateLimitResult {
  const all = buckets();

  if (all.size >= MAX_TRACKED_KEYS) {
    for (const [existingKey, bucket] of all) {
      if (bucket.resetAt <= now) all.delete(existingKey);
    }
    // Still full of live windows: start over rather than grow without bound.
    if (all.size >= MAX_TRACKED_KEYS) all.clear();
  }

  const bucket = all.get(key);
  if (!bucket || bucket.resetAt <= now) {
    all.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (bucket.count >= limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }

  bucket.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

/** Test helper: forget all counters. */
export function resetRateLimits(): void {
  buckets().clear();
}
