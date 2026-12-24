type Tries = { n: number; until: number; last: number };

const LONGEST = 15 * 60_000;
/** Without a mistake for this long, the count starts again: a typing error each week must not end up blocking a computer. */
const FORGET = 60 * 60_000;

/**
 * Slows down password guessing. After `free` wrong tries, each new one doubles the wait (30 s, 1 min, 2 min… 15 min).
 * Kept per account and per computer: one does not protect against trying one password on every account.
 *
 * A try is counted before the password is checked, and taken back if it was right: otherwise a thousand tries sent
 * at the same moment would all pass before the first one is known to be wrong.
 */
export class LoginGuard {
  private readonly tries = new Map<string, Tries>();
  private readonly free: number;
  constructor(free: number) {
    this.free = free;
  }

  /** Seconds left before the next try. */
  wait(key: string): number {
    const t = this.tries.get(key.toLowerCase());
    return t ? Math.max(0, Math.ceil((t.until - Date.now()) / 1000)) : 0;
  }

  count(key: string): void {
    const k = key.toLowerCase();
    const at = Date.now();
    const known = this.tries.get(k);
    const n = known && at - known.last < FORGET ? known.n + 1 : 1;
    const pause = n < this.free ? 0 : Math.min(LONGEST, 30_000 * 2 ** (n - this.free));
    this.tries.delete(k); // the most recent ones last
    this.tries.set(k, { n, until: at + pause, last: at });
    // Bounded memory: forgets the oldest ones that are not waiting.
    if (this.tries.size > 10_000)
      for (const [old, t] of this.tries) {
        if (t.until <= at) this.tries.delete(old);
        if (this.tries.size <= 9000) break;
      }
  }

  /** The try was right: it does not count. The earlier mistakes still do. */
  takeBack(key: string): void {
    const t = this.tries.get(key.toLowerCase());
    if (t) Object.assign(t, { n: t.n - 1, until: 0 });
  }

  forget(key: string): void {
    this.tries.delete(key.toLowerCase());
  }
}
