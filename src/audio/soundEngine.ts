import type { AudioCue, BossId, CardRarity, RandomEventId, SeasoningKind, ShiftRank } from '../types/game';

/**
 * Runtime state driving dynamic procedural BGM tempo/layers and continuous stall ambience.
 */
export interface BgmRuntimeState {
  playing: boolean;
  fever: boolean;
  rush: boolean;
  boss?: boolean;
  rainIntensity: number;
  activeFryers: number;
}

interface MelodyNote {
  midi: number;
  /** Length in 16th-note steps */
  len: number;
  /** Relative gain accent (0.7..1.15) */
  vel?: number;
}

const DEFAULT_BGM_LABEL = '内置 16-bit 夜市配乐';
const STEPS_PER_BAR = 16;
const TOTAL_BARS = 8;
const TOTAL_STEPS = STEPS_PER_BAR * TOTAL_BARS; // 128 sixteenth-note steps
const SCHEDULER_INTERVAL_MS = 25;
const LOOKAHEAD_SEC = 0.12;
const CUSTOM_BGM_TIMEOUT_MS = 6500;
const MASTER_GAIN_LEVEL = 0.86;
const CUSTOM_BGM_VOLUME = 0.42;

/**
 * Pentatonic combo scale for serve_coin:
 * C5, D5, E5, G5, A5, C6, D6, E6, G6, A6, C7 (+ D7 cap for 12+ streaks)
 */
const COMBO_PENTATONIC_MIDI: readonly number[] = [
  72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96, 98,
];

/**
 * 8-bar night-market city-pop chord table (MIDI pitches for FEVER 16th-note arpeggios).
 * Progression: Fmaj7 -> G6 -> Em7 -> Am7 -> Dm7 -> G7 -> Cmaj7 -> C6/G7
 */
const BAR_CHORDS: ReadonlyArray<{ first: readonly number[]; second?: readonly number[] }> = [
  { first: [65, 69, 72, 76] }, // Bar 0: Fmaj7
  { first: [67, 71, 74, 76] }, // Bar 1: G6
  { first: [64, 67, 71, 74] }, // Bar 2: Em7
  { first: [69, 72, 76, 79] }, // Bar 3: Am7
  { first: [62, 65, 69, 72] }, // Bar 4: Dm7
  { first: [67, 71, 74, 77] }, // Bar 5: G7
  { first: [60, 64, 67, 71] }, // Bar 6: Cmaj7
  { first: [60, 64, 67, 69], second: [62, 65, 67, 71] }, // Bar 7: C6 -> G7
];

/**
 * Arpeggio index pattern across 16 sixteenth-notes during FEVER mode.
 */
const FEVER_ARP_PATTERN: readonly number[] = [
  0, 1, 2, 3, 2, 1, 0, 2, 1, 2, 3, 2, 3, 2, 1, 0,
];

/**
 * Bouncy walking triangle bassline per bar at 16th-note offsets [0, 3, 6, 8, 10, 12, 14].
 */
const BASS_STEP_OFFSETS: readonly number[] = [0, 3, 6, 8, 10, 12, 14];

const BAR_BASS_NOTES: ReadonlyArray<readonly number[]> = [
  [41, 53, 48, 41, 45, 48, 52], // F
  [43, 55, 50, 43, 47, 50, 52], // G
  [40, 52, 47, 40, 43, 47, 50], // Em
  [45, 57, 52, 45, 43, 40, 43], // Am
  [38, 50, 45, 38, 41, 45, 48], // Dm
  [43, 55, 50, 43, 45, 47, 50], // G7
  [48, 60, 55, 48, 52, 55, 57], // C
  [48, 55, 52, 48, 43, 50, 55], // C -> G turnaround
];

/**
 * Catchy 8-bar pentatonic street-market city-pop lead melody indexed by step (0..127).
 */
const LEAD_MELODY: Readonly<Record<number, MelodyNote>> = {
  // Bar 0 (Fmaj7)
  0: { midi: 81, len: 2, vel: 1.05 }, // A5
  2: { midi: 79, len: 1, vel: 0.9 }, // G5
  3: { midi: 76, len: 3, vel: 1.0 }, // E5
  6: { midi: 72, len: 2, vel: 0.92 }, // C5
  8: { midi: 74, len: 2, vel: 0.95 }, // D5
  10: { midi: 76, len: 2, vel: 0.98 }, // E5
  12: { midi: 79, len: 3, vel: 1.05 }, // G5

  // Bar 1 (G6)
  16: { midi: 81, len: 2, vel: 1.02 }, // A5
  18: { midi: 79, len: 2, vel: 0.95 }, // G5
  20: { midi: 76, len: 2, vel: 0.94 }, // E5
  22: { midi: 74, len: 2, vel: 0.9 }, // D5
  24: { midi: 76, len: 2, vel: 0.96 }, // E5
  26: { midi: 79, len: 2, vel: 1.0 }, // G5
  28: { midi: 74, len: 4, vel: 0.96 }, // D5

  // Bar 2 (Em7)
  32: { midi: 79, len: 2, vel: 1.02 }, // G5
  34: { midi: 81, len: 1, vel: 0.9 }, // A5
  35: { midi: 79, len: 3, vel: 1.0 }, // G5
  38: { midi: 76, len: 2, vel: 0.94 }, // E5
  40: { midi: 74, len: 2, vel: 0.92 }, // D5
  42: { midi: 76, len: 2, vel: 0.96 }, // E5
  44: { midi: 79, len: 2, vel: 1.0 }, // G5
  46: { midi: 83, len: 2, vel: 1.04 }, // B5

  // Bar 3 (Am7)
  48: { midi: 84, len: 3, vel: 1.08 }, // C6
  51: { midi: 81, len: 3, vel: 0.98 }, // A5
  54: { midi: 79, len: 2, vel: 0.94 }, // G5
  56: { midi: 76, len: 2, vel: 0.94 }, // E5
  58: { midi: 79, len: 2, vel: 0.98 }, // G5
  60: { midi: 81, len: 3, vel: 1.02 }, // A5

  // Bar 4 (Dm7)
  64: { midi: 81, len: 2, vel: 1.02 }, // A5
  66: { midi: 84, len: 2, vel: 1.05 }, // C6
  68: { midi: 81, len: 2, vel: 0.96 }, // A5
  70: { midi: 79, len: 2, vel: 0.94 }, // G5
  72: { midi: 77, len: 2, vel: 0.94 }, // F5
  74: { midi: 76, len: 2, vel: 0.92 }, // E5
  76: { midi: 74, len: 3, vel: 0.98 }, // D5

  // Bar 5 (G7)
  80: { midi: 79, len: 2, vel: 1.0 }, // G5
  82: { midi: 81, len: 1, vel: 0.92 }, // A5
  83: { midi: 84, len: 3, vel: 1.04 }, // C6
  86: { midi: 86, len: 2, vel: 1.08 }, // D6
  88: { midi: 84, len: 2, vel: 1.0 }, // C6
  90: { midi: 81, len: 2, vel: 0.96 }, // A5
  92: { midi: 79, len: 3, vel: 1.0 }, // G5

  // Bar 6 (Cmaj7)
  96: { midi: 88, len: 3, vel: 1.1 }, // E6
  99: { midi: 86, len: 3, vel: 1.02 }, // D6
  102: { midi: 84, len: 2, vel: 0.98 }, // C6
  104: { midi: 81, len: 2, vel: 0.96 }, // A5
  106: { midi: 79, len: 2, vel: 0.95 }, // G5
  108: { midi: 76, len: 3, vel: 0.98 }, // E5

  // Bar 7 (C6 -> G7 turnaround)
  112: { midi: 79, len: 2, vel: 0.98 }, // G5
  114: { midi: 81, len: 2, vel: 1.0 }, // A5
  116: { midi: 84, len: 2, vel: 1.04 }, // C6
  118: { midi: 81, len: 2, vel: 0.96 }, // A5
  120: { midi: 79, len: 2, vel: 0.96 }, // G5
  122: { midi: 76, len: 2, vel: 0.94 }, // E5
  124: { midi: 74, len: 2, vel: 0.94 }, // D5
  126: { midi: 76, len: 2, vel: 0.98 }, // E5
};

/**
 * 8-bar 16-bit Boss Battle chord table in A minor (150 BPM).
 * Progression: Am -> Am/G -> F -> G/Em -> Am -> C/G -> Dm/F -> Em/G turnaround
 */
const BOSS_BAR_CHORDS: ReadonlyArray<{ first: readonly number[]; second?: readonly number[] }> = [
  { first: [69, 72, 76, 81] }, // Bar 0: Am
  { first: [69, 72, 76, 81], second: [67, 71, 74, 79] }, // Bar 1: Am -> G
  { first: [65, 69, 72, 76] }, // Bar 2: Fmaj7
  { first: [67, 71, 74, 79], second: [64, 67, 71, 76] }, // Bar 3: G -> Em
  { first: [69, 72, 76, 81] }, // Bar 4: Am
  { first: [72, 76, 79, 84], second: [67, 71, 74, 79] }, // Bar 5: C -> G
  { first: [62, 65, 69, 74], second: [65, 69, 72, 77] }, // Bar 6: Dm -> F
  { first: [64, 67, 71, 76], second: [67, 71, 74, 79] }, // Bar 7: Em -> G turnaround
];

/**
 * Driving arpeggio pattern for Boss Battle pulse harmony layer.
 */
const BOSS_ARP_PATTERN: readonly number[] = [
  0, 2, 1, 3, 2, 1, 3, 2, 0, 2, 3, 1, 2, 3, 1, 2,
];

/**
 * Root MIDI notes (first half-bar, second half-bar) for driving Boss octave pulse bassline.
 */
const BOSS_BAR_BASS_ROOTS: ReadonlyArray<{ first: number; second: number }> = [
  { first: 45, second: 45 }, // Bar 0: A2
  { first: 45, second: 43 }, // Bar 1: A2 -> G2
  { first: 41, second: 41 }, // Bar 2: F2
  { first: 43, second: 40 }, // Bar 3: G2 -> E2
  { first: 45, second: 45 }, // Bar 4: A2
  { first: 48, second: 43 }, // Bar 5: C3 -> G2
  { first: 38, second: 41 }, // Bar 6: D2 -> F2
  { first: 40, second: 43 }, // Bar 7: E2 -> G2 turnaround
];

/**
 * Heroic & urgent 8-bar A minor pentatonic chiptune lead riff for 150 BPM Boss Battles.
 */
const BOSS_LEAD_MELODY: Readonly<Record<number, MelodyNote>> = {
  // Bar 0 (Am — urgent heroic motif)
  0: { midi: 81, len: 2, vel: 1.08 }, // A5
  2: { midi: 81, len: 1, vel: 0.94 }, // A5
  3: { midi: 84, len: 2, vel: 1.04 }, // C6
  5: { midi: 86, len: 1, vel: 0.96 }, // D6
  6: { midi: 88, len: 3, vel: 1.12 }, // E6
  10: { midi: 86, len: 2, vel: 1.0 }, // D6
  12: { midi: 84, len: 2, vel: 1.0 }, // C6
  14: { midi: 81, len: 2, vel: 0.96 }, // A5

  // Bar 1 (Am -> G — punchy call & response)
  16: { midi: 79, len: 2, vel: 1.04 }, // G5
  18: { midi: 81, len: 2, vel: 1.02 }, // A5
  20: { midi: 84, len: 2, vel: 1.06 }, // C6
  22: { midi: 81, len: 2, vel: 0.98 }, // A5
  24: { midi: 79, len: 3, vel: 1.08 }, // G5
  27: { midi: 76, len: 2, vel: 0.95 }, // E5
  29: { midi: 79, len: 3, vel: 1.04 }, // G5

  // Bar 2 (F — soaring lift)
  32: { midi: 81, len: 2, vel: 1.08 }, // A5
  34: { midi: 84, len: 2, vel: 1.06 }, // C6
  36: { midi: 86, len: 2, vel: 1.08 }, // D6
  38: { midi: 88, len: 2, vel: 1.1 }, // E6
  40: { midi: 84, len: 3, vel: 1.04 }, // C6
  44: { midi: 81, len: 2, vel: 0.98 }, // A5
  46: { midi: 84, len: 2, vel: 1.02 }, // C6

  // Bar 3 (G -> Em — tense arcade turnaround)
  48: { midi: 86, len: 3, vel: 1.1 }, // D6
  51: { midi: 84, len: 2, vel: 1.0 }, // C6
  53: { midi: 86, len: 1, vel: 0.96 }, // D6
  54: { midi: 84, len: 2, vel: 1.0 }, // C6
  56: { midi: 88, len: 2, vel: 1.1 }, // E6
  58: { midi: 86, len: 2, vel: 1.02 }, // D6
  60: { midi: 84, len: 2, vel: 1.0 }, // C6
  62: { midi: 79, len: 2, vel: 0.98 }, // G5

  // Bar 4 (Am — escalated high-energy push)
  64: { midi: 81, len: 2, vel: 1.1 }, // A5
  66: { midi: 84, len: 1, vel: 0.96 }, // C6
  67: { midi: 88, len: 3, vel: 1.12 }, // E6
  70: { midi: 91, len: 2, vel: 1.14 }, // G6
  72: { midi: 88, len: 2, vel: 1.06 }, // E6
  74: { midi: 86, len: 2, vel: 1.02 }, // D6
  76: { midi: 84, len: 2, vel: 1.0 }, // C6
  78: { midi: 86, len: 2, vel: 1.04 }, // D6

  // Bar 5 (C -> G — triumphant counter-punch)
  80: { midi: 88, len: 3, vel: 1.12 }, // E6
  83: { midi: 91, len: 3, vel: 1.15 }, // G6
  86: { midi: 88, len: 2, vel: 1.06 }, // E6
  88: { midi: 86, len: 2, vel: 1.05 }, // D6
  90: { midi: 84, len: 2, vel: 1.0 }, // C6
  92: { midi: 86, len: 2, vel: 1.04 }, // D6
  94: { midi: 79, len: 2, vel: 0.98 }, // G5

  // Bar 6 (Dm -> F — dramatic climax climb)
  96: { midi: 81, len: 2, vel: 1.08 }, // A5
  98: { midi: 86, len: 2, vel: 1.08 }, // D6
  100: { midi: 84, len: 2, vel: 1.02 }, // C6
  102: { midi: 81, len: 2, vel: 1.0 }, // A5
  104: { midi: 84, len: 2, vel: 1.08 }, // C6
  106: { midi: 86, len: 2, vel: 1.1 }, // D6
  108: { midi: 88, len: 2, vel: 1.12 }, // E6
  110: { midi: 91, len: 2, vel: 1.14 }, // G6

  // Bar 7 (Em -> G — heroic peak & pickup into loop)
  112: { midi: 93, len: 3, vel: 1.15 }, // A6
  115: { midi: 91, len: 2, vel: 1.08 }, // G6
  117: { midi: 88, len: 3, vel: 1.06 }, // E6
  120: { midi: 86, len: 2, vel: 1.04 }, // D6
  122: { midi: 84, len: 2, vel: 1.0 }, // C6
  124: { midi: 86, len: 1, vel: 0.98 }, // D6
  125: { midi: 88, len: 1, vel: 1.02 }, // E6
  126: { midi: 79, len: 2, vel: 1.04 }, // G5 -> resolves to A5
};

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function extractUrlLabel(url: string): string {
  try {
    const parsed = new URL(url, typeof window !== 'undefined' ? window.location.href : 'http://localhost');
    const segments = parsed.pathname.split('/').filter(Boolean);
    const tail = segments.length > 0 ? decodeURIComponent(segments[segments.length - 1]) : parsed.hostname;
    if (tail && tail.length <= 36) return tail;
    if (tail) return `${tail.slice(0, 33)}...`;
    return parsed.hostname || '外部音频';
  } catch {
    return url.length <= 36 ? url : `${url.slice(0, 33)}...`;
  }
}

/**
 * Pure Web Audio API 16-bit retro chiptune BGM, continuous stall ambience, and tactile foley synth.
 * Zero external audio dependencies; safely resilient in headless/no-audio browsers.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmBus: GainNode | null = null;
  private bgmLeadFilter: BiquadFilterNode | null = null;
  private sfxBus: GainNode | null = null;
  private ambientBus: GainNode | null = null;

  private pulse25Wave: PeriodicWave | null = null;
  private pulse125Wave: PeriodicWave | null = null;

  private whiteNoiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private sizzleBuffer: AudioBuffer | null = null;

  // Continuous ambient nodes
  private sizzleSource: AudioBufferSourceNode | null = null;
  private sizzleFilter: BiquadFilterNode | null = null;
  private sizzleGain: GainNode | null = null;
  private sizzleLfo: OscillatorNode | null = null;

  private rainSource: AudioBufferSourceNode | null = null;
  private rainGain: GainNode | null = null;

  // Scheduler state
  private bgmTimerId: ReturnType<typeof setInterval> | null = null;
  private crackleTimerId: ReturnType<typeof setInterval> | null = null;
  private nextStepTime = 0;
  private currentStep = 0;

  // Runtime state
  private muted = false;
  private disposed = false;
  private bgmState: BgmRuntimeState = {
    playing: false,
    fever: false,
    rush: false,
    boss: false,
    rainIntensity: 0,
    activeFryers: 0,
  };

  // Cached ambient/mix targets so 60fps setBgmState calls avoid redundant Web Audio param churn
  private lastSizzleTarget = -1;
  private lastSizzleFreq = -1;
  private lastRainTarget = -1;
  private lastBgmGainTarget = -1;
  private lastLeadFilterFreq = -1;

  // Custom BGM (<audio>) state
  private customAudio: HTMLAudioElement | null = null;
  private customAudioErrorHandler: (() => void) | null = null;
  private customObjectUrl: string | null = null;
  private customBgmLabel = '';
  private hasActiveCustomBgm = false;
  private customLoadToken = 0;

  constructor() {
    // AudioContext is lazily created on unlock() to obey browser autoplay rules.
  }

  /**
   * Lazily creates and resumes AudioContext on the first user gesture.
   * Completely safe in headless browsers or environments without Web Audio.
   */
  public unlock(): void {
    if (this.disposed) return;

    if (!this.ctx) {
      this.initAudioGraph();
    }

    if (this.ctx) {
      try {
        if (this.ctx.state === 'suspended') {
          const resumePromise = this.ctx.resume();
          if (resumePromise && typeof resumePromise.then === 'function') {
            resumePromise
              .then(() => {
                if (!this.disposed) {
                  this.onContextRunning();
                }
              })
              .catch(() => {
                // Ignore autoplay rejections in headless or locked contexts.
              });
          }
        } else if (this.ctx.state === 'running') {
          this.onContextRunning();
        }
      } catch {
        // Ignore resume errors gracefully.
      }
    }

    // Retry custom BGM playback if it was waiting on user gesture.
    this.syncCustomBgmPlayback();
  }

  public setMuted(muted: boolean): void {
    const nextMuted = Boolean(muted);
    if (this.muted === nextMuted) return;
    this.muted = nextMuted;

    if (this.ctx && this.masterGain) {
      try {
        const now = this.ctx.currentTime;
        this.masterGain.gain.setTargetAtTime(this.muted ? 0 : MASTER_GAIN_LEVEL, now, 0.02);
      } catch {
        // Safe fallback.
      }
    }

    if (this.customAudio) {
      try {
        this.customAudio.muted = this.muted;
        this.customAudio.volume = this.muted ? 0 : CUSTOM_BGM_VOLUME;
      } catch {
        // Ignore media element property errors.
      }
    }

    if (!this.muted && !this.ctx && this.bgmState.playing) {
      this.unlock();
    }

    this.applyAmbientAndMixTargets(true);
    this.syncSchedulers();
    this.syncCustomBgmPlayback();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * Updates BGM playback, tempo/intensity flags, and continuous ambient oil sizzle & rain layers.
   * Designed to be called freely at 60 FPS with minimal overhead.
   */
  public setBgmState(state: BgmRuntimeState): void {
    if (this.disposed) return;

    const nextPlaying = Boolean(state.playing);
    const nextFever = Boolean(state.fever);
    const nextRush = Boolean(state.rush);
    const nextBoss = Boolean(state.boss);
    const nextRain = clamp(state.rainIntensity, 0, 1);
    const nextFryers = Math.max(0, Math.round(Number.isFinite(state.activeFryers) ? state.activeFryers : 0));

    const prevBoss = Boolean(this.bgmState.boss);
    const changed =
      nextPlaying !== this.bgmState.playing ||
      nextFever !== this.bgmState.fever ||
      nextRush !== this.bgmState.rush ||
      nextBoss !== prevBoss ||
      Math.abs(nextRain - this.bgmState.rainIntensity) > 0.004 ||
      nextFryers !== this.bgmState.activeFryers;

    if (!changed) return;

    const wasPlaying = this.bgmState.playing;
    if (nextBoss !== prevBoss) {
      this.currentStep = 0;
    }

    this.bgmState = {
      playing: nextPlaying,
      fever: nextFever,
      rush: nextRush,
      boss: nextBoss,
      rainIntensity: nextRain,
      activeFryers: nextFryers,
    };

    if (this.ctx) {
      this.applyAmbientAndMixTargets(false);
    }

    this.syncSchedulers();
    if (nextPlaying !== wasPlaying) {
      this.syncCustomBgmPlayback();
    }
  }

  /**
   * Loads an external/custom audio URL via <audio>, falling back gracefully to procedural 16-bit BGM on failure.
   */
  public async setCustomBgmUrl(url: string): Promise<boolean> {
    if (this.disposed) return false;
    const trimmed = typeof url === 'string' ? url.trim() : '';
    if (!trimmed) {
      this.clearCustomBgm();
      return false;
    }

    // Reject unsupported or unsafe URI schemes early and fall back to procedural BGM
    if (
      !/^(https?:|blob:|data:audio\/|\/|\.\.?\/)/i.test(trimmed) &&
      trimmed.includes(':')
    ) {
      this.clearCustomBgm();
      return false;
    }

    return this.loadCustomAudioSource(trimmed, extractUrlLabel(trimmed), false);
  }

  /**
   * Loads a user-selected local audio file (.mp3/.wav/.ogg) via URL.createObjectURL.
   */
  public async setCustomBgmFile(file: File): Promise<boolean> {
    if (this.disposed || !file) return false;
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return false;
    }

    let objectUrl: string;
    try {
      objectUrl = URL.createObjectURL(file);
    } catch {
      return false;
    }

    const label = file.name && file.name.trim() ? file.name.trim() : '本地音频';
    const ok = await this.loadCustomAudioSource(objectUrl, label, true);
    if (!ok) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // Ignore revoke errors.
      }
    }
    return ok;
  }

  /**
   * Clears any active custom BGM and restores procedural 16-bit night-market BGM.
   */
  public clearCustomBgm(): void {
    this.customLoadToken += 1;
    this.teardownCustomAudio();
    this.customBgmLabel = '';
    this.hasActiveCustomBgm = false;
    this.syncSchedulers();
  }

  /**
   * Returns a human-readable label for the currently active BGM source.
   */
  public getCustomBgmLabel(): string {
    return this.hasActiveCustomBgm && this.customBgmLabel ? this.customBgmLabel : DEFAULT_BGM_LABEL;
  }

  /**
   * Plays a crisp, tactile procedural Web Audio foley/arcade SFX cue.
   */
  public playCue(cue: AudioCue): void {
    if (this.disposed || this.muted) return;

    if (!this.ctx) {
      this.unlock();
    }
    if (!this.ctx || !this.sfxBus) return;

    try {
      if (this.ctx.state === 'suspended') {
        const resumePromise = this.ctx.resume();
        if (resumePromise && typeof resumePromise.catch === 'function') {
          resumePromise.catch(() => {});
        }
      }

      const t = this.ctx.currentTime + 0.003;
      switch (cue.type) {
        case 'flour_puff':
          this.sfxFlourPuff(t);
          break;
        case 'oil_drop':
          this.sfxOilDrop(t);
          break;
        case 'crisp_pull':
          this.sfxCrispPull(t, cue.perfect, Boolean(cue.overcooked));
          break;
        case 'crit_burst':
          this.sfxCritBurst(t);
          break;
        case 'burnt_trash':
          this.sfxBurntTrash(t);
          break;
        case 'season_shake':
          this.sfxSeasonShake(t, cue.seasoning);
          break;
        case 'burger_snap':
          this.sfxBurgerSnap(t);
          break;
        case 'sausage_grab':
          this.sfxSausageGrab(t);
          break;
        case 'drink_pour':
          this.sfxDrinkPour(t);
          break;
        case 'drink_ready':
          this.sfxDrinkReady(t);
          break;
        case 'serve_coin':
          this.sfxServeCoin(t, cue.combo, cue.isPerfectOrder);
          break;
        case 'customer_angry':
          this.sfxCustomerAngry(t);
          break;
        case 'pigeon_coo':
          this.sfxPigeonCoo(t);
          break;
        case 'pigeon_shoo':
          this.sfxPigeonShoo(t);
          break;
        case 'rascal_swap':
          this.sfxRascalSwap(t);
          break;
        case 'rascal_flick':
          this.sfxRascalFlick(t);
          break;
        case 'grudge_zap':
          this.sfxGrudgeZap(t);
          break;
        case 'heal_chime':
          this.sfxHealChime(t);
          break;
        case 'boss_intro':
          this.sfxBossIntro(t, cue.bossId);
          break;
        case 'boss_progress':
          this.sfxBossProgress(t);
          break;
        case 'boss_clear':
          this.sfxBossClear(t);
          break;
        case 'draft_pick':
          this.sfxDraftPick(t, cue.rarity);
          break;
        case 'draft_reroll':
          this.sfxDraftReroll(t);
          break;
        case 'event_alert':
          this.sfxEventAlert(t, cue.eventId);
          break;
        case 'fever_start':
          this.sfxFeverStart(t);
          break;
        case 'upgrade_buy':
          this.sfxUpgradeBuy(t);
          break;
        case 'night_end':
          this.sfxNightEnd(t, cue.rank);
          break;
        case 'ui_click':
          this.sfxUiClick(t);
          break;
        case 'error_buzz':
          this.sfxErrorBuzz(t);
          break;
        default: {
          const _exhaustive: never = cue;
          void _exhaustive;
          break;
        }
      }
    } catch {
      // Never surface unhandled audio errors in headless or constrained browsers.
    }
  }

  /**
   * Releases timers, object URLs, media elements, and Web Audio nodes cleanly.
   */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.stopBgmScheduler();
    this.stopCrackleTimer();
    this.customLoadToken += 1;
    this.teardownCustomAudio();
    this.hasActiveCustomBgm = false;
    this.customBgmLabel = '';

    try {
      this.sizzleSource?.stop();
      this.sizzleSource?.disconnect();
    } catch {
      // Ignore already-stopped nodes.
    }
    try {
      this.sizzleLfo?.stop();
      this.sizzleLfo?.disconnect();
    } catch {
      // Ignore already-stopped nodes.
    }
    try {
      this.rainSource?.stop();
      this.rainSource?.disconnect();
    } catch {
      // Ignore already-stopped nodes.
    }

    this.sizzleSource = null;
    this.sizzleFilter = null;
    this.sizzleGain = null;
    this.sizzleLfo = null;
    this.rainSource = null;
    this.rainGain = null;

    if (this.ctx) {
      const closingCtx = this.ctx;
      this.ctx = null;
      try {
        const closePromise = closingCtx.close();
        if (closePromise && typeof closePromise.catch === 'function') {
          closePromise.catch(() => {});
        }
      } catch {
        // Ignore close errors.
      }
    }

    this.masterGain = null;
    this.bgmBus = null;
    this.bgmLeadFilter = null;
    this.sfxBus = null;
    this.ambientBus = null;
    this.pulse25Wave = null;
    this.pulse125Wave = null;
    this.whiteNoiseBuffer = null;
    this.pinkNoiseBuffer = null;
    this.sizzleBuffer = null;
  }

  // ---------------------------------------------------------------------------
  // Audio Graph & Ambient Initialization
  // ---------------------------------------------------------------------------

  private initAudioGraph(): void {
    if (typeof window === 'undefined') return;

    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) return;

    try {
      const ctx = new AudioCtxCtor();
      this.ctx = ctx;

      // Soft dynamics compressor keeps dense combos + BGM + sizzle punchy without clipping
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-10, ctx.currentTime);
      compressor.knee.setValueAtTime(12, ctx.currentTime);
      compressor.ratio.setValueAtTime(4, ctx.currentTime);
      compressor.attack.setValueAtTime(0.004, ctx.currentTime);
      compressor.release.setValueAtTime(0.12, ctx.currentTime);
      compressor.connect(ctx.destination);

      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(this.muted ? 0 : MASTER_GAIN_LEVEL, ctx.currentTime);
      masterGain.connect(compressor);
      this.masterGain = masterGain;

      // BGM sub-bus (balanced so foley SFX always pop cleanly above the groove)
      const bgmBus = ctx.createGain();
      bgmBus.gain.setValueAtTime(0.42, ctx.currentTime);
      bgmBus.connect(masterGain);
      this.bgmBus = bgmBus;

      // Dedicated soft lowpass filter (~3.2kHz) for BGM lead/arps so chiptune stays warm & non-grating
      const leadFilter = ctx.createBiquadFilter();
      leadFilter.type = 'lowpass';
      leadFilter.frequency.setValueAtTime(3200, ctx.currentTime);
      leadFilter.Q.setValueAtTime(0.75, ctx.currentTime);
      leadFilter.connect(bgmBus);
      this.bgmLeadFilter = leadFilter;

      // SFX sub-bus
      const sfxBus = ctx.createGain();
      sfxBus.gain.setValueAtTime(0.95, ctx.currentTime);
      sfxBus.connect(masterGain);
      this.sfxBus = sfxBus;

      // Continuous ambient sub-bus
      const ambientBus = ctx.createGain();
      ambientBus.gain.setValueAtTime(0.92, ctx.currentTime);
      ambientBus.connect(masterGain);
      this.ambientBus = ambientBus;

      // Authentic 16-bit duty-cycle pulse waves
      this.pulse25Wave = this.createPulseWave(ctx, 0.25);
      this.pulse125Wave = this.createPulseWave(ctx, 0.125);

      // Shared noise buffers
      this.whiteNoiseBuffer = this.buildWhiteNoiseBuffer(ctx, 2.0);
      this.pinkNoiseBuffer = this.buildPinkNoiseBuffer(ctx, 4.0);
      this.sizzleBuffer = this.buildSizzleNoiseBuffer(ctx, 3.5);

      // Build continuous sizzling oil & rain drizzle layers
      this.initAmbientLayers(ctx);
      this.applyAmbientAndMixTargets(true);
    } catch {
      this.ctx = null;
    }
  }

  private createPulseWave(ctx: AudioContext, duty: number): PeriodicWave | null {
    try {
      const harmonics = 24;
      const real = new Float32Array(harmonics + 1);
      const imag = new Float32Array(harmonics + 1);
      for (let n = 1; n <= harmonics; n++) {
        real[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty);
      }
      return ctx.createPeriodicWave(real, imag);
    } catch {
      return null;
    }
  }

  private buildWhiteNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private buildPinkNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;

    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
      data[i] = clamp(pink, -1, 1);
    }

    this.crossfadeLoopSeam(data, Math.floor(ctx.sampleRate * 0.15));
    return buffer;
  }

  private buildSizzleNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    // Warm pink+white blend plus organic high-frequency frying micro-crackles
    let prev = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      prev = prev * 0.62 + white * 0.38;
      data[i] = (prev * 0.65 + white * 0.35) * 0.52;
    }

    // Bake sparse oil bubble crackle spikes directly into the loop bed
    const popCount = Math.floor(durationSec * 22);
    for (let p = 0; p < popCount; p++) {
      const start = Math.floor(Math.random() * Math.max(1, length - 220));
      const popLen = Math.floor(ctx.sampleRate * (0.0018 + Math.random() * 0.0032));
      const amp = 0.25 + Math.random() * 0.45;
      for (let j = 0; j < popLen && start + j < length; j++) {
        const decay = Math.exp((-j / popLen) * 5.2);
        const burst = (Math.random() * 2 - 1) * amp * decay;
        data[start + j] = clamp(data[start + j] + burst, -1, 1);
      }
    }

    this.crossfadeLoopSeam(data, Math.floor(ctx.sampleRate * 0.12));
    return buffer;
  }

  private crossfadeLoopSeam(data: Float32Array, fadeSamples: number): void {
    const count = Math.min(fadeSamples, Math.floor(data.length / 4));
    if (count <= 1) return;
    for (let i = 0; i < count; i++) {
      const ratio = i / count;
      const tailIndex = data.length - count + i;
      data[tailIndex] = data[tailIndex] * (1 - ratio) + data[i] * ratio;
    }
  }

  private initAmbientLayers(ctx: AudioContext): void {
    if (!this.ambientBus || !this.sizzleBuffer || !this.pinkNoiseBuffer) return;

    try {
      // 1. Continuous Sizzling Oil Loop
      const sizzleSource = ctx.createBufferSource();
      sizzleSource.buffer = this.sizzleBuffer;
      sizzleSource.loop = true;

      const sizzleFilter = ctx.createBiquadFilter();
      sizzleFilter.type = 'bandpass';
      sizzleFilter.frequency.setValueAtTime(2350, ctx.currentTime);
      sizzleFilter.Q.setValueAtTime(0.75, ctx.currentTime);

      // Gentle slow LFO breathes life into the oil sizzle texture
      const sizzleLfo = ctx.createOscillator();
      sizzleLfo.type = 'sine';
      sizzleLfo.frequency.setValueAtTime(0.65, ctx.currentTime);
      const sizzleLfoDepth = ctx.createGain();
      sizzleLfoDepth.gain.setValueAtTime(260, ctx.currentTime);
      sizzleLfo.connect(sizzleLfoDepth);
      sizzleLfoDepth.connect(sizzleFilter.frequency);

      // Crisp high-frequency sheen mixed gently in parallel
      const sizzleHi = ctx.createBiquadFilter();
      sizzleHi.type = 'highpass';
      sizzleHi.frequency.setValueAtTime(4800, ctx.currentTime);
      const sizzleHiMix = ctx.createGain();
      sizzleHiMix.gain.setValueAtTime(0.26, ctx.currentTime);

      const sizzleGain = ctx.createGain();
      sizzleGain.gain.setValueAtTime(0, ctx.currentTime);

      sizzleSource.connect(sizzleFilter);
      sizzleFilter.connect(sizzleGain);
      sizzleSource.connect(sizzleHi);
      sizzleHi.connect(sizzleHiMix);
      sizzleHiMix.connect(sizzleGain);
      sizzleGain.connect(this.ambientBus);

      sizzleSource.start();
      sizzleLfo.start();

      this.sizzleSource = sizzleSource;
      this.sizzleFilter = sizzleFilter;
      this.sizzleGain = sizzleGain;
      this.sizzleLfo = sizzleLfo;

      // 2. Continuous Rain Drizzle Ambience
      const rainSource = ctx.createBufferSource();
      rainSource.buffer = this.pinkNoiseBuffer;
      rainSource.loop = true;

      const rainHp = ctx.createBiquadFilter();
      rainHp.type = 'highpass';
      rainHp.frequency.setValueAtTime(190, ctx.currentTime);

      const rainLp = ctx.createBiquadFilter();
      rainLp.type = 'lowpass';
      rainLp.frequency.setValueAtTime(1350, ctx.currentTime);
      rainLp.Q.setValueAtTime(0.55, ctx.currentTime);

      // Subtle rain-on-awning shimmer branch
      const rainAwning = ctx.createBiquadFilter();
      rainAwning.type = 'bandpass';
      rainAwning.frequency.setValueAtTime(3400, ctx.currentTime);
      rainAwning.Q.setValueAtTime(1.1, ctx.currentTime);
      const rainAwningMix = ctx.createGain();
      rainAwningMix.gain.setValueAtTime(0.16, ctx.currentTime);

      const rainGain = ctx.createGain();
      rainGain.gain.setValueAtTime(0, ctx.currentTime);

      rainSource.connect(rainHp);
      rainHp.connect(rainLp);
      rainLp.connect(rainGain);

      rainSource.connect(rainAwning);
      rainAwning.connect(rainAwningMix);
      rainAwningMix.connect(rainGain);

      rainGain.connect(this.ambientBus);
      rainSource.start();

      this.rainSource = rainSource;
      this.rainGain = rainGain;
    } catch {
      // Ambient loops are optional enhancement; ignore failures cleanly.
    }
  }

  private onContextRunning(): void {
    this.applyAmbientAndMixTargets(true);
    this.syncSchedulers();
  }

  private applyAmbientAndMixTargets(force: boolean): void {
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const active = this.bgmState.playing && !this.muted;

    // Oil sizzle smoothly scales with activeFryers (0 -> silent, 1..3+ -> appetizing sizzle)
    const fryers = this.bgmState.activeFryers;
    const sizzleTarget = active && fryers > 0 ? Math.min(0.24, 0.095 + (fryers - 1) * 0.055) : 0;
    const sizzleFreq = 2150 + Math.min(4, fryers) * 240;

    if (this.sizzleGain && (force || Math.abs(sizzleTarget - this.lastSizzleTarget) > 0.002)) {
      this.lastSizzleTarget = sizzleTarget;
      try {
        this.sizzleGain.gain.setTargetAtTime(sizzleTarget, now, 0.16);
      } catch {
        // Safe ignore.
      }
    }

    if (this.sizzleFilter && (force || Math.abs(sizzleFreq - this.lastSizzleFreq) > 10)) {
      this.lastSizzleFreq = sizzleFreq;
      try {
        this.sizzleFilter.frequency.setTargetAtTime(sizzleFreq, now, 0.22);
      } catch {
        // Safe ignore.
      }
    }

    // Rain drizzle tracks rainIntensity smoothly
    const rainTarget = active && this.bgmState.rainIntensity > 0.005 ? this.bgmState.rainIntensity * 0.17 : 0;
    if (this.rainGain && (force || Math.abs(rainTarget - this.lastRainTarget) > 0.002)) {
      this.lastRainTarget = rainTarget;
      try {
        this.rainGain.gain.setTargetAtTime(rainTarget, now, 0.25);
      } catch {
        // Safe ignore.
      }
    }

    // Subtle BGM energy lift during BOSS / FEVER / RUSH while keeping lead tamed around 3.2kHz
    const bgmGainTarget = this.bgmState.boss
      ? this.bgmState.fever
        ? 0.47
        : 0.45
      : this.bgmState.fever
        ? 0.47
        : this.bgmState.rush
          ? 0.44
          : 0.41;
    if (this.bgmBus && (force || Math.abs(bgmGainTarget - this.lastBgmGainTarget) > 0.005)) {
      this.lastBgmGainTarget = bgmGainTarget;
      try {
        this.bgmBus.gain.setTargetAtTime(bgmGainTarget, now, 0.15);
      } catch {
        // Safe ignore.
      }
    }

    const leadFilterFreq = this.bgmState.boss
      ? this.bgmState.fever
        ? 3350
        : 3200
      : this.bgmState.fever
        ? 3650
        : 3200;
    if (this.bgmLeadFilter && (force || Math.abs(leadFilterFreq - this.lastLeadFilterFreq) > 15)) {
      this.lastLeadFilterFreq = leadFilterFreq;
      try {
        this.bgmLeadFilter.frequency.setTargetAtTime(leadFilterFreq, now, 0.2);
      } catch {
        // Safe ignore.
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Lookahead Procedural 16-bit BGM Scheduler + Dynamic Oil Crackles
  // ---------------------------------------------------------------------------

  private syncSchedulers(): void {
    const shouldRunProceduralBgm =
      !this.disposed &&
      !this.muted &&
      this.bgmState.playing &&
      !this.hasActiveCustomBgm &&
      this.ctx !== null;

    if (shouldRunProceduralBgm) {
      this.startBgmScheduler();
    } else {
      this.stopBgmScheduler();
    }

    const shouldRunCrackles =
      !this.disposed &&
      !this.muted &&
      this.bgmState.playing &&
      this.bgmState.activeFryers > 0 &&
      this.ctx !== null;

    if (shouldRunCrackles) {
      this.startCrackleTimer();
    } else {
      this.stopCrackleTimer();
    }
  }

  private startBgmScheduler(): void {
    if (this.bgmTimerId !== null || !this.ctx) return;

    this.nextStepTime = this.ctx.currentTime + 0.05;
    this.bgmTimerId = setInterval(() => {
      this.tickBgmScheduler();
    }, SCHEDULER_INTERVAL_MS);
  }

  private stopBgmScheduler(): void {
    if (this.bgmTimerId !== null) {
      clearInterval(this.bgmTimerId);
      this.bgmTimerId = null;
    }
  }

  private tickBgmScheduler(): void {
    if (this.disposed || this.muted || !this.bgmState.playing || this.hasActiveCustomBgm) {
      this.stopBgmScheduler();
      return;
    }
    if (!this.ctx || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    // Recover cleanly after background-tab throttling without firing catch-up note bursts
    if (this.nextStepTime < now - 0.2) {
      this.nextStepTime = now + 0.04;
    }

    const bpm = this.bgmState.boss
      ? 150
      : this.bgmState.fever || this.bgmState.rush
        ? 144
        : 128;
    const stepDur = 60 / bpm / 4; // 16th-note duration

    let safetyGuard = 0;
    while (this.nextStepTime < now + LOOKAHEAD_SEC && safetyGuard < 16) {
      this.scheduleBgmStep(this.currentStep, this.nextStepTime, stepDur);
      this.nextStepTime += stepDur;
      this.currentStep = (this.currentStep + 1) % TOTAL_STEPS;
      safetyGuard += 1;
    }
  }

  private scheduleBgmStep(step: number, time: number, stepDur: number): void {
    if (!this.ctx || !this.bgmBus || !this.bgmLeadFilter) return;

    if (this.bgmState.boss) {
      this.scheduleBossBgmStep(step, time, stepDur);
      return;
    }

    const bar = Math.floor(step / STEPS_PER_BAR);
    const barStep = step % STEPS_PER_BAR;

    // 1. Lead melody (25% pulse wave with subtle vibrato through warm 3.2kHz lowpass)
    const leadNote = LEAD_MELODY[step];
    if (leadNote) {
      const noteDur = Math.max(stepDur * 0.65, leadNote.len * stepDur * 0.9);
      this.scheduleLeadNote(leadNote.midi, time, noteDur, (leadNote.vel ?? 1) * 0.105);
    }

    // 2. Warm bouncy triangle walking bassline
    const bassSlot = BASS_STEP_OFFSETS.indexOf(barStep);
    if (bassSlot !== -1) {
      const bassMidi = BAR_BASS_NOTES[bar][bassSlot];
      const bassDur = barStep === 14 ? stepDur * 1.65 : stepDur * 1.85;
      this.scheduleBassNote(bassMidi, time, bassDur, 0.22);
    }

    // 3. Fever harmony pulse arpeggio (sparkling quiet 16th chords during FEVER mode!)
    if (this.bgmState.fever) {
      const chordDef = BAR_CHORDS[bar];
      const chord = barStep >= 8 && chordDef.second ? chordDef.second : chordDef.first;
      const arpIndex = FEVER_ARP_PATTERN[barStep];
      const arpMidi = chord[arpIndex % chord.length];
      this.scheduleArpNote(arpMidi, time, stepDur * 0.78, 0.048);
    } else if (this.bgmState.rush && (barStep === 0 || barStep === 6 || barStep === 10)) {
      // Light rhythmic chord pulse during delivery rush
      const chordDef = BAR_CHORDS[bar];
      const chord = barStep >= 8 && chordDef.second ? chordDef.second : chordDef.first;
      this.scheduleArpNote(chord[1], time, stepDur * 0.72, 0.03);
      this.scheduleArpNote(chord[2], time, stepDur * 0.72, 0.028);
    }

    // 4. Percussion: pitched triangle kick, snappy noise snare, crisp filtered hi-hats
    const highEnergy = this.bgmState.fever || this.bgmState.rush;

    // Kick
    const isKick = highEnergy
      ? barStep === 0 || barStep === 4 || barStep === 8 || barStep === 12 || (bar % 2 === 1 && barStep === 14)
      : barStep === 0 || barStep === 6 || barStep === 8 || (bar % 2 === 1 && barStep === 14);
    if (isKick) {
      this.scheduleKick(time, highEnergy ? 0.25 : 0.21);
    }

    // Snare
    const isSnare = barStep === 4 || barStep === 12;
    const isGhostSnare = (bar === 3 || bar === 7) && barStep === 15;
    if (isSnare) {
      this.scheduleSnare(time, 0.145);
    } else if (isGhostSnare) {
      this.scheduleSnare(time, 0.075);
    }

    // Hi-hat
    if (barStep % 2 === 0) {
      const openHat = barStep === 14 && bar % 2 === 0;
      this.scheduleHiHat(time, openHat, openHat ? 0.068 : 0.048);
    } else if (highEnergy && (barStep === 3 || barStep === 7 || barStep === 11 || barStep === 15)) {
      this.scheduleHiHat(time, false, 0.028);
    }
  }

  private scheduleBossBgmStep(step: number, time: number, stepDur: number): void {
    const bar = Math.floor(step / STEPS_PER_BAR);
    const barStep = step % STEPS_PER_BAR;

    // 1. Heroic & urgent minor-pentatonic chiptune lead riff (lowpass-tamed around 3.2kHz)
    const leadNote = BOSS_LEAD_MELODY[step];
    if (leadNote) {
      const noteDur = Math.max(stepDur * 0.65, leadNote.len * stepDur * 0.88);
      this.scheduleLeadNote(leadNote.midi, time, noteDur, (leadNote.vel ?? 1) * 0.105);
    }

    // 2. Driving octave pulse bassline (root on beat, +12 octave on offbeat 8th + 16th gallop pickups)
    const bassRoots = BOSS_BAR_BASS_ROOTS[bar];
    const rootMidi = barStep >= 8 ? bassRoots.second : bassRoots.first;
    if (barStep % 2 === 0) {
      const isOctaveUp = barStep % 4 === 2;
      const bassMidi = isOctaveUp ? rootMidi + 12 : rootMidi;
      const bassDur = stepDur * 1.5;
      this.scheduleBossBassNote(bassMidi, time, bassDur, isOctaveUp ? 0.195 : 0.215);
    } else if (barStep === 15 || (bar % 2 === 1 && barStep === 7)) {
      this.scheduleBossBassNote(rootMidi, time, stepDur * 0.9, 0.17);
    }

    // 3. Urgent 16-bit pulse arpeggio (8th-note drive normally, full 16th sparkle in FEVER)
    const chordDef = BOSS_BAR_CHORDS[bar];
    const chord = barStep >= 8 && chordDef.second ? chordDef.second : chordDef.first;
    if (this.bgmState.fever) {
      const arpIndex = BOSS_ARP_PATTERN[barStep];
      this.scheduleArpNote(chord[arpIndex % chord.length], time, stepDur * 0.76, 0.044);
    } else if (barStep % 2 === 0) {
      const arpIndex = BOSS_ARP_PATTERN[barStep];
      this.scheduleArpNote(chord[arpIndex % chord.length], time, stepDur * 0.85, 0.032);
    }

    // 4. Driving 150 BPM Boss battle percussion
    const isKick =
      barStep === 0 ||
      barStep === 4 ||
      barStep === 6 ||
      barStep === 8 ||
      barStep === 10 ||
      barStep === 12 ||
      ((bar === 3 || bar === 7) && barStep === 14);
    if (isKick) {
      this.scheduleKick(time, 0.25);
    }

    const isSnare = barStep === 4 || barStep === 12;
    const isBossFill =
      (bar === 3 && barStep === 15) ||
      (bar === 7 && (barStep === 14 || barStep === 15));
    if (isSnare) {
      this.scheduleSnare(time, 0.155);
    } else if (isBossFill) {
      this.scheduleSnare(time, barStep === 15 ? 0.135 : 0.105);
    }

    if (barStep % 2 === 0) {
      const openHat = barStep === 14;
      this.scheduleHiHat(time, openHat, openHat ? 0.068 : 0.05);
    } else if (barStep === 3 || barStep === 7 || barStep === 11 || barStep === 15) {
      this.scheduleHiHat(time, false, 0.028);
    }
  }

  private scheduleLeadNote(midi: number, time: number, dur: number, peakGain: number): void {
    if (!this.ctx || !this.bgmLeadFilter) return;
    try {
      const osc = this.ctx.createOscillator();
      if (this.pulse25Wave) {
        osc.setPeriodicWave(this.pulse25Wave);
      } else {
        osc.type = 'square';
      }
      const freq = midiToFreq(midi);
      osc.frequency.setValueAtTime(freq, time);

      // Subtle delayed 16-bit vibrato on longer notes
      let lfo: OscillatorNode | null = null;
      if (dur >= 0.24) {
        lfo = this.ctx.createOscillator();
        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(5.6, time);
        const lfoGain = this.ctx.createGain();
        lfoGain.gain.setValueAtTime(0, time);
        lfoGain.gain.linearRampToValueAtTime(11, time + 0.09);
        lfo.connect(lfoGain);
        lfoGain.connect(osc.detune);
        lfo.start(time);
        lfo.stop(time + dur + 0.03);
      }

      const env = this.ctx.createGain();
      const attackEnd = time + Math.min(0.012, dur * 0.2);
      const decayEnd = time + Math.min(0.08, dur * 0.55);
      const releaseEnd = time + dur;

      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(peakGain, attackEnd);
      env.gain.exponentialRampToValueAtTime(Math.max(0.0001, peakGain * 0.72), decayEnd);
      env.gain.setValueAtTime(Math.max(0.0001, peakGain * 0.68), Math.max(decayEnd, releaseEnd - 0.028));
      env.gain.exponentialRampToValueAtTime(0.0001, releaseEnd + 0.015);

      osc.connect(env);
      env.connect(this.bgmLeadFilter);
      osc.start(time);
      osc.stop(releaseEnd + 0.02);
    } catch {
      // Safe fallback.
    }
  }

  private scheduleBassNote(midi: number, time: number, dur: number, peakGain: number): void {
    if (!this.ctx || !this.bgmBus) return;
    try {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(midiToFreq(midi), time);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(980, time);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(peakGain, time + 0.009);
      env.gain.exponentialRampToValueAtTime(Math.max(0.0001, peakGain * 0.52), time + dur * 0.65);
      env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

      osc.connect(filter);
      filter.connect(env);
      env.connect(this.bgmBus);

      osc.start(time);
      osc.stop(time + dur + 0.015);
    } catch {
      // Safe fallback.
    }
  }

  private scheduleBossBassNote(midi: number, time: number, dur: number, peakGain: number): void {
    if (!this.ctx || !this.bgmBus) return;
    try {
      const freq = midiToFreq(midi);

      // Punchy 25% pulse wave with tight lowpass sweep for classic 16-bit boss bass drive
      const pulse = this.ctx.createOscillator();
      if (this.pulse25Wave) {
        pulse.setPeriodicWave(this.pulse25Wave);
      } else {
        pulse.type = 'square';
      }
      pulse.frequency.setValueAtTime(freq, time);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1450, time);
      filter.frequency.exponentialRampToValueAtTime(520, time + dur);
      filter.Q.setValueAtTime(1.15, time);

      const pulseEnv = this.ctx.createGain();
      pulseEnv.gain.setValueAtTime(0.0001, time);
      pulseEnv.gain.linearRampToValueAtTime(peakGain * 0.62, time + 0.006);
      pulseEnv.gain.exponentialRampToValueAtTime(Math.max(0.0001, peakGain * 0.36), time + dur * 0.55);
      pulseEnv.gain.exponentialRampToValueAtTime(0.0001, time + dur);

      pulse.connect(filter);
      filter.connect(pulseEnv);
      pulseEnv.connect(this.bgmBus);

      pulse.start(time);
      pulse.stop(time + dur + 0.015);

      // Warm triangle foundation for clean sub-octave body
      const sub = this.ctx.createOscillator();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(freq, time);

      const subEnv = this.ctx.createGain();
      subEnv.gain.setValueAtTime(0.0001, time);
      subEnv.gain.linearRampToValueAtTime(peakGain * 0.72, time + 0.006);
      subEnv.gain.exponentialRampToValueAtTime(0.0001, time + dur);

      sub.connect(subEnv);
      subEnv.connect(this.bgmBus);
      sub.start(time);
      sub.stop(time + dur + 0.015);
    } catch {
      // Safe fallback.
    }
  }

  private scheduleArpNote(midi: number, time: number, dur: number, peakGain: number): void {
    if (!this.ctx || !this.bgmLeadFilter) return;
    try {
      const osc = this.ctx.createOscillator();
      if (this.pulse125Wave) {
        osc.setPeriodicWave(this.pulse125Wave);
      } else {
        osc.type = 'square';
      }
      osc.frequency.setValueAtTime(midiToFreq(midi), time);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(peakGain, time + 0.005);
      env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

      osc.connect(env);
      env.connect(this.bgmLeadFilter);
      osc.start(time);
      osc.stop(time + dur + 0.01);
    } catch {
      // Safe fallback.
    }
  }

  private scheduleKick(time: number, peakGain: number): void {
    if (!this.ctx || !this.bgmBus) return;
    try {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(148, time);
      osc.frequency.exponentialRampToValueAtTime(42, time + 0.075);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(peakGain, time + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, time + 0.115);

      osc.connect(env);
      env.connect(this.bgmBus);
      osc.start(time);
      osc.stop(time + 0.125);
    } catch {
      // Safe fallback.
    }
  }

  private scheduleSnare(time: number, peakGain: number): void {
    if (!this.ctx || !this.bgmBus || !this.whiteNoiseBuffer) return;
    try {
      // Crisp filtered noise snap
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.whiteNoiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2100, time);
      filter.Q.setValueAtTime(0.8, time);

      const noiseEnv = this.ctx.createGain();
      noiseEnv.gain.setValueAtTime(0.0001, time);
      noiseEnv.gain.linearRampToValueAtTime(peakGain, time + 0.003);
      noiseEnv.gain.exponentialRampToValueAtTime(0.0001, time + 0.095);

      noise.connect(filter);
      filter.connect(noiseEnv);
      noiseEnv.connect(this.bgmBus);
      noise.start(time, Math.random() * 1.4, 0.11);

      // Tight retro pitched body
      const body = this.ctx.createOscillator();
      body.type = 'triangle';
      body.frequency.setValueAtTime(215, time);
      body.frequency.exponentialRampToValueAtTime(125, time + 0.045);

      const bodyEnv = this.ctx.createGain();
      bodyEnv.gain.setValueAtTime(0.0001, time);
      bodyEnv.gain.linearRampToValueAtTime(peakGain * 0.55, time + 0.003);
      bodyEnv.gain.exponentialRampToValueAtTime(0.0001, time + 0.052);

      body.connect(bodyEnv);
      bodyEnv.connect(this.bgmBus);
      body.start(time);
      body.stop(time + 0.06);
    } catch {
      // Safe fallback.
    }
  }

  private scheduleHiHat(time: number, open: boolean, peakGain: number): void {
    if (!this.ctx || !this.bgmBus || !this.whiteNoiseBuffer) return;
    try {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.whiteNoiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(7400, time);

      const dur = open ? 0.078 : 0.026;
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(peakGain, time + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

      noise.connect(filter);
      filter.connect(env);
      env.connect(this.bgmBus);
      noise.start(time, Math.random() * 1.5, dur + 0.01);
    } catch {
      // Safe fallback.
    }
  }

  private startCrackleTimer(): void {
    if (this.crackleTimerId !== null) return;
    this.crackleTimerId = setInterval(() => {
      this.spawnRandomOilCrackle();
    }, 180);
  }

  private stopCrackleTimer(): void {
    if (this.crackleTimerId !== null) {
      clearInterval(this.crackleTimerId);
      this.crackleTimerId = null;
    }
  }

  private spawnRandomOilCrackle(): void {
    if (
      this.disposed ||
      this.muted ||
      !this.bgmState.playing ||
      this.bgmState.activeFryers <= 0 ||
      !this.ctx ||
      this.ctx.state !== 'running' ||
      !this.ambientBus ||
      !this.whiteNoiseBuffer
    ) {
      return;
    }

    // Probability scales gently with active fryers (1..3+)
    const prob = Math.min(0.82, 0.28 + this.bgmState.activeFryers * 0.16);
    if (Math.random() > prob) return;

    try {
      const t = this.ctx.currentTime + Math.random() * 0.09;
      const dur = 0.007 + Math.random() * 0.009;
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.whiteNoiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(4200 + Math.random() * 3400, t);
      filter.Q.setValueAtTime(2.6, t);

      const amp = (0.03 + Math.random() * 0.042) * Math.min(1.5, 0.75 + this.bgmState.activeFryers * 0.25);
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(amp, t + 0.0015);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      noise.connect(filter);
      filter.connect(env);
      env.connect(this.ambientBus);
      noise.start(t, Math.random() * 1.6, dur + 0.008);
    } catch {
      // Safe ignore.
    }
  }

  // ---------------------------------------------------------------------------
  // Custom BGM (<audio>) Loading & Fallback Control
  // ---------------------------------------------------------------------------

  private loadCustomAudioSource(src: string, label: string, isObjectUrl: boolean): Promise<boolean> {
    if (typeof Audio === 'undefined') {
      return Promise.resolve(false);
    }

    const token = ++this.customLoadToken;

    return new Promise<boolean>((resolve) => {
      let settled = false;
      let audio: HTMLAudioElement;
      try {
        audio = new Audio();
      } catch {
        resolve(false);
        return;
      }

      audio.loop = true;
      audio.preload = 'auto';
      audio.muted = this.muted;
      audio.volume = this.muted ? 0 : CUSTOM_BGM_VOLUME;

      let timeoutId: ReturnType<typeof setTimeout> | null = null;

      const cleanupListeners = (): void => {
        audio.removeEventListener('canplay', handleSuccess);
        audio.removeEventListener('loadeddata', handleSuccess);
        audio.removeEventListener('error', handleFailure);
        if (timeoutId !== null) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
      };

      const discardElement = (): void => {
        try {
          audio.pause();
          audio.removeAttribute('src');
          audio.load();
        } catch {
          // Ignore teardown errors.
        }
      };

      const handleSuccess = (): void => {
        if (settled) return;
        settled = true;
        cleanupListeners();

        if (this.disposed || token !== this.customLoadToken) {
          discardElement();
          resolve(false);
          return;
        }

        // Replace any previously active custom audio cleanly
        this.teardownCustomAudio();

        const runtimeErrorHandler = (): void => {
          if (this.customAudio === audio && !this.disposed) {
            this.clearCustomBgm();
          }
        };
        audio.addEventListener('error', runtimeErrorHandler);

        this.customAudio = audio;
        this.customAudioErrorHandler = runtimeErrorHandler;
        this.customObjectUrl = isObjectUrl ? src : null;
        this.customBgmLabel = label;
        this.hasActiveCustomBgm = true;

        this.syncSchedulers();
        this.syncCustomBgmPlayback();
        resolve(true);
      };

      const handleFailure = (): void => {
        if (settled) return;
        settled = true;
        cleanupListeners();
        discardElement();

        // Gracefully fall back to procedural 16-bit BGM when the latest custom load fails
        if (!this.disposed && token === this.customLoadToken) {
          this.teardownCustomAudio();
          this.customBgmLabel = '';
          this.hasActiveCustomBgm = false;
          this.syncSchedulers();
        }
        resolve(false);
      };

      audio.addEventListener('canplay', handleSuccess);
      audio.addEventListener('loadeddata', handleSuccess);
      audio.addEventListener('error', handleFailure);

      timeoutId = setTimeout(handleFailure, CUSTOM_BGM_TIMEOUT_MS);

      try {
        audio.src = src;
        audio.load();
      } catch {
        handleFailure();
      }
    });
  }

  private teardownCustomAudio(): void {
    if (this.customAudio) {
      const audio = this.customAudio;
      if (this.customAudioErrorHandler) {
        audio.removeEventListener('error', this.customAudioErrorHandler);
        this.customAudioErrorHandler = null;
      }
      try {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      } catch {
        // Ignore teardown issues in headless environments.
      }
      this.customAudio = null;
    }

    if (this.customObjectUrl) {
      const oldUrl = this.customObjectUrl;
      this.customObjectUrl = null;
      try {
        if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(oldUrl);
        }
      } catch {
        // Ignore revoke errors.
      }
    }
  }

  private syncCustomBgmPlayback(): void {
    if (!this.customAudio || !this.hasActiveCustomBgm || this.disposed) return;

    try {
      this.customAudio.muted = this.muted;
      this.customAudio.volume = this.muted ? 0 : CUSTOM_BGM_VOLUME;

      if (this.bgmState.playing && !this.muted) {
        if (this.customAudio.paused) {
          const playPromise = this.customAudio.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {
              // Autoplay blocked until next gesture; unlock() will resume cleanly.
            });
          }
        }
      } else if (!this.customAudio.paused) {
        this.customAudio.pause();
      }
    } catch {
      // Ignore media playback errors gracefully.
    }
  }

  // ---------------------------------------------------------------------------
  // SFX Low-Level Building Blocks
  // ---------------------------------------------------------------------------

  private playTone(opts: {
    time: number;
    dur: number;
    freqStart: number;
    freqEnd?: number;
    type?: OscillatorType | 'pulse25' | 'pulse125';
    gain: number;
    attack?: number;
    filterType?: BiquadFilterType;
    filterFreqStart?: number;
    filterFreqEnd?: number;
    filterQ?: number;
  }): void {
    if (!this.ctx || !this.sfxBus) return;
    const {
      time,
      dur,
      freqStart,
      freqEnd,
      type = 'triangle',
      gain,
      attack = 0.005,
      filterType,
      filterFreqStart,
      filterFreqEnd,
      filterQ = 1,
    } = opts;

    const osc = this.ctx.createOscillator();
    if (type === 'pulse25' && this.pulse25Wave) {
      osc.setPeriodicWave(this.pulse25Wave);
    } else if (type === 'pulse125' && this.pulse125Wave) {
      osc.setPeriodicWave(this.pulse125Wave);
    } else if (type === 'pulse25' || type === 'pulse125') {
      osc.type = 'square';
    } else {
      osc.type = type;
    }

    const safeStart = Math.max(25, freqStart);
    osc.frequency.setValueAtTime(safeStart, time);
    if (freqEnd !== undefined && Math.abs(freqEnd - safeStart) > 0.1) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(25, freqEnd), time + dur);
    }

    const env = this.ctx.createGain();
    const safeAttack = Math.min(attack, dur * 0.45);
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(Math.max(0.0002, gain), time + safeAttack);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    if (filterType && filterFreqStart !== undefined) {
      const filter = this.ctx.createBiquadFilter();
      filter.type = filterType;
      filter.Q.setValueAtTime(filterQ, time);
      filter.frequency.setValueAtTime(Math.max(40, filterFreqStart), time);
      if (filterFreqEnd !== undefined && Math.abs(filterFreqEnd - filterFreqStart) > 1) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(40, filterFreqEnd), time + dur);
      }
      osc.connect(filter);
      filter.connect(env);
    } else {
      osc.connect(env);
    }

    env.connect(this.sfxBus);
    osc.start(time);
    osc.stop(time + dur + 0.015);
  }

  private playNoiseBurst(opts: {
    time: number;
    dur: number;
    gain: number;
    filterType: BiquadFilterType;
    freqStart: number;
    freqEnd?: number;
    q?: number;
    attack?: number;
    pink?: boolean;
  }): void {
    if (!this.ctx || !this.sfxBus) return;
    const buffer = opts.pink ? this.pinkNoiseBuffer : this.whiteNoiseBuffer;
    if (!buffer) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = opts.filterType;
    filter.Q.setValueAtTime(opts.q ?? 1, opts.time);
    filter.frequency.setValueAtTime(Math.max(40, opts.freqStart), opts.time);
    if (opts.freqEnd !== undefined && Math.abs(opts.freqEnd - opts.freqStart) > 1) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.freqEnd), opts.time + opts.dur);
    }

    const env = this.ctx.createGain();
    const atk = Math.min(opts.attack ?? 0.004, opts.dur * 0.4);
    env.gain.setValueAtTime(0.0001, opts.time);
    env.gain.linearRampToValueAtTime(Math.max(0.0002, opts.gain), opts.time + atk);
    env.gain.exponentialRampToValueAtTime(0.0001, opts.time + opts.dur);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.sfxBus);

    const maxOffset = Math.max(0, buffer.duration - opts.dur - 0.05);
    src.start(opts.time, Math.random() * maxOffset, opts.dur + 0.02);
  }

  // ---------------------------------------------------------------------------
  // 19 Crisp Tactile Foley & Arcade SFX Implementations
  // ---------------------------------------------------------------------------

  private sfxFlourPuff(t: number): void {
    // Soft flour cloud puff ("pffft") + gentle breading pat
    this.playNoiseBurst({
      time: t,
      dur: 0.135,
      gain: 0.25,
      filterType: 'bandpass',
      freqStart: 1650,
      freqEnd: 720,
      q: 1.05,
      attack: 0.012,
      pink: true,
    });
    this.playTone({
      time: t,
      dur: 0.055,
      freqStart: 190,
      freqEnd: 92,
      type: 'triangle',
      gain: 0.1,
      attack: 0.004,
    });
  }

  private sfxOilDrop(t: number): void {
    // Juicy ploop pitch drop + hot fryer burst ("tssshh!")
    this.playTone({
      time: t,
      dur: 0.072,
      freqStart: 520,
      freqEnd: 145,
      type: 'sine',
      gain: 0.24,
      attack: 0.003,
    });
    this.playTone({
      time: t + 0.058,
      dur: 0.042,
      freqStart: 170,
      freqEnd: 275,
      type: 'sine',
      gain: 0.11,
      attack: 0.004,
    });
    this.playNoiseBurst({
      time: t + 0.032,
      dur: 0.36,
      gain: 0.31,
      filterType: 'bandpass',
      freqStart: 3100,
      freqEnd: 1750,
      q: 0.85,
      attack: 0.018,
    });
    // 3 quick crisp crackle pops riding the hot splash
    for (let i = 0; i < 3; i++) {
      this.playNoiseBurst({
        time: t + 0.07 + i * 0.055,
        dur: 0.016,
        gain: 0.14 - i * 0.025,
        filterType: 'highpass',
        freqStart: 5000 + i * 700,
        attack: 0.002,
      });
    }
  }

  private sfxCrispPull(t: number, perfect: boolean, overcooked: boolean): void {
    if (overcooked) {
      // Duller thud crunch for slightly overcooked pull
      this.playNoiseBurst({
        time: t,
        dur: 0.11,
        gain: 0.24,
        filterType: 'bandpass',
        freqStart: 980,
        freqEnd: 620,
        q: 1.25,
      });
      this.playTone({
        time: t,
        dur: 0.11,
        freqStart: 175,
        freqEnd: 82,
        type: 'triangle',
        gain: 0.22,
      });
      this.playTone({
        time: t + 0.035,
        dur: 0.09,
        freqStart: 311,
        freqEnd: 277,
        type: 'triangle',
        gain: 0.09,
      });
      return;
    }

    if (perfect) {
      // Super satisfying double-crunch ("咔嚓!")
      this.playNoiseBurst({
        time: t,
        dur: 0.058,
        gain: 0.34,
        filterType: 'bandpass',
        freqStart: 2850,
        freqEnd: 1950,
        q: 1.35,
        attack: 0.002,
      });
      this.playNoiseBurst({
        time: t,
        dur: 0.04,
        gain: 0.18,
        filterType: 'highpass',
        freqStart: 5200,
        attack: 0.002,
      });
      this.playNoiseBurst({
        time: t + 0.064,
        dur: 0.078,
        gain: 0.38,
        filterType: 'bandpass',
        freqStart: 3700,
        freqEnd: 2300,
        q: 1.2,
        attack: 0.002,
      });

      // Bright ascending major-9th chime sparkle (C6 - E6 - G6 - B6 - D7)
      const sparkleNotes = [84, 88, 91, 95, 98];
      sparkleNotes.forEach((midi, i) => {
        const noteTime = t + 0.055 + i * 0.034;
        const freq = midiToFreq(midi);
        this.playTone({
          time: noteTime,
          dur: 0.22 + i * 0.025,
          freqStart: freq,
          type: 'triangle',
          gain: 0.17 - i * 0.012,
          attack: 0.003,
        });
        this.playTone({
          time: noteTime,
          dur: 0.14,
          freqStart: freq,
          type: 'pulse125',
          gain: 0.055,
          attack: 0.003,
          filterType: 'lowpass',
          filterFreqStart: 4200,
        });
      });
      return;
    }

    // Crisp single crunch ("咔!") + warm 2-note chime
    this.playNoiseBurst({
      time: t,
      dur: 0.072,
      gain: 0.31,
      filterType: 'bandpass',
      freqStart: 2650,
      freqEnd: 1800,
      q: 1.3,
      attack: 0.002,
    });
    this.playTone({
      time: t + 0.025,
      dur: 0.13,
      freqStart: midiToFreq(79), // G5
      type: 'triangle',
      gain: 0.17,
    });
    this.playTone({
      time: t + 0.075,
      dur: 0.17,
      freqStart: midiToFreq(84), // C6
      type: 'triangle',
      gain: 0.19,
    });
  }

  private sfxBurntTrash(t: number): void {
    // Trash thump
    this.playTone({
      time: t,
      dur: 0.115,
      freqStart: 155,
      freqEnd: 52,
      type: 'triangle',
      gain: 0.28,
      attack: 0.003,
    });
    this.playNoiseBurst({
      time: t,
      dur: 0.095,
      gain: 0.21,
      filterType: 'lowpass',
      freqStart: 640,
      freqEnd: 260,
    });

    // Sad descending chromatic square groan (Eb4 -> D4 -> Db4 bend down)
    const groan = [
      { offset: 0.05, dur: 0.095, start: 311.1, end: 306 },
      { offset: 0.15, dur: 0.095, start: 293.7, end: 289 },
      { offset: 0.25, dur: 0.21, start: 277.2, end: 232 },
    ];
    for (const note of groan) {
      this.playTone({
        time: t + note.offset,
        dur: note.dur,
        freqStart: note.start,
        freqEnd: note.end,
        type: 'square',
        gain: 0.13,
        attack: 0.008,
        filterType: 'lowpass',
        filterFreqStart: 1350,
        filterFreqEnd: 720,
      });
    }
  }

  private sfxSeasonShake(t: number, seasoning: SeasoningKind): void {
    // Rapid 3-tap high-pass shaker rattle ("沙沙沙!")
    const profile: Record<SeasoningKind, { hp: number; bp: number; accent: number }> = {
      salt_pepper: { hp: 5100, bp: 6400, accent: 0 },
      cumin: { hp: 4300, bp: 5400, accent: 0 },
      plum_powder: { hp: 5600, bp: 7000, accent: 1480 },
      devil_chili: { hp: 6500, bp: 8200, accent: 1820 },
    };
    const cfg = profile[seasoning];

    for (let i = 0; i < 3; i++) {
      const tapTime = t + i * 0.054;
      const tapGain = i === 1 ? 0.26 : 0.21;
      this.playNoiseBurst({
        time: tapTime,
        dur: 0.042,
        gain: tapGain,
        filterType: 'highpass',
        freqStart: cfg.hp + i * 240,
        attack: 0.002,
      });
      this.playNoiseBurst({
        time: tapTime,
        dur: 0.036,
        gain: tapGain * 0.72,
        filterType: 'bandpass',
        freqStart: cfg.bp + i * 320,
        q: 1.8,
        attack: 0.002,
      });
    }

    if (seasoning === 'devil_chili') {
      // Extra spicy sizzling sting for devil chili
      this.playTone({
        time: t + 0.04,
        dur: 0.085,
        freqStart: 1320,
        freqEnd: 2040,
        type: 'pulse125',
        gain: 0.08,
        filterType: 'bandpass',
        filterFreqStart: 2600,
      });
    } else if (cfg.accent > 0) {
      // Sweet tiny sparkle for plum powder
      this.playTone({
        time: t + 0.09,
        dur: 0.09,
        freqStart: cfg.accent,
        freqEnd: cfg.accent * 1.12,
        type: 'sine',
        gain: 0.075,
      });
    }
  }

  private sfxBurgerSnap(t: number): void {
    // Bouncy squash-pop two-tone synth ("boop-bop!")
    this.playTone({
      time: t,
      dur: 0.07,
      freqStart: 255,
      freqEnd: 430,
      type: 'triangle',
      gain: 0.25,
      attack: 0.004,
    });
    this.playTone({
      time: t + 0.068,
      dur: 0.095,
      freqStart: 420,
      freqEnd: 650,
      type: 'triangle',
      gain: 0.26,
      attack: 0.004,
    });
    this.playTone({
      time: t + 0.068,
      dur: 0.07,
      freqStart: 840,
      freqEnd: 1120,
      type: 'sine',
      gain: 0.09,
      attack: 0.004,
    });
    // Crisp paper wrapper snap
    this.playNoiseBurst({
      time: t + 0.065,
      dur: 0.028,
      gain: 0.13,
      filterType: 'bandpass',
      freqStart: 3200,
      q: 1.2,
    });
  }

  private sfxSausageGrab(t: number): void {
    // Quick sizzling pop chime
    this.playNoiseBurst({
      time: t,
      dur: 0.085,
      gain: 0.17,
      filterType: 'bandpass',
      freqStart: 3300,
      freqEnd: 2100,
      q: 1.1,
    });
    this.playTone({
      time: t,
      dur: 0.055,
      freqStart: 340,
      freqEnd: 690,
      type: 'sine',
      gain: 0.19,
    });
    this.playTone({
      time: t + 0.042,
      dur: 0.13,
      freqStart: midiToFreq(81), // A5
      type: 'triangle',
      gain: 0.17,
    });
    this.playTone({
      time: t + 0.085,
      dur: 0.16,
      freqStart: midiToFreq(88), // E6
      type: 'triangle',
      gain: 0.18,
    });
  }

  private sfxDrinkPour(t: number): void {
    // Bubbling pitched sweeps + liquid stream + crystalline ice-cube clink
    const bubbles = [
      { off: 0.0, f0: 310, f1: 560 },
      { off: 0.05, f0: 380, f1: 680 },
      { off: 0.1, f0: 450, f1: 790 },
      { off: 0.15, f0: 520, f1: 910 },
    ];
    for (const b of bubbles) {
      this.playTone({
        time: t + b.off,
        dur: 0.056,
        freqStart: b.f0,
        freqEnd: b.f1,
        type: 'sine',
        gain: 0.14,
        attack: 0.005,
      });
    }

    this.playNoiseBurst({
      time: t,
      dur: 0.24,
      gain: 0.11,
      filterType: 'bandpass',
      freqStart: 1250,
      freqEnd: 2450,
      q: 1.4,
      attack: 0.015,
    });

    // Crystalline ice-cube clinks (high inharmonic bell partials)
    const clinks = [
      { off: 0.175, fA: 3120, fB: 4780, g: 0.12 },
      { off: 0.235, fA: 3680, fB: 5520, g: 0.1 },
    ];
    for (const c of clinks) {
      this.playTone({
        time: t + c.off,
        dur: 0.085,
        freqStart: c.fA,
        type: 'sine',
        gain: c.g,
        attack: 0.002,
      });
      this.playTone({
        time: t + c.off,
        dur: 0.06,
        freqStart: c.fB,
        type: 'sine',
        gain: c.g * 0.65,
        attack: 0.002,
      });
    }
  }

  private sfxDrinkReady(t: number): void {
    // Cheerful icy bell ding
    const f1 = midiToFreq(91); // G6
    const f2 = midiToFreq(96); // C7
    this.playTone({ time: t, dur: 0.19, freqStart: f1, type: 'sine', gain: 0.18, attack: 0.002 });
    this.playTone({ time: t, dur: 0.12, freqStart: f1 * 2, type: 'sine', gain: 0.07, attack: 0.002 });
    this.playTone({ time: t + 0.062, dur: 0.28, freqStart: f2, type: 'sine', gain: 0.2, attack: 0.002 });
    this.playTone({ time: t + 0.062, dur: 0.16, freqStart: f2 * 1.5, type: 'sine', gain: 0.065, attack: 0.002 });
  }

  private sfxServeCoin(t: number, combo: number, isPerfectOrder: boolean): void {
    // Ascending pentatonic combo scale: C5-D5-E5-G5-A5-C6-D6-E6-G6-A6-C7 (+D7)
    const idx = clamp(Math.floor(Math.max(1, combo)) - 1, 0, COMBO_PENTATONIC_MIDI.length - 1);
    const rootMidi = COMBO_PENTATONIC_MIDI[idx];
    const rootFreq = midiToFreq(rootMidi);
    const ring2Freq = midiToFreq(COMBO_PENTATONIC_MIDI[Math.min(idx + 2, COMBO_PENTATONIC_MIDI.length - 1)]);

    // Crisp metallic cash-register double-ring ("叮当!")
    // Ring 1 ("叮")
    this.playTone({
      time: t,
      dur: 0.12,
      freqStart: rootFreq,
      type: 'pulse25',
      gain: 0.14,
      attack: 0.002,
      filterType: 'lowpass',
      filterFreqStart: 4600,
    });
    this.playTone({
      time: t,
      dur: 0.15,
      freqStart: rootFreq,
      type: 'triangle',
      gain: 0.2,
      attack: 0.002,
    });
    this.playTone({
      time: t,
      dur: 0.095,
      freqStart: rootFreq * 2.756, // metallic bell overtone
      type: 'sine',
      gain: 0.065,
      attack: 0.001,
    });

    // Ring 2 ("当!")
    const t2 = t + 0.064;
    this.playTone({
      time: t2,
      dur: 0.26,
      freqStart: ring2Freq,
      type: 'triangle',
      gain: 0.22,
      attack: 0.002,
    });
    this.playTone({
      time: t2,
      dur: 0.19,
      freqStart: ring2Freq,
      type: 'pulse125',
      gain: 0.1,
      attack: 0.002,
      filterType: 'lowpass',
      filterFreqStart: 5000,
    });
    this.playTone({
      time: t2,
      dur: 0.15,
      freqStart: Math.min(7200, ring2Freq * 2.756),
      type: 'sine',
      gain: 0.075,
      attack: 0.001,
    });

    // Extra radiant chord shimmer on perfect order!
    if (isPerfectOrder) {
      const shimmerIntervals = [0, 4, 7, 12];
      shimmerIntervals.forEach((semi, i) => {
        const f = midiToFreq(Math.min(103, rootMidi + semi));
        this.playTone({
          time: t + 0.1 + i * 0.028,
          dur: 0.26,
          freqStart: f,
          type: 'sine',
          gain: 0.11 - i * 0.014,
          attack: 0.003,
        });
      });
    }
  }

  private sfxCustomerAngry(t: number): void {
    // Humorous retro 2-note descending brass/sawtooth grumble
    this.playTone({
      time: t,
      dur: 0.13,
      freqStart: 233.1, // Bb3
      freqEnd: 215,
      type: 'sawtooth',
      gain: 0.17,
      attack: 0.008,
      filterType: 'lowpass',
      filterFreqStart: 1200,
      filterFreqEnd: 520,
      filterQ: 2.2,
    });
    this.playTone({
      time: t + 0.145,
      dur: 0.24,
      freqStart: 196, // G3
      freqEnd: 158,
      type: 'sawtooth',
      gain: 0.19,
      attack: 0.008,
      filterType: 'lowpass',
      filterFreqStart: 1050,
      filterFreqEnd: 360,
      filterQ: 2.5,
    });
  }

  private sfxPigeonCoo(t: number): void {
    // Cute warbling FM coo ("咕咕~")
    if (!this.ctx || !this.sfxBus) return;

    const syllables = [
      { off: 0.0, dur: 0.135, fStart: 490, fPeak: 585, fEnd: 515 },
      { off: 0.165, dur: 0.195, fStart: 505, fPeak: 615, fEnd: 480 },
    ];

    for (const s of syllables) {
      const start = t + s.off;
      const carrier = this.ctx.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(s.fStart, start);
      carrier.frequency.linearRampToValueAtTime(s.fPeak, start + s.dur * 0.45);
      carrier.frequency.linearRampToValueAtTime(s.fEnd, start + s.dur);

      const mod = this.ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(28, start);
      const modGain = this.ctx.createGain();
      modGain.gain.setValueAtTime(42, start);
      mod.connect(modGain);
      modGain.connect(carrier.frequency);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(0.18, start + 0.025);
      env.gain.exponentialRampToValueAtTime(0.0001, start + s.dur);

      carrier.connect(env);
      env.connect(this.sfxBus);

      carrier.start(start);
      mod.start(start);
      carrier.stop(start + s.dur + 0.02);
      mod.stop(start + s.dur + 0.02);
    }
  }

  private sfxPigeonShoo(t: number): void {
    // Comic slap
    this.playNoiseBurst({
      time: t,
      dur: 0.045,
      gain: 0.27,
      filterType: 'bandpass',
      freqStart: 1900,
      freqEnd: 950,
      q: 1.1,
      attack: 0.002,
    });

    // Bouncy cartoon boing
    if (this.ctx && this.sfxBus) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, t);
      osc.frequency.exponentialRampToValueAtTime(560, t + 0.055);
      osc.frequency.exponentialRampToValueAtTime(340, t + 0.11);
      osc.frequency.exponentialRampToValueAtTime(640, t + 0.165);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.22, t + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);

      osc.connect(env);
      env.connect(this.sfxBus);
      osc.start(t);
      osc.stop(t + 0.19);
    }

    // Rapid upward wing-flap flutter
    for (let i = 0; i < 5; i++) {
      this.playNoiseBurst({
        time: t + 0.075 + i * 0.042,
        dur: 0.036,
        gain: 0.16 - i * 0.018,
        filterType: 'bandpass',
        freqStart: 920 + i * 380,
        freqEnd: 1250 + i * 420,
        q: 1.4,
        attack: 0.006,
      });
    }
  }

  private sfxEventAlert(t: number, eventId: RandomEventId): void {
    // Attention-grabbing arcade 3-note news sting tailored lightly by event mood
    let notes: readonly [number, number, number];
    switch (eventId) {
      case 'power_flicker':
      case 'patrol_uncle':
        notes = [79, 82, 86]; // Urgent G5 - Bb5 - D6
        break;
      case 'night_rain':
      case 'pigeon_thief':
        notes = [81, 84, 88]; // Brisk A5 - C6 - E6
        break;
      case 'delivery_rush':
      case 'vlogger_spotlight':
      default:
        notes = [79, 84, 88]; // Bright G5 - C6 - E6
        break;
    }

    const timings = [
      { off: 0.0, dur: 0.085 },
      { off: 0.095, dur: 0.085 },
      { off: 0.19, dur: 0.28 },
    ];
    notes.forEach((midi, i) => {
      const freq = midiToFreq(midi);
      const { off, dur } = timings[i];
      this.playTone({
        time: t + off,
        dur,
        freqStart: freq,
        type: 'pulse25',
        gain: 0.14,
        attack: 0.004,
        filterType: 'lowpass',
        filterFreqStart: 3600,
      });
      this.playTone({
        time: t + off,
        dur,
        freqStart: freq * 0.5,
        type: 'triangle',
        gain: 0.13,
        attack: 0.004,
      });
    });
  }

  private sfxFeverStart(t: number): void {
    // Exhilarating rapid 16-bit rising arpeggio fanfare!
    const arp = [72, 76, 79, 83, 84, 88, 91, 96]; // C5..C7 major-7 climb
    arp.forEach((midi, i) => {
      const noteTime = t + i * 0.04;
      const freq = midiToFreq(midi);
      this.playTone({
        time: noteTime,
        dur: 0.12 + (i === arp.length - 1 ? 0.32 : 0),
        freqStart: freq,
        type: 'pulse25',
        gain: 0.135,
        attack: 0.003,
        filterType: 'lowpass',
        filterFreqStart: 4200,
      });
      this.playTone({
        time: noteTime,
        dur: 0.11,
        freqStart: freq * 0.5,
        type: 'triangle',
        gain: 0.11,
      });
    });

    // Radiant landing chord + bright cymbal splash
    const chordTime = t + arp.length * 0.04;
    for (const midi of [84, 88, 91, 96]) {
      this.playTone({
        time: chordTime,
        dur: 0.42,
        freqStart: midiToFreq(midi),
        type: 'triangle',
        gain: 0.12,
        attack: 0.006,
      });
    }
    this.playNoiseBurst({
      time: chordTime,
      dur: 0.28,
      gain: 0.14,
      filterType: 'highpass',
      freqStart: 5800,
      attack: 0.004,
    });
  }

  private sfxUpgradeBuy(t: number): void {
    // Triumphant retro shop level-up arpeggio + twin coin sparkle
    const climb = [72, 76, 79, 84]; // C5 - E5 - G5 - C6
    climb.forEach((midi, i) => {
      const nt = t + i * 0.058;
      this.playTone({
        time: nt,
        dur: i === climb.length - 1 ? 0.24 : 0.11,
        freqStart: midiToFreq(midi),
        type: 'pulse25',
        gain: 0.14,
        attack: 0.004,
        filterType: 'lowpass',
        filterFreqStart: 3800,
      });
      this.playTone({
        time: nt,
        dur: 0.12,
        freqStart: midiToFreq(midi - 12),
        type: 'triangle',
        gain: 0.14,
      });
    });

    // Coin sparkle tail
    this.playTone({
      time: t + 0.24,
      dur: 0.14,
      freqStart: midiToFreq(91), // G6
      type: 'sine',
      gain: 0.15,
      attack: 0.002,
    });
    this.playTone({
      time: t + 0.305,
      dur: 0.25,
      freqStart: midiToFreq(96), // C7
      type: 'sine',
      gain: 0.17,
      attack: 0.002,
    });
  }

  private sfxNightEnd(t: number, rank: ShiftRank): void {
    if (rank === 'S' || rank === 'A') {
      // Grand celebratory 16-bit victory fanfare!
      const melody: ReadonlyArray<{ off: number; midi: number; dur: number }> = [
        { off: 0.0, midi: 72, dur: 0.1 }, // C5
        { off: 0.1, midi: 76, dur: 0.1 }, // E5
        { off: 0.2, midi: 79, dur: 0.1 }, // G5
        { off: 0.3, midi: 84, dur: 0.18 }, // C6
        { off: 0.48, midi: 83, dur: 0.1 }, // B5
        { off: 0.58, midi: 84, dur: 0.12 }, // C6
        { off: 0.72, midi: 88, dur: 0.45 }, // E6
      ];

      for (const n of melody) {
        this.playTone({
          time: t + n.off,
          dur: n.dur,
          freqStart: midiToFreq(n.midi),
          type: 'pulse25',
          gain: 0.145,
          attack: 0.005,
          filterType: 'lowpass',
          filterFreqStart: 3900,
        });
        this.playTone({
          time: t + n.off,
          dur: n.dur,
          freqStart: midiToFreq(n.midi - 12),
          type: 'triangle',
          gain: 0.12,
        });
      }

      // Grand Cmaj9 landing chord + warm bass
      const finalT = t + 0.72;
      const chord = rank === 'S' ? [72, 76, 79, 83, 86, 91] : [72, 76, 79, 84];
      for (const midi of chord) {
        this.playTone({
          time: finalT,
          dur: 0.62,
          freqStart: midiToFreq(midi),
          type: 'triangle',
          gain: 0.1,
          attack: 0.01,
        });
      }
      this.playTone({
        time: finalT,
        dur: 0.65,
        freqStart: midiToFreq(48), // C3
        type: 'triangle',
        gain: 0.22,
      });

      // Extra sparkling cascade for S rank
      if (rank === 'S') {
        [88, 91, 95, 98, 100].forEach((midi, i) => {
          this.playTone({
            time: finalT + 0.08 + i * 0.045,
            dur: 0.26,
            freqStart: midiToFreq(midi),
            type: 'sine',
            gain: 0.11,
            attack: 0.003,
          });
        });
      }
      return;
    }

    // Warm cozy night-stall closing cadence for B / C rank
    const cozyNotes: ReadonlyArray<{ off: number; midi: number; dur: number }> =
      rank === 'B'
        ? [
            { off: 0.0, midi: 79, dur: 0.12 }, // G5
            { off: 0.13, midi: 76, dur: 0.12 }, // E5
            { off: 0.26, midi: 74, dur: 0.12 }, // D5
            { off: 0.39, midi: 76, dur: 0.14 }, // E5
            { off: 0.54, midi: 79, dur: 0.16 }, // G5
            { off: 0.71, midi: 84, dur: 0.42 }, // C6
          ]
        : [
            { off: 0.0, midi: 76, dur: 0.15 }, // E5
            { off: 0.16, midi: 74, dur: 0.15 }, // D5
            { off: 0.32, midi: 72, dur: 0.18 }, // C5
            { off: 0.51, midi: 74, dur: 0.16 }, // D5
            { off: 0.68, midi: 72, dur: 0.42 }, // C5
          ];

    for (const n of cozyNotes) {
      this.playTone({
        time: t + n.off,
        dur: n.dur,
        freqStart: midiToFreq(n.midi),
        type: 'triangle',
        gain: 0.18,
        attack: 0.008,
      });
      this.playTone({
        time: t + n.off,
        dur: n.dur * 0.85,
        freqStart: midiToFreq(n.midi),
        type: 'pulse25',
        gain: 0.065,
        attack: 0.008,
        filterType: 'lowpass',
        filterFreqStart: 2400,
      });
    }

    // Soft warm final triad
    const endT = t + 0.68;
    for (const midi of [60, 64, 67]) {
      this.playTone({
        time: endT,
        dur: 0.48,
        freqStart: midiToFreq(midi),
        type: 'triangle',
        gain: 0.1,
        attack: 0.012,
      });
    }
  }

  private sfxUiClick(t: number): void {
    // Crisp 16-bit menu blip
    this.playTone({
      time: t,
      dur: 0.022,
      freqStart: 880,
      freqEnd: 1020,
      type: 'pulse25',
      gain: 0.13,
      attack: 0.002,
      filterType: 'lowpass',
      filterFreqStart: 3200,
    });
    this.playTone({
      time: t + 0.018,
      dur: 0.028,
      freqStart: 1320,
      type: 'triangle',
      gain: 0.11,
      attack: 0.002,
    });
  }

  private sfxErrorBuzz(t: number): void {
    // Short gentle low square buzz (never harsh)
    this.playTone({
      time: t,
      dur: 0.065,
      freqStart: 158,
      freqEnd: 146,
      type: 'square',
      gain: 0.14,
      attack: 0.005,
      filterType: 'lowpass',
      filterFreqStart: 620,
    });
    this.playTone({
      time: t + 0.075,
      dur: 0.085,
      freqStart: 134,
      freqEnd: 118,
      type: 'square',
      gain: 0.14,
      attack: 0.005,
      filterType: 'lowpass',
      filterFreqStart: 560,
    });
  }

  // ---------------------------------------------------------------------------
  // v2.0 Rogue-like & Boss Battle Foley / Arcade SFX Implementations
  // ---------------------------------------------------------------------------

  private sfxCritBurst(t: number): void {
    // Punchy crit impact pop + bright crisp snap
    this.playTone({
      time: t,
      dur: 0.065,
      freqStart: 320,
      freqEnd: 92,
      type: 'triangle',
      gain: 0.24,
      attack: 0.002,
    });
    this.playNoiseBurst({
      time: t,
      dur: 0.048,
      gain: 0.2,
      filterType: 'highpass',
      freqStart: 4200,
      attack: 0.002,
    });

    // Dazzling double-sparkle pass 1 (C6 - E6 - G6 - C7)
    const sparkleA = [84, 88, 91, 96];
    sparkleA.forEach((midi, i) => {
      const nt = t + 0.014 + i * 0.024;
      const freq = midiToFreq(midi);
      this.playTone({
        time: nt,
        dur: 0.15,
        freqStart: freq,
        type: 'pulse125',
        gain: 0.085,
        attack: 0.002,
        filterType: 'lowpass',
        filterFreqStart: 5400,
      });
      this.playTone({
        time: nt,
        dur: 0.2,
        freqStart: freq,
        type: 'sine',
        gain: 0.135,
        attack: 0.002,
      });
    });

    // Punchy coin burst chord (G5 - C6 - E6 - G6) with metallic bell overtone
    const chordTime = t + 0.072;
    const burstChord = [79, 84, 88, 91];
    burstChord.forEach((midi, i) => {
      const freq = midiToFreq(midi);
      this.playTone({
        time: chordTime,
        dur: 0.28,
        freqStart: freq,
        type: 'triangle',
        gain: 0.16 - i * 0.014,
        attack: 0.002,
      });
      this.playTone({
        time: chordTime,
        dur: 0.18,
        freqStart: freq,
        type: 'pulse25',
        gain: 0.08,
        attack: 0.002,
        filterType: 'lowpass',
        filterFreqStart: 4800,
      });
      this.playTone({
        time: chordTime,
        dur: 0.13,
        freqStart: Math.min(7600, freq * 2.756),
        type: 'sine',
        gain: 0.048,
        attack: 0.001,
      });
    });

    // Dazzling double-sparkle pass 2 (E6 - G6 - B6 - D7 - E7 high glitter echo)
    const sparkleB = [88, 91, 95, 98, 100];
    sparkleB.forEach((midi, i) => {
      const nt = t + 0.125 + i * 0.022;
      const freq = midiToFreq(midi);
      this.playTone({
        time: nt,
        dur: 0.22,
        freqStart: freq,
        type: 'sine',
        gain: 0.125 - i * 0.012,
        attack: 0.002,
      });
      this.playTone({
        time: nt,
        dur: 0.14,
        freqStart: freq * 0.5,
        type: 'triangle',
        gain: 0.06,
        attack: 0.003,
      });
    });
  }

  private sfxRascalSwap(t: number): void {
    // Cheeky fast upward-downward comic slide whistle ("咻~嘟!")
    if (!this.ctx || !this.sfxBus) return;

    // Phase 1: Upward comic whistle ("咻~")
    const upDur = 0.11;
    const upOsc = this.ctx.createOscillator();
    upOsc.type = 'sine';
    upOsc.frequency.setValueAtTime(520, t);
    upOsc.frequency.exponentialRampToValueAtTime(1720, t + upDur);

    const upHarm = this.ctx.createOscillator();
    upHarm.type = 'triangle';
    upHarm.frequency.setValueAtTime(1040, t);
    upHarm.frequency.exponentialRampToValueAtTime(3440, t + upDur);

    const upEnv = this.ctx.createGain();
    upEnv.gain.setValueAtTime(0.0001, t);
    upEnv.gain.linearRampToValueAtTime(0.22, t + 0.012);
    upEnv.gain.exponentialRampToValueAtTime(0.0001, t + upDur + 0.01);

    const upHarmGain = this.ctx.createGain();
    upHarmGain.gain.setValueAtTime(0.22, t);

    upOsc.connect(upEnv);
    upHarm.connect(upHarmGain);
    upHarmGain.connect(upEnv);
    upEnv.connect(this.sfxBus);

    upOsc.start(t);
    upHarm.start(t);
    upOsc.stop(t + upDur + 0.02);
    upHarm.stop(t + upDur + 0.02);

    // Subtle airy whistle breath
    this.playNoiseBurst({
      time: t,
      dur: upDur,
      gain: 0.06,
      filterType: 'bandpass',
      freqStart: 1500,
      freqEnd: 3600,
      q: 3.5,
      attack: 0.01,
    });

    // Phase 2: Cheeky fast downward drop + mischievous tail pop ("嘟!")
    const t2 = t + 0.128;
    const downDur = 0.145;
    const downOsc = this.ctx.createOscillator();
    downOsc.type = 'sine';
    downOsc.frequency.setValueAtTime(1580, t2);
    downOsc.frequency.exponentialRampToValueAtTime(420, t2 + 0.105);
    downOsc.frequency.exponentialRampToValueAtTime(515, t2 + downDur);

    const downEnv = this.ctx.createGain();
    downEnv.gain.setValueAtTime(0.0001, t2);
    downEnv.gain.linearRampToValueAtTime(0.23, t2 + 0.01);
    downEnv.gain.setValueAtTime(0.19, t2 + 0.1);
    downEnv.gain.exponentialRampToValueAtTime(0.0001, t2 + downDur + 0.015);

    downOsc.connect(downEnv);
    downEnv.connect(this.sfxBus);
    downOsc.start(t2);
    downOsc.stop(t2 + downDur + 0.025);

    this.playNoiseBurst({
      time: t2,
      dur: 0.1,
      gain: 0.055,
      filterType: 'bandpass',
      freqStart: 3200,
      freqEnd: 1200,
      q: 3.2,
      attack: 0.008,
    });
  }

  private sfxRascalFlick(t: number): void {
    // Crisp comic flick/bonk transient
    this.playNoiseBurst({
      time: t,
      dur: 0.036,
      gain: 0.25,
      filterType: 'bandpass',
      freqStart: 2200,
      freqEnd: 1050,
      q: 1.2,
      attack: 0.002,
    });
    this.playTone({
      time: t,
      dur: 0.032,
      freqStart: 360,
      freqEnd: 640,
      type: 'sine',
      gain: 0.19,
      attack: 0.002,
    });

    // Hilarious springy cartoon boing with decaying FM wobble
    if (this.ctx && this.sfxBus) {
      const boingT = t + 0.012;
      const boingDur = 0.24;

      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(195, boingT);
      osc.frequency.exponentialRampToValueAtTime(610, boingT + 0.048);
      osc.frequency.exponentialRampToValueAtTime(285, boingT + 0.095);
      osc.frequency.exponentialRampToValueAtTime(560, boingT + 0.145);
      osc.frequency.exponentialRampToValueAtTime(385, boingT + 0.195);
      osc.frequency.exponentialRampToValueAtTime(670, boingT + boingDur);

      const springLfo = this.ctx.createOscillator();
      springLfo.type = 'sine';
      springLfo.frequency.setValueAtTime(25, boingT);

      const springDepth = this.ctx.createGain();
      springDepth.gain.setValueAtTime(52, boingT);
      springDepth.gain.exponentialRampToValueAtTime(6, boingT + boingDur);

      springLfo.connect(springDepth);
      springDepth.connect(osc.frequency);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, boingT);
      env.gain.linearRampToValueAtTime(0.24, boingT + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, boingT + boingDur + 0.015);

      osc.connect(env);
      env.connect(this.sfxBus);

      osc.start(boingT);
      springLfo.start(boingT);
      osc.stop(boingT + boingDur + 0.025);
      springLfo.stop(boingT + boingDur + 0.025);
    }

    // Crisp bonus coin ding (B5 -> E6)
    const ding1 = t + 0.145;
    const ding2 = t + 0.205;
    const f1 = midiToFreq(83); // B5
    const f2 = midiToFreq(88); // E6

    this.playTone({ time: ding1, dur: 0.11, freqStart: f1, type: 'triangle', gain: 0.18, attack: 0.002 });
    this.playTone({
      time: ding1,
      dur: 0.09,
      freqStart: f1,
      type: 'pulse125',
      gain: 0.08,
      attack: 0.002,
      filterType: 'lowpass',
      filterFreqStart: 4800,
    });
    this.playTone({ time: ding2, dur: 0.24, freqStart: f2, type: 'triangle', gain: 0.21, attack: 0.002 });
    this.playTone({
      time: ding2,
      dur: 0.17,
      freqStart: f2,
      type: 'pulse125',
      gain: 0.095,
      attack: 0.002,
      filterType: 'lowpass',
      filterFreqStart: 5000,
    });
    this.playTone({
      time: ding2,
      dur: 0.14,
      freqStart: Math.min(7200, f2 * 2.756),
      type: 'sine',
      gain: 0.07,
      attack: 0.001,
    });
  }

  private sfxGrudgeZap(t: number): void {
    // Ominous gritty short sawtooth + static zap for Boss 2 grudge contagion
    if (this.ctx && this.sfxBus) {
      const zapDur = 0.185;
      const carrier = this.ctx.createOscillator();
      carrier.type = 'sawtooth';
      carrier.frequency.setValueAtTime(311, t); // Eb4
      carrier.frequency.exponentialRampToValueAtTime(105, t + zapDur);

      // Harsh rapid square FM buzz for gritty electrical edge
      const mod = this.ctx.createOscillator();
      mod.type = 'square';
      mod.frequency.setValueAtTime(58, t);
      const modGain = this.ctx.createGain();
      modGain.gain.setValueAtTime(56, t);
      modGain.gain.exponentialRampToValueAtTime(14, t + zapDur);
      mod.connect(modGain);
      modGain.connect(carrier.frequency);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.setValueAtTime(2.8, t);
      filter.frequency.setValueAtTime(2300, t);
      filter.frequency.exponentialRampToValueAtTime(620, t + zapDur);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.2, t + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, t + zapDur);

      carrier.connect(filter);
      filter.connect(env);
      env.connect(this.sfxBus);

      carrier.start(t);
      mod.start(t);
      carrier.stop(t + zapDur + 0.02);
      mod.stop(t + zapDur + 0.02);
    }

    // Dissonant tritone sawtooth sting
    this.playTone({
      time: t + 0.015,
      dur: 0.145,
      freqStart: 440,
      freqEnd: 148,
      type: 'sawtooth',
      gain: 0.115,
      attack: 0.004,
      filterType: 'lowpass',
      filterFreqStart: 1900,
      filterFreqEnd: 540,
      filterQ: 2.2,
    });

    // Sharp electric noise static bursts
    this.playNoiseBurst({
      time: t + 0.004,
      dur: 0.068,
      gain: 0.25,
      filterType: 'bandpass',
      freqStart: 3900,
      freqEnd: 1700,
      q: 2.0,
      attack: 0.002,
    });
    this.playNoiseBurst({
      time: t + 0.068,
      dur: 0.055,
      gain: 0.18,
      filterType: 'highpass',
      freqStart: 4500,
      attack: 0.002,
    });
  }

  private sfxHealChime(t: number): void {
    // Warm, uplifting crystalline major-7th ascending arpeggio chime (Cmaj7)
    const notes = [72, 76, 79, 83, 84, 88, 91]; // C5 - E5 - G5 - B5 - C6 - E6 - G6
    notes.forEach((midi, i) => {
      const nt = t + i * 0.044;
      const freq = midiToFreq(midi);
      this.playTone({
        time: nt,
        dur: 0.32 + i * 0.02,
        freqStart: freq,
        type: 'sine',
        gain: 0.15 - i * 0.006,
        attack: 0.006,
      });
      this.playTone({
        time: nt,
        dur: 0.18,
        freqStart: Math.min(8000, freq * 2),
        type: 'sine',
        gain: 0.044,
        attack: 0.004,
      });
      if (i < 4) {
        this.playTone({
          time: nt,
          dur: 0.26,
          freqStart: freq * 0.5,
          type: 'triangle',
          gain: 0.085,
          attack: 0.008,
        });
      }
    });

    // Warm soothing major-7th harmonic glow
    const padTime = t + 0.24;
    for (const midi of [76, 79, 83, 88]) {
      this.playTone({
        time: padTime,
        dur: 0.42,
        freqStart: midiToFreq(midi),
        type: 'sine',
        gain: 0.075,
        attack: 0.02,
      });
    }
  }

  private sfxBossIntro(t: number, bossId: BossId): void {
    // Dramatic 16-bit arcade Boss warning siren + heavy power-chord hit
    const profile: Record<BossId, { rootMidi: number; sirenLo: number; sirenHi: number }> = {
      college_horde: { rootMidi: 45, sirenLo: 520, sirenHi: 860 }, // A2
      overtime_workers: { rootMidi: 43, sirenLo: 440, sirenHi: 740 }, // G2
      rascal_frenzy: { rootMidi: 47, sirenLo: 580, sirenHi: 980 }, // B2
    };
    const cfg = profile[bossId] ?? profile.college_horde;

    // Phase 1: Two urgent rising-falling 16-bit arcade warning siren pulses
    if (this.ctx && this.sfxBus) {
      for (let i = 0; i < 2; i++) {
        const sTime = t + i * 0.27;
        const sDur = 0.235;

        const saw = this.ctx.createOscillator();
        saw.type = 'sawtooth';
        saw.frequency.setValueAtTime(cfg.sirenLo, sTime);
        saw.frequency.exponentialRampToValueAtTime(cfg.sirenHi, sTime + 0.135);
        saw.frequency.exponentialRampToValueAtTime(cfg.sirenLo * 1.12, sTime + sDur);

        const pulse = this.ctx.createOscillator();
        if (this.pulse25Wave) {
          pulse.setPeriodicWave(this.pulse25Wave);
        } else {
          pulse.type = 'square';
        }
        pulse.frequency.setValueAtTime(cfg.sirenLo * 0.5, sTime);
        pulse.frequency.exponentialRampToValueAtTime(cfg.sirenHi * 0.5, sTime + 0.135);
        pulse.frequency.exponentialRampToValueAtTime(cfg.sirenLo * 0.56, sTime + sDur);

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(2500, sTime);
        filter.Q.setValueAtTime(1.6, sTime);

        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0001, sTime);
        env.gain.linearRampToValueAtTime(0.155, sTime + 0.018);
        env.gain.setValueAtTime(0.14, sTime + sDur - 0.04);
        env.gain.exponentialRampToValueAtTime(0.0001, sTime + sDur);

        saw.connect(filter);
        pulse.connect(filter);
        filter.connect(env);
        env.connect(this.sfxBus);

        saw.start(sTime);
        pulse.start(sTime);
        saw.stop(sTime + sDur + 0.02);
        pulse.stop(sTime + sDur + 0.02);
      }
    }

    // Phase 2: Heavy 16-bit Boss power-chord impact hit!
    const hitT = t + 0.58;
    this.playTone({
      time: hitT,
      dur: 0.28,
      freqStart: 140,
      freqEnd: 38,
      type: 'triangle',
      gain: 0.34,
      attack: 0.003,
    });
    this.playNoiseBurst({
      time: hitT,
      dur: 0.22,
      gain: 0.24,
      filterType: 'lowpass',
      freqStart: 1500,
      freqEnd: 300,
      attack: 0.003,
    });

    const powerChordIntervals = [0, 7, 12, 19, 24];
    powerChordIntervals.forEach((semi, idx) => {
      const freq = midiToFreq(cfg.rootMidi + semi);
      this.playTone({
        time: hitT,
        dur: 0.56,
        freqStart: freq,
        type: idx % 2 === 0 ? 'sawtooth' : 'pulse25',
        gain: idx < 2 ? 0.13 : 0.095,
        attack: 0.006,
        filterType: 'lowpass',
        filterFreqStart: 3300,
        filterFreqEnd: 920,
        filterQ: 1.2,
      });
    });
  }

  private sfxBossProgress(t: number): void {
    // Punchy satisfying arcade gauge-strike chime
    this.playTone({
      time: t,
      dur: 0.065,
      freqStart: 235,
      freqEnd: 92,
      type: 'triangle',
      gain: 0.22,
      attack: 0.002,
    });
    this.playNoiseBurst({
      time: t,
      dur: 0.024,
      gain: 0.14,
      filterType: 'bandpass',
      freqStart: 3100,
      q: 1.3,
      attack: 0.002,
    });

    const strikeNotes = [81, 88, 93]; // A5 -> E6 -> A6 heroic fifth+octave strike
    strikeNotes.forEach((midi, i) => {
      const nt = t + i * 0.036;
      const freq = midiToFreq(midi);
      const isLast = i === strikeNotes.length - 1;
      this.playTone({
        time: nt,
        dur: isLast ? 0.22 : 0.095,
        freqStart: freq,
        type: 'pulse25',
        gain: isLast ? 0.135 : 0.115,
        attack: 0.002,
        filterType: 'lowpass',
        filterFreqStart: 4200,
      });
      this.playTone({
        time: nt,
        dur: isLast ? 0.24 : 0.1,
        freqStart: freq,
        type: 'triangle',
        gain: 0.16,
        attack: 0.002,
      });
      if (isLast) {
        this.playTone({
          time: nt,
          dur: 0.16,
          freqStart: Math.min(7600, freq * 2),
          type: 'sine',
          gain: 0.065,
          attack: 0.002,
        });
      }
    });
  }

  private sfxBossClear(t: number): void {
    // Triumphant 8-note retro Boss Defeated victory fanfare!
    const fanfare: ReadonlyArray<{ off: number; midi: number; dur: number; bass?: number }> = [
      { off: 0.0, midi: 79, dur: 0.09 }, // 1. G5
      { off: 0.095, midi: 84, dur: 0.09, bass: 48 }, // 2. C6 (C3 bass)
      { off: 0.19, midi: 88, dur: 0.09 }, // 3. E6
      { off: 0.285, midi: 91, dur: 0.18, bass: 55 }, // 4. G6 (G3 bass)
      { off: 0.47, midi: 88, dur: 0.09 }, // 5. E6
      { off: 0.565, midi: 89, dur: 0.09 }, // 6. F6
      { off: 0.66, midi: 91, dur: 0.13, bass: 55 }, // 7. G6 (G3 bass)
      { off: 0.8, midi: 96, dur: 0.58, bass: 48 }, // 8. C7 climax! (C3 bass)
    ];

    for (const n of fanfare) {
      const nt = t + n.off;
      this.playTone({
        time: nt,
        dur: n.dur,
        freqStart: midiToFreq(n.midi),
        type: 'pulse25',
        gain: 0.15,
        attack: 0.004,
        filterType: 'lowpass',
        filterFreqStart: 4100,
      });
      this.playTone({
        time: nt,
        dur: n.dur,
        freqStart: midiToFreq(n.midi - 12),
        type: 'triangle',
        gain: 0.14,
        attack: 0.004,
      });
      if (n.bass !== undefined) {
        this.playTone({
          time: nt,
          dur: Math.max(0.16, n.dur),
          freqStart: midiToFreq(n.bass),
          type: 'triangle',
          gain: 0.22,
          attack: 0.005,
        });
      }
    }

    // Grand final Cmaj9 landing chord + sparkling cymbal splash
    const climaxT = t + 0.8;
    for (const midi of [72, 76, 79, 83, 86, 91]) {
      this.playTone({
        time: climaxT,
        dur: 0.62,
        freqStart: midiToFreq(midi),
        type: 'triangle',
        gain: 0.1,
        attack: 0.008,
      });
    }
    this.playNoiseBurst({
      time: climaxT,
      dur: 0.34,
      gain: 0.15,
      filterType: 'highpass',
      freqStart: 5600,
      attack: 0.004,
    });
    // Celebratory top glitter cascade
    [91, 95, 96, 100].forEach((midi, i) => {
      this.playTone({
        time: climaxT + 0.07 + i * 0.042,
        dur: 0.26,
        freqStart: midiToFreq(midi),
        type: 'sine',
        gain: 0.11,
        attack: 0.003,
      });
    });
  }

  private sfxDraftPick(t: number, rarity: CardRarity): void {
    // Crisp tactile card-lock click transient common to all rarities
    this.playNoiseBurst({
      time: t,
      dur: 0.025,
      gain: 0.18,
      filterType: 'bandpass',
      freqStart: 2800,
      q: 1.5,
      attack: 0.002,
    });
    this.playTone({
      time: t,
      dur: 0.03,
      freqStart: 740,
      freqEnd: 1180,
      type: 'pulse25',
      gain: 0.11,
      attack: 0.002,
      filterType: 'lowpass',
      filterFreqStart: 3600,
    });

    if (rarity === 'cursed') {
      // Eerie dark-gold chord (ominous diminished / minor-major-7th shimmer)
      this.playTone({
        time: t + 0.02,
        dur: 0.56,
        freqStart: midiToFreq(50), // D3 deep sub-hum
        freqEnd: midiToFreq(49), // eerie slight detune sink
        type: 'triangle',
        gain: 0.22,
        attack: 0.015,
      });

      const darkGoldChord = [74, 77, 80, 85, 89]; // D5 - F5 - Ab5 - Db6 - F6
      darkGoldChord.forEach((midi, i) => {
        const nt = t + 0.028 + i * 0.036;
        const freq = midiToFreq(midi);
        this.playTone({
          time: nt,
          dur: 0.48,
          freqStart: freq,
          type: 'triangle',
          gain: 0.125,
          attack: 0.012,
        });
        this.playTone({
          time: nt,
          dur: 0.36,
          freqStart: freq,
          type: 'sawtooth',
          gain: 0.055,
          attack: 0.01,
          filterType: 'lowpass',
          filterFreqStart: 2300,
          filterFreqEnd: 880,
          filterQ: 2.2,
        });
      });

      // Haunting high glassy dark-gold shimmer bend
      this.playTone({
        time: t + 0.16,
        dur: 0.42,
        freqStart: midiToFreq(92), // Ab6
        freqEnd: midiToFreq(91.4),
        type: 'sine',
        gain: 0.095,
        attack: 0.012,
      });
      return;
    }

    if (rarity === 'legendary') {
      // Mystical bright card-lock chime + extra shimmering octave flourish!
      const baseLock = [72, 79, 83, 86, 88]; // C5 - G5 - B5 - D6 - E6
      baseLock.forEach((midi, i) => {
        const nt = t + 0.022 + i * 0.034;
        const freq = midiToFreq(midi);
        this.playTone({
          time: nt,
          dur: 0.34,
          freqStart: freq,
          type: 'triangle',
          gain: 0.16,
          attack: 0.004,
        });
        this.playTone({
          time: nt,
          dur: 0.22,
          freqStart: freq,
          type: 'pulse25',
          gain: 0.085,
          attack: 0.004,
          filterType: 'lowpass',
          filterFreqStart: 4400,
        });
      });

      // Extra shimmering octave flourish (G6 - B6 - C7 - E7 - G7)
      const flourish = [91, 95, 96, 100, 103];
      flourish.forEach((midi, i) => {
        const nt = t + 0.165 + i * 0.032;
        const freq = midiToFreq(midi);
        this.playTone({
          time: nt,
          dur: 0.36,
          freqStart: freq,
          type: 'sine',
          gain: 0.135 - i * 0.012,
          attack: 0.003,
        });
        this.playTone({
          time: nt,
          dur: 0.18,
          freqStart: freq * 0.5,
          type: 'pulse125',
          gain: 0.055,
          attack: 0.003,
          filterType: 'lowpass',
          filterFreqStart: 5000,
        });
      });

      // Airy golden sparkle shimmer
      this.playNoiseBurst({
        time: t + 0.16,
        dur: 0.26,
        gain: 0.09,
        filterType: 'highpass',
        freqStart: 6200,
        attack: 0.01,
      });
      return;
    }

    if (rarity === 'rare') {
      // Mystical radiant golden lock chime (C5 - E5 - G5 - B5 - E6 - G6)
      const rareNotes = [72, 76, 79, 83, 88, 91];
      rareNotes.forEach((midi, i) => {
        const nt = t + 0.022 + i * 0.036;
        const freq = midiToFreq(midi);
        this.playTone({
          time: nt,
          dur: 0.3,
          freqStart: freq,
          type: 'triangle',
          gain: 0.155,
          attack: 0.004,
        });
        this.playTone({
          time: nt,
          dur: 0.19,
          freqStart: freq,
          type: 'pulse125',
          gain: 0.065,
          attack: 0.004,
          filterType: 'lowpass',
          filterFreqStart: 4500,
        });
      });
      return;
    }

    // 'common': Clean mystical bright card-lock chime (G5 - C6 - E6 - G6)
    const commonNotes = [79, 84, 88, 91];
    commonNotes.forEach((midi, i) => {
      const nt = t + 0.02 + i * 0.038;
      const freq = midiToFreq(midi);
      this.playTone({
        time: nt,
        dur: 0.24,
        freqStart: freq,
        type: 'triangle',
        gain: 0.15,
        attack: 0.004,
      });
      this.playTone({
        time: nt,
        dur: 0.18,
        freqStart: freq,
        type: 'sine',
        gain: 0.1,
        attack: 0.003,
      });
    });
  }

  private sfxDraftReroll(t: number): void {
    // Crisp rapid 3-tick mechanical card-shuffle click
    for (let i = 0; i < 3; i++) {
      const tickT = t + i * 0.052;
      this.playNoiseBurst({
        time: tickT,
        dur: 0.022,
        gain: 0.22,
        filterType: 'bandpass',
        freqStart: 3400 + i * 520,
        q: 1.9,
        attack: 0.002,
      });
      this.playTone({
        time: tickT,
        dur: 0.018,
        freqStart: 620 + i * 190,
        freqEnd: 960 + i * 240,
        type: 'pulse25',
        gain: 0.13,
        attack: 0.002,
        filterType: 'lowpass',
        filterFreqStart: 3600,
      });
    }

    // Subtle crisp card-settle ping after the 3rd mechanical tick
    this.playTone({
      time: t + 0.158,
      dur: 0.06,
      freqStart: 1318.5, // E6
      type: 'sine',
      gain: 0.085,
      attack: 0.002,
    });
  }
}
