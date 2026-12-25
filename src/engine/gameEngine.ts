import {
  BOSS_DEFINITIONS,
  createDefaultUpgrades,
  CUSTOMER_ARCHETYPES,
  FOODS,
  getBossForDay,
  getDayConfig,
  HEAT_LEVELS,
  HIDDEN_COMBOS,
  META_TALENT_MAP,
  NIGHT_CONTRACTS,
  NORMAL_CONTRACT_POOL,
  ROGUE_CARD_MAP,
  ROGUE_CARDS,
  SEASONING_LIST,
  SEASONINGS,
  STARTER_MAP,
  STORY_DAYS,
  UPGRADE_MAP,
  type DayConfig,
} from '../config/gameData';
import type {
  ActiveEventState,
  ActiveRunSave,
  AudioCue,
  BossId,
  BossState,
  BuildSummary,
  ContractOfferState,
  CustomerArchetypeId,
  CustomerEntity,
  DifficultyMode,
  DraftState,
  DrinkSlot,
  FoodKind,
  FriedFoodKind,
  FryerQuality,
  FryerSlot,
  GameMode,
  GamePhase,
  HeatLevel,
  HitboxAction,
  HudSnapshot,
  MetaData,
  MetaTalentId,
  NightContractId,
  OrderRequirement,
  PigeonState,
  PlatedItem,
  RandomEventId,
  RascalMischiefState,
  RogueArchetype,
  RogueCardDef,
  RogueCardId,
  RunOverSummary,
  SausageRollerState,
  SaveData,
  SeasoningKind,
  ShiftRank,
  ShiftSummary,
  StarterId,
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
  phoenixItems: number;
  failedRequirePerfect: boolean;
  seasonedItems: number;
  seasoningBonusFlat: number;
  hasDevilChili: boolean;
  hasPlumOrCumin: boolean;
  lastSeasoning: SeasoningKind | null;
  sausagesServed: number;
  drinksServed: number;
  burgersServed: number;
  hadMidasTray: boolean;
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
const RASCAL_MISCHIEF_TIME = 3.6;
const RASCAL_HELPER_FLICK_TIME = 1.1;
const CHAOS_TAMER_INTERCEPT_TIME = 0.45;
const MAX_SIM_STEP = 0.05;

const THERMO_BURN_SLOWDOWN = [1.0, 0.62, 0.42, 0.25] as const;
const NEON_TIP_BONUS = [1.0, 1.15, 1.3, 1.5] as const;
const NEON_PATIENCE_MULT = [1.0, 1.18, 1.28, 1.38] as const;
const STARTING_CASH_BONUS = [0, 35, 75, 120] as const;
const RARITY_LUCK_BONUS = [0, 0.06, 0.12, 0.2] as const;
const EMBLEM_BOOST_MULT = [1.0, 1.15, 1.35] as const;

const CURSED_CARD_IDS: RogueCardId[] = [
  'curse_glass_patience',
  'curse_inferno_vat',
  'curse_spicy_tyrant',
  'curse_greed_bell',
];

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

function createInactiveRascal(): RascalMischiefState {
  return {
    active: false,
    phase: 'incoming',
    targetStation: 'flour',
    targetFryerIndex: -1,
    timer: 0,
    maxTime: RASCAL_MISCHIEF_TIME,
    xNorm: 0.16,
    yNorm: 0.72,
    taunt: '',
  };
}

export class GameEngine {
  private save: SaveData;
  private rng: () => number;

  private phase: GamePhase = 'title';
  private mode: GameMode = 'story';
  private difficulty: DifficultyMode = 'normal';
  private heat: HeatLevel = 0;
  private starterId: StarterId = 'classic_flame';
  private day = 1;
  private dayConfig: DayConfig;

  // Run-scoped Rogue-like state
  private runActive = false;
  private hearts = 3;
  private maxHearts = 3;
  private cards: Partial<Record<RogueCardId, number>> = {};
  private activeContract: NightContractId | null = null;
  private draftState: DraftState | null = null;
  private contractOffer: ContractOfferState | null = null;
  private bossesDefeated: BossId[] = [];
  private nightsCleared = 0;
  private pendingNextDay = 2;
  private runMaxCombo = 0;
  private runTotalServed = 0;
  private runTotalEarned = 0;
  private runContractEmblems = 0;
  private runNewlyUnlockedLegendaries: RogueCardId[] = [];
  private emblemsAlreadyAwardedInRun = 0;
  private runOverSummary: RunOverSummary | null = null;

  // Shift clock & economy
  private shiftDuration = 60;
  private timeRemaining = 60;
  private shiftElapsed = 0;

  private moneyAtShiftStart = 0;
  private shiftGrossIncome = 0;
  private shiftTipIncome = 0;
  private shiftEventBonus = 0;
  private shiftContractBonus = 0;
  private wastePenalty = 0;
  private shiftEarnings = 0;
  private shiftRepDelta = 0;

  // Combo, Fever, Weather, Synergy Counters
  private combo = 0;
  private maxCombo = 0;
  private feverTimer = 0;
  private patienceFreezeTimer = 0;
  private rainIntensity = 0.25;
  private baseRainIntensity = 0.15;
  private powerDim = 0;
  private stormFlickerTimer = 0;

  // Per-shift card counters
  private flashFryCooldown = 0;
  private chainExplosionCounter = 0;
  private devilChiliOrderCount = 0;
  private contagionFlavor: SeasoningKind | null = null;
  private contagionCustomerIds = new Set<number>();
  private extraPigeonTimer = 24;

  // Stations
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

  // Customers & Bosses
  private customers: Array<CustomerEntity | null> = [null, null, null];
  private nextCustomerId = 1;
  private nextSpawnTimer = 0.8;
  private customerMetrics = new Map<number, CustomerOrderMetrics>();
  private patrolCustomerIds = new Set<number>();
  private rushRiderIds = new Set<number>();

  private boss: BossState | null = null;
  private bossSpawnsThisShift = 0;
  private rascal: RascalMischiefState = createInactiveRascal();
  private rascalSpawnTimer = 10.5;
  private rascalExitTimer = 0;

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
    this.heat = this.save.meta.selectedHeat;
    this.starterId = this.save.meta.selectedStarter;
    this.day = this.save.day;
    this.maxHearts = 3 + (this.save.meta.talents.extra_heart ?? 0);
    this.hearts = this.maxHearts;

    if (this.save.activeRun && this.save.activeRun.active) {
      this.hydrateFromActiveRun(this.save.activeRun);
    }

    this.dayConfig = getDayConfig(
      this.day,
      this.mode === 'endless',
      this.difficulty === 'hard',
      this.heat,
    );
    this.moneyAtShiftStart = this.save.money;
    this.initStationsFromUpgrades(false);
  }

  // ==================== Public Queries ====================

  getSnapshot(): HudSnapshot {
    this.refreshPlatingMatchedFlags();
    const totalCardCount = Object.values(this.cards).reduce((acc, v) => acc + (v ?? 0), 0);
    return {
      phase: this.phase,
      mode: this.mode,
      difficulty: this.difficulty,
      heat: this.heat,
      starterId: this.starterId,
      day: this.day,
      act: this.dayConfig.act,
      dayTitle: this.dayConfig.title,
      timeRemaining: this.timeRemaining,
      shiftDuration: this.shiftDuration,
      money: this.save.money,
      shiftEarnings: this.shiftEarnings,
      nightQuota: this.dayConfig.nightQuota,
      hearts: this.hearts,
      maxHearts: this.maxHearts,
      reputation: this.save.reputation,
      combo: this.combo,
      maxCombo: this.maxCombo,
      feverTimer: this.feverTimer,
      rainIntensity: this.rainIntensity,
      powerDim: this.powerDim,
      flourStock: this.flourStock,
      maxFlourStock: this.maxFlourStock,
      activeEvent: this.activeEvent ? { ...this.activeEvent } : null,
      activeContract: this.activeContract,
      boss: this.boss ? { ...this.boss } : null,
      rascal: { ...this.rascal },
      draft: this.draftState
        ? { ...this.draftState, options: [...this.draftState.options] }
        : null,
      contractOffer: this.contractOffer
        ? {
            ...this.contractOffer,
            options: [this.contractOffer.options[0], this.contractOffer.options[1]],
          }
        : null,
      cards: { ...this.cards },
      totalCardCount,
      starEmblems: this.save.meta.starEmblems,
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

  getMetaData(): MetaData {
    const cloned = cloneSaveData(this.save);
    return cloned.meta;
  }

  getBuildSummary(): BuildSummary {
    const cardsList: Array<{ id: RogueCardId; stacks: number }> = [];
    const archetypeCounts: Record<RogueArchetype, number> = {
      blaze: 0,
      spice: 0,
      side: 0,
      curse: 0,
      flex: 0,
    };
    let totalCards = 0;

    for (const cardDef of ROGUE_CARDS) {
      const stacks = this.cards[cardDef.id] ?? 0;
      if (stacks > 0) {
        cardsList.push({ id: cardDef.id, stacks });
        archetypeCounts[cardDef.archetype] += stacks;
        totalCards += stacks;
      }
    }

    let dominantArchetype: RogueArchetype | null = null;
    let bestCount = 0;
    for (const arch of ['blaze', 'spice', 'side', 'curse', 'flex'] as const) {
      if (archetypeCounts[arch] > bestCount) {
        bestCount = archetypeCounts[arch];
        dominantArchetype = arch;
      }
    }

    return {
      starterId: this.starterId,
      heat: this.heat,
      activeContract: this.activeContract,
      cards: cardsList,
      totalCards,
      archetypeCounts,
      dominantArchetype,
      upgrades: { ...this.save.upgrades },
    };
  }

  getLastSummary(): ShiftSummary | null {
    return this.lastSummary
      ? {
          ...this.lastSummary,
          newAchievements: [...this.lastSummary.newAchievements],
        }
      : null;
  }

  getRunOverSummary(): RunOverSummary | null {
    return this.runOverSummary
      ? {
          ...this.runOverSummary,
          bossesDefeated: [...this.runOverSummary.bossesDefeated],
          newlyUnlockedLegendaries: [...this.runOverSummary.newlyUnlockedLegendaries],
          cardsCollected: this.runOverSummary.cardsCollected.map((c) => ({ ...c })),
        }
      : null;
  }

  hasActiveRun(): boolean {
    return Boolean(this.save.activeRun && this.save.activeRun.active && this.save.activeRun.hearts > 0);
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
    const goodStart = Number((0.54 - lv * 0.02).toFixed(4));
    let perfectStart = Number((0.63 - lv * 0.02).toFixed(4));
    let perfectEnd = Number((0.77 + lv * 0.02).toFixed(4));
    const goodEnd = Number((0.86 + lv * 0.02).toFixed(4));

    // Blade Razor Edge narrows the perfect window by 18% around its center
    if (this.getCardStacks('blaze_razor_edge') > 0) {
      const center = (perfectStart + perfectEnd) * 0.5;
      const halfWidth = (perfectEnd - perfectStart) * 0.5 * 0.82;
      perfectStart = Number((center - halfWidth).toFixed(4));
      perfectEnd = Number((center + halfWidth).toFixed(4));
    }

    return {
      goodStart,
      perfectStart,
      perfectEnd,
      goodEnd,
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

  // ==================== Meta Progression Controls ====================

  selectStarter(starterId: StarterId): boolean {
    if (!(starterId in STARTER_MAP)) return false;
    if (!this.save.meta.unlockedStarters.includes(starterId)) return false;
    this.save.meta.selectedStarter = starterId;
    if (!this.runActive) {
      this.starterId = starterId;
    }
    this.emitAudio({ type: 'ui_click' });
    saveGame(this.save);
    return true;
  }

  unlockStarter(starterId: StarterId): { ok: boolean; reason?: string } {
    const def = STARTER_MAP[starterId];
    if (!def) {
      return { ok: false, reason: '未知开局身份' };
    }
    if (this.save.meta.unlockedStarters.includes(starterId)) {
      return { ok: false, reason: '已解锁' };
    }
    if (this.save.meta.starEmblems < def.unlockCost) {
      return { ok: false, reason: '鸡王星徽不足' };
    }
    this.save.meta.starEmblems -= def.unlockCost;
    this.save.meta.unlockedStarters.push(starterId);
    this.save.meta.selectedStarter = starterId;
    if (!this.runActive) {
      this.starterId = starterId;
    }
    this.emitAudio({ type: 'upgrade_buy' });
    saveGame(this.save);
    return { ok: true };
  }

  buyMetaTalent(talentId: MetaTalentId): { ok: boolean; reason?: string } {
    const def = META_TALENT_MAP[talentId];
    if (!def) {
      return { ok: false, reason: '未知传承天赋' };
    }
    const lv = this.save.meta.talents[talentId] ?? 0;
    if (lv >= def.maxLevel) {
      return { ok: false, reason: '已升至满级' };
    }
    const cost = def.costs[lv];
    if (this.save.meta.starEmblems < cost) {
      return { ok: false, reason: '鸡王星徽不足' };
    }
    this.save.meta.starEmblems -= cost;
    this.save.meta.talents[talentId] = lv + 1;
    this.emitAudio({ type: 'upgrade_buy' });
    saveGame(this.save);
    return { ok: true };
  }

  setHeat(heat: HeatLevel): void {
    const clamped = Math.min(3, Math.max(0, Math.floor(heat))) as HeatLevel;
    this.save.meta.selectedHeat = clamped;
    if (!this.runActive) {
      this.heat = clamped;
    }
    saveGame(this.save);
  }

  // ==================== v2 Run Lifecycle & Navigation ====================

  startNewRun(options?: {
    starterId?: StarterId;
    heat?: HeatLevel;
    mode?: GameMode;
    startDay?: number;
  }): void {
    const requestedStarter = options?.starterId ?? this.save.meta.selectedStarter;
    const validStarter: StarterId = this.save.meta.unlockedStarters.includes(requestedStarter)
      ? requestedStarter
      : 'classic_flame';
    const chosenHeat =
      options?.heat !== undefined
        ? (Math.min(3, Math.max(0, Math.floor(options.heat))) as HeatLevel)
        : this.save.meta.selectedHeat;
    const startDay = options?.startDay ? Math.max(1, Math.floor(options.startDay)) : 1;
    const chosenMode: GameMode =
      options?.mode ?? (startDay > STORY_DAYS.length ? 'endless' : 'story');

    this.save.meta.selectedStarter = validStarter;
    this.save.meta.selectedHeat = chosenHeat;
    this.save.meta.runsPlayed += 1;

    this.runActive = true;
    this.starterId = validStarter;
    this.heat = chosenHeat;
    this.mode = chosenMode;
    this.day = startDay;
    this.pendingNextDay = startDay + 1;

    // Hearts from base + Meta extra_heart
    const extraHearts = this.save.meta.talents.extra_heart ?? 0;
    this.maxHearts = 3 + extraHearts;
    this.hearts = this.maxHearts;

    // Fresh run upgrades, cards, and economy
    const runUpgrades = createDefaultUpgrades();
    const runCards: Partial<Record<RogueCardId, number>> = {};
    const cashTalentLv = Math.max(0, Math.min(3, this.save.meta.talents.starting_cash ?? 0));
    let startCash = STARTING_CASH_BONUS[cashTalentLv];

    switch (validStarter) {
      case 'classic_flame':
        runUpgrades.thermo_basket = 1;
        startCash += 30;
        break;
      case 'devil_recipe':
        runCards.spice_devil_fever = 1;
        startCash += 45;
        break;
      case 'lucky_bell':
        runUpgrades.unlock_sausage = 1;
        runUpgrades.helper_king = 1;
        startCash += 55;
        break;
      case 'midnight_gambler': {
        runUpgrades.dual_fryer = 1;
        startCash += 30;
        const cursedPick = this.pickRandom(CURSED_CARD_IDS);
        runCards[cursedPick] = 1;
        if (cursedPick === 'curse_greed_bell') {
          startCash += 95;
        }
        break;
      }
    }

    this.cards = runCards;
    this.activeContract = null;
    this.draftState = null;
    this.contractOffer = null;
    this.bossesDefeated = [];
    this.nightsCleared = Math.max(0, startDay - 1);
    this.runMaxCombo = 0;
    this.runTotalServed = 0;
    this.runTotalEarned = 0;
    this.runContractEmblems = 0;
    this.runNewlyUnlockedLegendaries = [];
    this.emblemsAlreadyAwardedInRun = 0;
    this.runOverSummary = null;

    // Mirror active run into SaveData
    this.save.upgrades = runUpgrades;
    this.save.money = startCash;
    this.save.reputation = 0;
    this.save.day = startDay;
    if (startDay > this.save.highestDay) {
      this.save.highestDay = startDay;
    }

    this.startShift({ day: startDay, mode: chosenMode });
    this.syncActiveRunSave('playing');
    saveGame(this.save);
  }

  continueActiveRun(): void {
    const active = this.save.activeRun;
    if (!active || !active.active || active.hearts <= 0) {
      this.startNewRun();
      return;
    }

    this.hydrateFromActiveRun(active);
    this.runActive = true;
    this.runOverSummary = null;
    this.save.money = active.money;
    this.save.reputation = active.reputation;
    this.save.day = active.day;
    this.save.upgrades = { ...active.upgrades };
    this.moneyAtShiftStart = this.save.money;
    this.dayConfig = getDayConfig(
      this.day,
      this.mode === 'endless',
      this.difficulty === 'hard',
      this.heat,
    );
    this.initStationsFromUpgrades(false);

    switch (active.pendingStep) {
      case 'draft':
        if (this.draftState && this.draftState.options.length > 0) {
          this.phase = 'draft';
        } else {
          this.openDraftInternal();
        }
        break;
      case 'shop':
        this.phase = 'shop';
        break;
      case 'contract':
        if (this.contractOffer) {
          this.pendingNextDay = this.contractOffer.nextDay;
          this.phase = 'contract';
        } else {
          this.proceedFromShop();
        }
        break;
      case 'playing':
      default:
        this.startShift({ day: this.day, mode: this.mode });
        break;
    }
  }

  proceedFromSettlement(): void {
    const summary = this.lastSummary;
    if (!summary) {
      this.openDraftInternal();
      return;
    }

    if (summary.runFailed) {
      this.settleRunOver(false);
      return;
    }

    if (summary.storyCompleted) {
      this.settleRunOver(true);
      return;
    }

    this.openDraftInternal();
  }

  continueIntoEndless(): void {
    this.mode = 'endless';
    this.runActive = true;
    this.runOverSummary = null;
    this.pendingNextDay = Math.max(STORY_DAYS.length + 1, this.day + 1);
    this.openDraftInternal();
  }

  cashOutRun(): RunOverSummary {
    if (this.phase === 'run_over' && this.runOverSummary) {
      return this.getRunOverSummary()!;
    }
    return this.settleRunOver(false);
  }

  pickDraftCard(cardId: RogueCardId): boolean {
    if (this.phase !== 'draft' || !this.draftState) return false;
    if (this.draftState.pickedCardId !== null) return false;
    if (!this.draftState.options.includes(cardId)) return false;

    const def = ROGUE_CARD_MAP[cardId];
    if (!def) return false;

    const cur = this.cards[cardId] ?? 0;
    this.cards[cardId] = Math.min(def.maxStacks, cur + 1);
    this.applyOnPickCardEffects(cardId);

    this.draftState.pickedCardId = cardId;
    this.draftState = null;
    this.phase = 'shop';
    this.emitAudio({ type: 'draft_pick', rarity: def.rarity });
    this.syncActiveRunSave('shop');
    saveGame(this.save);
    return true;
  }

  rerollDraft(): { ok: boolean; reason?: string } {
    if (this.phase !== 'draft' || !this.draftState) {
      return { ok: false, reason: '当前不在选卡阶段' };
    }

    if (this.draftState.freeRerollsLeft > 0) {
      this.draftState.freeRerollsLeft -= 1;
    } else {
      if (this.save.money < this.draftState.rerollCost) {
        return { ok: false, reason: '金币不足' };
      }
      this.save.money -= this.draftState.rerollCost;
      this.moneyAtShiftStart = this.save.money;
      this.draftState.rerollCost += 15;
    }

    const prevOptions = [...this.draftState.options];
    this.draftState.rerollCount += 1;
    this.draftState.options = this.rollDraftOptions(prevOptions);
    this.draftState.pickedCardId = null;

    this.emitAudio({ type: 'draft_reroll' });
    this.syncActiveRunSave('draft');
    saveGame(this.save);
    return { ok: true };
  }

  skipDraft(): void {
    if (this.phase !== 'draft') return;
    this.save.money += 20;
    this.moneyAtShiftStart = this.save.money;
    this.runTotalEarned += 20;
    this.draftState = null;
    this.phase = 'shop';
    this.emitAudio({ type: 'ui_click' });
    this.syncActiveRunSave('shop');
    saveGame(this.save);
  }

  proceedFromShop(): void {
    const nextDay = Math.max(1, this.pendingNextDay);
    this.contractOffer = this.generateContractOffer(nextDay);
    this.phase = 'contract';
    this.emitAudio({ type: 'ui_click' });
    this.syncActiveRunSave('contract');
    saveGame(this.save);
  }

  selectContractAndStartNight(contractId: NightContractId): boolean {
    if (this.phase !== 'contract' || !this.contractOffer) return false;
    if (!this.contractOffer.options.includes(contractId)) return false;

    const nextDay = this.contractOffer.nextDay;
    this.activeContract = contractId;
    this.day = nextDay;
    this.pendingNextDay = nextDay + 1;
    if (nextDay > STORY_DAYS.length) {
      this.mode = 'endless';
    }
    this.contractOffer = null;
    this.save.day = this.day;
    if (this.day > this.save.highestDay) {
      this.save.highestDay = this.day;
    }

    this.emitAudio({ type: 'ui_click' });
    this.startShift({ day: this.day, mode: this.mode });
    this.syncActiveRunSave('playing');
    saveGame(this.save);
    return true;
  }

  // ==================== Shift Start & Legacy Compatible Nav ====================

  startShift(options?: { day?: number; mode?: GameMode; difficulty?: DifficultyMode }): void {
    this.mode = options?.mode ?? this.mode;
    this.difficulty = options?.difficulty ?? this.save.difficulty;
    this.save.difficulty = this.difficulty;

    if (options?.day !== undefined) {
      this.day = Math.max(1, Math.floor(options.day));
    } else if (this.mode === 'story') {
      this.day = Math.max(1, this.save.day);
    } else {
      this.day = Math.max(1, this.day);
    }

    this.pendingNextDay = this.day + 1;
    this.dayConfig = getDayConfig(
      this.day,
      this.mode === 'endless',
      this.difficulty === 'hard',
      this.heat,
    );
    this.phase = 'playing';
    this.shiftDuration = this.dayConfig.shiftDuration;
    this.timeRemaining = this.dayConfig.shiftDuration;
    this.shiftElapsed = 0;

    this.moneyAtShiftStart = this.save.money;
    this.shiftGrossIncome = 0;
    this.shiftTipIncome = 0;
    this.shiftEventBonus = 0;
    this.shiftContractBonus = 0;
    this.wastePenalty = 0;
    this.shiftEarnings = 0;
    this.shiftRepDelta = 0;

    this.combo = 0;
    this.maxCombo = 0;
    this.feverTimer = 0;
    this.patienceFreezeTimer = 0;
    this.baseRainIntensity = this.computeBaseRainIntensity(this.day, this.mode);
    if (this.activeContract === 'storm_flicker') {
      this.baseRainIntensity = 1.0;
    } else if (this.activeContract === 'boss_overdrive') {
      this.baseRainIntensity = Math.max(this.baseRainIntensity, 0.85);
    }
    this.rainIntensity = this.baseRainIntensity;
    this.powerDim = 0;
    this.stormFlickerTimer = 6.5;

    this.flashFryCooldown = 0;
    this.chainExplosionCounter = 0;
    this.devilChiliOrderCount = 0;
    this.contagionFlavor = null;
    this.contagionCustomerIds.clear();
    this.extraPigeonTimer = this.computeExtraPigeonInterval();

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
    this.nextSpawnTimer = 1.1;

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

    this.rascal = createInactiveRascal();
    this.rascalSpawnTimer = 10.5;
    this.rascalExitTimer = 0;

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

    // Initialize Boss State if Boss Night (Day 4, 8, 12, 16, 20...)
    this.bossSpawnsThisShift = 0;
    const bossInfo = getBossForDay(this.day);
    if (bossInfo) {
      const bossDef = BOSS_DEFINITIONS[bossInfo.bossId];
      let target = bossDef.baseTarget + bossInfo.empoweredTier * 2;
      if (this.heat >= 2) {
        target += 1;
      }
      if (this.activeContract === 'boss_overdrive') {
        target = Math.ceil(target * 1.2);
      }
      this.boss = {
        id: bossInfo.bossId,
        name: bossInfo.empoweredTier > 0 ? `${bossDef.name} EX` : bossDef.name,
        subtitle: bossDef.subtitle,
        mechanicHint: bossDef.mechanicHint,
        empoweredTier: bossInfo.empoweredTier,
        progress: 0,
        target,
        defeated: false,
        introTimer: 2.4,
        dormChain: 0,
        dormPartyFlash: 0,
        grudge: 0,
        grudgeAlertTimer: 0,
        mischiefCleared: 0,
        flavorSwaps: 0,
      };
      this.emitAudio({ type: 'boss_intro', bossId: bossInfo.bossId });
    } else {
      this.boss = null;
    }

    this.scheduledEvents = this.planShiftEvents();
  }

  returnToTitle(): void {
    this.phase = 'title';
    this.activeEvent = null;
    this.powerDim = 0;
    this.pigeon.active = false;
    this.rascal.active = false;
    this.rainIntensity = 0.25;
  }

  openShop(): void {
    this.phase = 'shop';
    this.activeEvent = null;
    this.powerDim = 0;
    this.pigeon.active = false;
    this.rascal.active = false;
    if (this.runActive) {
      this.syncActiveRunSave('shop');
      saveGame(this.save);
    }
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
    this.heat = this.save.meta.selectedHeat;
    this.starterId = this.save.meta.selectedStarter;
    this.day = this.save.day;
    this.mode = 'story';
    this.phase = 'title';
    this.runActive = false;
    this.hearts = 3;
    this.maxHearts = 3;
    this.cards = {};
    this.activeContract = null;
    this.draftState = null;
    this.contractOffer = null;
    this.bossesDefeated = [];
    this.nightsCleared = 0;
    this.pendingNextDay = 2;
    this.runMaxCombo = 0;
    this.runTotalServed = 0;
    this.runTotalEarned = 0;
    this.runContractEmblems = 0;
    this.runNewlyUnlockedLegendaries = [];
    this.emblemsAlreadyAwardedInRun = 0;
    this.runOverSummary = null;
    this.dayConfig = getDayConfig(this.day, false, false, 0);
    this.moneyAtShiftStart = this.save.money;
    this.shiftGrossIncome = 0;
    this.shiftTipIncome = 0;
    this.shiftEventBonus = 0;
    this.shiftContractBonus = 0;
    this.wastePenalty = 0;
    this.shiftEarnings = 0;
    this.shiftRepDelta = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.feverTimer = 0;
    this.patienceFreezeTimer = 0;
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
    this.contagionCustomerIds.clear();
    this.boss = null;
    this.rascal = createInactiveRascal();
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

    if (this.boss) {
      if (this.boss.introTimer > 0) {
        this.boss.introTimer = Math.max(0, this.boss.introTimer - dt);
      }
      if (this.boss.dormPartyFlash > 0) {
        this.boss.dormPartyFlash = Math.max(0, this.boss.dormPartyFlash - dt);
      }
      if (this.boss.grudgeAlertTimer > 0) {
        this.boss.grudgeAlertTimer = Math.max(0, this.boss.grudgeAlertTimer - dt);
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

    if (this.feverTimer > 0) {
      this.feverTimer = Math.max(0, this.feverTimer - dt);
    }

    if (this.flashFryCooldown > 0) {
      this.flashFryCooldown = Math.max(0, this.flashFryCooldown - dt);
    }

    // Update fryers
    this.updateFryers(dt);

    // Update plating pop animations
    for (const item of this.plating) {
      if (item.popAnim > 0) {
        item.popAnim = Math.max(0, item.popAnim - dt * 3.5);
      }
    }

    // Update helper king flour refill (supports virtual helper via side_king_turbo!)
    if (this.getEffectiveHelperLevel() >= 1 && this.flourStock <= 1) {
      const refillDelay = this.getCardStacks('side_king_turbo') > 0 ? 0.15 : 0.3;
      this.helperFlourTimer += dt;
      if (this.helperFlourTimer >= refillDelay) {
        this.helperFlourTimer = 0;
        this.flourStock = this.maxFlourStock;
        this.helperAnimTimer = 2.2;
        this.helperSpeech = '鸡王帮你补满裹粉啦！';
        this.emitAudio({ type: 'flour_puff' });
        this.emitFx({ type: 'flour_puff', xNorm: 0.14, yNorm: 0.76 });
        this.emitFx({ type: 'helper_action', text: '鸡王补满裹粉!' });
        this.triggerKingTurboDrop(0.16, 0.7);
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

    // Update Boss 3 rascal mischief
    this.updateRascal(dt);

    // Update customers & spawning
    this.updateCustomers(dt);

    if (this.patienceFreezeTimer > 0) {
      this.patienceFreezeTimer = Math.max(0, this.patienceFreezeTimer - dt);
    }

    // Check end of shift
    if (this.timeRemaining <= 0) {
      this.finishShift();
    }
  }

  private updateFryers(dt: number): void {
    const win = this.getFryWindow();
    const thermoLv = Math.max(0, Math.min(3, this.save.upgrades.thermo_basket));
    const overclockMult = 1 + 0.25 * this.getCardStacks('blaze_overclock');
    const infernoVatSpeed = this.getCardStacks('curse_inferno_vat') > 0 ? 1.45 : 1.0;
    const infernoContractSpeed = this.activeContract === 'inferno_rush' ? 1.25 : 1.0;
    const speedMult = (1 + 0.08 * thermoLv) * overclockMult * infernoVatSpeed * infernoContractSpeed;

    const infernoVatBurn = this.getCardStacks('curse_inferno_vat') > 0 ? 1.6 : 1.0;
    const infernoContractBurn = this.activeContract === 'inferno_rush' ? 1.3 : 1.0;
    const burnSlowdown = THERMO_BURN_SLOWDOWN[thermoLv] * infernoVatBurn * infernoContractBurn;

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
    let cookSec =
      this.save.upgrades.helper_king >= 2 ? SAUSAGE_HELPER_COOK_SEC : SAUSAGE_BASE_COOK_SEC;
    const tycoonStacks = this.getCardStacks('side_sausage_tycoon');
    if (tycoonStacks > 0) {
      cookSec /= Math.pow(2, tycoonStacks);
    }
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
    let pourSec = helperAuto ? DRINK_HELPER_POUR_SEC : DRINK_POUR_SEC;
    const icedStacks = this.getCardStacks('side_iced_combo');
    if (icedStacks > 0) {
      pourSec /= 1 + 0.6 * icedStacks;
    }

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

    // Extra pigeon waves when side_pigeon_bounty or pigeon_revenge contract is active
    if (
      (this.getCardStacks('side_pigeon_bounty') > 0 || this.activeContract === 'pigeon_revenge') &&
      !this.pigeon.active &&
      this.timeRemaining > 10
    ) {
      this.extraPigeonTimer -= dt;
      if (this.extraPigeonTimer <= 0) {
        this.extraPigeonTimer = this.computeExtraPigeonInterval();
        this.triggerEventInternal('pigeon_thief');
      }
    }

    // Periodic power flicker under storm_flicker contract
    if (this.activeContract === 'storm_flicker' && this.activeEvent?.id !== 'power_flicker') {
      this.stormFlickerTimer -= dt;
      if (this.stormFlickerTimer <= 0) {
        this.stormFlickerTimer = 11;
        this.powerDim = 0.62;
      }
    }

    // Update active event countdown
    if (this.activeEvent) {
      this.activeEvent.bannerTimer = Math.max(0, this.activeEvent.bannerTimer - dt);
      this.activeEvent.remaining = Math.max(0, this.activeEvent.remaining - dt);

      if (this.activeEvent.id === 'power_flicker') {
        const elapsed = this.activeEvent.duration - this.activeEvent.remaining;
        this.powerDim = 0.32 + 0.5 * Math.abs(Math.sin(elapsed * 8.5));
      } else {
        this.powerDim = Math.max(0, this.powerDim - dt * 2.5);
      }

      if (this.activeEvent.remaining <= 0) {
        if (this.activeEvent.id !== 'pigeon_thief' || !this.pigeon.active) {
          this.activeEvent = null;
        }
      }
    } else {
      this.powerDim = Math.max(0, this.powerDim - dt * 1.4);
    }

    // Smooth rain intensity transitions
    const targetRain =
      this.activeEvent?.id === 'night_rain' || this.activeContract === 'storm_flicker'
        ? 1.0
        : this.baseRainIntensity;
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

      // Boss 3 Legendary side_chaos_tamer auto-intercepts within 0.45s
      if (
        this.getCardStacks('side_chaos_tamer') > 0 &&
        this.pigeon.timer >= CHAOS_TAMER_INTERCEPT_TIME
      ) {
        this.shooPigeonInternal('chaos_tamer');
        return;
      }

      // Helper King (or side_king_turbo virtual helper) auto-shoos pigeon
      if (this.getEffectiveHelperLevel() >= 1) {
        const helperDelay =
          this.getCardStacks('side_king_turbo') > 0
            ? PIGEON_HELPER_SHOO_TIME * 0.5
            : PIGEON_HELPER_SHOO_TIME;
        if (this.pigeon.timer >= helperDelay) {
          this.shooPigeonInternal('helper');
          return;
        }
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

  private updateRascal(dt: number): void {
    // Periodic rascal mischief during Boss 3
    if (
      !this.rascal.active &&
      this.boss?.id === 'rascal_frenzy' &&
      !this.boss.defeated &&
      this.timeRemaining > 6
    ) {
      this.rascalSpawnTimer -= dt;
      if (this.rascalSpawnTimer <= 0) {
        this.rascalSpawnTimer = 10.5;
        this.spawnRascalMischief();
      }
    }

    if (!this.rascal.active) return;

    if (this.rascal.phase === 'incoming' || this.rascal.phase === 'mischief') {
      this.rascal.timer += dt;
      if (this.rascal.timer >= 0.3) {
        this.rascal.phase = 'mischief';
      }

      // Boss 3 Legendary side_chaos_tamer auto-intercepts within 0.45s
      if (
        this.getCardStacks('side_chaos_tamer') > 0 &&
        this.rascal.timer >= CHAOS_TAMER_INTERCEPT_TIME
      ) {
        this.flickRascalInternal('chaos_tamer');
        return;
      }

      // Helper King (or side_king_turbo virtual helper) auto-intercepts
      if (this.getEffectiveHelperLevel() >= 1) {
        const helperDelay =
          this.getCardStacks('side_king_turbo') > 0
            ? RASCAL_HELPER_FLICK_TIME * 0.5
            : RASCAL_HELPER_FLICK_TIME;
        if (this.rascal.timer >= helperDelay) {
          this.flickRascalInternal('helper');
          return;
        }
      }

      // Unintercepted mischief strikes station!
      if (this.rascal.timer >= this.rascal.maxTime) {
        this.rascal.phase = 'struck';
        this.rascalExitTimer = 0;
        this.emitAudio({ type: 'error_buzz' });

        if (this.rascal.targetStation === 'flour') {
          this.flourStock = 0;
          this.emitFx({
            type: 'floating_text',
            xNorm: this.rascal.xNorm,
            yNorm: this.rascal.yNorm - 0.06,
            text: '熊孩子打翻了裹粉盆!',
            color: '#ff5252',
            big: true,
          });
        } else {
          const slot = this.fryers[this.rascal.targetFryerIndex];
          if (slot && slot.unlocked && slot.food !== null) {
            slot.progress = Math.min(1.05, slot.progress + 0.16);
            slot.quality = this.classifyFryQuality(slot.progress, this.getFryWindow());
          }
          this.emitFx({
            type: 'floating_text',
            xNorm: this.rascal.xNorm,
            yNorm: this.rascal.yNorm - 0.06,
            text: '熊孩子乱按油锅火力!',
            color: '#ff5252',
            big: true,
          });
        }
      }
      return;
    }

    this.rascalExitTimer += dt;
    if (this.rascalExitTimer >= 0.65) {
      this.rascal.active = false;
    }
  }

  private updateCustomers(dt: number): void {
    let patienceDecayRate = this.feverTimer > 0 ? 0.65 : 1.0;
    if (this.patienceFreezeTimer > 0) {
      patienceDecayRate = 0;
    } else if (this.isRainGoldActive() && this.getCardStacks('flex_rain_gold') > 0) {
      const stacks = this.getCardStacks('flex_rain_gold');
      patienceDecayRate *= Math.max(0.5, 1 - 0.22 * stacks);
    }

    for (let i = 0; i < this.customers.length; i++) {
      const c = this.customers[i];
      if (!c) continue;

      if (!c.leaving) {
        c.enterAnim = Math.min(1, c.enterAnim + dt * 3.5);
        c.pulseTimer = Math.max(0, c.pulseTimer - dt);
        if (c.swapFlashTimer && c.swapFlashTimer > 0) {
          c.swapFlashTimer = Math.max(0, c.swapFlashTimer - dt);
        }
        if (c.grudgeFlashTimer && c.grudgeFlashTimer > 0) {
          c.grudgeFlashTimer = Math.max(0, c.grudgeFlashTimer - dt);
        }
        if (c.healFlashTimer && c.healFlashTimer > 0) {
          c.healFlashTimer = Math.max(0, c.healFlashTimer - dt);
        }

        // Boss 3 rascal mid-wait flavor swap!
        if (c.archetype === 'boss_rascal' && c.swapTimer !== undefined && !c.satisfied) {
          c.swapTimer -= dt;
          if (c.swapTimer <= 0) {
            this.performRascalFlavorSwap(c, i);
            c.swapTimer = 9.5 + this.rng() * 2.5;
          }
        }

        c.patience = Math.max(0, c.patience - dt * patienceDecayRate);
        this.updateCustomerMood(c);

        if (c.patience <= 0) {
          this.handleCustomerLost(c, i);
        }
      } else {
        c.leaveAnim = Math.min(1, c.leaveAnim + dt * 2.4);
        if (c.leaveAnim >= 1) {
          this.customerMetrics.delete(c.id);
          this.patrolCustomerIds.delete(c.id);
          this.rushRiderIds.delete(c.id);
          this.contagionCustomerIds.delete(c.id);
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
            req.delay = 0.25;
            remainingPending.push(req);
          }
        } else {
          remainingPending.push(req);
        }
      }
      this.pendingSpawns = remainingPending;
    }

    // Stop spawning new regular customers in final 6 seconds (or 4s on Boss night)
    const cutoff = this.boss && !this.boss.defeated ? 4 : 6;
    if (this.timeRemaining <= cutoff) {
      return;
    }

    const activeCount = this.countActiveCustomers();
    const maxSlots =
      this.activeEvent?.id === 'delivery_rush' || this.boss !== null
        ? MAX_CUSTOMERS
        : this.dayConfig.maxConcurrentCustomers;

    if (activeCount < maxSlots) {
      if (this.boss && !this.boss.defeated && activeCount === 0 && this.nextSpawnTimer > 0.7) {
        this.nextSpawnTimer = 0.7;
      }
      this.nextSpawnTimer -= dt;
      if (this.nextSpawnTimer <= 0) {
        this.spawnCustomer({
          isRain:
            this.activeEvent?.id === 'night_rain' ||
            this.activeContract === 'storm_flicker' ||
            this.activeContract === 'boss_overdrive',
        });
        const minInt = this.dayConfig.spawnIntervalMin;
        const maxInt = this.dayConfig.spawnIntervalMax;
        const feverMult = this.feverTimer > 0 ? 0.78 : 1.0;
        const riderBlitzMult = this.activeContract === 'rider_blitz' ? 1 / 1.22 : 1.0;
        const overdriveMult = this.activeContract === 'boss_overdrive' ? 0.88 : 1.0;
        const day1Pacing = this.mode === 'story' && this.day === 1 ? 1.08 : 1.0;
        this.nextSpawnTimer =
          (minInt + this.rng() * (maxInt - minInt)) *
          feverMult *
          riderBlitzMult *
          overdriveMult *
          day1Pacing;
      }
    }
  }

  private performRascalFlavorSwap(c: CustomerEntity, slotIndex: number): void {
    const targetItem = c.items.find((it) => !it.fulfilled && it.seasoning !== null);
    if (!targetItem || !targetItem.seasoning) return;

    const candidates = SEASONING_LIST.filter((s) => s !== targetItem.seasoning);
    const nextSeasoning = this.pickRandom(candidates);
    targetItem.seasoning = nextSeasoning;
    c.swapFlashTimer = 1.6;
    // Fairness buffer: +5s patience so the player always has time to react!
    c.patience = Math.min(c.maxPatience, c.patience + 5);
    c.dialogue = `我反悔啦！换成${SEASONINGS[nextSeasoning].shortName}味！`;
    if (this.boss) {
      this.boss.flavorSwaps += 1;
    }
    this.emitAudio({ type: 'rascal_swap' });
    this.emitFx({
      type: 'floating_text',
      xNorm: customerXNorm(slotIndex),
      yNorm: 0.3,
      text: `改口换${SEASONINGS[nextSeasoning].shortName}! +5s`,
      color: '#ff66b2',
      big: true,
    });
  }

  private handleCustomerLost(c: CustomerEntity, slotIndex: number): void {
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

    // Cursed Greed Bell penalty: -¥25 per lost customer
    if (this.getCardStacks('curse_greed_bell') > 0) {
      this.wastePenalty += 25;
      this.recomputeEarnings();
      this.emitFx({
        type: 'floating_text',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.4,
        text: '贪婪铃违约 -¥25',
        color: '#c25bff',
      });
    }

    // Boss 1: losing a student resets dorm chain
    if (this.boss?.id === 'college_horde' && c.archetype === 'boss_student') {
      this.boss.dormChain = 0;
    }

    // Boss 2: losing a customer triggers Grudge Contagion (+30 grudge, -5s to other customers!)
    if (this.boss?.id === 'overtime_workers' && !this.boss.defeated) {
      this.triggerBoss2GrudgeContagion(30, slotIndex);
    }

    this.emitAudio({ type: 'customer_angry' });
    this.emitFx({
      type: 'floating_text',
      xNorm: customerXNorm(slotIndex),
      yNorm: 0.34,
      text: '等太久生气走了!',
      color: '#ff5252',
    });
  }

  private triggerBoss2GrudgeContagion(grudgeAdd: number, excludeSlotIndex?: number): void {
    if (!this.boss || this.boss.id !== 'overtime_workers' || this.boss.defeated) return;
    this.boss.grudge = Math.min(100, this.boss.grudge + grudgeAdd);
    this.boss.grudgeAlertTimer = 2.0;
    this.emitAudio({ type: 'grudge_zap' });

    for (let i = 0; i < this.customers.length; i++) {
      if (excludeSlotIndex !== undefined && i === excludeSlotIndex) continue;
      const other = this.customers[i];
      if (!other || other.leaving || other.satisfied) continue;
      other.patience = Math.max(0, other.patience - 5);
      other.grudgeFlashTimer = 1.4;
      this.updateCustomerMood(other);
      this.emitFx({ type: 'grudge_pulse', customerSlot: i });
    }

    this.emitFx({
      type: 'floating_text',
      xNorm: 0.5,
      yNorm: 0.28,
      text: `怨气传染! 怨气+${grudgeAdd} 全员-5s`,
      color: '#c25bff',
      big: true,
    });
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
      case 'flick_rascal':
        return this.flickRascal();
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
      case 'open_build':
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

    const hasPhoenixOil = this.getCardStacks('blaze_phoenix_oil') > 0;
    let isPhoenixRebirth = false;
    let effectiveQuality: 'good' | 'perfect' | 'overcooked';

    if (quality === 'burnt') {
      if (hasPhoenixOil) {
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
        isPhoenixRebirth = true;
        effectiveQuality = 'perfect';
      } else {
        this.clearFryerSlot(slot);
        const penalty =
          this.getCardStacks('curse_inferno_vat') > 0
            ? BURNT_WASTE_PENALTY * 2
            : BURNT_WASTE_PENALTY;
        this.wastePenalty += penalty;
        this.recomputeEarnings();
        this.emitAudio({ type: 'burnt_trash' });
        this.emitFx({ type: 'burnt_smoke', fryerIndex: index });
        this.emitFx({
          type: 'floating_text',
          xNorm: fryerXNorm(index),
          yNorm: 0.65,
          text: `炸糊报废 -¥${penalty}`,
          color: '#ff5252',
        });

        // Boss 2: burning food triggers Grudge Contagion (+22 grudge, -5s to waiting customers)
        if (this.boss?.id === 'overtime_workers' && !this.boss.defeated) {
          this.triggerBoss2GrudgeContagion(22);
        }
        return true;
      }
    } else {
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
      effectiveQuality = quality;
    }

    const pulledFood = slot.food;
    this.clearFryerSlot(slot);

    let autoSeasoning: SeasoningKind | null = null;
    if (this.save.upgrades.auto_seasoner >= 2) {
      autoSeasoning = this.findAutoSeasoningFor(pulledFood);
    }

    const plated: PlatedItem = {
      id: this.nextPlatedId++,
      food: pulledFood,
      quality: effectiveQuality,
      seasoning: autoSeasoning,
      phoenixCrisp: isPhoenixRebirth ? true : undefined,
      popAnim: 1,
    };
    this.plating.push(plated);
    this.selectedPlatingIndex = this.plating.length - 1;

    if (effectiveQuality === 'perfect') {
      this.hitstopTimer = 0.052;
      this.shakeTimer = 0.16;
      this.shakeIntensity = 4;
      this.perfectCount += 1;
      this.save.totalPerfects += 1;
      this.unlockAchievement('first_pot');
      this.emitAudio({ type: 'crisp_pull', perfect: true });
      this.emitFx({ type: 'crisp_burst', fryerIndex: index, perfect: true });

      if (isPhoenixRebirth) {
        this.emitAudio({ type: 'crit_burst' });
        this.emitFx({
          type: 'floating_text',
          xNorm: fryerXNorm(index),
          yNorm: 0.61,
          text: '黑金涅槃脆排! 1.8×',
          color: '#ff9f1c',
          big: true,
        });
      } else {
        this.emitFx({
          type: 'floating_text',
          xNorm: fryerXNorm(index),
          yNorm: 0.63,
          text: '咔嚓金脆! +25%',
          color: '#ffe41e',
          big: true,
        });
      }

      // === Blaze Rogue Card Perfect-Pull Synergies ===
      const overclockStacks = this.getCardStacks('blaze_overclock');
      if (overclockStacks > 0) {
        const bonus = 10 * overclockStacks;
        this.shiftEventBonus += bonus;
        this.recomputeEarnings();
        this.emitAudio({ type: 'crit_burst' });
        this.emitFx({ type: 'coin_shower', xNorm: fryerXNorm(index), yNorm: 0.56, count: 6 });
        this.emitFx({
          type: 'floating_text',
          xNorm: fryerXNorm(index),
          yNorm: 0.56,
          text: `猛火暴击 +¥${bonus}!`,
          color: '#ff9f1c',
          big: true,
        });
      }

      if (this.getCardStacks('blaze_chain_explosion') > 0) {
        this.chainExplosionCounter += 1;
        if (this.chainExplosionCounter % 3 === 0) {
          this.shiftEventBonus += 45;
          this.recomputeEarnings();
          this.emitAudio({ type: 'crit_burst' });
          this.emitFx({ type: 'coin_shower', xNorm: 0.4, yNorm: 0.52, count: 16 });
          this.emitFx({
            type: 'floating_text',
            xNorm: 0.4,
            yNorm: 0.48,
            text: '连环油花爆! +¥45',
            color: '#ffe41e',
            big: true,
          });
          const safeCap = Math.min(0.72, win.perfectEnd - 0.01);
          for (const other of this.fryers) {
            if (other.unlocked && other.food !== null && other.progress < safeCap) {
              other.progress = Math.min(safeCap, other.progress + 0.25);
              other.quality = this.classifyFryQuality(other.progress, win);
            }
          }
        }
      }

      if (hasPhoenixOil) {
        const wasZero = this.feverTimer <= 0;
        this.feverTimer = Math.min(25, this.feverTimer + 5);
        if (wasZero) {
          this.emitAudio({ type: 'fever_start' });
        }
      }

      if (this.getCardStacks('blaze_flash_fry') > 0 && this.flashFryCooldown <= 0) {
        // Prefer another empty unlocked fryer, fallback to the just-emptied fryer
        const freeSlot =
          this.fryers.find((f) => f.unlocked && f.food === null && f.id !== index) ??
          this.fryers.find((f) => f.unlocked && f.food === null);
        if (freeSlot) {
          freeSlot.food = 'cutlet';
          freeSlot.progress = 0;
          freeSlot.elapsed = 0;
          freeSlot.duration = FOODS.cutlet.fryDuration;
          freeSlot.quality = 'raw';
          freeSlot.dropAnim = 1;
          this.flashFryCooldown = 5.0;
          this.emitAudio({ type: 'oil_drop' });
          this.emitFx({ type: 'oil_splash', fryerIndex: freeSlot.id });
          this.emitFx({
            type: 'floating_text',
            xNorm: fryerXNorm(freeSlot.id),
            yNorm: 0.6,
            text: '急火自动续锅!',
            color: '#38e2f2',
          });
        }
      }
    } else if (effectiveQuality === 'good') {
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

    if (this.selectedPlatingIndex >= 0 && this.selectedPlatingIndex < this.plating.length) {
      const sel = this.plating[this.selectedPlatingIndex];
      if (FOODS[sel.food].needsSeasoning && sel.seasoning === null) {
        targetIndex = this.selectedPlatingIndex;
      }
    }

    if (targetIndex < 0) {
      targetIndex = this.plating.findIndex(
        (item) => FOODS[item.food].needsSeasoning && item.seasoning === null,
      );
    }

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

    // spice_double_dust: simultaneously dust a 2nd unseasoned fried item!
    if (this.getCardStacks('spice_double_dust') > 0) {
      const secondIdx = this.plating.findIndex(
        (item, idx) =>
          idx !== targetIndex && FOODS[item.food].needsSeasoning && item.seasoning === null,
      );
      if (secondIdx >= 0) {
        this.plating[secondIdx].seasoning = seasoning;
        this.plating[secondIdx].popAnim = 1;
        this.emitFx({ type: 'season_dust', platingIndex: secondIdx, color: sDef.color });
        this.emitFx({
          type: 'floating_text',
          xNorm: platingXNorm(secondIdx),
          yNorm: 0.65,
          text: `双撒+${sDef.shortName}!`,
          color: sDef.color,
        });
      }
    }

    const nextUnseasoned = this.plating.findIndex(
      (item) => FOODS[item.food].needsSeasoning && item.seasoning === null,
    );
    this.selectedPlatingIndex = nextUnseasoned >= 0 ? nextUnseasoned : targetIndex;

    this.refreshPlatingMatchedFlags();
    return true;
  }

  assembleBurger(): boolean {
    if (this.phase !== 'playing') return false;
    const hasBurgerEmpire = this.getCardStacks('side_burger_empire') > 0;
    if (this.save.upgrades.unlock_burger < 1 && !hasBurgerEmpire) {
      this.emitAudio({ type: 'error_buzz' });
      return false;
    }

    const isBurgerBase = (item: PlatedItem): boolean =>
      item.food === 'cutlet' ||
      item.food === 'drumstick' ||
      (hasBurgerEmpire && item.food === 'nuggets');

    let targetIndex = -1;
    if (this.selectedPlatingIndex >= 0 && this.selectedPlatingIndex < this.plating.length) {
      if (isBurgerBase(this.plating[this.selectedPlatingIndex])) {
        targetIndex = this.selectedPlatingIndex;
      }
    }
    if (targetIndex < 0) {
      targetIndex = this.plating.findIndex((item) => isBurgerBase(item) && item.seasoning === null);
    }
    if (targetIndex < 0) {
      targetIndex = this.plating.findIndex((item) => isBurgerBase(item));
    }

    if (targetIndex < 0) {
      this.emitAudio({ type: 'error_buzz' });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.62,
        yNorm: 0.72,
        text: hasBurgerEmpire ? '需要现炸鸡排/鸡腿/鸡块!' : '需要现炸鸡排或鸡腿!',
        color: '#ffb347',
      });
      return false;
    }

    const target = this.plating[targetIndex];
    target.food = 'burger';
    target.seasoning = null;
    if (hasBurgerEmpire) {
      target.quality = 'perfect';
    }
    target.popAnim = 1;
    this.selectedPlatingIndex = targetIndex;

    this.emitAudio({ type: 'burger_snap' });
    this.emitFx({ type: 'burger_pop', platingIndex: targetIndex });
    this.emitFx({
      type: 'floating_text',
      xNorm: platingXNorm(targetIndex),
      yNorm: 0.66,
      text: hasBurgerEmpire ? '霸权金脆堡夹好啦!' : '鸡腿堡夹好啦!',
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

    for (let slotIndex = 0; slotIndex < this.customers.length; slotIndex++) {
      const c = this.customers[slotIndex];
      if (!c || c.leaving || c.satisfied) continue;
      const reqIdx = c.items.findIndex((item) => !item.fulfilled && item.food === 'sausage');
      if (reqIdx >= 0) {
        const metrics = this.getOrCreateMetrics(c.id);
        if (this.plating.length >= 2) {
          metrics.hadMidasTray = true;
        }
        metrics.sausagesServed += 1;
        this.sausages.readyCount -= 1;
        c.items[reqIdx].fulfilled = true;
        c.pulseTimer = 0.65;
        this.emitAudio({ type: 'sausage_grab' });
        if (this.getCardStacks('side_sausage_tycoon') > 0) {
          c.patience = Math.min(c.maxPatience, c.patience + 5);
        }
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

    if (drink.readyCount > 0) {
      for (let slotIndex = 0; slotIndex < this.customers.length; slotIndex++) {
        const c = this.customers[slotIndex];
        if (!c || c.leaving || c.satisfied) continue;
        const reqIdx = c.items.findIndex((item) => !item.fulfilled && item.food === kind);
        if (reqIdx >= 0) {
          const metrics = this.getOrCreateMetrics(c.id);
          if (this.plating.length >= 2) {
            metrics.hadMidasTray = true;
          }
          metrics.drinksServed += 1;
          drink.readyCount -= 1;
          c.items[reqIdx].fulfilled = true;
          c.pulseTimer = 0.65;
          this.finalizeAfterItemDelivery(c, slotIndex, `${FOODS[kind].shortName}装袋!`);
          return true;
        }
      }
    }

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
    // Check Midas Tray BEFORE removing plated items
    if (this.plating.length >= 2) {
      metrics.hadMidasTray = true;
    }

    const platingIndicesToRemove: number[] = [];
    let failedPerfectJustNow = false;
    const hasBurgerEmpire = this.getCardStacks('side_burger_empire') > 0;

    for (const m of matches) {
      const req = customer.items[m.reqIdx];
      req.fulfilled = true;

      if (m.source === 'plating' && m.platingIndex !== undefined) {
        const plated = this.plating[m.platingIndex];
        platingIndicesToRemove.push(m.platingIndex);
        if (plated.food === 'burger') {
          metrics.burgersServed += 1;
        }
        if (plated.phoenixCrisp) {
          metrics.phoenixItems += 1;
        }
        const effectiveQuality =
          plated.food === 'burger' && hasBurgerEmpire ? 'perfect' : plated.quality;
        if (effectiveQuality === 'perfect') {
          metrics.perfectItems += 1;
        } else if (effectiveQuality === 'good') {
          metrics.goodItems += 1;
        } else {
          metrics.overcookedItems += 1;
        }
        if (req.requirePerfect && effectiveQuality !== 'perfect') {
          metrics.failedRequirePerfect = true;
          failedPerfectJustNow = true;
        }
        if (plated.seasoning !== null) {
          metrics.seasonedItems += 1;
          metrics.lastSeasoning = plated.seasoning;
          if (plated.seasoning === 'devil_chili') {
            metrics.hasDevilChili = true;
          }
          if (plated.seasoning === 'plum_powder' || plated.seasoning === 'cumin') {
            metrics.hasPlumOrCumin = true;
          }
          metrics.seasoningBonusFlat +=
            SEASONINGS[plated.seasoning].bonusTip +
            (this.save.upgrades.auto_seasoner >= 1 ? 3 : 0) +
            (this.starterId === 'devil_recipe' ? 3 : 0);
        }
      } else if (m.source === 'sausage') {
        this.sausages.readyCount = Math.max(0, this.sausages.readyCount - 1);
        metrics.sausagesServed += 1;
        if (this.getCardStacks('side_sausage_tycoon') > 0) {
          customer.patience = Math.min(customer.maxPatience, customer.patience + 5);
        }
      } else if (m.source === 'plum_juice') {
        this.drinks.plum_juice.readyCount = Math.max(0, this.drinks.plum_juice.readyCount - 1);
        metrics.drinksServed += 1;
      } else if (m.source === 'lemon_tea') {
        this.drinks.lemon_tea.readyCount = Math.max(0, this.drinks.lemon_tea.readyCount - 1);
        metrics.drinksServed += 1;
      }
    }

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
    this.shooPigeonInternal('player');
    return true;
  }

  flickRascal(): boolean {
    if (this.phase !== 'playing') return false;
    if (!this.rascal.active) return false;
    if (this.rascal.phase !== 'incoming' && this.rascal.phase !== 'mischief') {
      return false;
    }
    this.flickRascalInternal('player');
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
    if (this.runActive) {
      this.syncActiveRunSave(
        this.phase === 'draft' || this.phase === 'shop' || this.phase === 'contract'
          ? this.phase
          : 'playing',
      );
    }
    saveGame(this.save);
    return { ok: true };
  }

  // ==================== Debug & QA Helpers ====================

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
    if (this.runActive) {
      this.syncActiveRunSave(
        this.phase === 'draft' || this.phase === 'shop' || this.phase === 'contract'
          ? this.phase
          : 'playing',
      );
    }
    saveGame(this.save);
  }

  addStarEmblems(amount: number): void {
    const delta = Math.floor(amount);
    if (!Number.isFinite(delta)) return;
    this.save.meta.starEmblems = Math.max(0, this.save.meta.starEmblems + delta);
    if (delta > 0) {
      this.save.meta.totalEmblemsEarned += delta;
    }
    saveGame(this.save);
  }

  forceTriggerRascal(): void {
    if (this.phase !== 'playing') return;
    this.spawnRascalMischief();
  }

  forceJumpToNight(day: number, contractId?: NightContractId): void {
    const targetDay = Math.max(1, Math.floor(day));
    this.runActive = true;
    this.day = targetDay;
    this.mode = targetDay > STORY_DAYS.length ? 'endless' : 'story';
    this.activeContract = contractId ?? null;
    this.save.day = targetDay;
    if (targetDay > this.save.highestDay) {
      this.save.highestDay = targetDay;
    }
    this.startShift({ day: targetDay, mode: this.mode });
    this.syncActiveRunSave('playing');
    saveGame(this.save);
  }

  forceOpenDraft(): void {
    this.runActive = true;
    this.openDraftInternal();
  }

  forceOpenContract(nextDay?: number): void {
    this.runActive = true;
    const nd = nextDay !== undefined ? Math.max(1, Math.floor(nextDay)) : this.day + 1;
    this.pendingNextDay = nd;
    this.contractOffer = this.generateContractOffer(nd);
    this.phase = 'contract';
    this.syncActiveRunSave('contract');
    saveGame(this.save);
  }

  forceClearBoss(): void {
    if (this.phase !== 'playing' || !this.boss) return;
    this.boss.progress = this.boss.target;
    this.checkBossVictory();
  }

  forceFailRun(): RunOverSummary {
    this.hearts = 0;
    return this.settleRunOver(false);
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

    const hasRazorEdge = this.getCardStacks('blaze_razor_edge') > 0;
    const hasGlassPatience = this.getCardStacks('curse_glass_patience') > 0;
    const hasInfernoVat = this.getCardStacks('curse_inferno_vat') > 0;

    // Increment combo (+1 extra with blaze_razor_edge on perfect dish!)
    const extraCombo = hasRazorEdge && (isPerfectOrder || metrics.perfectItems > 0) ? 1 : 0;
    this.combo += 1 + extraCombo;
    if (this.combo > this.maxCombo) {
      this.maxCombo = this.combo;
    }
    if (this.combo >= 5) {
      this.unlockAchievement('combo_5');
    }
    if (this.combo >= 10) {
      this.unlockAchievement('combo_10');
    }

    // Quality multiplier
    let qualityBonus = 1.0;
    if (isPerfectOrder) {
      qualityBonus = hasRazorEdge ? 2.0 : 1.25;
      if (this.starterId === 'classic_flame') {
        qualityBonus *= 1.15;
      }
      if (this.activeContract === 'vlogger_night') {
        qualityBonus *= 1.45;
      }
    } else if (metrics.perfectItems > 0 && metrics.overcookedItems === 0) {
      qualityBonus = hasRazorEdge ? 1.5 : 1.12;
    } else if (metrics.overcookedItems > 0) {
      qualityBonus = 0.85;
    }

    if (hasRazorEdge && (isPerfectOrder || metrics.perfectItems > 0)) {
      this.emitAudio({ type: 'crit_burst' });
    }

    // Combo multiplier (doubled with curse_glass_patience, plus flex_combo_surge scaling)
    const baseComboBonus = hasGlassPatience
      ? 1 + Math.min(0.44, (this.combo - 1) * 0.04)
      : 1 + Math.min(0.22, (this.combo - 1) * 0.02);
    const comboSurgeStacks = this.getCardStacks('flex_combo_surge');
    const comboSurgeMult = comboSurgeStacks > 0 ? 1 + 0.06 * comboSurgeStacks * this.combo : 1.0;
    const comboBonus = baseComboBonus * comboSurgeMult;

    const neonLv = Math.max(0, Math.min(3, this.save.upgrades.neon_sign));
    const neonSignBonus = NEON_TIP_BONUS[neonLv];
    const isRainOrder =
      customer.isRainCustomer ||
      this.activeEvent?.id === 'night_rain' ||
      this.activeContract === 'storm_flicker';
    const rainTipMult = isRainOrder ? 1.35 : 1.0;
    const feverBonus = this.feverTimer > 0 ? 1.35 : 1.0;
    const helperAuraBonus = this.save.upgrades.helper_king >= 2 ? 1.05 : 1.0;

    // Archetype / Curse / Legendary Payout Multipliers
    let cardMult = 1.0;
    if (hasGlassPatience) {
      cardMult *= 1.65;
    }
    if (hasInfernoVat && friedOrBurgerTotal > 0) {
      cardMult *= 1.7;
    }
    if (metrics.phoenixItems > 0) {
      cardMult *= 1.8;
    }
    if (this.contagionCustomerIds.has(customer.id)) {
      cardMult *= 1.4;
    }
    const icedStacks = this.getCardStacks('side_iced_combo');
    if (icedStacks > 0 && metrics.drinksServed > 0) {
      cardMult *= 1 + 0.35 * icedStacks;
    }

    const baseReward = customer.baseReward;
    const servicePayout =
      baseReward *
      qualityBonus *
      comboBonus *
      neonSignBonus *
      feverBonus *
      helperAuraBonus *
      cardMult;

    // Tip & flat card bonuses
    let flatBonus = 0;

    const doubleDustStacks = this.getCardStacks('spice_double_dust');
    if (doubleDustStacks > 0 && metrics.seasonedItems > 0) {
      flatBonus += Math.round(baseReward * 0.25 * doubleDustStacks);
    }

    const rainGoldStacks = this.getCardStacks('flex_rain_gold');
    if (rainGoldStacks > 0 && this.isRainGoldActive()) {
      flatBonus += Math.round(baseReward * 0.4 * rainGoldStacks);
    }

    const plumSootheStacks = this.getCardStacks('spice_plum_soothe');
    if (plumSootheStacks > 0 && metrics.hasPlumOrCumin) {
      flatBonus += 6 * plumSootheStacks;
      this.healAllWaitingCustomers(7 * plumSootheStacks, customer.id);
      this.emitAudio({ type: 'heal_chime' });
      this.emitFx({ type: 'heal_wave', xNorm: 0.5, yNorm: 0.42 });
    }

    if (this.getCardStacks('spice_devil_fever') > 0 && metrics.hasDevilChili) {
      flatBonus += 12;
      this.devilChiliOrderCount += 1;
      if (this.devilChiliOrderCount % 2 === 0) {
        this.feverTimer = Math.max(this.feverTimer, 8);
        this.emitAudio({ type: 'fever_start' });
        this.emitFx({
          type: 'floating_text',
          xNorm: 0.5,
          yNorm: 0.24,
          text: '魔鬼辣上头! FEVER 8s!',
          color: '#ff3b30',
          big: true,
        });
      }
    }

    if (this.getCardStacks('spice_contagion') > 0 && metrics.lastSeasoning) {
      if (this.rng() < 0.55) {
        this.contagionFlavor = metrics.lastSeasoning;
      }
    }

    if (this.getCardStacks('spice_king_formula') > 0) {
      flatBonus += 16;
      this.healAllWaitingCustomers(4, customer.id);
    }

    const sausageTycoonStacks = this.getCardStacks('side_sausage_tycoon');
    if (sausageTycoonStacks > 0 && metrics.sausagesServed > 0) {
      flatBonus += 8 * sausageTycoonStacks * metrics.sausagesServed;
      this.healAllWaitingCustomers(5, customer.id);
    }

    if (this.getCardStacks('side_burger_empire') > 0 && metrics.burgersServed > 0) {
      flatBonus += 14 * metrics.burgersServed;
    }

    if (this.getCardStacks('curse_spicy_tyrant') > 0) {
      flatBonus += 18;
    }

    if (comboSurgeStacks > 0 && this.combo >= 5) {
      this.healAllWaitingCustomers(3, customer.id);
    }

    if (this.getCardStacks('flex_express_bag') > 0 && customer.items.length >= 2) {
      flatBonus += 22;
      this.flourStock = Math.min(this.maxFlourStock, this.flourStock + 2);
    }

    if (this.getCardStacks('flex_midas_tray') > 0 && metrics.hadMidasTray) {
      flatBonus += 20;
      this.patienceFreezeTimer = Math.max(this.patienceFreezeTimer, 2.0);
    }

    const baseTip =
      Math.max(0, customer.tipMultiplier - 1.0) * baseReward * 0.16 +
      metrics.seasoningBonusFlat;
    const rawPayout = servicePayout + baseTip * rainTipMult + flatBonus;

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

    // Per-order contract bonuses
    let orderContractBonus = 0;
    const contractDef = this.activeContract ? NIGHT_CONTRACTS[this.activeContract] : null;
    if (contractDef && contractDef.tipBonus > 0) {
      orderContractBonus += Math.round(baseReward * contractDef.tipBonus);
    }
    if (this.activeContract === 'chili_fiesta' && metrics.hasDevilChili) {
      orderContractBonus += 12;
    }
    if (this.activeContract === 'king_parade' && customer.items.length >= 2) {
      orderContractBonus += 20;
    }

    const grossPart = Math.min(orderPayout, baseReward);
    const tipPart = Math.max(0, orderPayout - grossPart);

    this.shiftGrossIncome += grossPart;
    this.shiftTipIncome += tipPart;
    this.shiftEventBonus += orderEventBonus;
    this.shiftContractBonus += orderContractBonus;
    this.recomputeEarnings();

    const totalDisplayedReward = orderPayout + orderEventBonus + orderContractBonus;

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

    // Vlogger / Critic viral Fever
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

    // === Boss Night Progress & Signature Mechanics ===
    if (this.boss && !this.boss.defeated) {
      this.handleBossOrderCompleted(customer, slotIndex, metrics, isPerfectOrder);
    }
  }

  private handleBossOrderCompleted(
    customer: CustomerEntity,
    slotIndex: number,
    metrics: CustomerOrderMetrics,
    isPerfectOrder: boolean,
  ): void {
    if (!this.boss || this.boss.defeated) return;

    if (this.boss.id === 'college_horde') {
      const baseProg = customer.items.length >= 2 ? 1.5 : 1.0;
      this.boss.progress = Math.min(this.boss.target, this.boss.progress + baseProg);
      this.emitAudio({ type: 'boss_progress' });

      if (customer.archetype === 'boss_student') {
        this.boss.dormChain += 1;
        if (this.boss.dormChain >= 3) {
          this.boss.dormChain = 0;
          this.boss.dormPartyFlash = 2.5;
          this.boss.progress = Math.min(this.boss.target, this.boss.progress + 2.5);
          this.shiftEventBonus += 55;
          this.recomputeEarnings();
          this.healAllWaitingCustomers(8, customer.id);
          this.emitAudio({ type: 'crit_burst' });
          this.emitFx({ type: 'coin_shower', xNorm: 0.5, yNorm: 0.42, count: 18 });
          this.emitFx({ type: 'heal_wave', xNorm: 0.5, yNorm: 0.42 });
          this.emitFx({
            type: 'floating_text',
            xNorm: 0.5,
            yNorm: 0.25,
            text: '宿舍团建狂欢! +¥55 暴击进度!',
            color: '#38e2f2',
            big: true,
          });
        }
      }
      this.checkBossVictory();
      return;
    }

    if (this.boss.id === 'overtime_workers') {
      const hasPerfect = isPerfectOrder || metrics.perfectItems > 0;
      const hasDrink = metrics.drinksServed > 0;
      if (hasPerfect || hasDrink) {
        if (hasPerfect && hasDrink) {
          this.boss.grudge = 0;
        } else {
          const icedBonusWipe = hasDrink ? this.getCardStacks('side_iced_combo') * 25 : 0;
          this.boss.grudge = Math.max(0, this.boss.grudge - (35 + icedBonusWipe));
        }
        this.healAllWaitingCustomers(6, customer.id);
        this.shiftTipIncome += 28;
        this.recomputeEarnings();
        this.boss.progress = Math.min(this.boss.target, this.boss.progress + 2.0);
        this.emitAudio({ type: 'heal_chime' });
        this.emitAudio({ type: 'boss_progress' });
        this.emitFx({ type: 'heal_wave', xNorm: customerXNorm(slotIndex), yNorm: 0.4 });
        this.emitFx({
          type: 'floating_text',
          xNorm: customerXNorm(slotIndex),
          yNorm: 0.24,
          text: '治愈社畜! 怨气清退 +¥28',
          color: '#4be37d',
          big: true,
        });
      } else {
        this.boss.progress = Math.min(this.boss.target, this.boss.progress + 1.0);
        this.emitAudio({ type: 'boss_progress' });
      }
      this.checkBossVictory();
      return;
    }

    if (this.boss.id === 'rascal_frenzy') {
      const prog = customer.items.length >= 2 ? 1.5 : 1.0;
      this.boss.progress = Math.min(this.boss.target, this.boss.progress + prog);
      this.emitAudio({ type: 'boss_progress' });
      this.checkBossVictory();
    }
  }

  private checkBossVictory(): void {
    if (!this.boss || this.boss.defeated) return;
    if (this.boss.progress < this.boss.target) return;

    this.boss.progress = this.boss.target;
    this.boss.defeated = true;
    this.rascal.active = false;
    this.shiftEventBonus += 60;
    this.recomputeEarnings();

    this.emitAudio({ type: 'boss_clear' });
    this.emitFx({ type: 'coin_shower', xNorm: 0.5, yNorm: 0.36, count: 24 });
    this.emitFx({
      type: 'floating_text',
      xNorm: 0.5,
      yNorm: 0.24,
      text: 'Boss 击破！欢呼收尾！ +¥60',
      color: '#ffe41e',
      big: true,
    });

    // Crisp 5s victory lap so beating a Boss feels punchy and fast!
    if (this.timeRemaining > 5) {
      this.timeRemaining = 5;
    }
  }

  private healAllWaitingCustomers(seconds: number, excludeCustomerId?: number): void {
    for (const c of this.customers) {
      if (!c || c.leaving || c.satisfied) continue;
      if (excludeCustomerId !== undefined && c.id === excludeCustomerId) continue;
      c.patience = Math.min(c.maxPatience, c.patience + seconds);
      c.healFlashTimer = 1.3;
      this.updateCustomerMood(c);
    }
  }

  private healAllWaitingCustomersPercent(pct: number): void {
    for (const c of this.customers) {
      if (!c || c.leaving || c.satisfied) continue;
      c.patience = Math.min(c.maxPatience, c.patience + c.maxPatience * pct);
      c.healFlashTimer = 1.4;
      this.updateCustomerMood(c);
    }
  }

  private recomputeEarnings(): void {
    this.shiftEarnings = Math.max(
      0,
      this.shiftGrossIncome +
        this.shiftTipIncome +
        this.shiftEventBonus +
        this.shiftContractBonus -
        this.wastePenalty,
    );
    this.save.money = Math.max(0, this.moneyAtShiftStart + this.shiftEarnings);
  }

  // ==================== Events, Pigeon & Rascal ====================

  private planShiftEvents(): ScheduledEvent[] {
    if (this.activeContract === 'pigeon_revenge') {
      return [
        { triggerAtElapsed: this.shiftDuration * 0.22, eventId: 'pigeon_thief', fired: false },
        { triggerAtElapsed: this.shiftDuration * 0.52, eventId: 'pigeon_thief', fired: false },
        { triggerAtElapsed: this.shiftDuration * 0.78, eventId: 'pigeon_thief', fired: false },
      ];
    }

    if (this.activeContract === 'storm_flicker') {
      return [
        { triggerAtElapsed: this.shiftDuration * 0.28, eventId: 'power_flicker', fired: false },
        { triggerAtElapsed: this.shiftDuration * 0.65, eventId: 'power_flicker', fired: false },
      ];
    }

    const t1 = this.shiftDuration * 0.3;
    const t2 = this.shiftDuration * 0.65;

    let first: RandomEventId;
    let second: RandomEventId;

    if (this.mode === 'story' && this.day === 1) {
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
    } else if (this.boss !== null) {
      const pool: RandomEventId[] = ['pigeon_thief', 'night_rain', 'patrol_uncle'];
      first = this.pickRandom(pool);
      second = this.pickRandom(pool.filter((e) => e !== first));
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
        const previewBounty = this.computePigeonBounty('player');
        this.activeEvent = {
          id: 'pigeon_thief',
          name: '肥鸽子偷袭!',
          subtitle: `快点柜台肥鸽子轰走它! 护食奖 +¥${previewBounty}`,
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

  private computePigeonBounty(source: 'player' | 'helper' | 'chaos_tamer'): number {
    const hasBountyCard = this.getCardStacks('side_pigeon_bounty') > 0;
    const isRevengeContract = this.activeContract === 'pigeon_revenge';
    let bounty = PIGEON_SHOO_BONUS;
    if (hasBountyCard && isRevengeContract) {
      bounty = 65;
    } else if (hasBountyCard) {
      bounty = 45;
    } else if (isRevengeContract) {
      bounty = 35;
    }
    if (source === 'chaos_tamer') {
      bounty = Math.max(bounty, 35);
    }
    return bounty;
  }

  private shooPigeonInternal(source: 'player' | 'helper' | 'chaos_tamer'): void {
    this.pigeon.phase = 'shooed';
    this.pigeonExitTimer = 0;

    const bounty = this.computePigeonBounty(source);
    this.shiftEventBonus += bounty;
    this.recomputeEarnings();
    this.save.totalPigeonsShooed += 1;
    this.unlockAchievement('pigeon_guard');

    // side_pigeon_bounty: +2 combo + free perfect nuggets on tray!
    if (this.getCardStacks('side_pigeon_bounty') > 0) {
      this.combo += 2;
      if (this.combo > this.maxCombo) {
        this.maxCombo = this.combo;
      }
      if (this.combo >= 5) this.unlockAchievement('combo_5');
      if (this.combo >= 10) this.unlockAchievement('combo_10');
      if (this.plating.length < MAX_PLATING) {
        const autoS =
          this.save.upgrades.auto_seasoner >= 2 ? this.findAutoSeasoningFor('nuggets') : null;
        this.plating.push({
          id: this.nextPlatedId++,
          food: 'nuggets',
          quality: 'perfect',
          seasoning: autoS,
          popAnim: 1,
        });
        this.selectedPlatingIndex = this.plating.length - 1;
        this.refreshPlatingMatchedFlags();
      }
    }

    this.emitAudio({ type: 'pigeon_shoo' });
    this.emitFx({ type: 'feathers', xNorm: this.pigeon.xNorm, yNorm: this.pigeon.yNorm });
    this.emitFx({
      type: 'floating_text',
      xNorm: this.pigeon.xNorm,
      yNorm: this.pigeon.yNorm - 0.05,
      text:
        source === 'chaos_tamer'
          ? `克星哨拦截肥鸽! +¥${bounty}`
          : source === 'helper'
            ? `鸡王轰飞肥鸽! +¥${bounty}`
            : `成功防鸽! +¥${bounty}`,
      color: '#ffe41e',
      big: true,
    });

    if (source === 'helper') {
      this.helperAnimTimer = 2.2;
      this.helperSpeech = '鸡王出击! 肥鸽子休想抢鸡排!';
      this.emitFx({ type: 'helper_action', text: '鸡王自动赶走肥鸽子!' });
      this.triggerKingTurboDrop(this.pigeon.xNorm, this.pigeon.yNorm);
    }

    if (source === 'chaos_tamer') {
      this.healAllWaitingCustomersPercent(0.25);
      this.emitAudio({ type: 'heal_chime' });
      this.emitFx({ type: 'heal_wave', xNorm: 0.5, yNorm: 0.42 });
      if (this.boss && !this.boss.defeated) {
        this.boss.progress = Math.min(this.boss.target, this.boss.progress + 1.2);
        this.emitAudio({ type: 'boss_progress' });
        this.checkBossVictory();
      }
    }
  }

  private spawnRascalMischief(): void {
    const activeFryers = this.fryers.filter(
      (f) => f.unlocked && f.food !== null && f.quality !== 'burnt',
    );
    const targetFryer =
      activeFryers.length > 0 && this.rng() < 0.5 ? this.pickRandom(activeFryers) : null;

    if (targetFryer) {
      this.rascal = {
        active: true,
        phase: 'incoming',
        targetStation: 'fryer',
        targetFryerIndex: targetFryer.id,
        timer: 0,
        maxTime: RASCAL_MISCHIEF_TIME,
        xNorm: fryerXNorm(targetFryer.id),
        yNorm: 0.62,
        taunt: '嘻嘻！我乱按油锅开关！',
      };
    } else {
      this.rascal = {
        active: true,
        phase: 'incoming',
        targetStation: 'flour',
        targetFryerIndex: -1,
        timer: 0,
        maxTime: RASCAL_MISCHIEF_TIME,
        xNorm: 0.16,
        yNorm: 0.72,
        taunt: '嘻嘻！我要拍你面粉盆！',
      };
    }
    this.rascalExitTimer = 0;
    this.emitAudio({ type: 'rascal_swap' });
  }

  private flickRascalInternal(source: 'player' | 'helper' | 'chaos_tamer'): void {
    this.rascal.phase = 'flicked';
    this.rascalExitTimer = 0;

    const reward = source === 'chaos_tamer' ? 35 : 25;
    this.shiftEventBonus += reward;
    this.recomputeEarnings();

    this.emitAudio({ type: 'rascal_flick' });
    this.emitFx({ type: 'rascal_bonk', xNorm: this.rascal.xNorm, yNorm: this.rascal.yNorm });
    this.emitFx({
      type: 'floating_text',
      xNorm: this.rascal.xNorm,
      yNorm: this.rascal.yNorm - 0.06,
      text:
        source === 'chaos_tamer'
          ? `克星哨秒拦熊孩子! +¥${reward}`
          : source === 'helper'
            ? `鸡王拦截熊孩子! +¥${reward}`
            : `弹走熊孩子! +¥${reward}`,
      color: '#ffe41e',
      big: true,
    });

    if (source === 'helper') {
      this.helperAnimTimer = 2.0;
      this.helperSpeech = '鸡王护摊！熊孩子别捣乱！';
      this.emitFx({ type: 'helper_action', text: '鸡王拦截熊孩子!' });
      this.triggerKingTurboDrop(this.rascal.xNorm, this.rascal.yNorm);
    }

    if (this.boss) {
      this.boss.mischiefCleared += 1;
      if (!this.boss.defeated) {
        const progGain = source === 'chaos_tamer' ? 2.7 : 1.5;
        this.boss.progress = Math.min(this.boss.target, this.boss.progress + progGain);
        this.emitAudio({ type: 'boss_progress' });
        this.checkBossVictory();
      }
    }

    if (source === 'chaos_tamer') {
      this.healAllWaitingCustomersPercent(0.25);
      this.emitAudio({ type: 'heal_chime' });
      this.emitFx({ type: 'heal_wave', xNorm: 0.5, yNorm: 0.42 });
    }
  }

  private triggerKingTurboDrop(xNorm: number, yNorm: number): void {
    if (this.getCardStacks('side_king_turbo') <= 0) return;
    this.shiftEventBonus += 22;
    this.recomputeEarnings();
    this.emitFx({ type: 'coin_shower', xNorm, yNorm, count: 6 });
    this.emitFx({
      type: 'floating_text',
      xNorm,
      yNorm: Math.max(0.2, yNorm - 0.08),
      text: '鸡王打工赏 +¥22!',
      color: '#ffe41e',
    });
  }

  // ==================== Customer Spawning ====================

  private spawnCustomer(opts?: {
    archetype?: CustomerArchetypeId;
    isRain?: boolean;
    isRushRider?: boolean;
    isPatrolUncle?: boolean;
    allowOverflowToMaxSlots?: boolean;
  }): boolean {
    const maxSlots =
      opts?.allowOverflowToMaxSlots || this.boss !== null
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

    let archetypeId = opts?.archetype;
    let isBossUnit = false;
    if (!archetypeId && this.boss && !this.boss.defeated) {
      if (this.bossSpawnsThisShift === 0 || this.rng() < 0.85) {
        archetypeId = this.getBossCustomerArchetype(this.boss.id);
        isBossUnit = true;
      }
      this.bossSpawnsThisShift += 1;
    }
    if (!archetypeId) {
      archetypeId = this.pickWeightedArchetype();
    } else if (
      archetypeId === 'boss_student' ||
      archetypeId === 'boss_overtime' ||
      archetypeId === 'boss_rascal'
    ) {
      isBossUnit = true;
    }

    const def = CUSTOMER_ARCHETYPES[archetypeId];
    const isRainCustomer = Boolean(
      opts?.isRain ||
        this.activeEvent?.id === 'night_rain' ||
        this.activeContract === 'storm_flicker' ||
        this.activeContract === 'boss_overdrive',
    );

    const order = opts?.isPatrolUncle
      ? this.generatePatrolOrder()
      : this.generateOrderForArchetype(archetypeId);

    // Apply spice_contagion flavor to next newly spawned customer!
    let isContagionOrder = false;
    if (this.contagionFlavor !== null) {
      const friedReq = order.items.find((it) => FOODS[it.food].needsSeasoning);
      if (friedReq) {
        friedReq.seasoning = this.contagionFlavor;
        this.contagionFlavor = null;
        isContagionOrder = true;
      }
    }

    const neonLv = Math.max(0, Math.min(3, this.save.upgrades.neon_sign));
    const heatDef = HEAT_LEVELS[this.heat] ?? HEAT_LEVELS[0];
    let patienceScale =
      NEON_PATIENCE_MULT[neonLv] *
      (this.difficulty === 'hard' ? 0.88 : 1.0) *
      heatDef.patienceMult;

    if (this.getCardStacks('curse_glass_patience') > 0) {
      patienceScale *= 0.74;
    }
    if (this.activeContract === 'calm_lantern') {
      patienceScale *= 1.12;
    } else if (this.activeContract === 'chili_fiesta') {
      patienceScale *= 0.88;
    }

    const multiGrace = Math.max(0, order.items.length - 1) * 5;
    const basePatience = opts?.isPatrolUncle ? 42 : def.patienceSec;
    const maxPatience = Math.max(10, Math.round((basePatience * patienceScale + multiGrace) * 10) / 10);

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
      isBossUnit: isBossUnit ? true : undefined,
      swapTimer: archetypeId === 'boss_rascal' ? 9 + this.rng() * 3 : undefined,
      swapFlashTimer: 0,
      grudgeFlashTimer: 0,
      healFlashTimer: 0,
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
    if (isContagionOrder) {
      this.contagionCustomerIds.add(id);
    }
    return true;
  }

  private getBossCustomerArchetype(bossId: BossId): CustomerArchetypeId {
    switch (bossId) {
      case 'college_horde':
        return 'boss_student';
      case 'overtime_workers':
        return 'boss_overtime';
      case 'rascal_frenzy':
        return 'boss_rascal';
    }
  }

  private pickWeightedArchetype(): CustomerArchetypeId {
    const effectiveDay = this.mode === 'endless' ? Math.max(6, this.day) : this.day;
    const eligible = (Object.keys(CUSTOMER_ARCHETYPES) as CustomerArchetypeId[]).filter((id) => {
      const def = CUSTOMER_ARCHETYPES[id];
      if (def.weight <= 0) return false;
      if (this.activeContract === 'vlogger_night' && (id === 'vlogger' || id === 'critic')) {
        return true;
      }
      if (this.activeContract === 'king_parade' && id === 'superfan') {
        return true;
      }
      return def.minDay <= effectiveDay;
    });

    const getWeight = (id: CustomerArchetypeId): number => {
      let w = CUSTOMER_ARCHETYPES[id].weight;
      if (this.activeContract === 'rider_blitz' && id === 'rider') w *= 3.5;
      if (this.activeContract === 'vlogger_night' && (id === 'vlogger' || id === 'critic')) {
        w *= 3.5;
      }
      if (this.activeContract === 'king_parade' && id === 'superfan') w *= 3.5;
      return w;
    };

    let totalWeight = 0;
    for (const id of eligible) {
      totalWeight += getWeight(id);
    }
    let roll = this.rng() * totalWeight;
    for (const id of eligible) {
      roll -= getWeight(id);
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
    if (this.sausages.unlocked && this.rng() < 0.45) {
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

    const hasSausage = this.sausages.unlocked;
    const hasDrinks = this.drinks.plum_juice.unlocked;
    const hasDrumstickNuggets = this.save.upgrades.unlock_drumstick_nuggets >= 1;
    const hasBurger =
      this.save.upgrades.unlock_burger >= 1 || this.getCardStacks('side_burger_empire') > 0;
    const drinkPool: Array<'plum_juice' | 'lemon_tea'> = ['plum_juice', 'lemon_tea'];

    const pickSeasoning = (preferPlum = false): SeasoningKind => {
      if (
        this.activeContract === 'chili_fiesta' ||
        this.getCardStacks('curse_spicy_tyrant') > 0
      ) {
        if (this.rng() < 0.75) return 'devil_chili';
      }
      if (preferPlum && this.rng() < 0.6) {
        return 'plum_powder';
      }
      if (archetypeId === 'tipsy' && this.rng() < 0.55) {
        return 'devil_chili';
      }
      return this.pickRandom(SEASONING_LIST);
    };

    // Boss 3 Rascal prefers nuggets / sausage / plum_powder, gracefully falling back to unlocked
    if (archetypeId === 'boss_rascal') {
      const primaryFood: FriedFoodKind = hasDrumstickNuggets
        ? this.rng() < 0.7
          ? 'nuggets'
          : 'drumstick'
        : 'cutlet';
      const items: OrderRequirement[] = [
        {
          food: primaryFood,
          seasoning: pickSeasoning(true),
          fulfilled: false,
        },
      ];
      if (hasSausage && this.rng() < 0.72) {
        items.push({ food: 'sausage', seasoning: null, fulfilled: false });
      } else if (hasDrinks && this.rng() < 0.5) {
        items.push({ food: this.pickRandom(drinkPool), seasoning: null, fulfilled: false });
      }
      const baseReward = items.reduce((acc, it) => acc + FOODS[it.food].price, 0);
      return {
        items,
        orderName: items.length > 1 ? '熊孩子馋嘴套' : FOODS[primaryFood].shortName,
        isHiddenCombo: false,
        baseReward,
      };
    }

    // Check eligible hidden combos
    const unlockedCombos = HIDDEN_COMBOS.filter((combo) =>
      combo.requiredUpgrades.every((u) => this.save.upgrades[u] >= 1),
    );
    const comboChance =
      archetypeId === 'superfan'
        ? 0.55
        : this.activeContract === 'king_parade'
          ? 0.36
          : 0.24;
    if (unlockedCombos.length > 0 && archetypeId !== 'boss_student' && this.rng() < comboChance) {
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

    // Build standard / Boss 1 / Boss 2 order
    const friedPool: FriedFoodKind[] = ['cutlet'];
    if (hasDrumstickNuggets) {
      friedPool.push('drumstick', 'nuggets');
    }
    const mainPool: Array<FriedFoodKind | 'burger'> = [...friedPool];
    if (hasBurger) {
      mainPool.push('burger');
    }

    const primaryFood = this.pickRandom(mainPool);
    const items: OrderRequirement[] = [
      {
        food: primaryFood,
        seasoning: FOODS[primaryFood].needsSeasoning ? pickSeasoning() : null,
        requirePerfect: requirePerfect ? true : undefined,
        fulfilled: false,
      },
    ];

    let multiChance = this.dayConfig.multiItemChance;
    if (archetypeId === 'boss_student') {
      multiChance = Math.max(multiChance, 0.78);
    }
    if (this.getCardStacks('curse_spicy_tyrant') > 0) {
      multiChance = Math.min(0.95, multiChance + 0.35);
    }
    if (this.activeContract === 'king_parade') {
      multiChance = Math.min(0.95, multiChance + 0.28);
    }

    // Boss 2 overtime workers love iced drinks if unlocked!
    if (archetypeId === 'boss_overtime' && hasDrinks && this.rng() < 0.75) {
      items.push({
        food: this.pickRandom(drinkPool),
        seasoning: null,
        fulfilled: false,
      });
    } else if (this.rng() < multiChance) {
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

      if (
        hasSausage &&
        hasDrinks &&
        multiChance >= 0.5 &&
        this.rng() < multiChance * 0.45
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
      archetypeId === 'boss_student' && items.length > 1
        ? '宿舍拼单大餐'
        : items.length === 1
          ? FOODS[items[0].food].shortName
          : `${FOODS[items[0].food].shortName}套餐`;

    return {
      items,
      orderName,
      isHiddenCombo: false,
      baseReward,
    };
  }

  // ==================== Draft & Contract Generation ====================

  private openDraftInternal(): void {
    const activeContractDef = this.activeContract ? NIGHT_CONTRACTS[this.activeContract] : null;
    const freeRerollsLeft =
      (this.save.meta.talents.free_reroll ?? 0) + (activeContractDef?.extraFreeReroll ?? 0);

    this.draftState = {
      options: this.rollDraftOptions(),
      rerollCount: 0,
      freeRerollsLeft,
      rerollCost: 30,
      pickedCardId: null,
    };
    this.phase = 'draft';
    this.activeEvent = null;
    this.powerDim = 0;
    this.pigeon.active = false;
    this.rascal.active = false;
    this.syncActiveRunSave('draft');
    saveGame(this.save);
  }

  private rollDraftOptions(excludePrevious?: RogueCardId[]): RogueCardId[] {
    const eligible = ROGUE_CARDS.filter((card) => {
      const curStacks = this.cards[card.id] ?? 0;
      if (curStacks >= card.maxStacks) return false;
      if (card.bossUnlock && !this.save.meta.unlockedLegendaries.includes(card.id)) {
        return false;
      }
      return true;
    });

    if (eligible.length <= 3) {
      return eligible.map((c) => c.id);
    }

    const preferredPool = excludePrevious
      ? eligible.filter((c) => !excludePrevious.includes(c.id))
      : eligible;
    const pool = preferredPool.length >= 3 ? [...preferredPool] : [...eligible];

    const picked: RogueCardId[] = [];
    while (picked.length < 3 && pool.length > 0) {
      const idx = this.pickWeightedCardIndex(pool);
      const [chosen] = pool.splice(idx, 1);
      picked.push(chosen.id);
    }

    return picked;
  }

  private pickWeightedCardIndex(pool: RogueCardDef[]): number {
    const act = this.dayConfig.act;
    const baseByAct =
      act === 1
        ? { common: 58, rare: 26, cursed: 12, legendary: 4 }
        : act === 2
          ? { common: 44, rare: 34, cursed: 14, legendary: 8 }
          : act === 3
            ? { common: 32, rare: 38, cursed: 16, legendary: 14 }
            : { common: 26, rare: 38, cursed: 18, legendary: 18 };

    const luckLv = Math.max(0, Math.min(3, this.save.meta.talents.rarity_luck ?? 0));
    const talentLuck = RARITY_LUCK_BONUS[luckLv];
    const greedLuck = this.getCardStacks('curse_greed_bell') > 0 ? 0.25 : 0;
    const contractLuck = this.activeContract
      ? NIGHT_CONTRACTS[this.activeContract].rareChanceBonus
      : 0;
    const totalRareBoost = talentLuck + greedLuck + contractLuck;

    const overdriveLegendMult = this.activeContract === 'boss_overdrive' ? 2.0 : 1.0;

    const weights = pool.map((card) => {
      switch (card.rarity) {
        case 'common':
          return Math.max(10, baseByAct.common * (1 - totalRareBoost * 0.45));
        case 'rare':
          return baseByAct.rare * (1 + totalRareBoost * 1.8);
        case 'cursed':
          return baseByAct.cursed * (1 + totalRareBoost * 0.5);
        case 'legendary':
          return baseByAct.legendary * (1 + totalRareBoost * 2.4) * overdriveLegendMult;
      }
    });

    const total = weights.reduce((a, b) => a + b, 0);
    let roll = this.rng() * total;
    for (let i = 0; i < pool.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return i;
    }
    return 0;
  }

  private applyOnPickCardEffects(cardId: RogueCardId): void {
    switch (cardId) {
      case 'side_sausage_tycoon':
        this.save.upgrades.unlock_sausage = Math.max(1, this.save.upgrades.unlock_sausage);
        this.syncEquipmentUnlockState();
        break;
      case 'side_iced_combo':
        this.save.upgrades.unlock_drinks = Math.max(1, this.save.upgrades.unlock_drinks);
        this.syncEquipmentUnlockState();
        break;
      case 'side_burger_empire':
        this.save.upgrades.unlock_burger = Math.max(1, this.save.upgrades.unlock_burger);
        this.syncEquipmentUnlockState();
        break;
      case 'curse_greed_bell':
        this.save.money += 95;
        this.moneyAtShiftStart = this.save.money;
        this.runTotalEarned += 95;
        break;
      default:
        break;
    }
  }

  private generateContractOffer(nextDay: number): ContractOfferState {
    const bossInfo = getBossForDay(nextDay);
    if (bossInfo) {
      return {
        nextDay,
        isBossNight: true,
        bossId: bossInfo.bossId,
        options: ['boss_standard', 'boss_overdrive'],
      };
    }

    const candidates = NORMAL_CONTRACT_POOL.filter((c) => c !== this.activeContract);
    const pool = candidates.length >= 2 ? candidates : [...NORMAL_CONTRACT_POOL];
    const firstRisk = this.pickRandom(pool);

    let second: NightContractId;
    if (this.hearts < this.maxHearts || nextDay <= 4 || this.rng() < 0.35) {
      second = 'calm_lantern';
    } else {
      const rest = pool.filter((c) => c !== firstRisk);
      second = rest.length > 0 ? this.pickRandom(rest) : 'calm_lantern';
    }

    // Put calm_lantern first when player is hurt or in Act I for clear safe-vs-risk framing
    const options: [NightContractId, NightContractId] =
      second === 'calm_lantern' ? ['calm_lantern', firstRisk] : [firstRisk, second];

    return {
      nextDay,
      isBossNight: false,
      bossId: null,
      options,
    };
  }

  // ==================== Matching & Helpers ====================

  private findServeMatches(customer: CustomerEntity): ServeMatch[] {
    const matches: ServeMatch[] = [];
    const usedPlating = new Set<number>();
    const hasKingFormula = this.getCardStacks('spice_king_formula') > 0;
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

      let bestIdx = -1;
      let bestScore = -1;
      for (let pIdx = 0; pIdx < this.plating.length; pIdx++) {
        if (usedPlating.has(pIdx)) continue;
        const item = this.plating[pIdx];
        if (item.food !== req.food) continue;
        if (req.seasoning !== null) {
          if (hasKingFormula) {
            if (item.seasoning === null) continue;
          } else if (item.seasoning !== req.seasoning) {
            continue;
          }
        }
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
        return this.getCardStacks('spice_king_formula') > 0
          ? '还没撒任意粉料!'
          : `还没撒${SEASONINGS[firstMissing.seasoning].shortName}粉!`;
      }
    }
    return `还缺${FOODS[firstMissing.food].shortName}!`;
  }

  private computeTutorialHint(): string {
    if (this.phase !== 'playing') return '';

    if (
      this.rascal.active &&
      (this.rascal.phase === 'incoming' || this.rascal.phase === 'mischief')
    ) {
      return '⚠️ 快点捣蛋熊孩子弹走它! [Space] 赏金 +¥25';
    }

    if (this.mode !== 'story' || this.day !== 1) return '';

    if (
      this.pigeon.active &&
      (this.pigeon.phase === 'swooping' || this.pigeon.phase === 'stealing')
    ) {
      return `⚠️ 快点柜台上的肥鸽子把它轰走! 护食奖 +¥${this.computePigeonBounty('player')}`;
    }

    if (this.serveCount >= 3) {
      return '';
    }

    for (let i = 0; i < this.customers.length; i++) {
      const readiness = this.canServeCustomer(i);
      if (readiness.readyAll || readiness.readyPartial) {
        return '④ 点亮绿框的顾客头像，一键装袋收钱！';
      }
    }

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

    if (this.flourStock <= 0) {
      return '裹粉用完啦！点【裹粉盆】一键补满';
    }

    return '① 点左下【大鸡排】裹粉下油锅！';
  }

  // ==================== Settlement & Run Over ====================

  private finishShift(): ShiftSummary {
    if (this.phase === 'settlement' && this.lastSummary) {
      return this.getLastSummary()!;
    }

    this.recomputeEarnings();
    const earningsBeforeClearBonus = this.shiftEarnings;
    const nightQuota = this.dayConfig.nightQuota;
    const contractDef = this.activeContract ? NIGHT_CONTRACTS[this.activeContract] : null;

    // Boss evaluation (Boss 3 allows surviving full shift with hearts > 0 AND >= 50% progress)
    let bossId: BossId | null = this.boss ? this.boss.id : null;
    let bossDefeated = false;
    let unlockedLegendaryCard: RogueCardId | null = null;

    if (this.boss) {
      if (
        !this.boss.defeated &&
        this.boss.id === 'rascal_frenzy' &&
        this.hearts > 0 &&
        this.boss.progress >= this.boss.target * 0.5
      ) {
        this.boss.defeated = true;
        this.emitAudio({ type: 'boss_clear' });
      }
      bossDefeated = this.boss.defeated;
    }

    const quotaMet = bossId !== null ? bossDefeated : earningsBeforeClearBonus >= nightQuota;

    let heartDelta = 0;
    if (quotaMet) {
      this.nightsCleared += 1;
      if (contractDef) {
        if (contractDef.flatClearBonus > 0) {
          this.shiftContractBonus += contractDef.flatClearBonus;
          this.recomputeEarnings();
        }
        if (contractDef.starEmblemBonus > 0) {
          this.runContractEmblems += contractDef.starEmblemBonus;
        }
        if (contractDef.healHeartOnClear && this.hearts < this.maxHearts) {
          this.hearts = Math.min(this.maxHearts, this.hearts + 1);
          heartDelta = 1;
        }
      }
    } else {
      this.hearts = Math.max(0, this.hearts - 1);
      heartDelta = -1;
    }

    const runFailed = this.hearts <= 0;

    // Handle Boss First-Time Meta Legendary Unlock & Boss Achievements
    if (bossId !== null && bossDefeated) {
      if (!this.bossesDefeated.includes(bossId)) {
        this.bossesDefeated.push(bossId);
      }
      if (bossId === 'college_horde') this.unlockAchievement('boss1_clear');
      if (bossId === 'overtime_workers') this.unlockAchievement('boss2_clear');
      if (bossId === 'rascal_frenzy') this.unlockAchievement('boss3_clear');
      if (this.day >= 16) this.unlockAchievement('endless_16');

      const bossDef = BOSS_DEFINITIONS[bossId];
      if (!this.save.meta.defeatedBossesEver.includes(bossId)) {
        this.save.meta.defeatedBossesEver.push(bossId);
      }
      if (!this.save.meta.unlockedLegendaries.includes(bossDef.unlocksCardId)) {
        this.save.meta.unlockedLegendaries.push(bossDef.unlocksCardId);
        unlockedLegendaryCard = bossDef.unlocksCardId;
        if (!this.runNewlyUnlockedLegendaries.includes(bossDef.unlocksCardId)) {
          this.runNewlyUnlockedLegendaries.push(bossDef.unlocksCardId);
        }
      }
    }

    const netProfit = this.shiftEarnings;
    const target = this.dayConfig.targetEarnings;
    const ratio = target > 0 ? netProfit / target : 1;
    let rank: ShiftRank;
    if ((ratio >= 1.35 && this.lostCount <= 1) || ratio >= 1.55 || (bossDefeated && ratio >= 1.0)) {
      rank = 'S';
    } else if (ratio >= 1.0 || bossDefeated) {
      rank = 'A';
    } else if (ratio >= 0.65 || quotaMet) {
      rank = 'B';
    } else {
      rank = 'C';
    }

    // End-of-shift achievements
    if (this.maxCombo >= 5) this.unlockAchievement('combo_5');
    if (this.maxCombo >= 10) this.unlockAchievement('combo_10');
    if (netProfit >= 320) this.unlockAchievement('rich_stall');

    // Run-level stats
    this.runMaxCombo = Math.max(this.runMaxCombo, this.maxCombo);
    this.runTotalServed += this.serveCount;
    this.runTotalEarned += netProfit;

    // Night 12 Boss Victory completes the 12-night campaign!
    const storyCompleted =
      this.mode === 'story' && this.day === STORY_DAYS.length && bossDefeated && !runFailed;

    // Determine next day (retry Boss if failed with hearts > 0; otherwise advance!)
    if (bossId !== null && !bossDefeated && !runFailed) {
      this.pendingNextDay = this.day;
    } else {
      this.pendingNextDay = this.day + 1;
    }

    if (this.day > this.save.highestDay) {
      this.save.highestDay = this.day;
    }
    if (!runFailed && quotaMet && this.pendingNextDay > this.save.highestDay) {
      this.save.highestDay = this.pendingNextDay;
    }

    if (this.mode === 'story') {
      const savedDay = Math.min(STORY_DAYS.length, this.pendingNextDay);
      if (savedDay > this.save.day) {
        this.save.day = savedDay;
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
      act: this.dayConfig.act,
      mode: this.mode,
      difficulty: this.difficulty,
      heat: this.heat,
      grossIncome: this.shiftGrossIncome,
      tipIncome: this.shiftTipIncome,
      eventBonus: this.shiftEventBonus,
      contractBonus: this.shiftContractBonus,
      wastePenalty: this.wastePenalty,
      netProfit,
      nightQuota,
      quotaMet,
      heartsRemaining: this.hearts,
      maxHearts: this.maxHearts,
      heartDelta,
      customersServed: this.serveCount,
      customersLost: this.lostCount,
      perfectPulls: this.perfectCount,
      maxCombo: this.maxCombo,
      reputationDelta: this.shiftRepDelta,
      rank,
      diaryLine: this.pickDiaryLine(rank, storyCompleted, bossId, bossDefeated, runFailed),
      newAchievements: [...this.shiftNewAchievements],
      bossId,
      bossDefeated,
      unlockedLegendaryCard,
      storyCompleted,
      runFailed,
    };

    this.lastSummary = summary;
    this.phase = 'settlement';
    this.activeEvent = null;
    this.powerDim = 0;
    this.pigeon.active = false;
    this.rascal.active = false;
    this.emitAudio({ type: 'night_end', rank });

    if (this.runActive && !runFailed) {
      this.syncActiveRunSave('draft');
    }
    saveGame(this.save);

    return this.getLastSummary()!;
  }

  private settleRunOver(victory: boolean): RunOverSummary {
    const emblemsFromNights = this.nightsCleared * 4;
    const emblemsFromBosses = this.bossesDefeated.length * 15;
    const emblemsFromCombo = Math.floor(this.runMaxCombo / 2) * 2;
    const baseSubtotal =
      emblemsFromNights + emblemsFromBosses + emblemsFromCombo + this.runContractEmblems;

    const heatDef = HEAT_LEVELS[this.heat] ?? HEAT_LEVELS[0];
    const boostLv = Math.max(0, Math.min(2, this.save.meta.talents.emblem_boost ?? 0));
    const boostMult = EMBLEM_BOOST_MULT[boostLv];
    const gamblerMult = this.starterId === 'midnight_gambler' ? 1.2 : 1.0;

    const rawTotal = Math.round(baseSubtotal * heatDef.emblemBonusMult * boostMult * gamblerMult);
    const incremental =
      this.emblemsAlreadyAwardedInRun === 0
        ? Math.max(5, rawTotal)
        : Math.max(0, rawTotal - this.emblemsAlreadyAwardedInRun);

    const totalEmblemsEarned = incremental;
    const emblemsFromContractsAndHeat = Math.max(
      0,
      totalEmblemsEarned - (emblemsFromNights + emblemsFromBosses + emblemsFromCombo),
    );

    this.save.meta.starEmblems += totalEmblemsEarned;
    this.save.meta.totalEmblemsEarned += totalEmblemsEarned;
    this.emblemsAlreadyAwardedInRun += totalEmblemsEarned;

    if (victory) {
      this.save.meta.runsCompleted += 1;
      if (this.heat > this.save.meta.highestHeatCleared) {
        this.save.meta.highestHeatCleared = this.heat;
      }
    }

    const cardsCollected: Array<{ id: RogueCardId; stacks: number }> = [];
    for (const def of ROGUE_CARDS) {
      const stacks = this.cards[def.id] ?? 0;
      if (stacks > 0) {
        cardsCollected.push({ id: def.id, stacks });
      }
    }

    const summary: RunOverSummary = {
      victory,
      canContinueEndless: victory,
      starterId: this.starterId,
      heat: this.heat,
      nightsCleared: this.nightsCleared,
      reachedDay: this.day,
      bossesDefeated: [...this.bossesDefeated],
      maxCombo: this.runMaxCombo,
      totalServed: this.runTotalServed,
      totalMoneyEarned: this.runTotalEarned,
      emblemsFromNights,
      emblemsFromBosses,
      emblemsFromCombo,
      emblemsFromContractsAndHeat,
      totalEmblemsEarned,
      newStarEmblemBalance: this.save.meta.starEmblems,
      newlyUnlockedLegendaries: [...this.runNewlyUnlockedLegendaries],
      cardsCollected,
    };

    this.runOverSummary = summary;
    this.save.activeRun = null;
    this.runActive = false;
    this.draftState = null;
    this.contractOffer = null;
    this.phase = 'run_over';
    this.activeEvent = null;
    this.powerDim = 0;
    this.pigeon.active = false;
    this.rascal.active = false;

    saveGame(this.save);
    return this.getRunOverSummary()!;
  }

  private pickDiaryLine(
    rank: ShiftRank,
    storyCompleted: boolean,
    bossId: BossId | null,
    bossDefeated: boolean,
    runFailed: boolean,
  ): string {
    if (runFailed) {
      return '今晚油温熄了火，但攒下的鸡王星徽与传承手艺，明晚将让你卷土重来！';
    }
    if (storyCompleted) {
      return '十二夜三幕封神！从宿舍拼单到熊孩子狂潮，街角「正新鸡王」已成不灭传奇！';
    }
    if (bossId && bossDefeated) {
      if (bossId === 'college_horde') {
        return '404 宿舍全员炫饱鸡排，整栋宿舍楼都在刷屏「老板油温封神」！';
      }
      if (bossId === 'overtime_workers') {
        return '金脆大鸡排配冰镇酸梅汤，一晚治愈整条写字楼的加班怨气！';
      }
      return '熊孩子狂潮全数镇压！连最皮的小宝都竖起大拇指给鸡王贴小红花！';
    }
    if (bossId && !bossDefeated) {
      return 'Boss 攻势太猛丢了一颗招牌护盾心！赶紧抽卡升级，明晚再战！';
    }
    if (rank === 'S') {
      return `今晚油温拉满，${this.perfectCount}次咔嚓金脆让整条夜市街都飘着鸡排香！`;
    }
    if (rank === 'A') {
      return '雨夜烟火气正旺，热腾腾的鸡排和笑声把街角点得透亮。';
    }
    if (rank === 'B') {
      return '稳扎稳打收摊点钞，选张好牌升级装备继续冲刺 Boss 夜！';
    }
    return '今晚手忙脚乱交了点学费，擦亮炸篮明晚一定把节奏找回来！';
  }

  // ==================== Active Run Persistence Helpers ====================

  private hydrateFromActiveRun(active: ActiveRunSave): void {
    this.mode = active.mode;
    this.starterId = active.starterId;
    this.heat = active.heat;
    this.day = active.day;
    this.maxHearts = active.maxHearts;
    this.hearts = active.hearts;
    this.cards = { ...active.cards };
    this.activeContract = active.activeContract;
    this.bossesDefeated = [...active.bossesDefeated];
    this.runMaxCombo = active.runMaxCombo;
    this.runTotalServed = active.runTotalServed;
    this.runTotalEarned = active.runTotalEarned;
    this.runContractEmblems = active.runContractEmblems;
    this.draftState = active.draftState
      ? { ...active.draftState, options: [...active.draftState.options] }
      : null;
    this.contractOffer = active.contractOffer
      ? {
          ...active.contractOffer,
          options: [active.contractOffer.options[0], active.contractOffer.options[1]],
        }
      : null;
    this.nightsCleared =
      active.pendingStep === 'playing'
        ? Math.max(0, active.day - 1)
        : Math.max(1, active.day);
    this.pendingNextDay = active.contractOffer?.nextDay ?? active.day + 1;
  }

  private syncActiveRunSave(pendingStep: ActiveRunSave['pendingStep']): void {
    if (!this.runActive || this.hearts <= 0) {
      this.save.activeRun = null;
      return;
    }
    this.save.activeRun = {
      active: true,
      mode: this.mode,
      starterId: this.starterId,
      heat: this.heat,
      day: this.day,
      money: this.save.money,
      reputation: this.save.reputation,
      hearts: this.hearts,
      maxHearts: this.maxHearts,
      upgrades: { ...this.save.upgrades },
      cards: { ...this.cards },
      activeContract: this.activeContract,
      bossesDefeated: [...this.bossesDefeated],
      runMaxCombo: this.runMaxCombo,
      runTotalServed: this.runTotalServed,
      runTotalEarned: this.runTotalEarned,
      runContractEmblems: this.runContractEmblems,
      pendingStep,
      draftState: this.draftState
        ? { ...this.draftState, options: [...this.draftState.options] }
        : null,
      contractOffer: this.contractOffer
        ? {
            ...this.contractOffer,
            options: [this.contractOffer.options[0], this.contractOffer.options[1]],
          }
        : null,
    };
  }

  // ==================== Low-Level Utilities ====================

  private getCardStacks(id: RogueCardId): number {
    return this.cards[id] ?? 0;
  }

  private getEffectiveHelperLevel(): number {
    const base = this.save.upgrades.helper_king ?? 0;
    return this.getCardStacks('side_king_turbo') > 0 ? Math.max(1, base) : base;
  }

  private isRainGoldActive(): boolean {
    return (
      this.rainIntensity >= 0.5 ||
      this.activeEvent !== null ||
      this.boss !== null ||
      this.activeContract === 'storm_flicker'
    );
  }

  private computeExtraPigeonInterval(): number {
    const hasCard = this.getCardStacks('side_pigeon_bounty') > 0;
    const hasContract = this.activeContract === 'pigeon_revenge';
    if (hasCard && hasContract) return 14;
    if (hasCard) return 18;
    return 22;
  }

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

    const sausageUnlocked =
      this.save.upgrades.unlock_sausage >= 1 || this.getCardStacks('side_sausage_tycoon') > 0;
    this.sausages = {
      unlocked: sausageUnlocked,
      readyCount: startingShift && sausageUnlocked ? 1 : 0,
      maxCount: MAX_SAUSAGES,
      cookProgress: 0,
    };

    const drinksUnlocked =
      this.save.upgrades.unlock_drinks >= 1 || this.getCardStacks('side_iced_combo') > 0;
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
    this.sausages.unlocked =
      this.save.upgrades.unlock_sausage >= 1 || this.getCardStacks('side_sausage_tycoon') > 0;
    const drinksUnlocked =
      this.save.upgrades.unlock_drinks >= 1 || this.getCardStacks('side_iced_combo') > 0;
    this.drinks.plum_juice.unlocked = drinksUnlocked;
    this.drinks.lemon_tea.unlocked = drinksUnlocked;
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
      if (day === 7 || day === 11) return 0.58;
      if (day === 3 || day === 6) return 0.35;
    }
    return 0.18;
  }

  private getOrCreateMetrics(customerId: number): CustomerOrderMetrics {
    let m = this.customerMetrics.get(customerId);
    if (!m) {
      m = {
        perfectItems: 0,
        goodItems: 0,
        overcookedItems: 0,
        phoenixItems: 0,
        failedRequirePerfect: false,
        seasonedItems: 0,
        seasoningBonusFlat: 0,
        hasDevilChili: false,
        hasPlumOrCumin: false,
        lastSeasoning: null,
        sausagesServed: 0,
        drinksServed: 0,
        burgersServed: 0,
        hadMidasTray: false,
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
