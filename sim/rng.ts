/** Deterministic luck keyed by the event, so every design meets the same customers and faults. */
export class Luck {
  constructor(private seed: number) {}

  u(...key: Array<string | number>): number {
    let h = 2166136261 ^ this.seed;
    const s = key.join('|');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }

  int(lo: number, hi: number, ...key: Array<string | number>): number {
    return lo + Math.floor(this.u(...key) * (hi - lo + 1));
  }

  pick<T>(xs: readonly T[], ...key: Array<string | number>): T {
    return xs[Math.floor(this.u(...key) * xs.length)];
  }

  normal(...key: Array<string | number>): number {
    const a = Math.max(this.u('n1', ...key), 1e-12);
    const b = this.u('n2', ...key);
    return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b);
  }
}
