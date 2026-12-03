import Phaser from "phaser";
import { generateTextures } from "../assets/sprites";
import { ASSETS, ENEMY_TEXTURE, MOUSE_DEAD_TEXTURE, MOUSE_TEXTURE } from "../assets/manifest";
import type { BattleSim, SimEnemy } from "../sim/battle";
import { drawTerrainCanvas, PALETTE_TINT, TERRAIN_RES } from "./terrainArt";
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
  bomber: 0.72,
  ant: 0.62,
  crab: 0.8,
  tower: 0.85,
  queen: 0.88,
};

const RARE_TINT: Record<string, number> = {
  beetle: 0xffd86a,
  slime: 0xd8fff8,
  crab: 0xf0fff4,
  bomber: 0xffa0ff,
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
  rareFx: Phaser.GameObjects.Image | null;
  lastX: number;
  lastY: number;
  baseScale: number;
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
  private terrainImg: Phaser.GameObjects.Image | null = null;
  private fx: Phaser.GameObjects.Graphics | null = null;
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
    this.fx = this.add.graphics().setDepth(8.5);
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
    for (const e of sim.enemies) this.makeEnemyGO(e);
  }

  private makeEnemyGO(e: SimEnemy): void {
    const tex = ENEMY_TEXTURE[e.kind] ?? ASSETS.enemyBeetle;
    const sc = (ENEMY_SCALE[e.kind] ?? 0.75) * (e.rare ? 1.12 : 1);
    const shadow = this.add.image(e.x, e.y + 14, ASSETS.shadow).setDepth(3).setScale(e.radius / 14).setAlpha(0.5);
    const sprite = this.add.image(e.x, e.y, tex).setDepth(5.5).setScale(sc);
    if (e.kind === "tower") sprite.setOrigin(0.5, 0.8);
    if (e.rare) sprite.setTint(RARE_TINT[e.kind] ?? 0xffe080);
    const glow = this.add.image(e.x, e.y, ASSETS.weakGlow).setDepth(5.2).setBlendMode(Phaser.BlendModes.ADD).setScale(0.7);
    glow.setVisible(e.kind === "beetle" || e.kind === "queen");
    let rareFx: Phaser.GameObjects.Image | null = null;
    if (e.rare) {
      rareFx = this.add.image(e.x, e.y, ASSETS.weakGlow).setDepth(5.1).setBlendMode(Phaser.BlendModes.ADD).setTint(0xffe080).setScale((e.radius / 24) * 1.4);
    }
    if (this.sim && this.sim.time > 0.5) {
      // summoned mid-fight: pop in
      sprite.setScale(sc * 0.3);
      this.tweens.add({ targets: sprite, scale: sc, duration: 380, ease: "Back.Out" });
      this.burst(e.x, e.y, ASSETS.puff, 8, 0xb0a890);
    }
    this.enemyGO.push({ shadow, sprite, glow, rareFx, lastX: e.x, lastY: e.y, baseScale: sc });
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
    while (this.enemyGO.length < sim.enemies.length) this.makeEnemyGO(sim.enemies[this.enemyGO.length]!);
    const now = this.time.now;
    for (let i = 0; i < sim.enemies.length; i++) {
      const e = sim.enemies[i]!;
      const go = this.enemyGO[i];
      if (!go) continue;
      if (go.rareFx) {
        go.rareFx.setVisible(e.alive);
        go.rareFx.setPosition(e.x, e.y).setAlpha(0.45 + Math.sin(now / 180 + i) * 0.25);
      }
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
      go.shadow.setPosition(e.x, e.y + (e.kind === "tower" ? 4 : 14));
      go.sprite.setRotation(e.structure ? 0 : e.facing);
      go.sprite.setDepth(5.5 + e.y / 10000);
      if (e.kind === "beetle" || e.kind === "queen") {
        const crackTex = e.kind === "queen" ? ASSETS.enemyQueenCrack : ASSETS.enemyBeetleCrack;
        const baseTex = e.kind === "queen" ? ASSETS.enemyQueen : ASSETS.enemyBeetle;
        const want = e.cracked ? crackTex : baseTex;
        if (go.sprite.texture.key !== want) go.sprite.setTexture(want);
        const rearX = e.x - Math.cos(e.facing) * (e.radius + 2);
        const rearY = e.y - Math.sin(e.facing) * (e.radius + 2);
        const pulse = 0.55 + Math.sin(now / 220) * 0.12 + e.marked * 0.25 + (e.cracked ? 0.2 : 0);
        const gs = e.kind === "queen" ? 1.3 : 0.55;
        go.glow.setPosition(rearX, rearY).setAlpha(pulse).setScale(gs + e.marked * 0.2);
        go.glow.setVisible(true);
      }
      if (e.kind === "bomber") {
        const lit = e.fuse >= 0;
        const want = lit ? ASSETS.enemyBomberLit : ASSETS.enemyBomber;
        if (go.sprite.texture.key !== want) go.sprite.setTexture(want);
        const sw = lit ? 1 + (1.6 - e.fuse) * 0.18 + Math.sin(now / 45) * 0.06 : 1 + Math.sin(now / 300 + i) * 0.03;
        go.sprite.setScale(go.baseScale * sw);
      }
      if (e.kind === "tower") {
        go.sprite.setScale(go.baseScale * (1 + (e.poisonCd < 0.5 ? (0.5 - e.poisonCd) * 0.16 : 0)), go.baseScale);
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
    // spore lobs
    for (const h of sim.hazards) {
      if (h.kind !== "spore" || h.ttl <= 0 || h.ox === undefined || h.oy === undefined) continue;
      const k = 1 - h.ttl / h.maxTtl;
      const x = h.ox + (h.x - h.ox) * k;
      const gy = h.oy + (h.y - h.oy) * k;
      const lift = Math.sin(Math.PI * k) * 160;
      this.nets.fillStyle(0x000000, 0.22);
      this.nets.fillEllipse(x, gy + 6, 16, 7);
      this.nets.fillStyle(0xb890e0, 0.95);
      this.nets.fillCircle(x, gy - lift, 7);
      this.nets.fillStyle(0xf8f0ff, 0.9);
      this.nets.fillCircle(x - 2, gy - lift - 2, 3);
      // landing marker
      this.nets.lineStyle(1.5, 0xc8a8f0, 0.25 + k * 0.5);
      this.nets.strokeCircle(h.x, h.y, h.r * (1.2 - k * 0.2));
    }
    for (const e of sim.enemies) {
      if (!e.alive) continue;
      if (e.fuse >= 0) {
        const R = e.rare ? 110 : 84;
        const pulse = 0.35 + Math.sin(this.time.now / 60) * 0.25;
        this.nets.lineStyle(3, 0xff5a2a, pulse + 0.3);
        this.nets.strokeCircle(e.x, e.y, R);
        this.nets.fillStyle(0xff7a30, 0.06 + (1.6 - e.fuse) * 0.06);
        this.nets.fillCircle(e.x, e.y, R);
      }
      if (e.structure || e.boss || e.kind === "crab") {
        const w = Math.max(60, e.radius * 2.2);
        const y = e.y - (e.kind === "tower" ? 118 : e.radius + 26);
        const f = Math.max(0, e.hp / e.maxHp);
        this.marks.fillStyle(0x1a1410, 0.75);
        this.marks.fillRect(e.x - w / 2 - 2, y - 2, w + 4, 10);
        this.marks.fillStyle(e.boss ? (e.cracked ? 0xff8a40 : 0xd04a3a) : e.structure ? 0xb890e0 : 0xe07a52, 1);
        this.marks.fillRect(e.x - w / 2, y, w * f, 6);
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
      const ring = this.temp(this.add.circle(ev.x, ev.y, 8, 0xff8a40, 0).setDepth(8));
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
    } else if (ev.kind === "blast" && ev.x !== undefined && ev.y !== undefined) {
      this.cameras.main.shake(260, 0.008);
      const scorch = this.add.image(ev.x, ev.y, ASSETS.scorch).setDepth(1.6).setScale(1.5).setAlpha(0.85);
      this.deco.push(scorch);
      this.burst(ev.x, ev.y, ASSETS.spark, 18, 0xffa040);
      this.burst(ev.x, ev.y, ASSETS.puff, 10, 0x8a6a50);
      this.ring(ev.x, ev.y, 10, 96, 0xffc060, 380, 4);
      const flash = this.temp(this.add.circle(ev.x, ev.y, 70, 0xfff0c0, 0.7).setDepth(9).setBlendMode(Phaser.BlendModes.ADD));
      this.tweens.add({ targets: flash, alpha: 0, scale: 1.4, duration: 220, onComplete: () => flash.destroy() });
    } else if ((ev.kind === "sweep" || ev.kind === "stomp") && ev.x !== undefined && ev.y !== undefined) {
      const src = this.sim?.enemies.reduce<SimEnemy | null>((best, e) => {
        if (!e.alive) return best;
        const d = Math.hypot(e.x - ev.x!, e.y - ev.y!);
        return !best || d < Math.hypot(best.x - ev.x!, best.y - ev.y!) ? e : best;
      }, null);
      if (ev.kind === "stomp") {
        this.cameras.main.shake(320, 0.01);
        this.ring(ev.x, ev.y, 30, (src?.radius ?? 54) + 110, 0xe8d8b0, 460, 6);
        this.burst(ev.x, ev.y, ASSETS.puff, 16, 0xa89878);
      } else if (src) {
        this.cameras.main.shake(140, 0.004);
        this.sweepArc(src.x, src.y, src.facing, src.attackRange + 16, 1.2);
      }
    } else if (ev.kind === "summon" && ev.x !== undefined && ev.y !== undefined) {
      this.ring(ev.x, ev.y, 20, 120, 0xc4a35a, 520, 3);
    } else if (ev.kind === "structure" && ev.x !== undefined && ev.y !== undefined) {
      this.cameras.main.shake(300, 0.007);
      this.burst(ev.x, ev.y - 40, ASSETS.puff, 22, 0xb8a8c8);
      this.burst(ev.x, ev.y - 40, ASSETS.spark, 10, 0xd8c0f0);
      const scorch = this.add.image(ev.x, ev.y, ASSETS.scorch).setDepth(1.6).setScale(1.2).setAlpha(0.6);
      this.deco.push(scorch);
    } else if (ev.kind === "rare" && ev.x !== undefined && ev.y !== undefined) {
      this.ring(ev.x, ev.y, 12, 70, 0xffe080, 600, 3);
      this.burst(ev.x, ev.y, ASSETS.spark, 12, 0xffe080);
    } else if (ev.x !== undefined && ev.y !== undefined) {
      if (ev.kind === "think") this.floatText(ev.x, ev.y - 12, "？", "#f3e6c8");
      else if (ev.kind === "nibble") this.floatText(ev.x, ev.y - 10, "嚼嚼", "#e8d5b0");
      else if (ev.kind === "dodge") {
        this.ring(ev.x, ev.y, 4, 18, 0xc8fff4, 260, 2);
        this.floatText(ev.x, ev.y - 10, "滑", "#c8fff4");
      } else if (ev.kind === "scream") {
        this.ring(ev.x, ev.y, 6, 36, 0xfff0d0, 320, 2);
        this.floatText(ev.x, ev.y - 12, "吱！", "#fff0d0");
      } else if (ev.kind === "pop") {
        this.ring(ev.x, ev.y, 6, 34, 0xff9a50, 300, 3);
        this.burst(ev.x, ev.y, ASSETS.spark, 6, 0xffa060);
      }
    }
  }

  private floatText(x: number, y: number, s: string, color: string): void {
    const tx = this.temp(
      this.add.text(x, y, s, { fontFamily: "ZCOOL XiaoWei, serif", fontSize: "16px", color, stroke: "#2a1c14", strokeThickness: 3 })
        .setOrigin(0.5).setDepth(9.5),
    );
    this.tweens.add({ targets: tx, y: y - 22, alpha: 0, duration: 900, ease: "Quad.Out", onComplete: () => tx.destroy() });
  }

  private transient = new Set<Phaser.GameObjects.GameObject>();
  /** Short-lived FX: tracked so a scene reset never strands them on screen. */
  private temp<T extends Phaser.GameObjects.GameObject>(o: T): T {
    this.transient.add(o);
    o.once(Phaser.GameObjects.Events.DESTROY, () => this.transient.delete(o));
    return o;
  }

  private ring(x: number, y: number, r0: number, r1: number, color: number, ms: number, width: number): void {
    const ring = this.temp(this.add.circle(x, y, r0, color, 0).setDepth(8.6));
    ring.setStrokeStyle(width, color, 0.95);
    this.tweens.add({ targets: ring, radius: r1, alpha: 0, duration: ms, onComplete: () => ring.destroy() });
  }

  private sweepArc(x: number, y: number, facing: number, reach: number, half: number): void {
    const g = this.temp(this.add.graphics().setDepth(8.6));
    const state = { t: 0 };
    this.tweens.add({
      targets: state,
      t: 1,
      duration: 300,
      onUpdate: () => {
        g.clear();
        const a0 = facing - half;
        const a1 = a0 + half * 2 * Math.min(1, state.t * 1.6);
        g.fillStyle(0xffe0c0, 0.35 * (1 - state.t));
        g.slice(x, y, reach, a0, a1, false);
        g.fillPath();
        g.lineStyle(3, 0xffffff, 0.7 * (1 - state.t));
        g.beginPath();
        g.arc(x, y, reach, a0, a1, false);
        g.strokePath();
      },
      onComplete: () => g.destroy(),
    });
  }

  private burst(x: number, y: number, tex: string, n: number, tint: number): void {
    for (let i = 0; i < n; i++) {
      const im = this.temp(this.add.image(x, y, tex).setDepth(9).setTint(tint).setBlendMode(Phaser.BlendModes.ADD));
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
    this.terrainImg?.destroy();
    this.terrainImg = null;
    this.ground.setTint(PALETTE_TINT[sim.stage.palette ?? "earth"] ?? 0xffffff);
    const tc = drawTerrainCanvas(sim.stage);
    if (tc) {
      if (this.textures.exists("terrain-layer")) this.textures.remove("terrain-layer");
      this.textures.addCanvas("terrain-layer", tc);
      this.terrainImg = this.add.image(0, 0, "terrain-layer").setOrigin(0, 0).setScale(1 / TERRAIN_RES).setDepth(1.2);
    }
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
      const ground = sim.terrain.at(x, y);
      if (ground === 1 || ground === 2) continue;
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
      g.rareFx?.destroy();
    }
    this.fx?.clear();
    for (const o of [...this.transient]) o.destroy();
    this.transient.clear();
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
