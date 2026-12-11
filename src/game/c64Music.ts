/**
 * Authentic Commodore 64 (MOS 6581/8580 SID) 3-Voice Chiptune Soundtrack Engine
 * Inspired by 1986 C64 action-funk SID classics like Martin Galway's "Cobra":
 *  - Voice 1: Driving syncopated octave pulse/saw bass with resonant SID lowpass sweep
 *  - Voice 2: Sparkling 50Hz C64 chord arpeggios & gated PWM synth-brass stabs
 *  - Voice 3: Heroic 80s action pulse-lead with grace-note pitch slides & delayed vibrato
 *  - SID Percussion: Pitch-dropped triangle/pulse kick + stepped LFSR 8-bit noise snare/hats
 */

export type MusicMood = 'off' | 'title' | 'action' | 'boss' | 'paused';

export interface MusicStepSnapshot {
  step: number;
  bar: number;
  bassMidi: number | null;
  leadMidi: number | null;
  leadSlideFrom: number | null;
  leadDurSteps: number;
  arpChord: readonly number[] | null;
  drum: 'K' | 'S' | 'H' | 'O' | 'T' | 'KS' | null;
}

export const C64_PATTERN_LENGTH = 256; // 16 bars × 16 sixteenth-note steps

// MIDI helper (A4 = 69 = 440Hz)
export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Note constants for crisp, readable tracker-style patterns
const __ = null;
const A1 = 33, Bb1 = 34, C2 = 36, Cs2 = 37, D2 = 38, E2 = 40, F2 = 41, G2 = 43, A2 = 45, Bb2 = 46, C3 = 48, Cs3 = 49, D3 = 50, E3 = 52, F3 = 53, G3 = 55;
const A3 = 57, Bb3 = 58, C4 = 60, Cs4 = 61, D4 = 62, E4 = 64, F4 = 65, G4 = 67, A4 = 69, Bb4 = 70, C5 = 72, Cs5 = 73, D5 = 74, E5 = 76, F5 = 77, G5 = 79, A5 = 81;

// Classic C64 3-note chord voicings for rapid 50Hz SID arpeggios
const CHORD_DM = [D4, F4, A4] as const;
const CHORD_DM_HI = [F4, A4, D5] as const;
const CHORD_F = [C4, F4, A4] as const;
const CHORD_C = [C4, E4, G4] as const;
const CHORD_BB = [Bb3, D4, F4] as const;
const CHORD_GM = [D4, G4, Bb4] as const;
const CHORD_A7 = [Cs4, E4, A4] as const;
const CHORD_A7_HI = [E4, G4, Cs5] as const;

// 16-bar Chord Progression (one chord per bar — classic 80s street-action minor-funk arc)
// Bars 0-3 (A1):  Dm  | F   | C   | Bb -> A7
// Bars 4-7 (A2):  Dm  | Gm  | Bb  | A7
// Bars 8-11 (B):  Bb  | C   | Dm  | Gm -> A7
// Bars 12-15 (C): Dm  | C   | Bb  | A7
const BAR_CHORDS: ReadonlyArray<readonly number[]> = [
  CHORD_DM, CHORD_F, CHORD_C, CHORD_BB,
  CHORD_DM_HI, CHORD_GM, CHORD_BB, CHORD_A7,
  CHORD_BB, CHORD_C, CHORD_DM_HI, CHORD_GM,
  CHORD_DM, CHORD_C, CHORD_BB, CHORD_A7_HI,
];

// Voice 1: Driving Funk-Rock Octave SID Bassline (16 steps per bar × 16 bars = 256 steps)
const BASS_BARS: ReadonlyArray<ReadonlyArray<number | null>> = [
  // Section A1 — Iconic Cobra-style pumping octave slap groove in D minor
  [D2, __, D3, D2, __, D2, F2, __, G2, __, A2, G2, F2, __, C3, D2],
  [F2, __, F3, F2, __, F2, G2, __, A2, __, C3, A2, G2, __, F2, E2],
  [C2, __, C3, C2, __, C2, D2, __, E2, __, G2, E2, D2, __, C2, Bb1],
  [Bb1, __, Bb2, Bb1, __, C2, C3, __, A1, __, A2, Cs2, E2, G2, A2, Cs3],

  // Section A2 — Heavier funk bounce climbing to Gm & A7 turnaround
  [D2, __, D3, D2, F2, __, D3, D2, A2, __, G2, F2, D2, __, C2, D2],
  [G2, __, G3, G2, __, G2, A2, __, Bb2, __, D3, Bb2, A2, __, G2, F2],
  [Bb1, __, Bb2, Bb1, __, Bb1, C2, __, D2, __, F2, D2, C2, __, Bb1, __],
  [A1, __, A2, A1, Cs2, __, E2, __, G2, A2, G2, E2, Cs2, __, A1, __],

  // Section B — Dramatic 80s nocturnal thriller bridge (pumping 8th/16th pulse)
  [Bb1, Bb1, Bb2, __, Bb1, Bb1, Bb2, __, Bb1, C2, D2, F2, Bb2, __, F2, __],
  [C2, C2, C3, __, C2, C2, C3, __, C2, D2, E2, G2, C3, __, G2, __],
  [D2, D2, D3, __, D2, F2, A2, __, D3, __, C3, A2, G2, F2, D2, C2],
  [G2, __, G3, G2, F2, __, E2, __, A1, A1, A2, __, Cs2, E2, G2, A2],

  // Section C — High-octane syncopated solo climax & fill back to bar 0
  [D2, D3, __, D2, F2, __, G2, A2, D2, D3, __, C3, A2, G2, F2, E2],
  [C2, C3, __, C2, E2, __, G2, E2, C2, C3, __, Bb2, G2, E2, D2, C2],
  [Bb1, Bb2, __, Bb1, D2, __, F2, D2, Bb1, Bb2, __, C2, D2, F2, G2, __],
  [A1, A2, A1, Cs2, E2, A2, G2, E2, A1, A2, Cs3, A2, G2, E2, Cs2, A1],
];

// Lead event tuple: [noteMidi, durationIn16ths, optionalSlideFromMidi]
type LeadCell = readonly [number, number, number?] | null;

// Voice 3: Swaggering, Heroic C64 Action Lead Melody with Galway Pitch-Bend Slides
const LEAD_BARS: ReadonlyArray<ReadonlyArray<LeadCell>> = [
  // Section A1 — Bold punchy 80s action-cop signature riff
  [[D5, 2, C5], __, [F5, 2], __, [E5, 1], [D5, 2], __, [A4, 3], __, __, [C5, 2], __, [D5, 2], __, [A4, 2], __],
  [[F5, 3, E5], __, __, [G5, 1], [A5, 3], __, __, [G5, 1], [F5, 2], __, [E5, 2], __, [C5, 3], __, __, __],
  [[E5, 2, D5], __, [G5, 2], __, [F5, 1], [E5, 2], __, [C5, 3], __, __, [D5, 2], __, [E5, 2], __, [G5, 2], __],
  [[F5, 3], __, __, [D5, 1], [E5, 2], __, [C5, 2], __, [Cs5, 3, C5], __, __, [A4, 1], [E5, 2], __, [Cs5, 2], __],

  // Section A2 — Rising heroic answer hook with swaggering syncopation
  [[D5, 2, C5], __, [A5, 3, G5], __, __, [G5, 1], [F5, 2], __, [E5, 2], __, [D5, 2], __, [C5, 2], __, [D5, 2], __],
  [[G5, 3, F5], __, __, [A5, 1], [G5, 2], __, [F5, 2], __, [D5, 3], __, __, [Bb4, 1], [D5, 2], __, [F5, 2], __],
  [[F5, 2], __, [D5, 2], __, [F5, 2], __, [G5, 2], __, [A5, 4, G5], __, __, __, [G5, 2], __, [F5, 2], __],
  [[E5, 4, D5], __, __, __, [Cs5, 2], __, [E5, 2], __, [A5, 3, G5], __, __, [G5, 1], [E5, 2], __, [Cs5, 2], __],

  // Section B — Dramatic neon-noir soaring melody over pulsing arps
  [[D5, 4, C5], __, __, __, [F5, 2], __, [E5, 2], __, [D5, 6], __, __, __, __, __, [C5, 2], __],
  [[E5, 4, D5], __, __, __, [G5, 2], __, [F5, 2], __, [E5, 6], __, __, __, __, __, [G5, 2], __],
  [[A5, 5, G5], __, __, __, __, [G5, 1], [F5, 2], __, [D5, 3], __, __, [C5, 1], [D5, 2], __, [F5, 2], __],
  [[G5, 3, F5], __, __, [F5, 1], [E5, 2], __, [D5, 2], __, [Cs5, 4], __, __, __, [E5, 2], __, [A5, 2], __],

  // Section C — High-energy Galway C64 funk-rock shred & turnaround
  [[A5, 1], [G5, 1], [F5, 1], [D5, 1], [F5, 2], __, [A5, 2], __, [G5, 1], [F5, 1], [D5, 1], [C5, 1], [D5, 2], __, [F5, 2], __],
  [[G5, 1], [F5, 1], [E5, 1], [C5, 1], [E5, 2], __, [G5, 2], __, [A5, 2, G5], __, [G5, 2], __, [E5, 2], __, [C5, 2], __],
  [[F5, 2], __, [D5, 1], [F5, 1], [G5, 2, F5], __, [F5, 2], __, [D5, 2], __, [Bb4, 2], __, [D5, 2], __, [F5, 2], __],
  [[E5, 2, D5], __, [Cs5, 2], __, [E5, 2], __, [G5, 2], __, [A5, 2], __, [G5, 1], [E5, 1], [Cs5, 2], __, [A4, 2], __],
];

// SID Percussion patterns (K=Kick, S=Snare, H=Closed Hat, O=Open Hat, T=SID Tom, KS=Kick+Snare)
type DrumCell = 'K' | 'S' | 'H' | 'O' | 'T' | 'KS' | null;
const DRUM_GROOVE: ReadonlyArray<DrumCell> = [
  'K', 'H', 'H', 'H', 'S', 'H', 'K', 'H', 'K', 'H', 'O', 'H', 'S', 'H', 'K', 'H',
];
const DRUM_FILL_BAR3: ReadonlyArray<DrumCell> = [
  'K', 'H', 'H', 'K', 'S', 'H', 'K', 'H', 'K', 'H', 'T', 'T', 'S', 'T', 'S', 'S',
];
const DRUM_FILL_BAR15: ReadonlyArray<DrumCell> = [
  'K', 'H', 'K', 'H', 'S', 'H', 'T', 'T', 'K', 'S', 'T', 'S', 'KS', 'S', 'T', 'S',
];
const DRUM_BRIDGE: ReadonlyArray<DrumCell> = [
  'K', 'H', 'K', 'H', 'S', 'H', 'H', 'K', 'K', 'H', 'O', 'H', 'S', 'H', 'T', 'H',
];

export function getMusicStepSnapshot(stepIndex: number): MusicStepSnapshot {
  const step = ((stepIndex % C64_PATTERN_LENGTH) + C64_PATTERN_LENGTH) % C64_PATTERN_LENGTH;
  const bar = Math.floor(step / 16);
  const sub = step % 16;

  const bassMidi = BASS_BARS[bar][sub];
  const leadCell = LEAD_BARS[bar][sub];
  const leadMidi = leadCell ? leadCell[0] : null;
  const leadDurSteps = leadCell ? leadCell[1] : 0;
  const leadSlideFrom = leadCell && leadCell[2] !== undefined ? leadCell[2] : null;

  // Bar 3 & 11 split chord on beat 3 (sub >= 8) into A7 turnaround!
  let arpChord: readonly number[] | null = null;
  const triggerArp =
    bar >= 8 && bar <= 11
      ? sub % 2 === 0 // Pulsing 8th-note neon arps in Bridge
      : sub === 0 || sub === 4 || sub === 6 || sub === 10 || sub === 12; // Funky gated syncopation
  if (triggerArp) {
    if ((bar === 3 || bar === 11) && sub >= 8) {
      arpChord = CHORD_A7;
    } else {
      arpChord = BAR_CHORDS[bar];
    }
  }

  let drum: DrumCell;
  if (bar === 15) {
    drum = DRUM_FILL_BAR15[sub];
  } else if (bar === 3 || bar === 7 || bar === 11) {
    drum = DRUM_FILL_BAR3[sub];
  } else if (bar >= 8 && bar <= 10) {
    drum = DRUM_BRIDGE[sub];
  } else {
    drum = DRUM_GROOVE[sub];
  }

  return {
    step,
    bar,
    bassMidi,
    leadMidi,
    leadSlideFrom,
    leadDurSteps,
    arpChord,
    drum,
  };
}

/**
 * Generates an exact band-limited Fourier PeriodicWave for any pulse duty cycle (0.05..0.5),
 * giving genuine MOS 6581/8580 SID rectangular pulse waveforms with zero digital aliasing.
 */
function createPulseWave(ctx: AudioContext, duty: number): PeriodicWave {
  const harmonics = 32;
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  for (let k = 1; k <= harmonics; k++) {
    imag[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
  }
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
}

/**
 * Generates a quantized 15-bit LFSR-like stepped noise buffer replicating the iconic
 * crunchy metallic hi-hats and snares of the Commodore 64 SID noise channel.
 */
function createSidNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const duration = 0.6;
  const length = Math.floor(ctx.sampleRate * duration);
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);

  // Classic 23-bit SID LFSR stepped every 3 samples (~14.7kHz sample-and-hold grit)
  let reg = 0x7ffff8;
  let held = 0;
  for (let i = 0; i < length; i++) {
    if (i % 3 === 0) {
      const bit = ((reg >> 22) ^ (reg >> 17)) & 1;
      reg = ((reg << 1) | bit) & 0x7fffff;
      const outByte =
        ((reg >> 15) & 0x80) |
        ((reg >> 14) & 0x40) |
        ((reg >> 11) & 0x20) |
        ((reg >> 9) & 0x10) |
        ((reg >> 6) & 0x08) |
        ((reg >> 4) & 0x04) |
        ((reg >> 2) & 0x02) |
        (reg & 0x01);
      held = (outByte / 127.5) - 1;
    }
    data[i] = held;
  }
  return buf;
}

export class C64SidMusicPlayer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sidFilter: BiquadFilterNode | null = null;
  private sidNoise: AudioBuffer | null = null;
  private pulseThin: PeriodicWave | null = null; // 18% duty — biting metallic SID lead/arp
  private pulseMid: PeriodicWave | null = null;  // 30% duty — classic hollow funk bass/lead
  private pulseWide: PeriodicWave | null = null; // 44% duty — warm chunky synth-brass

  private timerId: number | null = null;
  private nextStepTime = 0;
  private currentStep = 0;
  private mood: MusicMood = 'off';
  private enabled = true;
  private muted = false;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(val: boolean): void {
    this.enabled = val;
    this.updateVolumeAndTransport();
  }

  public toggleEnabled(): boolean {
    this.enabled = !this.enabled;
    this.updateVolumeAndTransport();
    return this.enabled;
  }

  public setMuted(val: boolean): void {
    this.muted = val;
    this.updateVolumeAndTransport();
  }

  public getMood(): MusicMood {
    return this.mood;
  }

  public setMood(nextMood: MusicMood, ctx?: AudioContext | null): void {
    const changed = this.mood !== nextMood;
    this.mood = nextMood;
    if (ctx && !this.ctx) {
      this.attachContext(ctx);
    }
    if (changed && nextMood === 'action' && this.timerId === null) {
      this.currentStep = 0;
    }
    this.updateVolumeAndTransport();
  }

  public attachContext(ctx: AudioContext): void {
    if (this.ctx === ctx && this.masterGain) return;
    this.ctx = ctx;

    // Master SID bus -> subtle 6581 warm resonant filter -> gentle soft clip -> destination
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);

    const sidLp = ctx.createBiquadFilter();
    sidLp.type = 'lowpass';
    sidLp.frequency.setValueAtTime(6400, ctx.currentTime);
    sidLp.Q.setValueAtTime(1.15, ctx.currentTime);

    gain.connect(sidLp);
    sidLp.connect(ctx.destination);

    this.masterGain = gain;
    this.sidFilter = sidLp;
    this.sidNoise = createSidNoiseBuffer(ctx);
    this.pulseThin = createPulseWave(ctx, 0.18);
    this.pulseMid = createPulseWave(ctx, 0.3);
    this.pulseWide = createPulseWave(ctx, 0.44);

    this.updateVolumeAndTransport();
  }

  public stop(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0.0001, now, 0.04);
    }
  }

  private targetGain(): number {
    if (!this.enabled || this.muted || this.mood === 'off') return 0;
    if (this.mood === 'paused') return 0.075;
    if (this.mood === 'title') return 0.19;
    if (this.mood === 'boss') return 0.25;
    return 0.23; // 'action' — bold C64 groove balanced cleanly beneath gunshots & SFX
  }

  private stepDurationSec(): number {
    // 136 BPM for classic Cobra action-funk groove; 146 BPM during Iron Overlord boss battle
    const bpm = this.mood === 'boss' ? 146 : this.mood === 'title' ? 132 : 136;
    return 60 / bpm / 4; // 16th note duration
  }

  private updateVolumeAndTransport(): void {
    const shouldPlay =
      this.enabled && !this.muted && this.mood !== 'off' && this.ctx !== null;

    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      const target = this.targetGain();
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(target, now, target === 0 ? 0.02 : 0.06);
    }

    if (!shouldPlay) {
      if (this.timerId !== null) {
        window.clearInterval(this.timerId);
        this.timerId = null;
      }
      return;
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (this.timerId === null && this.ctx) {
      this.nextStepTime = this.ctx.currentTime + 0.05;
      this.timerId = window.setInterval(() => this.schedulerTick(), 25);
    }
  }

  private schedulerTick(): void {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') return;

    const lookahead = 0.12;
    const stepSec = this.stepDurationSec();

    // Prevent runaway catch-up if tab was backgrounded
    if (this.nextStepTime < ctx.currentTime - 0.25) {
      this.nextStepTime = ctx.currentTime + 0.04;
    }

    while (this.nextStepTime < ctx.currentTime + lookahead) {
      const snap = getMusicStepSnapshot(this.currentStep);
      this.scheduleStep(ctx, snap, this.nextStepTime, stepSec);
      this.nextStepTime += stepSec;
      this.currentStep = (this.currentStep + 1) % C64_PATTERN_LENGTH;
    }
  }

  private scheduleStep(
    ctx: AudioContext,
    snap: MusicStepSnapshot,
    t: number,
    stepSec: number
  ): void {
    if (!this.masterGain) return;

    const isBoss = this.mood === 'boss';
    const isTitle = this.mood === 'title';

    // Animate global 6581 master filter slightly across bars for organic C64 warmth
    if (this.sidFilter && snap.step % 4 === 0) {
      const sweep =
        (isBoss ? 5400 : 4800) +
        Math.sin((snap.step / C64_PATTERN_LENGTH) * Math.PI * 8) * 1800;
      this.sidFilter.frequency.setTargetAtTime(sweep, t, 0.08);
    }

    // 1. VOICE 1 — Punchy Slapped Octave SID Bass (PWM Pulse + Sawtooth Hybrid through resonant LP)
    if (snap.bassMidi !== null) {
      const bassMidi = isBoss ? snap.bassMidi + 1 : snap.bassMidi; // +1 semitone tension on boss floor!
      this.playSidBass(ctx, midiToHz(bassMidi), t, stepSec * 1.12, isBoss);
    }

    // 2. VOICE 2 — Sparkling 50Hz C64 Chord Arpeggios (root -> 3rd -> 5th -> octave cycling every 22ms!)
    if (snap.arpChord) {
      const chord = isBoss
        ? snap.arpChord.map((m) => m + 1)
        : snap.arpChord;
      const arpDur = snap.bar >= 8 && snap.bar <= 11 ? stepSec * 1.85 : stepSec * 1.65;
      this.playSidArp(ctx, chord, t, arpDur, isTitle ? 0.14 : 0.17);
    }

    // 3. VOICE 3 — Heroic 80s Action Pulse Lead with Galway Grace-Note Pitch Slides & Delayed Vibrato
    if (snap.leadMidi !== null && (!isTitle || snap.bar < 8)) {
      const shift = isBoss ? 1 : 0;
      const targetHz = midiToHz(snap.leadMidi + shift);
      const slideHz =
        snap.leadSlideFrom !== null ? midiToHz(snap.leadSlideFrom + shift) : null;
      const dur = Math.max(stepSec * 0.9, snap.leadDurSteps * stepSec * 0.94);
      this.playSidLead(ctx, targetHz, slideHz, t, dur, isBoss);
    }

    // 4. SID PERCUSSION — Punchy Pitch-Drop Kick + Stepped LFSR Noise Snare/Hats/Toms
    if (snap.drum) {
      this.playSidDrum(ctx, snap.drum, t, isBoss);
    }
  }

  private playSidBass(
    ctx: AudioContext,
    freq: number,
    t: number,
    dur: number,
    isBoss: boolean
  ): void {
    const osc = ctx.createOscillator();
    if (this.pulseMid) {
      osc.setPeriodicWave(this.pulseMid);
    } else {
      osc.type = 'sawtooth';
    }
    osc.frequency.setValueAtTime(freq, t);

    // Subtle sub-punch octave saw layer for authentic C64 low-end growl
    const sub = ctx.createOscillator();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(freq, t);

    // Iconic 6581 resonant lowpass pluck envelope
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(isBoss ? 5.2 : 3.8, t);
    filter.frequency.setValueAtTime(freq * (isBoss ? 8.5 : 6.8), t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(180, freq * 1.6), t + dur * 0.85);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.32, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.14, t + dur * 0.45);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.45, t);

    osc.connect(filter);
    sub.connect(subGain);
    subGain.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain!);

    osc.start(t);
    sub.start(t);
    osc.stop(t + dur + 0.02);
    sub.stop(t + dur + 0.02);
  }

  private playSidArp(
    ctx: AudioContext,
    midiNotes: readonly number[],
    t: number,
    dur: number,
    peakGain: number
  ): void {
    const osc = ctx.createOscillator();
    if (this.pulseThin) {
      osc.setPeriodicWave(this.pulseThin);
    } else {
      osc.type = 'square';
    }

    // Authentic PAL C64 50Hz (20ms) rapid arpeggio frequency stepping!
    const frameSec = 0.022;
    const steps = Math.max(3, Math.ceil(dur / frameSec));
    for (let i = 0; i < steps; i++) {
      const m = midiNotes[i % midiNotes.length];
      osc.frequency.setValueAtTime(midiToHz(m), t + i * frameSec);
    }

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2100, t);
    filter.Q.setValueAtTime(0.95, t);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peakGain, t + 0.005);
    env.gain.exponentialRampToValueAtTime(peakGain * 0.55, t + dur * 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain!);

    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private playSidLead(
    ctx: AudioContext,
    freq: number,
    slideFromHz: number | null,
    t: number,
    dur: number,
    isBoss: boolean
  ): void {
    // Dual slightly-detuned narrow/wide SID pulse voices produce classic lush C64 PWM shimmer!
    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    if (this.pulseThin && this.pulseWide) {
      oscA.setPeriodicWave(this.pulseThin);
      oscB.setPeriodicWave(this.pulseWide);
    } else {
      oscA.type = 'square';
      oscB.type = 'sawtooth';
    }

    // Classic Galway upward/downward pitch-bend slide into hero note
    if (slideFromHz !== null) {
      oscA.frequency.setValueAtTime(slideFromHz, t);
      oscA.frequency.exponentialRampToValueAtTime(freq, t + 0.042);
      oscB.frequency.setValueAtTime(slideFromHz * 1.0045, t);
      oscB.frequency.exponentialRampToValueAtTime(freq * 1.0045, t + 0.042);
    } else {
      oscA.frequency.setValueAtTime(freq, t);
      oscB.frequency.setValueAtTime(freq * 1.0045, t);
    }

    // Delayed 6.2Hz SID vibrato on longer held notes (> 0.22s)
    let vibOsc: OscillatorNode | null = null;
    if (dur >= 0.22) {
      vibOsc = ctx.createOscillator();
      const vibGain = ctx.createGain();
      vibOsc.type = 'sine';
      vibOsc.frequency.setValueAtTime(6.2, t);
      vibGain.gain.setValueAtTime(0.0001, t);
      vibGain.gain.setValueAtTime(0.0001, t + 0.09);
      vibGain.gain.linearRampToValueAtTime(freq * 0.013, t + 0.19);
      vibOsc.connect(vibGain);
      vibGain.connect(oscA.frequency);
      vibGain.connect(oscB.frequency);
      vibOsc.start(t);
      vibOsc.stop(t + dur + 0.03);
    }

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(isBoss ? 4.4 : 2.8, t);
    filter.frequency.setValueAtTime(Math.min(7200, freq * 7.5), t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(900, freq * 2.4), t + dur);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.24, t + 0.007);
    env.gain.exponentialRampToValueAtTime(0.16, t + Math.min(0.08, dur * 0.4));
    env.gain.setValueAtTime(0.16, t + Math.max(0.02, dur - 0.04));
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const oscBGain = ctx.createGain();
    oscBGain.gain.setValueAtTime(0.55, t);

    oscA.connect(filter);
    oscB.connect(oscBGain);
    oscBGain.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain!);

    oscA.start(t);
    oscB.start(t);
    oscA.stop(t + dur + 0.025);
    oscB.stop(t + dur + 0.025);
  }

  private playSidDrum(
    ctx: AudioContext,
    kind: 'K' | 'S' | 'H' | 'O' | 'T' | 'KS',
    t: number,
    isBoss: boolean
  ): void {
    const playKick = () => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(isBoss ? 215 : 188, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.068);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.46, t + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.095);

      osc.connect(env);
      env.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.11);

      // Tiny 10ms SID noise attack click on kick transient
      this.playSidNoiseBurst(ctx, t, 0.014, 'highpass', 2400, 0.12);
    };

    const playSnare = () => {
      // Pitched SID snare body
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, t);
      osc.frequency.exponentialRampToValueAtTime(105, t + 0.055);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.24, t + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.068);
      osc.connect(env);
      env.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.08);

      // Stepped LFSR gated C64 snare snap
      this.playSidNoiseBurst(ctx, t, 0.115, 'bandpass', 1850, 0.34, 1.3);
    };

    if (kind === 'K') {
      playKick();
    } else if (kind === 'S') {
      playSnare();
    } else if (kind === 'KS') {
      playKick();
      playSnare();
    } else if (kind === 'H') {
      this.playSidNoiseBurst(ctx, t, 0.028, 'highpass', 5200, 0.11);
    } else if (kind === 'O') {
      this.playSidNoiseBurst(ctx, t, 0.095, 'highpass', 4200, 0.15);
    } else if (kind === 'T') {
      // Iconic C64 synth tom-tom fill!
      const osc = ctx.createOscillator();
      if (this.pulseMid) osc.setPeriodicWave(this.pulseMid);
      else osc.type = 'triangle';
      osc.frequency.setValueAtTime(260, t);
      osc.frequency.exponentialRampToValueAtTime(86, t + 0.095);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.28, t + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      osc.connect(env);
      env.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.12);
    }
  }

  private playSidNoiseBurst(
    ctx: AudioContext,
    t: number,
    dur: number,
    filterType: BiquadFilterType,
    freq: number,
    peak: number,
    q = 1.0
  ): void {
    if (!this.sidNoise || !this.masterGain) return;
    const src = ctx.createBufferSource();
    src.buffer = this.sidNoise;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, t);
    filter.Q.setValueAtTime(q, t);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    const offset = Math.random() * Math.max(0.01, this.sidNoise.duration - dur - 0.02);
    src.start(t, offset, dur + 0.015);
  }
}
