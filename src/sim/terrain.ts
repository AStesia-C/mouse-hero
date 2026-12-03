import type { TerrainKind, TerrainPatch } from "./types";

export const TERRAIN_CODE: Record<TerrainKind, number> = { rock: 1, water: 2, high: 3, bramble: 4 };
const CELL = 16;

/**
 * Rasterised terrain for cheap per-unit lookups plus analytic rock collision.
 * Rock blocks movement; water slows mice (slimes like it); high ground
 * gives damage bonus / reduction; bramble slows and nicks.
 */
export class Terrain {
  readonly patches: TerrainPatch[];
  readonly rocks: TerrainPatch[];
  private readonly grid: Uint8Array;
  private readonly cols: number;
  private readonly rows: number;
  readonly empty: boolean;

  constructor(width: number, height: number, patches: TerrainPatch[] = []) {
    this.patches = patches;
    this.rocks = patches.filter((p) => p.kind === "rock");
    this.cols = Math.ceil(width / CELL);
    this.rows = Math.ceil(height / CELL);
    this.grid = new Uint8Array(this.cols * this.rows);
    this.empty = patches.length === 0;
    for (const p of patches) {
      const code = TERRAIN_CODE[p.kind];
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          const x = (c + 0.5) * CELL;
          const y = (r + 0.5) * CELL;
          if (inside(p, x, y, 0)) {
            const i = r * this.cols + c;
            // rock wins over everything; later patches overwrite others
            if (this.grid[i] !== 1) this.grid[i] = code;
          }
        }
      }
    }
  }

  at(x: number, y: number): number {
    if (this.empty) return 0;
    const c = Math.floor(x / CELL);
    const r = Math.floor(y / CELL);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return 0;
    return this.grid[r * this.cols + c]!;
  }

  isRock(x: number, y: number): boolean {
    return this.at(x, y) === 1;
  }

  /**
   * Repulsion + slide from nearby rocks. Writes force into out and returns
   * true when any rock was near. tx/ty is the desired heading used to pick
   * the slide direction around the obstacle.
   */
  rockSteer(x: number, y: number, rad: number, tx: number, ty: number, out: { x: number; y: number }): boolean {
    out.x = 0;
    out.y = 0;
    let any = false;
    for (const p of this.rocks) {
      const n = nearest(p, x, y);
      let dx = x - n.x;
      let dy = y - n.y;
      let d = Math.hypot(dx, dy);
      const inRock = inside(p, x, y, 0);
      const reach = rad + 46;
      if (!inRock && d > reach) continue;
      if (inRock) {
        // push toward the nearest edge (reverse)
        dx = -dx;
        dy = -dy;
        d = Math.max(1, d);
      }
      if (d < 1e-3) continue;
      any = true;
      const nx = dx / d;
      const ny = dy / d;
      const fall = inRock ? 1.5 : (reach - d) / reach;
      out.x += nx * 260 * fall;
      out.y += ny * 260 * fall;
      // slide: pick the tangent closer to desired direction
      const facing = tx * -nx + ty * -ny; // >0 means desired goes into the rock
      if (facing > 0) {
        let sx = -ny;
        let sy = nx;
        if (sx * tx + sy * ty < 0) {
          sx = -sx;
          sy = -sy;
        }
        out.x += sx * 230 * fall * facing;
        out.y += sy * 230 * fall * facing;
      }
    }
    return any;
  }

  /** Hard push out of rock. */
  resolve(u: { x: number; y: number }, rad: number): boolean {
    let hit = false;
    for (const p of this.rocks) {
      if (p.r !== undefined) {
        const dx = u.x - p.x;
        const dy = u.y - p.y;
        const d = Math.hypot(dx, dy);
        const min = p.r + rad;
        if (d < min) {
          const k = d > 1e-3 ? 1 / d : 0;
          u.x = p.x + (k ? dx * k : 1) * min;
          u.y = p.y + (k ? dy * k : 0) * min;
          hit = true;
        }
      } else {
        const x0 = p.x - rad;
        const y0 = p.y - rad;
        const x1 = p.x + (p.w ?? 0) + rad;
        const y1 = p.y + (p.h ?? 0) + rad;
        if (u.x > x0 && u.x < x1 && u.y > y0 && u.y < y1) {
          const dl = u.x - x0;
          const dr = x1 - u.x;
          const dt = u.y - y0;
          const db = y1 - u.y;
          const m = Math.min(dl, dr, dt, db);
          if (m === dl) u.x = x0;
          else if (m === dr) u.x = x1;
          else if (m === dt) u.y = y0;
          else u.y = y1;
          hit = true;
        }
      }
    }
    return hit;
  }
}

function inside(p: TerrainPatch, x: number, y: number, pad: number): boolean {
  if (p.r !== undefined) {
    const dx = x - p.x;
    const dy = y - p.y;
    return dx * dx + dy * dy <= (p.r + pad) * (p.r + pad);
  }
  return x >= p.x - pad && x <= p.x + (p.w ?? 0) + pad && y >= p.y - pad && y <= p.y + (p.h ?? 0) + pad;
}

const NEAR = { x: 0, y: 0 };
function nearest(p: TerrainPatch, x: number, y: number): { x: number; y: number } {
  if (p.r !== undefined) {
    const dx = x - p.x;
    const dy = y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    NEAR.x = p.x + (dx / d) * p.r;
    NEAR.y = p.y + (dy / d) * p.r;
    return NEAR;
  }
  NEAR.x = Math.max(p.x, Math.min(p.x + (p.w ?? 0), x));
  NEAR.y = Math.max(p.y, Math.min(p.y + (p.h ?? 0), y));
  if (inside(p, x, y, 0)) {
    // inside rect: nearest edge
    const dl = x - p.x;
    const dr = p.x + (p.w ?? 0) - x;
    const dt = y - p.y;
    const db = p.y + (p.h ?? 0) - y;
    const m = Math.min(dl, dr, dt, db);
    if (m === dl) NEAR.x = p.x;
    else if (m === dr) NEAR.x = p.x + (p.w ?? 0);
    else if (m === dt) NEAR.y = p.y;
    else NEAR.y = p.y + (p.h ?? 0);
  }
  return NEAR;
}
