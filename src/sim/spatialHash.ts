/** Uniform grid spatial hash for neighbor queries. */
export class SpatialHash {
  cell: number;
  private inv: number;
  private buckets = new Map<number, number[]>();
  private xs: Float32Array;
  private ys: Float32Array;

  constructor(cellSize = 48, capacity = 1024) {
    this.cell = cellSize;
    this.inv = 1 / cellSize;
    this.xs = new Float32Array(capacity);
    this.ys = new Float32Array(capacity);
  }

  clear(): void {
    for (const list of this.buckets.values()) list.length = 0;
  }

  ensure(n: number): void {
    if (n <= this.xs.length) return;
    let cap = this.xs.length;
    while (cap < n) cap *= 2;
    const xs = new Float32Array(cap);
    const ys = new Float32Array(cap);
    xs.set(this.xs);
    ys.set(this.ys);
    this.xs = xs;
    this.ys = ys;
  }

  insert(id: number, x: number, y: number): void {
    this.ensure(id + 1);
    this.xs[id] = x;
    this.ys[id] = y;
    const key = this.key(x, y);
    let list = this.buckets.get(key);
    if (!list) {
      list = [];
      this.buckets.set(key, list);
    }
    list.push(id);
  }

  /** Collect neighbors within radius into `out`, return count. Skips `self`. */
  query(x: number, y: number, radius: number, self: number, out: number[]): number {
    const r2 = radius * radius;
    const c0 = Math.floor((x - radius) * this.inv);
    const c1 = Math.floor((x + radius) * this.inv);
    const r0 = Math.floor((y - radius) * this.inv);
    const r1 = Math.floor((y + radius) * this.inv);
    let n = 0;
    for (let cy = r0; cy <= r1; cy++) {
      for (let cx = c0; cx <= c1; cx++) {
        const list = this.buckets.get(this.keyAt(cx, cy));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const id = list[i]!;
          if (id === self) continue;
          const dx = this.xs[id]! - x;
          const dy = this.ys[id]! - y;
          if (dx * dx + dy * dy <= r2) {
            out[n++] = id;
          }
        }
      }
    }
    return n;
  }

  /** Nearest neighbor within radius, or -1. */
  nearest(x: number, y: number, radius: number, self: number, filter?: (id: number) => boolean): number {
    const r2 = radius * radius;
    const c0 = Math.floor((x - radius) * this.inv);
    const c1 = Math.floor((x + radius) * this.inv);
    const r0 = Math.floor((y - radius) * this.inv);
    const r1 = Math.floor((y + radius) * this.inv);
    let best = -1;
    let bestD = r2;
    for (let cy = r0; cy <= r1; cy++) {
      for (let cx = c0; cx <= c1; cx++) {
        const list = this.buckets.get(this.keyAt(cx, cy));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const id = list[i]!;
          if (id === self) continue;
          if (filter && !filter(id)) continue;
          const dx = this.xs[id]! - x;
          const dy = this.ys[id]! - y;
          const d = dx * dx + dy * dy;
          if (d <= bestD) {
            bestD = d;
            best = id;
          }
        }
      }
    }
    return best;
  }

  private key(x: number, y: number): number {
    return this.keyAt(Math.floor(x * this.inv), Math.floor(y * this.inv));
  }

  private keyAt(cx: number, cy: number): number {
    // Offset to keep keys positive-ish for typical battlefield sizes.
    return ((cx + 4096) << 16) ^ (cy + 4096);
  }
}
