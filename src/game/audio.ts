import { C64SidMusicPlayer, MusicMood } from './c64Music';
import { SoundEvent } from './types';

export type { MusicMood };

interface NoiseOpts {
  type: BiquadFilterType;
  freqStart: number;
  freqEnd?: number;
  q?: number;
  attack?: number;
  gainPeak: number;
  reverbSend?: number;
  useBrown?: boolean;
  drive?: boolean;
}

class RealisticSoundEngine {
  private ctx: AudioContext | null = null;
  private whiteNoise: AudioBuffer | null = null;
  private brownNoise: AudioBuffer | null = null;
  private dryBus: GainNode | null = null;
  private reverbBus: GainNode | null = null;
  private driveNode: WaveShaperNode | null = null;
  private music = new C64SidMusicPlayer();
  private muted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(val: boolean): void {
    this.muted = val;
    this.music.setMuted(val);
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    this.music.setMuted(this.muted);
    if (!this.muted) {
      const ctx = this.ensureContext();
      if (ctx) this.music.attachContext(ctx);
    }
    return this.muted;
  }

  public isMusicEnabled(): boolean {
    return this.music.isEnabled();
  }

  public setMusicEnabled(val: boolean): void {
    if (val && !this.muted) {
      const ctx = this.ensureContext();
      if (ctx) this.music.attachContext(ctx);
    }
    this.music.setEnabled(val);
  }

  public toggleMusic(): boolean {
    const next = this.music.toggleEnabled();
    if (next && !this.muted) {
      const ctx = this.ensureContext();
      if (ctx) this.music.attachContext(ctx);
    }
    return next;
  }

  public syncMusicMood(mood: MusicMood, unlock = false): void {
    if (unlock && !this.muted) {
      const ctx = this.ensureContext();
      this.music.setMood(mood, ctx);
    } else {
      this.music.setMood(mood, this.ctx);
    }
  }

  public stopMusic(): void {
    this.music.stop();
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }

    const ctx = this.ctx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    if (!this.dryBus) {
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.88, ctx.currentTime);

      if (typeof ctx.createDynamicsCompressor === 'function') {
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.setValueAtTime(-14, ctx.currentTime);
        comp.knee.setValueAtTime(16, ctx.currentTime);
        comp.ratio.setValueAtTime(6, ctx.currentTime);
        comp.attack.setValueAtTime(0.003, ctx.currentTime);
        comp.release.setValueAtTime(0.14, ctx.currentTime);
        master.connect(comp);
        comp.connect(ctx.destination);
      } else {
        master.connect(ctx.destination);
      }

      this.dryBus = master;

      // Build procedural stone-corridor stereo impulse response reverb
      if (typeof ctx.createConvolver === 'function') {
        const convolver = ctx.createConvolver();
        convolver.buffer = this.buildCorridorImpulse(ctx);

        const reverbTone = ctx.createBiquadFilter();
        reverbTone.type = 'lowpass';
        reverbTone.frequency.setValueAtTime(2600, ctx.currentTime);

        const reverbReturn = ctx.createGain();
        reverbReturn.gain.setValueAtTime(0.42, ctx.currentTime);

        const send = ctx.createGain();
        send.gain.setValueAtTime(1.0, ctx.currentTime);
        send.connect(convolver);
        convolver.connect(reverbTone);
        reverbTone.connect(reverbReturn);
        reverbReturn.connect(master);
        this.reverbBus = send;
      }

      // Soft-clipping analog saturation curve for realistic ballistic transients
      if (typeof ctx.createWaveShaper === 'function') {
        const shaper = ctx.createWaveShaper();
        const n = 1024;
        const curve = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const x = (i * 2) / n - 1;
          curve[i] = Math.tanh(x * 3.1);
        }
        shaper.curve = curve;
        shaper.oversample = '2x';
        shaper.connect(master);
        if (this.reverbBus) {
          const driveRev = ctx.createGain();
          driveRev.gain.setValueAtTime(0.55, ctx.currentTime);
          shaper.connect(driveRev);
          driveRev.connect(this.reverbBus);
        }
        this.driveNode = shaper;
      }
    }

    if (!this.whiteNoise) {
      const length = Math.floor(ctx.sampleRate * 1.4);
      const wBuf = ctx.createBuffer(1, length, ctx.sampleRate);
      const wData = wBuf.getChannelData(0);
      const bBuf = ctx.createBuffer(1, length, ctx.sampleRate);
      const bData = bBuf.getChannelData(0);

      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        wData[i] = white;
        lastOut = (lastOut + 0.04 * white) / 1.04;
        bData[i] = Math.max(-1, Math.min(1, lastOut * 3.4));
      }
      this.whiteNoise = wBuf;
      this.brownNoise = bBuf;
    }

    this.music.attachContext(ctx);
    return ctx;
  }

  private buildCorridorImpulse(ctx: AudioContext): AudioBuffer {
    const duration = 0.82;
    const length = Math.floor(ctx.sampleRate * duration);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const decay = Math.pow(1 - t, 2.8);
        const white = Math.random() * 2 - 1;
        lp = lp * 0.62 + white * 0.38;
        data[i] = lp * decay * 0.45;
      }
      // Early stone-wall reflections (distinct slapback character)
      const taps =
        ch === 0
          ? [
              [0.014, 0.52],
              [0.031, 0.36],
              [0.056, 0.24],
              [0.089, 0.16],
            ]
          : [
              [0.017, 0.5],
              [0.036, 0.34],
              [0.061, 0.22],
              [0.095, 0.15],
            ];
      for (const [sec, amp] of taps) {
        const idx = Math.floor(sec * ctx.sampleRate);
        if (idx < length) {
          data[idx] += amp;
        }
      }
    }
    return impulse;
  }

  public playEvents(events: SoundEvent[]): void {
    if (events.length === 0) return;
    while (events.length > 0) {
      const ev = events.shift();
      if (ev) this.play(ev);
    }
  }

  public play(ev: SoundEvent): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const vol = ev.volume ?? 1;
    const jitter = 0.94 + Math.random() * 0.12;

    switch (ev.type) {
      case 'mg_fire': {
        // 1. Supersonic 7.92mm propellant crack (clipped sharp noise burst)
        this.shapedNoise(ctx, now, 0.038, {
          type: 'highpass',
          freqStart: 1900 * jitter,
          freqEnd: 700,
          q: 0.7,
          attack: 0.001,
          gainPeak: 0.52 * vol,
          drive: true,
        });
        // 2. Heavy explosive muzzle blast & barrel pressure wave
        this.shapedNoise(ctx, now, 0.14, {
          type: 'bandpass',
          freqStart: 880 * jitter,
          freqEnd: 240,
          q: 0.85,
          attack: 0.002,
          gainPeak: 0.56 * vol,
          reverbSend: 0.72,
          drive: true,
        });
        // 3. Chest-thumping sub-bass percussion + low pressure wave
        this.pitchTone(ctx, 'sine', 185 * jitter, 42, now, 0.105, 0.54 * vol, 0.18);
        // 4. Rapid steel MG-42 bolt carrier mechanical snap
        this.metallicPing(ctx, now + 0.012, 2450 * jitter, 3850 * jitter, 0.032, 0.13 * vol);
        // 5. Ejected hot brass casing clinking on stone floor
        const shellDelay = 0.19 + Math.random() * 0.07;
        this.metallicPing(ctx, now + shellDelay, 4150 * jitter, 5820 * jitter, 0.045, 0.055 * vol, 0.35);
        this.metallicPing(ctx, now + shellDelay + 0.055, 4380 * jitter, 6100 * jitter, 0.032, 0.032 * vol, 0.25);
        break;
      }

      case 'pistol_fire': {
        // 1. Tight supersonic 9mm Luger muzzle snap
        this.shapedNoise(ctx, now, 0.03, {
          type: 'highpass',
          freqStart: 2500 * jitter,
          freqEnd: 1100,
          q: 0.8,
          attack: 0.001,
          gainPeak: 0.48 * vol,
          drive: true,
        });
        // 2. Crisp directional blast into stone hall
        this.shapedNoise(ctx, now, 0.16, {
          type: 'bandpass',
          freqStart: 1350 * jitter,
          freqEnd: 340,
          q: 1.0,
          attack: 0.0015,
          gainPeak: 0.46 * vol,
          reverbSend: 0.78,
          drive: true,
        });
        // 3. Tight pistol kick punch
        this.pitchTone(ctx, 'triangle', 240 * jitter, 62, now, 0.09, 0.44 * vol, 0.14);
        // 4. Distinctive Luger toggle-lock metallic snap
        this.metallicPing(ctx, now + 0.018, 3100 * jitter, 4700 * jitter, 0.028, 0.12 * vol);
        // 5. Delicate 9mm brass shell ping
        const shellDelay = 0.23 + Math.random() * 0.08;
        this.metallicPing(ctx, now + shellDelay, 4900 * jitter, 6800 * jitter, 0.038, 0.045 * vol, 0.3);
        break;
      }

      case 'shotgun_fire': {
        // 1. Massive 12-gauge sub-bass chest thump
        this.pitchTone(ctx, 'sine', 148 * jitter, 28, now, 0.19, 0.72 * vol, 0.35);
        this.pitchTone(ctx, 'triangle', 112 * jitter, 36, now, 0.14, 0.42 * vol, 0.22);
        // 2. Wide thunderous black-powder blast wave (saturated + corridor reverb)
        this.shapedNoise(ctx, now, 0.28, {
          type: 'bandpass',
          freqStart: 620 * jitter,
          freqEnd: 135,
          q: 0.65,
          attack: 0.002,
          gainPeak: 0.72 * vol,
          reverbSend: 0.96,
          drive: true,
        });
        // 3. Sharp supersonic buckshot muzzle crack
        this.shapedNoise(ctx, now, 0.055, {
          type: 'highpass',
          freqStart: 1650 * jitter,
          freqEnd: 480,
          q: 0.65,
          attack: 0.001,
          gainPeak: 0.58 * vol,
          drive: true,
        });
        // 4. Deep low-frequency concussion tail (brown noise)
        this.shapedNoise(ctx, now + 0.01, 0.34, {
          type: 'lowpass',
          freqStart: 360,
          freqEnd: 90,
          q: 0.7,
          attack: 0.004,
          gainPeak: 0.56 * vol,
          reverbSend: 0.85,
          useBrown: true,
        });
        // 5. Authentic delayed pump-action rack ("chk-chk!") synchronized with fire2 frame
        const pumpPull = now + 0.21;
        this.shapedNoise(ctx, pumpPull, 0.075, {
          type: 'bandpass',
          freqStart: 1450 * jitter,
          freqEnd: 2950,
          q: 2.4,
          attack: 0.005,
          gainPeak: 0.24 * vol,
          reverbSend: 0.24,
        });
        this.metallicPing(ctx, pumpPull + 0.008, 1950 * jitter, 3250 * jitter, 0.045, 0.22 * vol, 0.22);
        // Spent 12-gauge plastic/brass shell clatter
        this.metallicPing(ctx, pumpPull + 0.11, 2750 * jitter, 4100 * jitter, 0.036, 0.075 * vol, 0.32);
        this.pitchTone(ctx, 'triangle', 520, 260, pumpPull + 0.145, 0.03, 0.06 * vol, 0.2);
        // Forward pump slide slam into battery
        const pumpPush = now + 0.34;
        this.pitchTone(ctx, 'triangle', 270, 82, pumpPush, 0.065, 0.26 * vol, 0.24);
        this.shapedNoise(ctx, pumpPush, 0.06, {
          type: 'bandpass',
          freqStart: 2700,
          freqEnd: 1150,
          q: 2.0,
          attack: 0.003,
          gainPeak: 0.24 * vol,
          reverbSend: 0.26,
        });
        this.metallicPing(ctx, pumpPush + 0.006, 2450 * jitter, 4050 * jitter, 0.055, 0.25 * vol, 0.28);
        break;
      }

      case 'shotgun_shell_in': {
        // Hollow tubular-magazine shell insertion thump + brass rim spring latch
        this.pitchTone(ctx, 'sine', 195 * jitter, 76, now, 0.06, 0.28 * vol, 0.16);
        this.shapedNoise(ctx, now + 0.006, 0.055, {
          type: 'bandpass',
          freqStart: 1200,
          freqEnd: 2200,
          q: 2.4,
          attack: 0.004,
          gainPeak: 0.18 * vol,
          reverbSend: 0.18,
        });
        this.metallicPing(ctx, now + 0.032, 2350 * jitter, 3750 * jitter, 0.032, 0.2 * vol, 0.2);
        break;
      }

      case 'rocket_fire': {
        // 1. Hollow launcher-tube ignition thump
        this.pitchTone(ctx, 'sine', 135 * jitter, 38, now, 0.22, 0.62 * vol, 0.35);
        this.pitchTone(ctx, 'triangle', 190 * jitter, 64, now, 0.15, 0.34 * vol, 0.2);
        // 2. Pressurized rocket-motor propellant WHOOSH sweeping upward then trailing out
        this.shapedNoise(ctx, now, 0.42, {
          type: 'bandpass',
          freqStart: 520 * jitter,
          freqEnd: 1650,
          q: 0.9,
          attack: 0.015,
          gainPeak: 0.56 * vol,
          reverbSend: 0.82,
          drive: true,
        });
        // 3. Hot sizzling exhaust backblast hiss
        this.shapedNoise(ctx, now + 0.02, 0.38, {
          type: 'highpass',
          freqStart: 1900 * jitter,
          freqEnd: 780,
          q: 0.7,
          attack: 0.01,
          gainPeak: 0.36 * vol,
          reverbSend: 0.55,
        });
        // 4. Heavy steel launcher valve clack
        this.metallicPing(ctx, now + 0.01, 1450 * jitter, 2350 * jitter, 0.045, 0.16 * vol, 0.25);
        break;
      }

      case 'rocket_explode': {
        // 1. Earth-shaking sub-bass detonation core
        this.pitchTone(ctx, 'sine', 115 * jitter, 20, now, 0.52, 0.92 * vol, 0.55);
        this.pitchTone(ctx, 'triangle', 84 * jitter, 24, now, 0.38, 0.62 * vol, 0.4);
        // 2. Overdriven blast pressure front
        this.shapedNoise(ctx, now, 0.48, {
          type: 'bandpass',
          freqStart: 540 * jitter,
          freqEnd: 95,
          q: 0.55,
          attack: 0.002,
          gainPeak: 0.85 * vol,
          reverbSend: 1.0,
          drive: true,
        });
        // 3. Deep rumbling brown-noise shockwave tail echoing down fortress halls
        this.shapedNoise(ctx, now + 0.015, 0.78, {
          type: 'lowpass',
          freqStart: 420,
          freqEnd: 65,
          q: 0.7,
          attack: 0.006,
          gainPeak: 0.78 * vol,
          reverbSend: 1.0,
          useBrown: true,
        });
        // 4. Crisp high-frequency debris & shrapnel crackle
        this.shapedNoise(ctx, now, 0.18, {
          type: 'highpass',
          freqStart: 2200 * jitter,
          freqEnd: 620,
          q: 0.7,
          attack: 0.001,
          gainPeak: 0.54 * vol,
          reverbSend: 0.65,
          drive: true,
        });
        break;
      }

      case 'shotgun_pump': {
        // Heavy dual-stage pump-action rack ("chk-chk!") closing reload
        this.shapedNoise(ctx, now, 0.07, {
          type: 'bandpass',
          freqStart: 1400,
          freqEnd: 2900,
          q: 2.3,
          attack: 0.005,
          gainPeak: 0.24 * vol,
          reverbSend: 0.24,
        });
        this.metallicPing(ctx, now + 0.01, 1900, 3200, 0.045, 0.22 * vol, 0.22);
        this.pitchTone(ctx, 'triangle', 280, 86, now + 0.11, 0.068, 0.28 * vol, 0.24);
        this.metallicPing(ctx, now + 0.115, 2500, 4150, 0.055, 0.26 * vol, 0.28);
        this.shapedNoise(ctx, now + 0.11, 0.055, {
          type: 'bandpass',
          freqStart: 2700,
          freqEnd: 1100,
          q: 1.9,
          attack: 0.003,
          gainPeak: 0.22 * vol,
          reverbSend: 0.26,
        });
        break;
      }

      case 'reload_start': {
        // Steel feed-cover / mag release latch click
        this.metallicPing(ctx, now, 1850, 3150, 0.035, 0.17 * vol, 0.15);
        // Hollow friction slide-out of empty drum/mag
        this.shapedNoise(ctx, now + 0.025, 0.12, {
          type: 'bandpass',
          freqStart: 1900,
          freqEnd: 650,
          q: 2.2,
          attack: 0.01,
          gainPeak: 0.16 * vol,
          reverbSend: 0.15,
        });
        // Subtle metallic unseat knock
        this.pitchTone(ctx, 'triangle', 260, 115, now + 0.07, 0.055, 0.15 * vol, 0.12);
        break;
      }

      case 'reload_mag_in': {
        // Weighted steel drum/mag seating thump
        this.pitchTone(ctx, 'sine', 155, 58, now, 0.075, 0.28 * vol, 0.15);
        // Spring-steel retention latch click + brass belt clink
        this.metallicPing(ctx, now + 0.014, 1520, 2940, 0.045, 0.2 * vol, 0.2);
        this.shapedNoise(ctx, now + 0.005, 0.055, {
          type: 'bandpass',
          freqStart: 2400,
          freqEnd: 1400,
          q: 1.8,
          attack: 0.003,
          gainPeak: 0.18 * vol,
          reverbSend: 0.2,
        });
        break;
      }

      case 'reload_rack': {
        // Stage 1: Heavy charging bolt drawn back against spring tension
        this.shapedNoise(ctx, now, 0.065, {
          type: 'bandpass',
          freqStart: 1600,
          freqEnd: 3400,
          q: 2.6,
          attack: 0.005,
          gainPeak: 0.19 * vol,
          reverbSend: 0.2,
        });
        this.metallicPing(ctx, now + 0.01, 2100, 3550, 0.04, 0.18 * vol, 0.2);
        // Stage 2: Spring-driven bolt slamming forward into battery
        this.pitchTone(ctx, 'triangle', 310, 92, now + 0.085, 0.06, 0.24 * vol, 0.22);
        this.metallicPing(ctx, now + 0.085, 2650, 4450, 0.05, 0.24 * vol, 0.28);
        this.shapedNoise(ctx, now + 0.085, 0.045, {
          type: 'highpass',
          freqStart: 2800,
          q: 1.2,
          attack: 0.002,
          gainPeak: 0.16 * vol,
          reverbSend: 0.25,
        });
        break;
      }

      case 'empty_click': {
        // Crisp dry-fire firing pin strike on empty chamber
        this.metallicPing(ctx, now, 2850 * jitter, 4600 * jitter, 0.025, 0.19 * vol, 0.12);
        this.pitchTone(ctx, 'triangle', 420, 180, now, 0.02, 0.12 * vol, 0.05);
        break;
      }

      case 'door_open': {
        // Heavy iron locking bolt disengaging
        this.pitchTone(ctx, 'sine', 120, 46, now, 0.08, 0.28 * vol, 0.35);
        this.metallicPing(ctx, now, 980, 1680, 0.055, 0.15 * vol, 0.4);
        // Motorized heavy steel door sliding along stone track
        this.shapedNoise(ctx, now + 0.04, 0.46, {
          type: 'bandpass',
          freqStart: 165,
          freqEnd: 360,
          q: 1.6,
          attack: 0.04,
          gainPeak: 0.3 * vol,
          reverbSend: 0.55,
          useBrown: true,
        });
        this.filteredSweepTone(ctx, 'sawtooth', 76, 118, 220, 420, now + 0.04, 0.44, 0.11 * vol, 0.45);
        // Soft rail stop clunk
        this.pitchTone(ctx, 'triangle', 98, 42, now + 0.46, 0.09, 0.18 * vol, 0.35);
        break;
      }

      case 'door_close': {
        // Heavy steel blast door sliding shut
        this.shapedNoise(ctx, now, 0.44, {
          type: 'bandpass',
          freqStart: 320,
          freqEnd: 145,
          q: 1.5,
          attack: 0.03,
          gainPeak: 0.26 * vol,
          reverbSend: 0.55,
          useBrown: true,
        });
        this.filteredSweepTone(ctx, 'sawtooth', 112, 68, 360, 175, now, 0.42, 0.1 * vol, 0.45);
        // Heavy steel-on-stone frame latch slam at end
        this.pitchTone(ctx, 'sine', 108, 34, now + 0.38, 0.14, 0.34 * vol, 0.5);
        this.metallicPing(ctx, now + 0.38, 860, 1480, 0.06, 0.14 * vol, 0.5);
        break;
      }

      case 'secret_open': {
        // Heavy ancient stone block grinding across floor + triumphant discovery brass chord
        this.shapedNoise(ctx, now, 0.85, {
          type: 'lowpass',
          freqStart: 380,
          freqEnd: 130,
          q: 1.4,
          attack: 0.04,
          gainPeak: 0.42 * vol,
          reverbSend: 0.75,
          useBrown: true,
          drive: true,
        });
        this.shapedNoise(ctx, now + 0.05, 0.72, {
          type: 'bandpass',
          freqStart: 920,
          freqEnd: 420,
          q: 2.2,
          attack: 0.05,
          gainPeak: 0.18 * vol,
          reverbSend: 0.6,
        });
        this.filteredSweepTone(ctx, 'sawtooth', 76, 48, 220, 110, now, 0.78, 0.16 * vol, 0.6);
        this.warmBrassNote(ctx, 329.63, now + 0.12, 0.16, 0.16 * vol);
        this.warmBrassNote(ctx, 440.0, now + 0.24, 0.22, 0.18 * vol);
        this.warmBrassNote(ctx, 659.25, now + 0.36, 0.36, 0.22 * vol);
        break;
      }

      case 'exit_activate': {
        // Heavy industrial lever breaker throw
        this.pitchTone(ctx, 'sine', 145, 52, now, 0.08, 0.32 * vol, 0.35);
        this.metallicPing(ctx, now, 1320, 2400, 0.06, 0.22 * vol, 0.4);
        // Elevator relay hum & brassy confirmation chime
        this.filteredSweepTone(ctx, 'sawtooth', 110, 220, 320, 900, now + 0.06, 0.36, 0.14 * vol, 0.5);
        this.warmBrassNote(ctx, 392.0, now + 0.09, 0.18, 0.18 * vol);
        this.warmBrassNote(ctx, 587.33, now + 0.2, 0.34, 0.22 * vol);
        break;
      }

      case 'enemy_alert': {
        // Realistic formant-filtered guttural tactical shout + weapon ready click
        this.vocalFormant(ctx, now, 0.2, 168 * jitter, 128 * jitter, 640, 1320, 0.34 * vol);
        this.metallicPing(ctx, now + 0.05, 2200, 3400, 0.035, 0.09 * vol, 0.25);
        break;
      }

      case 'enemy_fire': {
        // Slightly more distant, darker corridor gunshot with stronger hall echo
        this.shapedNoise(ctx, now, 0.045, {
          type: 'bandpass',
          freqStart: 1300 * jitter,
          freqEnd: 460,
          q: 1.1,
          attack: 0.002,
          gainPeak: 0.36 * vol,
          reverbSend: 0.92,
          drive: true,
        });
        this.pitchTone(ctx, 'sine', 155 * jitter, 46, now, 0.095, 0.34 * vol, 0.55);
        this.shapedNoise(ctx, now + 0.015, 0.17, {
          type: 'lowpass',
          freqStart: 950 * jitter,
          freqEnd: 260,
          q: 0.8,
          attack: 0.004,
          gainPeak: 0.26 * vol,
          reverbSend: 0.95,
        });
        break;
      }

      case 'enemy_hit': {
        // Kinetic bullet impact on uniform/armor + brief pained vocal grunt
        this.pitchTone(ctx, 'sine', 180 * jitter, 58, now, 0.075, 0.3 * vol, 0.15);
        this.shapedNoise(ctx, now, 0.055, {
          type: 'bandpass',
          freqStart: 1200 * jitter,
          freqEnd: 450,
          q: 1.4,
          attack: 0.002,
          gainPeak: 0.24 * vol,
          reverbSend: 0.2,
        });
        this.vocalFormant(ctx, now + 0.015, 0.11, 145 * jitter, 98 * jitter, 520, 1020, 0.24 * vol);
        break;
      }

      case 'headshot': {
        // Crisp steel helmet "dink!" harmonic ping + punchy critical impact snap
        this.metallicPing(ctx, now, 2380 * jitter, 3760 * jitter, 0.14, 0.34 * vol, 0.32);
        this.pitchTone(ctx, 'triangle', 1480 * jitter, 920, now, 0.085, 0.24 * vol, 0.22);
        this.shapedNoise(ctx, now, 0.042, {
          type: 'highpass',
          freqStart: 2400 * jitter,
          freqEnd: 1100,
          q: 1.2,
          attack: 0.001,
          gainPeak: 0.32 * vol,
          reverbSend: 0.2,
          drive: true,
        });
        this.pitchTone(ctx, 'sine', 240 * jitter, 78, now, 0.065, 0.28 * vol, 0.12);
        break;
      }

      case 'enemy_die': {
        // Fatal impact + falling formant vocal groan + heavy body/weapon collapse onto stone
        this.pitchTone(ctx, 'sine', 145, 44, now, 0.12, 0.32 * vol, 0.25);
        this.vocalFormant(ctx, now + 0.02, 0.38, 152 * jitter, 64 * jitter, 580, 960, 0.36 * vol);
        // Heavy gear & body thud on stone tiles
        this.pitchTone(ctx, 'sine', 88, 30, now + 0.26, 0.18, 0.34 * vol, 0.55);
        this.shapedNoise(ctx, now + 0.26, 0.16, {
          type: 'lowpass',
          freqStart: 360,
          freqEnd: 110,
          q: 0.8,
          attack: 0.004,
          gainPeak: 0.28 * vol,
          reverbSend: 0.65,
          useBrown: true,
        });
        // Dropped weapon clattering on floor
        this.metallicPing(ctx, now + 0.31, 1650 * jitter, 2900 * jitter, 0.055, 0.11 * vol, 0.55);
        break;
      }

      case 'zombie_alert': {
        // Feral raspy undead snarl & guttural breath hiss
        this.vocalFormant(ctx, now, 0.34, 112 * jitter, 76 * jitter, 460, 1180, 0.38 * vol);
        this.shapedNoise(ctx, now + 0.02, 0.28, {
          type: 'bandpass',
          freqStart: 1450 * jitter,
          freqEnd: 720,
          q: 2.2,
          attack: 0.015,
          gainPeak: 0.22 * vol,
          reverbSend: 0.5,
        });
        break;
      }

      case 'zombie_bite': {
        // Sharp snapping jaw crunch + wet tearing rip + close feral hiss
        this.shapedNoise(ctx, now, 0.06, {
          type: 'bandpass',
          freqStart: 2200 * jitter,
          freqEnd: 640,
          q: 1.5,
          attack: 0.002,
          gainPeak: 0.44 * vol,
          reverbSend: 0.25,
          drive: true,
        });
        this.pitchTone(ctx, 'triangle', 340 * jitter, 92, now, 0.07, 0.34 * vol, 0.18);
        this.shapedNoise(ctx, now + 0.03, 0.14, {
          type: 'bandpass',
          freqStart: 1250 * jitter,
          freqEnd: 420,
          q: 1.8,
          attack: 0.006,
          gainPeak: 0.28 * vol,
          reverbSend: 0.3,
        });
        this.vocalFormant(ctx, now + 0.01, 0.18, 168 * jitter, 88 * jitter, 580, 1420, 0.32 * vol);
        break;
      }

      case 'zombie_die': {
        // Guttural falling undead rattle + soggy collapse thud (no weapon clatter)
        this.pitchTone(ctx, 'sine', 122, 36, now, 0.16, 0.3 * vol, 0.25);
        this.vocalFormant(ctx, now + 0.02, 0.46, 128 * jitter, 46 * jitter, 440, 880, 0.38 * vol);
        this.shapedNoise(ctx, now + 0.04, 0.32, {
          type: 'bandpass',
          freqStart: 920,
          freqEnd: 320,
          q: 2.0,
          attack: 0.015,
          gainPeak: 0.2 * vol,
          reverbSend: 0.5,
        });
        this.pitchTone(ctx, 'sine', 82, 28, now + 0.28, 0.18, 0.32 * vol, 0.55);
        this.shapedNoise(ctx, now + 0.28, 0.16, {
          type: 'lowpass',
          freqStart: 320,
          freqEnd: 100,
          q: 0.85,
          attack: 0.005,
          gainPeak: 0.26 * vol,
          reverbSend: 0.6,
          useBrown: true,
        });
        break;
      }

      case 'boss_alert': {
        // Towering mechanical warhorn roar + dual chaingun servo spin-up
        this.vocalFormant(ctx, now, 0.52, 96 * jitter, 62 * jitter, 420, 820, 0.48 * vol);
        this.filteredSweepTone(ctx, 'sawtooth', 84, 52, 520, 180, now, 0.55, 0.28 * vol, 0.65);
        this.pitchTone(ctx, 'sine', 110, 42, now, 0.36, 0.36 * vol, 0.5);
        // Rotary barrel spin-up whirr
        this.filteredSweepTone(ctx, 'triangle', 140, 460, 600, 2200, now + 0.12, 0.42, 0.15 * vol, 0.35);
        break;
      }

      case 'boss_fire': {
        // Thunderous twin rotary heavy autocannon barrage
        this.shapedNoise(ctx, now, 0.055, {
          type: 'bandpass',
          freqStart: 1050 * jitter,
          freqEnd: 260,
          q: 0.9,
          attack: 0.002,
          gainPeak: 0.48 * vol,
          reverbSend: 0.95,
          drive: true,
        });
        this.pitchTone(ctx, 'sine', 130 * jitter, 34, now, 0.14, 0.5 * vol, 0.6);
        this.metallicPing(ctx, now + 0.015, 1950 * jitter, 3250 * jitter, 0.04, 0.14 * vol, 0.45);
        this.shapedNoise(ctx, now + 0.02, 0.22, {
          type: 'lowpass',
          freqStart: 780 * jitter,
          freqEnd: 190,
          q: 0.85,
          attack: 0.003,
          gainPeak: 0.34 * vol,
          reverbSend: 0.95,
          useBrown: true,
        });
        break;
      }

      case 'boss_die': {
        // Multi-stage armored juggernaut reactor detonation + collapse quake
        this.pitchTone(ctx, 'sine', 118, 26, now, 0.58, 0.6 * vol, 0.7);
        this.shapedNoise(ctx, now, 0.42, {
          type: 'lowpass',
          freqStart: 920,
          freqEnd: 140,
          q: 0.9,
          attack: 0.003,
          gainPeak: 0.54 * vol,
          reverbSend: 0.85,
          drive: true,
        });
        this.vocalFormant(ctx, now + 0.04, 0.72, 118, 42, 480, 860, 0.46 * vol);
        // Secondary armor burst & heavy armored wreckage crash
        this.pitchTone(ctx, 'sine', 96, 28, now + 0.32, 0.34, 0.48 * vol, 0.75);
        this.shapedNoise(ctx, now + 0.32, 0.32, {
          type: 'lowpass',
          freqStart: 540,
          freqEnd: 95,
          q: 0.85,
          attack: 0.005,
          gainPeak: 0.42 * vol,
          reverbSend: 0.85,
          useBrown: true,
        });
        this.metallicPing(ctx, now + 0.36, 1180, 2240, 0.14, 0.24 * vol, 0.75);
        this.metallicPing(ctx, now + 0.52, 920, 1780, 0.12, 0.18 * vol, 0.7);
        break;
      }

      case 'player_hurt': {
        // Visceral close-up kinetic impact thud + sharp gear rip + breath flinch
        this.pitchTone(ctx, 'sine', 150, 42, now, 0.15, 0.44 * vol, 0.2);
        this.shapedNoise(ctx, now, 0.1, {
          type: 'bandpass',
          freqStart: 780,
          freqEnd: 240,
          q: 1.0,
          attack: 0.002,
          gainPeak: 0.32 * vol,
          reverbSend: 0.22,
          drive: true,
        });
        this.vocalFormant(ctx, now + 0.02, 0.14, 132 * jitter, 82 * jitter, 460, 920, 0.26 * vol);
        break;
      }

      case 'player_death': {
        // 1. Heavy visceral lethal impact crunch + sub-bass shockwave
        this.shapedNoise(ctx, now, 0.24, {
          type: 'lowpass',
          freqStart: 620,
          freqEnd: 130,
          q: 1.0,
          attack: 0.002,
          gainPeak: 0.48 * vol,
          reverbSend: 0.65,
          drive: true,
        });
        this.pitchTone(ctx, 'sine', 124, 30, now, 0.38, 0.52 * vol, 0.45);
        // 2. Realistic vocal collapse groan (dual formant filtered glottal sweep)
        this.vocalFormant(ctx, now + 0.03, 0.64, 162, 54, 610, 1080, 0.44 * vol);
        this.filteredSweepTone(ctx, 'sawtooth', 148, 48, 780, 140, now + 0.04, 0.62, 0.18 * vol, 0.55);
        // 3. Subtle concussion ear-ringing swell & fade
        this.tinnitusRing(ctx, now + 0.06, 0.85, 3180, 0.045 * vol);
        // 4. Heavy armored collapse thud onto stone floor + weapon drop clatter
        this.pitchTone(ctx, 'sine', 86, 28, now + 0.44, 0.24, 0.44 * vol, 0.65);
        this.shapedNoise(ctx, now + 0.44, 0.18, {
          type: 'lowpass',
          freqStart: 290,
          freqEnd: 95,
          q: 0.9,
          attack: 0.005,
          gainPeak: 0.34 * vol,
          reverbSend: 0.72,
          useBrown: true,
        });
        this.metallicPing(ctx, now + 0.49, 1480, 2750, 0.075, 0.13 * vol, 0.6);
        break;
      }

      case 'pickup': {
        // Tactile latch/zip foley + crisp harmonic chime
        this.shapedNoise(ctx, now, 0.055, {
          type: 'bandpass',
          freqStart: 2400,
          freqEnd: 3800,
          q: 2.0,
          attack: 0.004,
          gainPeak: 0.13 * vol,
          reverbSend: 0.2,
        });
        this.metallicPing(ctx, now + 0.01, 2100, 3600, 0.04, 0.12 * vol, 0.25);
        this.warmBrassNote(ctx, 523.25, now + 0.02, 0.11, 0.15 * vol);
        this.warmBrassNote(ctx, 783.99, now + 0.09, 0.16, 0.17 * vol);
        break;
      }

      case 'victory': {
        // Triumphant warm low-passed brass fanfare with stone hall reverb
        const notes = [392.0, 493.88, 587.33, 783.99];
        notes.forEach((n, idx) => {
          const isFinal = idx === notes.length - 1;
          this.warmBrassNote(
            ctx,
            n,
            now + idx * 0.13,
            isFinal ? 0.65 : 0.22,
            (isFinal ? 0.24 : 0.19) * vol
          );
          if (isFinal) {
            this.warmBrassNote(ctx, n * 0.5, now + idx * 0.13, 0.68, 0.18 * vol);
          }
        });
        break;
      }

      case 'defeat': {
        // Somber low-brass minor cadence staggered cleanly after player_death impact
        const notes = [293.66, 261.63, 233.08, 174.61];
        notes.forEach((n, idx) => {
          const isFinal = idx === notes.length - 1;
          const start = now + 0.62 + idx * 0.16;
          this.warmBrassNote(
            ctx,
            n,
            start,
            isFinal ? 0.68 : 0.28,
            (isFinal ? 0.24 : 0.18) * vol
          );
          if (isFinal) {
            this.warmBrassNote(ctx, n * 0.5, start, 0.72, 0.2 * vol);
          }
        });
        break;
      }
    }
  }

  private routeOutput(
    ctx: AudioContext,
    node: AudioNode,
    reverbAmount = 0,
    useDrive = false
  ): void {
    if (useDrive && this.driveNode) {
      node.connect(this.driveNode);
      return;
    }
    const dry = this.dryBus ?? ctx.destination;
    node.connect(dry);
    if (reverbAmount > 0 && this.reverbBus) {
      const send = ctx.createGain();
      send.gain.setValueAtTime(reverbAmount, ctx.currentTime);
      node.connect(send);
      send.connect(this.reverbBus);
    }
  }

  private pitchTone(
    ctx: AudioContext,
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    startTime: number,
    duration: number,
    gainPeak: number,
    reverbSend = 0
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(24, freqStart), startTime);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(24, freqEnd),
      startTime + duration
    );

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    this.routeOutput(ctx, gain, reverbSend);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.015);
  }

  private filteredSweepTone(
    ctx: AudioContext,
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    cutoffStart: number,
    cutoffEnd: number,
    startTime: number,
    duration: number,
    gainPeak: number,
    reverbSend = 0.25
  ): void {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(25, freqStart), startTime);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(25, freqEnd),
      startTime + duration
    );

    filter.type = 'lowpass';
    filter.Q.setValueAtTime(1.8, startTime);
    filter.frequency.setValueAtTime(Math.max(60, cutoffStart), startTime);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(60, cutoffEnd),
      startTime + duration
    );

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(gain);
    this.routeOutput(ctx, gain, reverbSend);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private shapedNoise(
    ctx: AudioContext,
    startTime: number,
    duration: number,
    opts: NoiseOpts
  ): void {
    const buf = opts.useBrown ? this.brownNoise : this.whiteNoise;
    if (!buf) return;

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = opts.type;
    filter.frequency.setValueAtTime(Math.max(40, opts.freqStart), startTime);
    if (opts.freqEnd && opts.freqEnd !== opts.freqStart) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, opts.freqEnd),
        startTime + duration
      );
    }
    filter.Q.setValueAtTime(opts.q ?? 1.0, startTime);

    const gain = ctx.createGain();
    const atk = opts.attack ?? 0.003;
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(opts.gainPeak, startTime + atk);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    this.routeOutput(ctx, gain, opts.reverbSend ?? 0, opts.drive ?? false);

    // Randomize buffer start offset so rapid machine-gun bursts never phase-lock
    const maxOffset = Math.max(0, buf.duration - duration - 0.05);
    const offset = Math.random() * maxOffset;
    src.start(startTime, offset, duration + 0.02);
  }

  private metallicPing(
    ctx: AudioContext,
    startTime: number,
    freqA: number,
    freqB: number,
    duration: number,
    gainPeak: number,
    reverbSend = 0.2
  ): void {
    const mix = ctx.createGain();
    mix.gain.setValueAtTime(0.0001, startTime);
    mix.gain.linearRampToValueAtTime(gainPeak, startTime + 0.002);
    mix.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime((freqA + freqB) * 0.5, startTime);
    hp.Q.setValueAtTime(2.6, startTime);

    const oscA = ctx.createOscillator();
    oscA.type = 'triangle';
    oscA.frequency.setValueAtTime(freqA, startTime);

    const oscB = ctx.createOscillator();
    oscB.type = 'sine';
    oscB.frequency.setValueAtTime(freqB, startTime);

    oscA.connect(hp);
    oscB.connect(hp);
    hp.connect(mix);
    this.routeOutput(ctx, mix, reverbSend);

    oscA.start(startTime);
    oscB.start(startTime);
    oscA.stop(startTime + duration + 0.01);
    oscB.stop(startTime + duration + 0.01);
  }

  private vocalFormant(
    ctx: AudioContext,
    startTime: number,
    duration: number,
    pitchStart: number,
    pitchEnd: number,
    formant1Hz: number,
    formant2Hz: number,
    gainPeak: number
  ): void {
    // Glottal sawtooth voice source + slight breath aspiration through dual vocal formants
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(Math.max(35, pitchStart), startTime);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(35, pitchEnd),
      startTime + duration
    );

    const f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(formant1Hz, startTime);
    f1.frequency.exponentialRampToValueAtTime(formant1Hz * 0.72, startTime + duration);
    f1.Q.setValueAtTime(4.2, startTime);

    const f2 = ctx.createBiquadFilter();
    f2.type = 'bandpass';
    f2.frequency.setValueAtTime(formant2Hz, startTime);
    f2.frequency.exponentialRampToValueAtTime(formant2Hz * 0.68, startTime + duration);
    f2.Q.setValueAtTime(4.8, startTime);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gainPeak, startTime + 0.022);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(f1);
    osc.connect(f2);
    f1.connect(env);
    f2.connect(env);
    this.routeOutput(ctx, env, 0.45);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);

    // Subtle vocal breath aspiration layer
    this.shapedNoise(ctx, startTime, duration * 0.85, {
      type: 'bandpass',
      freqStart: formant2Hz,
      freqEnd: formant1Hz,
      q: 2.0,
      attack: 0.02,
      gainPeak: gainPeak * 0.35,
      reverbSend: 0.35,
    });
  }

  private tinnitusRing(
    ctx: AudioContext,
    startTime: number,
    duration: number,
    freqHz: number,
    gainPeak: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqHz, startTime);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(gain);
    this.routeOutput(ctx, gain, 0.2);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private warmBrassNote(
    ctx: AudioContext,
    freqHz: number,
    startTime: number,
    duration: number,
    gainPeak: number
  ): void {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freqHz, startTime);
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freqHz * 1.004, startTime);

    filter.type = 'lowpass';
    filter.Q.setValueAtTime(1.2, startTime);
    filter.frequency.setValueAtTime(freqHz * 4.2, startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(220, freqHz * 1.4), startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.024);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    this.routeOutput(ctx, gain, 0.55);

    osc1.start(startTime);
    osc2.start(startTime);
    osc1.stop(startTime + duration + 0.02);
    osc2.stop(startTime + duration + 0.02);
  }
}

export const soundEngine = new RealisticSoundEngine();
