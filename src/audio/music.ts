/**
 * Procedural background music + ambience on the shared Web Audio context (no files).
 * Moods: "base" (slow pentatonic plucks over a drone, cave drips), "battle" (bass ostinato
 * + percussion whose density follows the fight's intensity), "off". A lookahead scheduler
 * queues notes ~0.3 s ahead; the tab-hidden suspend in SfxBank pauses everything.
 */
import { sfx } from "./sfx";

export type Mood = "off" | "base" | "battle";

// A minor pentatonic around A2..A4 (Hz).
const SCALE = [110, 130.81, 146.83, 164.81, 196, 220, 261.63, 293.66, 329.63, 392, 440];

class Music {
  private mood: Mood = "off";
  private level = 0.5;
  private bus: GainNode | null = null;
  private amb: { src: AudioBufferSourceNode; gain: GainNode; filt: BiquadFilterNode } | null = null;
  private timer = 0;
  private next = 0;
  private beat = 0;
  private walk = 5;
  private heat = 0;
  private seed = 1;

  /** QA snapshot. */
  state(): { mood: Mood; heat: number; beat: number; ctx: string } {
    return { mood: this.mood, heat: Number(this.heat.toFixed(2)), beat: this.beat, ctx: sfx.context()?.state ?? "none" };
  }

  setLevel(v: number): void {
    this.level = Math.max(0, Math.min(1, v));
    const ctx = sfx.context();
    if (this.bus && ctx) this.bus.gain.setTargetAtTime(this.level * 0.5, ctx.currentTime, 0.1);
  }

  /** 0..1: how hot the fight is (bites per second, boss on field). */
  intensity(x: number): void {
    this.heat += (Math.max(0, Math.min(1, x)) - this.heat) * 0.05;
  }

  setMood(m: Mood): void {
    if (m === this.mood) return;
    this.mood = m;
    const ctx = sfx.context();
    if (!ctx) return;
    this.ensure();
    if (this.amb) {
      const target = m === "off" ? 0 : m === "base" ? 0.16 : 0.07;
      this.amb.gain.gain.setTargetAtTime(target, ctx.currentTime, 0.8);
      this.amb.filt.frequency.setTargetAtTime(m === "battle" ? 900 : 420, ctx.currentTime, 0.8);
    }
    this.beat = 0;
    if (m === "battle") this.heat = 0;
    this.next = ctx.currentTime + 0.15;
  }

  /** Call from a user gesture path after sfx.unlock(). */
  ensure(): void {
    const ctx = sfx.context();
    const out = sfx.output();
    if (!ctx || !out) return;
    if (!this.bus) {
      this.bus = ctx.createGain();
      this.bus.gain.value = this.level * 0.5;
      this.bus.connect(out);
    }
    if (!this.amb) {
      // Cave air: looping filtered noise with a slow swell.
      const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let b = 0;
      for (let i = 0; i < d.length; i++) { b = b * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = b * 6; }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filt = ctx.createBiquadFilter();
      filt.type = "lowpass";
      filt.frequency.value = 420;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.07;
      lfoGain.gain.value = 0.05;
      lfo.connect(lfoGain).connect(gain.gain);
      src.connect(filt).connect(gain).connect(this.bus);
      src.start();
      lfo.start();
      this.amb = { src, gain, filt };
    }
    if (!this.timer) this.timer = window.setInterval(() => this.tick(), 90);
  }

  private rand(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private tick(): void {
    const ctx = sfx.context();
    if (!ctx || !this.bus || this.mood === "off" || ctx.state !== "running") return;
    if (this.next < ctx.currentTime - 0.5) this.next = ctx.currentTime + 0.05;
    while (this.next < ctx.currentTime + 0.3) {
      if (this.mood === "base") this.baseStep(this.next);
      else this.battleStep(this.next);
      this.beat++;
    }
  }

  private baseStep(t: number): void {
    const spb = 60 / 72 / 2; // eighth notes at 72 bpm
    if (this.beat % 16 === 0) this.tone(t, SCALE[0]! / 2, 3.2, 0.09, "triangle", 0.8);
    if (this.beat % 16 === 8) this.tone(t, SCALE[2]! / 2, 3.2, 0.07, "triangle", 0.8);
    if (this.rand() < 0.42) {
      this.walk = Math.max(3, Math.min(SCALE.length - 1, this.walk + Math.round((this.rand() - 0.5) * 3)));
      this.pluck(t, SCALE[this.walk]!, 0.05 + this.rand() * 0.03);
    }
    if (this.rand() < 0.035) this.tone(t, 1400 + this.rand() * 900, 0.18, 0.025, "sine", 0.001); // drip
    this.next += spb;
  }

  private battleStep(t: number): void {
    const h = this.heat;
    const spb = 60 / (96 + h * 36) / 2;
    const step = this.beat % 8;
    const bassLine = [0, 0, 4, 0, 3, 0, 4, 2];
    if (step % 2 === 0) this.tone(t, SCALE[bassLine[step]!]! / 2, spb * 1.6, 0.11, "sawtooth", 0.01, 380 + h * 600);
    if (step === 0 || step === 4) this.drum(t, 0.16 + h * 0.08);
    if (h > 0.25 && (step === 2 || step === 6)) this.hat(t, 0.05 + h * 0.04);
    if (h > 0.55 && step % 2 === 1) this.hat(t, 0.03);
    if (h > 0.4 && this.rand() < 0.18 + h * 0.2) {
      this.walk = Math.max(5, Math.min(SCALE.length - 1, this.walk + Math.round((this.rand() - 0.5) * 4)));
      this.pluck(t, SCALE[this.walk]!, 0.04);
    }
    this.next += spb;
  }

  private tone(t: number, f: number, dur: number, g: number, type: OscillatorType, attack: number, cutoff = 2400): void {
    const ctx = sfx.context()!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const flt = ctx.createBiquadFilter();
    flt.type = "lowpass";
    flt.frequency.value = cutoff;
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(0.0001, t);
    gn.gain.exponentialRampToValueAtTime(g, t + Math.max(0.005, attack));
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(flt).connect(gn).connect(this.bus!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private pluck(t: number, f: number, g: number): void {
    this.tone(t, f, 0.9, g, "triangle", 0.004, 1800);
    this.tone(t, f * 2, 0.35, g * 0.3, "sine", 0.003, 3000);
  }

  private drum(t: number, g: number): void {
    const ctx = sfx.context()!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(g, t);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(gn).connect(this.bus!);
    o.start(t);
    o.stop(t + 0.3);
  }

  private hat(t: number, g: number): void {
    const ctx = sfx.context()!;
    const nb = sfx.noiseBuffer();
    if (!nb) return;
    const src = ctx.createBufferSource();
    src.buffer = nb;
    const f = ctx.createBiquadFilter();
    f.type = "highpass";
    f.frequency.value = 6000;
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(g, t);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    src.connect(f).connect(gn).connect(this.bus!);
    src.start(t, Math.random() * 0.5, 0.08);
  }
}

export const music = new Music();
