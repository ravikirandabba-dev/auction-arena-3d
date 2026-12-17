export interface AudioVolumes {
  master: number;
  voice: number;
  environment: number;
  sfx: number;
  music: number;
}

const DEFAULT_VOLUMES: AudioVolumes = {
  master: 0.8,
  voice: 0.9,
  environment: 0.4,
  sfx: 0.85,
  music: 0.35,
};

/**
 * Spatialized Broadcast Audio Engine for AUCTION ARENA 3D.
 * - Zero arcade beeps, coin drops, or thuds on bids.
 * - Physically modeled sharp wooden gavel TAP triggered at most once per resolved lot,
 *   synchronized with the 3D gavel strike contact frame.
 * - Quiet hall ambience, optional crowd applause on marquee signings, ceremony pad music,
 *   and Web Speech narration with per-channel volume controls.
 */
export class SoundController {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private envGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private hallReverb: ConvolverNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private ambientSource: AudioBufferSourceNode | null = null;
  private musicOscs: OscillatorNode[] = [];
  private musicActive = false;

  // Dedicated gain node for SOLD celebration sting + local override audio buffer cache
  private celebrationGain: GainNode | null = null;
  private activeCelebrationStopper: (() => void) | null = null;
  private customCelebrationBuffer: AudioBuffer | null | undefined = undefined;
  private loadingCustomCelebration = false;
  private voiceAudioGain: GainNode | null = null;
  private activeVoiceSource: AudioBufferSourceNode | null = null;

  public muted = false;
  public voiceEnabled = true;
  public volumes: AudioVolumes = { ...DEFAULT_VOLUMES };

  // Deduplication guards across reconnects, refreshes, and repeated snapshots
  private playedHammerLotIds = new Set<string>();
  private playedCelebrationLotIds = new Set<string>();
  private playedCountdownKeys = new Set<string>();

  // Telemetry counters for automated & browser QA verification
  public totalGavelTapsPlayed = 0;
  public totalCountdownTicksPlayed = 0;
  public totalCelebrationStingsPlayed = 0;
  public lastCountdownTickKey: string | null = null;
  public lastCelebrationLotId: string | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      const unlock = () => {
        this.unlockAudio();
      };
      window.addEventListener('pointerdown', unlock, { once: true, passive: true });
      window.addEventListener('keydown', unlock, { once: true, passive: true });
      (window as unknown as Record<string, unknown>).__AA3D_AUDIO__ = this;
    }
  }

  public unlockAudio(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    this.ensureAmbientStarted();
  }

  public setMuted(next: boolean): void {
    this.muted = next;
    this.syncGains();
    if (next) {
      this.stopVoicePlayback();
      this.fadeOutCelebrationMusic();
    }
  }

  public setVolume(channel: keyof AudioVolumes, value: number): void {
    this.volumes[channel] = Math.max(0, Math.min(1, value));
    this.syncGains();
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.envGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.celebrationGain = this.ctx.createGain();
      this.voiceAudioGain = this.ctx.createGain();

      this.envGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.celebrationGain.connect(this.masterGain);
      this.voiceAudioGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.hallReverb = this.createHallConvolver(this.ctx);
      this.noiseBuffer = this.createPinkNoiseBuffer(this.ctx);
      this.syncGains();
      void this.preloadCustomCelebrationManifest();
    }
    if (this.ctx.state === 'suspended' && !this.muted) {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private syncGains(): void {
    if (!this.ctx || !this.masterGain || !this.envGain || !this.sfxGain || !this.musicGain) return;
    const t = this.ctx.currentTime;
    const m = this.muted ? 0 : this.volumes.master;
    this.masterGain.gain.setTargetAtTime(m, t, 0.04);
    this.envGain.gain.setTargetAtTime(this.volumes.environment, t, 0.08);
    this.sfxGain.gain.setTargetAtTime(this.volumes.sfx, t, 0.04);
    this.musicGain.gain.setTargetAtTime(this.musicActive ? this.volumes.music : 0, t, 0.45);
    if (this.celebrationGain) {
      this.celebrationGain.gain.setTargetAtTime(Math.max(0.0001, this.volumes.music), t, 0.06);
    }
    if (this.voiceAudioGain) {
      this.voiceAudioGain.gain.setTargetAtTime(this.voiceEnabled ? this.volumes.voice : 0, t, 0.04);
    }
  }

  private createPinkNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const out = buffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
        b6 = white * 0.115926;
      }
    }
    return buffer;
  }

  private createHallConvolver(ctx: AudioContext): ConvolverNode {
    const convolver = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 0.55);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const decay = Math.exp(-i / (ctx.sampleRate * 0.16));
        data[i] = (Math.random() * 2 - 1) * decay * 0.35;
      }
    }
    convolver.buffer = ir;
    return convolver;
  }

  private ensureAmbientStarted(): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer || !this.envGain || this.ambientSource) return;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    // Quiet convention ballroom room tone + warm indistinct background murmur
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 390;

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 260;
    bandpass.Q.value = 0.7;

    const ambLevel = ctx.createGain();
    ambLevel.gain.value = 0.14;

    src.connect(lowpass);
    lowpass.connect(bandpass);
    bandpass.connect(ambLevel);
    ambLevel.connect(this.envGain);
    src.start();
    this.ambientSource = src;
  }

  public setCeremonyMusicActive(active: boolean): void {
    this.musicActive = active;
    const ctx = this.ensureContext();
    if (!ctx || !this.musicGain) return;

    if (active && this.musicOscs.length === 0) {
      // Gentle original warm ambient broadcast chord pad (A major 9th voiced softly)
      const freqs = [110, 164.81, 220, 277.18, 329.63];
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 640;

      const padGain = ctx.createGain();
      padGain.gain.value = 0.08;
      filter.connect(padGain);
      padGain.connect(this.musicGain);
      if (this.hallReverb) {
        const wet = ctx.createGain();
        wet.gain.value = 0.28;
        padGain.connect(this.hallReverb);
        this.hallReverb.connect(wet);
        wet.connect(this.musicGain);
      }

      this.musicOscs = freqs.map((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = f;
        osc.detune.value = (idx - 2) * 4;
        osc.connect(filter);
        osc.start();
        return osc;
      });
    }
    this.syncGains();
  }

  /**
   * Optional soft cloth/chair rustle sound when a franchise team moves or raises a paddle.
   * Contains NO chime, drop, coin, or gavel sound.
   */
  public playSubtleMovement(): void {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || !this.envGain || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(620, now);
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.032, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.envGain);
    src.start(now, Math.random() * 2.5, 0.16);
  }

  /**
   * Mark historical lot IDs seen upon room join/reconnect so browser refresh never replays old hammer taps or celebration stings.
   */
  public markHistoricalLotsSeen(lotIds: string[]): void {
    for (const id of lotIds) {
      this.playedHammerLotIds.add(id);
      this.playedCelebrationLotIds.add(id);
    }
  }

  private async preloadCustomCelebrationManifest(): Promise<void> {
    if (this.customCelebrationBuffer !== undefined || this.loadingCustomCelebration) return;
    this.loadingCustomCelebration = true;
    try {
      const res = await fetch('/assets/audio/manifest.json', { cache: 'no-cache' });
      if (!res.ok) {
        this.customCelebrationBuffer = null;
        return;
      }
      const manifest = (await res.json()) as {
        tracks?: { celebrationSting?: { enabled?: boolean; path?: string } };
      };
      const cfg = manifest?.tracks?.celebrationSting;
      if (!cfg?.enabled || !cfg.path) {
        this.customCelebrationBuffer = null;
        return;
      }
      const audioRes = await fetch(cfg.path);
      if (!audioRes.ok) {
        this.customCelebrationBuffer = null;
        return;
      }
      const bytes = await audioRes.arrayBuffer();
      const ctx = this.ensureContext();
      if (!ctx) {
        this.customCelebrationBuffer = null;
        return;
      }
      this.customCelebrationBuffer = await ctx.decodeAudioData(bytes);
    } catch {
      this.customCelebrationBuffer = null;
    } finally {
      this.loadingCustomCelebration = false;
    }
  }

  /**
   * Subtle broadcast studio countdown tick strictly for the final 3 seconds (3 -> 2 -> 1).
   * Deduplicated per (lotId, bidSequence, secondRemaining) so network updates/reconnects never duplicate ticks,
   * while a valid late bid bumps bidSequence and resets the countdown cleanly.
   */
  public triggerCountdownTick(lotId: string, bidSequence: number, secondRemaining: number): boolean {
    if (secondRemaining !== 3 && secondRemaining !== 2 && secondRemaining !== 1) {
      return false;
    }
    const key = `${lotId}:${bidSequence}:${secondRemaining}`;
    if (this.playedCountdownKeys.has(key)) {
      return false;
    }
    this.playedCountdownKeys.add(key);
    this.lastCountdownTickKey = key;
    this.totalCountdownTicksPlayed += 1;

    const ctx = this.ensureContext();
    if (!ctx || this.muted || !this.sfxGain || this.volumes.master <= 0 || this.volumes.sfx <= 0) {
      return true;
    }

    const now = ctx.currentTime;
    this.ensureAmbientStarted();

    // Clean, discreet studio broadcast clock tick (gentle mechanical quartz click)
    const tickOsc = ctx.createOscillator();
    const tickGain = ctx.createGain();
    const baseFreq = secondRemaining === 1 ? 1040 : secondRemaining === 2 ? 920 : 840;
    const peak = secondRemaining === 1 ? 0.16 : 0.115;

    tickOsc.type = 'sine';
    tickOsc.frequency.setValueAtTime(baseFreq, now);
    tickOsc.frequency.exponentialRampToValueAtTime(baseFreq * 0.52, now + 0.036);

    tickGain.gain.setValueAtTime(0.0001, now);
    tickGain.gain.linearRampToValueAtTime(peak, now + 0.003);
    tickGain.gain.exponentialRampToValueAtTime(0.0004, now + 0.055);

    tickOsc.connect(tickGain);
    tickGain.connect(this.sfxGain);
    tickOsc.start(now);
    tickOsc.stop(now + 0.065);

    // Subtle high transient wood edge for studio realism
    if (this.noiseBuffer) {
      const click = ctx.createBufferSource();
      click.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = secondRemaining === 1 ? 2600 : 2100;
      hp.Q.value = 3.2;

      const cg = ctx.createGain();
      cg.gain.setValueAtTime(secondRemaining === 1 ? 0.22 : 0.15, now);
      cg.gain.exponentialRampToValueAtTime(0.0005, now + 0.014);

      click.connect(hp);
      hp.connect(cg);
      cg.connect(this.sfxGain);
      click.start(now, 0.1, 0.02);
    }

    return true;
  }

  /**
   * Fade out any running celebration sting cleanly before the next auction lot begins.
   */
  public fadeOutCelebrationMusic(): void {
    if (this.activeCelebrationStopper) {
      this.activeCelebrationStopper();
      this.activeCelebrationStopper = null;
    }
  }

  /**
   * Plays an energetic ~4.0s original sports stadium celebration sting ONLY on SOLD (never UNSOLD).
   * Supports optional local /assets/audio/celebration.{mp3,wav,ogg} configured via manifest.json.
   */
  public triggerSoldCelebrationMusic(lotId: string): boolean {
    if (this.playedCelebrationLotIds.has(lotId)) {
      return false;
    }
    this.playedCelebrationLotIds.add(lotId);
    this.lastCelebrationLotId = lotId;
    this.totalCelebrationStingsPlayed += 1;

    this.fadeOutCelebrationMusic();

    const ctx = this.ensureContext();
    if (!ctx || this.muted || !this.celebrationGain || this.volumes.master <= 0 || this.volumes.music <= 0) {
      return true;
    }

    this.ensureAmbientStarted();
    this.playAudienceApplause(0.75);

    const stingBus = ctx.createGain();
    const now = ctx.currentTime;
    stingBus.gain.setValueAtTime(0.0001, now);
    stingBus.gain.linearRampToValueAtTime(1.0, now + 0.06);
    // Smooth natural fade-out at 3.3s -> 4.15s
    stingBus.gain.setValueAtTime(1.0, now + 3.2);
    stingBus.gain.exponentialRampToValueAtTime(0.0005, now + 4.15);
    stingBus.connect(this.celebrationGain);

    const nodesToStop: Array<{ stop: (when?: number) => void }> = [];

    if (this.customCelebrationBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.customCelebrationBuffer;
      src.connect(stingBus);
      src.start(now);
      src.stop(now + 4.35);
      nodesToStop.push(src);
    } else {
      // Original sports broadcast celebration fanfare: energetic stadium percussion + brass triumph chord
      const beatSec = 0.24;
      const drumOffsets = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 12];
      for (const step of drumOffsets) {
        const t = now + step * beatSec;
        const kick = ctx.createOscillator();
        const kg = ctx.createGain();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(step % 4 === 0 ? 118 : 92, t);
        kick.frequency.exponentialRampToValueAtTime(42, t + 0.14);
        kg.gain.setValueAtTime(step % 4 === 0 ? 0.34 : 0.2, t);
        kg.gain.exponentialRampToValueAtTime(0.0008, t + 0.16);
        kick.connect(kg);
        kg.connect(stingBus);
        kick.start(t);
        kick.stop(t + 0.18);
        nodesToStop.push(kick);

        if (this.noiseBuffer && (step % 2 === 1 || step === 12)) {
          const snare = ctx.createBufferSource();
          snare.buffer = this.noiseBuffer;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 1850;
          bp.Q.value = 1.1;
          const sg = ctx.createGain();
          sg.gain.setValueAtTime(0.24, t);
          sg.gain.exponentialRampToValueAtTime(0.0008, t + 0.11);
          snare.connect(bp);
          bp.connect(sg);
          sg.connect(stingBus);
          snare.start(t, 0.1, 0.13);
          nodesToStop.push(snare);
        }
      }

      // Uplifting stadium brass phrase (original chord voicings: C4-G4 -> F4-C5 -> G4-D5 -> C5-E5-G5)
      const phrase: Array<{ time: number; dur: number; freqs: number[]; gain: number }> = [
        { time: 0.0, dur: 0.55, freqs: [261.63, 392.0, 523.25], gain: 0.11 },
        { time: 0.62, dur: 0.45, freqs: [349.23, 440.0, 587.33], gain: 0.11 },
        { time: 1.12, dur: 0.52, freqs: [392.0, 493.88, 659.25], gain: 0.12 },
        { time: 1.72, dur: 2.25, freqs: [261.63, 392.0, 523.25, 659.25, 783.99], gain: 0.13 },
      ];

      const brassFilter = ctx.createBiquadFilter();
      brassFilter.type = 'lowpass';
      brassFilter.frequency.setValueAtTime(1950, now);
      brassFilter.connect(stingBus);

      if (this.hallReverb) {
        const wet = ctx.createGain();
        wet.gain.value = 0.24;
        brassFilter.connect(this.hallReverb);
        this.hallReverb.connect(wet);
        wet.connect(stingBus);
      }

      for (const hit of phrase) {
        const t = now + hit.time;
        for (const freq of hit.freqs) {
          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq, t);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(hit.gain / hit.freqs.length, t + 0.045);
          g.gain.setValueAtTime(hit.gain / hit.freqs.length, t + hit.dur * 0.65);
          g.gain.exponentialRampToValueAtTime(0.0005, t + hit.dur);
          osc.connect(g);
          g.connect(brassFilter);
          osc.start(t);
          osc.stop(t + hit.dur + 0.05);
          nodesToStop.push(osc);
        }
      }
    }

    let cleaned = false;
    this.activeCelebrationStopper = () => {
      if (cleaned || !this.ctx) return;
      cleaned = true;
      const stopTime = this.ctx.currentTime;
      try {
        stingBus.gain.cancelScheduledValues(stopTime);
        stingBus.gain.setTargetAtTime(0.0001, stopTime, 0.12);
        setTimeout(() => {
          for (const node of nodesToStop) {
            try {
              node.stop();
            } catch {
              // Already stopped
            }
          }
        }, 450);
      } catch {
        // Ignore cleanup failures
      }
    };

    return true;
  }

  /**
   * Plays a sharp, short, natural wooden gavel TAP synchronized with the 3D gavel strike.
   * Guaranteed to execute AT MOST ONCE per resolved lotId.
   */
  public triggerSynchronizedGavelTap(lotId: string): boolean {
    if (this.playedHammerLotIds.has(lotId)) {
      return false;
    }
    this.playedHammerLotIds.add(lotId);
    this.totalGavelTapsPlayed += 1;

    const ctx = this.ensureContext();
    if (!ctx || this.muted || !this.sfxGain) {
      return true;
    }

    const now = ctx.currentTime;
    this.ensureAmbientStarted();

    // Spatial node aimed from podium center
    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.value = 0;
      panner.connect(this.sfxGain);
    }
    const outDest: AudioNode = panner ?? this.sfxGain;

    // 1. Dry hardwood transient click (7ms burst at ~2.2kHz)
    if (this.noiseBuffer) {
      const clickSrc = ctx.createBufferSource();
      clickSrc.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2200, now);
      bp.Q.value = 1.7;

      const clickGain = ctx.createGain();
      clickGain.gain.setValueAtTime(0.75, now);
      clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.014);

      clickSrc.connect(bp);
      bp.connect(clickGain);
      clickGain.connect(outDest);
      clickSrc.start(now, 0.2, 0.025);
    }

    // 2. Hardwood block & gavel head modal resonances (crisp wood knock, zero bass boom)
    const woodModes: Array<{ freq: number; type: OscillatorType; peak: number; decay: number }> = [
      { freq: 315, type: 'triangle', peak: 0.24, decay: 0.032 },
      { freq: 690, type: 'triangle', peak: 0.32, decay: 0.024 },
      { freq: 1380, type: 'sine', peak: 0.16, decay: 0.015 },
    ];

    for (const mode of woodModes) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = mode.type;
      osc.frequency.setValueAtTime(mode.freq, now);
      g.gain.setValueAtTime(mode.peak, now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + mode.decay);
      osc.connect(g);
      g.connect(outDest);
      if (this.hallReverb) {
        const wetSend = ctx.createGain();
        wetSend.gain.value = 0.16;
        g.connect(wetSend);
        wetSend.connect(this.hallReverb);
        this.hallReverb.connect(outDest);
      }
      osc.start(now);
      osc.stop(now + mode.decay + 0.01);
    }

    return true;
  }

  public playAudienceApplause(intensity = 0.5): void {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || !this.envGain || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1150, now);
    bp.Q.value = 0.7;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.11 * Math.min(1, intensity), now + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 1.85);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.envGain);
    src.start(now, 0, 1.9);
  }

  public playMysteryBoxReveal(): void {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || !this.sfxGain) return;

    const now = ctx.currentTime;
    this.ensureAmbientStarted();
    // Subtle mechanical latch click followed by warm harmonic reveal chord
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.055;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.08, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.65);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.68);
    });
  }

  public getEffectiveVoiceVolume(): number {
    if (this.muted || !this.voiceEnabled) return 0;
    return Math.max(0, Math.min(1, this.volumes.master * this.volumes.voice));
  }

  public stopVoicePlayback(): void {
    if (this.activeVoiceSource) {
      try {
        this.activeVoiceSource.stop();
      } catch {
        // Ignore
      }
      this.activeVoiceSource = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  }

  public async playEncodedVoice(
    audioBase64: string,
    onEnded?: () => void
  ): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || !this.voiceEnabled || !this.voiceAudioGain || this.getEffectiveVoiceVolume() <= 0) {
      onEnded?.();
      return false;
    }
    try {
      this.stopVoicePlayback();
      const binaryStr = window.atob(audioBase64);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i += 1) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      const buffer = await ctx.decodeAudioData(bytes.buffer);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.voiceAudioGain);
      src.onended = () => {
        if (this.activeVoiceSource === src) {
          this.activeVoiceSource = null;
        }
        onEnded?.();
      };
      this.activeVoiceSource = src;
      src.start();
      return true;
    } catch {
      onEnded?.();
      return false;
    }
  }

  public speak(text: string): void {
    if (
      this.muted ||
      !this.voiceEnabled ||
      this.volumes.master <= 0 ||
      this.volumes.voice <= 0 ||
      typeof window === 'undefined' ||
      !('speechSynthesis' in window)
    ) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.volume = this.getEffectiveVoiceVolume();
      utterance.rate = 1.03;
      utterance.pitch = 0.96;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Ignore speech synthesis errors on unsupported browsers
    }
  }
}

export const soundController = new SoundController();
