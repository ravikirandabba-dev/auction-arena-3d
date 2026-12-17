import { beforeEach, describe, expect, it } from 'vitest';

/**
 * Mocks Web Audio & Web Speech globals so SoundController's real synthesis paths,
 * countdown 3-2-1 deduplication, late-bid reset, SOLD vs UNSOLD gavel + celebration nodes,
 * and reconnect history suppression can be verified programmatically.
 */
function installMockAudioEnvironment() {
  let oscCount = 0;
  let bufferSourceCount = 0;
  const gainNodes: Array<{ gainValues: number[] }> = [];

  class FakeGainNode {
    public gainValues: number[] = [];
    public gain = {
      value: 1,
      setValueAtTime: (v: number) => {
        this.gainValues.push(v);
      },
      linearRampToValueAtTime: (v: number) => {
        this.gainValues.push(v);
      },
      exponentialRampToValueAtTime: (v: number) => {
        this.gainValues.push(v);
      },
      setTargetAtTime: (v: number) => {
        this.gainValues.push(v);
      },
      cancelScheduledValues: () => {},
    };
    connect() {
      return this;
    }
  }

  class FakeAudioContext {
    public state = 'running';
    public sampleRate = 44100;
    public currentTime = 1.0;
    public destination = {};
    resume() {
      return Promise.resolve();
    }
    createGain() {
      const g = new FakeGainNode();
      gainNodes.push(g);
      return g;
    }
    createBiquadFilter() {
      return {
        type: 'lowpass',
        frequency: { value: 1000, setValueAtTime: () => {} },
        Q: { value: 1 },
        connect() {
          return this;
        },
      };
    }
    createStereoPanner() {
      return {
        pan: { value: 0 },
        connect() {
          return this;
        },
      };
    }
    createConvolver() {
      return {
        buffer: null,
        connect() {
          return this;
        },
      };
    }
    createBuffer(channels: number, length: number) {
      const chData = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        getChannelData: (idx: number) => chData[idx],
      };
    }
    createBufferSource() {
      bufferSourceCount += 1;
      return {
        buffer: null,
        loop: false,
        onended: null,
        connect() {
          return this;
        },
        start: () => {},
        stop: () => {},
      };
    }
    createOscillator() {
      oscCount += 1;
      return {
        type: 'sine',
        frequency: {
          value: 440,
          setValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
        },
        detune: { value: 0 },
        connect() {
          return this;
        },
        start: () => {},
        stop: () => {},
      };
    }
  }

  (globalThis as unknown as Record<string, unknown>).window = {
    AudioContext: FakeAudioContext,
    addEventListener: () => {},
    atob: (s: string) => Buffer.from(s, 'base64').toString('binary'),
    fetch: () => Promise.resolve({ ok: false }),
    setTimeout,
    clearTimeout,
  };
  (globalThis as unknown as Record<string, unknown>).fetch = () => Promise.resolve({ ok: false });

  return {
    getCounts: () => ({ oscCount, bufferSourceCount }),
  };
}

describe('SoundController real audio synthesis, 3-2-1 countdown & SOLD/UNSOLD guarantees', () => {
  beforeEach(() => {
    installMockAudioEnvironment();
  });

  it('plays countdown ticks strictly for 3..2..1, resets on late bids, and triggers celebration only on SOLD', async () => {
    const tracker = installMockAudioEnvironment();
    const { SoundController } = await import('../audio/soundEffects');
    const sc = new SoundController();
    sc.unlockAudio();

    // Ticks above 3s or at 0s must NOT trigger
    expect(sc.triggerCountdownTick('lot-1', 1, 10)).toBe(false);
    expect(sc.triggerCountdownTick('lot-1', 1, 4)).toBe(false);
    expect(sc.triggerCountdownTick('lot-1', 1, 0)).toBe(false);
    expect(sc.totalCountdownTicksPlayed).toBe(0);

    // Final 3 seconds play cleanly once each
    const oscBeforeTicks = tracker.getCounts().oscCount;
    expect(sc.triggerCountdownTick('lot-1', 1, 3)).toBe(true);
    expect(sc.triggerCountdownTick('lot-1', 1, 3)).toBe(false); // duplicate blocked
    expect(sc.triggerCountdownTick('lot-1', 1, 2)).toBe(true);
    expect(sc.triggerCountdownTick('lot-1', 1, 1)).toBe(true);
    expect(sc.totalCountdownTicksPlayed).toBe(3);
    expect(tracker.getCounts().oscCount).toBeGreaterThan(oscBeforeTicks);

    // Late bid bumps bidSequence -> resets cleanly to allow 3..2..1 on new deadline
    expect(sc.triggerCountdownTick('lot-1', 2, 3)).toBe(true);
    expect(sc.totalCountdownTicksPlayed).toBe(4);

    // UNSOLD produces 1 gavel tap & 0 celebration stings
    const oscBeforeUnsold = tracker.getCounts().oscCount;
    expect(sc.triggerSynchronizedGavelTap('lot-unsold')).toBe(true);
    expect(sc.triggerSynchronizedGavelTap('lot-unsold')).toBe(false);
    expect(sc.totalGavelTapsPlayed).toBe(1);
    expect(sc.totalCelebrationStingsPlayed).toBe(0);
    expect(tracker.getCounts().oscCount).toBeGreaterThan(oscBeforeUnsold);

    // SOLD produces 1 gavel tap AND 1 original celebration sting (percussion + brass oscillators)
    expect(sc.triggerSynchronizedGavelTap('lot-sold')).toBe(true);
    const oscBeforeCeleb = tracker.getCounts().oscCount;
    expect(sc.triggerSoldCelebrationMusic('lot-sold')).toBe(true);
    expect(sc.triggerSoldCelebrationMusic('lot-sold')).toBe(false); // no duplicate celebration
    expect(sc.totalGavelTapsPlayed).toBe(2);
    expect(sc.totalCelebrationStingsPlayed).toBe(1);
    expect(tracker.getCounts().oscCount - oscBeforeCeleb).toBeGreaterThanOrEqual(15);

    // Reconnect / history hydration blocks replaying past hammer taps & celebrations
    sc.markHistoricalLotsSeen(['lot-past']);
    expect(sc.triggerSynchronizedGavelTap('lot-past')).toBe(false);
    expect(sc.triggerSoldCelebrationMusic('lot-past')).toBe(false);
  });
});
