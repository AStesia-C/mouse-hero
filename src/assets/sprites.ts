import Phaser from "phaser";
import { ROLE_DEFS } from "../sim/catalog";
import type { MouseRole } from "../sim/types";
import { ASSETS } from "./manifest";

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (!g) throw new Error("2D context unavailable");
  g.lineCap = "round";
  g.lineJoin = "round";
  return [c, g];
}

function add(scene: Phaser.Scene, key: string, c: HTMLCanvasElement): void {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  scene.textures.addCanvas(key, c);
}

function ellipse(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string, stroke?: string, sw = 1.5): void {
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = sw;
    g.stroke();
  }
}

function circle(g: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, stroke?: string, sw = 1.5): void {
  ellipse(g, x, y, r, r, fill, stroke, sw);
}

function ink(_hex: string, a = 0.85): string {
  return hexToRgba("#2a1c14", a);
}

function hexToRgba(hex: string, a: number): string {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${a})`;
}

function shade(hex: string, amt: number): string {
  const h = hex.replace("#", "");
  const n = parseInt(h, 16);
  const adj = (c: number) => Math.max(0, Math.min(255, c + amt));
  const r = adj((n >> 16) & 255);
  const g = adj((n >> 8) & 255);
  const b = adj(n & 255);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

function drawMouse(role: MouseRole, dead = false): HTMLCanvasElement {
  const [c, g] = canvas(64, 64);
  const def = ROLE_DEFS[role];
  const body = dead ? shade(def.color, -40) : def.color;
  const belly = dead ? shade(def.belly, -30) : def.belly;
  const ear = dead ? shade(def.ear, -30) : def.ear;
  const outline = ink(body, dead ? 0.45 : 0.9);
  g.save();
  g.translate(32, 33);
  if (dead) {
    g.rotate(-0.5);
    g.globalAlpha = 0.85;
  }

  // tail
  g.beginPath();
  g.moveTo(-10, 2);
  g.quadraticCurveTo(-22, 6, -26, 14);
  g.strokeStyle = shade(body, -20);
  g.lineWidth = 3.2;
  g.stroke();
  g.beginPath();
  g.moveTo(-10, 2);
  g.quadraticCurveTo(-22, 6, -26, 14);
  g.strokeStyle = body;
  g.lineWidth = 2.1;
  g.stroke();

  // back feet
  ellipse(g, -6, 10, 4.2, 2.3, shade(body, -25), outline, 1);
  ellipse(g, 6, 11, 4.6, 2.4, shade(body, -25), outline, 1);

  // body
  ellipse(g, 0, 2, 14, 11, body, outline, 1.6);
  ellipse(g, 2, 5, 8.5, 6, belly);

  // ears
  circle(g, 6, -14, 6.2, ear, outline, 1.4);
  circle(g, 16, -13, 6.6, ear, outline, 1.4);
  circle(g, 6, -14, 3.4, belly);
  circle(g, 16, -13, 3.6, belly);

  // head
  circle(g, 12, -3, 9.2, body, outline, 1.6);
  ellipse(g, 14, 0, 5.5, 4.2, belly);

  // eyes
  if (dead) {
    g.strokeStyle = "#2a1c14";
    g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(10, -5);
    g.lineTo(13, -2);
    g.moveTo(13, -5);
    g.lineTo(10, -2);
    g.moveTo(16, -5);
    g.lineTo(19, -2);
    g.moveTo(19, -5);
    g.lineTo(16, -2);
    g.stroke();
  } else {
    circle(g, 12.5, -4, 2.15, "#2a1c14");
    circle(g, 17.8, -3.6, 2.25, "#2a1c14");
    circle(g, 13.1, -4.6, 0.7, "#fff6e8");
    circle(g, 18.4, -4.2, 0.7, "#fff6e8");
    // blush
    ellipse(g, 10, 0.6, 2.2, 1.3, hexToRgba("#e08a7a", 0.45));
  }

  // nose + whiskers
  ellipse(g, 20.5, -1, 1.6, 1.15, "#c45a3a");
  g.strokeStyle = hexToRgba("#2a1c14", 0.45);
  g.lineWidth = 0.8;
  g.beginPath();
  g.moveTo(18, 0);
  g.quadraticCurveTo(24, 1, 27, -1);
  g.moveTo(18, 1.2);
  g.quadraticCurveTo(24, 4, 26, 3);
  g.stroke();

  // accessory
  if (role === "sword") {
    g.save();
    g.translate(22, 6);
    g.rotate(0.7);
    g.fillStyle = "#dfe6ee";
    g.strokeStyle = outline;
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(2.2, -13);
    g.lineTo(-2.2, -13);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = "#c4a35a";
    g.fillRect(-3.2, -1, 6.4, 2.4);
    g.restore();
  } else if (role === "shield") {
    g.save();
    g.translate(20, 6);
    ellipse(g, 0, 0, 6.5, 8, "#c4a35a", outline, 1.4);
    ellipse(g, 0, 0, 4, 5.2, "#efe4bf");
    g.restore();
  } else if (role === "net") {
    g.save();
    g.translate(-6, -2);
    g.strokeStyle = hexToRgba("#e8f6f2", 0.95);
    g.lineWidth = 1.1;
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.arc(-1, 0, 4 + i * 3, -0.9, 0.9);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(-1, 0);
    g.lineTo(-8, -5);
    g.moveTo(-1, 0);
    g.lineTo(-9, 0);
    g.moveTo(-1, 0);
    g.lineTo(-8, 5);
    g.stroke();
    g.restore();
  } else {
    // scroll
    g.save();
    g.translate(-8, -10);
    g.rotate(-0.4);
    g.fillStyle = "#f0e4a8";
    g.strokeStyle = outline;
    g.lineWidth = 1.2;
    g.beginPath();
    g.roundRect(-3, -8, 6, 16, 1.5);
    g.fill();
    g.stroke();
    g.strokeStyle = hexToRgba("#8a6a2f", 0.7);
    g.lineWidth = 0.9;
    g.beginPath();
    g.moveTo(-1.5, -4);
    g.lineTo(1.5, -4);
    g.moveTo(-1.5, -1);
    g.lineTo(1.5, -1);
    g.moveTo(-1.5, 2);
    g.lineTo(0.8, 2);
    g.stroke();
    g.restore();
  }

  g.restore();
  return c;
}

function drawBeetle(cracked = false): HTMLCanvasElement {
  const [c, g] = canvas(96, 72);
  g.translate(48, 36);
  const outline = "rgba(20,16,14,0.9)";
  // legs
  g.strokeStyle = "#2a2420";
  g.lineWidth = 3.2;
  for (const side of [-1, 1]) {
    for (let i = -1; i <= 1; i++) {
      g.beginPath();
      g.moveTo(-4 + i * 10, 4 * side);
      g.quadraticCurveTo(-4 + i * 10 + 2, 16 * side, -10 + i * 8, 20 * side);
      g.stroke();
    }
  }
  // abdomen / weak rear (left)
  const glow = cracked ? "#ff8a4a" : "#e25a3a";
  ellipse(g, -16, 0, 16, 14, cracked ? "#5a3a36" : "#3d4450", outline, 1.8);
  ellipse(g, -22, 0, 9, 9, hexToRgba(glow, cracked ? 0.85 : 0.55));
  ellipse(g, -24, -2, 3, 2.4, hexToRgba("#ffe0c0", 0.7));
  // thorax / shell (right = front)
  ellipse(g, 6, 0, 22, 18, cracked ? "#5c656f" : "#4a5160", outline, 1.8);
  ellipse(g, 10, -2, 16, 13, cracked ? "#8a9098" : "#6a7380");
  // shell plate highlights
  g.strokeStyle = hexToRgba("#c0c8d0", 0.4);
  g.lineWidth = 1.4;
  g.beginPath();
  g.ellipse(10, -2, 11, 8, 0, Math.PI * 1.1, Math.PI * 1.85);
  g.stroke();
  if (cracked) {
    g.strokeStyle = "#1a1010";
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(-2, -10);
    g.lineTo(8, 2);
    g.lineTo(4, 12);
    g.moveTo(6, -8);
    g.lineTo(16, 0);
    g.stroke();
    g.strokeStyle = hexToRgba("#ff8a4a", 0.8);
    g.lineWidth = 1.1;
    g.beginPath();
    g.moveTo(-2, -10);
    g.lineTo(8, 2);
    g.stroke();
  }
  // horns / head
  g.strokeStyle = outline;
  g.lineWidth = 2.2;
  g.beginPath();
  g.moveTo(24, -6);
  g.lineTo(34, -14);
  g.moveTo(24, 6);
  g.lineTo(34, 14);
  g.stroke();
  ellipse(g, 24, 0, 8, 7, "#2e333c", outline, 1.5);
  circle(g, 27, -2, 1.4, "#e8c070");
  circle(g, 27, 2.2, 1.4, "#e8c070");
  return c;
}

function drawSlime(): HTMLCanvasElement {
  const [c, g] = canvas(72, 56);
  g.translate(36, 30);
  ellipse(g, 0, 4, 24, 14, "rgba(80,160,150,0.35)");
  ellipse(g, 0, 0, 22, 16, "rgba(126,200,192,0.88)", "rgba(30,60,55,0.5)", 1.6);
  ellipse(g, -4, -4, 12, 8, "rgba(200,240,234,0.7)");
  circle(g, -6, -2, 3.2, "#1a2a28");
  circle(g, 6, -1, 3.4, "#1a2a28");
  circle(g, -5, -3, 1.1, "#fff");
  circle(g, 7, -2, 1.1, "#fff");
  ellipse(g, 0, 6, 8, 3, "rgba(40,90,85,0.25)");
  return c;
}

function drawFrog(): HTMLCanvasElement {
  const [c, g] = canvas(80, 64);
  g.translate(40, 34);
  const outline = "rgba(20,30,14,0.85)";
  // legs
  ellipse(g, -16, 10, 8, 5, "#4e8e32", outline, 1.3);
  ellipse(g, 16, 10, 8, 5, "#4e8e32", outline, 1.3);
  ellipse(g, 0, 2, 22, 16, "#5aaa3e", outline, 1.6);
  ellipse(g, 0, 6, 14, 9, "#8fd46a");
  // spots
  circle(g, -10, 0, 3.2, "#3d7a28");
  circle(g, 8, 4, 2.6, "#3d7a28");
  circle(g, 4, -6, 2.2, "#3d7a28");
  // poison sacs / eyes
  circle(g, -10, -14, 8, "#6bbf4e", outline, 1.4);
  circle(g, 10, -14, 8, "#6bbf4e", outline, 1.4);
  circle(g, -10, -14, 4.2, "#f4f0c8");
  circle(g, 10, -14, 4.2, "#f4f0c8");
  circle(g, -9, -14, 2.3, "#1a2010");
  circle(g, 11, -14, 2.3, "#1a2010");
  ellipse(g, 0, 2, 6, 3, "#3a6a28");
  return c;
}

function drawWagon(): HTMLCanvasElement {
  const [c, g] = canvas(110, 72);
  g.translate(55, 38);
  const outline = "rgba(30,18,10,0.9)";
  // wheels
  circle(g, -22, 16, 12, "#2e241c", outline, 2);
  circle(g, 24, 16, 12, "#2e241c", outline, 2);
  circle(g, -22, 16, 5, "#c4a07a");
  circle(g, 24, 16, 5, "#c4a07a");
  // bed
  g.fillStyle = "#8a5a32";
  g.strokeStyle = outline;
  g.lineWidth = 1.8;
  g.beginPath();
  g.roundRect(-36, -16, 74, 28, 4);
  g.fill();
  g.stroke();
  // cargo
  ellipse(g, -8, -22, 16, 10, "#6a7a4a", outline, 1.3);
  ellipse(g, 16, -20, 12, 9, "#c4a35a", outline, 1.3);
  // cabin
  g.fillStyle = "#6a3e22";
  g.beginPath();
  g.roundRect(20, -14, 22, 22, 3);
  g.fill();
  g.stroke();
  g.fillStyle = "#e8d5b5";
  g.fillRect(26, -8, 10, 8);
  // little flag
  g.fillStyle = "#c45a3a";
  g.beginPath();
  g.moveTo(-28, -16);
  g.lineTo(-28, -32);
  g.lineTo(-14, -26);
  g.lineTo(-28, -22);
  g.fill();
  g.strokeStyle = "#2a1c14";
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(-28, -16);
  g.lineTo(-28, -32);
  g.stroke();
  return c;
}

function drawGlow(): HTMLCanvasElement {
  const [c, g] = canvas(64, 64);
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grd.addColorStop(0, "rgba(255,180,90,0.95)");
  grd.addColorStop(0.35, "rgba(255,90,50,0.55)");
  grd.addColorStop(1, "rgba(255,40,20,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return c;
}

function drawShadow(): HTMLCanvasElement {
  const [c, g] = canvas(64, 32);
  ellipse(g, 32, 16, 26, 9, "rgba(20,12,8,0.35)");
  return c;
}

function drawDot(color: string, size = 32, hard = 0.2): HTMLCanvasElement {
  const [c, g] = canvas(size, size);
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, color);
  grd.addColorStop(hard, color);
  grd.addColorStop(1, hexToRgba(color.startsWith("#") ? color : "#ffffff", 0));
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return c;
}

function drawPoison(): HTMLCanvasElement {
  const [c, g] = canvas(256, 256);
  const grd = g.createRadialGradient(128, 128, 10, 128, 128, 124);
  grd.addColorStop(0, "rgba(90,180,70,0.0)");
  grd.addColorStop(0.3, "rgba(80,170,60,0.28)");
  grd.addColorStop(0.7, "rgba(50,120,40,0.38)");
  grd.addColorStop(1, "rgba(30,80,20,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  // blotches
  g.globalCompositeOperation = "lighter";
  for (let i = 0; i < 8; i++) {
    const x = 70 + (i * 37) % 120;
    const y = 60 + (i * 53) % 130;
    const rg = g.createRadialGradient(x, y, 0, x, y, 36);
    rg.addColorStop(0, "rgba(160,230,80,0.18)");
    rg.addColorStop(1, "rgba(160,230,80,0)");
    g.fillStyle = rg;
    g.beginPath();
    g.arc(x, y, 36, 0, Math.PI * 2);
    g.fill();
  }
  return c;
}

function drawGrass(): HTMLCanvasElement {
  const [c, g] = canvas(48, 48);
  g.translate(24, 40);
  for (let i = 0; i < 7; i++) {
    const x = -14 + i * 4.5;
    g.strokeStyle = i % 2 ? "#4a7a38" : "#3d6a30";
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(x, 0);
    g.quadraticCurveTo(x + (i % 2 ? 4 : -3), -12, x + (i - 3) * 1.2, -22 - (i % 3) * 4);
    g.stroke();
  }
  return c;
}

function drawFern(): HTMLCanvasElement {
  const [c, g] = canvas(64, 64);
  g.translate(32, 56);
  g.strokeStyle = "#35582c";
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(6, -24, 2, -48);
  g.stroke();
  for (let i = 1; i <= 6; i++) {
    const y = -i * 7;
    g.beginPath();
    g.moveTo(0, y);
    g.quadraticCurveTo(10, y - 4, 16, y - 2);
    g.moveTo(0, y);
    g.quadraticCurveTo(-8, y - 5, -14, y - 1);
    g.stroke();
  }
  return c;
}

function drawRock(): HTMLCanvasElement {
  const [c, g] = canvas(64, 48);
  g.translate(32, 28);
  g.fillStyle = "#6a645c";
  g.strokeStyle = "rgba(30,24,20,0.8)";
  g.lineWidth = 1.8;
  g.beginPath();
  g.moveTo(-22, 8);
  g.quadraticCurveTo(-24, -8, -8, -14);
  g.quadraticCurveTo(4, -20, 18, -8);
  g.quadraticCurveTo(26, 4, 16, 12);
  g.quadraticCurveTo(0, 16, -22, 8);
  g.fill();
  g.stroke();
  g.fillStyle = "rgba(255,255,240,0.18)";
  g.beginPath();
  g.moveTo(-8, -10);
  g.quadraticCurveTo(0, -14, 10, -6);
  g.quadraticCurveTo(0, -6, -8, -10);
  g.fill();
  return c;
}

function drawCrumb(): HTMLCanvasElement {
  const [c, g] = canvas(24, 24);
  circle(g, 12, 12, 6, "#e8b84a", "rgba(80,50,10,0.5)", 1);
  circle(g, 10, 10, 1.4, "#fff3c0");
  circle(g, 15, 14, 1.1, "#c48a20");
  return c;
}

function drawFlower(): HTMLCanvasElement {
  const [c, g] = canvas(32, 32);
  g.translate(16, 16);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    ellipse(g, Math.cos(a) * 6, Math.sin(a) * 6, 4, 3.2, "#e8cfe0");
  }
  circle(g, 0, 0, 3, "#f0c040");
  return c;
}

function drawGround(): HTMLCanvasElement {
  const [c, g] = canvas(256, 256);
  g.fillStyle = "#5c4a32";
  g.fillRect(0, 0, 256, 256);
  const colors = ["#614e36", "#564430", "#675436", "#4e402c", "#6a583c"];
  for (let i = 0; i < 280; i++) {
    const x = (i * 67) % 256;
    const y = (i * 97 + 13) % 256;
    g.fillStyle = colors[i % colors.length]!;
    g.globalAlpha = 0.4;
    g.beginPath();
    g.ellipse(x, y, 8 + (i % 5), 5 + (i % 3), (i % 7) * 0.3, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 0.18;
  for (let i = 0; i < 40; i++) {
    g.fillStyle = "#3a6a30";
    g.fillRect((i * 53) % 256, (i * 89) % 256, 3, 3);
  }
  g.globalAlpha = 1;
  // subtle grain
  const img = g.getImageData(0, 0, 256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = ((i * 13) % 7) - 3;
    img.data[i] = Math.min(255, Math.max(0, img.data[i]! + n));
    img.data[i + 1] = Math.min(255, Math.max(0, img.data[i + 1]! + n));
    img.data[i + 2] = Math.min(255, Math.max(0, img.data[i + 2]! + n));
  }
  g.putImageData(img, 0, 0);
  return c;
}

function drawRoad(): HTMLCanvasElement {
  const [c, g] = canvas(256, 256);
  g.fillStyle = "#6a5a40";
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = "#5a4a34";
  for (let y = 0; y < 256; y += 18) {
    g.globalAlpha = 0.5;
    g.fillRect(0, y, 256, 8);
  }
  g.globalAlpha = 0.25;
  g.strokeStyle = "#c4a07a";
  g.lineWidth = 6;
  g.setLineDash([18, 22]);
  g.beginPath();
  g.moveTo(0, 128);
  g.lineTo(256, 128);
  g.stroke();
  return c;
}

function drawPing(): HTMLCanvasElement {
  const [c, g] = canvas(64, 64);
  g.strokeStyle = "rgba(240,200,80,0.9)";
  g.lineWidth = 3;
  g.beginPath();
  g.arc(32, 32, 20, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = "rgba(240,200,80,0.4)";
  g.lineWidth = 2;
  g.beginPath();
  g.arc(32, 32, 28, 0, Math.PI * 2);
  g.stroke();
  return c;
}

function drawBomber(lit = false): HTMLCanvasElement {
  const [c, g] = canvas(84, 72);
  g.translate(42, 36);
  const outline = "rgba(30,14,10,0.9)";
  g.strokeStyle = "#3a2018";
  g.lineWidth = 2.6;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.moveTo(4 + i * 7, 6 * side);
      g.quadraticCurveTo(8 + i * 7, 16 * side, 2 + i * 8, 20 * side);
      g.stroke();
    }
  }
  // sac (rear, left)
  const sac = lit ? "#fff0a0" : "#c2553a";
  const grad = g.createRadialGradient(-10, -6, 2, -8, 0, 26);
  grad.addColorStop(0, lit ? "#ffffff" : "#f0a070");
  grad.addColorStop(0.6, sac);
  grad.addColorStop(1, lit ? "#ff7a20" : "#7a2a1a");
  g.beginPath();
  g.ellipse(-8, 0, 24, 21, 0, 0, Math.PI * 2);
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = outline;
  g.lineWidth = 2;
  g.stroke();
  // veins
  g.strokeStyle = lit ? "rgba(255,90,20,0.9)" : "rgba(90,20,10,0.55)";
  g.lineWidth = 1.4;
  for (const a of [-0.9, -0.3, 0.3, 0.9]) {
    g.beginPath();
    g.moveTo(10, 0);
    g.quadraticCurveTo(-6, a * 14, -26, a * 16);
    g.stroke();
  }
  ellipse(g, -14, -9, 6, 4, "rgba(255,240,220,0.55)");
  // head
  ellipse(g, 20, 0, 9, 8, "#4a2a20", outline, 1.6);
  circle(g, 24, -3, 1.6, "#ffd080");
  circle(g, 24, 3, 1.6, "#ffd080");
  if (lit) {
    g.strokeStyle = "#fff";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(-30, -14);
    g.lineTo(-36, -22);
    g.stroke();
    circle(g, -37, -23, 3, "#ffe060");
  }
  return c;
}

function drawAnt(): HTMLCanvasElement {
  const [c, g] = canvas(44, 34);
  g.translate(22, 17);
  const outline = "rgba(10,6,4,0.9)";
  g.strokeStyle = "#1e140f";
  g.lineWidth = 1.6;
  for (const side of [-1, 1]) {
    for (let i = -1; i <= 1; i++) {
      g.beginPath();
      g.moveTo(i * 4, 2 * side);
      g.lineTo(i * 6 - 2, 12 * side);
      g.stroke();
    }
  }
  ellipse(g, -10, 0, 7, 5.5, "#3a2a24", outline, 1.2);
  ellipse(g, 0, 0, 4.5, 3.6, "#4a342a", outline, 1.2);
  ellipse(g, 9, 0, 5, 4.5, "#3a2a24", outline, 1.2);
  g.beginPath();
  g.moveTo(13, -2);
  g.quadraticCurveTo(18, -6, 20, -4);
  g.moveTo(13, 2);
  g.quadraticCurveTo(18, 6, 20, 4);
  g.stroke();
  ellipse(g, -11, -2, 2.4, 1.6, "rgba(255,220,180,0.35)");
  return c;
}

function drawCrab(): HTMLCanvasElement {
  const [c, g] = canvas(170, 140);
  g.translate(80, 70);
  const outline = "rgba(40,12,8,0.9)";
  g.strokeStyle = "#7a2a1c";
  g.lineWidth = 5;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.moveTo(-14 + i * 8, 24 * side);
      g.quadraticCurveTo(-26 + i * 6, 46 * side, -40 + i * 10, 52 * side);
      g.stroke();
    }
  }
  // claws (front, +x)
  for (const side of [-1, 1]) {
    g.lineWidth = 7;
    g.strokeStyle = "#9a3a24";
    g.beginPath();
    g.moveTo(20, 22 * side);
    g.quadraticCurveTo(40, 40 * side, 52, 34 * side);
    g.stroke();
    ellipse(g, 60, 32 * side, 18, 13, "#d0603c", outline, 2);
    g.fillStyle = "#e8805a";
    g.beginPath();
    g.moveTo(66, 26 * side);
    g.lineTo(86, 22 * side);
    g.lineTo(70, 36 * side);
    g.closePath();
    g.fill();
    g.strokeStyle = outline;
    g.lineWidth = 1.6;
    g.stroke();
    g.beginPath();
    g.moveTo(66, 40 * side);
    g.lineTo(84, 44 * side);
    g.lineTo(68, 34 * side);
    g.closePath();
    g.fillStyle = "#c85434";
    g.fill();
    g.stroke();
  }
  // carapace
  const grad = g.createRadialGradient(4, -10, 4, 0, 0, 44);
  grad.addColorStop(0, "#f09a70");
  grad.addColorStop(0.55, "#c4502f");
  grad.addColorStop(1, "#6a2214");
  g.beginPath();
  g.ellipse(0, 0, 40, 34, 0, 0, Math.PI * 2);
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = outline;
  g.lineWidth = 2.4;
  g.stroke();
  g.strokeStyle = "rgba(255,210,180,0.35)";
  g.lineWidth = 2;
  g.beginPath();
  g.ellipse(2, -4, 26, 20, 0, Math.PI * 1.1, Math.PI * 1.9);
  g.stroke();
  for (const [x, y] of [[-14, 10], [-4, 16], [10, 12], [-18, -6]]) circle(g, x!, y!, 2.2, "rgba(90,20,10,0.45)");
  // eyes on stalks
  for (const side of [-1, 1]) {
    g.strokeStyle = outline;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(32, 8 * side);
    g.lineTo(42, 12 * side);
    g.stroke();
    circle(g, 43, 12 * side, 4, "#1a1010", outline, 1);
    circle(g, 44, 11 * side, 1.4, "#fff");
  }
  return c;
}

function drawTower(): HTMLCanvasElement {
  const [c, g] = canvas(120, 150);
  g.translate(60, 0);
  // rock base
  ellipse(g, 0, 128, 44, 14, "rgba(0,0,0,0.25)");
  g.fillStyle = "#5a4a5c";
  g.beginPath();
  g.moveTo(-38, 128);
  g.lineTo(-30, 104);
  g.lineTo(-10, 96);
  g.lineTo(18, 98);
  g.lineTo(34, 108);
  g.lineTo(38, 128);
  g.closePath();
  g.fill();
  g.strokeStyle = "rgba(20,10,20,0.9)";
  g.lineWidth = 2;
  g.stroke();
  // stalk
  const sg = g.createLinearGradient(-12, 0, 12, 0);
  sg.addColorStop(0, "#b8a8c8");
  sg.addColorStop(0.5, "#e8dcf0");
  sg.addColorStop(1, "#8a7a9a");
  g.fillStyle = sg;
  g.beginPath();
  g.moveTo(-10, 100);
  g.quadraticCurveTo(-14, 70, -8, 48);
  g.lineTo(8, 48);
  g.quadraticCurveTo(14, 70, 10, 100);
  g.closePath();
  g.fill();
  g.stroke();
  // cap
  const cg = g.createRadialGradient(-10, 22, 4, 0, 34, 52);
  cg.addColorStop(0, "#d8c0f0");
  cg.addColorStop(0.6, "#7a5aa0");
  cg.addColorStop(1, "#3a2450");
  g.fillStyle = cg;
  g.beginPath();
  g.moveTo(-50, 52);
  g.quadraticCurveTo(-46, 6, 0, 4);
  g.quadraticCurveTo(46, 6, 50, 52);
  g.quadraticCurveTo(0, 62, -50, 52);
  g.closePath();
  g.fill();
  g.stroke();
  for (const [x, y, r] of [[-24, 30, 6], [6, 18, 7], [26, 38, 5], [-6, 42, 4], [-34, 46, 3.5]]) {
    circle(g, x!, y!, r!, "rgba(240,230,255,0.75)");
  }
  // glowing vent
  circle(g, 0, 8, 6, "rgba(200,255,150,0.85)");
  return c;
}

function drawQueen(cracked = false): HTMLCanvasElement {
  const [c, g] = canvas(210, 170);
  g.translate(100, 85);
  const outline = "rgba(14,12,16,0.92)";
  g.strokeStyle = "#22262e";
  g.lineWidth = 6;
  for (const side of [-1, 1]) {
    for (let i = -1; i <= 2; i++) {
      g.beginPath();
      g.moveTo(-6 + i * 18, 10 * side);
      g.quadraticCurveTo(-2 + i * 18, 40 * side, -16 + i * 16, 52 * side);
      g.stroke();
    }
  }
  // abdomen (rear)
  const glow = cracked ? "#ff8a4a" : "#e25a3a";
  ellipse(g, -40, 0, 42, 36, cracked ? "#5a3a40" : "#323a48", outline, 2.6);
  for (let i = 0; i < 4; i++) {
    g.strokeStyle = "rgba(160,176,196,0.25)";
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(-40, 0, 36 - i * 7, 30 - i * 6, 0, Math.PI * 0.6, Math.PI * 1.4);
    g.stroke();
  }
  ellipse(g, -58, 0, 18, 16, hexToRgba(glow, cracked ? 0.9 : 0.5));
  ellipse(g, -62, -4, 6, 4, hexToRgba("#ffe0c0", 0.7));
  // thorax shell
  const grad = g.createRadialGradient(18, -14, 6, 14, 0, 56);
  grad.addColorStop(0, cracked ? "#a8b0bc" : "#9aacc4");
  grad.addColorStop(0.55, cracked ? "#5c656f" : "#4a5670");
  grad.addColorStop(1, "#22283a");
  g.beginPath();
  g.ellipse(14, 0, 50, 42, 0, 0, Math.PI * 2);
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = outline;
  g.lineWidth = 2.6;
  g.stroke();
  if (cracked) {
    g.strokeStyle = "#1a1010";
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(-10, -30);
    g.lineTo(6, -4);
    g.lineTo(-2, 24);
    g.moveTo(10, -26);
    g.lineTo(26, -2);
    g.stroke();
    g.strokeStyle = hexToRgba("#ff8a4a", 0.85);
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(-10, -30);
    g.lineTo(6, -4);
    g.stroke();
  }
  // crown spikes
  g.fillStyle = "#c4a35a";
  for (const a of [-0.9, -0.45, 0, 0.45, 0.9]) {
    const bx = 14 + Math.cos(a) * 40;
    const by = Math.sin(a) * 34;
    g.beginPath();
    g.moveTo(bx - 4, by - 4);
    g.lineTo(bx + Math.cos(a) * 18, by + Math.sin(a) * 16);
    g.lineTo(bx + 4, by + 4);
    g.closePath();
    g.fill();
    g.strokeStyle = outline;
    g.lineWidth = 1.4;
    g.stroke();
  }
  // head + mandibles
  ellipse(g, 66, 0, 16, 14, "#262b36", outline, 2);
  g.strokeStyle = outline;
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(76, -8);
  g.quadraticCurveTo(94, -16, 98, -4);
  g.moveTo(76, 8);
  g.quadraticCurveTo(94, 16, 98, 4);
  g.stroke();
  circle(g, 72, -5, 2.6, "#ffcf60");
  circle(g, 72, 5, 2.6, "#ffcf60");
  return c;
}

function drawScorch(): HTMLCanvasElement {
  const [c, g] = canvas(128, 128);
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, "rgba(20,10,6,0.75)");
  grad.addColorStop(0.6, "rgba(40,20,10,0.35)");
  grad.addColorStop(1, "rgba(40,20,10,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return c;
}

function drawSpore(): HTMLCanvasElement {
  const [c, g] = canvas(32, 32);
  const grad = g.createRadialGradient(13, 12, 1, 16, 16, 15);
  grad.addColorStop(0, "#f8f0ff");
  grad.addColorStop(0.5, "#b890e0");
  grad.addColorStop(1, "rgba(120,80,170,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return c;
}

export function generateTextures(scene: Phaser.Scene): void {
  for (const role of ["sword", "shield", "net", "record"] as const) {
    add(scene, MOUSE_KEY[role], drawMouse(role, false));
    add(scene, MOUSE_DEAD[role], drawMouse(role, true));
  }
  add(scene, ASSETS.enemyBeetle, drawBeetle(false));
  add(scene, ASSETS.enemyBeetleCrack, drawBeetle(true));
  add(scene, ASSETS.enemySlime, drawSlime());
  add(scene, ASSETS.enemyFrog, drawFrog());
  add(scene, ASSETS.enemyWagon, drawWagon());
  add(scene, ASSETS.weakGlow, drawGlow());
  add(scene, ASSETS.shadow, drawShadow());
  add(scene, ASSETS.spark, drawDot("#ffe9a8", 24, 0.15));
  add(scene, ASSETS.puff, drawDot("#d8c4a0", 32, 0.2));
  add(scene, ASSETS.trail, drawDot("#f0c878", 16, 0.1));
  add(scene, ASSETS.poison, drawPoison());
  add(scene, ASSETS.grass, drawGrass());
  add(scene, ASSETS.fern, drawFern());
  add(scene, ASSETS.rock, drawRock());
  add(scene, ASSETS.crumb, drawCrumb());
  add(scene, ASSETS.flower, drawFlower());
  add(scene, ASSETS.ground, drawGround());
  add(scene, ASSETS.road, drawRoad());
  add(scene, ASSETS.markPing, drawPing());
  add(scene, ASSETS.enemyBomber, drawBomber(false));
  add(scene, ASSETS.enemyBomberLit, drawBomber(true));
  add(scene, ASSETS.enemyAnt, drawAnt());
  add(scene, ASSETS.enemyCrab, drawCrab());
  add(scene, ASSETS.enemyTower, drawTower());
  add(scene, ASSETS.enemyQueen, drawQueen(false));
  add(scene, ASSETS.enemyQueenCrack, drawQueen(true));
  add(scene, ASSETS.scorch, drawScorch());
  add(scene, ASSETS.spore, drawSpore());
}

const MOUSE_KEY: Record<MouseRole, string> = {
  sword: ASSETS.mouseSword,
  shield: ASSETS.mouseShield,
  net: ASSETS.mouseNet,
  record: ASSETS.mouseRecord,
};

const MOUSE_DEAD: Record<MouseRole, string> = {
  sword: ASSETS.mouseSwordDead,
  shield: ASSETS.mouseShieldDead,
  net: ASSETS.mouseNetDead,
  record: ASSETS.mouseRecordDead,
};
