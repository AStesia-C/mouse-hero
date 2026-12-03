import Phaser from "phaser";
import { generateTextures } from "../assets/sprites";
import { ASSETS, ENEMY_TEXTURE, MOUSE_DEAD_TEXTURE, MOUSE_TEXTURE } from "../assets/manifest";
import type { BattleSim } from "../sim/battle";
import { Rng } from "../sim/rng";
import type { BattleEvent, CommandKind } from "../sim/types";

export interface BattleViewHooks {
  onEvent?: (ev: BattleEvent) => void;
  onEnd?: () => void;
  onReady?: () => void;
  onWorldClick?: (x: number, y: number) => void;
}

export type ViewMode = "title" | "battle" | "preview" | "idle";

const MOUSE_SCALE = 0.64;
const ENEMY_SCALE: Record<string, number> = {
  beetle: 0.78,
  slime: 0.72,
  frog: 0.72,
  wagon: 0.8,
};

interface MouseGO {
  shadow: Phaser.GameObjects.Image;
  sprite: Phaser.GameObjects.Image;
  lastX: number;
  lastY: number;
  dead: boolean;
}

interface EnemyGO {
  shadow: Phaser.GameObjects.Image;
  sprite: Phaser.GameObjects.Image;
  glow: Phaser.GameObjects.Image;
  lastX: number;
  lastY: number;
}

export class BattleScene extends Phaser.Scene {
  sim: BattleSim | null = null;
  mode: ViewMode = "idle";
  paused = false;
  hooks: BattleViewHooks = {};
  awaitingNet = false;
  private playId = 0;
  /** Set when the player pans or zooms; auto-fit stays off until the next battle. */
  private userFramed = false;

  private miceGO: MouseGO[] = [];
  private enemyGO: EnemyGO[] = [];
  private hazards: Phaser.GameObjects.Image[] = [];
  private nets: Phaser.GameObjects.Graphics | null = null;
  private marks: Phaser.GameObjects.Graphics | null = null;
  private acc = 0;
  private stepDt = 1 / 30;
  private ended = false;
  private deco: Phaser.GameObjects.GameObject[] = [];
  private ground!: Phaser.GameObjects.TileSprite;
  private road: Phaser.GameObjects.TileSprite | null = null;
  private camDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  constructor() {
    super("battle");
  }

  create(): void {
    generateTextures(this);
    const w = 2800;
    const h = 1800;
    this.ground = this.add.tileSprite(0, 0, w, h, ASSETS.ground).setOrigin(0, 0).setDepth(0);
    this.nets = this.add.graphics().setDepth(6);
    this.marks = this.add.graphics().setDepth(7);
    this.cameras.main.setBackgroundColor("#1a1410");
    this.cameras.main.setBounds(0, 0, w, h);
    this.input.on("pointerdown", (p: Phaser.Input.Pointer) => {
      if (p.rightButtonDown() || this.awaitingNet) return;
      this.camDragging = true;
      this.lastPointerX = p.x;
      this.lastPointerY = p.y;
    });
    this.input.on("pointerup", (p: Phaser.Input.Pointer) => {
      if (this.awaitingNet && p.leftButtonReleased()) {
        const wp = this.cameras.main.getWorldPoint(p.x, p.y);
        this.hooks.onWorldClick?.(wp.x, wp.y);
        this.awaitingNet = false;
      }
      this.camDragging = false;
    });
    this.input.on("pointermove", (p: Phaser.Input.Pointer) => {
      if (!this.camDragging || this.awaitingNet) return;
      this.userFramed = true;
      const cam = this.cameras.main;
      cam.scrollX -= (p.x - this.lastPointerX) / cam.zoom;
      cam.scrollY -= (p.y - this.lastPointerY) / cam.zoom;
      this.lastPointerX = p.x;
      this.lastPointerY = p.y;
    });
    this.input.on("wheel", (_p: Phaser.Input.Pointer, _dx: number, _dy: number, dz: number) => {
      this.userFramed = true;
      const cam = this.cameras.main;
      const z = Phaser.Math.Clamp(cam.zoom * (dz > 0 ? 0.9 : 1.1), 0.2, 2.2);
      cam.setZoom(z);
    });
    this.scale.on("resize", (gameSize: Phaser.Structs.Size) => {
      this.cameras.main.setViewport(0, 0, gameSize.width, gameSize.height);
      if (this.sim && !this.userFramed) this.fitBattlefield(this.sim);
    });
    this.hooks.onReady?.();
    this.exposeHook();
  }

  play(sim: BattleSim, mode: ViewMode, hooks: BattleViewHooks = {}): void {
    this.playId += 1;
    this.time.removeAllEvents();
    this.tweens.killAll();
    this.clearUnits();
    this.sim = sim;
    this.mode = mode;
    this.hooks = hooks;
    this.paused = false;
    this.ended = false;
    this.acc = 0;
    this.awaitingNet = false;
    this.rebuildDecor(sim);
    this.spawnUnits(sim);
    this.userFramed = false;
    this.fitBattlefield(sim);
    // Scale may settle one frame later (especially on first load / resize).
    this.time.delayedCall(0, () => {
      if (this.sim === sim && !this.userFramed) this.fitBattlefield(sim);
    });
    this.exposeHook();
  }

  stopBattle(): void {
    this.sim = null;
    this.mode = "idle";
    this.ended = true;
    this.clearUnits();
  }

  playTitleFlock(): void {
    // Decorative swirling flock without a full stage.
    // Built as a tiny dummy using the first stage layout but we just idle-roam.
  }

  issue(kind: CommandKind, x?: number, y?: number): boolean {
    if (!this.sim) return false;
    return this.sim.issue({ kind, x, y });
  }

  worldFromPointer(px: number, py: number): { x: number; y: number } {
    return this.cameras.main.getWorldPoint(px, py);
  }

  update(_time: number, delta: number): void {
    if (this.mode === "idle") return;
    const sim = this.sim;
    if (!sim) return;
    if (!this.paused && sim.outcome === "running") {
      this.acc += Math.min(delta, 200) / 1000;
      const limit = this.mode === "preview" ? 8 : 10;
      let steps = 0;
      while (this.acc >= this.stepDt && steps < limit) {
        sim.step(this.stepDt);
        this.acc -= this.stepDt;
        steps++;
        const evs = sim.drainEvents();
        for (const ev of evs) {
          this.hooks.onEvent?.(ev);
          this.fxEvent(ev);
        }
      }
    }
    this.syncUnits(delta);
    this.drawHazards();
    if (!this.ended && sim.outcome !== "running") {
      this.ended = true;
      const id = this.playId;
      this.time.delayedCall(700, () => {
        if (id !== this.playId) return;
        this.hooks.onEnd?.();
      });
    }
  }

  private spawnUnits(sim: BattleSim): void {
    for (const m of sim.mice) {
      const shadow = this.add.image(m.x, m.y + 8, ASSETS.shadow).setDepth(3).setAlpha(0.55).setScale(0.45);
      const sprite = this.add
        .image(m.x, m.y, MOUSE_TEXTURE[m.role] ?? ASSETS.mouseSword)
        .setDepth(5)
        .setScale(MOUSE_SCALE);
      this.miceGO.push({ shadow, sprite, lastX: m.x, lastY: m.y, dead: false });
    }
    for (const e of sim.enemies) {
      const tex = ENEMY_TEXTURE[e.kind] ?? ASSETS.enemyBeetle;
      const sc = ENEMY_SCALE[e.kind] ?? 0.75;
      const shadow = this.add.image(e.x, e.y + 14, ASSETS.shadow).setDepth(3).setScale(e.radius / 14).setAlpha(0.5);
      const sprite = this.add.image(e.x, e.y, tex).setDepth(5.5).setScale(sc);
      const glow = this.add.image(e.x, e.y, ASSETS.weakGlow).setDepth(5.2).setBlendMode(Phaser.BlendModes.ADD).setScale(0.7);
      glow.setVisible(e.kind === "beetle");
      this.enemyGO.push({ shadow, sprite, glow, lastX: e.x, lastY: e.y });
    }
  }

  private syncUnits(delta: number): void {
    const sim = this.sim;
    if (!sim) return;
    for (let i = 0; i < sim.mice.length; i++) {
      const m = sim.mice[i]!;
      const go = this.miceGO[i];
      if (!go) continue;
      if (!m.alive) {
        if (!go.dead) {
          go.dead = true;
          go.sprite.setTexture(MOUSE_DEAD_TEXTURE[m.role] ?? ASSETS.mouseSwordDead);
          go.sprite.setAlpha(0.85);
          this.burst(m.x, m.y, ASSETS.puff, 4, 0xdfc48a);
        }
        go.sprite.setPosition(m.x, m.y);
        go.shadow.setPosition(m.x, m.y + 8).setAlpha(0.15);
        go.sprite.setDepth(4);
        continue;
      }
      go.sprite.setPosition(m.x, m.y);
      go.shadow.setPosition(m.x, m.y + 7);
      go.sprite.setRotation(m.facing);
      go.sprite.setDepth(5 + m.y / 10000);
      if (m.flash > 0) go.sprite.setTint(0xffd0c0);
      else go.sprite.clearTint();
      if (m.attacking > 0) go.sprite.setScale(MOUSE_SCALE * 1.08);
      else go.sprite.setScale(MOUSE_SCALE);
      go.lastX = m.x;
      go.lastY = m.y;
    }
    for (let i = 0; i < sim.enemies.length; i++) {
      const e = sim.enemies[i]!;
      const go = this.enemyGO[i];
      if (!go) continue;
      if (!e.alive) {
        go.sprite.setAlpha(e.captured ? 0 : Phaser.Math.Clamp(go.sprite.alpha - delta * 0.001, 0, 1));
        go.glow.setVisible(false);
        go.shadow.setAlpha(0.1);
        if (e.captured) {
          go.sprite.setVisible(false);
          go.shadow.setVisible(false);
        }
        continue;
      }
      go.sprite.setPosition(e.x, e.y);
      go.shadow.setPosition(e.x, e.y + 14);
      go.sprite.setRotation(e.facing);
      go.sprite.setDepth(5.5 + e.y / 10000);
      if (e.kind === "beetle") {
        if (e.cracked && go.sprite.texture.key !== ASSETS.enemyBeetleCrack) {
          go.sprite.setTexture(ASSETS.enemyBeetleCrack);
        }
        const rearX = e.x - Math.cos(e.facing) * (e.radius + 2);
        const rearY = e.y - Math.sin(e.facing) * (e.radius + 2);
        const pulse = 0.55 + Math.sin(this.time.now / 220) * 0.12 + e.marked * 0.25 + (e.cracked ? 0.2 : 0);
        go.glow.setPosition(rearX, rearY).setAlpha(pulse).setScale(0.55 + e.marked * 0.2);
        go.glow.setVisible(true);
      }
      if (e.kind === "slime") {
        const wob = 1 + Math.sin(this.time.now / 140 + i) * 0.06;
        go.sprite.setScale((ENEMY_SCALE.slime ?? 0.72) * wob, (ENEMY_SCALE.slime ?? 0.72) / wob);
      }
    }
    void delta;
  }

  private drawHazards(): void {
    const sim = this.sim;
    if (!sim || !this.nets || !this.marks) return;
    this.nets.clear();
    this.marks.clear();
    // reuse poison images
    while (this.hazards.length < sim.hazards.length) {
      const im = this.add.image(0, 0, ASSETS.poison).setDepth(4.5).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
      this.hazards.push(im);
    }
    for (let i = 0; i < this.hazards.length; i++) {
      const h = sim.hazards[i];
      const im = this.hazards[i]!;
      if (!h || h.ttl <= 0 || h.kind !== "poison") {
        im.setVisible(false);
        continue;
      }
      im.setVisible(true);
      im.setPosition(h.x, h.y);
      const life = h.ttl / h.maxTtl;
      const sc = (h.r * 2) / 256;
      im.setScale(sc * (0.85 + Math.sin(this.time.now / 300) * 0.05));
      im.setAlpha(0.75 * Math.min(1, life * 1.6));
    }
    for (const h of sim.hazards) {
      if (h.kind !== "net" || h.ttl <= 0) continue;
      const a = Math.min(1, h.ttl / 0.4) * 0.9;
      this.nets.lineStyle(1.6, 0xd8fff4, a);
      for (let r = 10; r <= h.r; r += 10) {
        this.nets.strokeCircle(h.x, h.y, r);
      }
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        this.nets.lineBetween(h.x, h.y, h.x + Math.cos(ang) * h.r, h.y + Math.sin(ang) * h.r);
      }
    }
    // record-mouse mark lines, capped
    this.marks.lineStyle(1.2, 0xf0e4a8, 0.55);
    let lines = 0;
    for (const m of sim.mice) {
      if (!m.alive || m.role !== "record" || m.target < 0) continue;
      const e = sim.enemies[m.target];
      if (!e || !e.alive) continue;
      const rx = e.x - Math.cos(e.facing) * e.radius;
      const ry = e.y - Math.sin(e.facing) * e.radius;
      dashLine(this.marks, m.x, m.y, rx, ry, 7, 5);
      if (++lines >= 10) break;
    }
  }

  private fxEvent(ev: BattleEvent): void {
    if (ev.kind === "shellCrack" && ev.x !== undefined && ev.y !== undefined) {
      this.cameras.main.shake(180, 0.004);
      this.burst(ev.x, ev.y, ASSETS.spark, 10, 0xffb060);
      const ring = this.add.circle(ev.x, ev.y, 8, 0xff8a40, 0).setDepth(8);
      ring.setStrokeStyle(2, 0xffb060, 0.9);
      this.tweens.add({
        targets: ring,
        radius: 46,
        alpha: 0,
        duration: 420,
        onComplete: () => ring.destroy(),
      });
    } else if (ev.kind === "capture" && ev.x !== undefined) {
      this.burst(ev.x!, ev.y ?? 0, ASSETS.markPing, 1, 0xa0e0d0);
    }
  }

  private burst(x: number, y: number, tex: string, n: number, tint: number): void {
    for (let i = 0; i < n; i++) {
      const im = this.add.image(x, y, tex).setDepth(9).setTint(tint).setBlendMode(Phaser.BlendModes.ADD);
      const a = Math.random() * Math.PI * 2;
      const d = 12 + Math.random() * 28;
      this.tweens.add({
        targets: im,
        x: x + Math.cos(a) * d,
        y: y + Math.sin(a) * d,
        alpha: 0,
        scale: 0.2,
        duration: 280 + Math.random() * 240,
        onComplete: () => im.destroy(),
      });
    }
  }

  private rebuildDecor(sim: BattleSim): void {
    for (const d of this.deco) d.destroy();
    this.deco.length = 0;
    this.road?.destroy();
    this.road = null;
    const rng = new Rng(sim.stage.seed ^ 0x51ed);
    const w = sim.width;
    const h = sim.height;
    this.ground.setPosition(-400, -400);
    this.ground.setSize(w + 800, h + 800);
    this.cameras.main.setBounds(-80, -80, w + 160, h + 160);
    if (sim.stage.mode === "convoy") {
      this.road = this.add
        .tileSprite(0, sim.height * 0.5 - 70, w, 140, ASSETS.road)
        .setOrigin(0, 0)
        .setDepth(1)
        .setAlpha(0.85);
    }
    const count = 70;
    for (let i = 0; i < count; i++) {
      const x = rng.float(40, w - 40);
      const y = rng.float(40, h - 40);
      const pick = rng.next();
      const key = pick < 0.45 ? ASSETS.grass : pick < 0.62 ? ASSETS.fern : pick < 0.8 ? ASSETS.flower : pick < 0.92 ? ASSETS.crumb : ASSETS.rock;
      const sc = key === ASSETS.rock ? rng.float(0.7, 1.3) : rng.float(0.6, 1.2);
      const im = this.add.image(x, y, key).setDepth(key === ASSETS.rock ? 3.2 : 1.5).setScale(sc).setRotation(rng.float(-0.3, 0.3)).setAlpha(0.9);
      this.deco.push(im);
    }
  }

  /**
   * Default framing: contain the whole battlefield so the entire swarm and
   * every enemy stay in view. Never tracks or pushes in on a single clash.
   * The player may still pan / zoom manually (that sets userFramed).
   */
  fitBattlefield(sim: BattleSim): void {
    const cam = this.cameras.main;
    const vw = Math.max(1, this.scale.gameSize.width || this.scale.width || cam.width);
    const vh = Math.max(1, this.scale.gameSize.height || this.scale.height || cam.height);
    cam.setViewport(0, 0, vw, vh);
    // Leave a little margin so edge units aren't tight against the HUD.
    const margin = this.mode === "title" ? 0.96 : 0.9;
    const z = Math.min(vw / sim.width, vh / sim.height) * margin;
    cam.setZoom(Math.max(0.15, z));
    if (this.mode === "title") {
      cam.centerOn(sim.width * 0.46, sim.height * 0.5);
    } else {
      cam.centerOn(sim.width * 0.5, sim.height * 0.5);
    }
    this.exposeHook();
  }

  private exposeHook(): void {
    const w = window as Window & { __mh?: Record<string, unknown> };
    w.__mh = {
      time: () => this.sim?.time ?? 0,
      zoom: () => this.cameras.main.zoom,
      outcome: () => this.sim?.outcome ?? "idle",
      mode: () => this.mode,
      mice: () => this.sim?.livingMice() ?? 0,
      enemies: () => this.sim?.livingEnemies() ?? 0,
      view: () => ({
        scaleW: this.scale.width,
        scaleH: this.scale.height,
        camW: this.cameras.main.width,
        camH: this.cameras.main.height,
        zoom: Number(this.cameras.main.zoom.toFixed(3)),
        worldW: this.sim?.width ?? 0,
        worldH: this.sim?.height ?? 0,
        visibleW: this.cameras.main.width / this.cameras.main.zoom,
        visibleH: this.cameras.main.height / this.cameras.main.zoom,
      }),
    };
  }

  private clearUnits(): void {
    for (const g of this.miceGO) {
      g.sprite.destroy();
      g.shadow.destroy();
    }
    for (const g of this.enemyGO) {
      g.sprite.destroy();
      g.shadow.destroy();
      g.glow.destroy();
    }
    this.miceGO = [];
    this.enemyGO = [];
    this.nets?.clear();
    this.marks?.clear();
  }
}

function dashLine(
  g: Phaser.GameObjects.Graphics,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  on: number,
  off: number,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  let d = 0;
  let draw = true;
  while (d < len) {
    const seg = Math.min(draw ? on : off, len - d);
    if (draw) g.lineBetween(x0 + ux * d, y0 + uy * d, x0 + ux * (d + seg), y0 + uy * (d + seg));
    d += seg;
    draw = !draw;
  }
}
