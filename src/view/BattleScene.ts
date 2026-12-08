import { music } from "../audio/music";
import { ELITES, type EliteId } from "../sim/tide";
import Phaser from "phaser";
import { generateTextures } from "../assets/sprites";
import { ASSETS, ENEMY_TEXTURE, MOUSE_DEAD_TEXTURE, MOUSE_TEXTURE } from "../assets/manifest";
import type { BattleSim, SimEnemy } from "../sim/battle";
import { drawTerrainCanvas, PALETTE_TINT, TERRAIN_RES } from "./terrainArt";
import { Rng } from "../sim/rng";
import type { BattleEvent, BattleOutcome, CommandKind } from "../sim/types";
import { AFFIX_BIT as AB } from "../sim/affixes";
import { sfx, type Sfx } from "../audio/sfx";

export interface BattleViewHooks {
  onEvent?: (ev: BattleEvent) => void;
  onEnd?: () => void;
  onReady?: () => void;
  onWorldClick?: (x: number, y: number) => void;
  /** Fired the moment the outcome is decided, before the finale plays. */
  onOutcome?: (outcome: BattleOutcome) => void;
}

/** Hit-stop length (ms) per heavy event; ordinary bites never stop the clock. */
const HITSTOP = { shellCrack: 60, blast: 80, stomp: 100, structure: 120, bossDown: 160 } as const;
/** Screen shake tiers: [duration ms, intensity]. */
const SHAKE = { light: [130, 0.003], mid: [240, 0.0065], heavy: [340, 0.011] } as const;
/** Finale length before the debrief (ms); the player may tap to skip. */
const FINALE_MS = 2600;

interface Spark {
  im: Phaser.GameObjects.Image;
  vx: number;
  vy: number;
  life: number;
  max: number;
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

/** Side/¾-view sprites (feet at the bottom of the texture). Full rotation by facing
 *  flips them upside-down when heading left — mirror with flipX and only lean. */
const SIDE_VIEW_ENEMY = new Set(["frog", "wagon"]);

function applySideFacing(sprite: Phaser.GameObjects.Image, facing: number, wobble = 0): void {
  const left = Math.cos(facing) < 0;
  sprite.setFlipX(left);
  sprite.setRotation(Math.sin(facing) * 0.35 + wobble);
}

interface MouseGO {
  shadow: Phaser.GameObjects.Image;
  sprite: Phaser.GameObjects.Image;
  lastX: number;
  lastY: number;
  dead: boolean;
  /** Gait phase (radians) advanced by real speed. */
  phase: number;
  /** Persistent tint for affix tells (0 = none). */
  tint: number;
}

interface EnemyGO {
  shadow: Phaser.GameObjects.Image;
  sprite: Phaser.GameObjects.Image;
  glow: Phaser.GameObjects.Image;
  rareFx: Phaser.GameObjects.Image | null;
  lastX: number;
  lastY: number;
  baseScale: number;
  lastHp: number;
  hitT: number;
  phase: number;
  gone: boolean;
  /** Last white-flash time (ms) — sustained biting blinks instead of staying white. */
  flashAt: number;
  /** Health-bar jolt left (s) for large enemies. */
  barShake: number;
  /** Which 10% health bucket the bar last showed (for falling chips). */
  bucket: number;
  /** Always-on-top rim so a swarmed boss stays readable. */
  rim: Phaser.GameObjects.Image | null;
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
  /** Player speed setting (1 or 2). */
  timeScale = 1;
  /** Set while the tab is hidden; the sim must not advance behind the player's back. */
  hiddenPause = false;
  private lastHits = 0;
  /** Fewer particles, no shake, no floating text. */
  reducedFx = false;
  private ended = false;
  private deco: Phaser.GameObjects.GameObject[] = [];
  private ground!: Phaser.GameObjects.TileSprite;
  private road: Phaser.GameObjects.TileSprite | null = null;
  private terrainImg: Phaser.GameObjects.Image | null = null;
  private fx: Phaser.GameObjects.Graphics | null = null;
  private camDragging = false;
  private stopUntil = 0;
  private lastStopAt = 0;
  private sparks: Spark[] = [];
  private sparkBudget = 0;
  private slowmoMs = 0;
  private finaleAt = 0;
  private finaleDone = false;
  private lastDeath: { x: number; y: number } | null = null;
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
    // Two touch points for pinch zoom.
    this.input.addPointer(1);
    this.input.on("pointerdown", (p: Phaser.Input.Pointer) => {
      if (p.rightButtonDown() || this.awaitingNet) return;
      if (this.pinchActive()) {
        this.startPinch();
        return;
      }
      this.camDragging = true;
      this.lastPointerX = p.x;
      this.lastPointerY = p.y;
      this.downAt = { x: p.x, y: p.y, t: this.time.now };
    });
    this.input.on("pointerup", (p: Phaser.Input.Pointer) => {
      if (this.awaitingNet && p.leftButtonReleased()) {
        const wp = this.cameras.main.getWorldPoint(p.x, p.y);
        this.hooks.onWorldClick?.(wp.x, wp.y);
        this.awaitingNet = false;
      } else if (this.pinch) {
        // Lifting one finger ends the pinch; the other finger does not start a drag jump.
        this.pinch = null;
        this.lastPointerX = this.input.activePointer.x;
        this.lastPointerY = this.input.activePointer.y;
      } else if (this.downAt && Math.hypot(p.x - this.downAt.x, p.y - this.downAt.y) < 12 && this.time.now - this.downAt.t < 260) {
        // Double tap / double click: hand the framing back to the automatic camera.
        if (this.time.now - this.lastTapAt < 330 && this.sim && this.mode === "battle") {
          this.userFramed = false;
          this.fitBattlefield(this.sim);
          this.lastTapAt = 0;
        } else this.lastTapAt = this.time.now;
      }
      this.camDragging = false;
    });
    this.input.on("pointermove", (p: Phaser.Input.Pointer) => {
      if (this.pinch && this.pinchActive()) {
        this.movePinch();
        return;
      }
      if (!this.camDragging || this.awaitingNet) return;
      this.userFramed = true;
      const cam = this.cameras.main;
      cam.scrollX -= (p.x - this.lastPointerX) / cam.zoom;
      cam.scrollY -= (p.y - this.lastPointerY) / cam.zoom;
      this.lastPointerX = p.x;
      this.lastPointerY = p.y;
    });
    this.input.on("wheel", (p: Phaser.Input.Pointer, _dx: number, _dy: number, dz: number) => {
      this.userFramed = true;
      const cam = this.cameras.main;
      this.zoomAt(p.x, p.y, cam.zoom * (dz > 0 ? 0.9 : 1.1));
    });
    this.scale.on("resize", (gameSize: Phaser.Structs.Size) => {
      this.cameras.main.setViewport(0, 0, gameSize.width, gameSize.height);
      if (this.sim && !this.userFramed) this.fitBattlefield(this.sim);
    });
    this.hooks.onReady?.();
    this.exposeHook();
  }

  private pinch: { d: number; z: number } | null = null;
  private downAt: { x: number; y: number; t: number } | null = null;
  private lastTapAt = 0;
  private frameT = 0;
  private frameGoal: { x: number; y: number; z: number } | null = null;
  private boundsZoom = 0;
  /** Until this time the boss intro owns the camera. */
  private introUntil = 0;

  private pinchActive(): boolean {
    const a = this.input.pointer1;
    const b = this.input.pointer2;
    return !!a && !!b && a.isDown && b.isDown;
  }

  private startPinch(): void {
    const a = this.input.pointer1!;
    const b = this.input.pointer2!;
    this.camDragging = false;
    this.pinch = { d: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), z: this.cameras.main.zoom };
  }

  private movePinch(): void {
    const a = this.input.pointer1!;
    const b = this.input.pointer2!;
    if (!this.pinch) return;
    this.userFramed = true;
    const d = Math.max(10, Math.hypot(a.x - b.x, a.y - b.y));
    this.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, this.pinch.z * (d / this.pinch.d));
  }

  /** Zoom keeping the world point under (px, py) where it is. */
  private zoomAt(px: number, py: number, zoom: number): void {
    const cam = this.cameras.main;
    const before = cam.getWorldPoint(px, py);
    const lo = this.sim ? this.wholeZoom(this.sim) * 0.85 : 0.15;
    cam.setZoom(Phaser.Math.Clamp(zoom, Math.max(0.12, lo), 2.2));
    cam.preRender();
    const after = cam.getWorldPoint(px, py);
    cam.scrollX += before.x - after.x;
    cam.scrollY += before.y - after.y;
    if (this.sim) this.applyBounds(this.sim);
  }

  /** Zoom that contains the whole battlefield. */
  private wholeZoom(sim: BattleSim): number {
    const cam = this.cameras.main;
    return Math.min(cam.width / sim.width, cam.height / sim.height) * 0.9;
  }

  /**
   * Automatic framing during a battle: contain every living unit (not the empty
   * field), so the camera tightens as the fight converges. Never narrower than
   * the units, never wider than the whole field. Any manual pan / zoom stops it;
   * a double tap hands it back.
   */
  private autoFrame(sim: BattleSim, dt: number): void {
    const cam = this.cameras.main;
    if (this.userFramed || this.ended || this.time.now < this.introUntil) return;
    if (cam.zoomEffect.isRunning || cam.panEffect.isRunning) return;
    this.frameT -= dt;
    if (this.frameT <= 0 || !this.frameGoal) {
      this.frameT = 0.5;
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, n = 0;
      const add = (x: number, y: number) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; n++; };
      for (const m of sim.mice) if (m.alive) add(m.x, m.y);
      for (const e of sim.enemies) if (e.alive && !e.captured && !e.escaped) add(e.x, e.y);
      if (n === 0) return;
      const pad = 150;
      let bw = x1 - x0 + pad * 2;
      let bh = y1 - y0 + pad * 2;
      bw = Math.max(bw, 760);
      bh = Math.max(bh, 440);
      const whole = this.wholeZoom(sim);
      const z = Phaser.Math.Clamp(Math.min(cam.width / bw, cam.height / bh), whole, Math.max(whole, 1.1));
      this.frameGoal = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z };
    }
    const g = this.frameGoal;
    const k = 1 - Math.exp(-dt * 1.6);
    const nz = cam.zoom + (g.z - cam.zoom) * k;
    if (Math.abs(nz - cam.zoom) > 1e-4) cam.setZoom(nz);
    // Resizing the ground tile sprite every frame is not free: only when the zoom really moved.
    if (Math.abs(cam.zoom - this.boundsZoom) > 0.004) {
      this.boundsZoom = cam.zoom;
      this.applyBounds(sim);
    }
    const cx = cam.midPoint.x + (g.x - cam.midPoint.x) * k;
    const cy = cam.midPoint.y + (g.y - cam.midPoint.y) * k;
    cam.centerOn(cx, cy);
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
    this.finaleDone = false;
    this.slowmoMs = 0;
    this.stopUntil = 0;
    this.lastDeath = null;
    this.acc = 0;
    this.awaitingNet = false;
    this.rebuildDecor(sim);
    this.spawnUnits(sim);
    this.userFramed = false;
    this.pinch = null;
    this.frameGoal = null;
    this.introUntil = 0;
    this.cameras.main.panEffect.reset();
    this.cameras.main.zoomEffect.reset();
    this.fitBattlefield(sim);
    // Scale may settle one frame later (especially on first load / resize).
    this.time.delayedCall(0, () => {
      if (this.sim === sim && !this.userFramed) this.fitBattlefield(sim);
    });
    if (mode === "battle" && sim.stage.mode === "boss" && !this.reducedFx) {
      this.introUntil = this.time.now + 2400;
      this.time.delayedCall(30, () => this.bossIntro(sim));
    }
    this.exposeHook();
  }

  /** Open on the boss, three ground thumps, then pull back to the whole field. */
  private bossIntro(sim: BattleSim): void {
    const boss = sim.enemies.find((e) => e.boss && e.alive);
    if (!boss || this.sim !== sim || this.userFramed) return;
    sfx.play("stomp", { gap: 0.2 });
    if (this.reducedFx) return;
    const cam = this.cameras.main;
    const fitZ = cam.zoom;
    cam.setZoom(Math.min(1.1, fitZ * 2.2));
    this.applyBounds(sim);
    cam.centerOn(boss.x, boss.y);
    for (let i = 0; i < 3; i++) this.time.delayedCall(180 + i * 300, () => { if (this.sim === sim) this.cameras.main.shake(140, 0.006); });
    this.time.delayedCall(1250, () => {
      if (this.sim !== sim || this.userFramed) return;
      cam.pan(sim.width * 0.5, sim.height * 0.5, 900, "Sine.easeInOut");
      cam.zoomTo(fitZ, 900, "Sine.easeInOut", false, (_c: Phaser.Cameras.Scene2D.Camera, p: number) => {
        if (p >= 1 && this.sim === sim && !this.userFramed) this.fitBattlefield(sim);
      });
    });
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
    this.sparkBudget = this.reducedFx ? 4 : 18;
    if (!this.paused && !this.hiddenPause && sim.outcome === "running") {
      let k = this.mode === "battle" ? this.timeScale : 1;
      if (this.time.now < this.stopUntil) k *= 0.03;
      else if (this.mode === "battle" && this.nearVictory(sim) && this.slowmoMs < 1600) {
        // The last blow plays at a third of the speed (capped so a stubborn enemy can't drag it out).
        k *= 0.35;
        this.slowmoMs += delta;
      }
      this.acc += (Math.min(delta, 200) / 1000) * k;
      const limit = (this.mode === "preview" ? 8 : 10) * (this.mode === "battle" ? this.timeScale : 1);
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
    if (this.mode === "battle") {
      const hits = sim.stats.frontHits + sim.stats.rearHits;
      const fresh = hits - this.lastHits;
      this.lastHits = hits;
      if (fresh > 0) sfx.play("bite", { gap: 0.07, gain: Math.min(1, 0.35 + fresh * 0.05) });
      // Music heat: bites per frame, scaled, plus a floor while a boss is on the field.
      const boss = sim.stage.mode === "boss" && sim.outcome === "running" ? 0.35 : 0;
      music.intensity(sim.outcome === "running" ? Math.min(1, fresh / 8 + boss) : 0);
    } else this.lastHits = sim.stats.frontHits + sim.stats.rearHits;
    if (this.mode === "battle") this.autoFrame(sim, Math.min(0.1, delta / 1000));
    this.syncUnits(delta);
    this.drawHazards();
    this.drawTells();
    this.tickSparks(delta);
    if (!this.ended && sim.outcome !== "running") {
      this.ended = true;
      if (this.mode === "battle") {
        sfx.play(sim.outcome === "victory" ? "victory" : "defeat", { gap: 1 });
        this.startFinale(sim);
      } else {
        const id = this.playId;
        this.time.delayedCall(700, () => {
          if (id === this.playId) this.hooks.onEnd?.();
        });
      }
    }
  }

  /** Victory is one blow away: a single enemy left nearly dead, or the boss nearly down. */
  private nearVictory(sim: BattleSim): boolean {
    if (sim.stats.enemiesAlive > 2) return false;
    let low = false;
    for (const e of sim.enemies) {
      if (!e.alive) continue;
      if (sim.stage.mode === "boss" && !e.boss) continue;
      if (e.hp / e.maxHp > (e.boss ? 0.05 : 0.14)) return false;
      low = true;
    }
    return low && (sim.stage.mode === "boss" || sim.stats.enemiesAlive <= 1);
  }

  /** Big moment when the outcome lands: camera moves to where it was decided, then the debrief. */
  private startFinale(sim: BattleSim): void {
    this.finaleAt = this.time.now;
    this.finaleDone = false;
    this.hooks.onOutcome?.(sim.outcome);
    const cam = this.cameras.main;
    let focus: { x: number; y: number } | null = null;
    if (sim.outcome === "victory") focus = this.lastDeath;
    else if (sim.outcome === "timeout" || sim.outcome === "defeat") focus = centroid(sim.enemies.filter((e) => e.alive));
    else focus = centroid(sim.mice.filter((m) => m.alive));
    if (focus && !this.reducedFx && !this.userFramed) {
      const z = Phaser.Math.Clamp(cam.zoom * 1.45, cam.zoom, 1.25);
      cam.pan(focus.x, focus.y, 900, "Sine.easeInOut");
      cam.zoomTo(z, 900, "Sine.easeInOut");
    }
    if (sim.outcome === "victory" && !this.reducedFx) this.shakeTier("mid");
    const id = this.playId;
    this.time.delayedCall(this.reducedFx ? 1200 : FINALE_MS, () => {
      if (id === this.playId) this.finishFinale();
    });
  }

  /** Tap / key skip, or the timer ran out. Fires onEnd exactly once. */
  finishFinale(): void {
    if (this.finaleDone || !this.ended || this.mode !== "battle") return;
    this.finaleDone = true;
    this.hooks.onEnd?.();
  }

  private hitStop(ms: number, minGap = 0): void {
    if (this.reducedFx || this.mode !== "battle") return;
    const now = this.time.now;
    if (now - this.lastStopAt < minGap) return;
    this.lastStopAt = now;
    this.stopUntil = Math.max(this.stopUntil, now + ms);
  }

  private shakeTier(tier: keyof typeof SHAKE): void {
    if (this.reducedFx) return;
    const [ms, k] = SHAKE[tier];
    this.cameras.main.shake(ms, k);
    if (tier === "heavy" && !this.userFramed) {
      // A short zoom punch sells the weight; it returns to the same framing.
      const cam = this.cameras.main;
      const z = cam.zoom;
      cam.zoomTo(z * 1.025, 70, "Quad.easeOut", true, (_c: Phaser.Cameras.Scene2D.Camera, p: number) => {
        if (p >= 1) cam.zoomTo(z, 160, "Quad.easeIn", true);
      });
    }
  }

  /** Pooled spark: no tweens, no allocation once warm. */
  private spark(x: number, y: number, dirX: number, dirY: number, tint: number, speed = 90): void {
    if (this.sparkBudget <= 0) return;
    this.sparkBudget--;
    let sp = this.sparks.find((p) => p.life <= 0);
    if (!sp) {
      if (this.sparks.length >= 96) return;
      sp = { im: this.add.image(0, 0, ASSETS.spark).setDepth(9).setBlendMode(Phaser.BlendModes.ADD), vx: 0, vy: 0, life: 0, max: 1 };
      this.sparks.push(sp);
    }
    const a = Math.atan2(dirY, dirX) + (Math.random() - 0.5) * 1.3;
    const v = speed * (0.6 + Math.random() * 0.8);
    sp.vx = Math.cos(a) * v;
    sp.vy = Math.sin(a) * v;
    sp.max = sp.life = 0.16 + Math.random() * 0.12;
    sp.im.setPosition(x, y).setTint(tint).setVisible(true).setAlpha(1).setScale(0.55);
  }

  private tickSparks(delta: number): void {
    const dt = Math.min(0.05, delta / 1000);
    for (const p of this.sparks) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.im.setVisible(false);
        continue;
      }
      p.im.x += p.vx * dt;
      p.im.y += p.vy * dt;
      p.vx *= 0.9;
      p.vy *= 0.9;
      const t = p.life / p.max;
      p.im.setAlpha(t).setScale(0.2 + 0.4 * t);
    }
  }

  private spawnUnits(sim: BattleSim): void {
    for (const m of sim.mice) {
      const shadow = this.add.image(m.x, m.y + 8, ASSETS.shadow).setDepth(3).setAlpha(0.55).setScale(0.45);
      const sprite = this.add
        .image(m.x, m.y, MOUSE_TEXTURE[m.role] ?? ASSETS.mouseSword)
        .setDepth(5)
        .setScale(MOUSE_SCALE);
      const tint = m.af & AB.royalShell ? 0xd6dcff : m.af & AB.blastSac ? 0xffc8a8 : m.af & AB.slick ? 0xd0fff6 : m.af & AB.sprinter ? 0xfff2b8 : 0;
      if (tint) sprite.setTint(tint);
      this.miceGO.push({ shadow, sprite, lastX: m.x, lastY: m.y, dead: false, phase: Math.random() * Math.PI * 2, tint });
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
    let rim: Phaser.GameObjects.Image | null = null;
    if (e.boss) {
      // A gold halo between the swarm (depth 5.x) and the boss sprite: the boss outline always reads against a ring of mice.
      rim = this.add.image(e.x, e.y, tex).setDepth(5.45).setScale(sc * 1.08).setTintFill(0xffd27a).setAlpha(0.4);
    } else if (e.elite) {
      // Elite: a coloured outline in its affix colour, so a tide-2 field reads at a glance.
      rim = this.add.image(e.x, e.y, tex).setDepth(5.45).setScale(sc * 1.14).setTintFill(ELITES[e.elite as EliteId]?.color ?? 0xffffff).setAlpha(0.55);
    }
    this.enemyGO.push({ shadow, sprite, glow, rareFx, lastX: e.x, lastY: e.y, baseScale: sc, lastHp: e.hp, hitT: 0, phase: Math.random() * 6, gone: false, flashAt: 0, barShake: 0, bucket: 10, rim });
  }

  /** Gold ring that follows the captain mouse (veteran) while it lives. */
  private capMark: Phaser.GameObjects.Arc | null = null;

  private syncUnits(delta: number): void {
    const sim = this.sim;
    if (!sim) return;
    const dt = Math.min(0.1, delta / 1000);
    const now0 = this.time.now;
    for (let i = 0; i < sim.mice.length; i++) {
      const m = sim.mice[i]!;
      const go = this.miceGO[i];
      if (!go) continue;
      if (!m.alive) {
        if (i === sim.captainId) this.capMark?.setVisible(false);
        if (!go.dead) {
          go.dead = true;
          go.sprite.setTexture(MOUSE_DEAD_TEXTURE[m.role] ?? ASSETS.mouseSwordDead);
          go.sprite.setDepth(4);
          go.shadow.setPosition(m.x, m.y + 8).setAlpha(0.15);
          // Tumble: a little hop, a spin and a flop onto the side.
          const spin = (Math.random() < 0.5 ? -1 : 1) * (0.8 + Math.random() * 0.9);
          go.sprite.setPosition(m.x, m.y);
          applySideFacing(go.sprite, m.facing, 0);
          const tumbleFrom = go.sprite.rotation;
          if (this.reducedFx) {
            go.sprite.setAlpha(0.8).setRotation(tumbleFrom + spin);
          } else {
            this.tweens.add({ targets: go.sprite, y: m.y - 7, duration: 110, yoyo: true, ease: "Quad.Out" });
            this.tweens.add({ targets: go.sprite, rotation: tumbleFrom + spin, scaleY: MOUSE_SCALE * 0.7, alpha: 0.8, duration: 260, ease: "Quad.Out" });
            if (i % 2 === 0) this.burst(m.x, m.y, ASSETS.puff, 3, 0xdfc48a);
          }
        }
        continue;
      }
      const spd = Math.hypot(m.vx, m.vy);
      const run = Math.min(1, spd / 70);
      go.phase += dt * (6 + spd * 0.22);
      const step = Math.sin(go.phase);
      const bob = Math.abs(step) * 2.2 * run;
      let ox = 0;
      let oy = -bob;
      let sx = MOUSE_SCALE * (1 + 0.1 * run + 0.05 * step * run);
      let sy = MOUSE_SCALE * (1 - 0.06 * run - 0.04 * Math.abs(step) * run);
      let wobble = step * 0.12 * run;
      if (m.attacking > 0) {
        // Lunge forward on the bite, net mice wind up a throw.
        const k = Math.min(1, m.attacking / 0.18);
        const lunge = m.role === "net" ? -2 : 4 * k;
        ox += Math.cos(m.facing) * lunge;
        oy += Math.sin(m.facing) * lunge;
        sx *= 1 + 0.16 * k;
        sy *= 1 - 0.06 * k;
        if (m.role === "net") wobble += Math.sin(now0 / 40) * 0.35 * k;
      }
      if (m.pauseT > 0) {
        wobble = Math.sin(now0 / 110 + i) * 0.22;
        sx = sy = MOUSE_SCALE;
        oy = 0;
      }
      if (this.ended && sim.outcome === "victory" && !this.reducedFx) {
        // Victory: the survivors bounce, staggered so it ripples through the swarm.
        const t = (now0 - this.finaleAt) / 1000;
        oy -= Math.max(0, Math.sin(t * 9 - (i % 9) * 0.7)) * 7 * Math.max(0, 1 - t / 2.4);
      }
      if (m.flash > 0.11 && !go.dead && this.mode === "battle") this.spark(m.x, m.y - 4, 0, -1, 0xff6a50, 50);
      go.sprite.setPosition(m.x + ox, m.y + oy);
      if (i === sim.captainId) {
        if (!this.capMark) this.capMark = this.add.circle(m.x, m.y, 13).setStrokeStyle(2.5, 0xffd27a, 0.95).setDepth(6.2);
        this.capMark.setPosition(m.x + ox, m.y + oy).setVisible(true).setScale(1 + 0.08 * Math.sin(now0 / 160));
      }
      go.shadow.setPosition(m.x, m.y + 7).setScale(0.45 * (1 - bob * 0.05));
      applySideFacing(go.sprite, m.facing, wobble);
      go.sprite.setDepth(5 + m.y / 10000);
      if (m.flash > 0) go.sprite.setTint(0xff9a86);
      else if (go.tint) go.sprite.setTint(go.tint);
      else go.sprite.clearTint();
      go.sprite.setScale(sx, sy);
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
        go.glow.setVisible(false);
        go.rim?.setVisible(false);
        if (!go.gone) {
          go.gone = true;
          this.lastDeath = { x: e.x, y: e.y };
          if (e.boss && !e.captured) {
            this.hitStop(HITSTOP.bossDown);
            this.shakeTier("heavy");
            this.ring(e.x, e.y, 30, 220, 0xffd27a, 700, 6);
            this.burst(e.x, e.y, ASSETS.spark, 24, 0xffd27a);
          } else if (e.traits.large > 0.5 && !e.captured) {
            this.shakeTier("mid");
            this.burst(e.x, e.y, ASSETS.spark, 12, 0xffb070);
          }
          go.shadow.setAlpha(0.1);
          if (e.captured) {
            // Dragged off west by the net team, wriggling.
            go.shadow.setVisible(false);
            this.tweens.add({ targets: go.sprite, x: e.x - 90, scale: go.baseScale * 0.55, alpha: 0, duration: 1000, ease: "Quad.In" });
            this.tweens.add({ targets: go.sprite, angle: go.sprite.angle + 14, duration: 90, yoyo: true, repeat: 5 });
          } else if (e.kind !== "bomber") {
            // Belly up: sink, tilt, fade to a husk.
            this.tweens.add({ targets: go.sprite, scaleX: go.baseScale * 0.9, scaleY: go.baseScale * 0.72, rotation: go.sprite.rotation + 0.5, alpha: e.structure ? 0 : 0.35, duration: e.boss || e.structure ? 1400 : 600, ease: "Quad.Out" });
            go.sprite.setTint(0x8a8078);
          } else {
            go.sprite.setVisible(false);
          }
        }
        continue;
      }
      let kx = 0;
      let ky = 0;
      if (e.hp < go.lastHp - 0.5) {
        go.hitT = 0.09;
        const big = e.boss || e.structure || e.traits.large > 0.5;
        if (big) go.barShake = 0.18;
        // Blink white at most ~7×/s so sustained biting reads as rhythm, not a solid white blob.
        if (now - go.flashAt > 140) {
          go.flashAt = now;
          const dx = e.x - e.hitX;
          const dy = e.y - e.hitY;
          const d = Math.hypot(dx, dy) || 1;
          if (this.mode === "battle") {
            const sx0 = e.x - (dx / d) * e.radius * 0.8;
            const sy0 = e.y - (dy / d) * e.radius * 0.8;
            this.spark(sx0, sy0, -dx / d, -dy / d, e.cracked ? 0xffa050 : 0xfff0c8);
            if (big) this.spark(sx0, sy0, -dx / d, -dy / d, 0xffd27a, 120);
          }
        }
        const b = Math.floor((e.hp / e.maxHp) * 10);
        if (big && b < go.bucket && this.mode === "battle") {
          go.bucket = b;
          this.dropChip(e, b);
        }
      }
      go.lastHp = e.hp;
      go.hitT = Math.max(0, go.hitT - dt);
      go.barShake = Math.max(0, go.barShake - dt);
      const flashing = now - go.flashAt < 55 && !e.structure;
      if (flashing) {
        // Nudge away from the biter for the length of the flash.
        const dx = e.x - e.hitX;
        const dy = e.y - e.hitY;
        const d = Math.hypot(dx, dy) || 1;
        const push = e.boss || e.traits.large > 0.5 ? 1.2 : 2.4;
        kx = (dx / d) * push;
        ky = (dy / d) * push;
      }
      const es = Math.hypot(e.vx, e.vy);
      go.phase += dt * (4 + es * 0.12);
      const gait = e.structure ? 0 : Math.sin(go.phase) * Math.min(1, es / 40);
      const stunWob = e.stun > 0 ? Math.sin(this.time.now / 50) * 0.18 : 0;
      const hop = e.kind === "frog" ? Math.max(0, Math.sin(go.phase * 0.7)) * Math.min(1, es / 30) * 8 : 0;
      go.sprite.setPosition(e.x + kx, e.y + ky - hop - Math.abs(gait) * (e.kind === "ant" ? 1 : 1.6));
      go.shadow.setPosition(e.x, e.y + (e.kind === "tower" ? 4 : 14));
      if (e.structure) {
        go.sprite.setFlipX(false);
        go.sprite.setRotation(0);
      } else if (SIDE_VIEW_ENEMY.has(e.kind)) {
        applySideFacing(go.sprite, e.facing, gait * 0.07 + stunWob);
      } else {
        go.sprite.setFlipX(false);
        go.sprite.setRotation(e.facing + gait * 0.07 + stunWob);
      }
      if (e.kind !== "bomber" && e.kind !== "tower" && e.kind !== "slime") {
        const breathe = e.boss ? 1 + Math.sin(this.time.now / 600) * 0.025 : 1;
        const punch = go.hitT > 0 ? 1.05 : 1;
        go.sprite.setScale(go.baseScale * breathe * punch * (1 + gait * 0.03), go.baseScale * breathe * punch * (1 - Math.abs(gait) * 0.03));
      }
      if (flashing) go.sprite.setTintFill(0xffffff);
      else if (go.hitT > 0) go.sprite.setTint(0xffd2c0);
      else if (e.rare) go.sprite.setTint(RARE_TINT[e.kind] ?? 0xffe080);
      else go.sprite.clearTint();
      go.sprite.setDepth(5.5 + e.y / 10000);
      if (go.rim) {
        go.rim.setTexture(go.sprite.texture.key).setPosition(go.sprite.x, go.sprite.y).setRotation(go.sprite.rotation).setScale(go.sprite.scaleX * 1.08, go.sprite.scaleY * 1.08);
        go.rim.setDepth(go.sprite.depth - 0.001);
        // Cracked back: the halo turns orange and throbs — the window to strike.
        if (e.elite && !e.boss) {
          go.rim.setScale(go.sprite.scaleX * 1.14, go.sprite.scaleY * 1.14).setAlpha(0.45 + Math.sin(now / 260 + e.id) * 0.12);
        } else if (e.cracked) go.rim.setTintFill(0xff8a40).setAlpha(0.5 + Math.sin(now / 110) * 0.15);
        else go.rim.setTintFill(0xffd27a).setAlpha(0.38);
      }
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
  }

  /**
   * Attack tells, read from the sim's own timers (view only, no rule change):
   * a crab's claw arc reddens in the last 0.4 s before its sweep comes off cooldown
   * with mice in reach; a queen's stomp ring tightens in the last 0.7 s when a crowd is on her.
   */
  private lastTell: { kind: string; x: number; y: number; t: number } | null = null;

  private drawTells(): void {
    const sim = this.sim;
    const g = this.marks;
    if (!sim || !g || this.mode !== "battle" || sim.outcome !== "running") return;
    for (const e of sim.enemies) {
      if (!e.alive || e.stun > 0) continue;
      if (e.kind === "crab" && e.cd < 0.4) {
        const reach = e.attackRange + 12;
        let n = 0;
        for (const m of sim.mice) if (m.alive && Math.abs(m.x - e.x) < reach && Math.abs(m.y - e.y) < reach && ++n >= 3) break;
        if (n < 3) continue;
        const k = 1 - e.cd / 0.4;
        this.lastTell = { kind: "crab", x: e.x, y: e.y, t: this.time.now };
        g.fillStyle(0xff4020, 0.1 + 0.22 * k);
        g.slice(e.x, e.y, reach + 4, e.facing - 1.2, e.facing + 1.2, false);
        g.fillPath();
        g.lineStyle(2, 0xff6a40, 0.5 + 0.4 * k);
        g.beginPath();
        g.arc(e.x, e.y, reach + 4, e.facing - 1.2, e.facing + 1.2, false);
        g.strokePath();
      } else if (e.kind === "queen" && e.stompCd < 0.7) {
        const r = e.radius + 70;
        let n = 0;
        for (const m of sim.mice) if (m.alive && (m.x - e.x) ** 2 + (m.y - e.y) ** 2 < r * r && ++n >= 10) break;
        if (n < 10) continue;
        const k = 1 - e.stompCd / 0.7;
        this.lastTell = { kind: "queen", x: e.x, y: e.y, t: this.time.now };
        g.lineStyle(3, 0xff5030, 0.4 + 0.5 * k);
        g.strokeCircle(e.x, e.y, (e.radius + 96) * (1.25 - 0.25 * k));
        g.fillStyle(0xff3010, 0.06 + 0.12 * k);
        g.fillCircle(e.x, e.y, e.radius + 96);
      }
    }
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
        const go = this.enemyGO[e.id];
        const jolt = go && go.barShake > 0 && !this.reducedFx ? Math.sin(this.time.now / 18) * 3 * (go.barShake / 0.18) : 0;
        const y = e.y - (e.kind === "tower" ? 118 : e.radius + 26) + jolt * 0.4;
        const f = Math.max(0, e.hp / e.maxHp);
        this.marks.fillStyle(0x1a1410, 0.75);
        this.marks.fillRect(e.x + jolt - w / 2 - 2, y - 2, w + 4, 10);
        this.marks.fillStyle(e.boss ? (e.cracked ? 0xff8a40 : 0xd04a3a) : e.structure ? 0xb890e0 : 0xe07a52, 1);
        this.marks.fillRect(e.x + jolt - w / 2, y, w * f, 6);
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
    if (this.mode === "battle" || this.mode === "preview") {
      const map: Partial<Record<BattleEvent["kind"], Sfx>> = {
        shellCrack: "crack", capture: "capture", blast: "blast", sweep: "sweep", stomp: "stomp", summon: "summon",
        structure: "structure", rare: "rare", think: "think", dodge: "dodge", scream: "scream", pop: "pop",
        poison: "poison", spore: "spore", nibble: "bite",
      };
      const s = map[ev.kind];
      if (s) sfx.play(s, { gap: s === "pop" || s === "scream" ? 0.12 : 0.06 });
    }
    if (ev.kind === "shellCrack" && ev.x !== undefined && ev.y !== undefined) {
      this.shakeTier("light");
      this.hitStop(HITSTOP.shellCrack, 300);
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
      this.shakeTier("mid");
      this.hitStop(HITSTOP.blast, 200);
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
        this.shakeTier("heavy");
        this.hitStop(HITSTOP.stomp);
        this.ring(ev.x, ev.y, 30, (src?.radius ?? 54) + 110, 0xe8d8b0, 460, 6);
        this.burst(ev.x, ev.y, ASSETS.puff, 16, 0xa89878);
      } else if (src) {
        this.shakeTier("light");
        this.sweepArc(src.x, src.y, src.facing, src.attackRange + 16, 1.2);
      }
    } else if (ev.kind === "summon" && ev.x !== undefined && ev.y !== undefined) {
      this.ring(ev.x, ev.y, 20, 120, 0xc4a35a, 520, 3);
    } else if (ev.kind === "rockWarn" && ev.x !== undefined && ev.y !== undefined) {
      // Warning ring shrinking onto the impact point over the 1.6 s fuse.
      const ring = this.temp(this.add.circle(ev.x, ev.y, 120, 0xff5030, 0.08).setDepth(8));
      ring.setStrokeStyle(3, 0xff6a40, 0.9);
      this.tweens.add({ targets: ring, radius: 80, alpha: 0.6, duration: 1600 / Math.max(0.5, this.timeScale), onComplete: () => ring.destroy() });
    } else if (ev.kind === "rock" && ev.x !== undefined && ev.y !== undefined) {
      this.shakeTier("mid");
      this.hitStop(HITSTOP.blast, 200);
      const im = this.add.image(ev.x, ev.y, ASSETS.rock).setDepth(3.2).setScale(0.9).setRotation(Math.random() * 6);
      this.deco.push(im);
      this.burst(ev.x, ev.y, ASSETS.puff, 12, 0x8a7a60);
      this.ring(ev.x, ev.y, 10, 90, 0xd0b080, 360, 4);
      sfx.play("stomp", { gap: 0.1 });
    } else if (ev.kind === "structure" && ev.x !== undefined && ev.y !== undefined) {
      this.shakeTier("mid");
      this.hitStop(HITSTOP.structure);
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

  /** A chip falls off a large enemy's health bar for every 10% it loses. */
  private dropChip(e: SimEnemy, bucket: number): void {
    if (this.reducedFx) return;
    const w = Math.max(60, e.radius * 2.2);
    const y = e.y - (e.kind === "tower" ? 118 : e.radius + 26);
    const x = e.x - w / 2 + (w * (bucket + 0.5)) / 10;
    const color = e.boss ? (e.cracked ? 0xff8a40 : 0xd04a3a) : e.structure ? 0xb890e0 : 0xe07a52;
    const chip = this.temp(this.add.rectangle(x, y + 3, w / 10, 6, color).setDepth(9.2));
    this.tweens.add({ targets: chip, y: y + 34, x: x + (Math.random() - 0.5) * 18, angle: (Math.random() - 0.5) * 120, alpha: 0, duration: 520, ease: "Quad.In", onComplete: () => chip.destroy() });
  }

  private floatText(x: number, y: number, s: string, color: string): void {
    if (this.reducedFx) return;
    const tx = this.temp(
      this.add.text(x, y, s, { fontFamily: "\"MH Title\", \"Kaiti SC\", KaiTi, serif", fontSize: "16px", color, stroke: "#2a1c14", strokeThickness: 3 })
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
    if (this.reducedFx) n = Math.ceil(n / 3);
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
    this.applyBounds(sim);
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
    this.applyBounds(sim);
    if (this.mode === "title") {
      cam.centerOn(sim.width * 0.46, sim.height * 0.5);
    } else {
      cam.centerOn(sim.width * 0.5, sim.height * 0.5);
    }
    this.exposeHook();
  }

  /**
   * Camera bounds and ground always cover whatever the camera can see, so a
   * viewport wider (or taller) than the battlefield never shows a bare strip.
   */
  private applyBounds(sim: BattleSim): void {
    const cam = this.cameras.main;
    this.boundsZoom = cam.zoom;
    const visW = cam.width / cam.zoom;
    const visH = cam.height / cam.zoom;
    const bw = Math.max(sim.width + 160, visW);
    const bh = Math.max(sim.height + 160, visH);
    const bx = sim.width / 2 - bw / 2;
    const by = sim.height / 2 - bh / 2;
    cam.setBounds(bx, by, bw, bh);
    const pad = 400;
    this.ground.setPosition(Math.min(-pad, bx - pad), Math.min(-pad, by - pad));
    this.ground.setSize(Math.max(sim.width + pad * 2, bw + pad * 2), Math.max(sim.height + pad * 2, bh + pad * 2));
  }

  private exposeHook(): void {
    // QA hooks only in dev builds or with ?debug; production players never see them.
    if (!import.meta.env.DEV && !new URLSearchParams(window.location.search).has("debug")) return;
    const w = window as Window & { __mh?: Record<string, unknown> };
    w.__mh = {
      time: () => this.sim?.time ?? 0,
      zoom: () => this.cameras.main.zoom,
      outcome: () => this.sim?.outcome ?? "idle",
      mode: () => this.mode,
      mice: () => this.sim?.livingMice() ?? 0,
      tell: () => (this.lastTell && this.time.now - this.lastTell.t < 60 ? this.lastTell : null),
      captain: () => {
        const m = this.sim && this.sim.captainId >= 0 ? this.sim.mice[this.sim.captainId] : undefined;
        return m ? { x: m.x, y: m.y, alive: m.alive } : null;
      },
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
      /** Pan/zoom the camera; disables auto-fit until the next battle. */
      focus: (x: number, y: number, zoom = 1.35) => {
        this.userFramed = true;
        const cam = this.cameras.main;
        cam.setZoom(Phaser.Math.Clamp(zoom, 0.2, 2.2));
        cam.centerOn(x, y);
      },
      /** First living enemy of a kind (world pos), for framing previews. */
      enemyAt: (kind: string) => {
        const e = this.sim?.enemies.find((x) => x.alive && x.kind === kind);
        return e ? { x: e.x, y: e.y, hp: e.hp / e.maxHp } : null;
      },
            /** Pick a living mouse whose facing is mostly left; returns world pos or null. */
      leftMouse: () => {
        const sim = this.sim;
        if (!sim) return null;
        let best: { x: number; y: number; facing: number } | null = null;
        for (const m of sim.mice) {
          if (!m.alive) continue;
          if (Math.cos(m.facing) > -0.35) continue;
          if (!best || m.x < best.x) best = { x: m.x, y: m.y, facing: m.facing };
        }
        return best;
      },
      /** Fraction of living mice that share a <thresh cell with another (pair density). */
      facingAudit: () => {
        let leftOk = 0, leftBad = 0, rightOk = 0, rightBad = 0;
        const samples: { facing: number; flip: boolean; rot: number }[] = [];
        if (!this.sim) return { leftOk, leftBad, rightOk, rightBad, samples };
        for (let i = 0; i < this.sim.mice.length; i++) {
          const m = this.sim.mice[i]!;
          const go = this.miceGO[i];
          if (!m.alive || !go || go.dead) continue;
          const flip = !!go.sprite.flipX;
          const rot = go.sprite.rotation as number;
          const left = Math.cos(m.facing) < 0;
          const upright = Math.abs(rot) < 0.75;
          if (left) {
            if (flip && upright) leftOk++;
            else {
              leftBad++;
              if (samples.length < 10) samples.push({ facing: +m.facing.toFixed(2), flip, rot: +rot.toFixed(2) });
            }
          } else if (!flip && upright) rightOk++;
          else {
            rightBad++;
            if (samples.length < 10) samples.push({ facing: +m.facing.toFixed(2), flip, rot: +rot.toFixed(2) });
          }
        }
        return { leftOk, leftBad, rightOk, rightBad, samples };
      },
      overlap: (thresh = 12) => {
        const sim = this.sim;
        if (!sim) return { pairs: 0, checked: 0, insideEnemy: 0 };
        const live = sim.mice.filter((m) => m.alive);
        let pairs = 0;
        let checked = 0;
        const t2 = thresh * thresh;
        for (let i = 0; i < live.length; i++) {
          const a = live[i]!;
          for (let j = i + 1; j < live.length; j++) {
            const b = live[j]!;
            const dx = a.x - b.x;
            const dy = a.y - b.y;
            if (dx * dx + dy * dy > 40 * 40) continue;
            checked++;
            if (dx * dx + dy * dy < t2) pairs++;
          }
        }
        let insideEnemy = 0;
        for (const m of live) {
          for (const e of sim.enemies) {
            if (!e.alive || e.structure) continue;
            const dx = m.x - e.x;
            const dy = m.y - e.y;
            const min = e.radius * 0.85;
            if (dx * dx + dy * dy < min * min) insideEnemy++;
          }
        }
        return { pairs, checked, insideEnemy, live: live.length };
      },
    };
  }

  private clearUnits(): void {
    this.capMark?.destroy();
    this.capMark = null;
    for (const g of this.miceGO) {
      g.sprite.destroy();
      g.shadow.destroy();
    }
    for (const g of this.enemyGO) {
      g.sprite.destroy();
      g.shadow.destroy();
      g.glow.destroy();
      g.rareFx?.destroy();
      g.rim?.destroy();
    }
    for (const p of this.sparks) {
      p.life = 0;
      p.im.setVisible(false);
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

function centroid(list: { x: number; y: number }[]): { x: number; y: number } | null {
  if (!list.length) return null;
  let x = 0;
  let y = 0;
  for (const p of list) {
    x += p.x;
    y += p.y;
  }
  return { x: x / list.length, y: y / list.length };
}
