import type { StageDef, TerrainPatch } from "../sim/types";
import { Rng } from "../sim/rng";

/** Rendered at half resolution, displayed at 2x. */
export const TERRAIN_RES = 0.5;

type G = CanvasRenderingContext2D;

function path(g: G, p: TerrainPatch, s: number, grow = 0): void {
  g.beginPath();
  if (p.r !== undefined) {
    g.arc(p.x * s, p.y * s, (p.r + grow) * s, 0, Math.PI * 2);
  } else {
    const x = (p.x - grow) * s;
    const y = (p.y - grow) * s;
    const w = ((p.w ?? 0) + grow * 2) * s;
    const h = ((p.h ?? 0) + grow * 2) * s;
    const r = Math.min(26 * s, w / 2, h / 2);
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
}

function bounds(p: TerrainPatch): [number, number, number, number] {
  if (p.r !== undefined) return [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r];
  return [p.x, p.y, p.x + (p.w ?? 0), p.y + (p.h ?? 0)];
}

export function drawTerrainCanvas(stage: StageDef): HTMLCanvasElement | null {
  const patches = stage.terrain ?? [];
  if (!patches.length) return null;
  const s = TERRAIN_RES;
  const c = document.createElement("canvas");
  c.width = Math.ceil(stage.width * s);
  c.height = Math.ceil(stage.height * s);
  const g = c.getContext("2d")!;
  const rng = new Rng(stage.seed ^ 0x7e11);
  const order = ["high", "water", "bramble", "rock"] as const;
  for (const kind of order) {
    for (const p of patches) {
      if (p.kind !== kind) continue;
      const [x0, y0, x1, y1] = bounds(p);
      if (kind === "high") {
        // cliff shadow then plateau
        g.save();
        g.translate(10 * s, 16 * s);
        path(g, p, s, 6);
        g.fillStyle = "rgba(30,18,10,0.45)";
        g.fill();
        g.restore();
        path(g, p, s, 6);
        g.fillStyle = "#7a6038";
        g.fill();
        path(g, p, s);
        const gr = g.createRadialGradient(((x0 + x1) / 2 - 20) * s, ((y0 + y1) / 2 - 30) * s, 10 * s, ((x0 + x1) / 2) * s, ((y0 + y1) / 2) * s, ((x1 - x0) / 1.6) * s);
        gr.addColorStop(0, "#d8c088");
        gr.addColorStop(1, "#a88a52");
        g.fillStyle = gr;
        g.fill();
        g.save();
        path(g, p, s);
        g.clip();
        for (let i = 0; i < 26; i++) {
          const x = rng.float(x0, x1) * s;
          const y = rng.float(y0, y1) * s;
          g.strokeStyle = "rgba(90,110,50,0.55)";
          g.lineWidth = 1.4;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x - 3, y - 7);
          g.moveTo(x, y);
          g.lineTo(x + 3, y - 6);
          g.stroke();
        }
        g.restore();
        path(g, p, s);
        g.strokeStyle = "rgba(255,240,200,0.35)";
        g.lineWidth = 2;
        g.stroke();
      } else if (kind === "water") {
        path(g, p, s, 10);
        g.fillStyle = "rgba(120,110,70,0.55)"; // muddy bank
        g.fill();
        path(g, p, s);
        const gr = g.createLinearGradient(x0 * s, y0 * s, x1 * s, y1 * s);
        gr.addColorStop(0, "#3f7f86");
        gr.addColorStop(1, "#2c5d6a");
        g.fillStyle = gr;
        g.fill();
        g.save();
        path(g, p, s);
        g.clip();
        g.strokeStyle = "rgba(200,240,240,0.28)";
        g.lineWidth = 1.5;
        const n = Math.max(8, Math.round(((x1 - x0) * (y1 - y0)) / 9000));
        for (let i = 0; i < n; i++) {
          const x = rng.float(x0, x1) * s;
          const y = rng.float(y0, y1) * s;
          const w = rng.float(10, 26) * s;
          g.beginPath();
          g.arc(x, y, w, Math.PI * 1.15, Math.PI * 1.85);
          g.stroke();
        }
        for (let i = 0; i < n / 3; i++) {
          // lily pads
          const x = rng.float(x0, x1) * s;
          const y = rng.float(y0, y1) * s;
          g.fillStyle = "rgba(90,150,80,0.8)";
          g.beginPath();
          g.arc(x, y, rng.float(5, 9) * s, 0.4, Math.PI * 2 - 0.1);
          g.lineTo(x, y);
          g.fill();
        }
        g.restore();
        path(g, p, s);
        g.strokeStyle = "rgba(220,250,240,0.4)";
        g.lineWidth = 2;
        g.stroke();
      } else if (kind === "bramble") {
        path(g, p, s);
        g.fillStyle = "rgba(48,70,36,0.78)";
        g.fill();
        g.save();
        path(g, p, s);
        g.clip();
        const n = Math.round(((x1 - x0) * (y1 - y0)) / 1400);
        for (let i = 0; i < n; i++) {
          const x = rng.float(x0, x1) * s;
          const y = rng.float(y0, y1) * s;
          const a = rng.float(0, Math.PI * 2);
          const l = rng.float(8, 18) * s;
          g.strokeStyle = rng.next() < 0.5 ? "rgba(110,60,40,0.85)" : "rgba(30,48,24,0.9)";
          g.lineWidth = 1.6;
          g.beginPath();
          g.moveTo(x, y);
          g.quadraticCurveTo(x + Math.cos(a + 0.6) * l, y + Math.sin(a + 0.6) * l, x + Math.cos(a) * l * 1.6, y + Math.sin(a) * l * 1.6);
          g.stroke();
          g.fillStyle = "rgba(230,210,180,0.7)";
          g.fillRect(x + Math.cos(a) * l, y + Math.sin(a) * l, 1.5, 1.5);
        }
        g.restore();
      } else {
        // rock: shadow, body, highlight edge, cracks
        g.save();
        g.translate(14 * s, 20 * s);
        path(g, p, s, 4);
        g.fillStyle = "rgba(10,6,4,0.55)";
        g.fill();
        g.restore();
        path(g, p, s);
        const gr = g.createLinearGradient(x0 * s, y0 * s, x1 * s, y1 * s);
        gr.addColorStop(0, "#8a7a6a");
        gr.addColorStop(0.5, "#5e5044");
        gr.addColorStop(1, "#3a3028");
        g.fillStyle = gr;
        g.fill();
        g.save();
        path(g, p, s);
        g.clip();
        g.strokeStyle = "rgba(20,14,10,0.6)";
        g.lineWidth = 1.6;
        const n = Math.max(6, Math.round(((x1 - x0) * (y1 - y0)) / 5000));
        for (let i = 0; i < n; i++) {
          let x = rng.float(x0, x1) * s;
          let y = rng.float(y0, y1) * s;
          g.beginPath();
          g.moveTo(x, y);
          for (let k = 0; k < 3; k++) {
            x += rng.float(-14, 14) * s;
            y += rng.float(4, 16) * s;
            g.lineTo(x, y);
          }
          g.stroke();
        }
        for (let i = 0; i < n; i++) {
          g.fillStyle = "rgba(120,140,80,0.5)";
          g.beginPath();
          g.arc(rng.float(x0, x1) * s, rng.float(y0, y1) * s, rng.float(3, 7) * s, 0, Math.PI * 2);
          g.fill();
        }
        g.restore();
        path(g, p, s);
        g.strokeStyle = "rgba(220,200,170,0.35)";
        g.lineWidth = 2.4;
        g.stroke();
      }
    }
  }
  return c;
}

export const PALETTE_TINT: Record<string, number> = {
  earth: 0xffffff,
  moss: 0xd4ead0,
  dusk: 0xe8c8b8,
  spore: 0xd8cce8,
  nest: 0xb8aca0,
};
