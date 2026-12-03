/** 2D math helpers used by the headless simulation. */
export interface Vec2 {
  x: number;
  y: number;
}

export const tmpA: Vec2 = { x: 0, y: 0 };
export const tmpB: Vec2 = { x: 0, y: 0 };
export const tmpC: Vec2 = { x: 0, y: 0 };

export function set(out: Vec2, x: number, y: number): Vec2 {
  out.x = x;
  out.y = y;
  return out;
}

export function copy(out: Vec2, v: Vec2): Vec2 {
  out.x = v.x;
  out.y = v.y;
  return out;
}

export function add(out: Vec2, a: Vec2, b: Vec2): Vec2 {
  out.x = a.x + b.x;
  out.y = a.y + b.y;
  return out;
}

export function sub(out: Vec2, a: Vec2, b: Vec2): Vec2 {
  out.x = a.x - b.x;
  out.y = a.y - b.y;
  return out;
}

export function scale(out: Vec2, v: Vec2, s: number): Vec2 {
  out.x = v.x * s;
  out.y = v.y * s;
  return out;
}

export function madd(out: Vec2, a: Vec2, b: Vec2, s: number): Vec2 {
  out.x = a.x + b.x * s;
  out.y = a.y + b.y * s;
  return out;
}

export function len2(v: Vec2): number {
  return v.x * v.x + v.y * v.y;
}

export function len(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}

export function dist2(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

export function normalize(out: Vec2, v: Vec2): Vec2 {
  const l = Math.hypot(v.x, v.y);
  if (l < 1e-8) {
    out.x = 0;
    out.y = 0;
    return out;
  }
  out.x = v.x / l;
  out.y = v.y / l;
  return out;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function angleOf(x: number, y: number): number {
  return Math.atan2(y, x);
}

export function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function fromAngle(out: Vec2, a: number, length = 1): Vec2 {
  out.x = Math.cos(a) * length;
  out.y = Math.sin(a) * length;
  return out;
}

export function limit(out: Vec2, v: Vec2, max: number): Vec2 {
  const l = Math.hypot(v.x, v.y);
  if (l > max && l > 1e-8) {
    const s = max / l;
    out.x = v.x * s;
    out.y = v.y * s;
  } else {
    out.x = v.x;
    out.y = v.y;
  }
  return out;
}

export function rotate(out: Vec2, v: Vec2, a: number): Vec2 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const x = v.x * c - v.y * s;
  const y = v.x * s + v.y * c;
  out.x = x;
  out.y = y;
  return out;
}

export function perp(out: Vec2, v: Vec2): Vec2 {
  out.x = -v.y;
  out.y = v.x;
  return out;
}

/** Smallest absolute angle from `facing` to the vector (tx-x, ty-y). */
export function angleFromFacing(
  x: number,
  y: number,
  facing: number,
  tx: number,
  ty: number,
): number {
  return Math.abs(angleDiff(Math.atan2(ty - y, tx - x), facing));
}
