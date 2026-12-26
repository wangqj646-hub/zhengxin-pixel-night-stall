import { afterEach, describe, expect, it, vi } from 'vitest';
import { SoundEngine } from '../soundEngine';

class FakeAudioParam {
  public value = 0;
  public setValueAtTime = vi.fn((v: number) => {
    this.value = v;
  });
  public setTargetAtTime = vi.fn((v: number) => {
    this.value = v;
  });
  public linearRampToValueAtTime = vi.fn((v: number) => {
    this.value = v;
  });
  public exponentialRampToValueAtTime = vi.fn((v: number) => {
    this.value = v;
  });
}

class FakeNode {
  public connect = vi.fn();
  public disconnect = vi.fn();
}

class FakeGainNode extends FakeNode {
  public gain = new FakeAudioParam();
}

class FakeBiquadFilterNode extends FakeNode {
  public type = 'lowpass';
  public frequency = new FakeAudioParam();
  public Q = new FakeAudioParam();
}

class FakeCompressorNode extends FakeNode {
  public threshold = new FakeAudioParam();
  public knee = new FakeAudioParam();
  public ratio = new FakeAudioParam();
  public attack = new FakeAudioParam();
  public release = new FakeAudioParam();
}

class FakeOscillatorNode extends FakeNode {
  public type = 'sine';
  public frequency = new FakeAudioParam();
  public detune = new FakeAudioParam();
  public setPeriodicWave = vi.fn();
  public start = vi.fn();
  public stop = vi.fn();
}

class FakeBufferSourceNode extends FakeNode {
  public buffer: unknown = null;
  public loop = false;
  public start = vi.fn();
  public stop = vi.fn();
}

class FakeAudioContext {
  public state: string = 'suspended';
  public currentTime = 0;
  public sampleRate = 22050;
  public destination = new FakeNode();
  public listeners = new Map<string, Set<() => void>>();
  public createdBuffers: Array<{ channels: number; length: number; sampleRate: number }> = [];
  public startedSources: FakeBufferSourceNode[] = [];
  public startedOscillators: FakeOscillatorNode[] = [];

  public resume = vi.fn(() => {
    this.state = 'running';
    this.emit('statechange');
    return Promise.resolve();
  });

  public close = vi.fn(() => {
    this.state = 'closed';
    return Promise.resolve();
  });

  public addEventListener = vi.fn((event: string, cb: () => void) => {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(cb);
  });

  public removeEventListener = vi.fn((event: string, cb: () => void) => {
    this.listeners.get(event)?.delete(cb);
  });

  public emit(event: string): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const cb of set) {
      cb();
    }
  }

  public createDynamicsCompressor = vi.fn(() => new FakeCompressorNode());
  public createGain = vi.fn(() => new FakeGainNode());
  public createBiquadFilter = vi.fn(() => new FakeBiquadFilterNode());
  public createPeriodicWave = vi.fn(() => ({}));
  public createOscillator = vi.fn(() => {
    const osc = new FakeOscillatorNode();
    this.startedOscillators.push(osc);
    return osc;
  });
  public createBuffer = vi.fn((channels: number, length: number, sampleRate: number) => {
    this.createdBuffers.push({ channels, length, sampleRate });
    const data = new Float32Array(length);
    return {
      getChannelData: () => data,
    };
  });
  public createBufferSource = vi.fn(() => {
    const src = new FakeBufferSourceNode();
    this.startedSources.push(src);
    return src;
  });
}

class FakeHtmlAudio {
  public loop = false;
  public preload = '';
  public muted = false;
  public volume = 1;
  public paused = true;
  public src = '';
  public playsInline = false;
  public attributes = new Map<string, string>();
  public playCalls = 0;
  public pauseCalls = 0;

  public setAttribute = vi.fn((name: string, value: string) => {
    this.attributes.set(name, value);
  });
  public removeAttribute = vi.fn((name: string) => {
    this.attributes.delete(name);
    if (name === 'src') this.src = '';
  });
  public load = vi.fn();
  public play = vi.fn(() => {
    this.playCalls += 1;
    this.paused = false;
    return Promise.resolve();
  });
  public pause = vi.fn(() => {
    this.pauseCalls += 1;
    this.paused = true;
  });
}

const originalWindow = globalThis.window;
const originalNavigator = globalThis.navigator;
const originalAudio = globalThis.Audio;

function setGlobal(key: 'window' | 'navigator' | 'Audio', value: unknown): void {
  Object.defineProperty(globalThis, key, {
    value,
    configurable: true,
    writable: true,
  });
}

afterEach(() => {
  setGlobal('window', originalWindow);
  setGlobal('navigator', originalNavigator);
  setGlobal('Audio', originalAudio);
  vi.restoreAllMocks();
});

describe('SoundEngine mobile & iOS audio unlock', () => {
  it('sets navigator.audioSession.type to playback and resumes suspended/interrupted AudioContext', async () => {
    let createdCtx: FakeAudioContext | null = null;
    const MockAudioCtx = vi.fn(() => {
      createdCtx = new FakeAudioContext();
      return createdCtx;
    });
    const audioSession = { type: 'auto' };

    setGlobal('window', { AudioContext: MockAudioCtx });
    setGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15',
      platform: 'iPhone',
      maxTouchPoints: 5,
      audioSession,
    });

    const engine = new SoundEngine();
    engine.setBgmState({
      playing: true,
      fever: false,
      rush: false,
      rainIntensity: 0.2,
      activeFryers: 1,
    });

    engine.unlock();
    await Promise.resolve();

    expect(audioSession.type).toBe('playback');
    expect(createdCtx).not.toBeNull();
    expect(createdCtx!.resume).toHaveBeenCalled();
    expect(createdCtx!.state).toBe('running');
    // 1-sample silent buffer kick was created and started
    expect(createdCtx!.createdBuffers.some((b) => b.length === 1)).toBe(true);
    // BGM notes scheduled immediately upon entering running state
    expect(createdCtx!.startedOscillators.length).toBeGreaterThan(1);

    // Simulate iOS Safari moving context into 'interrupted' on lock screen / phone call
    createdCtx!.state = 'interrupted';
    createdCtx!.emit('statechange');
    const prevResumeCount = createdCtx!.resume.mock.calls.length;

    engine.handleVisibilityChange(false);
    await Promise.resolve();
    expect(createdCtx!.resume.mock.calls.length).toBe(prevResumeCount + 1);
    expect(createdCtx!.state).toBe('running');

    // Simulate another interruption recovered via next touch/click unlock()
    createdCtx!.state = 'interrupted';
    createdCtx!.emit('statechange');
    engine.unlock();
    await Promise.resolve();
    expect(createdCtx!.resume.mock.calls.length).toBe(prevResumeCount + 2);
    expect(createdCtx!.state).toBe('running');

    engine.dispose();
    expect(createdCtx!.removeEventListener).toHaveBeenCalledWith('statechange', expect.any(Function));
  });

  it('uses silent playsinline <audio> fallback on iOS WebKit when navigator.audioSession is unavailable', async () => {
    const fakeAudios: FakeHtmlAudio[] = [];
    const MockAudio = vi.fn(() => {
      const a = new FakeHtmlAudio();
      fakeAudios.push(a);
      return a;
    });
    const MockAudioCtx = vi.fn(() => new FakeAudioContext());

    setGlobal('window', { AudioContext: MockAudioCtx });
    setGlobal('Audio', MockAudio);
    setGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) CriOS/120.0.0.0 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      maxTouchPoints: 5,
    });

    const engine = new SoundEngine();

    // Unlock on title screen (not playing yet): unlocks element then pauses cleanly
    engine.unlock();
    await Promise.resolve();
    expect(fakeAudios.length).toBe(1);
    const silentAudio = fakeAudios[0];
    expect(silentAudio.src.startsWith('data:audio/wav;base64,')).toBe(true);
    expect(silentAudio.playsInline).toBe(true);
    expect(silentAudio.attributes.get('playsinline')).toBe('');
    expect(silentAudio.playCalls).toBe(1);
    expect(silentAudio.paused).toBe(true);

    // Enter gameplay -> silent playback channel keeps AVAudioSession in Playback mode
    engine.setBgmState({
      playing: true,
      fever: false,
      rush: false,
      rainIntensity: 0,
      activeFryers: 0,
    });
    await Promise.resolve();
    expect(silentAudio.paused).toBe(false);

    // Hide tab -> pauses silent channel
    engine.handleVisibilityChange(true);
    expect(silentAudio.paused).toBe(true);

    // Return to tab -> resumes silent channel
    engine.handleVisibilityChange(false);
    await Promise.resolve();
    expect(silentAudio.paused).toBe(false);

    // Mute -> pauses silent channel
    engine.setMuted(true);
    expect(silentAudio.paused).toBe(true);

    engine.dispose();
    expect(silentAudio.src).toBe('');
  });
});
