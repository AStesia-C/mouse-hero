/**
 * Tiny synthesized SFX bank (Web Audio, no files). Everything is generated
 * from oscillators and a shared noise buffer, so nothing to download.
 * Volume is modest by default; muted state persists via settings.
 */
export type Sfx =
  | "click" | "bite" | "crack" | "blast" | "capture" | "sweep" | "stomp" | "summon"
  | "structure" | "rare" | "think" | "dodge" | "scream" | "pop" | "poison"
  | "victory" | "defeat" | "train" | "upgrade" | "spore";

class SfxBank {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** Post-compressor node music connects to (music has its own level, not the sfx volume). */
  private out: AudioNode | null = null;
  private noise: AudioBuffer | null = null;
  private volume = 0.5;
  private muted = false;
  private last: Record<string, number> = {};

  configure(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.35, this.ctx.currentTime, 0.02);
    if (this.out && this.ctx) (this.out as GainNode).gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.02);
  }

  /** Shared context / output for the music module (null until unlocked). */
  context(): AudioContext | null { return this.ctx; }
  output(): AudioNode | null { return this.out; }
  noiseBuffer(): AudioBuffer | null { return this.noise; }

  /** Tab hidden: suspend the whole audio graph; resume when visible again. */
  setHidden(hidden: boolean): void {
    if (!this.ctx) return;
    if (hidden && this.ctx.state === "running") void this.ctx.suspend();
    else if (!hidden && this.ctx.state === "suspended") void this.ctx.resume();
  }

  /** Must be called from a user gesture at least once (browser autoplay rules). */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch {
      return;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume * 0.35;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 6;
    this.master.connect(comp).connect(this.ctx.destination);
    // Music bus goes through its own gate so "mute" silences it too.
    const gate = this.ctx.createGain();
    gate.gain.value = this.muted ? 0 : 1;
    gate.connect(comp);
    this.out = gate;
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  play(name: Sfx, opts: { gap?: number; gain?: number } = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted || this.volume <= 0) return;
    const now = ctx.currentTime;
    const gap = opts.gap ?? 0.04;
    if ((this.last[name] ?? -1) + gap > now) return;
    this.last[name] = now;
    const g = opts.gain ?? 1;
    const r = () => 0.92 + Math.random() * 0.16;
    switch (name) {
      case "click": this.tone(1200 * r(), 0.03, "triangle", 0.18 * g); break;
      case "bite": this.noiseHit(2400 * r(), 0.035, 0.12 * g, "bandpass", 6); this.tone(700 * r(), 0.025, "square", 0.03 * g); break;
      case "crack":
        this.noiseHit(1800, 0.12, 0.5 * g, "bandpass", 2);
        this.tone(140, 0.18, "sine", 0.35 * g, 70);
        break;
      case "blast":
        this.noiseHit(900, 0.6, 0.9 * g, "lowpass", 0.7, 120);
        this.tone(70, 0.5, "sine", 0.6 * g, 32);
        break;
      case "capture": this.tone(520, 0.09, "triangle", 0.25 * g, 880); this.tone(880, 0.12, "triangle", 0.18 * g, 1320, 0.08); break;
      case "sweep": this.noiseHit(600, 0.28, 0.4 * g, "bandpass", 1.2, 2600); break;
      case "stomp": this.tone(55, 0.35, "sine", 0.7 * g, 30); this.noiseHit(300, 0.25, 0.35 * g, "lowpass", 1); break;
      case "summon": for (let i = 0; i < 3; i++) this.tone(300 + i * 90, 0.08, "sine", 0.18 * g, 500 + i * 120, i * 0.06); break;
      case "structure": this.noiseHit(400, 0.9, 0.7 * g, "lowpass", 0.8, 80); this.tone(48, 0.8, "sine", 0.5 * g, 28); break;
      case "rare": [988, 1319, 1568, 1976].forEach((f, i) => this.tone(f, 0.12, "triangle", 0.14 * g, undefined, i * 0.07)); break;
      case "think": this.tone(660, 0.08, "sine", 0.1 * g, 990); break;
      case "dodge": this.tone(1400, 0.07, "sine", 0.1 * g, 2400); break;
      case "scream": this.tone(1800 * r(), 0.09, "square", 0.06 * g, 2600); break;
      case "pop": this.noiseHit(1500, 0.08, 0.3 * g, "bandpass", 3); this.tone(220, 0.08, "sine", 0.2 * g, 90); break;
      case "poison": this.noiseHit(5000, 0.5, 0.12 * g, "highpass", 0.5); break;
      case "spore": this.tone(260, 0.2, "sine", 0.12 * g, 420); break;
      case "train": [392, 494, 587].forEach((f, i) => this.tone(f, 0.12, "triangle", 0.12 * g, undefined, i * 0.08)); break;
      case "upgrade": [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.1, "triangle", 0.13 * g, undefined, i * 0.06)); break;
      case "victory": [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.22, "triangle", 0.16 * g, undefined, i * 0.11)); break;
      case "defeat": [392, 349, 311, 262].forEach((f, i) => this.tone(f, 0.3, "triangle", 0.14 * g, f * 0.97, i * 0.18)); break;
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType, gain: number, to?: number, delay = 0): void {
    const ctx = this.ctx!;
    const t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const gn = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
    gn.gain.setValueAtTime(0.0001, t0);
    gn.gain.exponentialRampToValueAtTime(gain, t0 + 0.006);
    gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(gn).connect(this.master!);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  private noiseHit(freq: number, dur: number, gain: number, type: BiquadFilterType, q: number, to?: number): void {
    const ctx = this.ctx!;
    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t0);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(gain, t0);
    gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(gn).connect(this.master!);
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + dur + 0.02);
  }
}

export const sfx = new SfxBank();

// ---------------------------------------------------------------- settings

export interface Settings {
  volume: number;
  muted: boolean;
  speed: 1 | 2;
  reducedFx: boolean;
  /** Contextual flow hints (stepper, base dock, first-battle teaching). Default on. */
  hints: boolean;
  /** Background music level 0..1 (ambience included). */
  music: number;
}

const KEY = "mouse-hero-settings";

export function loadSettings(): Settings {
  const def: Settings = { volume: 0.5, muted: false, speed: 1, reducedFx: false, hints: true, music: 0.4 };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return def;
    const s = JSON.parse(raw) as Partial<Settings>;
    return {
      volume: typeof s.volume === "number" ? s.volume : def.volume,
      muted: !!s.muted,
      speed: s.speed === 2 ? 2 : 1,
      reducedFx: !!s.reducedFx,
      hints: s.hints !== false,
      music: typeof s.music === "number" ? Math.max(0, Math.min(1, s.music)) : def.music,
    };
  } catch {
    return def;
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}
