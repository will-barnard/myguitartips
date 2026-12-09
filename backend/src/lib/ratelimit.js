// In-memory fixed-window limiter. One process serves the API, so memory is
// enough; a restart forgetting counts is acceptable for login throttling.
import { tooMany } from './errors.js';

const buckets = new Map();

export function limit(key, { max, windowMs }) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs };
    buckets.set(key, b);
  }
  b.count += 1;
  if (b.count > max) {
    const mins = Math.ceil((b.resetAt - now) / 60000);
    throw tooMany(`Too many attempts — try again in ${mins} minute${mins === 1 ? '' : 's'}`);
  }
}

// Keep the map from growing forever.
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
}, 10 * 60_000).unref();
