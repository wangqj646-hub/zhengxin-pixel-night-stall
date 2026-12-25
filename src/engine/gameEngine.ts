import {
  CUSTOMER_ARCHETYPES,
  FOODS,
  getDayConfig,
  HIDDEN_COMBOS,
  SEASONING_LIST,
  SEASONINGS,
  STORY_DAYS,
  UPGRADE_MAP,
  type DayConfig,
} from '../config/gameData';
import type {
  ActiveEventState,
  AudioCue,
  CustomerArchetypeId,
  CustomerEntity,
  DifficultyMode,
  DrinkSlot,
  FoodKind,
  FriedFoodKind,
  FryerQuality,
  FryerSlot,
  GameMode,
  GamePhase,
  HitboxAction,
  HudSnapshot,
  OrderRequirement,
  PigeonState,
  PlatedItem,
  RandomEventId,
  SausageRollerState,
  SaveData,
  SeasoningKind,
  ShiftRank,
  ShiftSummary,
  UpgradeId,
  VisualEffectEvent,
} from '../types/game';
import { cloneSaveData, loadSave, resetSave, saveGame } from './saveSystem';

export interface ServeReadiness {
  readyAll: boolean;
  readyPartial: boolean;
  matchCount: number;
}

export interface FryWindow {
  goodStart: number;
  perfectStart: number;
  perfectEnd: number;
  goodEnd: number;
  burnAt: number;
}

interface CustomerOrderMetrics {
  perfectItems: number;
  goodItems: number;
  overcookedItems: number;
  failedRequirePerfect: boolean;
  seasonedItems: number;
  seasoningBonusFlat: number;
}

interface ServeMatch {
  reqIdx: number;
  source: 'plating' | 'sausage' | 'plum_juice' | 'lemon_tea';
  platingIndex?: number;
}

interface ScheduledEvent {
  triggerAtElapsed: number;
  eventId: RandomEventId;
  fired: boolean;
}

const MAX_FRYERS = 3;
const MAX_PLATING = 4;
const MAX_CUSTOMERS = 3;
const MAX_FLOUR_STOCK = 6;
const MAX_SAUSAGES = 4;
const MAX_DRINK_READY = 2;
const SAUSAGE_BASE_COOK_SEC = 4.2;
const SAUSAGE_HELPER_COOK_SEC = 2.6;
const DRINK_POUR_SEC = 1.1;
const DRINK_HELPER_POUR_SEC = 0.9;
const BURNT_WASTE_PENALTY = 6;
const TRASH_WASTE_PENALTY = 4;
const PIGEON_STEAL_TIME = 3.8;
const PIGEON_HELPER_SHOO_TIME = 1.1;
const PIGEON_SHOO_BONUS = 15;
const MAX_SIM_STEP = 0.05;

const THERMO_BURN_SLOWDOWN = [1.0, 0.62, 0.42, 0.25] as const;
const NEON_TIP_BONUS = [1.0, 1.15, 1.3, 1.5] as const;
const NEON_PATIENCE_MULT = [1.0, 1.18, 1.28, 1.38] as const;

function fryerXNorm(index: number): number {
  return 0.28 + index * 0.1;
}

function platingXNorm(index: number): number {
  return 0.56 + index * 0.055;
}

function customerXNorm(slotIndex: number): number {
  return 0.22 + slotIndex * 0.28;
}

function qualityScore(q: 'good' | 'perfect' | 'overcooked'): number {
  if (q === 'perfect') return 3;
  if (q === 'good') return 2;
  return 1;
}

export class GameEngine {
  private save: SaveData;
  private rng: () => number;

  private phase: GamePhase = 'title';
  private mode: GameMode = 'story';
  private difficulty: DifficultyMode = 'normal';
  private day = 1;
  private dayConfig: DayConfig;

  private shiftDuration = 90;
  private timeRemaining = 90;
  private shiftElapsed = 0;

  private moneyAtShiftStart = 0;
  private shiftGrossIncome = 0;
  private shiftTipIncome = 0;
  private shiftEventBonus = 0;
  private wastePenalty = 0;
  private shiftEarnings = 0;
  private shiftRepDelta = 0;

  private combo = 0;
  private maxCombo = 0;
  private feverTimer = 0;
  private rainIntensity = 0.25;
  private baseRainIntensity = 0.15;
  private powerDim = 0;

  private flourStock = MAX_FLOUR_STOCK;
  private readonly maxFlourStock = MAX_FLOUR_STOCK;
  private helperFlourTimer = 0;

  private activeEvent: ActiveEventState | null = null;
  private scheduledEvents: ScheduledEvent[] = [];
  private pendingSpawns: Array<{
    delay: number;
    archetype?: CustomerArchetypeId;
    isRain?: boolean;
    isRushRider?: boolean;
    isPatrolUncle?: boolean;
  }> = [];

  private fryers: FryerSlot[] = [];
  private plating: PlatedItem[] = [];
  private selectedPlatingIndex = -1;
  private nextPlatedId = 1;

  private sausages: SausageRollerState = {
    unlocked: false,
    readyCount: 0,
    maxCount: MAX_SAUSAGES,
    cookProgress: 0,
  };

  private drinks: Record<'plum_juice' | 'lemon_tea', DrinkSlot> = {
    plum_juice: {
      kind: 'plum_juice',
      unlocked: false,
      fillProgress: 0,
      pouring: false,
      readyCount: 0,
      maxReady: MAX_DRINK_READY,
    },
    lemon_tea: {
      kind: 'lemon_tea',
      unlocked: false,
      fillProgress: 0,
      pouring: false,
      readyCount: 0,
      maxReady: MAX_DRINK_READY,
    },
  };

  private customers: Array<CustomerEntity | null> = [null, null, null];
  private nextCustomerId = 1;
  private nextSpawnTimer = 0.8;
  private customerMetrics = new Map<number, CustomerOrderMetrics>();
  private patrolCustomerIds = new Set<number>();
  private rushRiderIds = new Set<number>();

  private pigeon: PigeonState = {
    active: false,
    phase: 'swooping',
    timer: 0,
    maxStealTime: PIGEON_STEAL_TIME,
    xNorm: 0.86,
    yNorm: 0.3,
    targetPlatedId: null,
  };
  private pigeonExitTimer = 0;

  private helperAnimTimer = 0;
  private helperSpeech = '';

  private hitstopTimer = 0;
  private shakeTimer = 0;
  private shakeIntensity = 0;

  private serveCount = 0;
  private lostCount = 0;
  private perfectCount = 0;
  private rushWaveCounter = 0;

  private shiftNewAchievements: string[] = [];
  private lastSummary: ShiftSummary | null = null;

  private audioQueue: AudioCue[] = [];
  private fxQueue: VisualEffectEvent[] = [];

  constructor(initialSave?: SaveData, rng?: () => number) {
    this.save = initialSave ? cloneSaveData(initialSave) : loadSave();
    this.rng = rng ?? Math.random;
    this.difficulty = this.save.difficulty;
    this.day = this.save.day;
    this.dayConfig = getDayConfig(this.day, false, this.difficulty === 'hard');
    this.moneyAtShiftStart = this.save.money;
    this.initStationsFromUpgrades(false);
  }

  // ==================== Public Queries ====================

  getSnapshot(): HudSnapshot {
    this.refreshPlatingMatchedFlags();
    return {
      phase: this.phase,
      mode: this.mode,
      difficulty: this.difficulty,
      day: this.day,
      timeRemaining: this.timeRemaining,
      shiftDuration: this.shiftDuration,
      money: this.save.money,
      shiftEarnings: this.shiftEarnings,
      reputation: this.save.reputation,
      combo: this.combo,
      maxCombo: this.maxCombo,
      feverTimer: this.feverTimer,
      rainIntensity: this.rainIntensity,
      powerDim: this.powerDim,
      flourStock: this.flourStock,
      maxFlourStock: this.maxFlourStock,
      activeEvent: this.activeEvent ? { ...this.activeEvent } : null,
      fryers: this.fryers.map((f) => ({ ...f })),
      plating: this.plating.map((p) => ({ ...p })),
      selectedPlatingIndex: this.selectedPlatingIndex,
      sausages: { ...this.sausages },
      drinks: {
        plum_juice: { ...this.drinks.plum_juice },
        lemon_tea: { ...this.drinks.lemon_tea },
      },
      customers: this.customers.map((c) =>
        c
          ? {
              ...c,
              items: c.items.map((item) => ({ ...item })),
            }
          : null,
      ),
      pigeon: { ...this.pigeon },
      helperAnimTimer: this.helperAnimTimer,
      helperSpeech: this.helperSpeech,
      upgrades: { ...this.save.upgrades },
      hitstopTimer: this.hitstopTimer,
      shakeTimer: this.shakeTimer,
      shakeIntensity: this.shakeIntensity,
      serveCount: this.serveCount,
      lostCount: this.lostCount,
      perfectCount: this.perfectCount,
      rushWaveCounter: this.rushWaveCounter,
      tutorialHint: this.computeTutorialHint(),
    };
  }

  getSaveData(): SaveData {
    return cloneSaveData(this.save);
  }

  getLastSummary(): ShiftSummary | null {
    return this.lastSummary
      ? {
          ...this.lastSummary,
          newAchievements: [...this.lastSummary.newAchievements],
        }
      : null;
  }

  drainAudioCues(): AudioCue[] {
    if (this.audioQueue.length === 0) return [];
    const out = this.audioQueue;
    this.audioQueue = [];
    return out;
  }

  drainVisualEffects(): VisualEffectEvent[] {
    if (this.fxQueue.length === 0) return [];
    const out = this.fxQueue;
    this.fxQueue = [];
    return out;
  }

  getActiveFryingCount(): number {
    let count = 0;
    for (const slot of this.fryers) {
      if (slot.unlocked && slot.food !== null) {
        count += 1;
      }
    }
    return count;
  }

  getFryWindow(): FryWindow {
    const lv = Math.max(0, Math.min(3, this.save.upgrades.thermo_basket));
    return {
      goodStart: Number((0.54 - lv * 0.02).toFixed(4)),
      perfectStart: Number((0.63 - lv * 0.02).toFixed(4)),
      perfectEnd: Number((0.77 + lv * 0.02).toFixed(4)),
      goodEnd: Number((0.86 + lv * 0.02).toFixed(4)),
      burnAt: 1.0,
    };
  }

  canServeCustomer(slotIndex: number): ServeReadiness {
    if (slotIndex < 0 || slotIndex >= this.customers.length) {
      return { readyAll: false, readyPartial: false, matchCount: 0 };
    }
    const customer = this.customers[slotIndex];
    if (!customer || customer.leaving || customer.satisfied) {
      return { readyAll: false, readyPartial: false, matchCount: 0 };
    }
    const unfulfilledCount = customer.items.filter((i) => !i.fulfilled).length;
    if (unfulfilledCount === 0) {
      return { readyAll: false, readyPartial: false, matchCount: 0 };
    }
    const matches = this.findServeMatches(customer);
    const matchCount = matches.length;
    return {
      readyAll: matchCount === unfulfilledCount,
      readyPartial: matchCount > 0 && matchCount < unfulfilledCount,
      matchCount,
    };
  }

  // ==================== Lifecycle & Navigation ====================

  startShift(options?: { day?: number; mode?: GameMode; difficulty?: DifficultyMode }): void {
    this.mode = options?.mode ?? this.mode;
    this.difficulty = options?.difficulty ?? this.save.difficulty;
    this.save.difficulty = this.difficulty;

    if (options?.day !== undefined) {
      this.day = Math.max(1, Math.floor(options.day));
    } else if (this.mode === 'story') {
      this.day = Math.min(STORY_DAYS.length, Math.max(1, this.save.day));
    } else {
      this.day = 1;
    }

    this.dayConfig = getDayConfig(this.day, this.mode === 'endless', this.difficulty === 'hard');
    this.phase = 'playing';
    this.shiftDuration = this.dayConfig.shiftDuration;
    this.timeRemaining = this.dayConfig.shiftDuration;
    this.shiftElapsed = 0;

    this.moneyAtShiftStart = this.save.money;
    this.shiftGrossIncome = 0;
    this.shiftTipIncome = 0;
    this.shiftEventBonus = 0;
    this.wastePenalty = 0;
    this.shiftEarnings = 0;
    this.shiftRepDelta = 0;

    this.combo = 0;
    this.maxCombo = 0;
    this.feverTimer = 0;
    this.baseRainIntensity = this.computeBaseRainIntensity(this.day, this.mode);
    this.rainIntensity = this.baseRainIntensity;
    this.powerDim = 0;

    this.flourStock = this.maxFlourStock;
    this.helperFlourTimer = 0;
    this.activeEvent = null;
    this.pendingSpawns = [];

    this.plating = [];
    this.selectedPlatingIndex = -1;
    this.initStationsFromUpgrades(true);

    this.customers = [null, null, null];
    this.customerMetrics.clear();
    this.patrolCustomerIds.clear();
    this.rushRiderIds.clear();
    this.nextSpawnTimer = 1.2;

    this.pigeon = {
      active: false,
      phase: 'swooping',
      timer: 0,
      maxStealTime: PIGEON_STEAL_TIME,
      xNorm: 0.86,
      yNorm: 0.3,
      targetPlatedId: null,
    };
    this.pigeonExitTimer = 0;

    this.helperAnimTimer = 0;
    this.helperSpeech = '';
    this.hitstopTimer = 0;
    this.shakeTimer = 0;
    this.shakeIntensity = 0;

    this.serveCount = 0;
    this.lostCount = 0;
    this.perfectCount = 0;
    this.rushWaveCounter = 0;

    this.shiftNewAchievements = [];
    this.lastSummary = null;
    this.audioQueue = [];
    this.fxQueue = [];

    this.scheduledEvents = this.planShiftEvents();
  }

  returnToTitle(): void {
    this.phase = 'title';
    this.activeEvent = null;
    this.powerDim = 0;
    this.pigeon.active = false;
    this.rainIntensity = 0.25;
  }

  openShop(): void {
    this.phase = 'shop';
    this.activeEvent = null;
    this.powerDim = 0;
    this.pigeon.active = false;
  }

  setPaused(paused: boolean): void {
    if (paused && this.phase === 'playing') {
      this.phase = 'paused';
    } else if (!paused && this.phase === 'paused') {
      this.phase = 'playing';
    }
  }

  togglePause(): void {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.emitAudio({ type: 'ui_click' });
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.emitAudio({ type: 'ui_click' });
    }
  }

  setDifficulty(difficulty: DifficultyMode): void {
    this.difficulty = difficulty;
    this.save.difficulty = difficulty;
    saveGame(this.save);
  }

  setMuted(muted: boolean): void {
    this.save.muted = muted;
    saveGame(this.save);
  }

  setCustomBgmUrl(url: string): void {
    this.save.customBgmUrl = url.trim();
    saveGame(this.save);
  }

  resetAllProgress(): void {
    this.save = resetSave();
    this.difficulty = this.save.difficulty;
    this.day = this.save.day;
    this.mode = 'story';
    this.phase = 'title';
    this.dayConfig = getDayConfig(this.day, false, false);
    this.moneyAtShiftStart = this.save.money;
    this.shiftGrossIncome = 0;
    this.shiftTipIncome = 0;
    this.shiftEventBonus = 0;
    this.wastePenalty = 0;
    this.shiftEarnings = 0;
    this.shiftRepDelta = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.feverTimer = 0;
    this.rainIntensity = 0.25;
    this.powerDim = 0;
    this.flourStock = this.maxFlourStock;
    this.activeEvent = null;
    this.scheduledEvents = [];
    this.pendingSpawns = [];
    this.plating = [];
    this.selectedPlatingIndex = -1;
    this.customers = [null, null, null];
    this.customerMetrics.clear();
    this.patrolCustomerIds.clear();
    this.rushRiderIds.clear();
    this.pigeon.active = false;
    this.lastSummary = null;
    this.serveCount = 0;
    this.lostCount = 0;
    this.perfectCount = 0;
    this.rushWaveCounter = 0;
    this.initStationsFromUpgrades(false);
  }

  // ==================== Simulation Loop ====================

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (this.phase !== 'playing') return;

    let remaining = dt;
    while (remaining > 0 && this.phase === 'playing') {
      const step = Math.min(remaining, MAX_SIM_STEP);
      this.stepSimulation(step);
      remaining -= step;
    }
  }

  private stepSimulation(dt: number): void {
    // Decay visual juice timers
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      if (this.shakeTimer === 0) {
        this.shakeIntensity = 0;
      }
    }

    if (this.helperAnimTimer > 0) {
      this.helperAnimTimer = Math.max(0, this.helperAnimTimer - dt);
      if (this.helperAnimTimer === 0) {
        this.helperSpeech = '';
      }
    }

    // Crisp hitstop freeze-frame pauses cooking & patience briefly for tactile punch
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    // Advance shift clock
    this.shiftElapsed += dt;
    this.timeRemaining = Math.max(0, this.timeRemaining - dt);

    // Fever countdown
    if (this.feverTimer > 0) {
      this.feverTimer = Math.max(0, this.feverTimer - dt);
    }

    // Update fryers
    this.updateFryers(dt);

    // Update plating pop animations
    for (const item of this.plating) {
      if (item.popAnim > 0) {
        item.popAnim = Math.max(0, item.popAnim - dt * 3.5);
      }
    }

    // Update helper king flour refill
    if (this.save.upgrades.helper_king >= 1 && this.flourStock <= 1) {
      this.helperFlourTimer += dt;
      if (this.helperFlourTimer >= 0.3) {
        this.helperFlourTimer = 0;
        this.flourStock = this.maxFlourStock;
        this.helperAnimTimer = 2.2;
        this.helperSpeech = '鸡王帮你补满裹粉啦！';
        this.emitAudio({ type: 'flour_puff' });
        this.emitFx({ type: 'flour_puff', xNorm: 0.14, yNorm: 0.76 });
        this.emitFx({ type: 'helper_action', text: '鸡王补满裹粉!' });
      }
    } else {
      this.helperFlourTimer = 0;
    }

    // Update sausage roller
    this.updateSausages(dt);

    // Update drink dispensers
    this.updateDrinks(dt);

    // Update active event, weather, power flicker, and scheduled events
    this.updateEvents(dt);

    // Update pigeon
    this.updatePigeon(dt);

    // Update customers & spawning
    this.updateCustomers(dt);

    // Check end of shift
    if (this.timeRemaining <= 0) {
      this.finishShift();
    }
  }

  private updateFryers(dt: number): void {
    const win = this.getFryWindow();
    const thermoLv = Math.max(0, Math.min(3, this.save.upgrades.thermo_basket));
    const speedMult = 1 + 0.08 * thermoLv;
    const burnSlowdown = THERMO_BURN_SLOWDOWN[thermoLv];

    for (const slot of this.fryers) {
      if (slot.dropAnim > 0) {
        slot.dropAnim = Math.max(0, slot.dropAnim - dt * 4);
      }
      if (!slot.unlocked || slot.food === null || slot.duration <= 0) {
        continue;
      }

      slot.elapsed += dt;
      const postGoodSlowdown = slot.progress >= 0.86 ? burnSlowdown : 1.0;
      const rate = (speedMult * postGoodSlowdown) / slot.duration;
      slot.progress = Math.min(1.15, slot.progress + dt * rate);
      slot.quality = this.classifyFryQuality(slot.progress, win);
    }
  }

  private classifyFryQuality(progress: number, win: FryWindow): FryerQuality {
    if (progress >= win.burnAt) return 'burnt';
    if (progress > win.goodEnd) return 'overcooked';
    if (progress >= win.perfectStart && progress <= win.perfectEnd) return 'perfect';
    if (progress >= win.goodStart) return 'good';
    return 'raw';
  }

  private updateSausages(dt: number): void {
    if (!this.sausages.unlocked) return;
    if (this.sausages.readyCount >= this.sausages.maxCount) {
      this.sausages.cookProgress = 0;
      return;
    }
    const cookSec =
      this.save.upgrades.helper_king >= 2 ? SAUSAGE_HELPER_COOK_SEC : SAUSAGE_BASE_COOK_SEC;
    this.sausages.cookProgress += dt / cookSec;
    while (this.sausages.cookProgress >= 1 && this.sausages.readyCount < this.sausages.maxCount) {
      this.sausages.cookProgress -= 1;
      this.sausages.readyCount += 1;
    }
    if (this.sausages.readyCount >= this.sausages.maxCount) {
      this.sausages.cookProgress = 0;
    }
  }

  private updateDrinks(dt: number): void {
    const helperAuto = this.save.upgrades.helper_king >= 2;
    const pourSec = helperAuto ? DRINK_HELPER_POUR_SEC : DRINK_POUR_SEC;

    for (const kind of ['plum_juice', 'lemon_tea'] as const) {
      const slot = this.drinks[kind];
      if (!slot.unlocked) continue;

      if (helperAuto && !slot.pouring && slot.readyCount < slot.maxReady) {
        slot.pouring = true;
        slot.fillProgress = 0;
      }

      if (slot.pouring) {
        slot.fillProgress += dt / pourSec;
        if (slot.fillProgress >= 1) {
          slot.fillProgress = 0;
          slot.pouring = false;
          slot.readyCount = Math.min(slot.maxReady, slot.readyCount + 1);
          this.emitAudio({ type: 'drink_ready' });
        }
      }
    }
  }

  private updateEvents(dt: number): void {
    // Check scheduled events when no other event is currently active
    if (!this.activeEvent && !this.pigeon.active && this.timeRemaining > 8) {
      for (const sched of this.scheduledEvents) {
        if (!sched.fired && this.shiftElapsed >= sched.triggerAtElapsed) {
          sched.fired = true;
          this.triggerEventInternal(sched.eventId);
          break;
        }
      }
    }

    // Update active event countdown
    if (this.activeEvent) {
      this.activeEvent.bannerTimer = Math.max(0, this.activeEvent.bannerTimer - dt);
      this.activeEvent.remaining = Math.max(0, this.activeEvent.remaining - dt);

      if (this.activeEvent.id === 'power_flicker') {
        const elapsed = this.activeEvent.duration - this.activeEvent.remaining;
        // Distinct arcade flicker oscillation between 0.30 and 0.82
        this.powerDim = 0.32 + 0.5 * Math.abs(Math.sin(elapsed * 8.5));
      } else {
        this.powerDim = Math.max(0, this.powerDim - dt * 2.5);
      }

      if (this.activeEvent.remaining <= 0) {
        // Keep pigeon event alive visually only until pigeon finishes exiting
        if (this.activeEvent.id !== 'pigeon_thief' || !this.pigeon.active) {
          this.activeEvent = null;
        }
      }
    } else {
      this.powerDim = Math.max(0, this.powerDim - dt * 2.5);
    }

    // Smooth rain intensity transitions
    const targetRain = this.activeEvent?.id === 'night_rain' ? 1.0 : this.baseRainIntensity;
    if (this.rainIntensity < targetRain) {
      this.rainIntensity = Math.min(targetRain, this.rainIntensity + dt * 1.8);
    } else if (this.rainIntensity > targetRain) {
      this.rainIntensity = Math.max(targetRain, this.rainIntensity - dt * 0.65);
    }
  }

  private updatePigeon(dt: number): void {
    if (!this.pigeon.active) return;

    if (this.pigeon.phase === 'swooping' || this.pigeon.phase === 'stealing') {
      this.pigeon.timer += dt;

      if (this.pigeon.timer < 0.35) {
        this.pigeon.phase = 'swooping';
        const t = this.pigeon.timer / 0.35;
        this.pigeon.xNorm = 0.86 + (0.58 - 0.86) * t;
        this.pigeon.yNorm = 0.28 + (0.64 - 0.28) * t;
      } else {
        this.pigeon.phase = 'stealing';
        this.pigeon.xNorm = 0.58;
        this.pigeon.yNorm = 0.64;
      }

      // Helper King auto-shoos pigeon at 1.1s for the full bonus!
      if (this.save.upgrades.helper_king >= 1 && this.pigeon.timer >= PIGEON_HELPER_SHOO_TIME) {
        this.shooPigeonInternal(true);
        return;
      }

      // Unshooed when steal timer expires -> steals 1 plated item
      if (this.pigeon.timer >= this.pigeon.maxStealTime) {
        this.pigeon.phase = 'escaped';
        this.pigeonExitTimer = 0;

        if (this.plating.length > 0) {
          let stealIndex = this.plating.findIndex((p) => p.id === this.pigeon.targetPlatedId);
          if (stealIndex < 0) {
            stealIndex = this.plating.length - 1;
          }
          this.plating.splice(stealIndex, 1);
          this.fixSelectedPlatingIndex();
          this.wastePenalty += BURNT_WASTE_PENALTY;
          this.recomputeEarnings();
          this.emitAudio({ type: 'pigeon_coo' });
          this.emitFx({
            type: 'floating_text',
            xNorm: this.pigeon.xNorm,
            yNorm: this.pigeon.yNorm - 0.05,
            text: '肥鸽子叼走了一块炸鸡!',
            color: '#ff5252',
            big: true,
          });
        } else {
          this.emitAudio({ type: 'pigeon_coo' });
          this.emitFx({
            type: 'floating_text',
            xNorm: this.pigeon.xNorm,
            yNorm: this.pigeon.yNorm - 0.05,
            text: '肥鸽子扑空飞走了!',
            color: '#ffd166',
          });
        }
      }
      return;
    }

    // Fly away after shooed or escaped
    this.pigeonExitTimer += dt;
    this.pigeon.xNorm = Math.min(1.2, this.pigeon.xNorm + dt * 0.72);
    this.pigeon.yNorm = Math.max(-0.2, this.pigeon.yNorm - dt * 0.6);
    if (this.pigeonExitTimer >= 0.85) {
      this.pigeon.active = false;
      if (this.activeEvent?.id === 'pigeon_thief') {
        this.activeEvent = null;
      }
    }
  }

  private updateCustomers(dt: number): void {
    const patienceDecayRate = this.feverTimer > 0 ? 0.65 : 1.0;

    for (let i = 0; i < this.customers.length; i++) {
      const c = this.customers[i];
      if (!c) continue;

      if (!c.leaving) {
        c.enterAnim = Math.min(1, c.enterAnim + dt * 3.5);
        c.pulseTimer = Math.max(0, c.pulseTimer - dt);
        c.patience = Math.max(0, c.patience - dt * patienceDecayRate);
        this.updateCustomerMood(c);

        if (c.patience <= 0) {
          c.leaving = true;
          c.satisfied = false;
          c.mood = 'angry';
          const def = CUSTOMER_ARCHETYPES[c.archetype];
          c.dialogue = this.pickRandom(def.angryLines);
          this.combo = 0;
          this.lostCount += 1;

          const repLoss = c.archetype === 'vlogger' || c.archetype === 'critic' ? 4 : 2;
          const actualLoss = Math.min(this.save.reputation, repLoss);
          this.save.reputation -= actualLoss;
          this.shiftRepDelta -= actualLoss;

          this.emitAudio({ type: 'customer_angry' });
          this.emitFx({
            type: 'floating_text',
            xNorm: customerXNorm(i),
            yNorm: 0.34,
            text: '等太久生气走了!',
            color: '#ff5252',
          });
        }
      } else {
        c.leaveAnim = Math.min(1, c.leaveAnim + dt * 2.4);
        if (c.leaveAnim >= 1) {
          this.customerMetrics.delete(c.id);
          this.patrolCustomerIds.delete(c.id);
          this.rushRiderIds.delete(c.id);
          this.customers[i] = null;
        }
      }
    }

    // Process pending event-triggered spawns
    if (this.pendingSpawns.length > 0) {
      const remainingPending: typeof this.pendingSpawns = [];
      for (const req of this.pendingSpawns) {
        req.delay -= dt;
        if (req.delay <= 0) {
          const spawned = this.spawnCustomer({
            archetype: req.archetype,
            isRain: req.isRain,
            isRushRider: req.isRushRider,
            isPatrolUncle: req.isPatrolUncle,
            allowOverflowToMaxSlots: true,
          });
          if (!spawned) {
            // Keep queued until a slot frees up
            req.delay = 0.25;
            remainingPending.push(req);
          }
        } else {
          remainingPending.push(req);
        }
      }
      this.pendingSpawns = remainingPending;
    }

    // Normal periodic spawning (stop spawning new regular customers in final 8 seconds)
    if (this.timeRemaining <= 8) {
      return;
    }

    const activeCount = this.countActiveCustomers();
    const maxSlots =
      this.activeEvent?.id === 'delivery_rush'
        ? MAX_CUSTOMERS
        : this.dayConfig.maxConcurrentCustomers;

    if (activeCount < maxSlots) {
      this.nextSpawnTimer -= dt;
      if (this.nextSpawnTimer <= 0) {
        this.spawnCustomer({
          isRain: this.activeEvent?.id === 'night_rain',
        });
        const minInt = this.dayConfig.spawnIntervalMin;
        const maxInt = this.dayConfig.spawnIntervalMax;
        // Slightly faster arrivals during fever; gentler opening cadence on Story Day 1
        const feverMult = this.feverTimer > 0 ? 0.75 : 1.0;
        const day1Pacing = this.mode === 'story' && this.day === 1 ? 1.42 : 1.0;
        this.nextSpawnTimer = (minInt + this.rng() * (maxInt - minInt)) * feverMult * day1Pacing;
      }
    }
  }

  // ==================== Player Actions ====================

  handleAction(action: HitboxAction): boolean {
    switch (action.type) {
      case 'prep_fried':
        return this.prepFried(action.food);
      case 'refill_flour':
        return this.refillFlour();
      case 'pull_fryer':
        return this.pullFryer(action.index);
      case 'select_plated':
        return this.selectPlated(action.index);
      case 'trash_plated':
        return this.trashPlated(action.index);
      case 'season':
        return this.applySeasoning(action.seasoning);
      case 'make_burger':
        return this.assembleBurger();
      case 'grab_sausage':
        return this.grabSausage();
      case 'pour_drink':
        return this.pourDrink(action.kind);
      case 'serve_customer':
        return this.serveCustomer(action.slotIndex);
      case 'shoo_pigeon':
        return this.shooPigeon();
      case 'toggle_mute':
        this.setMuted(!this.save.muted);
        this.emitAudio({ type: 'ui_click' });
        return true;
      case 'toggle_pause':
        this.togglePause();
        return true;
      case 'open_settings':
        this.emitAudio({ type: 'ui_click' });
        return true;
    }
  }

  prepFried(food: FriedFoodKind): boolean {
    if (this.phase !== 'playing') return false;

    const foodDef = FOODS[food];
    if (foodDef.unlockUpgrade && this.save.upgrades[foodDef.unlockUpgrade] < 1) {
      this.emitAudio({ type: 'error_buzz' });
      return false;
    }

    // Auto-trigger quick flour refill feedback if flour stock is empty
    if (this.flourStock <= 0) {
      return this.refillFlour();
    }

    const emptySlot = this.fryers.find((slot) => slot.unlocked && slot.food === null);
    if (!emptySlot) {
      this.emitAudio({ type: 'error_buzz' });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.34,
        yNorm: 0.66,
        text: '油锅满啦!',
        color: '#ff9f43',
      });
      return false;
    }

    this.flourStock -= 1;
    emptySlot.food = food;
    emptySlot.progress = 0;
    emptySlot.elapsed = 0;
    emptySlot.duration = foodDef.fryDuration;
    emptySlot.quality = 'raw';
    emptySlot.dropAnim = 1;

    this.emitAudio({ type: 'flour_puff' });
    this.emitAudio({ type: 'oil_drop' });
    this.emitFx({ type: 'flour_puff', xNorm: 0.14, yNorm: 0.76 });
    this.emitFx({ type: 'oil_splash', fryerIndex: emptySlot.id });
    return true;
  }

  refillFlour(): boolean {
    if (this.phase !== 'playing') return false;
    if (this.flourStock >= this.maxFlourStock) {
      return false;
    }
    this.flourStock = this.maxFlourStock;
    this.helperFlourTimer = 0;
    this.emitAudio({ type: 'flour_puff' });
    this.emitFx({ type: 'flour_puff', xNorm: 0.14, yNorm: 0.76 });
    this.emitFx({
      type: 'floating_text',
      xNorm: 0.14,
      yNorm: 0.71,
      text: '裹粉已补满!',
      color: '#fff3c4',
    });
    return true;
  }

  pullFryer(index: number): boolean {
    if (this.phase !== 'playing') return false;
    if (index < 0 || index >= this.fryers.length) return false;

    const slot = this.fryers[index];
    if (!slot.unlocked || slot.food === null) {
      return false;
    }

    const win = this.getFryWindow();
    const quality = this.classifyFryQuality(slot.progress, win);
    slot.quality = quality;

    if (quality === 'raw') {
      this.emitAudio({ type: 'error_buzz' });
      this.emitFx({
        type: 'floating_text',
        xNorm: fryerXNorm(index),
        yNorm: 0.65,
        text: '还没炸透!',
        color: '#ffb347',
      });
      return false;
    }

    if (quality === 'burnt') {
      this.clearFryerSlot(slot);
      this.wastePenalty += BURNT_WASTE_PENALTY;
      this.recomputeEarnings();
      this.emitAudio({ type: 'burnt_trash' });
      this.emitFx({ type: 'burnt_smoke', fryerIndex: index });
      this.emitFx({
        type: 'floating_text',
        xNorm: fryerXNorm(index),
        yNorm: 0.65,
        text: `炸糊报废 -¥${BURNT_WASTE_PENALTY}`,
        color: '#ff5252',
      });
      return true;
    }

    if (this.plating.length >= MAX_PLATING) {
      this.emitAudio({ type: 'error_buzz' });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.6,
        yNorm: 0.68,
        text: '切配台满啦!',
        color: '#ff7043',
      });
      return false;
    }

    const pulledFood = slot.food;
    this.clearFryerSlot(slot);

    // Auto-seasoner lv2+: automatically match seasoning needed by first waiting customer
    let autoSeasoning: SeasoningKind | null = null;
    if (this.save.upgrades.auto_seasoner >= 2) {
      autoSeasoning = this.findAutoSeasoningFor(pulledFood);
    }

    const plated: PlatedItem = {
      id: this.nextPlatedId++,
      food: pulledFood,
      quality,
      seasoning: autoSeasoning,
      popAnim: 1,
    };
    this.plating.push(plated);
    this.selectedPlatingIndex = this.plating.length - 1;

    if (quality === 'perfect') {
      this.hitstopTimer = 0.052;
      this.shakeTimer = 0.16;
      this.shakeIntensity = 4;
      this.perfectCount += 1;
      this.save.totalPerfects += 1;
      this.unlockAchievement('first_pot');
      this.emitAudio({ type: 'crisp_pull', perfect: true });
      this.emitFx({ type: 'crisp_burst', fryerIndex: index, perfect: true });
      this.emitFx({
        type: 'floating_text',
        xNorm: fryerXNorm(index),
        yNorm: 0.63,
        text: '咔嚓金脆! +25%',
        color: '#ffe41e',
        big: true,
      });
    } else if (quality === 'good') {
      this.shakeTimer = Math.max(this.shakeTimer, 0.09);
      this.shakeIntensity = Math.max(this.shakeIntensity, 2);
      this.emitAudio({ type: 'crisp_pull', perfect: false });
      this.emitFx({ type: 'crisp_burst', fryerIndex: index, perfect: false });
      this.emitFx({
        type: 'floating_text',
        xNorm: fryerXNorm(index),
        yNorm: 0.65,
        text: '金黄出锅!',
        color: '#ffd166',
      });
    } else {
      // overcooked
      this.shakeTimer = Math.max(this.shakeTimer, 0.06);
      this.shakeIntensity = Math.max(this.shakeIntensity, 1.5);
      this.emitAudio({ type: 'crisp_pull', perfect: false, overcooked: true });
      this.emitFx({ type: 'crisp_burst', fryerIndex: index, perfect: false });
      this.emitFx({
        type: 'floating_text',
        xNorm: fryerXNorm(index),
        yNorm: 0.65,
        text: '略微炸老',
        color: '#ff9f43',
      });
    }

    if (autoSeasoning) {
      const sDef = SEASONINGS[autoSeasoning];
      this.emitAudio({ type: 'season_shake', seasoning: autoSeasoning });
      this.emitFx({
        type: 'season_dust',
        platingIndex: this.plating.length - 1,
        color: sDef.color,
      });
      this.emitFx({
        type: 'floating_text',
        xNorm: platingXNorm(this.plating.length - 1),
        yNorm: 0.68,
        text: `旋风撒${sDef.shortName}!`,
        color: sDef.color,
      });
    }

    this.refreshPlatingMatchedFlags();
    return true;
  }

  selectPlated(index: number): boolean {
    if (this.phase !== 'playing') return false;
    if (index < 0 || index >= this.plating.length) return false;
    this.selectedPlatingIndex = index;
    this.emitAudio({ type: 'ui_click' });
    return true;
  }

  trashPlated(index: number): boolean {
    if (this.phase !== 'playing') return false;
    if (index < 0 || index >= this.plating.length) return false;
    this.plating.splice(index, 1);
    this.wastePenalty += TRASH_WASTE_PENALTY;
    this.recomputeEarnings();
    this.fixSelectedPlatingIndex();
    this.emitAudio({ type: 'burnt_trash' });
    this.emitFx({
      type: 'floating_text',
      xNorm: platingXNorm(index),
      yNorm: 0.68,
      text: `丢弃 -¥${TRASH_WASTE_PENALTY}`,
      color: '#ff7043',
    });
    this.refreshPlatingMatchedFlags();
    return true;
  }

  applySeasoning(seasoning: SeasoningKind): boolean {
    if (this.phase !== 'playing') return false;

    let targetIndex = -1;

    // 1. Prefer selected fried item if it is unseasoned
    if (this.selectedPlatingIndex >= 0 && this.selectedPlatingIndex < this.plating.length) {
      const sel = this.plating[this.selectedPlatingIndex];
      if (FOODS[sel.food].needsSeasoning && sel.seasoning === null) {
        targetIndex = this.selectedPlatingIndex;
      }
    }

    // 2. Otherwise pick the first unseasoned fried item on the tray
    if (targetIndex < 0) {
      targetIndex = this.plating.findIndex(
        (item) => FOODS[item.food].needsSeasoning && item.seasoning === null,
      );
    }

    // 3. Fallback: allow re-seasoning currently selected fried item if user wants to change spice
    if (
      targetIndex < 0 &&
      this.selectedPlatingIndex >= 0 &&
      this.selectedPlatingIndex < this.plating.length
    ) {
      const sel = this.plating[this.selectedPlatingIndex];
      if (FOODS[sel.food].needsSeasoning && sel.seasoning !== seasoning) {
        targetIndex = this.selectedPlatingIndex;
      }
    }

    if (targetIndex < 0) {
      this.emitAudio({ type: 'error_buzz' });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.6,
        yNorm: 0.72,
        text: '先起锅再撒料!',
        color: '#ffb347',
      });
      return false;
    }

    const target = this.plating[targetIndex];
    target.seasoning = seasoning;
    target.popAnim = 1;

    const sDef = SEASONINGS[seasoning];
    this.emitAudio({ type: 'season_shake', seasoning });
    this.emitFx({ type: 'season_dust', platingIndex: targetIndex, color: sDef.color });
    this.emitFx({
      type: 'floating_text',
      xNorm: platingXNorm(targetIndex),
      yNorm: 0.68,
      text: `+${sDef.shortName}`,
      color: sDef.color,
    });

    // Convenience: auto-advance selection to next unseasoned fried item if any exists
    const nextUnseasoned = this.plating.findIndex(
      (item) => FOODS[item.food].needsSeasoning && item.seasoning === null,
    );
    this.selectedPlatingIndex = nextUnseasoned >= 0 ? nextUnseasoned : targetIndex;

    this.refreshPlatingMatchedFlags();
    return true;
  }

  assembleBurger(): boolean {
    if (this.phase !== 'playing') return false;
    if (this.save.upgrades.unlock_burger < 1) {
      this.emitAudio({ type: 'error_buzz' });
      return false;
    }

    const isBurgerBase = (item: PlatedItem): boolean =>
      item.food === 'cutlet' || item.food === 'drumstick';

    let targetIndex = -1;
    // Prefer currently selected cutlet/drumstick
    if (this.selectedPlatingIndex >= 0 && this.selectedPlatingIndex < this.plating.length) {
      if (isBurgerBase(this.plating[this.selectedPlatingIndex])) {
        targetIndex = this.selectedPlatingIndex;
      }
    }
    // Else first unseasoned cutlet/drumstick
    if (targetIndex < 0) {
      targetIndex = this.plating.findIndex((item) => isBurgerBase(item) && item.seasoning === null);
    }
    // Else any cutlet/drumstick
    if (targetIndex < 0) {
      targetIndex = this.plating.findIndex((item) => isBurgerBase(item));
    }

    if (targetIndex < 0) {
      this.emitAudio({ type: 'error_buzz' });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.62,
        yNorm: 0.72,
        text: '需要现炸鸡排或鸡腿!',
        color: '#ffb347',
      });
      return false;
    }

    const target = this.plating[targetIndex];
    target.food = 'burger';
    target.seasoning = null;
    target.popAnim = 1;
    this.selectedPlatingIndex = targetIndex;

    this.emitAudio({ type: 'burger_snap' });
    this.emitFx({ type: 'burger_pop', platingIndex: targetIndex });
    this.emitFx({
      type: 'floating_text',
      xNorm: platingXNorm(targetIndex),
      yNorm: 0.66,
      text: '鸡腿堡夹好啦!',
      color: '#ffd166',
    });

    this.refreshPlatingMatchedFlags();
    return true;
  }

  grabSausage(): boolean {
    if (this.phase !== 'playing') return false;
    if (!this.sausages.unlocked || this.sausages.readyCount <= 0) {
      this.emitAudio({ type: 'error_buzz' });
      if (this.sausages.unlocked) {
        this.emitFx({
          type: 'floating_text',
          xNorm: 0.84,
          yNorm: 0.7,
          text: '烤肠正在加热中...',
          color: '#ffb347',
        });
      }
      return false;
    }

    // Serve directly to first waiting customer needing a sausage
    for (let slotIndex = 0; slotIndex < this.customers.length; slotIndex++) {
      const c = this.customers[slotIndex];
      if (!c || c.leaving || c.satisfied) continue;
      const reqIdx = c.items.findIndex((item) => !item.fulfilled && item.food === 'sausage');
      if (reqIdx >= 0) {
        this.sausages.readyCount -= 1;
        c.items[reqIdx].fulfilled = true;
        c.pulseTimer = 0.65;
        this.emitAudio({ type: 'sausage_grab' });
        this.finalizeAfterItemDelivery(c, slotIndex, '烤肠装袋!');
        return true;
      }
    }

    this.emitAudio({ type: 'error_buzz' });
    this.emitFx({
      type: 'floating_text',
      xNorm: 0.84,
      yNorm: 0.7,
      text: '暂无食客点烤肠',
      color: '#ffd166',
    });
    return false;
  }

  pourDrink(kind: 'plum_juice' | 'lemon_tea'): boolean {
    if (this.phase !== 'playing') return false;
    const drink = this.drinks[kind];
    if (!drink.unlocked) {
      this.emitAudio({ type: 'error_buzz' });
      return false;
    }

    // If readyCount > 0 and a waiting customer needs this drink, serve directly!
    if (drink.readyCount > 0) {
      for (let slotIndex = 0; slotIndex < this.customers.length; slotIndex++) {
        const c = this.customers[slotIndex];
        if (!c || c.leaving || c.satisfied) continue;
        const reqIdx = c.items.findIndex((item) => !item.fulfilled && item.food === kind);
        if (reqIdx >= 0) {
          drink.readyCount -= 1;
          c.items[reqIdx].fulfilled = true;
          c.pulseTimer = 0.65;
          this.finalizeAfterItemDelivery(c, slotIndex, `${FOODS[kind].shortName}装袋!`);
          return true;
        }
      }
    }

    // Otherwise start pouring another cup if space permits
    if (!drink.pouring && drink.readyCount < drink.maxReady) {
      drink.pouring = true;
      drink.fillProgress = 0;
      this.emitAudio({ type: 'drink_pour' });
      return true;
    }

    if (drink.pouring) {
      return false;
    }

    this.emitAudio({ type: 'error_buzz' });
    this.emitFx({
      type: 'floating_text',
      xNorm: 0.9,
      yNorm: 0.7,
      text: '冰饮已满杯!',
      color: '#6ec6ff',
    });
    return false;
  }

  serveCustomer(slotIndex: number): boolean {
    if (this.phase !== 'playing') return false;
    if (slotIndex < 0 || slotIndex >= this.customers.length) return false;

    const customer = this.customers[slotIndex];
    if (!customer || customer.leaving || customer.satisfied) return false;

    const matches = this.findServeMatches(customer);
    if (matches.length === 0) {
      this.emitAudio({ type: 'error_buzz' });
      const hintText = this.buildMissingServeHint(customer);
      this.emitFx({
        type: 'floating_text',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.36,
        text: hintText,
        color: '#ffb347',
      });
      return false;
    }

    const metrics = this.getOrCreateMetrics(customer.id);
    const platingIndicesToRemove: number[] = [];
    let failedPerfectJustNow = false;

    for (const m of matches) {
      const req = customer.items[m.reqIdx];
      req.fulfilled = true;

      if (m.source === 'plating' && m.platingIndex !== undefined) {
        const plated = this.plating[m.platingIndex];
        platingIndicesToRemove.push(m.platingIndex);
        if (plated.quality === 'perfect') {
          metrics.perfectItems += 1;
        } else if (plated.quality === 'good') {
          metrics.goodItems += 1;
        } else {
          metrics.overcookedItems += 1;
        }
        if (req.requirePerfect && plated.quality !== 'perfect') {
          metrics.failedRequirePerfect = true;
          failedPerfectJustNow = true;
        }
        if (plated.seasoning !== null) {
          metrics.seasonedItems += 1;
          metrics.seasoningBonusFlat +=
            SEASONINGS[plated.seasoning].bonusTip +
            (this.save.upgrades.auto_seasoner >= 1 ? 3 : 0);
        }
      } else if (m.source === 'sausage') {
        this.sausages.readyCount = Math.max(0, this.sausages.readyCount - 1);
      } else if (m.source === 'plum_juice') {
        this.drinks.plum_juice.readyCount = Math.max(0, this.drinks.plum_juice.readyCount - 1);
      } else if (m.source === 'lemon_tea') {
        this.drinks.lemon_tea.readyCount = Math.max(0, this.drinks.lemon_tea.readyCount - 1);
      }
    }

    // Remove consumed plated items from highest index down
    platingIndicesToRemove.sort((a, b) => b - a);
    for (const idx of platingIndicesToRemove) {
      this.plating.splice(idx, 1);
    }
    this.fixSelectedPlatingIndex();

    customer.pulseTimer = 0.65;
    const partialMsg = failedPerfectJustNow ? '不够金脆! 小费减半' : '装入餐袋!';
    this.finalizeAfterItemDelivery(customer, slotIndex, partialMsg, failedPerfectJustNow);
    this.refreshPlatingMatchedFlags();
    return true;
  }

  shooPigeon(): boolean {
    if (this.phase !== 'playing') return false;
    if (!this.pigeon.active) return false;
    if (this.pigeon.phase !== 'swooping' && this.pigeon.phase !== 'stealing') {
      return false;
    }
    this.shooPigeonInternal(false);
    return true;
  }

  // ==================== Upgrades ====================

  getUpgradeCost(id: UpgradeId): number | null {
    const def = UPGRADE_MAP[id];
    if (!def) return null;
    const lv = this.save.upgrades[id] ?? 0;
    if (lv >= def.maxLevel) return null;
    return def.costs[lv] ?? null;
  }

  buyUpgrade(id: UpgradeId): { ok: boolean; reason?: string } {
    const def = UPGRADE_MAP[id];
    if (!def) {
      return { ok: false, reason: '未知升级项' };
    }
    const lv = this.save.upgrades[id] ?? 0;
    if (lv >= def.maxLevel) {
      return { ok: false, reason: '已升至满级' };
    }
    const cost = def.costs[lv];
    if (this.save.money < cost) {
      return { ok: false, reason: '金币不足' };
    }

    this.save.money -= cost;
    if (this.phase === 'playing' || this.phase === 'paused') {
      this.moneyAtShiftStart -= cost;
    } else {
      this.moneyAtShiftStart = this.save.money;
    }
    this.save.upgrades[id] = lv + 1;
    this.syncEquipmentUnlockState();
    this.emitAudio({ type: 'upgrade_buy' });
    saveGame(this.save);
    return { ok: true };
  }

  // ==================== Debug & Testing Helpers ====================

  forceTriggerEvent(id: RandomEventId): void {
    if (this.phase !== 'playing') return;
    this.triggerEventInternal(id);
  }

  forceFinishShift(): ShiftSummary {
    return this.finishShift();
  }

  addDebugMoney(amount: number): void {
    const delta = Math.floor(amount);
    if (!Number.isFinite(delta)) return;
    if (this.phase === 'playing' || this.phase === 'paused') {
      this.moneyAtShiftStart += delta;
      this.recomputeEarnings();
    } else {
      this.save.money = Math.max(0, this.save.money + delta);
      this.moneyAtShiftStart = this.save.money;
    }
    saveGame(this.save);
  }

  // ==================== Internal Order Delivery & Economy ====================

  private finalizeAfterItemDelivery(
    customer: CustomerEntity,
    slotIndex: number,
    partialText: string,
    warnColor = false,
  ): void {
    const allFulfilled = customer.items.every((item) => item.fulfilled);
    if (!allFulfilled) {
      customer.patience = Math.min(customer.maxPatience, customer.patience + 6);
      this.updateCustomerMood(customer);
      this.emitAudio({ type: 'ui_click' });
      this.emitFx({
        type: 'floating_text',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.36,
        text: partialText,
        color: warnColor ? '#ff9f43' : '#7ef29d',
      });
      return;
    }

    this.completeCustomerOrder(customer, slotIndex);
  }

  private completeCustomerOrder(customer: CustomerEntity, slotIndex: number): void {
    const metrics = this.getOrCreateMetrics(customer.id);
    const friedOrBurgerTotal = metrics.perfectItems + metrics.goodItems + metrics.overcookedItems;

    const isPerfectOrder =
      friedOrBurgerTotal > 0 &&
      metrics.perfectItems === friedOrBurgerTotal &&
      !metrics.failedRequirePerfect;

    // Quality multiplier
    let qualityBonus = 1.0;
    if (isPerfectOrder) {
      qualityBonus = 1.25;
    } else if (metrics.perfectItems > 0 && metrics.overcookedItems === 0) {
      qualityBonus = 1.12;
    } else if (metrics.overcookedItems > 0) {
      qualityBonus = 0.85;
    }

    // Increment combo
    this.combo += 1;
    if (this.combo > this.maxCombo) {
      this.maxCombo = this.combo;
    }
    if (this.combo >= 5) {
      this.unlockAchievement('combo_5');
    }
    if (this.combo >= 10) {
      this.unlockAchievement('combo_10');
    }

    const comboBonus = 1 + Math.min(0.22, (this.combo - 1) * 0.02);
    const neonLv = Math.max(0, Math.min(3, this.save.upgrades.neon_sign));
    const neonSignBonus = NEON_TIP_BONUS[neonLv];
    const isRainOrder = customer.isRainCustomer || this.activeEvent?.id === 'night_rain';
    const rainTipMult = isRainOrder ? 1.35 : 1.0;
    const feverBonus = this.feverTimer > 0 ? 1.35 : 1.0;
    const helperAuraBonus = this.save.upgrades.helper_king >= 2 ? 1.05 : 1.0;

    const baseReward = customer.baseReward;
    const servicePayout =
      baseReward * qualityBonus * comboBonus * neonSignBonus * feverBonus * helperAuraBonus;
    const baseTip =
      Math.max(0, customer.tipMultiplier - 1.0) * baseReward * 0.16 +
      metrics.seasoningBonusFlat;
    const rawPayout = servicePayout + baseTip * rainTipMult;

    let orderPayout = Math.round(rawPayout);

    // Picky customer served non-perfect item: halve bonus tip above baseReward & deny viral buff!
    if (metrics.failedRequirePerfect) {
      const tipAboveBase = Math.max(0, orderPayout - baseReward);
      orderPayout = baseReward + Math.floor(tipAboveBase * 0.5);
    }

    // Flat event bonuses
    let orderEventBonus = 0;
    const isRushRider =
      customer.archetype === 'rider' &&
      (this.activeEvent?.id === 'delivery_rush' || this.rushRiderIds.has(customer.id));
    if (isRushRider) {
      orderEventBonus += 25;
    }
    if (this.activeEvent?.id === 'power_flicker') {
      orderEventBonus += 10;
    }
    const isPatrolUncle = this.patrolCustomerIds.has(customer.id);
    if (isPatrolUncle) {
      orderEventBonus += 25;
    }

    const grossPart = Math.min(orderPayout, baseReward);
    const tipPart = Math.max(0, orderPayout - grossPart);

    this.shiftGrossIncome += grossPart;
    this.shiftTipIncome += tipPart;
    this.shiftEventBonus += orderEventBonus;
    this.recomputeEarnings();

    const totalDisplayedReward = orderPayout + orderEventBonus;

    // Update counters & reputation
    this.serveCount += 1;
    this.save.totalServed += 1;

    let repGain = customer.reputationReward;
    if (metrics.failedRequirePerfect) {
      repGain = Math.max(1, Math.floor(repGain / 2));
    } else {
      if (isPerfectOrder) repGain += 1;
      if (customer.isHiddenCombo) repGain += 2;
    }
    if (isPatrolUncle) {
      repGain += 6;
    }
    this.save.reputation += repGain;
    this.shiftRepDelta += repGain;

    // Customer celebratory leave state
    customer.satisfied = true;
    customer.leaving = true;
    customer.mood = metrics.failedRequirePerfect ? 'waiting' : 'ecstatic';
    const def = CUSTOMER_ARCHETYPES[customer.archetype];
    customer.dialogue = isPatrolUncle
      ? '踏实！有你这小摊，夜班都暖和多了！'
      : metrics.failedRequirePerfect
        ? '火候差了点意思，下次记得炸到金脆哦~'
        : this.pickRandom(def.happyLines);

    // Audio & FX
    this.emitAudio({ type: 'serve_coin', combo: this.combo, isPerfectOrder });
    this.emitFx({
      type: 'serve_arc',
      customerSlot: slotIndex,
      reward: totalDisplayedReward,
      combo: this.combo,
      perfect: isPerfectOrder,
    });

    if (metrics.failedRequirePerfect) {
      this.emitFx({
        type: 'floating_text',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.3,
        text: `火候差了点! +¥${totalDisplayedReward} (小费减半)`,
        color: '#ff9f43',
      });
    } else {
      this.emitFx({
        type: 'floating_text',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.3,
        text:
          this.combo >= 3
            ? `+¥${totalDisplayedReward}  x${this.combo}连击!`
            : `+¥${totalDisplayedReward}`,
        color: '#ffe41e',
        big: this.combo >= 3 || isPerfectOrder,
      });
    }

    // Vlogger perfect order -> 12s FEVER mode + viral achievement!
    if (customer.archetype === 'vlogger' && isPerfectOrder) {
      this.feverTimer = Math.max(this.feverTimer, 12);
      this.unlockAchievement('vlogger_viral');
      this.emitAudio({ type: 'fever_start' });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.5,
        yNorm: 0.22,
        text: '博主爆红! FEVER 12s!',
        color: '#ff4e88',
        big: true,
      });
    } else if (customer.archetype === 'critic' && isPerfectOrder) {
      this.feverTimer = Math.max(this.feverTimer, 10);
      this.emitAudio({ type: 'fever_start' });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.5,
        yNorm: 0.22,
        text: '食神盛赞! FEVER 10s!',
        color: '#ffe41e',
        big: true,
      });
    }
  }

  private recomputeEarnings(): void {
    this.shiftEarnings = Math.max(
      0,
      this.shiftGrossIncome + this.shiftTipIncome + this.shiftEventBonus - this.wastePenalty,
    );
    this.save.money = Math.max(0, this.moneyAtShiftStart + this.shiftEarnings);
  }

  // ==================== Events & Pigeon ====================

  private planShiftEvents(): ScheduledEvent[] {
    const t1 = this.shiftDuration * 0.3;
    const t2 = this.shiftDuration * 0.65;

    let first: RandomEventId;
    let second: RandomEventId;

    if (this.mode === 'story' && this.day === 1) {
      // Day 1 always gives gentle, memorable events right away!
      if (this.rng() < 0.5) {
        first = 'pigeon_thief';
        second = 'night_rain';
      } else {
        first = 'night_rain';
        second = 'pigeon_thief';
      }
    } else if (this.mode === 'story' && this.day === 2) {
      const pool: RandomEventId[] = ['pigeon_thief', 'night_rain', 'delivery_rush', 'patrol_uncle'];
      first = this.pickRandom(pool);
      second = this.pickRandom(pool.filter((e) => e !== first));
    } else if (this.mode === 'story' && this.day === 3) {
      first = 'night_rain';
      second = 'delivery_rush';
    } else if (this.mode === 'story' && this.day === 4) {
      first = 'vlogger_spotlight';
      second = this.pickRandom(['pigeon_thief', 'delivery_rush', 'power_flicker', 'patrol_uncle']);
    } else if (this.mode === 'story' && this.day === 6) {
      first = 'night_rain';
      second = 'power_flicker';
    } else {
      const all: RandomEventId[] = [
        'pigeon_thief',
        'night_rain',
        'delivery_rush',
        'vlogger_spotlight',
        'power_flicker',
        'patrol_uncle',
      ];
      first = this.pickRandom(all);
      second = this.pickRandom(all.filter((e) => e !== first));
    }

    return [
      { triggerAtElapsed: t1, eventId: first, fired: false },
      { triggerAtElapsed: t2, eventId: second, fired: false },
    ];
  }

  private triggerEventInternal(id: RandomEventId): void {
    this.emitAudio({ type: 'event_alert', eventId: id });

    switch (id) {
      case 'pigeon_thief': {
        this.activeEvent = {
          id: 'pigeon_thief',
          name: '肥鸽子偷袭!',
          subtitle: '快点柜台肥鸽子轰走它! 护食奖 +¥15',
          remaining: 5.0,
          duration: 5.0,
          bannerTimer: 2.8,
        };
        const target =
          this.plating.length > 0 ? this.plating[this.plating.length - 1].id : null;
        this.pigeon = {
          active: true,
          phase: 'swooping',
          timer: 0,
          maxStealTime: PIGEON_STEAL_TIME,
          xNorm: 0.86,
          yNorm: 0.28,
          targetPlatedId: target,
        };
        this.pigeonExitTimer = 0;
        this.emitAudio({ type: 'pigeon_coo' });
        break;
      }

      case 'night_rain': {
        this.activeEvent = {
          id: 'night_rain',
          name: '深夜骤雨!',
          subtitle: '雨衣食客小费 +35%，趁热多卖几份!',
          remaining: 16,
          duration: 16,
          bannerTimer: 3.0,
        };
        this.rainIntensity = Math.max(this.rainIntensity, 0.72);
        // Promptly send a raincoat customer if the counter is currently empty
        if (this.countActiveCustomers() === 0) {
          this.spawnCustomer({ isRain: true });
        }
        break;
      }

      case 'delivery_rush': {
        this.activeEvent = {
          id: 'delivery_rush',
          name: '外卖爆单潮!',
          subtitle: '赶单骑手涌来，每单额外 +¥25 急单赏金!',
          remaining: 14,
          duration: 14,
          bannerTimer: 3.0,
        };
        this.rushWaveCounter += 1;
        // Spawn up to 2 extra rush riders quickly
        const firstSpawned = this.spawnCustomer({
          archetype: 'rider',
          isRushRider: true,
          allowOverflowToMaxSlots: true,
        });
        if (!firstSpawned) {
          this.pendingSpawns.push({ delay: 0.2, archetype: 'rider', isRushRider: true });
        }
        this.pendingSpawns.push({ delay: 2.0, archetype: 'rider', isRushRider: true });
        break;
      }

      case 'vlogger_spotlight': {
        this.activeEvent = {
          id: 'vlogger_spotlight',
          name: '探店博主空降!',
          subtitle: '献上完美金脆，引爆 12 秒流量 FEVER!',
          remaining: 15,
          duration: 15,
          bannerTimer: 3.2,
        };
        const spawned = this.spawnCustomer({
          archetype: 'vlogger',
          allowOverflowToMaxSlots: true,
        });
        if (!spawned) {
          this.pendingSpawns.push({ delay: 0.2, archetype: 'vlogger' });
        }
        break;
      }

      case 'power_flicker': {
        this.activeEvent = {
          id: 'power_flicker',
          name: '小巷电压不稳!',
          subtitle: '应急灯闪亮，摸黑出餐每单 +¥10 勇气小费!',
          remaining: 7,
          duration: 7,
          bannerTimer: 2.8,
        };
        this.powerDim = 0.65;
        break;
      }

      case 'patrol_uncle': {
        this.activeEvent = {
          id: 'patrol_uncle',
          name: '夜巡保安叔路过!',
          subtitle: '照顾夜摊生意，出餐送 +¥25 与 +6 口碑!',
          remaining: 16,
          duration: 16,
          bannerTimer: 3.0,
        };
        const spawned = this.spawnCustomer({
          archetype: 'jogger',
          isPatrolUncle: true,
          allowOverflowToMaxSlots: true,
        });
        if (!spawned) {
          this.pendingSpawns.push({ delay: 0.2, archetype: 'jogger', isPatrolUncle: true });
        }
        break;
      }
    }
  }

  private shooPigeonInternal(byHelper: boolean): void {
    this.pigeon.phase = 'shooed';
    this.pigeonExitTimer = 0;

    this.shiftEventBonus += PIGEON_SHOO_BONUS;
    this.recomputeEarnings();
    this.save.totalPigeonsShooed += 1;
    this.unlockAchievement('pigeon_guard');

    this.emitAudio({ type: 'pigeon_shoo' });
    this.emitFx({ type: 'feathers', xNorm: this.pigeon.xNorm, yNorm: this.pigeon.yNorm });
    this.emitFx({
      type: 'floating_text',
      xNorm: this.pigeon.xNorm,
      yNorm: this.pigeon.yNorm - 0.05,
      text: byHelper ? `鸡王轰飞肥鸽! +¥${PIGEON_SHOO_BONUS}` : `成功防鸽! +¥${PIGEON_SHOO_BONUS}`,
      color: '#ffe41e',
      big: true,
    });

    if (byHelper) {
      this.helperAnimTimer = 2.2;
      this.helperSpeech = '鸡王出击! 肥鸽子休想抢鸡排!';
      this.emitFx({ type: 'helper_action', text: '鸡王自动赶走肥鸽子!' });
    }
  }

  // ==================== Customer Spawning ====================

  private spawnCustomer(opts?: {
    archetype?: CustomerArchetypeId;
    isRain?: boolean;
    isRushRider?: boolean;
    isPatrolUncle?: boolean;
    allowOverflowToMaxSlots?: boolean;
  }): boolean {
    const maxSlots = opts?.allowOverflowToMaxSlots
      ? MAX_CUSTOMERS
      : this.dayConfig.maxConcurrentCustomers;

    let slotIndex = -1;
    for (let i = 0; i < Math.min(MAX_CUSTOMERS, maxSlots); i++) {
      if (this.customers[i] === null) {
        slotIndex = i;
        break;
      }
    }
    if (slotIndex < 0) return false;

    const archetypeId = opts?.archetype ?? this.pickWeightedArchetype();
    const def = CUSTOMER_ARCHETYPES[archetypeId];
    const isRainCustomer = Boolean(opts?.isRain || this.activeEvent?.id === 'night_rain');

    const order = opts?.isPatrolUncle
      ? this.generatePatrolOrder()
      : this.generateOrderForArchetype(archetypeId);

    const neonLv = Math.max(0, Math.min(3, this.save.upgrades.neon_sign));
    const patienceScale =
      NEON_PATIENCE_MULT[neonLv] * (this.difficulty === 'hard' ? 0.88 : 1.0);
    const multiGrace = Math.max(0, order.items.length - 1) * 5;
    const basePatience = opts?.isPatrolUncle ? 42 : def.patienceSec;
    const maxPatience = Math.round((basePatience * patienceScale + multiGrace) * 10) / 10;

    const id = this.nextCustomerId++;
    const customer: CustomerEntity = {
      id,
      slotIndex,
      archetype: archetypeId,
      name: opts?.isPatrolUncle ? '老王保安叔' : def.name,
      title: opts?.isPatrolUncle ? '夜巡保安' : def.title,
      orderName: order.orderName,
      isHiddenCombo: order.isHiddenCombo,
      isRainCustomer,
      items: order.items,
      patience: maxPatience,
      maxPatience,
      mood: 'happy',
      dialogue: opts?.isPatrolUncle
        ? '巡逻路过闻着太香了，老板来份热的!'
        : this.pickRandom(def.greetings),
      baseReward: order.baseReward,
      tipMultiplier: def.tipMultiplier,
      reputationReward: def.reputationReward,
      enterAnim: 0,
      leaveAnim: 0,
      leaving: false,
      satisfied: false,
      pulseTimer: 0,
    };

    this.customers[slotIndex] = customer;
    if (opts?.isPatrolUncle) {
      this.patrolCustomerIds.add(id);
    }
    if (opts?.isRushRider) {
      this.rushRiderIds.add(id);
    }
    return true;
  }

  private pickWeightedArchetype(): CustomerArchetypeId {
    const effectiveDay = this.mode === 'endless' ? Math.max(4, this.day + 2) : this.day;
    const eligible = (Object.keys(CUSTOMER_ARCHETYPES) as CustomerArchetypeId[]).filter(
      (id) => CUSTOMER_ARCHETYPES[id].minDay <= effectiveDay,
    );
    let totalWeight = 0;
    for (const id of eligible) {
      totalWeight += CUSTOMER_ARCHETYPES[id].weight;
    }
    let roll = this.rng() * totalWeight;
    for (const id of eligible) {
      roll -= CUSTOMER_ARCHETYPES[id].weight;
      if (roll <= 0) {
        return id;
      }
    }
    return eligible[0] ?? 'coder';
  }

  private generatePatrolOrder(): {
    items: OrderRequirement[];
    orderName: string;
    isHiddenCombo: boolean;
    baseReward: number;
  } {
    // Simple comforting order: cutlet (or sausage if unlocked and lucky)
    if (this.save.upgrades.unlock_sausage >= 1 && this.rng() < 0.45) {
      return {
        items: [{ food: 'sausage', seasoning: null, fulfilled: false }],
        orderName: FOODS.sausage.shortName,
        isHiddenCombo: false,
        baseReward: FOODS.sausage.price,
      };
    }
    const seasoning: SeasoningKind = this.rng() < 0.5 ? 'salt_pepper' : 'cumin';
    return {
      items: [{ food: 'cutlet', seasoning, fulfilled: false }],
      orderName: FOODS.cutlet.shortName,
      isHiddenCombo: false,
      baseReward: FOODS.cutlet.price,
    };
  }

  private generateOrderForArchetype(archetypeId: CustomerArchetypeId): {
    items: OrderRequirement[];
    orderName: string;
    isHiddenCombo: boolean;
    baseReward: number;
  } {
    const def = CUSTOMER_ARCHETYPES[archetypeId];
    const requirePerfect = Boolean(def.requirePerfect);

    // Check eligible hidden combos
    const unlockedCombos = HIDDEN_COMBOS.filter((combo) =>
      combo.requiredUpgrades.every((u) => this.save.upgrades[u] >= 1),
    );
    const comboChance = archetypeId === 'superfan' ? 0.55 : 0.24;
    if (unlockedCombos.length > 0 && this.rng() < comboChance) {
      const chosen = this.pickRandom(unlockedCombos);
      const items: OrderRequirement[] = chosen.items.map((entry) => ({
        food: entry.food,
        seasoning: entry.seasoning,
        requirePerfect:
          requirePerfect &&
          (FOODS[entry.food].category === 'fried' || FOODS[entry.food].category === 'burger')
            ? true
            : undefined,
        fulfilled: false,
      }));
      const sumPrice = items.reduce((acc, it) => acc + FOODS[it.food].price, 0);
      return {
        items,
        orderName: chosen.name,
        isHiddenCombo: true,
        baseReward: Math.round(sumPrice * chosen.bonusMultiplier),
      };
    }

    // Build standard order
    const friedPool: FriedFoodKind[] = ['cutlet'];
    if (this.save.upgrades.unlock_drumstick_nuggets >= 1) {
      friedPool.push('drumstick', 'nuggets');
    }
    const mainPool: Array<FriedFoodKind | 'burger'> = [...friedPool];
    if (this.save.upgrades.unlock_burger >= 1) {
      mainPool.push('burger');
    }

    const pickSeasoning = (): SeasoningKind => {
      if (archetypeId === 'tipsy' && this.rng() < 0.55) {
        return 'devil_chili';
      }
      return this.pickRandom(SEASONING_LIST);
    };

    const primaryFood = this.pickRandom(mainPool);
    const items: OrderRequirement[] = [
      {
        food: primaryFood,
        seasoning: FOODS[primaryFood].needsSeasoning ? pickSeasoning() : null,
        requirePerfect: requirePerfect ? true : undefined,
        fulfilled: false,
      },
    ];

    const hasSausage = this.save.upgrades.unlock_sausage >= 1;
    const hasDrinks = this.save.upgrades.unlock_drinks >= 1;
    const drinkPool: Array<'plum_juice' | 'lemon_tea'> = ['plum_juice', 'lemon_tea'];

    // Second item roll
    if (this.rng() < this.dayConfig.multiItemChance) {
      const secondaryPool: FoodKind[] = [];
      if (hasSausage) secondaryPool.push('sausage', 'sausage');
      if (hasDrinks) secondaryPool.push('plum_juice', 'lemon_tea');
      if (secondaryPool.length === 0) {
        secondaryPool.push(...friedPool);
      } else if (this.rng() < 0.25) {
        secondaryPool.push(...friedPool);
      }

      const secondFood = this.pickRandom(secondaryPool);
      items.push({
        food: secondFood,
        seasoning: FOODS[secondFood].needsSeasoning ? pickSeasoning() : null,
        fulfilled: false,
      });

      // Third item roll on busier nights when both sides & drinks are available
      if (
        hasSausage &&
        hasDrinks &&
        this.dayConfig.multiItemChance >= 0.5 &&
        this.rng() < this.dayConfig.multiItemChance * 0.45
      ) {
        const alreadyHasSausage = items.some((i) => i.food === 'sausage');
        const thirdFood: FoodKind = alreadyHasSausage ? this.pickRandom(drinkPool) : 'sausage';
        items.push({
          food: thirdFood,
          seasoning: null,
          fulfilled: false,
        });
      }
    }

    const baseReward = items.reduce((acc, it) => acc + FOODS[it.food].price, 0);
    const orderName =
      items.length === 1
        ? FOODS[items[0].food].shortName
        : `${FOODS[items[0].food].shortName}套餐`;

    return {
      items,
      orderName,
      isHiddenCombo: false,
      baseReward,
    };
  }

  // ==================== Matching & Helpers ====================

  private findServeMatches(customer: CustomerEntity): ServeMatch[] {
    const matches: ServeMatch[] = [];
    const usedPlating = new Set<number>();
    let availSausage = this.sausages.unlocked ? this.sausages.readyCount : 0;
    let availPlum = this.drinks.plum_juice.unlocked ? this.drinks.plum_juice.readyCount : 0;
    let availLemon = this.drinks.lemon_tea.unlocked ? this.drinks.lemon_tea.readyCount : 0;

    for (let reqIdx = 0; reqIdx < customer.items.length; reqIdx++) {
      const req = customer.items[reqIdx];
      if (req.fulfilled) continue;

      if (req.food === 'sausage') {
        if (availSausage > 0) {
          availSausage -= 1;
          matches.push({ reqIdx, source: 'sausage' });
        }
        continue;
      }

      if (req.food === 'plum_juice') {
        if (availPlum > 0) {
          availPlum -= 1;
          matches.push({ reqIdx, source: 'plum_juice' });
        }
        continue;
      }

      if (req.food === 'lemon_tea') {
        if (availLemon > 0) {
          availLemon -= 1;
          matches.push({ reqIdx, source: 'lemon_tea' });
        }
        continue;
      }

      // Fried food or burger from plating tray
      let bestIdx = -1;
      let bestScore = -1;
      for (let pIdx = 0; pIdx < this.plating.length; pIdx++) {
        if (usedPlating.has(pIdx)) continue;
        const item = this.plating[pIdx];
        if (item.food !== req.food) continue;
        if (req.seasoning !== null && item.seasoning !== req.seasoning) continue;
        if (req.food === 'burger' && item.seasoning !== null) continue;

        const score = qualityScore(item.quality);
        if (score > bestScore) {
          bestScore = score;
          bestIdx = pIdx;
        }
      }

      if (bestIdx >= 0) {
        usedPlating.add(bestIdx);
        matches.push({ reqIdx, source: 'plating', platingIndex: bestIdx });
      }
    }

    return matches;
  }

  private findAutoSeasoningFor(food: FriedFoodKind): SeasoningKind | null {
    // First pass: find a customer need not already covered on the plating tray
    let fallbackSeasoning: SeasoningKind | null = null;
    for (const c of this.customers) {
      if (!c || c.leaving || c.satisfied) continue;
      for (const req of c.items) {
        if (req.fulfilled || req.food !== food || req.seasoning === null) continue;
        if (fallbackSeasoning === null) {
          fallbackSeasoning = req.seasoning;
        }
        const alreadyCovered = this.plating.some(
          (p) => p.food === food && p.seasoning === req.seasoning,
        );
        if (!alreadyCovered) {
          return req.seasoning;
        }
      }
    }
    return fallbackSeasoning;
  }

  private refreshPlatingMatchedFlags(): void {
    for (const p of this.plating) {
      p.matched = false;
    }
    for (const c of this.customers) {
      if (!c || c.leaving || c.satisfied) continue;
      const matches = this.findServeMatches(c);
      for (const m of matches) {
        if (m.source === 'plating' && m.platingIndex !== undefined && this.plating[m.platingIndex]) {
          this.plating[m.platingIndex].matched = true;
        }
      }
    }
  }

  private buildMissingServeHint(customer: CustomerEntity): string {
    const firstMissing = customer.items.find((i) => !i.fulfilled);
    if (!firstMissing) return '餐品还没准备好!';

    if (firstMissing.seasoning !== null) {
      const hasUnseasoned = this.plating.some(
        (p) => p.food === firstMissing.food && p.seasoning === null,
      );
      if (hasUnseasoned) {
        return `还没撒${SEASONINGS[firstMissing.seasoning].shortName}粉!`;
      }
    }
    return `还缺${FOODS[firstMissing.food].shortName}!`;
  }

  private computeTutorialHint(): string {
    if (this.phase !== 'playing') return '';
    if (this.mode !== 'story' || this.day !== 1) return '';

    if (
      this.pigeon.active &&
      (this.pigeon.phase === 'swooping' || this.pigeon.phase === 'stealing')
    ) {
      return '⚠️ 快点柜台上的肥鸽子把它轰走! 护食奖 +¥15';
    }

    if (this.serveCount >= 3) {
      return '';
    }

    // Step 4: ready to serve
    for (let i = 0; i < this.customers.length; i++) {
      const readiness = this.canServeCustomer(i);
      if (readiness.readyAll || readiness.readyPartial) {
        return '④ 点亮绿框的顾客头像，一键装袋收钱！';
      }
    }

    // Step 3: unseasoned fried item on plating tray
    const unseasoned = this.plating.find(
      (item) => FOODS[item.food].needsSeasoning && item.seasoning === null,
    );
    if (unseasoned) {
      const wanted = this.findAutoSeasoningFor(unseasoned.food as FriedFoodKind);
      if (wanted) {
        return `③ 点下方【${SEASONINGS[wanted].shortName}】粉罐撒上顾客要的口味！`;
      }
      return '③ 点下方粉罐撒上顾客要的口味！';
    }

    // Step 2: something is frying
    const activeFryer = this.fryers.find((f) => f.unlocked && f.food !== null);
    if (activeFryer) {
      if (activeFryer.quality === 'burnt') {
        return '⚠️ 炸糊啦！点油锅倒掉重新下锅';
      }
      if (activeFryer.quality === 'perfect' || activeFryer.quality === 'good') {
        return '② 就是现在！点油锅咔嚓起锅！';
      }
      return '② 等进度条进金黄区，点油锅咔嚓起锅！';
    }

    // Out of flour
    if (this.flourStock <= 0) {
      return '裹粉用完啦！点【裹粉盆】一键补满';
    }

    // Step 1: drop cutlet into fryer
    return '① 点左下【大鸡排】裹粉下油锅！';
  }

  // ==================== Settlement ====================

  private finishShift(): ShiftSummary {
    if (this.phase === 'settlement' && this.lastSummary) {
      return this.getLastSummary()!;
    }

    this.recomputeEarnings();
    const netProfit = this.shiftEarnings;

    const target = this.dayConfig.targetEarnings;
    const ratio = target > 0 ? netProfit / target : 1;
    let rank: ShiftRank;
    if ((ratio >= 1.35 && this.lostCount <= 1) || ratio >= 1.55) {
      rank = 'S';
    } else if (ratio >= 1.0) {
      rank = 'A';
    } else if (ratio >= 0.65) {
      rank = 'B';
    } else {
      rank = 'C';
    }

    // End-of-shift achievement checks
    if (this.maxCombo >= 5) this.unlockAchievement('combo_5');
    if (this.maxCombo >= 10) this.unlockAchievement('combo_10');
    if (this.mode === 'story' && this.day >= 3) this.unlockAchievement('day3_clear');
    if (this.mode === 'story' && this.day >= STORY_DAYS.length) this.unlockAchievement('story_king');
    if (netProfit >= 320) this.unlockAchievement('rich_stall');

    const storyCompleted = this.mode === 'story' && this.day >= STORY_DAYS.length;

    if (this.mode === 'story') {
      const nextDay = Math.min(STORY_DAYS.length, this.day + 1);
      if (nextDay > this.save.day) {
        this.save.day = nextDay;
      }
      if (this.save.day > this.save.highestDay) {
        this.save.highestDay = this.save.day;
      }
    } else {
      if (netProfit > this.save.endlessBestScore) {
        this.save.endlessBestScore = netProfit;
      }
      if (this.maxCombo > this.save.endlessBestCombo) {
        this.save.endlessBestCombo = this.maxCombo;
      }
    }

    const summary: ShiftSummary = {
      day: this.day,
      mode: this.mode,
      difficulty: this.difficulty,
      grossIncome: this.shiftGrossIncome,
      tipIncome: this.shiftTipIncome,
      eventBonus: this.shiftEventBonus,
      wastePenalty: this.wastePenalty,
      netProfit,
      customersServed: this.serveCount,
      customersLost: this.lostCount,
      perfectPulls: this.perfectCount,
      maxCombo: this.maxCombo,
      reputationDelta: this.shiftRepDelta,
      rank,
      diaryLine: this.pickDiaryLine(rank, storyCompleted),
      newAchievements: [...this.shiftNewAchievements],
      storyCompleted,
    };

    this.lastSummary = summary;
    this.phase = 'settlement';
    this.activeEvent = null;
    this.powerDim = 0;
    this.pigeon.active = false;
    this.emitAudio({ type: 'night_end', rank });
    saveGame(this.save);

    return this.getLastSummary()!;
  }

  private pickDiaryLine(rank: ShiftRank, storyCompleted: boolean): string {
    if (storyCompleted) {
      return '七夜霓虹不眠，街角那句「就爱这块正新鸡排」已成全城宵夜传奇！';
    }
    if (rank === 'S') {
      return `今晚油温拉满，${this.perfectCount}次咔嚓金脆让整条夜市街都飘着鸡排香！`;
    }
    if (rank === 'A') {
      return '雨夜烟火气正旺，热腾腾的鸡排和笑声把街角点得透亮。';
    }
    if (rank === 'B') {
      return '稳扎稳打收摊点钞，明晚升级装备继续把香气传到巷口！';
    }
    return '今晚手忙脚乱交了点学费，擦亮炸篮明晚一定把节奏找回来！';
  }

  // ==================== Low-Level Utilities ====================

  private initStationsFromUpgrades(startingShift: boolean): void {
    this.fryers = [];
    for (let i = 0; i < MAX_FRYERS; i++) {
      this.fryers.push({
        id: i,
        unlocked: i === 0 || this.save.upgrades.dual_fryer >= i,
        food: null,
        progress: 0,
        elapsed: 0,
        duration: 0,
        quality: 'raw',
        dropAnim: 0,
      });
    }

    const sausageUnlocked = this.save.upgrades.unlock_sausage >= 1;
    this.sausages = {
      unlocked: sausageUnlocked,
      readyCount: startingShift && sausageUnlocked ? 1 : 0,
      maxCount: MAX_SAUSAGES,
      cookProgress: 0,
    };

    const drinksUnlocked = this.save.upgrades.unlock_drinks >= 1;
    this.drinks = {
      plum_juice: {
        kind: 'plum_juice',
        unlocked: drinksUnlocked,
        fillProgress: 0,
        pouring: false,
        readyCount: 0,
        maxReady: MAX_DRINK_READY,
      },
      lemon_tea: {
        kind: 'lemon_tea',
        unlocked: drinksUnlocked,
        fillProgress: 0,
        pouring: false,
        readyCount: 0,
        maxReady: MAX_DRINK_READY,
      },
    };
  }

  private syncEquipmentUnlockState(): void {
    for (let i = 0; i < this.fryers.length; i++) {
      this.fryers[i].unlocked = i === 0 || this.save.upgrades.dual_fryer >= i;
    }
    this.sausages.unlocked = this.save.upgrades.unlock_sausage >= 1;
    this.drinks.plum_juice.unlocked = this.save.upgrades.unlock_drinks >= 1;
    this.drinks.lemon_tea.unlocked = this.save.upgrades.unlock_drinks >= 1;
  }

  private clearFryerSlot(slot: FryerSlot): void {
    slot.food = null;
    slot.progress = 0;
    slot.elapsed = 0;
    slot.duration = 0;
    slot.quality = 'raw';
    slot.dropAnim = 0;
  }

  private fixSelectedPlatingIndex(): void {
    if (this.plating.length === 0) {
      this.selectedPlatingIndex = -1;
    } else if (this.selectedPlatingIndex < 0 || this.selectedPlatingIndex >= this.plating.length) {
      this.selectedPlatingIndex = this.plating.length - 1;
    }
  }

  private updateCustomerMood(c: CustomerEntity): void {
    if (c.satisfied) {
      c.mood = 'ecstatic';
      return;
    }
    if (c.leaving) {
      c.mood = 'angry';
      return;
    }
    const ratio = c.maxPatience > 0 ? c.patience / c.maxPatience : 0;
    if (ratio > 0.62) {
      c.mood = 'happy';
    } else if (ratio > 0.3) {
      c.mood = 'waiting';
    } else {
      c.mood = 'impatient';
    }
  }

  private countActiveCustomers(): number {
    let count = 0;
    for (const c of this.customers) {
      if (c && !c.leaving) count += 1;
    }
    return count;
  }

  private computeBaseRainIntensity(day: number, mode: GameMode): number {
    if (mode === 'story') {
      if (day === 6) return 0.52;
      if (day === 3) return 0.32;
    }
    return 0.15;
  }

  private getOrCreateMetrics(customerId: number): CustomerOrderMetrics {
    let m = this.customerMetrics.get(customerId);
    if (!m) {
      m = {
        perfectItems: 0,
        goodItems: 0,
        overcookedItems: 0,
        failedRequirePerfect: false,
        seasonedItems: 0,
        seasoningBonusFlat: 0,
      };
      this.customerMetrics.set(customerId, m);
    }
    return m;
  }

  private unlockAchievement(id: string): void {
    if (this.save.achievements.includes(id)) return;
    this.save.achievements.push(id);
    if (!this.shiftNewAchievements.includes(id)) {
      this.shiftNewAchievements.push(id);
    }
  }

  private pickRandom<T>(arr: readonly T[]): T {
    const idx = Math.min(arr.length - 1, Math.floor(this.rng() * arr.length));
    return arr[idx];
  }

  private emitAudio(cue: AudioCue): void {
    this.audioQueue.push(cue);
  }

  private emitFx(fx: VisualEffectEvent): void {
    this.fxQueue.push(fx);
  }
}
