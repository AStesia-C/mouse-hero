/** Mulberry32 + small helpers. Deterministic when seeded. */
export class Rng {
  private s: number;

  constructor(seed = 1) {
    this.s = seed >>> 0 || 1;
  }

  /** [0, 1) */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  float(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  int(min: number, maxInclusive: number): number {
    return min + Math.floor(this.next() * (maxInclusive - min + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(arr: readonly T[]): T {
    if (arr.length === 0) throw new Error("Rng.pick: empty array");
    return arr[Math.floor(this.next() * arr.length)] as T;
  }

  pickW<T>(arr: readonly T[], weight: (v: T) => number): T {
    if (arr.length === 0) throw new Error("Rng.pickW: empty array");
    let sum = 0;
    for (const v of arr) sum += Math.max(0, weight(v));
    if (sum <= 0) return this.pick(arr);
    let t = this.next() * sum;
    for (const v of arr) {
      t -= Math.max(0, weight(v));
      if (t <= 0) return v;
    }
    return arr[arr.length - 1] as T;
  }

  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      const tmp = arr[i] as T;
      arr[i] = arr[j] as T;
      arr[j] = tmp;
    }
    return arr;
  }

  /** Gaussian-ish via Box-Muller, clamped. */
  gaussian(mean = 0, std = 1): number {
    let u = 0;
    let v = 0;
    while (u === 0) u = this.next();
    while (v === 0) v = this.next();
    const n = Math.sqrt(-2 * Math.log(u)) * Math.cos(Math.PI * 2 * v);
    return mean + n * std;
  }

  fork(salt = 0): Rng {
    return new Rng((this.next() * 0xffffffff) ^ (salt >>> 0));
  }
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
