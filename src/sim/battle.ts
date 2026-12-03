import { ENEMY_DEFS, ROLE_DEFS } from "./catalog";
import { dist, dist2, clamp, angleDiff, wrapAngle } from "./math";
import { Rng } from "./rng";
import { SpatialHash } from "./spatialHash";
import type {
  BattleCommand,
  BattleEvent,
  BattleOutcome,
  BattleStats,
  BoidWeights,
  CommandKind,
  EnemyKind,
  MouseRole,
  StageDef,
  Template,
  TraitVec,
} from "./types";
import { copyTraits, copyWeights, fitness } from "./traits";

export interface DeployGroup {
  template: Template;
  count: number;
}

export interface BattleConfig {
  stage: StageDef;
  deploy: DeployGroup[];
  seed?: number;
  /** Skip flavor events and keep arrays tight for validation. */
  headless?: boolean;
  /** Cap mice (validation uses fewer). */
  maxMice?: number;
  /** Decorative / title flock: never resolve a win or loss. */
  ambient?: boolean;
}

export interface SimMouse {
  id: number;
  role: MouseRole;
  templateId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  hp: number;
  maxHp: number;
  radius: number;
  speed: number;
  accel: number;
  damage: number;
  attackRange: number;
  attackCd: number;
  cd: number;
  alive: boolean;
  wing: number;
  target: number;
  retarget: number;
  flash: number;
  attacking: number;
  adapt: TraitVec;
  weights: BoidWeights;
}

export interface SimEnemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  hp: number;
  maxHp: number;
  radius: number;
  speed: number;
  accel: number;
  damage: number;
  attackRange: number;
  attackCd: number;
  cd: number;
  turnRate: number;
  alive: boolean;
  captured: boolean;
  escaped: boolean;
  cracked: boolean;
  crack: number;
  stun: number;
  poisonCd: number;
  zig: number;
  netSlow: number;
  captureProg: number;
  marked: number;
  traits: TraitVec;
  frontCone: number;
  frontArmor: number;
  rearCone: number;
  rearBonus: number;
  pathY: number;
  hop: number;
}

export interface SimHazard {
  id: number;
  kind: "poison" | "net";
  x: number;
  y: number;
  r: number;
  ttl: number;
  maxTtl: number;
  strength: number;
  owner: number;
}

const NB_CAP = 16;
const SEEK_TMP = { x: 0, y: 0 };

export class BattleSim {
  readonly stage: StageDef;
  readonly headless: boolean;
  readonly mice: SimMouse[] = [];
  readonly enemies: SimEnemy[] = [];
  readonly hazards: SimHazard[] = [];
  readonly events: BattleEvent[] = [];
  readonly stats: BattleStats;
  outcome: BattleOutcome = "running";
  time = 0;
  readonly ambient: boolean;

  scatterT = 0;
  scatterCd = 0;
  netT = 0;
  netCd = 0;
  netX = 0;
  netY = 0;
  retreat = false;
  retreatT = 0;

  readonly width: number;
  readonly height: number;

  private readonly rng: Rng;
  private readonly mouseHash: SpatialHash;
  private readonly nb = new Array<number>(NB_CAP);
  private nextHazard = 1;
  private eventCd: Record<string, number> = {};
  private recent: BattleEvent[] = [];
  private miceStart = 0;

  constructor(config: BattleConfig) {
    this.stage = config.stage;
    this.headless = !!config.headless;
    this.width = config.stage.width;
    this.height = config.stage.height;
    this.rng = new Rng(config.seed ?? config.stage.seed);
    this.mouseHash = new SpatialHash(48, 1024);
    this.stats = emptyStats();
    this.ambient = !!config.ambient;
    this.spawn(config);
    this.stats.miceStart = this.miceStart;
    this.stats.miceAlive = this.miceStart;
    this.stats.enemiesStart = this.enemies.length;
    this.stats.enemiesAlive = this.enemies.length;
  }

  canCommand(kind: CommandKind): boolean {
    if (this.outcome !== "running") return false;
    if (kind === "scatter") return this.scatterCd <= 0 && !this.retreat;
    if (kind === "netFocus") return this.netCd <= 0 && !this.retreat;
    if (kind === "retreat") return !this.retreat;
    return false;
  }

  issue(cmd: BattleCommand): boolean {
    if (!this.canCommand(cmd.kind)) return false;
    if (cmd.kind === "scatter") {
      this.scatterT = 3.6;
      this.scatterCd = 13;
      this.alert("scatter", "紧急散开！潮水正在拉开间距", 0.2);
      return true;
    }
    if (cmd.kind === "netFocus") {
      this.netT = 6.5;
      this.netCd = 14;
      this.netX = cmd.x ?? this.pickNetX();
      this.netY = cmd.y ?? this.pickNetY();
      this.alert("net", "网鼠集中——把网撒到指定位置", 0.2);
      return true;
    }
    this.retreat = true;
    this.retreatT = 0;
    this.alert("retreat", "收兵令已下。带走样本，不必再填正面", 0.2);
    return true;
  }

  step(dt: number): void {
    if (this.outcome !== "running") return;
    const t = Math.min(dt, 0.05);
    this.time += t;
    this.stats.time = this.time;
    this.scatterT = Math.max(0, this.scatterT - t);
    this.scatterCd = Math.max(0, this.scatterCd - t);
    this.netT = Math.max(0, this.netT - t);
    this.netCd = Math.max(0, this.netCd - t);
    if (this.retreat) this.retreatT += t;
    for (const k of Object.keys(this.eventCd)) {
      this.eventCd[k] = (this.eventCd[k] ?? 0) - t;
    }
    this.recent.length = 0;

    this.rebuildHash();
    this.updateMice(t);
    this.updateEnemies(t);
    this.updateHazards(t);
    this.refreshStats();
    this.checkOutcome();
  }

  drainEvents(): BattleEvent[] {
    const out = this.recent.slice();
    this.recent.length = 0;
    return out;
  }

  livingMice(): number {
    let n = 0;
    for (const m of this.mice) if (m.alive) n++;
    return n;
  }

  livingEnemies(): number {
    let n = 0;
    for (const e of this.enemies) if (e.alive && !e.captured && !e.escaped) n++;
    return n;
  }

  capturedCount(): number {
    let n = 0;
    for (const e of this.enemies) if (e.captured) n++;
    return n;
  }


  /**
   * Two sword wings on the north and south, shields as a center head,
   * nets / record mice slightly behind. Role-banded rows (all swords on
   * top) made the rematch look like a single northern blob instead of a pincer.
   */
  private layoutSpawn(): void {
    const marginY = 80;
    const spawnW = 360;
    const spawnX0 = 200;
    const span = this.height - marginY * 2;
    const swords = this.mice.filter((m) => m.role === "sword");
    const half = Math.ceil(swords.length / 2);
    for (let i = 0; i < swords.length; i++) {
      swords[i]!.wing = i < half ? 1 : -1;
    }
    const north = swords.filter((m) => m.wing > 0);
    const south = swords.filter((m) => m.wing < 0);
    const shields = this.mice.filter((m) => m.role === "shield");
    const nets = this.mice.filter((m) => m.role === "net");
    const records = this.mice.filter((m) => m.role === "record");
    this.placeBand(north, spawnX0, spawnW, marginY, span * 0.4);
    this.placeBand(south, spawnX0, spawnW, marginY + span * 0.6, span * 0.4);
    this.placeBand(shields, spawnX0 + 70, spawnW * 0.85, marginY + span * 0.32, span * 0.36);
    this.placeBand(nets, spawnX0 - 10, spawnW * 0.8, marginY + span * 0.38, span * 0.24);
    this.placeBand(records, spawnX0 - 40, spawnW * 0.7, marginY + span * 0.4, span * 0.2);
  }

  private placeBand(mice: SimMouse[], x0: number, w: number, y0: number, h: number): void {
    const n = mice.length;
    if (n === 0) return;
    const cols = Math.max(2, Math.round(Math.sqrt(n * (w / Math.max(h, 1)))));
    const rows = Math.max(1, Math.ceil(n / cols));
    for (let i = 0; i < n; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const m = mice[i]!;
      m.x = clamp(x0 + ((col + 0.5) / cols) * w, 40, this.width * 0.45);
      m.y = clamp(y0 + ((row + 0.5) / rows) * h, 60, this.height - 60);
    }
  }

  private spawn(config: BattleConfig): void {
    const cap = config.maxMice ?? 512;
    let remain = cap;
    const groups = config.deploy;
    const totalReq = groups.reduce((s, g) => s + g.count, 0);
    const scale = totalReq > cap ? cap / totalReq : 1;

    const marginY = 80;
    const spawnW = 360;
    const spawnX0 = 200;
    let spawned = 0;
    const planned = Math.min(cap, Math.round(totalReq * scale) || cap);
    const cols = 20;
    const rows = Math.max(1, Math.ceil(planned / cols));

    for (const g of groups) {
      const n = Math.max(0, Math.min(remain, Math.round(g.count * scale)));
      const role = g.template.role;
      const def = ROLE_DEFS[role];
      for (let i = 0; i < n; i++) {
        const col = spawned % cols;
        const row = Math.floor(spawned / cols);
        const jitterx = this.rng.float(-8, 8);
        const jittery = this.rng.float(-8, 8);
        const x = spawnX0 + (col + 0.5) / cols * spawnW + jitterx;
        const span = this.height - marginY * 2;
        const y = marginY + (row + 0.5) / rows * span + jittery;
        const m: SimMouse = {
          id: spawned,
          role,
          templateId: g.template.id,
          x: clamp(x, 40, this.width * 0.45),
          y: clamp(y, 60, this.height - 60),
          vx: this.rng.float(20, 48),
          vy: this.rng.float(-8, 8),
          facing: 0,
          hp: def.hp,
          maxHp: def.hp,
          radius: def.radius,
          speed: def.speed * (0.94 + this.rng.float(0, 0.12)),
          accel: def.accel,
          damage: def.damage,
          attackRange: def.attackRange,
          attackCd: def.attackCd,
          cd: this.rng.float(0, def.attackCd),
          alive: true,
          wing: this.rng.next() < 0.5 ? -1 : 1,
          target: -1,
          retarget: 0,
          flash: 0,
          attacking: 0,
          adapt: copyTraits(g.template.adapt),
          weights: copyWeights(g.template.weights),
        };
        // Mutation tweaks already baked into weights/adapt of the template.
        this.mice.push(m);
        spawned++;
        remain--;
      }
    }
    this.miceStart = spawned;
    this.layoutSpawn();

    // Enemies on the eastern third. Wagons start mid-west and run east.
    const kinds = config.stage.enemies;
    let ei = 0;
    const east = this.width * 0.62;
    for (const wave of kinds) {
      const def = ENEMY_DEFS[wave.kind];
      const spread = wave.spread ?? 140;
      for (let i = 0; i < wave.count; i++) {
        let x: number;
        let y: number;
        if (wave.kind === "wagon") {
          x = this.width * 0.42 + i * 110 + this.rng.float(-20, 20);
          y = this.height * 0.5 + this.rng.float(-40, 40) + (i - wave.count / 2) * 18;
        } else if (config.stage.mode === "capture") {
          x = this.width * 0.55 + this.rng.float(-spread, spread);
          y = this.height * 0.5 + this.rng.float(-spread * 1.1, spread * 1.1);
        } else {
          const line = wave.count <= 1 ? 0 : i / (wave.count - 1) - 0.5;
          x = (wave.x ?? east) + this.rng.float(-spread * 0.35, spread * 0.55);
          y = (wave.y ?? this.height * 0.5) + line * spread * 2 + this.rng.float(-30, 30);
        }
        y = clamp(y, 80, this.height - 80);
        x = clamp(x, 200, this.width - 80);
        const e: SimEnemy = {
          id: ei++,
          kind: wave.kind,
          x,
          y,
          vx: wave.kind === "wagon" ? 30 : 0,
          vy: 0,
          facing: wave.kind === "wagon" ? 0 : Math.PI,
          hp: def.hp,
          maxHp: def.hp,
          radius: def.radius,
          speed: def.speed,
          accel: def.accel,
          damage: def.damage,
          attackRange: def.attackRange,
          attackCd: def.attackCd,
          cd: this.rng.float(0, 0.8),
          turnRate: def.turnRate,
          alive: true,
          captured: false,
          escaped: false,
          cracked: false,
          crack: 0,
          stun: 0,
          poisonCd: this.rng.float(1.2, 3.2),
          zig: this.rng.float(0, Math.PI * 2),
          netSlow: 0,
          captureProg: 0,
          marked: 0,
          traits: { ...def.traits },
          frontCone: def.frontCone,
          frontArmor: def.frontArmor,
          rearCone: def.rearCone,
          rearBonus: def.rearBonus,
          pathY: y,
          hop: 0,
        };
        this.enemies.push(e);
      }
    }
  }

  private rebuildHash(): void {
    this.mouseHash.clear();
    for (const m of this.mice) {
      if (!m.alive) continue;
      this.mouseHash.insert(m.id, m.x, m.y);
    }
  }

  private updateMice(dt: number): void {
    const sepR = 26;
    for (const m of this.mice) {
      if (!m.alive) continue;
      m.cd = Math.max(0, m.cd - dt);
      m.flash = Math.max(0, m.flash - dt);
      m.attacking = Math.max(0, m.attacking - dt);
      m.retarget -= dt;

      if (this.retreat) {
        this.steerToward(m, 40, m.y, 1.2, dt);
        this.integrate(m, dt);
        if (m.x < 70 && this.retreatT > 2.2) {
          // safe
        }
        continue;
      }

      if (m.retarget <= 0 || m.target < 0 || !this.enemyLive(m.target)) {
        m.target = this.pickTarget(m);
        m.retarget = 0.18 + this.rng.float(0, 0.12);
      }

      const w = m.weights;
      let fx = 0;
      let fy = 0;

      // Boids among mice
      const nN = this.mouseHash.query(m.x, m.y, 46, m.id, this.nb);
      let sx = 0, sy = 0, sc = 0;
      let ax = 0, ay = 0, ac = 0;
      let cx = 0, cy = 0, cc = 0;
      const capN = Math.min(nN, 12);
      let sepMul = w.separation * (this.scatterT > 0 ? 2.8 : 1);
      if (w.preSpread > 0.3 && this.poisonAhead(m, 160)) {
        sepMul += w.preSpread * 1.4;
      }
      for (let i = 0; i < capN; i++) {
        const o = this.mice[this.nb[i]!]!;
        if (!o.alive) continue;
        const dx = m.x - o.x;
        const dy = m.y - o.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 1e-4) continue;
        const d = Math.sqrt(d2);
        if (d < sepR) {
          const s = (sepR - d) / sepR;
          sx += (dx / d) * s;
          sy += (dy / d) * s;
          sc++;
        }
        if (d < 44) {
          ax += o.vx;
          ay += o.vy;
          ac++;
          cx += o.x;
          cy += o.y;
          cc++;
        }
      }
      if (sc > 0) {
        fx += (sx / sc) * 220 * sepMul;
        fy += (sy / sc) * 220 * sepMul;
      }
      if (ac > 0) {
        ax /= ac;
        ay /= ac;
        fx += ax * 0.9 * w.alignment;
        fy += ay * 0.9 * w.alignment;
      }
      let cohMul = this.scatterT > 0 ? 0.15 : 1;
      const tgt = m.target >= 0 ? this.enemies[m.target] : undefined;
      if (tgt && m.weights.flank > 0.3 && this.isBehind(m, tgt)) cohMul *= 0.2;
      if (cc > 0) {
        cx = cx / cc - m.x;
        cy = cy / cc - m.y;
        fx += cx * 0.55 * w.cohesion * cohMul;
        fy += cy * 0.55 * w.cohesion * cohMul;
      }

      // Role frontline bias: shields press east, records linger west of flock
      if (Math.abs(w.frontline) > 0.05) {
        fx += w.frontline * 28;
      }

      // Danger / poison
      for (const h of this.hazards) {
        if (h.kind !== "poison" || h.ttl <= 0) continue;
        const d = dist(m.x, m.y, h.x, h.y);
        const avoidR = h.r + 36 + w.danger * 40 + w.preSpread * 30;
        if (d < avoidR && d > 0.1) {
          const fall = (avoidR - d) / avoidR;
          const k = 260 * (0.25 + w.danger) * fall * fall;
          fx += ((m.x - h.x) / d) * k;
          fy += ((m.y - h.y) / d) * k;
        }
      }

      // Seek / flank / intercept
      const target = m.target >= 0 ? this.enemies[m.target] : undefined;
      if (target && target.alive && !target.captured && !target.escaped) {
        const seek = this.seekPoint(m, target);
        fx += seek.x * 210 * w.seek;
        fy += seek.y * 210 * w.seek;

        // Keep a little pressure off the solid body
        const dBody = dist(m.x, m.y, target.x, target.y);
        const minD = target.radius + m.radius - 1;
        if (dBody < minD && dBody > 0.01) {
          const push = (minD - dBody) / minD;
          fx += ((m.x - target.x) / dBody) * 280 * push;
          fy += ((m.y - target.y) / dBody) * 280 * push;
        }
      } else if (this.enemies.length === 0) {
        const cx = this.width * 0.42;
        const cy = this.height * 0.5;
        const dx = m.x - cx;
        const dy = m.y - cy;
        fx += -dy * 0.22 - dx * 0.04;
        fy += dx * 0.22 - dy * 0.04;
      } else {
        fx += 20;
      }

      // Soft bounds
      if (m.x < 40) fx += 80;
      if (m.x > this.width - 40) fx -= 80;
      if (m.y < 50) fy += 90;
      if (m.y > this.height - 50) fy -= 90;

      // Integrate
      m.vx += fx * dt;
      m.vy += fy * dt;
      const spd = Math.hypot(m.vx, m.vy);
      const maxS = m.speed * (this.scatterT > 0 ? 1.12 : 1);
      if (spd > maxS) {
        const s = maxS / spd;
        m.vx *= s;
        m.vy *= s;
      }
      // damping toward controllable accel
      const maxStep = m.accel * dt;
      // already applied as force; extra damping
      m.vx *= 0.92;
      m.vy *= 0.92;
      // ensure we don't stall: if force was large, velocity already added
      void maxStep;
      this.integrate(m, dt);

      if (target && target.alive && !target.captured && !target.escaped) {
        this.tryAct(m, target, dt);
      }
    }
  }


  private seekPoint(m: SimMouse, e: SimEnemy): { x: number; y: number } {
    const w = m.weights;
    const fx = Math.cos(e.facing);
    const fy = Math.sin(e.facing);
    const px = -fy;
    const py = fx;
    const rx = m.x - e.x;
    const ry = m.y - e.y;
    const along = rx * fx + ry * fy;
    const sideNow = rx * px + ry * py;
    let tx = e.x;
    let ty = e.y;

    // Intercept prediction, especially for net mice / mobile targets
    const pred = 0.15 + w.intercept * 0.85;
    if (w.intercept > 0.15 && (m.role === "net" || e.kind === "slime" || e.kind === "wagon")) {
      tx = e.x + e.vx * pred;
      ty = e.y + e.vy * pred;
      if (m.role === "net" && this.netT > 0) {
        tx = this.netX * 0.35 + tx * 0.65;
        ty = this.netY * 0.35 + ty * 0.65;
      }
      if (e.kind === "slime" || e.kind === "wagon") {
        const ahead = e.radius + 50 + w.intercept * 36;
        const spd = Math.hypot(e.vx, e.vy) || 1;
        const dx = e.vx / spd;
        const dy = e.vy / spd;
        const qx = -dy;
        const qy = dx;
        tx = e.x + dx * ahead + qx * m.wing * (18 + (m.id % 5) * 8);
        ty = e.y + dy * ahead + qy * m.wing * (18 + (m.id % 5) * 8);
      }
    } else if (m.role === "record") {
      tx = e.x - fx * 90 - 30;
      ty = e.y + m.wing * 40;
    } else if (m.role === "shield") {
      // Hold the face so swords can slip around.
      tx = e.x + fx * (e.radius + 8);
      ty = e.y + m.wing * 10;
    } else {
      // Flank / weak-spot: swing wide of THIS beetle, then curl onto the rear.
      // Target assignment already sends each wing to its half of the line,
      // so the two rivers stay visible without a full-column detour.
      const flank = w.flank + w.weakspot * 0.45;
      const rearHitX = e.x - fx * (e.radius + m.radius - 1);
      const rearHitY = e.y - fy * (e.radius + m.radius - 1);
      if (flank > 0.22 && (e.kind === "beetle" || w.weakspot > 0.35)) {
        const sideClear = e.radius + 52 + Math.min(36, flank * 16);
        const onSide = sideNow * m.wing > e.radius * 0.3;
        const behind = along < -e.radius * 0.05;
        if (behind && onSide) {
          tx = rearHitX + px * m.wing * 6;
          ty = rearHitY + py * m.wing * 6;
        } else if (onSide) {
          tx = rearHitX + px * m.wing * 10;
          ty = rearHitY + py * m.wing * 10;
        } else {
          // Still in the front cone: peel out on this wing, do not cross the face.
          // While far away, aim even wider so the two rivers read at a glance.
          const extra = along > e.radius * 3 ? 36 : 0;
          tx = e.x + px * m.wing * (sideClear + extra) + fx * Math.min(8, along * 0.15);
          ty = e.y + py * m.wing * (sideClear + extra) + fy * Math.min(8, along * 0.15);
        }
      } else {
        // Untrained: insist on the glowing front. Wrapping is incidental, not a tactic.
        tx = e.x + fx * (e.radius + 4);
        ty = e.y + (m.wing * 6);
      }
    }

    const dx = tx - m.x;
    const dy = ty - m.y;
    const d = Math.hypot(dx, dy) || 1;
    SEEK_TMP.x = dx / d;
    SEEK_TMP.y = dy / d;
    return SEEK_TMP;
  }

  private tryAct(m: SimMouse, e: SimEnemy, dt: number): void {
    const d = dist(m.x, m.y, e.x, e.y);
    if (m.role === "record") {
      if (d < m.attackRange + e.radius) {
        e.marked = Math.min(1.4, e.marked + dt * 0.35);
        m.attacking = 0.2;
      }
      return;
    }
    if (m.role === "net") {
      if (m.cd <= 0 && d < m.attackRange + e.radius + (m.weights.intercept > 0.5 ? 18 : 0)) {
        this.throwNet(m, e);
      }
      return;
    }
    if (d <= m.attackRange + e.radius && m.cd <= 0) {
      if (
        m.role === "sword" &&
        e.kind === "beetle" &&
        !e.cracked &&
        m.weights.flank + m.weights.weakspot > 0.4 &&
        this.attackAngle(m, e) < e.frontCone * 0.9
      ) {
        // Trained swords refuse to waste teeth on the face.
        return;
      }
      this.melee(m, e);
    }
  }

  private melee(m: SimMouse, e: SimEnemy): void {
    m.cd = m.attackCd;
    m.attacking = 0.18;
    const ang = this.attackAngle(m, e);
    const mul = this.angleMultiplier(e, ang, this.crackSkill(m));
    const fit = fitness(m.adapt, e.traits);
    let dmg = m.damage * mul * (1 + 0.55 * fit);
    if (e.marked > 0.2) dmg *= 1 + e.marked * 0.25;
    if (m.weights.capture > 0.4 && e.hp < e.maxHp * 0.38) {
      dmg *= 0.35; // hold the blade for a live capture
    }
    // weird mutation: fear of shells
    if (m.adapt.armor < 0 && e.traits.armor > 0.5) dmg *= 0.4;

    e.hp -= dmg;
    if (e.kind === "beetle" && ang > Math.PI - e.rearCone) {
      this.stats.rearHits++;
      e.crack += dmg * 0.65;
      if (!e.cracked && e.crack > e.maxHp * 0.18 && this.crackSkill(m) > 0.28) {
        e.cracked = true;
        e.stun = 0.7;
        e.frontArmor = Math.min(1, e.frontArmor + 0.45);
        this.alert("crack", "侧后甲壳裂开了！", 2.4, e.x, e.y, "shellCrack");
      } else if (!this.headless && this.stats.rearHits === 8) {
        this.alert("flank", "它们绕到后面去了", 8, e.x, e.y);
      }
    } else if (ang < e.frontCone) {
      this.stats.frontHits++;
      if (!this.headless && this.stats.frontHits === 12) {
        this.alert("front", "正面几乎咬不动。甲壳在反光。", 8, e.x, e.y);
      }
    }

    if (e.hp <= 0) this.killEnemy(e, "kill");
  }

  private throwNet(m: SimMouse, e: SimEnemy): void {
    m.cd = m.attackCd * (this.netT > 0 ? 0.75 : 1);
    m.attacking = 0.3;
    const pred = 0.2 + m.weights.intercept * 0.5;
    const nx = e.x + e.vx * pred;
    const ny = e.y + e.vy * pred;
    this.hazards.push({
      id: this.nextHazard++,
      kind: "net",
      x: nx,
      y: ny,
      r: 38 + m.weights.intercept * 10,
      ttl: 2.6,
      maxTtl: 2.6,
      strength: 0.45 + m.weights.intercept * 0.3 + m.weights.capture * 0.2,
      owner: m.id,
    });
    e.netSlow = Math.max(e.netSlow, 0.55 + m.weights.intercept * 0.25);
    const canCapture = this.stage.mode === "capture" || m.weights.capture > 0.45;
    if (canCapture) {
      e.captureProg += 0.1 + m.weights.capture * 0.16 + (e.hp < e.maxHp * 0.7 ? 0.1 : 0);
      if (e.hp < e.maxHp * 0.55 && m.weights.capture > 0.4) e.captureProg += 0.08;
    }
    this.stats.netsLanded++;
    if (canCapture && e.captureProg >= 1 && e.hp > 0) {
      this.killEnemy(e, "capture");
    } else if (!this.headless && this.stats.netsLanded === 3) {
      this.alert("nets", "拦截网已经张开", 6, nx, ny);
    }
  }

  private attackAngle(m: SimMouse, e: SimEnemy): number {
    // Angle between enemy facing and the vector toward the mouse.
    const a = Math.atan2(m.y - e.y, m.x - e.x);
    return Math.abs(angleDiff(a, e.facing));
  }

  private angleMultiplier(e: SimEnemy, ang: number, skill = 0): number {
    if (e.cracked) {
      if (ang < e.frontCone) return Math.max(0.5, e.frontArmor + skill * 0.2);
      return 1.25 + skill * 0.35;
    }
    if (ang < e.frontCone) return e.frontArmor;
    if (ang > Math.PI - e.rearCone) {
      // Being behind is not enough — untrained mice don't know where the seam is.
      const unskilled = 0.16;
      return unskilled + (e.rearBonus - unskilled) * clamp(skill, 0, 1);
    }
    const t = (ang - e.frontCone) / Math.max(0.1, Math.PI - e.rearCone - e.frontCone);
    const side = e.frontArmor + (0.85 - e.frontArmor) * clamp(t, 0, 1);
    return side * (0.7 + 0.45 * skill);
  }

  private crackSkill(m: SimMouse): number {
    return clamp(m.weights.flank * 0.45 + m.weights.weakspot * 0.4 + m.adapt.armor * 0.35 + m.adapt.weakspot * 0.25, 0, 1.2);
  }

  isBehind(m: SimMouse, e: SimEnemy): boolean {
    const ang = this.attackAngle(m, e);
    return ang > Math.PI - e.rearCone - 0.2;
  }

  private updateEnemies(dt: number): void {
    for (const e of this.enemies) {
      if (!e.alive || e.captured || e.escaped) continue;
      e.cd = Math.max(0, e.cd - dt);
      e.stun = Math.max(0, e.stun - dt);
      e.netSlow = Math.max(0, e.netSlow - dt * 0.25);
      e.marked = Math.max(0, e.marked - dt * 0.05);
      e.poisonCd = Math.max(0, e.poisonCd - dt);
      e.hop = Math.max(0, e.hop - dt);

      const slow = e.netSlow > 0 ? Math.max(0.28, 1 - e.netSlow) : 1;
      const maxS = e.speed * slow * (e.stun > 0 ? 0.15 : 1);

      if (e.kind === "wagon") {
        this.updateWagon(e, dt, maxS);
      } else if (e.kind === "slime") {
        this.updateSlime(e, dt, maxS);
      } else if (e.kind === "frog") {
        this.updateFrog(e, dt, maxS);
      } else {
        this.updateBeetle(e, dt, maxS);
      }

      // Bite nearby mice in front
      if (e.cd <= 0 && e.stun <= 0) {
        this.tryBite(e);
      }

      // Bounds
      e.x = clamp(e.x, 30, this.width - 20);
      e.y = clamp(e.y, 50, this.height - 50);
      if (e.vx * e.vx + e.vy * e.vy > 4) {
        e.facing = wrapAngle(e.facing);
      }
    }
  }

  private updateBeetle(e: SimEnemy, dt: number, maxS: number): void {
    const c = this.localMouseCentroid(e.x, e.y, 220);
    let desired = e.facing;
    if (c) desired = Math.atan2(c.y - e.y, c.x - e.x);
    const diff = angleDiff(desired, e.facing);
    const turn = clamp(diff, -e.turnRate * dt, e.turnRate * dt);
    e.facing = wrapAngle(e.facing + turn);
    const go = Math.cos(Math.abs(diff)) > 0.2 && e.stun <= 0;
    const acc = e.accel * (go ? 1 : 0.3);
    e.vx += Math.cos(e.facing) * acc * dt;
    e.vy += Math.sin(e.facing) * acc * dt;
    this.limitVel(e, maxS);
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    e.vx *= 0.9;
    e.vy *= 0.9;
  }

  private updateSlime(e: SimEnemy, dt: number, maxS: number): void {
    e.zig += dt * (2.6 + this.rng.float(0, 0.8));
    const c = this.localMouseCentroid(e.x, e.y, 260);
    let ax = Math.cos(e.zig) * 1.2;
    let ay = Math.sin(e.zig * 1.7) * 1.2;
    if (this.stage.mode === "capture" && e.hp < e.maxHp * 0.5) {
      // flee east
      ax += 1.6;
      ay += (this.height * 0.5 - e.y) * 0.002;
    } else if (c) {
      const d = dist(e.x, e.y, c.x, c.y);
      if (d < 70) {
        ax -= (c.x - e.x) / (d + 1) * 1.4;
        ay -= (c.y - e.y) / (d + 1) * 1.4;
      } else if (d > 160) {
        ax += (c.x - e.x) / d * 0.5;
        ay += (c.y - e.y) / d * 0.5;
      }
    }
    e.vx += ax * e.accel * dt;
    e.vy += ay * e.accel * dt;
    this.limitVel(e, maxS);
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    e.vx *= 0.96;
    e.vy *= 0.96;
    if (e.vx * e.vx + e.vy * e.vy > 8) e.facing = Math.atan2(e.vy, e.vx);
  }

  private updateFrog(e: SimEnemy, dt: number, maxS: number): void {
    const c = this.localMouseCentroid(e.x, e.y, 240);
    if (c && e.stun <= 0) {
      const desired = Math.atan2(c.y - e.y, c.x - e.x);
      const diff = angleDiff(desired, e.facing);
      e.facing = wrapAngle(e.facing + clamp(diff, -e.turnRate * dt, e.turnRate * dt));
      if (e.hop <= 0) {
        e.vx += Math.cos(e.facing) * 90;
        e.vy += Math.sin(e.facing) * 90;
        e.hop = 0.85;
      }
    }
    if (e.poisonCd <= 0) {
      const dens = this.localMouseCentroid(e.x, e.y, 150);
      const px = dens ? dens.x : e.x + Math.cos(e.facing) * 50;
      const py = dens ? dens.y : e.y + Math.sin(e.facing) * 50;
      this.hazards.push({
        id: this.nextHazard++,
        kind: "poison",
        x: px,
        y: py,
        r: 78,
        ttl: 5.4,
        maxTtl: 5.4,
        strength: 9,
        owner: e.id,
      });
      e.poisonCd = 4.6;
      this.alert("poison", "毒雾升起！扎堆的批次正在付钱", 5, px, py, "poison");
    }
    this.limitVel(e, maxS);
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    e.vx *= 0.86;
    e.vy *= 0.86;
  }

  private updateWagon(e: SimEnemy, dt: number, maxS: number): void {
    // Drive east along a dirt road, slight y spring back to pathY
    const desired = 0; // facing east
    const diff = angleDiff(desired, e.facing);
    e.facing = wrapAngle(e.facing + clamp(diff, -e.turnRate * dt, e.turnRate * dt));
    e.vx += Math.cos(e.facing) * e.accel * dt * 1.4;
    e.vy += (e.pathY - e.y) * 0.8 * dt * 8 + Math.sin(e.facing) * e.accel * dt * 0.2;
    this.limitVel(e, maxS);
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    e.vx *= 0.94;
    e.vy *= 0.9;
    if (e.x > this.width - 36) {
      e.escaped = true;
      e.alive = false;
      this.stats.escaped++;
      this.alert("escape", "一辆辎重车跑出了东侧路口", 3, e.x, e.y, "objective");
    }
  }

  private tryBite(e: SimEnemy): void {
    let hit = 0;
    const range = e.attackRange + 8;
    const r2 = range * range;
    const cap = e.kind === "beetle" ? 5 : e.kind === "frog" ? 4 : 3;
    const cone = e.kind === "slime" ? 2.4 : e.kind === "beetle" ? 1.25 : 1.1;
    const fx = Math.cos(e.facing);
    const fy = Math.sin(e.facing);
    for (const m of this.mice) {
      if (!m.alive) continue;
      const d2 = dist2(m.x, m.y, e.x, e.y);
      if (d2 > r2) continue;
      const ang = Math.abs(angleDiff(Math.atan2(m.y - e.y, m.x - e.x), e.facing));
      if (ang > cone) continue;
      this.hurtMouse(m, e, e.damage * (ang < 0.5 ? 1 : 0.75));
      if (e.kind === "beetle") {
        m.vx += fx * 70;
        m.vy += fy * 70;
      }
      hit++;
      if (hit >= cap) break;
    }
    if (hit > 0) e.cd = e.attackCd;
  }

  private hurtMouse(m: SimMouse, e: SimEnemy, dmg: number): void {
    m.hp -= dmg;
    m.flash = 0.14;
    if (m.hp <= 0) {
      m.alive = false;
      m.hp = 0;
      this.stats.miceAlive = Math.max(0, this.stats.miceAlive - 1);
      // Failure sample: especially informative if eaten by a beetle from the front
      this.stats.samplesFailure += 1;
      if (e.kind === "beetle") {
        const ang = this.attackAngle(m, e);
        if (ang < e.frontCone) this.stats.samplesFailure += 0; // already counted
      }
    }
  }

  private updateHazards(dt: number): void {
    for (const h of this.hazards) {
      if (h.ttl <= 0) continue;
      h.ttl -= dt;
      if (h.kind === "poison") {
        const r2 = h.r * h.r;
        for (const m of this.mice) {
          if (!m.alive) continue;
          if (dist2(m.x, m.y, h.x, h.y) <= r2) {
            const fall = 1 - Math.sqrt(dist2(m.x, m.y, h.x, h.y)) / h.r;
            m.hp -= h.strength * dt * (0.45 + fall);
            m.flash = 0.1;
            if (m.hp <= 0) {
              m.alive = false;
              m.hp = 0;
              this.stats.poisonDeaths++;
              this.stats.samplesFailure++;
            }
          }
        }
      } else if (h.kind === "net") {
        for (const e of this.enemies) {
          if (!e.alive || e.captured || e.escaped) continue;
          if (dist(e.x, e.y, h.x, h.y) <= h.r + e.radius * 0.4) {
            e.netSlow = Math.max(e.netSlow, h.strength);
            e.vx *= 0.9;
            e.vy *= 0.9;
          }
        }
      }
    }
  }

  private killEnemy(e: SimEnemy, how: "kill" | "capture"): void {
    if (!e.alive) return;
    e.alive = false;
    if (how === "capture") {
      e.captured = true;
      this.stats.captured++;
      this.stats.samplesLive++;
      if (e.marked > 0.3) this.stats.samplesRecord++;
      this.alert("cap", `${labelEnemy(e.kind)}被活着拖了回去`, 1.2, e.x, e.y, "capture");
    } else {
      e.hp = 0;
      this.stats.enemiesKilled++;
      this.stats.samplesCombat++;
      if (e.marked > 0.3) this.stats.samplesRecord++;
    }
    this.stats.cheeseLoot += how === "capture" ? 4 : 2;
  }

  private pickTarget(m: SimMouse): number {
    if (this.netT > 0 && m.role === "net") {
      return this.nearestEnemy(this.netX, this.netY, this.width);
    }
    let best = -1;
    let bestS = 1e15;
    for (const e of this.enemies) {
      if (!e.alive || e.captured || e.escaped) continue;
      let d2 = dist2(m.x, m.y, e.x, e.y);
      // trained swords prefer a beetle that is already being cracked / nearest
      if (m.role === "sword" && m.weights.flank > 0.22 && e.kind === "beetle") {
        d2 *= e.cracked ? 0.55 : 0.8;
        // South wing (wing < 0) prefers the lower half; north wing the upper.
        const midY = this.height * 0.5;
        if (m.wing < 0 && e.y < midY) d2 *= 1.65;
        if (m.wing > 0 && e.y > midY) d2 *= 1.65;
      }
      if (m.weights.capture > 0.5) {
        const ratio = e.hp / e.maxHp;
        if (ratio > 0.25 && ratio < 0.7) d2 *= 0.65;
        if (ratio < 0.18) d2 *= 1.3; // leave the almost-dead if we want captures? actually dangerous
      }
      if (m.role === "record") d2 *= 0.9;
      if (d2 < bestS) {
        bestS = d2;
        best = e.id;
      }
    }
    return best;
  }

  private nearestEnemy(x: number, y: number, maxD: number): number {
    let best = -1;
    let bestD = maxD * maxD;
    for (const e of this.enemies) {
      if (!e.alive || e.captured || e.escaped) continue;
      const d2 = dist2(x, y, e.x, e.y);
      if (d2 < bestD) {
        bestD = d2;
        best = e.id;
      }
    }
    return best;
  }

  private localMouseCentroid(x: number, y: number, r: number): { x: number; y: number } | null {
    const r2 = r * r;
    let sx = 0, sy = 0, n = 0;
    // Use hash query around point; self = -1
    const count = this.mouseHash.query(x, y, r, -1, this.nb);
    const cap = Math.min(count, 12);
    if (cap === 0) {
      // fallback coarse
      for (const m of this.mice) {
        if (!m.alive) continue;
        if (dist2(m.x, m.y, x, y) <= r2) {
          sx += m.x;
          sy += m.y;
          n++;
          if (n >= 20) break;
        }
      }
    } else {
      for (let i = 0; i < cap; i++) {
        const m = this.mice[this.nb[i]!]!;
        if (!m.alive) continue;
        sx += m.x;
        sy += m.y;
        n++;
      }
    }
    if (n === 0) return null;
    return { x: sx / n, y: sy / n };
  }

  private poisonAhead(m: SimMouse, range: number): boolean {
    for (const h of this.hazards) {
      if (h.kind !== "poison" || h.ttl <= 0) continue;
      if (dist(m.x, m.y, h.x, h.y) < range + h.r) return true;
    }
    return false;
  }

  private enemyLive(id: number): boolean {
    const e = this.enemies[id];
    return !!e && e.alive && !e.captured && !e.escaped;
  }

  private integrate(m: SimMouse, dt: number): void {
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    m.x = clamp(m.x, 20, this.width - 20);
    m.y = clamp(m.y, 30, this.height - 30);
    if (m.vx * m.vx + m.vy * m.vy > 4) m.facing = Math.atan2(m.vy, m.vx);
  }

  private steerToward(m: SimMouse, x: number, y: number, urgency: number, dt: number): void {
    const dx = x - m.x;
    const dy = y - m.y;
    const d = Math.hypot(dx, dy) || 1;
    m.vx += (dx / d) * m.accel * urgency * dt * 4;
    m.vy += (dy / d) * m.accel * urgency * dt * 4;
    const spd = Math.hypot(m.vx, m.vy);
    if (spd > m.speed * 1.2) {
      m.vx *= (m.speed * 1.2) / spd;
      m.vy *= (m.speed * 1.2) / spd;
    }
  }

  private limitVel(e: SimEnemy, maxS: number): void {
    const s = Math.hypot(e.vx, e.vy);
    if (s > maxS && s > 1e-6) {
      e.vx *= maxS / s;
      e.vy *= maxS / s;
    }
  }

  private pickNetX(): number {
    const e = this.enemies.find((x) => x.alive && !x.captured && !x.escaped);
    return e ? e.x + e.vx * 0.6 : this.width * 0.6;
  }

  private pickNetY(): number {
    const e = this.enemies.find((x) => x.alive && !x.captured && !x.escaped);
    return e ? e.y : this.height * 0.5;
  }

  private refreshStats(): void {
    this.stats.miceAlive = this.livingMice();
    this.stats.enemiesAlive = this.livingEnemies();
    this.stats.biomassLoot = Math.floor((this.miceStart - this.stats.miceAlive) * 0.15);
  }

  private checkOutcome(): void {
    if (this.outcome !== "running" || this.ambient) return;
    if (this.stats.enemiesStart === 0) return;
    const liveE = this.livingEnemies();
    const liveM = this.livingMice();
    const cap = this.capturedCount();

    if (this.retreat && (this.retreatT > 3.8 || liveM === 0 || this.allMiceWest())) {
      this.outcome = "retreated";
      this.alert("end", "批次已撤回。失败记录完整入库。", 0, undefined, undefined, "objective");
      this.finalizeLoot();
      return;
    }
    if (this.time >= this.stage.timeLimit) {
      if (this.stage.mode === "capture" && cap >= (this.stage.captureGoal ?? 1)) {
        this.outcome = "victory";
      } else if (this.stage.mode === "encounter" && liveE === 0) {
        this.outcome = "victory";
      } else {
        this.outcome = "timeout";
      }
      this.finalizeLoot();
      return;
    }
    if (liveM <= 0) {
      this.outcome = "defeat";
      this.alert("end", "潮水散尽。至少数据还在。", 0, undefined, undefined, "wipe");
      this.finalizeLoot();
      return;
    }
    if (this.stage.mode === "capture") {
      if (cap >= (this.stage.captureGoal ?? 5)) {
        this.outcome = "victory";
        this.alert("end", "活体样本够了。其余的，可以放一放。", 0, undefined, undefined, "objective");
        this.finalizeLoot();
      } else if (liveE === 0 && cap < (this.stage.captureGoal ?? 5)) {
        this.outcome = "defeat";
        this.alert("end", "对手都死了或跑了，活体配额没凑齐。", 0, undefined, undefined, "objective");
        this.finalizeLoot();
      }
      return;
    }
    if (this.stage.mode === "convoy") {
      const wagonsLive = this.enemies.filter((e) => e.kind === "wagon" && e.alive && !e.captured).length;
      const wagonsEsc = this.enemies.filter((e) => e.kind === "wagon" && e.escaped).length;
      if (wagonsEsc > 0 && wagonsLive === 0) {
        this.outcome = "defeat";
        this.alert("end", "车队已经跑出道路。网撒晚了。", 0, undefined, undefined, "objective");
        this.finalizeLoot();
      } else if (wagonsLive === 0 && wagonsEsc === 0) {
        this.outcome = "victory";
        this.alert("end", "辎重被截停。路上只剩下轮印。", 0, undefined, undefined, "objective");
        this.finalizeLoot();
      }
      return;
    }
    // encounter
    if (liveE === 0) {
      this.outcome = "victory";
      this.alert("end", "前哨清空。这一次，壳被打开了。", 0, undefined, undefined, "objective");
      this.finalizeLoot();
    }
  }

  private allMiceWest(): boolean {
    let n = 0;
    let w = 0;
    for (const m of this.mice) {
      if (!m.alive) continue;
      n++;
      if (m.x < 120) w++;
    }
    return n > 0 && w / n > 0.72;
  }

  private finalizeLoot(): void {
    this.refreshStats();
    // Combat samples scale with participation, not just kills
    this.stats.samplesCombat = Math.max(
      this.stats.samplesCombat,
      Math.min(48, this.stats.enemiesKilled * 3 + Math.floor(this.stats.rearHits / 8) + Math.floor(this.stats.frontHits / 20)),
    );
    this.stats.samplesFailure = Math.max(
      this.stats.samplesFailure,
      Math.min(80, this.miceStart - this.stats.miceAlive),
    );
    this.stats.cheeseLoot += this.stage.mode === "convoy" && this.outcome === "victory" ? 18 : 6;
    if (this.outcome === "victory") this.stats.cheeseLoot += 10;
  }

  private alert(
    key: string,
    text: string,
    cd: number,
    x?: number,
    y?: number,
    kind: BattleEvent["kind"] = "alert",
  ): void {
    if (this.headless) return;
    if ((this.eventCd[key] ?? 0) > 0) return;
    this.eventCd[key] = cd;
    const ev: BattleEvent = { t: this.time, kind, text, x, y };
    this.events.push(ev);
    this.recent.push(ev);
    if (this.events.length > 40) this.events.shift();
  }
}

function emptyStats(): BattleStats {
  return {
    miceStart: 0,
    miceAlive: 0,
    enemiesStart: 0,
    enemiesAlive: 0,
    enemiesKilled: 0,
    captured: 0,
    escaped: 0,
    samplesCombat: 0,
    samplesFailure: 0,
    samplesLive: 0,
    samplesRecord: 0,
    cheeseLoot: 0,
    biomassLoot: 0,
    frontHits: 0,
    rearHits: 0,
    poisonDeaths: 0,
    netsLanded: 0,
    time: 0,
  };
}

function labelEnemy(kind: EnemyKind): string {
  switch (kind) {
    case "beetle":
      return "铁壳虫";
    case "slime":
      return "高速软泥";
    case "frog":
      return "毒蛙";
    case "wagon":
      return "辎重车";
  }
}
