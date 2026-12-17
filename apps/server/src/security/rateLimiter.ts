/**
 * Sliding-window in-memory rate limiter for HTTP endpoints and Socket.IO commands.
 * Protects private rooms from invite-code brute forcing, bid flooding, and AI API abuse.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  public allow(key: string, maxRequests: number, windowMs: number, nowMs = Date.now()): boolean {
    const cutoff = nowMs - windowMs;
    let timestamps = this.buckets.get(key);
    if (!timestamps) {
      timestamps = [nowMs];
      this.buckets.set(key, timestamps);
      return true;
    }

    while (timestamps.length > 0 && timestamps[0]! <= cutoff) {
      timestamps.shift();
    }

    if (timestamps.length >= maxRequests) {
      return false;
    }

    timestamps.push(nowMs);
    if (this.buckets.size > 4000) {
      this.prune(cutoff);
    }
    return true;
  }

  public clearKeyPrefix(prefix: string): void {
    for (const k of this.buckets.keys()) {
      if (k.startsWith(prefix)) {
        this.buckets.delete(k);
      }
    }
  }

  private prune(cutoff: number): void {
    for (const [k, list] of this.buckets.entries()) {
      if (list.length === 0 || list[list.length - 1]! <= cutoff) {
        this.buckets.delete(k);
      }
    }
  }
}
