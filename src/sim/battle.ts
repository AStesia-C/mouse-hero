import { AFFIX_BIT as AB, SYN_BIT as SB, affixBits, synergyBits } from "./affixes";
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
import { Terrain } from "./terrain";
import { ENEMY_LABEL } from "./types";
import { ELITE_IDS, MAX_TIDE, TIDES, eliteEligible, type EliteId } from "./tide";

/**
 * Pre-battle post for a deploy group. "auto" keeps the default pincer layout;
 * the others only change where the group starts, when it joins and what it prefers.
 */
export type Post = "auto" | "van" | "wings" | "reserve" | "siege";
export const POST_CODE: Record<Post, number> = { auto: 0, van: 1, wings: 2, reserve: 3, siege: 4 };
export const POST_LABEL: Record<Post, string> = { auto: "自动", van: "先锋", wings: "两翼", reserve: "预备", siege: "拆塔" };
export const POST_HOW: Record<Post, string> = {
  auto: "按兵种自动排成钳形",
  van: "站最前，先接敌",
  wings: "贴着上下两边走，咬自己那半边的敌人",
  reserve: "在后方待命，前线折损三成或敌人逼近时投入",
  siege: "无视别的目标，先拆塔和建筑",
};
/** Reserve holds this long at most before joining on its own. */
export const RESERVE_HOLD = 18;

export interface DeployGroup {
  template: Template;
  count: number;
  post?: Post;
  /** Veteran leading this group: its mouse spawns first in the group, tougher by its battles survived. */
  captain?: { id: string; battles: number };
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
  /** Replay tier (1 = as designed). */
  tide?: number;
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
  /** Ring slot angle for surrounding large targets. */
  slot: number;
  /** 0..1 stable per-mouse hash, used for stream splits. */
  hash: number;
  kiteT: number;
  pauseT: number;
  /** Terrain code under the mouse (0 none, 1 rock, 2 water, 3 high, 4 bramble). */
  ground: number;
  /** Affix ids carried from the template (runtime effects live in the sim). */
  aff: readonly string[];
  /** Affix bitmask (AFFIX_BIT) and synergy bitmask (SYN_BIT). */
  af: number;
  syn: number;
  shoutT: number;
  /** Post code (POST_CODE) and seconds left in reserve. */
  post: number;
  hold: number;
  /** Deploy group index, and the real per-mouse deeds used to pick veterans. */
  grp: number;
  kills: number;
  cracks: number;
  caps: number;
  rear: number;
  dealt: number;
  taken: number;
  diedAt: number;
  cause: string;
}

/** Cheese per kill (×2 for a live capture). The queen pays through the boss bonus instead. */
export const KILL_LOOT: Partial<Record<EnemyKind, number>> = {
  beetle: 2, slime: 1.5, frog: 2, wagon: 4, bomber: 2, ant: 0.4, crab: 8, tower: 10, queen: 0,
};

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
  rare: boolean;
  /** Bomber fuse seconds; <0 when not lit. */
  fuse: number;
  structure: boolean;
  boss: boolean;
  /** Position of the last mouse that landed a bite (view feedback only, never read by the sim). */
  hitX: number;
  hitY: number;
  summonCd: number;
  stompCd: number;
  sealT: number;
  lock: number;
  think: number;
  ground: number;
  /** Decaying count of recent hits; big bodies only fit so many teeth. */
  hitLoad: number;
  /** Elite affix id ("" none) and sim time of the last bite (for regen). */
  elite: string;
  lastBit: number;
}

export interface SimHazard {
  id: number;
  kind: "poison" | "net" | "spore";
  x: number;
  y: number;
  r: number;
  ttl: number;
  maxTtl: number;
  strength: number;
  owner: number;
  ox?: number;
  oy?: number;
}

const NB_CAP = 16;
const BIG_CAP = 256;
const STEER_TMP = { x: 0, y: 0 };

function hash01(n: number): number {
  let h = (n * 2654435761) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}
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
  private readonly nbBig = new Array<number>(BIG_CAP);
  readonly terrain: Terrain;
  private fusing: SimEnemy[] = [];
  private antsAlive = 0;
  private gluttons = 0;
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
    this.terrain = new Terrain(this.width, this.height, config.stage.terrain ?? []);
    this.spawn(config);
    this.stats.miceStart = this.miceStart;
    this.stats.miceAlive = this.miceStart;
    this.stats.enemiesStart = this.enemies.length;
    this.stats.enemiesAlive = this.enemies.length;
    this.stats.structuresTotal = this.enemies.filter((e) => e.structure).length;
    for (const e of this.enemies) {
      if (e.rare) {
        this.stats.rareSeen++;
        const name = ENEMY_DEFS[e.kind].rareName ?? "稀有变种";
        this.alert("rare-" + e.id, `侦测到稀有变种：${name}。活捉才算数`, 0, e.x, e.y, "rare");
      }
    }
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
    this.checkReserve();
    this.updateMice(t);
    this.resolveCrowding();
    this.rebuildHash();
    this.updateEnemies(t);
    this.updateHazards(t);
    this.updateRockfall(t);
    this.updateElites(t);
    this.refreshStats();
    this.checkOutcome();
  }

  drainEvents(): BattleEvent[] {
    const out = this.recent.slice();
    this.recent.length = 0;
    return out;
  }

  /** Captain mouse id (-1 none), its group and the veteran id it carries. */
  captainId = -1;
  captainGrp = -1;
  captainVet = "";
  tide = 1;
  private rockNext = -1;
  private rockWarn: { x: number; y: number; t: number } | null = null;
  private frontStart = 0;
  private reserveLeft = 0;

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

  /** Overrides the default layout for groups given an explicit post. No RNG, so auto-only battles are unchanged. */
  private layoutPosts(): void {
    const marginY = 80;
    const span = this.height - marginY * 2;
    const of = (code: number) => this.mice.filter((m) => m.post === code);
    const van = of(1);
    const wings = of(2);
    const reserve = of(3);
    const siege = of(4);
    this.placeBand(van, 470, 150, marginY + span * 0.28, span * 0.44);
    const half = Math.ceil(wings.length / 2);
    wings.forEach((m, i) => { m.wing = i < half ? 1 : -1; });
    this.placeBand(wings.filter((m) => m.wing > 0), 260, 300, marginY - 20, span * 0.18);
    this.placeBand(wings.filter((m) => m.wing < 0), 260, 300, marginY + span * 0.82 + 20, span * 0.18);
    this.placeBand(reserve, 50, 120, marginY + span * 0.3, span * 0.4);
    for (const m of reserve) m.hold = RESERVE_HOLD;
    this.placeBand(siege, 330, 200, marginY + span * 0.4, span * 0.2);
    let front = 0;
    for (const m of this.mice) if (m.post !== 3) front++;
    this.frontStart = front;
    this.reserveLeft = reserve.length;
  }

  /** Release the reserve when the front has lost 30%, an enemy closes in, or the hold runs out. */
  private checkReserve(): void {
    if (this.reserveLeft <= 0) return;
    let held = 0;
    let frontAlive = 0;
    let rx = 0, ry = 0;
    for (const m of this.mice) {
      if (!m.alive) continue;
      if (m.hold > 0) { held++; rx += m.x; ry += m.y; } else if (m.post !== 3) frontAlive++;
    }
    if (held === 0) { this.reserveLeft = 0; return; }
    rx /= held; ry /= held;
    const lost = this.frontStart > 0 && frontAlive < this.frontStart * 0.7;
    const near = this.nearestEnemy(rx, ry, 170) >= 0;
    const timeUp = this.time >= RESERVE_HOLD;
    if (!lost && !near && !timeUp) return;
    for (const m of this.mice) if (m.hold > 0) m.hold = 0;
    this.reserveLeft = 0;
    this.stats.reserveAt = Math.round(this.time);
    this.stats.reserveWhy = lost ? "lost" : near ? "near" : "time";
    const why = lost ? "前线折了三成" : near ? "敌人摸到了后方" : "等满了时间";
    this.alert("reserve", `预备队投入（${why}），${held} 只`, 5, rx, ry, "alert");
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

    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi]!;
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
          slot: hash01(spawned * 7 + 3) * Math.PI * 2,
          hash: hash01(spawned * 13 + 11),
          kiteT: 0,
          pauseT: 0,
          ground: 0,
          aff: g.template.mutations.map((x) => x.id),
          af: 0,
          syn: 0,
          shoutT: 0,
          post: POST_CODE[g.post ?? "auto"],
          hold: 0,
          grp: gi,
          kills: 0, cracks: 0, caps: 0, rear: 0, dealt: 0, taken: 0, diedAt: -1, cause: "",
        };
        if (g.captain && i === 0) {
          // A veteran is the same mouse with more scar tissue: +12% hp per battle survived, at most +60%.
          const mul = 1 + Math.min(0.6, 0.12 * Math.max(1, g.captain.battles));
          m.hp *= mul;
          m.maxHp = m.hp;
          this.captainId = m.id;
          this.captainGrp = gi;
          this.captainVet = g.captain.id;
        }
        const ids = m.aff;
        m.af = affixBits(ids);
        m.syn = synergyBits(ids);
        if (m.af & AB.sprinter) { m.speed *= 1.25; m.hp *= 0.7; m.maxHp = m.hp; }
        if (m.af & AB.glutton) { m.hp *= 1.08; m.maxHp = m.hp; }
        if (m.af & AB.royalShell) m.speed *= 0.92;
        // Mutation tweaks already baked into weights/adapt of the template.
        this.mice.push(m);
        spawned++;
        remain--;
      }
    }
    this.miceStart = spawned;
    this.gluttons = this.mice.filter((m) => m.af & AB.glutton).length;
    this.layoutSpawn();
    this.layoutPosts();
    if (!this.terrain.empty) for (const m of this.mice) this.terrain.resolve(m, m.radius + 2);

    // Enemies on the eastern third. Wagons start mid-west and run east.
    const kinds = config.stage.enemies;
    const east = this.width * 0.62;
    const tide = TIDES[Math.max(1, Math.min(MAX_TIDE, config.tide ?? 1))]!;
    this.tide = Math.max(1, Math.min(MAX_TIDE, config.tide ?? 1));
    for (const wave0 of kinds) {
      const wave = tide.countMul > 1 && wave0.count > 1 && wave0.kind !== "wagon" ? { ...wave0, count: Math.round(wave0.count * tide.countMul) } : wave0;
      const spread = wave.spread ?? 140;
      for (let i = 0; i < wave.count; i++) {
        let x: number;
        let y: number;
        if (wave.kind === "wagon") {
          x = this.width * 0.42 + i * 110 + this.rng.float(-20, 20);
          y = this.height * 0.5 + this.rng.float(-40, 40) + (i - wave.count / 2) * 18;
        } else if (wave.kind === "ant") {
          const ang = this.rng.float(0, Math.PI * 2);
          const rr = Math.sqrt(this.rng.next()) * spread;
          x = (wave.x ?? east) + Math.cos(ang) * rr;
          y = (wave.y ?? this.height * 0.5) + Math.sin(ang) * rr;
        } else if (config.stage.mode === "capture" && wave.x === undefined) {
          x = this.width * 0.55 + this.rng.float(-spread, spread);
          y = this.height * 0.5 + this.rng.float(-spread * 1.1, spread * 1.1);
        } else {
          const line = wave.count <= 1 ? 0 : i / (wave.count - 1) - 0.5;
          x = (wave.x ?? east) + this.rng.float(-spread * 0.35, spread * 0.55);
          y = (wave.y ?? this.height * 0.5) + line * spread * 2 + this.rng.float(-30, 30);
        }
        y = clamp(y, 80, this.height - 80);
        x = clamp(x, 200, this.width - 80);
        const rare = !!wave.rare && this.rng.next() < wave.rare;
        this.addEnemy(wave.kind, x, y, rare);
      }
    }
    if (tide.eliteShare > 0) {
      // Own RNG so the elite roll never shifts the rest of the battle.
      const er = new Rng((config.seed ?? 1) * 31 + this.tide * 7);
      const pool = this.enemies.filter((e) => eliteEligible(e.kind, e.boss, e.structure));
      const n = Math.max(1, Math.round(pool.length * tide.eliteShare));
      for (let i = 0; i < n && pool.length; i++) {
        const e = pool.splice(Math.floor(er.next() * pool.length), 1)[0]!;
        this.makeElite(e, ELITE_IDS[Math.floor(er.next() * ELITE_IDS.length)]!);
      }
    }
    if (tide.rockfall) this.rockNext = 15;
  }

  private updateElites(dt: number): void {
    if (this.tide < 2) return;
    for (const e of this.enemies) {
      if (e.elite !== "regen" || !e.alive || e.captured || e.escaped) continue;
      if (this.time - e.lastBit > 2 && e.hp < e.maxHp) {
        const add = Math.min(e.maxHp - e.hp, e.maxHp * 0.03 * dt);
        e.hp += add;
        this.stats.regenHp += add;
      }
    }
  }

  private makeElite(e: SimEnemy, id: EliteId): void {
    e.elite = id;
    if (id === "thick") { e.hp *= 1.7; e.maxHp = e.hp; e.frontArmor *= 0.7; }
    if (id === "swift") { e.speed *= 1.35; e.accel *= 1.3; }
    this.stats.elites[id] = (this.stats.elites[id] ?? [0, 0]);
    this.stats.elites[id]![0]++;
  }

  /** Tide 3: a rock comes down near the thickest part of the swarm, 1.6 s after a warning. */
  private updateRockfall(dt: number): void {
    if (this.rockNext < 0) return;
    if (this.rockWarn) {
      this.rockWarn.t -= dt;
      if (this.rockWarn.t <= 0) {
        const { x, y } = this.rockWarn;
        this.rockWarn = null;
        let hit = 0;
        for (const m of this.mice) {
          if (!m.alive || dist2(m.x, m.y, x, y) > 80 * 80) continue;
          hit++;
          this.hurtMouse(m, 34, "rock");
        }
        this.stats.rockHits += hit;
        this.alert("rock" + this.nextHazard++, hit ? `落石砸中 ${hit} 只` : "落石砸空了", 0, x, y, "rock");
      }
      return;
    }
    this.rockNext -= dt;
    if (this.rockNext > 0) return;
    this.rockNext = 22;
    let sx = 0, sy = 0, n = 0;
    for (const m of this.mice) if (m.alive) { sx += m.x; sy += m.y; n++; }
    if (!n) return;
    const x = sx / n + this.rng.float(-60, 60);
    const y = sy / n + this.rng.float(-60, 60);
    this.rockWarn = { x, y, t: 1.6 };
    this.stats.rockfalls++;
    this.alert("rockwarn" + this.stats.rockfalls, "头顶有石头松动了", 0, x, y, "rockWarn");
  }

  private addEnemy(kind: EnemyKind, x0: number, y0: number, rare = false): SimEnemy {
    const def = ENEMY_DEFS[kind];
    const pos = { x: x0, y: y0 };
    if (!def.structure) this.terrain.resolve(pos, def.radius);
    const x = pos.x;
    const y = pos.y;
    const hpMul = rare ? 1.6 : 1;
    const e: SimEnemy = {
          id: this.enemies.length,
          kind,
          x,
          y,
          vx: kind === "wagon" ? 30 : 0,
          vy: 0,
          facing: kind === "wagon" ? 0 : Math.PI,
          hp: def.hp * hpMul,
          maxHp: def.hp * hpMul,
          radius: def.radius * (rare ? 1.12 : 1),
          speed: def.speed * (rare ? 1.1 : 1),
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
          rare,
          fuse: -1,
          structure: !!def.structure,
          boss: !!def.boss,
          hitX: x,
          hitY: y,
          summonCd: 14,
          stompCd: 9,
          sealT: 0,
          lock: -1,
          think: 0,
          ground: 0,
          hitLoad: 0,
          elite: "",
          lastBit: -99,
        };
    this.enemies.push(e);
    return e;
  }

  private rebuildHash(): void {
    this.mouseHash.clear();
    for (const m of this.mice) {
      if (!m.alive) continue;
      this.mouseHash.insert(m.id, m.x, m.y);
    }
  }

  /**
   * Hard volume resolve after steering. One cheap spatial-hash pass keeps ~500
   * mice from collapsing into a single pixel without per-mouse A*.
   */
  private resolveCrowding(): void {
    this.mouseHash.clear();
    for (const m of this.mice) {
      if (!m.alive) continue;
      this.mouseHash.insert(m.id, m.x, m.y);
    }
    const minDist = 18;
    const min2 = minDist * minDist;
    for (let pass = 0; pass < 2; pass++) {
    if (pass === 1) {
      this.mouseHash.clear();
      for (const m of this.mice) if (m.alive) this.mouseHash.insert(m.id, m.x, m.y);
    }
    for (const m of this.mice) {
      if (!m.alive) continue;
      const nN = Math.min(12, this.mouseHash.query(m.x, m.y, minDist, m.id, this.nb));
      for (let i = 0; i < nN; i++) {
        const o = this.mice[this.nb[i]!]!;
        if (!o.alive || o.id <= m.id) continue;
        let dx = o.x - m.x;
        let dy = o.y - m.y;
        let d2 = dx * dx + dy * dy;
        if (d2 >= min2) continue;
        if (d2 < 1e-6) {
          dx = 0.7;
          dy = (m.id & 1) ? 0.5 : -0.5;
          d2 = dx * dx + dy * dy;
        }
        const d = Math.sqrt(d2);
        const pen = (minDist - d) * 0.5;
        const ux = dx / d;
        const uy = dy / d;
        m.x -= ux * pen;
        m.y -= uy * pen;
        o.x += ux * pen;
        o.y += uy * pen;
        m.vx -= ux * pen * 10;
        m.vy -= uy * pen * 10;
        o.vx += ux * pen * 10;
        o.vy += uy * pen * 10;
      }
    }
    } // passes
    // Solid enemy hulls: mice never sit inside crab / queen / beetle bodies.
    for (const m of this.mice) {
      if (!m.alive) continue;
      for (const e of this.enemies) {
        if (!e.alive || e.captured || e.escaped || e.structure) continue;
        const dx = m.x - e.x;
        const dy = m.y - e.y;
        const min = e.radius + m.radius * 0.9;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min) continue;
        if (d2 < 1e-6) {
          m.x += Math.cos(m.slot) * min;
          m.y += Math.sin(m.slot) * min;
          continue;
        }
        const d = Math.sqrt(d2);
        const pen = min - d;
        m.x += (dx / d) * pen;
        m.y += (dy / d) * pen;
        m.vx += (dx / d) * pen * 6;
        m.vy += (dy / d) * pen * 6;
      }
      if (!this.terrain.empty) this.terrain.resolve(m, m.radius);
      m.x = clamp(m.x, 20, this.width - 20);
      m.y = clamp(m.y, 30, this.height - 30);
    }
  }

  private updateMice(dt: number): void {
    const sepR = 34;
    for (const m of this.mice) {
      if (!m.alive) continue;
      m.cd = Math.max(0, m.cd - dt);
      m.flash = Math.max(0, m.flash - dt);
      m.attacking = Math.max(0, m.attacking - dt);
      m.retarget -= dt;
      m.kiteT = Math.max(0, m.kiteT - dt);
      m.shoutT = Math.max(0, m.shoutT - dt);
      m.ground = this.terrain.at(m.x, m.y);
      if (m.ground === 4) {
        m.hp -= 2.2 * dt;
        if (m.hp <= 0) {
          this.hurtMouse(m, 0.01, "bramble");
          continue;
        }
      }

      if (m.hold > 0 && !this.retreat) {
        m.hold -= dt;
        m.vx *= 0.8;
        m.vy *= 0.8;
        this.integrate(m, dt);
        continue;
      }

      if (m.af !== 0 && !this.retreat) {
        if (m.pauseT > 0) {
          m.pauseT -= dt;
          m.vx *= 0.82;
          m.vy *= 0.82;
          this.integrate(m, dt);
          continue;
        }
        if (m.af & AB.ethic && this.rng.next() < 0.035 * dt) {
          m.pauseT = 1.6;
          this.stats.pauses++;
          this.bumpAff("ethic-question");
          this.alert("think", "有一只停下来想了想", 0.9, m.x, m.y, "think");
          continue;
        }
        if (m.af & AB.lidHunter && !this.terrain.empty && this.rng.next() < 0.9 * dt) {
          const ax = m.x + Math.cos(m.facing) * 14;
          const ay = m.y + Math.sin(m.facing) * 14;
          if (this.terrain.isRock(ax, ay)) {
            m.pauseT = 0.9;
            this.stats.rockBites++;
            this.bumpAff("lid-hunter");
            this.alert("rockbite", "有几只在啃石头", 1.5, m.x, m.y, "nibble");
            continue;
          }
        }
      }

      if (this.retreat) {
        this.steerToward(m, 40, m.y, 1.2, dt);
        this.integrate(m, dt);
        if (m.x < 70 && this.retreatT > 2.2) {
          // safe
        }
        continue;
      }

      if (m.retarget <= 0 || m.target < 0 || !this.enemyLive(m.target)) {
        const prevT = m.target;
        m.target = this.pickTarget(m);
        if (m.af & AB.overChase && prevT >= 0 && m.target !== prevT && this.enemyLive(prevT)) {
          const nt = this.enemies[m.target];
          const pt = this.enemies[prevT]!;
          const fast = (e: SimEnemy) => Math.abs(e.vx) + Math.abs(e.vy) > 70;
          if (nt && fast(nt) && !fast(pt) && nt.kind !== pt.kind) this.bumpAff("over-chase");
        }
        m.retarget = 0.18 + this.rng.float(0, 0.12);
      }

      const w = m.weights;
      let fx = 0;
      let fy = 0;

      // Boids among mice
      const nN = this.mouseHash.query(m.x, m.y, 52, m.id, this.nb);
      let sx = 0, sy = 0;
      let ax = 0, ay = 0, ac = 0;
      let cx = 0, cy = 0, cc = 0;
      const capN = Math.min(nN, 14);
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
        if (d2 < 1e-6) {
          sx += (m.id & 1 ? 1 : -1) * 4;
          sy += (m.id & 2 ? 1 : -1) * 4;
          continue;
        }
        const d = Math.sqrt(d2);
        if (d < sepR) {
          // Sum 1/d falloff (do not average — crowding used to cancel itself out).
          const soft = m.radius + o.radius + 8;
          const s = d < soft ? (soft - d) / (d * d + 1.5) : ((sepR - d) / sepR) * (0.45 / (d + 2));
          sx += (dx / d) * s;
          sy += (dy / d) * s;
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
      fx += sx * 720 * sepMul;
      fy += sy * 720 * sepMul;
      if (ac > 0) {
        ax /= ac;
        ay /= ac;
        fx += ax * 0.9 * w.alignment;
        fy += ay * 0.9 * w.alignment;
      }
      let cohMul = this.scatterT > 0 ? 0.15 : 1;
      // Phalanx: close ranks when a swarm is the current problem.
      const tgt0 = m.target >= 0 ? this.enemies[m.target] : undefined;
      if (this.antsAlive > 0 && w.phalanx > 0.05 && tgt0 && tgt0.kind === "ant" && this.scatterT <= 0) {
        cohMul *= 1 + w.phalanx * 2.4;
        if (ac > 0) {
          fx += ax * 0.6 * w.phalanx;
          fy += ay * 0.6 * w.phalanx;
        }
      }
      const tgt = m.target >= 0 ? this.enemies[m.target] : undefined;
      if (tgt && m.weights.flank > 0.3 && this.isBehind(m, tgt)) cohMul *= 0.2;
      if (tgt && dist(m.x, m.y, tgt.x, tgt.y) < tgt.radius + 55) cohMul *= 0.22;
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
          const k = 260 * (0.25 + w.danger) * fall * fall * (m.af & AB.shellHate && tgt0 && tgt0.traits.armor > 0.5 ? 0.2 : 1);
          fx += ((m.x - h.x) / d) * k;
          fy += ((m.y - h.y) / d) * k;
        }
      }

      // Lit fuses: everyone backs off a little; trained kiters a lot.
      for (const b of this.fusing) {
        const blastR = b.rare ? 110 : 84;
        const d = dist(m.x, m.y, b.x, b.y);
        const fleeR = blastR + 40;
        if (d < fleeR && d > 0.1) {
          const k = 320 * (0.25 + w.kite * 1.1 + Math.max(0, m.adapt.blast) * 0.7 + (m.af & AB.autoSpread ? 0.6 : 0)) * ((fleeR - d) / fleeR);
          fx += ((m.x - b.x) / d) * k;
          fy += ((m.y - b.y) / d) * k;
        }
      }

      // Seek / flank / intercept
      const target = m.target >= 0 ? this.enemies[m.target] : undefined;
      let seekX = 1;
      let seekY = 0;
      if (target && target.alive && !target.captured && !target.escaped) {
        const seek = this.seekPoint(m, target);
        seekX = seek.x;
        seekY = seek.y;
        const back = m.kiteT > 0 ? -0.85 : 1;
        const dBody0 = dist(m.x, m.y, target.x, target.y);
        // Once on the bite ring, stop yanking into the same pixel — let seats + separation hold.
        const ringHold = dBody0 < target.radius + m.attackRange + 10 ? 0.32 : 1;
        fx += seek.x * 210 * w.seek * back * ringHold;
        fy += seek.y * 210 * w.seek * back * ringHold;

        // Soft body of the current target — stay on the attack ring, not inside.
        const dBody = dBody0;
        const minD = target.radius + m.radius + 3;
        if (dBody < minD + 14 && dBody > 0.01) {
          const push = (minD + 14 - dBody) / (minD + 14);
          const k = dBody < minD ? 520 : 240;
          fx += ((m.x - target.x) / dBody) * k * push * push;
          fy += ((m.y - target.y) / dBody) * k * push * push;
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

      if (!this.terrain.empty && this.terrain.rockSteer(m.x, m.y, m.radius, seekX, seekY, STEER_TMP)) {
        fx += STEER_TMP.x;
        fy += STEER_TMP.y;
      }

      // Flow around solid enemy bodies (cheap: few enemies, no A*).
      for (const e of this.enemies) {
        if (!e.alive || e.captured || e.escaped) continue;
        if (target && e.id === target.id) continue;
        const dx = m.x - e.x;
        const dy = m.y - e.y;
        const avoid = e.radius + 14 + (e.radius > 28 ? 10 : 0);
        const d2 = dx * dx + dy * dy;
        if (d2 >= avoid * avoid || d2 < 1e-4) continue;
        const d = Math.sqrt(d2);
        const awayX = dx / d;
        const awayY = dy / d;
        const into = -(seekX * awayX + seekY * awayY);
        const fall = (avoid - d) / avoid;
        if (into > 0.05 || d < e.radius + m.radius + 2) {
          fx += awayX * 340 * fall * fall;
          fy += awayY * 340 * fall * fall;
          // Prefer the mouse's wing side so rivers don't cross through the body.
          fx += -awayY * m.wing * 110 * fall;
          fy += awayX * m.wing * 110 * fall;
        }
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
      const groundMul = m.ground === 2 ? 0.55 : m.ground === 4 ? 0.72 : 1;
      const maxS = m.speed * (this.scatterT > 0 ? 1.12 : 1) * groundMul;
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
    } else if (e.kind === "bomber" && w.kite > 0.3 && (e.fuse >= 0 || (e.hp < e.maxHp * 0.62 && m.hash > 0.3))) {
      // Kiters hold a ring outside the blast while a few finish it.
      const away = Math.hypot(rx, ry) || 1;
      const ringR = e.fuse >= 0 ? 130 : 96;
      tx = e.x + (rx / away) * ringR;
      ty = e.y + (ry / away) * ringR;
    } else if (e.structure) {
      // Towers have no face: spread around the base.
      const a = m.slot;
      tx = e.x + Math.cos(a) * (e.radius + 4);
      ty = e.y + Math.sin(a) * (e.radius + 4);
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
      let rearHitX = e.x - fx * (e.radius + m.radius - 1);
      let rearHitY = e.y - fy * (e.radius + m.radius - 1);
      if (e.radius > 40) {
        // Big backs: fan out across the whole rear arc instead of one point.
        const a = e.facing + Math.PI + ((m.slot / Math.PI) - 1) * 0.95;
        const rr = e.radius + m.radius + m.hash * 18;
        rearHitX = e.x + Math.cos(a) * rr;
        rearHitY = e.y + Math.sin(a) * rr;
      }
      const armored = e.kind === "beetle" || e.kind === "queen";
      const ring = w.surround + Math.max(0, m.adapt.large) * 0.3;
      if (e.traits.large > 0.5 && ring > 0.28 && !(armored && flank > ring + 0.15)) {
        // Take an even ring slot; the sweep only reaches the front arc.
        const a = e.facing + Math.PI * 0.35 + (m.slot / (Math.PI * 2)) * Math.PI * 1.3;
        const rr = e.radius + m.radius + 2;
        const d0 = Math.hypot(rx, ry);
        if (d0 > rr + 70) {
          // approach wide so the ring forms instead of a face pile
          tx = e.x + Math.cos(a) * (rr + 50);
          ty = e.y + Math.sin(a) * (rr + 50);
        } else {
          tx = e.x + Math.cos(a) * rr;
          ty = e.y + Math.sin(a) * rr;
        }
      } else if (flank > 0.22 && (armored || w.weakspot > 0.35)) {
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

    // Close in: sit on a personal seat of the attack ring so the swarm does not
    // collapse onto one pixel of the shell (slot is stable per mouse).
    {
      const dMe = Math.hypot(m.x - e.x, m.y - e.y);
      const seatR = e.radius + m.radius + 5;
      const band = seatR + m.attackRange + 20;
      if (dMe < band) {
        const flank = w.flank + w.weakspot * 0.45;
        let a = m.slot;
        if (m.role === "shield") a = e.facing + ((m.slot / Math.PI) - 1) * 0.55;
        else if (e.structure) a = m.slot;
        else if (flank > 0.22 && (e.kind === "beetle" || e.kind === "queen")) {
          a = e.facing + Math.PI + ((m.slot / Math.PI) - 1) * 0.95;
        } else if (e.traits.large > 0.5 && w.surround > 0.28) {
          a = e.facing + Math.PI * 0.35 + (m.slot / (Math.PI * 2)) * Math.PI * 1.3;
        } else {
          // Front-biased seats with a little personal spread so they do not stack.
          a = e.facing + ((m.slot / Math.PI) - 1) * 0.7;
        }
        const seatX = e.x + Math.cos(a) * seatR;
        const seatY = e.y + Math.sin(a) * seatR;
        const blend = Math.min(1, Math.max(0, (band - dMe) / Math.max(12, m.attackRange + 20)));
        tx = tx * (1 - blend) + seatX * blend;
        ty = ty * (1 - blend) + seatY * blend;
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
        (e.kind === "beetle" || e.kind === "queen") &&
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
    const mul = e.structure
      ? 0.35 + 0.65 * clamp(m.adapt.structure + m.weights.siege * 0.5, 0, 1)
      : this.angleMultiplier(e, ang, this.crackSkill(m));
    const fit = fitness(m.adapt, e.traits);
    let dmg = m.damage * mul * (1 + 0.55 * fit);
    if (m.ground === 3) dmg *= 1.25;
    if (e.ground === 3) dmg *= 0.85;
    if ((e.traits.blast > 0.5 || e.traits.large > 0.5) && m.weights.kite > 0.12) {
      m.kiteT = 0.18 + m.weights.kite * 0.42;
    }
    if (e.marked > 0.2) dmg *= 1 + e.marked * 0.25;
    if (this.captainId >= 0 && m.grp === this.captainGrp && m.id !== this.captainId) {
      const cap = this.mice[this.captainId]!;
      if (cap.alive && dist2(cap.x, cap.y, m.x, m.y) < 110 * 110) {
        dmg *= 1.1;
        this.stats.captainAssists++;
      }
    }
    if (m.af !== 0) dmg = this.affixMelee(m, e, ang, mul, dmg);
    if (m.weights.capture > 0.4 && e.hp < e.maxHp * 0.38) {
      dmg *= 0.35; // hold the blade for a live capture
    }
    // weird mutation: fear of shells
    if (m.adapt.armor < 0 && e.traits.armor > 0.5) dmg *= 0.4;

    if (e.fuse >= 0) return; // a lit bomber is past caring
    if (e.traits.large > 0.5) {
      const slots = ((Math.PI * 2 * (e.radius + 8)) / 11) * 1.5;
      e.hitLoad += 1;
      if (e.hitLoad > slots) dmg *= slots / e.hitLoad;
    }
    e.hp -= dmg;
    e.lastBit = this.time;
    m.dealt += dmg;
    e.hitX = m.x;
    e.hitY = m.y;
    if (e.kind === "bomber" && e.hp < e.maxHp * 0.45) {
      this.lightFuse(e);
      return;
    }
    const shelled = e.kind === "beetle" || e.kind === "queen";
    if (shelled && ang > Math.PI - e.rearCone) {
      this.stats.rearHits++;
      m.rear++;
      e.crack += dmg * (m.af & AB.sharpSpot ? 0.85 : 0.65);
      const need = e.kind === "queen" ? 0.09 : 0.18;
      if (!e.cracked && e.crack > e.maxHp * need && this.crackSkill(m) > 0.28) {
        e.cracked = true;
        m.cracks++;
        e.stun = e.kind === "queen" ? 1.2 : 0.7;
        e.frontArmor = Math.min(1, e.frontArmor + 0.45);
        if (e.kind === "queen") {
          e.sealT = 8;
          this.alert("qcrack", "母后后背裂开了！趁它封上之前", 2.4, e.x, e.y, "shellCrack");
        } else {
          this.alert("crack", "侧后甲壳裂开了！", 2.4, e.x, e.y, "shellCrack");
        }
      } else if (!this.headless && this.stats.rearHits === 8) {
        this.alert("flank", "它们绕到后面去了", 8, e.x, e.y);
      }
    } else if (ang < e.frontCone) {
      this.stats.frontHits++;
      if (!this.headless && this.stats.frontHits === 12) {
        this.alert("front", "正面几乎咬不动。甲壳在反光。", 8, e.x, e.y);
      }
    }

    if (e.hp <= 0) {
      m.kills++;
      this.killEnemy(e, "kill");
    }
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
    const canCapture =
      !e.structure && !e.boss && (this.stage.mode === "capture" || m.weights.capture > 0.45 || (e.rare && m.weights.capture > 0.2));
    if (canCapture) {
      const sizeMul = (e.traits.large > 0.5 ? 0.35 : 1) * (e.maxHp > 300 && e.hp > e.maxHp * 0.7 ? 0.35 : 1);
      e.captureProg += (0.1 + m.weights.capture * 0.16 + (e.hp < e.maxHp * 0.7 ? 0.1 : 0)) * sizeMul * (m.af & AB.overHold ? 0.5 : 1);
      if (m.af & AB.overHold) {
        e.netSlow = Math.min(0.95, e.netSlow + 0.15);
        if (e.captureProg < 1) this.bumpAff("over-hold");
      }
      if (e.hp < e.maxHp * 0.55 && m.weights.capture > 0.4) e.captureProg += 0.08;
    }
    this.stats.netsLanded++;
    if (canCapture && e.captureProg >= 1 && e.hp > 0) {
      m.caps++;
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
    if (e.cracked && e.boss) {
      if (ang < e.frontCone) return ENEMY_DEFS.queen.frontArmor + 0.05;
      return 0.9 + skill * 0.3;
    }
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
    this.fusing.length = 0;
    this.antsAlive = 0;
    for (const e of this.enemies) {
      if (!e.alive || e.captured || e.escaped) continue;
      if (e.fuse >= 0) this.fusing.push(e);
      if (e.kind === "ant") this.antsAlive++;
    }
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i]!;
      if (!e.alive || e.captured || e.escaped) continue;
      e.cd = Math.max(0, e.cd - dt);
      e.stun = Math.max(0, e.stun - dt);
      e.netSlow = Math.max(0, e.netSlow - dt * 0.25);
      e.marked = Math.max(0, e.marked - dt * 0.05);
      e.poisonCd = Math.max(0, e.poisonCd - dt);
      e.hop = Math.max(0, e.hop - dt);
      if (e.hitLoad > 0) e.hitLoad *= Math.exp(-dt / 0.5);

      const slow = e.netSlow > 0 ? Math.max(0.28, 1 - e.netSlow) : 1;
      const maxS = e.speed * slow * (e.stun > 0 ? 0.15 : 1);

      e.ground = this.terrain.at(e.x, e.y);
      const wet = e.ground === 2 ? (e.kind === "slime" ? 1.3 : 0.7) : 1;
      const ms = maxS * wet;

      switch (e.kind) {
        case "wagon":
          this.updateWagon(e, dt, ms);
          break;
        case "slime":
          this.updateSlime(e, dt, ms);
          break;
        case "frog":
          this.updateFrog(e, dt, ms);
          break;
        case "bomber":
          this.updateBomber(e, dt, ms);
          break;
        case "ant":
          this.updateAnt(e, dt, ms);
          break;
        case "crab":
          this.updateCrab(e, dt, ms);
          break;
        case "tower":
          this.updateTower(e, dt);
          break;
        case "queen":
          this.updateQueen(e, dt, ms);
          break;
        default:
          this.updateBeetle(e, dt, ms);
      }
      if (!e.alive) continue;

      // Bite nearby mice in front
      if (e.cd <= 0 && e.stun <= 0 && e.fuse < 0 && e.kind !== "crab" && e.kind !== "tower") {
        this.tryBite(e);
      }

      // Bounds
      e.x = clamp(e.x, 30, this.width - 20);
      e.y = clamp(e.y, 50, this.height - 50);
      if (!e.structure && !this.terrain.empty) this.terrain.resolve(e, e.radius * 0.8);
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
    // Protect the rear: when more teeth are behind than in front, turn harder.
    e.think -= dt;
    if (e.think <= 0) {
      e.think = 0.35;
      const [front, back] = this.frontBack(e, e.radius + 40);
      e.turnRate = ENEMY_DEFS[e.kind].turnRate * (back > front + 3 ? 1.45 : 1);
    }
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
    } else if (c && e.hp < e.maxHp * 0.4) {
      // wounded: run from the crowd
      const d = dist(e.x, e.y, c.x, c.y) + 1;
      ax -= ((c.x - e.x) / d) * 2.2;
      ay -= ((c.y - e.y) / d) * 2.2;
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
      // hop away from the crowd it just gassed
      const dd = Math.hypot(px - e.x, py - e.y) || 1;
      e.vx -= ((px - e.x) / dd) * 120;
      e.vy -= ((py - e.y) / dd) * 120;
      e.hop = 0.9;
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
    const cap = e.kind === "queen" ? 6 : e.kind === "beetle" ? 5 : e.kind === "frog" ? 4 : e.kind === "ant" ? 1 : 3;
    const cone = e.kind === "slime" || e.kind === "ant" ? 2.4 : e.kind === "beetle" || e.kind === "queen" ? 1.25 : 1.1;
    const fx = Math.cos(e.facing);
    const fy = Math.sin(e.facing);
    const n = Math.min(BIG_CAP, this.mouseHash.query(e.x, e.y, range + 8, -1, this.nbBig));
    for (let i = 0; i < n; i++) {
      const m = this.mice[this.nbBig[i]!]!;
      if (!m.alive) continue;
      const d2 = dist2(m.x, m.y, e.x, e.y);
      if (d2 > r2) continue;
      const ang = Math.abs(angleDiff(Math.atan2(m.y - e.y, m.x - e.x), e.facing));
      if (ang > cone) continue;
      let dmg = e.damage * (ang < 0.5 ? 1 : 0.75);
      let cause: DeathCause = "bite";
      if (e.kind === "ant") {
        // Isolated mice get eaten; a tight block shares the bites.
        const nn = this.mouseHash.query(m.x, m.y, 30, m.id, this.nb);
        dmg *= nn < 3 ? 2.6 : nn < 6 ? 1.3 : 0.6;
        cause = "swarm";
      }
      this.hurtMouse(m, dmg, cause, e);
      if (e.kind === "beetle" || e.kind === "queen") {
        m.vx += fx * 70;
        m.vy += fy * 70;
      }
      hit++;
      if (hit >= cap) break;
    }
    if (hit > 0) e.cd = e.attackCd;
  }

  private hurtMouse(m: SimMouse, dmg: number, cause: DeathCause, src?: SimEnemy): void {
    if (!m.alive) return;
    if (m.af !== 0) {
      dmg = this.affixHurt(m, dmg, cause);
      if (dmg <= 0) return;
    }
    const took = dmg * (m.ground === 3 ? 0.85 : 1);
    m.hp -= took;
    m.taken += Math.min(took, m.hp + took);
    m.flash = 0.14;
    if (m.hp <= 0) {
      m.alive = false;
      m.hp = 0;
      m.diedAt = this.time;
      m.cause = cause;
      if (m.id === this.captainId) this.alert("captain", "队长倒下了", 0, m.x, m.y, "alert");
      if (m.af !== 0) this.affixDeath(m, src);
      this.stats.miceAlive = Math.max(0, this.stats.miceAlive - 1);
      this.stats.samplesFailure += 1;
      if (cause === "blast") this.stats.blastDeaths++;
      else if (cause === "sweep") this.stats.sweepDeaths++;
      else if (cause === "swarm") this.stats.swarmDeaths++;
      else if (cause === "poison") this.stats.poisonDeaths++;
    }
  }

  // ---------------------------------------------------------------- new foes

  /** Count mice in front / behind an enemy within r. */
  private frontBack(e: SimEnemy, r: number): [number, number] {
    const n = Math.min(BIG_CAP, this.mouseHash.query(e.x, e.y, r, -1, this.nbBig));
    let front = 0;
    let back = 0;
    for (let i = 0; i < n; i++) {
      const m = this.mice[this.nbBig[i]!]!;
      if (!m.alive) continue;
      const ang = this.attackAngle(m, e);
      if (ang < e.frontCone) front++;
      else if (ang > Math.PI - e.rearCone) back++;
    }
    return [front, back];
  }

  private readonly quad = [0, 0, 0, 0];
  /** Mice per quadrant around e: 0 front, 1 left, 2 rear, 3 right. */
  private quadrants(e: SimEnemy, r: number): number[] {
    const n = Math.min(BIG_CAP, this.mouseHash.query(e.x, e.y, r, -1, this.nbBig));
    const q = this.quad;
    q[0] = q[1] = q[2] = q[3] = 0;
    for (let i = 0; i < n; i++) {
      const m = this.mice[this.nbBig[i]!]!;
      if (!m.alive) continue;
      const a = angleDiff(Math.atan2(m.y - e.y, m.x - e.x), e.facing);
      const idx = Math.abs(a) < Math.PI / 4 ? 0 : Math.abs(a) > (Math.PI * 3) / 4 ? 2 : a > 0 ? 1 : 3;
      q[idx]!++;
    }
    return q;
  }

  private turnToward(e: SimEnemy, x: number, y: number, rate: number, dt: number): number {
    const desired = Math.atan2(y - e.y, x - e.x);
    const diff = angleDiff(desired, e.facing);
    e.facing = wrapAngle(e.facing + clamp(diff, -rate * dt, rate * dt));
    return diff;
  }

  private drive(e: SimEnemy, dt: number, maxS: number, acc: number, damp: number): void {
    e.vx += Math.cos(e.facing) * acc * dt;
    e.vy += Math.sin(e.facing) * acc * dt;
    this.limitVel(e, maxS);
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    e.vx *= damp;
    e.vy *= damp;
  }

  private lightFuse(e: SimEnemy): void {
    if (e.fuse !== -1 || !e.alive) return;
    e.fuse = e.rare ? 1.3 : 1.6;
    e.hp = Math.max(1, e.hp);
    e.vx *= 0.2;
    e.vy *= 0.2;
    this.alert("fuse", "爆囊虫引信点燃了！", 1.5, e.x, e.y, "alert");
  }

  private updateBomber(e: SimEnemy, dt: number, maxS: number): void {
    if (e.fuse >= 0) {
      e.fuse -= dt;
      e.vx *= 0.8;
      e.vy *= 0.8;
      if (e.fuse <= 0) this.explode(e);
      return;
    }
    // Walk toward the densest knot of mice in reach.
    const c = this.densestMice(e.x, e.y, 340);
    if (c) this.turnToward(e, c.x, c.y, e.turnRate, dt);
    else this.turnToward(e, this.width * 0.3, this.height * 0.5, e.turnRate, dt);
    this.drive(e, dt, maxS, e.accel, 0.9);
  }

  private explode(e: SimEnemy): void {
    const R = e.rare ? 110 : 84;
    let killed = 0;
    const n = Math.min(BIG_CAP, this.mouseHash.query(e.x, e.y, R, -1, this.nbBig));
    for (let i = 0; i < n; i++) {
      const m = this.mice[this.nbBig[i]!]!;
      if (!m.alive) continue;
      const d = dist(m.x, m.y, e.x, e.y);
      if (d > R) continue;
      const k = 1 - (0.7 * d) / R;
      const dd = d || 1;
      m.vx += ((m.x - e.x) / dd) * 220 * k;
      m.vy += ((m.y - e.y) / dd) * 220 * k;
      const was = m.alive;
      this.hurtMouse(m, 34 * k, "blast", e);
      if (was && !m.alive) killed++;
    }
    for (const o of this.enemies) {
      if (o === e || !o.alive || o.captured || o.escaped) continue;
      const d = dist(o.x, o.y, e.x, e.y);
      if (d < R + o.radius * 0.5) {
        o.hp -= 140 * (1 - (0.4 * d) / R);
        if (o.kind === "bomber") this.lightFuse(o);
        else if (o.hp <= 0) this.killEnemy(o, "kill");
      }
    }
    e.fuse = -9; // spent
    this.alert("blast" + e.id, killed >= 6 ? `轰！一次带走 ${killed} 只` : "轰！", 0, e.x, e.y, "blast");
    this.killEnemy(e, "kill");
  }

  private updateAnt(e: SimEnemy, dt: number, maxS: number): void {
    e.think -= dt;
    if (e.think <= 0 || e.lock < 0 || !this.mice[e.lock]?.alive) {
      e.think = 0.45 + this.rng.float(0, 0.2);
      e.lock = this.loneliestMouse(e.x, e.y, 280);
    }
    e.zig += dt * 6;
    let tx: number;
    let ty: number;
    if (e.lock >= 0) {
      const m = this.mice[e.lock]!;
      tx = m.x;
      ty = m.y;
    } else {
      tx = this.width * 0.3;
      ty = this.height * 0.5 + Math.sin(e.zig * 0.1 + e.id) * 120;
    }
    this.turnToward(e, tx + Math.cos(e.zig + e.id) * 10, ty + Math.sin(e.zig + e.id) * 10, e.turnRate, dt);
    this.drive(e, dt, maxS, e.accel, 0.88);
  }

  private updateCrab(e: SimEnemy, dt: number, maxS: number): void {
    const c = this.localMouseCentroid(e.x, e.y, 280);
    e.think -= dt;
    if (e.think <= 0) {
      e.think = 0.4;
      const [front, back] = this.frontBack(e, e.radius + 50);
      const q = this.quadrants(e, e.radius + 32);
      const wasPinned = e.stun > 0 && e.frontArmor > 0.8;
      if (q[1]! >= 6 && q[2]! >= 6 && q[3]! >= 6) {
        // Ringed on all sides: it cannot pick a face to defend.
        e.stun = 0.5;
        e.frontArmor = 0.95;
        e.rearBonus = 1.6;
        if (!wasPinned) this.alert("pin" + e.id, "巨钳被围死了，腹甲露出来", 6, e.x, e.y, "shellCrack");
      } else {
        e.frontArmor = ENEMY_DEFS.crab.frontArmor;
        e.rearBonus = ENEMY_DEFS.crab.rearBonus;
      }
      e.turnRate = ENEMY_DEFS.crab.turnRate * (back > front ? 1.6 : 1);
    }
    if (c) {
      const diff = this.turnToward(e, c.x, c.y, e.turnRate, dt);
      const go = Math.cos(Math.abs(diff)) > 0.3 && e.stun <= 0;
      this.drive(e, dt, maxS, go ? e.accel : 0, 0.9);
    } else {
      this.turnToward(e, this.width * 0.3, this.height * 0.5, e.turnRate, dt);
      this.drive(e, dt, maxS, e.accel * 0.6, 0.9);
    }
    if (e.cd <= 0 && e.stun <= 0) this.sweep(e, 1.2, e.attackRange + 12, 26, 150, "sweep");
  }

  /** Arc attack: hits everything in a front arc. Returns hits. */
  private sweep(e: SimEnemy, halfArc: number, reach: number, cap: number, knock: number, kind: "sweep" | "stomp"): number {
    const n = Math.min(BIG_CAP, this.mouseHash.query(e.x, e.y, reach, -1, this.nbBig));
    let hits = 0;
    let killed = 0;
    for (let i = 0; i < n && hits < cap; i++) {
      const m = this.mice[this.nbBig[i]!]!;
      if (!m.alive) continue;
      const d = dist(m.x, m.y, e.x, e.y);
      if (d > reach + m.radius) continue;
      if (halfArc < Math.PI) {
        const ang = Math.abs(angleDiff(Math.atan2(m.y - e.y, m.x - e.x), e.facing));
        if (ang > halfArc) continue;
      }
      const dd = d || 1;
      m.vx += ((m.x - e.x) / dd) * knock;
      m.vy += ((m.y - e.y) / dd) * knock;
      const was = m.alive;
      this.hurtMouse(m, kind === "stomp" ? 18 : e.damage, "sweep", e);
      if (was && !m.alive) killed++;
      hits++;
    }
    if (hits >= 3 || kind === "stomp") {
      e.cd = e.attackCd;
      const txt =
        kind === "stomp"
          ? killed > 0
            ? `母后踩地！震飞 ${hits} 只，${killed} 只没再起来`
            : `母后踩地！震飞 ${hits} 只`
          : killed >= 4
            ? `钳子扫过，${killed} 只排队的鼠被一并带走`
            : "钳子横扫！";
      this.alert(kind + e.id, txt, kind === "stomp" ? 0 : 2.5, e.x, e.y, kind);
    } else if (hits > 0) {
      e.cd = e.attackCd * 0.6;
    }
    return hits;
  }

  private updateTower(e: SimEnemy, _dt: number): void {
    e.vx = 0;
    e.vy = 0;
    if (e.poisonCd > 0) return;
    const c = this.densestMice(e.x, e.y, 560);
    if (!c) {
      e.poisonCd = 0.8;
      return;
    }
    e.poisonCd = ENEMY_DEFS.tower.attackCd + this.rng.float(-0.4, 0.4);
    const flight = 0.9 + dist(e.x, e.y, c.x, c.y) / 900;
    this.hazards.push({
      id: this.nextHazard++,
      kind: "spore",
      x: c.x + this.rng.float(-14, 14),
      y: c.y + this.rng.float(-14, 14),
      r: 60,
      ttl: flight,
      maxTtl: flight,
      strength: 8,
      owner: e.id,
      ox: e.x,
      oy: e.y - e.radius,
    });
    this.alert("spore", "孢子弹在空中划线——最密的地方先挨", 8, c.x, c.y, "spore");
  }

  private updateQueen(e: SimEnemy, dt: number, maxS: number): void {
    // Rear crack reseals.
    if (e.cracked) {
      e.sealT -= dt;
      if (e.sealT <= 0) {
        e.cracked = false;
        e.crack = 0;
        e.frontArmor = ENEMY_DEFS.queen.frontArmor;
        this.alert("qseal", "母后的后背裂缝重新封上了", 2, e.x, e.y);
      }
    }
    e.think -= dt;
    if (e.think <= 0) {
      e.think = 0.3;
      const [front, back] = this.frontBack(e, e.radius + 50);
      const guard = back > front + 2;
      e.turnRate = ENEMY_DEFS.queen.turnRate * (guard ? 2.2 : 1);
      if (guard && back > 12) this.alert("qturn", "母后在转身护住后背", 9, e.x, e.y);
    }
    const c = this.localMouseCentroid(e.x, e.y, 320);
    if (c) {
      const diff = this.turnToward(e, c.x, c.y, e.turnRate, dt);
      this.drive(e, dt, maxS, Math.cos(Math.abs(diff)) > 0.3 && e.stun <= 0 ? e.accel : 0, 0.9);
    } else {
      this.turnToward(e, this.width * 0.35, this.height * 0.5, e.turnRate, dt);
      this.drive(e, dt, maxS, e.accel * 0.5, 0.9);
    }
    // Summon guards.
    e.summonCd -= dt;
    if (e.summonCd <= 0) {
      e.summonCd = e.hp < e.maxHp * 0.5 ? 13 : 17;
      const guards = this.enemies.filter((o) => o.kind === "beetle" && o.alive && !o.captured).length;
      if (guards < 6) {
        for (const side of [-1, 1]) {
          const px = -Math.sin(e.facing) * side;
          const py = Math.cos(e.facing) * side;
          const g = this.addEnemy("beetle", e.x + px * (e.radius + 40), e.y + py * (e.radius + 40));
          g.facing = e.facing;
          this.stats.enemiesStart++;
        }
        this.alert("summon", "母后召来两只护卫", 0, e.x, e.y, "summon");
      }
    }
    // Stomp once wounded.
    {
      e.stompCd -= dt;
      if (e.stompCd <= 0) {
        const near = this.mouseHash.query(e.x, e.y, e.radius + 70, -1, this.nbBig);
        if (near >= 10) {
          e.stompCd = e.hp < e.maxHp * 0.5 ? 4.5 : 6.5;
          this.sweep(e, Math.PI, e.radius + 96, 40, 230, "stomp");
        } else {
          e.stompCd = 1;
        }
      }
    }
  }

  private densestMice(x: number, y: number, r: number): { x: number; y: number } | null {
    // nearest mouse within r, then the centroid around it
    let best: SimMouse | null = null;
    let bd = r * r;
    for (const m of this.mice) {
      if (!m.alive) continue;
      const d2 = dist2(m.x, m.y, x, y);
      if (d2 < bd) {
        bd = d2;
        best = m;
      }
    }
    if (!best) return null;
    return this.localMouseCentroid(best.x, best.y, 90);
  }

  private loneliestMouse(x: number, y: number, r: number): number {
    const n = Math.min(BIG_CAP, this.mouseHash.query(x, y, r, -1, this.nbBig));
    let best = -1;
    let bestScore = 1e9;
    const step = Math.max(1, Math.floor(n / 8));
    for (let i = 0; i < n; i += step) {
      const m = this.mice[this.nbBig[i]!]!;
      if (!m.alive) continue;
      const nn = this.mouseHash.query(m.x, m.y, 34, m.id, this.nb);
      const score = nn * 60 + dist(m.x, m.y, x, y) * 0.3;
      if (score < bestScore) {
        bestScore = score;
        best = m.id;
      }
    }
    if (best < 0) {
      // nothing nearby: head for the closest
      let bd = 1e12;
      for (const m of this.mice) {
        if (!m.alive) continue;
        const d2 = dist2(m.x, m.y, x, y);
        if (d2 < bd) {
          bd = d2;
          best = m.id;
        }
      }
    }
    return best;
  }

  private updateHazards(dt: number): void {
    if (this.hazards.length > 48) {
      let j = 0;
      for (const h of this.hazards) if (h.ttl > 0) this.hazards[j++] = h;
      this.hazards.length = j;
    }
    for (let hi = 0; hi < this.hazards.length; hi++) {
      const h = this.hazards[hi]!;
      if (h.ttl <= 0) continue;
      h.ttl -= dt;
      if (h.kind === "spore") {
        if (h.ttl <= 0) {
          this.hazards.push({
            id: this.nextHazard++,
            kind: "poison",
            x: h.x,
            y: h.y,
            r: h.r,
            ttl: 3.6,
            maxTtl: 3.6,
            strength: h.strength,
            owner: h.owner,
          });
        }
        continue;
      }
      if (h.kind === "poison") {
        const r2 = h.r * h.r;
        for (const m of this.mice) {
          if (!m.alive) continue;
          if (dist2(m.x, m.y, h.x, h.y) <= r2) {
            const fall = 1 - Math.sqrt(dist2(m.x, m.y, h.x, h.y)) / h.r;
            this.hurtMouse(m, h.strength * dt * (0.45 + fall), "poison");
            m.flash = 0.1;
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
    if (how === "kill" && e.kind === "bomber" && e.fuse === -1) {
      // A popped bomber still goes off.
      this.lightFuse(e);
      return;
    }
    e.alive = false;
    const bk = this.stats.byKind[e.kind] ?? (this.stats.byKind[e.kind] = [0, 0]);
    bk[how === "capture" ? 1 : 0]++;
    if (e.rare && how === "capture") {
      this.stats.rareCaptured++;
      this.stats.rareKinds.push(e.kind);
      this.alert("rarecap" + e.id, `${ENEMY_DEFS[e.kind].rareName ?? "稀有变种"}被活着拖走了！`, 0, e.x, e.y, "rare");
    }
    if (e.structure && how === "kill") {
      this.stats.structuresDestroyed++;
      const left = this.stats.structuresTotal - this.stats.structuresDestroyed;
      this.alert("tower" + e.id, left > 0 ? `一座哨塔塌了，还剩 ${left} 座` : "最后一座哨塔塌了", 0, e.x, e.y, "structure");
    }
    if (e.boss && how === "kill") this.stats.bossKilled = true;
    if (e.elite) {
      const rec = this.stats.elites[e.elite] ?? (this.stats.elites[e.elite] = [0, 0]);
      rec[1]++;
      if (how === "kill" && e.elite === "venom") {
        this.hazards.push({ id: this.nextHazard++, kind: "poison", x: e.x, y: e.y, r: 70, ttl: 4, maxTtl: 4, strength: 8, owner: e.id });
        this.stats.venomClouds++;
        this.alert("venom" + e.id, "毒血虫倒下，原地冒起毒雾", 0, e.x, e.y, "poison");
      }
      if (how === "kill" && e.elite === "split") {
        for (const s of [-1, 1]) this.addEnemy("ant", e.x + s * (e.radius + 14), e.y + this.rng.float(-12, 12));
        this.stats.splitAnts += 2;
        this.stats.enemiesStart += 2;
        this.alert("split" + e.id, "它裂开了，钻出两只工蚁", 0, e.x, e.y, "summon");
      }
    }
    if (how === "kill" && this.gluttons > 0) this.feast(e);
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
    // Loot follows what the enemy is worth: an ant crumb is not a crab.
    this.stats.cheeseLoot += (KILL_LOOT[e.kind] ?? 1) * (how === "capture" ? 2 : 1);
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
      if (m.post === 4) d2 *= e.structure ? 0.02 : 4;
      else if (m.post === 2 && (m.wing < 0) !== (e.y > this.height * 0.5)) d2 *= 1.8;
      if (e.structure && m.post !== 4) {
        const quota = m.weights.siege * 0.55 + Math.max(0, m.adapt.structure) * 0.2;
        d2 *= m.hash < quota ? 0.12 : 2.2;
      }
      if (e.fuse >= 0) d2 *= 6; // nobody sane runs at a lit fuse... mostly
      if (e.boss) d2 *= 0.85;
      if (m.af & AB.overChase && Math.abs(e.vx) + Math.abs(e.vy) > 70) d2 *= 0.3;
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
    if (!this.terrain.empty && this.terrain.resolve(m, m.radius)) {
      m.vx *= 0.8;
      m.vy *= 0.8;
    }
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
      } else if (this.stage.mode === "siege" && this.stats.structuresDestroyed >= this.stats.structuresTotal) {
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
    if (this.stage.mode === "siege") {
      if (this.stats.structuresTotal > 0 && this.stats.structuresDestroyed >= this.stats.structuresTotal) {
        this.outcome = "victory";
        this.alert("end", "哨塔全倒。孢子雨停了。", 0, undefined, undefined, "objective");
        this.finalizeLoot();
      }
      return;
    }
    if (this.stage.mode === "boss") {
      if (this.stats.bossKilled) {
        this.outcome = "victory";
        this.alert("end", "母后倒下了。巢穴第一次安静下来。", 0, undefined, undefined, "objective");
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
    if (this.outcome === "victory" && (this.stage.mode === "siege" || this.stage.mode === "boss")) this.stats.cheeseLoot += 20;
    if (this.outcome === "victory") this.stats.cheeseLoot += 10;
    this.stats.cheeseLoot = Math.round(this.stats.cheeseLoot);
    // Biomass comes from mice that come home, never from the fallen.
    const k = this.outcome === "victory" ? 0.1 : this.outcome === "retreated" ? 0.06 : this.outcome === "timeout" ? 0.04 : 0;
    this.stats.biomassLoot = Math.floor(this.stats.miceAlive * k);
  }

  private bumpSyn(id: string): void {
    this.stats.syn[id] = (this.stats.syn[id] ?? 0) + 1;
  }

  private bumpAff(id: string, n = 1): void {
    this.stats.aff[id] = (this.stats.aff[id] ?? 0) + n;
  }

  /** Affix effects on an outgoing bite. */
  private affixMelee(m: SimMouse, e: SimEnemy, ang: number, mul: number, dmg: number): number {
    const af = m.af;
    const shelled = e.traits.armor > 0.5;
    const front = ang < e.frontCone;
    if (af & AB.ironJaw && front && !e.structure) {
      const floor = m.syn & SB.ironPincer && e.traits.large > 0.5 ? 0.6 : 0.4;
      if (mul < floor) {
        if (floor > 0.4) this.bumpSyn("iron-pincer");
        dmg *= floor / Math.max(0.02, mul);
        this.bumpAff("iron-jaw");
      }
    }
    if (af & AB.sharpSpot && shelled && ang > Math.PI - e.rearCone) {
      dmg *= 1.2;
      this.bumpAff("sharp-spot");
    }
    if (af & AB.pincer && e.traits.large > 0.5 && !front) {
      dmg *= 1.35;
      this.bumpAff("pincer");
    }
    if (af & AB.shellHate && shelled) {
      dmg *= 1.3;
      this.bumpAff("shell-hate");
    }
    if (af & AB.shellPhobia && shelled && !e.cracked) dmg *= 0.4;
    if (af & AB.onlyIron && !shelled) {
      dmg *= 0.7;
      this.bumpAff("only-iron");
    }
    return dmg;
  }

  /** Affix effects on incoming damage; returns the damage that lands. */
  private affixHurt(m: SimMouse, dmg: number, cause: DeathCause): number {
    const af = m.af;
    if (af & AB.slick && (cause === "bite" || cause === "sweep" || cause === "swarm")) {
      if (this.rng.next() < (m.syn & SB.slipRun ? 0.33 : 0.22)) {
        this.bumpAff("slick");
        if (m.syn & SB.slipRun) this.bumpSyn("slip-run");
        this.alert("slick", "滑开了", 1.2, m.x, m.y, "dodge");
        return 0;
      }
    }
    if (af & AB.toxinSkin && cause === "poison") {
      const k = m.syn & SB.cleanLung ? 0.3 : 0.45;
      if (m.syn & SB.cleanLung) this.bumpSyn("clean-lung");
      this.bumpAff("toxin-skin", dmg * (1 - k));
      dmg *= k;
    }
    if (af & AB.royalShell) {
      this.bumpAff("royal-shell", dmg * 0.2);
      dmg *= 0.8;
    }
    if (af & AB.loud && m.shoutT <= 0 && cause !== "poison" && cause !== "bramble") {
      m.shoutT = 1.2;
      this.shout(m, 34, 110);
      this.bumpAff("loud");
      this.alert("loud", "吱——！", 1.4, m.x, m.y, "scream");
    }
    return dmg;
  }

  private shout(m: SimMouse, r: number, push: number): void {
    const n = Math.min(24, this.mouseHash.query(m.x, m.y, r, m.id, this.nb));
    for (let i = 0; i < n; i++) {
      const o = this.mice[this.nb[i]!]!;
      if (!o.alive) continue;
      const dx = o.x - m.x;
      const dy = o.y - m.y;
      const d = Math.hypot(dx, dy) || 1;
      o.vx += (dx / d) * push;
      o.vy += (dy / d) * push;
    }
  }

  private affixDeath(m: SimMouse, src?: SimEnemy): void {
    if (m.af & AB.lastMark && src && src.alive) {
      src.marked = Math.min(1.4, src.marked + 0.3);
      this.stats.lastMarks++;
      this.bumpAff("last-mark");
      if (m.syn & SB.seamRelay && src.traits.armor > 0.5) { src.crack += src.maxHp * 0.02; this.bumpSyn("seam-relay"); }
    }
    if (m.af & AB.blastSac) {
      this.bumpAff("blast-sac");
      this.alert("sac" + (this.stats.aff["blast-sac"] ?? 0) % 6, "鼓胀囊炸开了", 0.25, m.x, m.y, "pop");
      if (m.syn & SB.screamBomb) { this.shout(m, 40, 160); this.bumpSyn("scream-bomb"); }
      else {
        const n = Math.min(8, this.mouseHash.query(m.x, m.y, 22, m.id, this.nb));
        for (let i = 0; i < n; i++) {
          const o = this.mice[this.nb[i]!]!;
          if (o.alive && !(o.af & AB.blastSac)) this.hurtMouse(o, 3, "blast");
        }
      }
      for (const e of this.enemies) {
        if (!e.alive || e.captured || e.escaped) continue;
        if (dist2(m.x, m.y, e.x, e.y) < (e.radius + 38) * (e.radius + 38)) {
          e.hp -= 40;
          if (e.kind === "bomber") this.lightFuse(e);
          else if (e.hp <= 0) this.killEnemy(e, "kill");
        }
      }
    }
  }

  /** Gluttons near a fresh kill stop to nibble. */
  private feast(e: SimEnemy): void {
    const n = Math.min(BIG_CAP, this.mouseHash.query(e.x, e.y, 90, -1, this.nbBig));
    let any = 0;
    for (let i = 0; i < n; i++) {
      const m = this.mice[this.nbBig[i]!]!;
      if (!m.alive || !(m.af & AB.glutton) || m.pauseT > 0) continue;
      m.pauseT = m.syn & SB.dinnerThought ? 3 : 1.5;
      if (m.syn & SB.dinnerThought) { this.stats.pauses++; this.bumpSyn("dinner-thought"); }
      any++;
    }
    if (any) {
      this.bumpAff("glutton", any);
      this.alert("feast", `${any} 只停下来啃残骸`, 2, e.x, e.y, "nibble");
    }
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
    reserveAt: -1,
    reserveWhy: "",
    elites: {},
    syn: {},
    rockfalls: 0,
    rockHits: 0,
    venomClouds: 0,
    splitAnts: 0,
    regenHp: 0,
    captainAssists: 0,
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
    blastDeaths: 0,
    sweepDeaths: 0,
    swarmDeaths: 0,
    structuresDestroyed: 0,
    structuresTotal: 0,
    rareSeen: 0,
    rareCaptured: 0,
    rockBites: 0,
    pauses: 0,
    aff: {},
    lastMarks: 0,
    bossKilled: false,
    byKind: {},
    rareKinds: [],
  };
}

type DeathCause = "bite" | "sweep" | "blast" | "swarm" | "poison" | "bramble" | "rock";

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
    default:
      return ENEMY_LABEL[kind];
  }
}
