import {
  BOSS_DEFINITIONS,
  createDefaultPriceBoosts,
  createDefaultUpgrades,
  CUSTOMER_ARCHETYPES,
  ECONOMY_CAPS,
  FOODS,
  getBossForDay,
  getCardSellRefund,
  getDayConfig,
  getPriceBoostCost as calcPriceBoostCost,
  HEAT_LEVELS,
  HIDDEN_COMBOS,
  MAX_CORE_CARD_SLOTS,
  META_TALENT_MAP,
  NIGHT_CONTRACTS,
  NORMAL_CONTRACT_POOL,
  PRICE_BOOST_MAP,
  ROGUE_CARD_MAP,
  ROGUE_CARDS,
  SEASONING_LIST,
  SEASONINGS,
  STARTER_MAP,
  STORY_DAYS,
  TACTICAL_MAP,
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
  BulletTimeState,
  ChainRuntimeState,
  CircuitBreakerState,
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
  InspectionAuditState,
  MetaData,
  MetaTalentId,
  NightContractId,
  OrderRequirement,
  PigeonSquadState,
  PigeonState,
  PlatedItem,
  PriceBoostId,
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
  ShopCardOffer,
  ShopMarketState,
  StarterId,
  TacticalItemId,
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
  hasPlumPowder: boolean;
  hasPlumOrCumin: boolean;
  lastSeasoning: SeasoningKind | null;
  sausagesServed: number;
  drinksServed: number;
  burgersServed: number;
  hadMidasTray: boolean;
  platedCountAtServe: number;
}

interface ServeMatch {
  reqIdx: number;
  source: 'plating' | 'sausage' | 'plum_juice' | 'lemon_tea';
  platingIndex?: number;
  autoBurger?: boolean;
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
const MAX_HOOKED_STACKS = 8;
const SAUSAGE_BASE_COOK_SEC = 4.2;
const SAUSAGE_HELPER_COOK_SEC = 2.6;
const DRINK_AUTO_POUR_SEC = 1.2;
const DRINK_HELPER_POUR_SEC = 0.85;
const BURNT_WASTE_PENALTY = 6;
const TRASH_WASTE_PENALTY = 4;
const PIGEON_STEAL_TIME = 3.8;
const PIGEON_HELPER_SHOO_TIME = 1.1;
const PIGEON_SHOO_BONUS = 15;
const PIGEON_WORK_CYCLE_SEC = 5.0;
const PIGEON_KING_DELIVERY_SEC = 3.5;
const RASCAL_MISCHIEF_TIME = 3.6;
const RASCAL_HELPER_FLICK_TIME = 1.1;
const CHAOS_TAMER_INTERCEPT_TIME = 0.45;
const MAX_SIM_STEP = 0.05;
const MAX_OIL_CHAIN_RECURSION = 6;
const MAX_AROMA_AUTO_CHAINS = 2;

const THERMO_BURN_SLOWDOWN = [1.0, 0.62, 0.42, 0.25] as const;
const THERMO_HEAT_MULT = [1.0, 0.85, 0.72, 0.6] as const;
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

const CARD_ROLE_PRIORITY: Record<RogueCardDef['chainRole'], number> = {
  core: 0,
  multiplier: 1,
  trigger: 2,
  cursed: 3,
};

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

function createInactiveCircuitBreaker(): CircuitBreakerState {
  return {
    active: false,
    remaining: 0,
    duration: 8.0,
    clicksDone: 0,
    clicksNeeded: 4,
    flashTimer: 0,
  };
}

function createInactiveInspection(): InspectionAuditState {
  return {
    active: false,
    remaining: 0,
    duration: 15.0,
    strikes: 0,
    maxStrikes: 2,
    fineTotal: 0,
  };
}

function createInactiveBulletTime(): BulletTimeState {
  return {
    active: false,
    timer: 0,
    duration: 0.45,
    timeScale: 1.0,
    zoom: 1.0,
    shockwaveProgress: 0,
    bannerTitle: '',
    bannerSub: '',
    color: '#ffe41e',
    cooldown: 0,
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
  private priceBoosts: Record<PriceBoostId, number> = createDefaultPriceBoosts();
  private activeTacticals: TacticalItemId[] = [];
  private pigeonWorkers = 0;
  private pigeonKingTier = 0;
  private kingRainExtraBonus = 0;
  private activeContract: NightContractId | null = null;
  private draftState: DraftState | null = null;
  private shopMarket: ShopMarketState | null = null;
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

  // Combo, Fever, Weather, Ultimate & Chain Runtime State
  private combo = 0;
  private maxCombo = 0;
  private feverTimer = 0;
  private patienceFreezeTimer = 0;
  private rainIntensity = 0.25;
  private baseRainIntensity = 0.15;
  private powerDim = 0;
  private stormFlickerTimer = 0;

  private ultCharge = 0;
  private ultActiveTimer = 0;
  private ultAutoServeTimer = 0;
  private ultReadyAnnounced = false;

  private oilChainCount = 0;
  private oilChainMult = 1.0;
  private oilChainTimer = 0;
  private smokeStacks = 0;
  private freshStacks = 0;
  private chainTriggerCount = 0;
  private chainStepCounter = 0;
  private chainStepDecayTimer = 0;
  private cardGlowTimers: Partial<Record<RogueCardId, number>> = {};
  private expressSingleCounter = 0;
  private sausageSmokeCounter = 0;
  private fryerPerfectPauseTimers: number[] = [0, 0, 0];

  // Recursion guards
  private oilChainRecursionDepth = 0;
  private aromaAutoServeDepth = 0;

  // Per-shift card counters
  private flashFryCooldown = 0;
  private devilChiliOrderCount = 0;
  private contagionFlavor: SeasoningKind | null = null;
  private contagionCustomerIds = new Set<number>();
  private extraPigeonTimer = 24;

  // Pigeon Squad runtime
  private pigeonWorkProgress = 0;
  private pigeonLastActionText = '';
  private pigeonActionFlashTimer = 0;
  private pigeonKingDeliveryTimer = PIGEON_KING_DELIVERY_SEC;

  // Automation God-Gear runtime
  private autoArmAnimTimer = 0;
  private autoArmTargetFryer = -1;
  private conveyorAnimPhase = 0;
  private conveyorTimer = 0;
  private helperAutoServeTimer = 0;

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

  // v4.0 Risk-Reward, Hardcore Events, Bullet-Time & Zero-Deadlock runtime
  private oilHeat = 0;
  private oilLockTimer = 0;
  private circuitBreaker: CircuitBreakerState = createInactiveCircuitBreaker();
  private inspection: InspectionAuditState = createInactiveInspection();
  private bulletTime: BulletTimeState = createInactiveBulletTime();
  private takeoutCount = 0;

  private boss: BossState | null = null;
  private bossSpawnsThisShift = 0;
  private rascals: [RascalMischiefState, RascalMischiefState] = [
    createInactiveRascal(),
    createInactiveRascal(),
  ];
  private rascalSpawnTimer = 10.5;
  private rascalExitTimers: [number, number] = [0, 0];
  private helperInterceptedThisWave = false;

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
    const usedCardSlots = this.getUsedCardSlots();
    const primaryRascal = this.rascals[0].active
      ? this.rascals[0]
      : this.rascals[1].active
        ? this.rascals[1]
        : this.rascals[0];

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
      ultCharge: this.ultCharge,
      ultActiveTimer: this.ultActiveTimer,
      oilHeat: Number(this.oilHeat.toFixed(2)),
      oilLockTimer: this.oilLockTimer,
      circuitBreaker: { ...this.circuitBreaker },
      inspection: { ...this.inspection },
      bulletTime: { ...this.bulletTime },
      usedCardSlots,
      maxCardSlots: MAX_CORE_CARD_SLOTS,
      takeoutCount: this.takeoutCount,
      chain: this.buildChainRuntimeState(),
      pigeonSquad: this.buildPigeonSquadState(),
      activeTacticals: [...this.activeTacticals],
      priceBoosts: { ...this.priceBoosts },
      shopMarket: this.cloneShopMarket(this.shopMarket),
      autoArmAnimTimer: this.autoArmAnimTimer,
      autoArmTargetFryer: this.autoArmTargetFryer,
      conveyorAnimPhase: this.conveyorAnimPhase,
      rainIntensity: this.rainIntensity,
      powerDim: this.powerDim,
      flourStock: this.flourStock,
      maxFlourStock: this.maxFlourStock,
      activeEvent: this.activeEvent ? { ...this.activeEvent } : null,
      activeContract: this.activeContract,
      boss: this.boss ? { ...this.boss } : null,
      rascal: { ...primaryRascal },
      rascals: [{ ...this.rascals[0] }, { ...this.rascals[1] }],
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

  getUsedCardSlots(): number {
    let count = 0;
    for (const stacks of Object.values(this.cards)) {
      if ((stacks ?? 0) > 0) {
        count += 1;
      }
    }
    return count;
  }

  canAcquireCard(cardId: RogueCardId): boolean {
    const def = ROGUE_CARD_MAP[cardId];
    if (!def) return false;
    const cur = this.cards[cardId] ?? 0;
    if (cur >= def.maxStacks) return false;
    if (cur > 0) return true;
    return this.getUsedCardSlots() < MAX_CORE_CARD_SLOTS;
  }

  sellCard(cardId: RogueCardId): { ok: boolean; refund?: number; reason?: string } {
    const stacks = this.cards[cardId] ?? 0;
    if (stacks <= 0) {
      return { ok: false, reason: '未持有该强化卡' };
    }
    const refund = getCardSellRefund(cardId, stacks);
    delete this.cards[cardId];
    delete this.cardGlowTimers[cardId];

    if (this.phase === 'playing' || this.phase === 'paused') {
      this.moneyAtShiftStart = Math.min(ECONOMY_CAPS.maxMoneyCap, this.moneyAtShiftStart + refund);
      this.recomputeEarnings();
    } else {
      this.save.money = Math.min(ECONOMY_CAPS.maxMoneyCap, this.save.money + refund);
      this.moneyAtShiftStart = this.save.money;
    }

    this.emitAudio({ type: 'card_sell' });
    if (this.runActive) {
      this.syncActiveRunSave(
        this.phase === 'draft' || this.phase === 'shop' || this.phase === 'contract'
          ? this.phase
          : 'playing',
      );
    }
    saveGame(this.save);
    return { ok: true, refund };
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
      usedCardSlots: cardsList.length,
      maxCardSlots: MAX_CORE_CARD_SLOTS,
      totalCards,
      archetypeCounts,
      dominantArchetype,
      upgrades: { ...this.save.upgrades },
      priceBoosts: { ...this.priceBoosts },
      activeTacticals: [...this.activeTacticals],
      pigeonWorkers: this.pigeonWorkers,
      pigeonKingTier: this.pigeonKingTier,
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

    // blaze_razor_edge Lv.1 narrows the perfect window by 12%; Lv.2+ eliminates the penalty!
    if (this.getCardStacks('blaze_razor_edge') === 1) {
      const center = (perfectStart + perfectEnd) * 0.5;
      const halfWidth = (perfectEnd - perfectStart) * 0.5 * 0.88;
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

  // ==================== v3 Run Lifecycle & Navigation ====================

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

    // Fresh run upgrades, cards, market, tacticals, price boosts, pigeon squad
    const runUpgrades = createDefaultUpgrades();
    const runCards: Partial<Record<RogueCardId, number>> = {};
    this.priceBoosts = createDefaultPriceBoosts();
    this.activeTacticals = [];
    this.pigeonWorkers = 0;
    this.pigeonKingTier = 0;
    this.kingRainExtraBonus = 0;
    this.shopMarket = null;

    const cashTalentLv = Math.max(0, Math.min(3, this.save.meta.talents.starting_cash ?? 0));
    let startCash = STARTING_CASH_BONUS[cashTalentLv];

    switch (validStarter) {
      case 'classic_flame':
        runUpgrades.thermo_basket = 1;
        runCards.blaze_overclock = 1;
        startCash += 35;
        break;
      case 'devil_recipe':
        runCards.spice_contagion = 1;
        runCards.spice_devil_fever = 1;
        startCash += 45;
        break;
      case 'lucky_bell':
        runUpgrades.unlock_sausage = 1;
        runCards.side_pigeon_bounty = 1;
        this.pigeonWorkers = 1;
        startCash += 55;
        break;
      case 'midnight_gambler': {
        runUpgrades.dual_fryer = 1;
        startCash += 30;
        const cursedPick = this.pickRandom(CURSED_CARD_IDS);
        runCards[cursedPick] = 1;
        if (cursedPick === 'curse_greed_bell') {
          startCash += 110;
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
        if (!this.shopMarket) {
          this.shopMarket = this.generateShopMarket();
        }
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

  pickDraftCard(cardId: RogueCardId, replaceCardId?: RogueCardId): boolean {
    if (this.phase !== 'draft' || !this.draftState) return false;
    if (this.draftState.pickedCardId !== null) return false;
    if (!this.draftState.options.includes(cardId)) return false;

    const def = ROGUE_CARD_MAP[cardId];
    if (!def) return false;

    const cur = this.cards[cardId] ?? 0;
    if (cur >= def.maxStacks) return false;

    if (cur === 0 && this.getUsedCardSlots() >= MAX_CORE_CARD_SLOTS) {
      if (!replaceCardId || replaceCardId === cardId || (this.cards[replaceCardId] ?? 0) <= 0) {
        this.emitAudio({ type: 'error_buzz' });
        return false;
      }
      const sold = this.sellCard(replaceCardId);
      if (!sold.ok) {
        this.emitAudio({ type: 'error_buzz' });
        return false;
      }
    }

    const newLevel = Math.min(def.maxStacks, cur + 1);
    this.cards[cardId] = newLevel;
    this.applyOnPickCardEffects(cardId, newLevel);
    if (newLevel >= 3) {
      this.unlockAchievement('gold_card');
    }

    this.draftState.pickedCardId = cardId;
    this.draftState = null;
    this.shopMarket = this.generateShopMarket();
    this.phase = 'shop';
    if (newLevel >= 2) {
      this.emitAudio({ type: 'card_starup', level: newLevel });
    } else {
      this.emitAudio({ type: 'draft_pick', rarity: def.rarity });
    }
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
    this.save.money = Math.min(ECONOMY_CAPS.maxMoneyCap, this.save.money + 20);
    this.moneyAtShiftStart = this.save.money;
    this.runTotalEarned = Math.min(ECONOMY_CAPS.maxMoneyCap, this.runTotalEarned + 20);
    this.draftState = null;
    this.shopMarket = this.generateShopMarket();
    this.phase = 'shop';
    this.emitAudio({ type: 'ui_click' });
    this.syncActiveRunSave('shop');
    saveGame(this.save);
  }

  proceedFromShop(): void {
    const nextDay = Math.max(1, this.pendingNextDay);
    this.shopMarket = null;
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

  // ==================== Rogue Grand Market (phase === 'shop') ====================

  buyShopCard(
    index: number,
    replaceCardId?: RogueCardId,
  ): {
    ok: boolean;
    cardId?: RogueCardId;
    newLevel?: number;
    reason?: string;
  } {
    if (this.phase !== 'shop') {
      return { ok: false, reason: '当前不在肉鸽大市场' };
    }
    const market = this.ensureShopMarket();
    if (index < 0 || index >= market.cardOffers.length) {
      return { ok: false, reason: '无效货架编号' };
    }
    const offer = market.cardOffers[index];
    if (offer.sold) {
      return { ok: false, reason: '已售罄' };
    }
    const def = ROGUE_CARD_MAP[offer.cardId];
    if (!def) {
      return { ok: false, reason: '未知强化卡' };
    }
    const cur = this.cards[offer.cardId] ?? 0;
    if (cur >= def.maxStacks) {
      return { ok: false, reason: '已升至满级金卡' };
    }

    if (cur === 0 && this.getUsedCardSlots() >= MAX_CORE_CARD_SLOTS) {
      if (!replaceCardId) {
        return { ok: false, reason: '核心卡槽已满 (6/6)，请先出售旧卡腾位' };
      }
      if (replaceCardId === offer.cardId || (this.cards[replaceCardId] ?? 0) <= 0) {
        return { ok: false, reason: '无效的替换旧卡' };
      }
      const potentialRefund = getCardSellRefund(replaceCardId, this.cards[replaceCardId] ?? 0);
      if (this.save.money + potentialRefund < offer.price) {
        return { ok: false, reason: '金币不足' };
      }
      const sold = this.sellCard(replaceCardId);
      if (!sold.ok) {
        return { ok: false, reason: sold.reason ?? '出售旧卡失败' };
      }
    } else if (this.save.money < offer.price) {
      return { ok: false, reason: '金币不足' };
    }

    this.save.money -= offer.price;
    this.moneyAtShiftStart = this.save.money;
    const newLevel = Math.min(def.maxStacks, cur + 1);
    this.cards[offer.cardId] = newLevel;
    offer.sold = true;

    this.applyOnPickCardEffects(offer.cardId, newLevel);
    if (newLevel >= 3) {
      this.unlockAchievement('gold_card');
    }

    if (newLevel >= 2) {
      this.emitAudio({ type: 'card_starup', level: newLevel });
    } else {
      this.emitAudio({ type: 'draft_pick', rarity: def.rarity });
    }
    if (this.runActive) {
      this.syncActiveRunSave('shop');
    }
    saveGame(this.save);
    return { ok: true, cardId: offer.cardId, newLevel };
  }

  rerollShopMarket(): { ok: boolean; reason?: string } {
    if (this.phase !== 'shop') {
      return { ok: false, reason: '当前不在肉鸽大市场' };
    }
    const market = this.ensureShopMarket();
    if (this.save.money < market.rerollCost) {
      return { ok: false, reason: '金币不足' };
    }

    this.save.money -= market.rerollCost;
    this.moneyAtShiftStart = this.save.money;
    market.rerollCount += 1;
    const step = this.getCardStacks('curse_greed_bell') >= 2 ? 10 : 20;
    market.rerollCost += step;

    const prevIds = market.cardOffers.map((o) => o.cardId);
    market.cardOffers = this.rollShopCardOffers(prevIds);

    this.emitAudio({ type: 'draft_reroll' });
    if (this.runActive) {
      this.syncActiveRunSave('shop');
    }
    saveGame(this.save);
    return { ok: true };
  }

  buyTacticalItem(id: TacticalItemId): { ok: boolean; reason?: string } {
    if (this.phase !== 'shop') {
      return { ok: false, reason: '当前不在肉鸽大市场' };
    }
    const def = TACTICAL_MAP[id];
    if (!def) {
      return { ok: false, reason: '未知战术道具' };
    }
    const market = this.ensureShopMarket();
    if (market.boughtTacticals.includes(id) || this.activeTacticals.includes(id)) {
      return { ok: false, reason: '本夜已备妥' };
    }
    if (this.save.money < def.cost) {
      return { ok: false, reason: '金币不足' };
    }

    this.save.money -= def.cost;
    this.moneyAtShiftStart = this.save.money;
    market.boughtTacticals.push(id);

    if (id === 'emergency_soda') {
      if (this.hearts < this.maxHearts) {
        this.hearts = Math.min(this.maxHearts, this.hearts + 1);
      } else {
        this.activeTacticals.push('emergency_soda');
      }
    } else {
      this.activeTacticals.push(id);
    }

    this.emitAudio({ type: 'upgrade_buy' });
    if (this.runActive) {
      this.syncActiveRunSave('shop');
    }
    saveGame(this.save);
    return { ok: true };
  }

  getPriceBoostCost(id: PriceBoostId): number {
    if (!(id in PRICE_BOOST_MAP)) return 99999;
    return calcPriceBoostCost(id, this.priceBoosts[id] ?? 0);
  }

  buyPriceBoost(id: PriceBoostId): { ok: boolean; newLevel?: number; reason?: string } {
    if (!(id in PRICE_BOOST_MAP)) {
      return { ok: false, reason: '未知提价项' };
    }
    const cost = this.getPriceBoostCost(id);
    if (this.save.money < cost) {
      return { ok: false, reason: '金币不足' };
    }

    this.save.money -= cost;
    if (this.phase === 'playing' || this.phase === 'paused') {
      this.moneyAtShiftStart -= cost;
    } else {
      this.moneyAtShiftStart = this.save.money;
    }
    const newLevel = (this.priceBoosts[id] ?? 0) + 1;
    this.priceBoosts[id] = newLevel;

    this.emitAudio({ type: 'upgrade_buy' });
    if (this.runActive) {
      this.syncActiveRunSave(
        this.phase === 'draft' || this.phase === 'shop' || this.phase === 'contract'
          ? this.phase
          : 'playing',
      );
    }
    saveGame(this.save);
    return { ok: true, newLevel };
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
    if (this.getCardStacks('flex_rain_gold') >= 2) {
      this.baseRainIntensity = Math.max(this.baseRainIntensity, 0.65);
    }
    this.rainIntensity = this.baseRainIntensity;
    this.powerDim = 0;
    this.stormFlickerTimer = 6.5;

    // v4.0 Risk-Reward, Hardcore Events, Bullet-Time & Zero-Deadlock reset
    this.oilHeat = 0;
    this.oilLockTimer = 0;
    this.circuitBreaker = createInactiveCircuitBreaker();
    this.inspection = createInactiveInspection();
    this.bulletTime = createInactiveBulletTime();
    this.takeoutCount = 0;

    // Ultimate & Chain runtime reset
    this.ultCharge = this.activeTacticals.includes('emergency_soda') ? 35 : 0;
    this.ultActiveTimer = 0;
    this.ultAutoServeTimer = 0;
    this.ultReadyAnnounced = false;

    this.oilChainCount = 0;
    this.oilChainMult = 1.0;
    this.oilChainTimer = 0;
    this.smokeStacks = 0;
    this.freshStacks = 0;
    this.chainTriggerCount = 0;
    this.chainStepCounter = 0;
    this.chainStepDecayTimer = 0;
    this.cardGlowTimers = {};
    this.expressSingleCounter = 0;
    this.sausageSmokeCounter = 0;
    this.fryerPerfectPauseTimers = [0, 0, 0];
    this.oilChainRecursionDepth = 0;
    this.aromaAutoServeDepth = 0;

    // Ensure pigeon squad invariants from side_pigeon_bounty Lv.2/Lv.3
    const bountyLv = this.getCardStacks('side_pigeon_bounty');
    if (bountyLv >= 3) {
      this.pigeonWorkers = 3;
      this.pigeonKingTier = Math.max(1, this.pigeonKingTier);
      this.unlockAchievement('pigeon_king');
    } else if (bountyLv >= 2) {
      this.pigeonWorkers = Math.max(1, this.pigeonWorkers);
    }
    this.pigeonWorkProgress = 0;
    this.pigeonLastActionText = '';
    this.pigeonActionFlashTimer = 0;
    this.pigeonKingDeliveryTimer = PIGEON_KING_DELIVERY_SEC;

    this.autoArmAnimTimer = 0;
    this.autoArmTargetFryer = -1;
    this.conveyorAnimPhase = 0;
    this.conveyorTimer = 0;
    this.helperAutoServeTimer = 0;

    this.flashFryCooldown = 0;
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
    this.nextSpawnTimer = this.dayConfig.act >= 2 ? 0.5 : 1.1;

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

    this.rascals = [createInactiveRascal(), createInactiveRascal()];
    this.rascalSpawnTimer = 10.5;
    this.rascalExitTimers = [0, 0];
    this.helperInterceptedThisWave = false;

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

    // Initialize Buffed 2-Phase Enraged Boss State if Boss Night (Day 4, 8, 12, 16, 20...)
    this.bossSpawnsThisShift = 0;
    const bossInfo = getBossForDay(this.day);
    if (bossInfo) {
      const bossDef = BOSS_DEFINITIONS[bossInfo.bossId];
      const heatDef = HEAT_LEVELS[this.heat] ?? HEAT_LEVELS[0];
      const target = Math.round(
        (bossDef.baseTarget + bossInfo.empoweredTier * 10) *
          heatDef.bossTargetMult *
          (this.activeContract === 'boss_overdrive' ? 1.22 : 1.0),
      );
      this.boss = {
        id: bossInfo.bossId,
        name: bossInfo.empoweredTier > 0 ? `${bossDef.name} EX` : bossDef.name,
        subtitle: bossDef.subtitle,
        mechanicHint: bossDef.mechanicHint,
        empoweredTier: bossInfo.empoweredTier,
        progress: 0,
        target,
        phase: 1,
        phase2Title: bossDef.phase2Title,
        phase2Hint: bossDef.phase2Hint,
        phase2BannerTimer: 0,
        phase2Timer: 0,
        defeated: false,
        introTimer: 2.4,
        dormChain: 0,
        dormPartyFlash: 0,
        grudge: 0,
        grudgeAlertTimer: 0,
        mischiefCleared: 0,
        flavorSwaps: 0,
      };
      this.nextSpawnTimer = 0.45;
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
    this.oilHeat = 0;
    this.oilLockTimer = 0;
    this.circuitBreaker = createInactiveCircuitBreaker();
    this.inspection = createInactiveInspection();
    this.bulletTime = createInactiveBulletTime();
    this.pigeon.active = false;
    this.rascals[0].active = false;
    this.rascals[1].active = false;
    this.rainIntensity = 0.25;
  }

  openShop(): void {
    this.phase = 'shop';
    this.activeEvent = null;
    this.powerDim = 0;
    this.oilHeat = 0;
    this.oilLockTimer = 0;
    this.circuitBreaker = createInactiveCircuitBreaker();
    this.inspection = createInactiveInspection();
    this.bulletTime = createInactiveBulletTime();
    this.pigeon.active = false;
    this.rascals[0].active = false;
    this.rascals[1].active = false;
    this.ensureShopMarket();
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
    this.priceBoosts = createDefaultPriceBoosts();
    this.activeTacticals = [];
    this.pigeonWorkers = 0;
    this.pigeonKingTier = 0;
    this.kingRainExtraBonus = 0;
    this.activeContract = null;
    this.draftState = null;
    this.shopMarket = null;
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
    this.oilHeat = 0;
    this.oilLockTimer = 0;
    this.circuitBreaker = createInactiveCircuitBreaker();
    this.inspection = createInactiveInspection();
    this.bulletTime = createInactiveBulletTime();
    this.takeoutCount = 0;
    this.ultCharge = 0;
    this.ultActiveTimer = 0;
    this.ultAutoServeTimer = 0;
    this.ultReadyAnnounced = false;
    this.oilChainCount = 0;
    this.oilChainMult = 1.0;
    this.oilChainTimer = 0;
    this.smokeStacks = 0;
    this.freshStacks = 0;
    this.chainTriggerCount = 0;
    this.chainStepCounter = 0;
    this.chainStepDecayTimer = 0;
    this.cardGlowTimers = {};
    this.pigeonWorkProgress = 0;
    this.pigeonLastActionText = '';
    this.pigeonActionFlashTimer = 0;
    this.autoArmAnimTimer = 0;
    this.autoArmTargetFryer = -1;
    this.conveyorAnimPhase = 0;
    this.conveyorTimer = 0;
    this.helperAutoServeTimer = 0;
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
    this.rascals = [createInactiveRascal(), createInactiveRascal()];
    this.rascalExitTimers = [0, 0];
    this.helperInterceptedThisWave = false;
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
      const realStep = Math.min(remaining, MAX_SIM_STEP);
      remaining -= realStep;

      // Advance cinematic Bullet-Time timer & cooldown by REAL dt!
      let timeScale = 1.0;
      if (this.bulletTime.cooldown > 0) {
        this.bulletTime.cooldown = Math.max(0, this.bulletTime.cooldown - realStep);
      }
      if (this.bulletTime.active) {
        this.bulletTime.timer = Math.max(0, this.bulletTime.timer - realStep);
        const progress =
          this.bulletTime.duration > 0
            ? 1 - this.bulletTime.timer / this.bulletTime.duration
            : 1;
        timeScale = 0.2 + 0.8 * (progress * progress);
        this.bulletTime.timeScale = Number(timeScale.toFixed(4));
        this.bulletTime.zoom = Number((1 + 0.055 * Math.sin(progress * Math.PI)).toFixed(4));
        this.bulletTime.shockwaveProgress = Number(Math.min(1, Math.max(0, progress)).toFixed(4));
        if (this.bulletTime.timer <= 0) {
          this.bulletTime.active = false;
          this.bulletTime.timeScale = 1.0;
          this.bulletTime.zoom = 1.0;
          this.bulletTime.shockwaveProgress = 1.0;
        }
      } else {
        this.bulletTime.timeScale = 1.0;
        this.bulletTime.zoom = 1.0;
      }

      const simDt = realStep * timeScale;
      if (simDt > 0) {
        this.stepSimulation(simDt);
      }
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

    if (this.autoArmAnimTimer > 0) {
      this.autoArmAnimTimer = Math.max(0, this.autoArmAnimTimer - dt);
      if (this.autoArmAnimTimer === 0) {
        this.autoArmTargetFryer = -1;
      }
    }

    if (this.pigeonActionFlashTimer > 0) {
      this.pigeonActionFlashTimer = Math.max(0, this.pigeonActionFlashTimer - dt);
    }

    // Decay Build Trigger Bar card glows
    for (const key of Object.keys(this.cardGlowTimers) as RogueCardId[]) {
      const rem = this.cardGlowTimers[key];
      if (rem !== undefined && rem > 0) {
        const next = Math.max(0, rem - dt);
        if (next === 0) {
          delete this.cardGlowTimers[key];
        } else {
          this.cardGlowTimers[key] = next;
        }
      }
    }

    if (this.chainStepDecayTimer > 0) {
      this.chainStepDecayTimer = Math.max(0, this.chainStepDecayTimer - dt);
      if (this.chainStepDecayTimer === 0) {
        this.chainStepCounter = 0;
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
      if (this.boss.phase2BannerTimer > 0) {
        this.boss.phase2BannerTimer = Math.max(0, this.boss.phase2BannerTimer - dt);
      }
      if (this.boss.phase2Timer > 0) {
        this.boss.phase2Timer = Math.max(0, this.boss.phase2Timer - dt);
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

    if (this.ultActiveTimer > 0) {
      this.ultActiveTimer = Math.max(0, this.ultActiveTimer - dt);
    }

    if (this.oilChainTimer > 0) {
      this.oilChainTimer = Math.max(0, this.oilChainTimer - dt);
      if (this.oilChainTimer === 0) {
        this.oilChainMult = 1.0;
        this.oilChainCount = 0;
      }
    }

    if (this.flashFryCooldown > 0) {
      this.flashFryCooldown = Math.max(0, this.flashFryCooldown - dt);
    }

    // Update Oil Overheat Risk-Reward Gauge & Lockout Timer
    this.updateOilHeat(dt);

    // Update fryers (includes Oil Lockout pause, Red-Zone 2x burn, Zero-Burn lock, Auto-Fryer Arm, Ult auto-pull, & Chain Lv.3 auto-pop)
    this.updateFryers(dt);

    // Update plating pop animations
    for (const item of this.plating) {
      if (item.popAnim > 0) {
        item.popAnim = Math.max(0, item.popAnim - dt * 3.5);
      }
    }

    // Update Smart Deficit-Only Conveyor God-Gear
    this.updateSmartConveyor(dt);

    // Update helper king flour refill (frozen during Circuit Breaker blackout!)
    if (
      !this.circuitBreaker.active &&
      this.getEffectiveHelperLevel() >= 1 &&
      this.flourStock <= 1
    ) {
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

    // Update drink dispensers (v3/v4 baseline auto-refill!)
    this.updateDrinks(dt);

    // Update Golden Time Ultimate auto-season & auto-serve loop (~0.35s cadence)
    this.updateUltimateAutomation(dt);

    // Update Helper King Lv.3 / temp_delivery_pass auto-serve flying bag (~0.65s cadence)
    this.updateHelperAutoServe(dt);

    // Update Worker Pigeon Squad & Golden Crown Pigeon King
    this.updatePigeonSquad(dt);

    // Update active event, Hardcore Circuit Breaker, Inspection Audit, weather, and scheduled events
    this.updateEvents(dt);

    // Update wild stealing pigeon
    this.updatePigeon(dt);

    // Update Boss 3 dual rascal mischief
    this.updateRascal(dt);

    // Update customers & dense dynamic spawning
    this.updateCustomers(dt);

    if (this.patienceFreezeTimer > 0) {
      this.patienceFreezeTimer = Math.max(0, this.patienceFreezeTimer - dt);
    }

    // Check end of shift
    if (this.timeRemaining <= 0) {
      this.finishShift();
    }
  }

  private getOilHeatRateMult(): number {
    const heatDef = HEAT_LEVELS[this.heat] ?? HEAT_LEVELS[0];
    const thermoLv = Math.max(0, Math.min(3, this.save.upgrades.thermo_basket));
    const thermoMult = THERMO_HEAT_MULT[thermoLv];
    const antiBurnMult = this.activeTacticals.includes('anti_burn_gel') ? 0.5 : 1.0;
    const infernoCardMult = this.getCardStacks('curse_inferno_vat') > 0 ? 1.35 : 1.0;
    const infernoContractMult = this.activeContract === 'inferno_rush' ? 1.3 : 1.0;
    return heatDef.heatRateMult * thermoMult * antiBurnMult * infernoCardMult * infernoContractMult;
  }

  private applyRawOilHeatDelta(delta: number): void {
    if (delta <= 0 || this.oilLockTimer > 0) return;
    this.oilHeat = Math.min(100, this.oilHeat + delta);
    if (this.oilHeat >= 100 && this.oilLockTimer <= 0) {
      this.triggerOilOverheatLockout();
    }
  }

  private addOilHeat(baseAmount: number): void {
    if (baseAmount <= 0 || this.oilLockTimer > 0) return;
    this.applyRawOilHeatDelta(baseAmount * this.getOilHeatRateMult());
  }

  private triggerOilOverheatLockout(): void {
    this.oilHeat = 100;
    this.oilLockTimer = 4.5;
    this.shakeTimer = Math.max(this.shakeTimer, 0.28);
    this.shakeIntensity = Math.max(this.shakeIntensity, 5);
    this.emitAudio({ type: 'oil_overheat' });
    let emittedSmoke = false;
    for (const slot of this.fryers) {
      if (slot.unlocked && slot.food !== null) {
        this.emitFx({ type: 'burnt_smoke', fryerIndex: slot.id });
        emittedSmoke = true;
      }
    }
    if (!emittedSmoke) {
      this.emitFx({ type: 'burnt_smoke', fryerIndex: 0 });
    }
    this.emitFx({
      type: 'floating_text',
      xNorm: 0.36,
      yNorm: 0.44,
      text: '🔥油温爆表锁锅! 点[C]换油!',
      color: '#ff3b30',
      big: true,
    });
  }

  private updateOilHeat(dt: number): void {
    if (this.oilLockTimer > 0) {
      this.oilLockTimer = Math.max(0, this.oilLockTimer - dt);
      // Gradually vent smoke down to 55 as lockout naturally clears so it doesn't instantly re-lock
      this.oilHeat = Math.max(55, this.oilHeat - 10 * dt);
      return;
    }

    const activeFryers = this.getActiveFryingCount();
    if (activeFryers === 0) {
      this.oilHeat = Math.max(0, this.oilHeat - 10 * dt);
      return;
    }

    const rateMult = this.getOilHeatRateMult();
    const heatGain = activeFryers * 2.8 * rateMult;
    const passiveCool = activeFryers === 1 && this.oilChainTimer <= 0 ? 3.0 : 0;
    const netDelta = (heatGain - passiveCool) * dt;
    if (netDelta >= 0) {
      this.applyRawOilHeatDelta(netDelta);
    } else {
      this.oilHeat = Math.max(0, this.oilHeat + netDelta);
    }
  }

  private isFryerRascalBlockingArm(): boolean {
    return this.rascals.some(
      (r) =>
        r.active &&
        r.targetStation === 'fryer' &&
        (r.phase === 'incoming' || r.phase === 'mischief'),
    );
  }

  private isBoss2AutoServeBlocked(): boolean {
    return Boolean(
      this.boss &&
        this.boss.id === 'overtime_workers' &&
        !this.boss.defeated &&
        this.boss.phase === 2 &&
        this.boss.phase2Timer > 0,
    );
  }

  private updateFryers(dt: number): void {
    const win = this.getFryWindow();
    const thermoLv = Math.max(0, Math.min(3, this.save.upgrades.thermo_basket));
    const overclockLv = this.getCardStacks('blaze_overclock');
    const overclockMult =
      overclockLv >= 3 ? 1.35 : overclockLv === 2 ? 1.22 : overclockLv === 1 ? 1.12 : 1.0;
    const infernoLv = this.getCardStacks('curse_inferno_vat');
    const infernoVatSpeed = infernoLv >= 2 ? 1.65 : infernoLv === 1 ? 1.45 : 1.0;
    const infernoContractSpeed = this.activeContract === 'inferno_rush' ? 1.25 : 1.0;
    const ultSpeedMult = this.ultActiveTimer > 0 ? 2.5 : 1.0;
    const speedMult =
      (1 + 0.08 * thermoLv) *
      overclockMult *
      infernoVatSpeed *
      infernoContractSpeed *
      ultSpeedMult;

    const infernoVatBurn = infernoLv > 0 ? 1.55 : 1.0;
    const infernoContractBurn = this.activeContract === 'inferno_rush' ? 1.3 : 1.0;
    const overheatBurnMult = this.oilHeat >= 75 ? 2.0 : 1.0;
    const burnSlowdown =
      THERMO_BURN_SLOWDOWN[thermoLv] * infernoVatBurn * infernoContractBurn * overheatBurnMult;
    const isZeroBurn =
      this.ultActiveTimer > 0 || this.activeTacticals.includes('anti_burn_gel');
    const lockPeak = Math.min(0.7, win.perfectEnd - 0.01);

    for (const slot of this.fryers) {
      if (slot.dropAnim > 0) {
        slot.dropAnim = Math.max(0, slot.dropAnim - dt * 4);
      }
      if (slot.chainFlash && slot.chainFlash > 0) {
        slot.chainFlash = Math.max(0, slot.chainFlash - dt);
      }
    }

    // Overheat Lockout pauses ALL fryer cooking & auto-pulls until cleared!
    if (this.oilLockTimer > 0) {
      return;
    }

    for (const slot of this.fryers) {
      if (!slot.unlocked || slot.food === null || slot.duration <= 0) {
        continue;
      }

      slot.elapsed += dt;
      const postGoodSlowdown = slot.progress >= win.goodEnd ? burnSlowdown : 1.0;
      const rate = (speedMult * postGoodSlowdown) / slot.duration;

      if (isZeroBurn) {
        // Lock cleanly at 0.70 perfect peak (or hold below burn if already past peak)
        if (slot.progress <= lockPeak) {
          slot.progress = Math.min(lockPeak, slot.progress + dt * rate);
        } else if (slot.progress < win.burnAt) {
          slot.progress = Math.min(Math.max(slot.progress, lockPeak), win.goodEnd - 0.01);
        }
      } else if (
        infernoLv >= 3 &&
        slot.progress >= win.perfectStart &&
        slot.progress <= win.perfectEnd &&
        this.fryerPerfectPauseTimers[slot.id] > 0
      ) {
        // curse_inferno_vat Lv.3: 1.5s anti-burn pause inside perfect zone!
        this.fryerPerfectPauseTimers[slot.id] = Math.max(
          0,
          this.fryerPerfectPauseTimers[slot.id] - dt,
        );
        slot.progress = Math.min(win.perfectEnd - 0.01, Math.max(slot.progress, lockPeak));
      } else {
        slot.progress = Math.min(1.15, slot.progress + dt * rate);
      }

      slot.quality = this.classifyFryQuality(slot.progress, win);
    }

    // Auto-pulls: Golden Time Ultimate, Auto-Fryer Arm (frozen on Circuit Breaker or Fryer Rascal!), and blaze_chain_explosion Lv.3!
    // Never blocked by full plating tray thanks to Takeout Overflow Auto-Clear!
    const armLv =
      this.circuitBreaker.active || this.isFryerRascalBlockingArm()
        ? 0
        : this.save.upgrades.auto_fryer_arm;
    const chainLv3AutoPop =
      this.getCardStacks('blaze_chain_explosion') >= 3 &&
      this.oilChainTimer > 0 &&
      this.oilChainMult > 1;

    for (const slot of this.fryers) {
      if (!slot.unlocked || slot.food === null) continue;
      if (this.oilLockTimer > 0) break;

      if (this.ultActiveTimer > 0 && slot.quality === 'perfect') {
        this.pullFryerInternal(slot.id, { autoSource: 'ult' });
      } else if (armLv >= 1 && slot.quality === 'perfect') {
        this.autoArmAnimTimer = 0.45;
        this.autoArmTargetFryer = slot.id;
        this.pullFryerInternal(slot.id, { autoSource: 'auto_arm' });
      } else if (armLv >= 2 && slot.quality === 'burnt') {
        this.autoArmAnimTimer = 0.45;
        this.autoArmTargetFryer = slot.id;
        if (this.getCardStacks('blaze_phoenix_oil') > 0) {
          this.pullFryerInternal(slot.id, { autoSource: 'auto_arm' });
        } else {
          this.clearFryerSlot(slot);
          this.recordInspectionStrike('burnt', fryerXNorm(slot.id));
          this.emitAudio({ type: 'burnt_trash' });
          this.emitFx({ type: 'burnt_smoke', fryerIndex: slot.id });
          this.emitFx({
            type: 'floating_text',
            xNorm: fryerXNorm(slot.id),
            yNorm: 0.63,
            text: '🦾黄金臂瞬清焦炭!',
            color: '#38e2f2',
          });
        }
      } else if (chainLv3AutoPop && slot.quality === 'perfect') {
        this.pullFryerInternal(slot.id, { autoSource: 'chain_lv3' });
      }
    }
  }

  private updateSmartConveyor(dt: number): void {
    const convLv = this.save.upgrades.smart_conveyor;
    if (convLv < 1 || this.circuitBreaker.active || this.oilLockTimer > 0) return;

    this.conveyorAnimPhase = (this.conveyorAnimPhase + dt * (convLv >= 2 ? 3.2 : 1.6)) % 1000;
    const interval = convLv >= 2 ? 0.65 : 1.6;
    this.conveyorTimer += dt;
    if (this.conveyorTimer < interval) return;

    const emptySlot = this.fryers.find((f) => f.unlocked && f.food === null);
    if (!emptySlot) return;

    // v4 Deficit-Only Conveyor: ONLY drop food when strict demand[k] - supply[k] > 0!
    const neededFood = this.pickConveyorDeficitFood();
    if (!neededFood) return;

    if (convLv === 1 && this.flourStock <= 0) {
      return;
    }

    this.conveyorTimer = 0;
    this.dropFoodIntoFryer(emptySlot, neededFood, {
      consumeFlour: convLv === 1,
      initialProgress: 0,
      silent: false,
    });
    this.emitFx({
      type: 'floating_text',
      xNorm: fryerXNorm(emptySlot.id),
      yNorm: 0.62,
      text: `⚙️传送带下${FOODS[neededFood].shortName}!`,
      color: '#38e2f2',
    });
  }

  private updateUltimateAutomation(dt: number): void {
    if (this.ultActiveTimer <= 0) return;

    this.ultAutoServeTimer -= dt;
    if (this.ultAutoServeTimer > 0) return;
    this.ultAutoServeTimer = 0.35;

    // 1. Auto-season any unseasoned plated fried items to match waiting customers
    this.autoSeasonPlatingForCustomers();

    // 2. Auto-serve ready waiting customers (lowest patience first!)
    const waiting = this.getWaitingCustomersSortedByUrgency();
    for (const c of waiting) {
      const r = this.canServeCustomer(c.slotIndex);
      if (r.readyAll || r.readyPartial) {
        this.serveCustomer(c.slotIndex);
        break;
      }
    }
  }

  private updateHelperAutoServe(dt: number): void {
    if (this.circuitBreaker.active || this.isBoss2AutoServeBlocked()) return;

    const hasAutoDeliver =
      this.save.upgrades.helper_king >= 3 || this.activeTacticals.includes('temp_delivery_pass');
    if (!hasAutoDeliver) return;

    this.helperAutoServeTimer += dt;
    if (this.helperAutoServeTimer < 0.65) return;

    // Auto-season unseasoned plated fried items so the 3 Automation God-Gear upgrades run 100% hands-free even with auto_seasoner === 0!
    this.autoSeasonPlatingForCustomers();

    const waiting = this.getWaitingCustomersSortedByUrgency();
    // Prefer readyAll first, fallback to readyPartial
    let targetSlot = -1;
    for (const c of waiting) {
      if (this.canServeCustomer(c.slotIndex).readyAll) {
        targetSlot = c.slotIndex;
        break;
      }
    }
    if (targetSlot < 0) {
      for (const c of waiting) {
        if (this.canServeCustomer(c.slotIndex).readyPartial) {
          targetSlot = c.slotIndex;
          break;
        }
      }
    }

    if (targetSlot >= 0) {
      this.helperAutoServeTimer = 0;
      this.helperAnimTimer = 1.4;
      this.helperSpeech = '鸡王飞袋极速送达!';
      this.emitFx({ type: 'helper_action', text: '👑鸡王飞袋出餐!' });
      this.serveCustomer(targetSlot);
    }
  }

  private updatePigeonSquad(dt: number): void {
    if (this.pigeonWorkers <= 0 && this.pigeonKingTier <= 0) return;

    const turboLv = this.getCardStacks('side_king_turbo');
    const speedMult = turboLv >= 2 ? 1.7 : turboLv === 1 ? 1.4 : 1.0;
    const cycleSec = PIGEON_WORK_CYCLE_SEC / speedMult;

    this.pigeonWorkProgress += dt / cycleSec;
    if (this.pigeonWorkProgress >= 1) {
      this.pigeonWorkProgress -= 1;
      const workerCount = Math.max(1, this.pigeonWorkers);
      const tip = 16 * workerCount;
      this.shiftEventBonus += tip;
      this.recomputeEarnings();

      let droppedSnack = '';
      if (this.sausages.unlocked && this.sausages.readyCount < this.sausages.maxCount) {
        this.sausages.readyCount += 1;
        droppedSnack = '烤肠';
      } else {
        const autoS = this.findAutoSeasoningFor('nuggets');
        this.pushPlatingItemWithOverflow({
          id: this.nextPlatedId++,
          food: 'nuggets',
          quality: 'perfect',
          seasoning: autoS,
          bonusFree: true,
          popAnim: 1,
        });
        droppedSnack = '香酥鸡块';
      }

      this.pigeonLastActionText = droppedSnack
        ? `🕊️ 打工鸽叼来${droppedSnack} +¥${tip}!`
        : `🕊️ 打工鸽塞小费 +¥${tip}!`;
      this.pigeonActionFlashTimer = 1.7;
      // Rely on pigeonSquad.lastActionText on the awning + coin_shower (avoid duplicate floating_text over Boss Bar!)
      this.emitFx({ type: 'coin_shower', xNorm: 0.52, yNorm: 0.42, count: 8 });
      this.emitChainLink('side_pigeon_bounty', 'pigeon', 0, '#ffe41e', `打工+¥${tip}`);
    }

    // Golden Crown Pigeon King Lv.3 swoop auto-delivery every 3.5s + ¥65 Crown Rain (blocked during Boss 2 Phase-2 grudge aura!)
    if (
      !this.isBoss2AutoServeBlocked() &&
      this.getCardStacks('side_pigeon_bounty') >= 3 &&
      this.pigeonKingTier > 0
    ) {
      this.pigeonKingDeliveryTimer -= dt;
      if (this.pigeonKingDeliveryTimer <= 0) {
        const waiting = this.getWaitingCustomersSortedByUrgency();
        const ready = waiting.find((c) => {
          const r = this.canServeCustomer(c.slotIndex);
          return r.readyAll || r.readyPartial;
        });
        if (ready) {
          this.pigeonKingDeliveryTimer = PIGEON_KING_DELIVERY_SEC;
          const swoopBonus = Math.min(ECONOMY_CAPS.maxPigeonRainBonus, 65);
          this.shiftEventBonus += swoopBonus;
          this.recomputeEarnings();
          this.pigeonLastActionText = `👑 金冠鸽王俯冲送餐 +¥${swoopBonus}!`;
          this.pigeonActionFlashTimer = 2.0;
          this.emitFx({
            type: 'coin_shower',
            xNorm: customerXNorm(ready.slotIndex),
            yNorm: 0.42,
            count: 16,
          });
          this.emitFx({
            type: 'floating_text',
            xNorm: customerXNorm(ready.slotIndex),
            yNorm: 0.42,
            text: `👑 金冠鸽王俯冲送餐! +¥${swoopBonus}`,
            color: '#ffe41e',
            big: true,
          });
          this.emitChainLink(
            'side_pigeon_bounty',
            'customer',
            ready.slotIndex,
            '#ffe41e',
            '鸽王俯冲!',
          );
          this.serveCustomer(ready.slotIndex);
        } else {
          // Retry quickly once a dish is ready
          this.pigeonKingDeliveryTimer = 0.35;
        }
      }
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
    const helperFast = !this.circuitBreaker.active && this.save.upgrades.helper_king >= 2;
    let cookSec = helperFast ? SAUSAGE_HELPER_COOK_SEC : SAUSAGE_BASE_COOK_SEC;
    const tycoonLv = this.getCardStacks('side_sausage_tycoon');
    if (tycoonLv >= 2) {
      cookSec /= 3;
    } else if (tycoonLv === 1) {
      cookSec /= 2;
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
    const helperFast = !this.circuitBreaker.active && this.save.upgrades.helper_king >= 2;
    let pourSec = helperFast ? DRINK_HELPER_POUR_SEC : DRINK_AUTO_POUR_SEC;
    const icedLv = this.getCardStacks('side_iced_combo');
    if (icedLv > 0) {
      pourSec /= 1 + 0.45 * icedLv;
    }

    for (const kind of ['plum_juice', 'lemon_tea'] as const) {
      const slot = this.drinks[kind];
      if (!slot.unlocked) continue;

      // v3/v4 Baseline UX: unlocked drinks ALWAYS auto-refill when below maxReady!
      if (!slot.pouring && slot.readyCount < slot.maxReady) {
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
    // Check scheduled events when no other major event is currently active
    if (
      !this.activeEvent &&
      !this.pigeon.active &&
      !this.circuitBreaker.active &&
      !this.inspection.active &&
      this.timeRemaining > 8
    ) {
      for (const sched of this.scheduledEvents) {
        if (!sched.fired && this.shiftElapsed >= sched.triggerAtElapsed) {
          sched.fired = true;
          this.triggerEventInternal(sched.eventId);
          break;
        }
      }
    }

    // Update Hardcore Event 1: Circuit Overload Blackout
    if (this.circuitBreaker.active) {
      this.circuitBreaker.flashTimer = Math.max(0, this.circuitBreaker.flashTimer - dt);
      this.circuitBreaker.remaining = Math.max(0, this.circuitBreaker.remaining - dt);
      this.powerDim = Math.max(this.powerDim, 0.62);
      if (this.circuitBreaker.remaining <= 0) {
        this.circuitBreaker.active = false;
        this.powerDim = 0;
        if (this.activeEvent?.id === 'circuit_overload') {
          this.activeEvent = null;
        }
        this.emitAudio({ type: 'breaker_click', restored: true });
        this.emitFx({
          type: 'floating_text',
          xNorm: 0.5,
          yNorm: 0.32,
          text: '⚡ 备用电源恢复供电',
          color: '#ffd166',
        });
      }
    }

    // Update Hardcore Event 2: Midnight Food-Safety Inspection Audit
    if (this.inspection.active) {
      this.inspection.remaining = Math.max(0, this.inspection.remaining - dt);
      if (this.inspection.remaining <= 0) {
        const passedClean = this.inspection.strikes === 0;
        this.inspection.active = false;
        if (this.activeEvent?.id === 'inspection_audit') {
          this.activeEvent = null;
        }
        if (passedClean) {
          this.shiftEventBonus += 95;
          this.recomputeEarnings();
          this.save.reputation += 10;
          this.shiftRepDelta += 10;
          this.unlockAchievement('audit_ace');
          this.emitAudio({ type: 'inspection_pass' });
          this.emitFx({ type: 'coin_shower', xNorm: 0.5, yNorm: 0.3, count: 18 });
          this.emitFx({
            type: 'floating_text',
            xNorm: 0.5,
            yNorm: 0.26,
            text: '🏅 模范夜摊 +¥95',
            color: '#4be37d',
            big: true,
          });
        } else {
          this.emitFx({
            type: 'floating_text',
            xNorm: 0.5,
            yNorm: 0.28,
            text: '🕵️ 食安检查结束（有违章无奖励）',
            color: '#ffd166',
          });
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
    if (
      this.activeContract === 'storm_flicker' &&
      this.activeEvent?.id !== 'power_flicker' &&
      !this.circuitBreaker.active
    ) {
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
      } else if (this.circuitBreaker.active) {
        this.powerDim = 0.62;
      } else {
        this.powerDim = Math.max(0, this.powerDim - dt * 2.5);
      }

      if (this.activeEvent.remaining <= 0) {
        const stillLive =
          (this.activeEvent.id === 'pigeon_thief' && this.pigeon.active) ||
          (this.activeEvent.id === 'circuit_overload' && this.circuitBreaker.active) ||
          (this.activeEvent.id === 'inspection_audit' && this.inspection.active);
        if (!stillLive) {
          this.activeEvent = null;
        }
      }
    } else if (!this.circuitBreaker.active) {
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

  private recordInspectionStrike(kind: 'burnt' | 'lost', xNorm: number): void {
    if (!this.inspection.active) return;

    const fine = kind === 'burnt' ? 45 : 60;
    this.inspection.strikes += 1;
    this.inspection.fineTotal += fine;
    this.wastePenalty += fine;
    this.recomputeEarnings();
    this.emitAudio({ type: 'inspection_fail' });
    this.emitFx({
      type: 'floating_text',
      xNorm,
      yNorm: 0.34,
      text:
        kind === 'burnt'
          ? `🕵️食安违章(炸糊)! -¥45 (${this.inspection.strikes}/${this.inspection.maxStrikes})`
          : `🕵️口碑违章(流失)! -¥60 (${this.inspection.strikes}/${this.inspection.maxStrikes})`,
      color: '#ff3b30',
      big: true,
    });

    if (this.inspection.strikes >= this.inspection.maxStrikes) {
      this.inspection.active = false;
      this.inspection.remaining = 0;
      if (this.activeEvent?.id === 'inspection_audit') {
        this.activeEvent = null;
      }
      this.hearts = Math.max(0, this.hearts - 1);
      this.shakeTimer = Math.max(this.shakeTimer, 0.35);
      this.shakeIntensity = Math.max(this.shakeIntensity, 6);
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.5,
        yNorm: 0.24,
        text: '🚨 食安突击考失败! 扣除 1 ❤️ 招牌心!',
        color: '#ff3b30',
        big: true,
      });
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

      // Helper King (frozen during Circuit Breaker blackout!) auto-shoos/recruits pigeon
      if (!this.circuitBreaker.active && this.getEffectiveHelperLevel() >= 1) {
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
    const anyRascalActive = this.rascals[0].active || this.rascals[1].active;

    // Periodic rascal mischief during Boss 3 (Dual simultaneous wave in Phase 2!)
    if (
      !anyRascalActive &&
      this.boss?.id === 'rascal_frenzy' &&
      !this.boss.defeated &&
      this.timeRemaining > 6
    ) {
      this.rascalSpawnTimer -= dt;
      if (this.rascalSpawnTimer <= 0) {
        if (this.boss.phase === 2 && this.boss.phase2Timer > 0) {
          this.rascalSpawnTimer = 9.0;
          this.spawnDualRascalWave();
        } else {
          this.rascalSpawnTimer = 10.5;
          this.spawnRascalMischief();
        }
      }
    }

    const isPhase2Dual =
      this.boss?.id === 'rascal_frenzy' && this.boss.phase === 2 && !this.boss.defeated;

    for (let idx = 0; idx < 2; idx++) {
      const r = this.rascals[idx];
      if (!r.active) continue;

      if (r.phase === 'incoming' || r.phase === 'mischief') {
        r.timer += dt;
        if (r.timer >= 0.3) {
          r.phase = 'mischief';
        }

        // Boss 3 Legendary side_chaos_tamer auto-intercepts within 0.45s
        if (
          this.getCardStacks('side_chaos_tamer') > 0 &&
          r.timer >= CHAOS_TAMER_INTERCEPT_TIME
        ) {
          this.flickRascalInternal(idx as 0 | 1, 'chaos_tamer');
          continue;
        }

        // Helper King auto-intercepts (frozen during Circuit Breaker; limited to 1 rascal per wave in Phase 2!)
        if (
          !this.circuitBreaker.active &&
          this.getEffectiveHelperLevel() >= 1 &&
          (!isPhase2Dual || !this.helperInterceptedThisWave)
        ) {
          const helperDelay =
            this.getCardStacks('side_king_turbo') > 0
              ? RASCAL_HELPER_FLICK_TIME * 0.5
              : RASCAL_HELPER_FLICK_TIME;
          if (r.timer >= helperDelay) {
            this.helperInterceptedThisWave = true;
            this.flickRascalInternal(idx as 0 | 1, 'helper');
            continue;
          }
        }

        // Unintercepted mischief strikes station!
        if (r.timer >= r.maxTime) {
          r.phase = 'struck';
          this.rascalExitTimers[idx] = 0;
          this.emitAudio({ type: 'error_buzz' });

          if (r.targetStation === 'flour') {
            this.flourStock = 0;
            this.emitFx({
              type: 'floating_text',
              xNorm: r.xNorm,
              yNorm: r.yNorm - 0.06,
              text: '熊孩子打翻了裹粉盆!',
              color: '#ff5252',
              big: true,
            });
          } else {
            const slot = this.fryers[r.targetFryerIndex];
            if (slot && slot.unlocked && slot.food !== null) {
              slot.progress = Math.min(1.05, slot.progress + 0.16);
              slot.quality = this.classifyFryQuality(slot.progress, this.getFryWindow());
            }
            this.addOilHeat(12);
            this.emitFx({
              type: 'floating_text',
              xNorm: r.xNorm,
              yNorm: r.yNorm - 0.06,
              text: '熊孩子乱按油锅火力!',
              color: '#ff5252',
              big: true,
            });
          }
        }
        continue;
      }

      this.rascalExitTimers[idx] += dt;
      if (this.rascalExitTimers[idx] >= 0.65) {
        r.active = false;
      }
    }
  }

  private updateCustomers(dt: number): void {
    let patienceDecayRate = this.feverTimer > 0 ? 0.65 : 1.0;
    if (this.patienceFreezeTimer > 0 || this.ultActiveTimer > 0) {
      patienceDecayRate = 0;
    } else if (this.isRainGoldActive() && this.getCardStacks('flex_rain_gold') > 0) {
      const rainLv = this.getCardStacks('flex_rain_gold');
      patienceDecayRate *= rainLv >= 2 ? 0.65 : 0.78;
    }

    for (let i = 0; i < this.customers.length; i++) {
      const c = this.customers[i];
      if (!c) continue;

      if (!c.leaving) {
        c.enterAnim = Math.min(1, c.enterAnim + dt * 3.5);
        c.pulseTimer = Math.max(0, c.pulseTimer - dt);
        if (c.aromaFlashTimer && c.aromaFlashTimer > 0) {
          c.aromaFlashTimer = Math.max(0, c.aromaFlashTimer - dt);
        }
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
      const isBoss1Phase2Surge =
        this.boss?.id === 'college_horde' &&
        !this.boss.defeated &&
        this.boss.phase === 2 &&
        this.boss.phase2Timer > 0;
      const isDenseFlow =
        this.dayConfig.act >= 2 ||
        this.activeEvent?.id === 'delivery_rush' ||
        this.activeContract === 'rider_blitz' ||
        (this.boss !== null && !this.boss.defeated);

      if (isBoss1Phase2Surge) {
        this.nextSpawnTimer = Math.min(this.nextSpawnTimer, 0.3);
      } else if (isDenseFlow) {
        if (activeCount <= 1) {
          this.nextSpawnTimer = Math.min(this.nextSpawnTimer, 0.45);
        } else if (activeCount === 2) {
          this.nextSpawnTimer = Math.min(this.nextSpawnTimer, this.boss?.phase === 2 ? 0.4 : 1.1);
        }
      }

      this.nextSpawnTimer -= dt;
      if (this.nextSpawnTimer <= 0) {
        this.spawnCustomer({
          isRain:
            this.activeEvent?.id === 'night_rain' ||
            this.activeContract === 'storm_flicker' ||
            this.activeContract === 'boss_overdrive' ||
            this.getCardStacks('flex_rain_gold') >= 2,
        });
        if (isBoss1Phase2Surge) {
          this.nextSpawnTimer = 0.3;
        } else {
          const minInt = this.dayConfig.spawnIntervalMin;
          const maxInt = this.dayConfig.spawnIntervalMax;
          const feverMult = this.feverTimer > 0 || this.ultActiveTimer > 0 ? 0.76 : 1.0;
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

    // v4 Instant Stock Re-Match: immediately dust unseasoned plated stock for the swapped flavor!
    if (this.save.upgrades.auto_seasoner >= 2 || this.getCardStacks('spice_double_dust') >= 2) {
      this.autoSeasonPlatingForCustomers();
    }
    this.refreshPlatingMatchedFlags();
  }

  private handleCustomerLost(c: CustomerEntity, slotIndex: number): void {
    c.leaving = true;
    c.satisfied = false;
    c.mood = 'angry';
    const def = CUSTOMER_ARCHETYPES[c.archetype];
    c.dialogue = this.pickRandom(def.angryLines);
    // side_king_turbo Lv.3 prevents combo break on customer timeout!
    if (this.getCardStacks('side_king_turbo') < 3) {
      this.combo = 0;
    }
    this.lostCount += 1;

    const repLoss = c.archetype === 'vlogger' || c.archetype === 'critic' ? 4 : 2;
    const actualLoss = Math.min(this.save.reputation, repLoss);
    this.save.reputation -= actualLoss;
    this.shiftRepDelta -= actualLoss;

    // Food-Safety & Reputation Inspection Audit strike (-¥60 fine, 2 strikes = fail & -1 ❤️!)
    this.recordInspectionStrike('lost', customerXNorm(slotIndex));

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

  // ==================== Player Actions & v4 Controls ====================

  handleAction(action: HitboxAction): boolean {
    switch (action.type) {
      case 'prep_fried':
        return this.prepFried(action.food);
      case 'smart_prep':
        return this.smartPrepFried();
      case 'smart_space':
        return this.smartSpaceAction();
      case 'activate_ult':
        return this.activateUltimate();
      case 'cool_oil':
        return this.coolOil();
      case 'repair_breaker':
        return this.repairBreaker();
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
        return this.flickRascal(action.index);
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

  coolOil(): boolean {
    if (this.phase !== 'playing') return false;
    if (this.oilHeat <= 5 && this.oilLockTimer <= 0) {
      this.emitAudio({ type: 'error_buzz' });
      return false;
    }

    const wasHotOrLocked = this.oilHeat >= 45 || this.oilLockTimer > 0;
    this.oilHeat = 0;
    this.oilLockTimer = 0;
    this.oilChainMult = 1.0;
    this.oilChainCount = 0;
    this.oilChainTimer = 0;

    if (wasHotOrLocked) {
      this.shiftEventBonus += 18;
      this.recomputeEarnings();
    }

    this.emitAudio({ type: 'oil_cool' });
    this.emitFx({ type: 'oil_cool_mist' });
    this.emitFx({
      type: 'floating_text',
      xNorm: 0.36,
      yNorm: 0.46,
      text: wasHotOrLocked ? '🧊换油降火! 护锅奖+¥18' : '🧊换油降火!',
      color: '#38e2f2',
      big: wasHotOrLocked,
    });
    return true;
  }

  repairBreaker(): boolean {
    if (this.phase !== 'playing' || !this.circuitBreaker.active) {
      this.emitAudio({ type: 'error_buzz' });
      return false;
    }

    this.circuitBreaker.clicksDone += 1;
    this.circuitBreaker.flashTimer = 0.25;
    const restored = this.circuitBreaker.clicksDone >= this.circuitBreaker.clicksNeeded;
    this.emitAudio({ type: 'breaker_click', restored });

    if (restored) {
      this.circuitBreaker.active = false;
      this.circuitBreaker.remaining = 0;
      this.powerDim = 0;
      if (this.activeEvent?.id === 'circuit_overload') {
        this.activeEvent = null;
      }
      this.shiftEventBonus += 45;
      this.recomputeEarnings();
      this.emitFx({ type: 'coin_shower', xNorm: 0.5, yNorm: 0.34, count: 14 });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.5,
        yNorm: 0.3,
        text: '⚡电路抢修成功! +¥45',
        color: '#ffe41e',
        big: true,
      });
    } else {
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.5,
        yNorm: 0.36,
        text: `⚡抢修电闸 (${this.circuitBreaker.clicksDone}/${this.circuitBreaker.clicksNeeded})`,
        color: '#38e2f2',
      });
    }
    return true;
  }

  smartPrepFried(): boolean {
    if (this.phase !== 'playing') return false;

    if (this.oilLockTimer > 0) {
      this.emitAudio({ type: 'error_buzz' });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.34,
        yNorm: 0.62,
        text: '🔥锁锅中! 按[C]换油!',
        color: '#ff3b30',
        big: true,
      });
      return false;
    }

    const emptySlot = this.fryers.find((slot) => slot.unlocked && slot.food === null);
    if (!emptySlot) {
      if (this.flourStock <= 0) {
        return this.refillFlour();
      }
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

    // Auto-refill flour seamlessly before dropping!
    if (this.flourStock <= 0) {
      this.flourStock = this.maxFlourStock;
      this.helperFlourTimer = 0;
      this.emitAudio({ type: 'flour_puff' });
      this.emitFx({ type: 'flour_puff', xNorm: 0.14, yNorm: 0.76 });
    }

    const needed = this.pickNeededFriedForCustomers() ?? 'cutlet';
    return this.prepFried(needed);
  }

  smartSpaceAction(): boolean {
    if (this.phase !== 'playing') return false;

    // 1. Intercept active Rascal mischief (supports dual simultaneous Phase-2 rascals!)
    for (let idx = 0; idx < 2; idx++) {
      const r = this.rascals[idx];
      if (r.active && (r.phase === 'incoming' || r.phase === 'mischief')) {
        return this.flickRascal(idx);
      }
    }

    // 2. Slap / recruit active Pigeon
    if (
      this.pigeon.active &&
      (this.pigeon.phase === 'swooping' || this.pigeon.phase === 'stealing')
    ) {
      return this.shooPigeon();
    }

    // 3. Pull ALL ready fryers in one cascade (perfect first for oil chains, never blocked by full tray!)
    const readyOrder = (q: FryerQuality): number => {
      if (q === 'perfect') return 0;
      if (q === 'good') return 1;
      if (q === 'overcooked') return 2;
      if (q === 'burnt') return 3;
      return 9;
    };
    const readyFryers = this.fryers
      .filter((f) => {
        if (!f.unlocked || f.food === null) return false;
        return (
          f.quality === 'perfect' ||
          f.quality === 'good' ||
          f.quality === 'overcooked' ||
          f.quality === 'burnt'
        );
      })
      .sort((a, b) => readyOrder(a.quality) - readyOrder(b.quality));

    if (readyFryers.length > 0) {
      let pulledAny = false;
      for (const f of readyFryers) {
        if (f.food === null) continue; // may have already been chain-popped!
        if (this.pullFryer(f.id)) {
          pulledAny = true;
        }
      }
      if (pulledAny) return true;
    }

    // 4. Auto-season unseasoned plated fried items that match waiting customers, then serve ALL deliverable customers!
    let acted = false;
    if (this.autoSeasonPlatingForCustomers()) {
      acted = true;
    }

    const waiting = this.getWaitingCustomersSortedByUrgency();
    // Serve readyAll first, then readyPartial
    for (const c of waiting) {
      if (this.canServeCustomer(c.slotIndex).readyAll) {
        if (this.serveCustomer(c.slotIndex)) {
          acted = true;
        }
      }
    }
    for (const c of waiting) {
      if (c.leaving || c.satisfied) continue;
      if (this.canServeCustomer(c.slotIndex).readyPartial) {
        if (this.serveCustomer(c.slotIndex)) {
          acted = true;
        }
      }
    }
    if (acted) return true;

    // 5. Drop needed fried item into an empty unlocked fryer!
    const hasEmptyFryer = this.fryers.some((f) => f.unlocked && f.food === null);
    if (hasEmptyFryer && this.oilLockTimer <= 0) {
      return this.smartPrepFried();
    }

    return false;
  }

  activateUltimate(): boolean {
    if (this.phase !== 'playing') return false;
    if (this.ultCharge < 100 || this.ultActiveTimer > 0) {
      this.emitAudio({ type: 'error_buzz' });
      return false;
    }

    this.ultCharge = 0;
    this.ultReadyAnnounced = false;
    this.ultActiveTimer = 6.0;
    this.ultAutoServeTimer = 0.2;
    this.shakeTimer = Math.max(this.shakeTimer, 0.25);
    this.shakeIntensity = Math.max(this.shakeIntensity, 5);

    this.emitAudio({ type: 'ult_activate' });
    this.emitFx({ type: 'ult_burst' });
    this.emitFx({
      type: 'floating_text',
      xNorm: 0.5,
      yNorm: 0.22,
      text: '⚡ 鸡王黄金时刻!! ×1.8暴击全自动!',
      color: '#ffe41e',
      big: true,
    });
    this.triggerBulletTime('⚡ 鸡王黄金时刻!!', '×1.8 爆发 · 2.5×零炸糊全自动!', '#ffe41e');
    return true;
  }

  prepFried(food: FriedFoodKind): boolean {
    if (this.phase !== 'playing') return false;

    if (this.oilLockTimer > 0) {
      this.emitAudio({ type: 'error_buzz' });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.34,
        yNorm: 0.62,
        text: '🔥锁锅中! 按[C]换油!',
        color: '#ff3b30',
        big: true,
      });
      return false;
    }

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

    this.dropFoodIntoFryer(emptySlot, food, {
      consumeFlour: true,
      initialProgress: 0,
      silent: false,
    });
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
    return this.pullFryerInternal(index, {});
  }

  private pullFryerInternal(
    index: number,
    opts: { fromOilChain?: boolean; autoSource?: 'ult' | 'auto_arm' | 'oil_chain' | 'chain_lv3' },
  ): boolean {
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
      if (!opts.autoSource) {
        this.emitAudio({ type: 'error_buzz' });
        this.emitFx({
          type: 'floating_text',
          xNorm: fryerXNorm(index),
          yNorm: 0.65,
          text: '还没炸透!',
          color: '#ffb347',
        });
      }
      return false;
    }

    const phoenixLv = this.getCardStacks('blaze_phoenix_oil');
    let isPhoenixRebirth = false;
    let effectiveQuality: 'good' | 'perfect' | 'overcooked';

    if (quality === 'burnt') {
      if (phoenixLv > 0) {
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

        // Food-Safety Inspection Audit strike (-¥45 fine!)
        this.recordInspectionStrike('burnt', fryerXNorm(index));

        // Boss 2: burning food triggers Grudge Contagion (+22 grudge, -5s to waiting customers)
        if (this.boss?.id === 'overtime_workers' && !this.boss.defeated) {
          this.triggerBoss2GrudgeContagion(22);
        }
        return true;
      }
    } else {
      effectiveQuality = quality;
    }

    const pulledFood = slot.food;
    this.clearFryerSlot(slot);

    const doubleDustLv = this.getCardStacks('spice_double_dust');
    const shouldAutoSeason =
      this.save.upgrades.auto_seasoner >= 2 || doubleDustLv >= 2 || this.ultActiveTimer > 0;
    let autoSeasoning: SeasoningKind | null = null;
    if (shouldAutoSeason) {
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
    // v4 Zero-Deadlock: ALWAYS enters plating tray via Takeout Overflow Auto-Clear if tray is full!
    const platedIdx = this.pushPlatingItemWithOverflow(plated);

    // Oil Heat buildup on pulls
    if (opts.fromOilChain || opts.autoSource === 'oil_chain') {
      this.addOilHeat(16);
    } else if (opts.autoSource === 'auto_arm' || opts.autoSource === 'chain_lv3') {
      this.addOilHeat(9);
    } else if (!opts.autoSource && effectiveQuality === 'perfect') {
      this.addOilHeat(6);
    }

    if (effectiveQuality === 'perfect') {
      if (!opts.autoSource) {
        this.hitstopTimer = 0.052;
      }
      this.shakeTimer = Math.max(this.shakeTimer, opts.autoSource ? 0.1 : 0.16);
      this.shakeIntensity = Math.max(this.shakeIntensity, opts.autoSource ? 3 : 4);
      this.perfectCount += 1;
      this.save.totalPerfects += 1;
      this.unlockAchievement('first_pot');
      this.addUltCharge(4);
      this.emitAudio({ type: 'crisp_pull', perfect: true });
      this.emitFx({ type: 'crisp_burst', fryerIndex: index, perfect: true });

      // Gold Auto-Fryer Arm Lv.2 +18% perfect bounty!
      if (opts.autoSource === 'auto_arm' && this.save.upgrades.auto_fryer_arm >= 2) {
        const armBounty = Math.max(3, Math.round(this.getBoostedFoodPrice(pulledFood) * 0.18));
        this.shiftEventBonus += armBounty;
        this.recomputeEarnings();
        this.emitFx({
          type: 'floating_text',
          xNorm: fryerXNorm(index),
          yNorm: 0.56,
          text: `🦾黄金臂 +¥${armBounty}!`,
          color: '#ffe41e',
        });
      }

      if (isPhoenixRebirth) {
        const pBonusPct = phoenixLv >= 3 ? 180 : phoenixLv === 2 ? 140 : 100;
        this.emitAudio({ type: 'crit_burst' });
        this.emitFx({
          type: 'floating_text',
          xNorm: fryerXNorm(index),
          yNorm: 0.61,
          text: `黑金涅槃脆排! +${pBonusPct}%`,
          color: '#ff9f1c',
          big: true,
        });
      } else {
        this.emitFx({
          type: 'floating_text',
          xNorm: fryerXNorm(index),
          yNorm: 0.63,
          text: opts.fromOilChain
            ? `🔥连环爆锅! ×${this.oilChainMult.toFixed(1)}`
            : '咔嚓金脆! +25%',
          color: '#ffe41e',
          big: true,
        });
      }

      // === 🔥 爆油连环炸流 (Blaze Perpetual-Motion Chain Engine) ===
      const chainExpLv = this.getCardStacks('blaze_chain_explosion');
      if (!opts.fromOilChain && chainExpLv > 0) {
        this.advanceOilChainMult(index, 'blaze_chain_explosion', false);
      }

      if (phoenixLv > 0) {
        const wasZero = this.feverTimer <= 0;
        const feverAdd = phoenixLv >= 2 ? 6 : 5;
        this.feverTimer = Math.min(25, this.feverTimer + feverAdd);
        if (wasZero) {
          this.emitAudio({ type: 'fever_start' });
        }
        if (phoenixLv >= 2) {
          this.shiftEventBonus += 22;
          this.recomputeEarnings();
        }
        if (isPhoenixRebirth) {
          this.emitChainLink('blaze_phoenix_oil', 'fryer', index, '#ff6b35', '黑金涅槃!');
          if (phoenixLv >= 3) {
            // Lv.3 Gold Phoenix: instantly elevates ALL other active fryers to perfect peak!
            for (const other of this.fryers) {
              if (
                other.id !== index &&
                other.unlocked &&
                other.food !== null &&
                other.quality !== 'burnt'
              ) {
                other.progress = Math.min(win.perfectEnd - 0.01, Math.max(other.progress, 0.7));
                other.quality = this.classifyFryQuality(other.progress, win);
                other.chainFlash = 0.6;
              }
            }
          }
        }
      }

      // blaze_overclock / phoenix rebirth / curse_inferno_vat Lv.2+ hot oil splash & recursive auto-pull!
      const overclockLv = this.getCardStacks('blaze_overclock');
      const infernoLv = this.getCardStacks('curse_inferno_vat');
      const shouldSplash =
        overclockLv > 0 || (phoenixLv > 0 && isPhoenixRebirth) || infernoLv >= 2;

      if (shouldSplash) {
        const splashAll = overclockLv >= 3 || (phoenixLv >= 3 && isPhoenixRebirth);
        const splashDelta =
          overclockLv >= 2
            ? 0.55
            : overclockLv === 1
              ? 0.4
              : phoenixLv > 0 && isPhoenixRebirth
                ? 0.4
                : 0.25;
        const splashCardId: RogueCardId =
          overclockLv > 0
            ? 'blaze_overclock'
            : phoenixLv > 0 && isPhoenixRebirth
              ? 'blaze_phoenix_oil'
              : 'curse_inferno_vat';

        const targets = this.fryers.filter(
          (other) =>
            other.id !== index &&
            other.unlocked &&
            other.food !== null &&
            other.quality !== 'burnt' &&
            (splashAll || Math.abs(other.id - index) === 1),
        );

        const safeCap = Number((win.perfectEnd - 0.01).toFixed(4));
        for (const other of targets) {
          if (other.food === null) continue;
          if (other.progress < safeCap) {
            other.progress = Math.min(safeCap, other.progress + splashDelta);
            other.quality = this.classifyFryQuality(other.progress, win);
          }
          other.chainFlash = 0.55;

          const willPop =
            other.progress >= win.perfectStart &&
            other.quality === 'perfect' &&
            this.oilChainRecursionDepth < MAX_OIL_CHAIN_RECURSION;

          if (willPop) {
            this.advanceOilChainMult(other.id, splashCardId, true);
          }

          this.emitFx({
            type: 'oil_chain_arc',
            fromFryer: index,
            toFryer: other.id,
            mult: this.oilChainMult,
          });
          this.emitChainLink(
            splashCardId,
            'fryer',
            other.id,
            '#ff9f1c',
            willPop ? `连环爆锅×${this.oilChainMult.toFixed(1)}` : '热油溅射!',
          );

          if (willPop) {
            if (overclockLv >= 3) {
              this.shiftEventBonus += 32;
              this.recomputeEarnings();
              this.emitFx({
                type: 'coin_shower',
                xNorm: fryerXNorm(other.id),
                yNorm: 0.54,
                count: 10,
              });
              this.emitFx({
                type: 'floating_text',
                xNorm: fryerXNorm(other.id),
                yNorm: 0.52,
                text: '🔥金卡爆油泉 +¥32!',
                color: '#ffe41e',
                big: true,
              });
            }

            this.oilChainRecursionDepth += 1;
            try {
              this.pullFryerInternal(other.id, {
                fromOilChain: true,
                autoSource: 'oil_chain',
              });
            } finally {
              this.oilChainRecursionDepth -= 1;
            }

            // Lv.3 blaze_overclock also auto-drops into an empty fryer on chain pop (unless locked out)!
            if (overclockLv >= 3 && this.oilLockTimer <= 0) {
              const emptyAfterPop = this.fryers.find((f) => f.unlocked && f.food === null);
              if (emptyAfterPop) {
                const autoFood = this.pickNeededFriedForCustomers() ?? 'cutlet';
                this.dropFoodIntoFryer(emptyAfterPop, autoFood, {
                  consumeFlour: false,
                  initialProgress: 0,
                  silent: true,
                });
              }
            }
          }
        }
      }

      // blaze_flash_fry Lv.1/2/3: auto-drop needed fried item into 1 empty fryer (no flour, skipped if oil locked)!
      const flashLv = this.getCardStacks('blaze_flash_fry');
      if (flashLv > 0 && this.oilLockTimer <= 0 && (flashLv >= 2 || this.flashFryCooldown <= 0)) {
        const freeSlot =
          this.fryers.find((f) => f.unlocked && f.food === null && f.id !== index) ??
          this.fryers.find((f) => f.unlocked && f.food === null);
        if (freeSlot) {
          const dropFood = this.pickNeededFriedForCustomers() ?? 'cutlet';
          const initProg = flashLv >= 2 ? 0.22 : 0;
          this.dropFoodIntoFryer(freeSlot, dropFood, {
            consumeFlour: false,
            initialProgress: initProg,
            silent: false,
          });
          if (flashLv === 1) {
            this.flashFryCooldown = 2.5;
          }
          if (flashLv >= 3) {
            const safeCap = Number((win.perfectEnd - 0.01).toFixed(4));
            for (const activeOther of this.fryers) {
              if (
                activeOther.id !== freeSlot.id &&
                activeOther.unlocked &&
                activeOther.food !== null &&
                activeOther.quality !== 'burnt' &&
                activeOther.progress < safeCap
              ) {
                activeOther.progress = Math.min(safeCap, activeOther.progress + 0.18);
                activeOther.quality = this.classifyFryQuality(activeOther.progress, win);
                activeOther.chainFlash = 0.45;
              }
            }
          }
          this.emitChainLink('blaze_flash_fry', 'fryer', freeSlot.id, '#38e2f2', '急火续锅!');
          this.emitFx({
            type: 'floating_text',
            xNorm: fryerXNorm(freeSlot.id),
            yNorm: 0.6,
            text: flashLv >= 2 ? '⚡急火预热续锅!' : '急火自动续锅!',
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
        platingIndex: platedIdx,
        color: sDef.color,
      });
      this.emitFx({
        type: 'floating_text',
        xNorm: platingXNorm(platedIdx),
        yNorm: 0.68,
        text: `旋风撒${sDef.shortName}!`,
        color: sDef.color,
      });

      // spice_double_dust Lv.3: auto-season fires a mini aroma wave onto nearest waiting customer!
      if (doubleDustLv >= 3) {
        const waiting = this.getWaitingCustomersSortedByUrgency();
        const target = waiting[0];
        if (target) {
          for (const it of target.items) {
            if (!it.fulfilled && FOODS[it.food].needsSeasoning) {
              it.seasoning = autoSeasoning;
            }
          }
          target.hookedStacks = Math.min(MAX_HOOKED_STACKS, (target.hookedStacks ?? 0) + 1);
          target.aromaFlashTimer = 1.2;
          this.emitAudio({ type: 'aroma_wave' });
          this.emitFx({
            type: 'aroma_wave',
            fromSlot: target.slotIndex,
            toSlot: target.slotIndex,
            color: sDef.color,
            flavorLabel: sDef.shortName,
          });
          this.emitChainLink(
            'spice_double_dust',
            'customer',
            target.slotIndex,
            sDef.color,
            '迷你香气波!',
          );
        }
      }
    }

    this.refreshPlatingMatchedFlags();
    return true;
  }

  private advanceOilChainMult(
    fryerIndex: number,
    cardId: RogueCardId,
    isChainPop: boolean,
  ): void {
    const chainExpLv = this.getCardStacks('blaze_chain_explosion');
    this.oilChainCount += 1;

    if (this.oilChainCount === 1) {
      this.oilChainMult = 1.5;
    } else if (this.oilChainCount === 2) {
      this.oilChainMult = 2.2;
    } else if (chainExpLv >= 2) {
      this.oilChainMult = 3.8;
    } else {
      this.oilChainMult = 3.2;
    }

    this.oilChainTimer = chainExpLv >= 3 ? 6.0 : 8.5;

    if (isChainPop) {
      this.emitAudio({ type: 'oil_chain_pop', chainCount: this.oilChainCount });
    } else {
      this.emitAudio({ type: 'crit_burst' });
      this.emitChainLink(
        cardId,
        'fryer',
        fryerIndex,
        '#ffe41e',
        `爆油×${this.oilChainMult.toFixed(1)}`,
      );
    }

    // 3-Chain Oil Explosion triggers Cinematic Bullet Time!
    if (this.oilChainCount >= 3) {
      this.triggerBulletTime(
        `🔥 三连爆油 · ×${this.oilChainMult.toFixed(1)}!`,
        '满屏热油连锁大爆!',
        '#ff9f1c',
      );
    }

    // blaze_chain_explosion Lv.2+: every 3rd chain sprays +¥65 full-screen coin shower!
    if (chainExpLv >= 2 && this.oilChainCount % 3 === 0) {
      this.shiftEventBonus += 65;
      this.recomputeEarnings();
      this.emitAudio({ type: 'crit_burst' });
      this.emitFx({ type: 'coin_shower', xNorm: 0.4, yNorm: 0.5, count: 18 });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.4,
        yNorm: 0.46,
        text: '💥三连爆油金雨! +¥65',
        color: '#ffe41e',
        big: true,
      });
    }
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
        this.emitChainLink('spice_double_dust', 'counter', secondIdx, sDef.color, '双倍厚撒!');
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
        metrics.platedCountAtServe = Math.max(metrics.platedCountAtServe, this.plating.length);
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
          metrics.platedCountAtServe = Math.max(metrics.platedCountAtServe, this.plating.length);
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
    metrics.platedCountAtServe = Math.max(metrics.platedCountAtServe, this.plating.length);

    const platingIndicesToRemove: number[] = [];
    let failedPerfectJustNow = false;
    const hasBurgerEmpire = this.getCardStacks('side_burger_empire') > 0;

    for (const m of matches) {
      const req = customer.items[m.reqIdx];
      req.fulfilled = true;

      if (m.source === 'plating' && m.platingIndex !== undefined) {
        const plated = this.plating[m.platingIndex];
        platingIndicesToRemove.push(m.platingIndex);
        const isBurgerDelivery = plated.food === 'burger' || Boolean(m.autoBurger);
        if (m.autoBurger) {
          this.emitAudio({ type: 'burger_snap' });
          this.emitFx({ type: 'burger_pop', platingIndex: m.platingIndex });
        }
        if (isBurgerDelivery) {
          metrics.burgersServed += 1;
        }
        if (plated.phoenixCrisp) {
          metrics.phoenixItems += 1;
        }
        const effectiveQuality =
          isBurgerDelivery && hasBurgerEmpire ? 'perfect' : plated.quality;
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
        if (!isBurgerDelivery && plated.seasoning !== null) {
          metrics.seasonedItems += 1;
          metrics.lastSeasoning = plated.seasoning;
          if (plated.seasoning === 'devil_chili') {
            metrics.hasDevilChili = true;
          }
          if (plated.seasoning === 'plum_powder') {
            metrics.hasPlumPowder = true;
          }
          if (plated.seasoning === 'plum_powder' || plated.seasoning === 'cumin') {
            metrics.hasPlumOrCumin = true;
          }
          metrics.seasoningBonusFlat +=
            SEASONINGS[plated.seasoning].bonusTip +
            (this.save.upgrades.auto_seasoner >= 1 ? 4 : 0) +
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

  flickRascal(index?: number): boolean {
    if (this.phase !== 'playing') return false;
    let targetIdx: 0 | 1 | null = null;
    if (index === 0 || index === 1) {
      const r = this.rascals[index];
      if (r.active && (r.phase === 'incoming' || r.phase === 'mischief')) {
        targetIdx = index;
      }
    } else {
      for (const idx of [0, 1] as const) {
        const r = this.rascals[idx];
        if (r.active && (r.phase === 'incoming' || r.phase === 'mischief')) {
          targetIdx = idx;
          break;
        }
      }
    }
    if (targetIdx === null) return false;
    this.flickRascalInternal(targetIdx, 'player');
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
      this.moneyAtShiftStart = Math.min(ECONOMY_CAPS.maxMoneyCap, this.moneyAtShiftStart + delta);
      this.recomputeEarnings();
    } else {
      this.save.money = Math.min(ECONOMY_CAPS.maxMoneyCap, Math.max(0, this.save.money + delta));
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

  giveDebugCard(cardId: RogueCardId, level?: number): void {
    const def = ROGUE_CARD_MAP[cardId];
    if (!def) return;
    const cur = this.cards[cardId] ?? 0;
    const targetLv = Math.min(def.maxStacks, Math.max(1, Math.floor(level ?? cur + 1)));
    this.cards[cardId] = targetLv;
    this.applyOnPickCardEffects(cardId, targetLv);
    if (targetLv >= 3) {
      this.unlockAchievement('gold_card');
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

  setDebugUltFull(): void {
    this.ultActiveTimer = 0;
    this.ultCharge = 100;
    this.ultReadyAnnounced = true;
    this.emitAudio({ type: 'ult_ready' });
  }

  setDebugOilHeat(h: number): void {
    if (!Number.isFinite(h)) return;
    const clamped = Math.max(0, Math.min(100, h));
    this.oilHeat = clamped;
    if (clamped >= 100) {
      this.triggerOilOverheatLockout();
    } else {
      this.oilLockTimer = 0;
    }
  }

  forceTriggerBulletTime(title?: string, sub?: string): void {
    if (this.phase !== 'playing') return;
    this.triggerBulletTime(
      title ?? '⚡ 满堂爆金 · 超级大爆!',
      sub ?? '电影级慢动作冲击时刻!',
      '#ffe41e',
      true,
    );
  }

  forceTriggerBossPhase2(): void {
    if (this.phase !== 'playing' || !this.boss || this.boss.defeated) return;
    const halfTarget = Math.ceil(this.boss.target * 0.5);
    if (this.boss.progress < halfTarget) {
      this.boss.progress = halfTarget;
    }
    this.bulletTime.cooldown = 0;
    this.enterBossPhase2();
  }

  forceFillPlatingOverflow(): void {
    if (this.phase !== 'playing') return;
    while (this.plating.length < MAX_PLATING) {
      this.plating.push({
        id: this.nextPlatedId++,
        food: 'cutlet',
        quality: 'good',
        seasoning: null,
        popAnim: 0,
      });
    }
    this.pushPlatingItemWithOverflow({
      id: this.nextPlatedId++,
      food: 'cutlet',
      quality: 'perfect',
      seasoning: null,
      popAnim: 1,
    });
  }

  forceRecruitPigeon(): void {
    this.recruitWorkerPigeon();
  }

  forceTriggerRascal(): void {
    if (this.phase !== 'playing') return;
    if (this.boss?.id === 'rascal_frenzy' && this.boss.phase === 2 && !this.boss.defeated) {
      this.spawnDualRascalWave();
    } else {
      this.spawnRascalMischief();
    }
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

  // ==================== Cinematic Bullet-Time & Zero-Deadlock Plating ====================

  private triggerBulletTime(
    bannerTitle: string,
    bannerSub: string,
    color = '#ffe41e',
    bypassCooldown = false,
  ): boolean {
    if (!bypassCooldown && this.bulletTime.cooldown > 0) {
      return false;
    }
    this.bulletTime = {
      active: true,
      timer: 0.45,
      duration: 0.45,
      timeScale: 0.2,
      zoom: 1.0,
      shockwaveProgress: 0,
      bannerTitle,
      bannerSub,
      color,
      cooldown: 6.0,
    };
    this.emitAudio({ type: 'bullet_time_boom' });
    this.emitFx({ type: 'coin_shower', xNorm: 0.5, yNorm: 0.36, count: 22 });
    return true;
  }

  private pushPlatingItemWithOverflow(item: PlatedItem): number {
    if (this.plating.length >= MAX_PLATING) {
      this.refreshPlatingMatchedFlags();
      const neededFoods = new Set<FoodKind>();
      const hasBurgerEmp = this.getCardStacks('side_burger_empire') > 0;
      const canAutoBurger = this.save.upgrades.unlock_burger >= 1 || hasBurgerEmp;
      for (const c of this.customers) {
        if (!c || c.leaving || c.satisfied) continue;
        for (const req of c.items) {
          if (req.fulfilled) continue;
          neededFoods.add(req.food);
          if (req.food === 'burger' && canAutoBurger) {
            neededFoods.add('cutlet');
            neededFoods.add('drumstick');
            if (hasBurgerEmp) neededFoods.add('nuggets');
          }
        }
      }

      // Evict oldest plated item NOT needed by any waiting customer (fallback: oldest unmatched -> index 0)
      let removeIdx = this.plating.findIndex((p) => !p.matched && !neededFoods.has(p.food));
      if (removeIdx < 0) {
        removeIdx = this.plating.findIndex((p) => !p.matched);
      }
      if (removeIdx < 0) {
        removeIdx = 0;
      }

      const [removed] = this.plating.splice(removeIdx, 1);
      const payout = Math.max(5, Math.round(FOODS[removed.food].price * 0.5));
      this.shiftEventBonus += payout;
      this.takeoutCount += 1;
      this.recomputeEarnings();

      this.emitAudio({ type: 'takeout_fly' });
      this.emitFx({
        type: 'takeout_overflow',
        platingIndex: removeIdx,
        payout,
        foodName: FOODS[removed.food].shortName,
      });
      this.emitFx({
        type: 'floating_text',
        xNorm: platingXNorm(removeIdx),
        yNorm: 0.62,
        text: `🛵顺风外卖 +¥${payout}`,
        color: '#38e2f2',
      });
    }

    this.plating.push(item);
    this.selectedPlatingIndex = this.plating.length - 1;
    this.refreshPlatingMatchedFlags();
    return this.plating.length - 1;
  }

  // ==================== Internal Order Delivery & v4 Bounded 4-Bucket Economy ====================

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

    const razorLv = this.getCardStacks('blaze_razor_edge');
    const glassLv = this.getCardStacks('curse_glass_patience');
    const infernoLv = this.getCardStacks('curse_inferno_vat');
    const phoenixLv = this.getCardStacks('blaze_phoenix_oil');
    const sausageLv = this.getCardStacks('side_sausage_tycoon');
    const icedLv = this.getCardStacks('side_iced_combo');
    const burgerEmpLv = this.getCardStacks('side_burger_empire');
    const expressLv = this.getCardStacks('flex_express_bag');
    const contagionLv = this.getCardStacks('spice_contagion');
    const devilFeverLv = this.getCardStacks('spice_devil_fever');
    const plumSootheLv = this.getCardStacks('spice_plum_soothe');
    const doubleDustLv = this.getCardStacks('spice_double_dust');
    const kingFormulaLv = this.getCardStacks('spice_king_formula');
    const tyrantLv = this.getCardStacks('curse_spicy_tyrant');
    const greedLv = this.getCardStacks('curse_greed_bell');
    const comboSurgeLv = this.getCardStacks('flex_combo_surge');
    const rainGoldLv = this.getCardStacks('flex_rain_gold');
    const midasLv = this.getCardStacks('flex_midas_tray');

    // Increment combo (+1 / +2 with blaze_razor_edge on perfect dish!)
    const extraCombo =
      razorLv > 0 && (isPerfectOrder || metrics.perfectItems > 0)
        ? razorLv >= 2
          ? 2
          : 1
        : 0;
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

    // Charge Golden Time Ultimate on serve
    this.addUltCharge(5);
    if (razorLv >= 3 && (isPerfectOrder || metrics.perfectItems > 0)) {
      this.addUltCharge(15);
    }
    if (tyrantLv >= 3 && metrics.hasDevilChili) {
      this.addUltCharge(12);
    }

    // === 🧋 冰火套餐雪崩流: Stack smoke & fresh BEFORE multiplier calculation (cap 8 / Lv.3 cap 10) ===
    const maxIceFireCap = icedLv >= 3 ? 10 : 8;
    let flatBonus = 0;
    let triggerSausageLv3Firework = false;

    if (sausageLv > 0 && (friedOrBurgerTotal > 0 || metrics.sausagesServed > 0)) {
      const addSmoke = sausageLv >= 2 ? 2 : 1;
      const prevCounter = this.sausageSmokeCounter;
      this.sausageSmokeCounter += addSmoke;
      this.smokeStacks = Math.min(maxIceFireCap, this.smokeStacks + addSmoke);
      if (
        sausageLv >= 3 &&
        Math.floor(this.sausageSmokeCounter / 4) > Math.floor(prevCounter / 4)
      ) {
        triggerSausageLv3Firework = true;
      }
      if (sausageLv >= 2 && (sausageLv >= 3 || this.rng() < 0.6)) {
        flatBonus += 18;
      }
      this.emitChainLink('side_sausage_tycoon', 'customer', slotIndex, '#ff7043', `烟火+${addSmoke}`);
    }
    if (sausageLv > 0 && metrics.sausagesServed > 0) {
      flatBonus += 8 * sausageLv * metrics.sausagesServed;
      this.healAllWaitingCustomers(5, customer.id);
    }

    if (icedLv > 0) {
      this.freshStacks = Math.min(maxIceFireCap, this.freshStacks + 1);
      if (this.boss?.id === 'overtime_workers' && !this.boss.defeated) {
        this.boss.grudge = Math.max(0, this.boss.grudge - 25 * icedLv);
      }
      this.emitChainLink('side_iced_combo', 'customer', slotIndex, '#38e2f2', '解腻+1');
    }

    if (burgerEmpLv > 0 && metrics.burgersServed > 0) {
      flatBonus += (burgerEmpLv >= 2 ? 30 : 18) * metrics.burgersServed;
      this.smokeStacks = Math.min(maxIceFireCap, this.smokeStacks + 2 * metrics.burgersServed);
      if (burgerEmpLv >= 2) {
        this.freshStacks = Math.min(maxIceFireCap, this.freshStacks + 1);
      }
      this.emitChainLink('side_burger_empire', 'customer', slotIndex, '#ffd166', '汉堡+2烟火');
    }

    // === v4.0 STRICT 4-BUCKET BOUNDED ECONOMY ===
    // Bucket 1: baseReward + flatBonus (sane clamped)
    const baseReward = Math.min(2400, Math.max(1, customer.baseReward));

    // Bucket 2: coreMult (ADDITIVE, hard-capped <= ECONOMY_CAPS.maxCoreMult = 6.0)
    let qualityAdd = 0;
    if (isPerfectOrder) {
      qualityAdd =
        0.25 + (razorLv >= 3 ? 1.7 : razorLv === 2 ? 1.2 : razorLv === 1 ? 0.75 : 0);
      if (this.starterId === 'classic_flame') {
        qualityAdd += 0.15;
      }
      if (this.activeContract === 'vlogger_night') {
        qualityAdd += 0.4;
      }
    } else if (metrics.perfectItems > 0 && metrics.overcookedItems === 0) {
      qualityAdd =
        0.12 + (razorLv >= 3 ? 1.1 : razorLv === 2 ? 0.75 : razorLv === 1 ? 0.45 : 0);
    } else if (metrics.overcookedItems > 0) {
      qualityAdd = -0.15;
    }

    if (razorLv > 0 && (isPerfectOrder || metrics.perfectItems > 0)) {
      this.emitAudio({ type: 'crit_burst' });
      this.emitChainLink(
        'blaze_razor_edge',
        'customer',
        slotIndex,
        '#ff595e',
        `+${Math.round(qualityAdd * 100)}%暴击!`,
      );
    }

    const comboStep =
      glassLv >= 3 ? 0.06 : glassLv === 2 ? 0.05 : glassLv === 1 ? 0.04 : 0.02;
    const comboCap =
      glassLv >= 3 ? 0.6 : glassLv === 2 ? 0.5 : glassLv === 1 ? 0.4 : 0.22;
    const baseComboAdd = Math.min(comboCap, Math.max(0, this.combo - 1) * comboStep);
    const surgePerCombo =
      comboSurgeLv >= 3 ? 0.12 : comboSurgeLv === 2 ? 0.09 : comboSurgeLv === 1 ? 0.06 : 0;
    const surgeCap =
      comboSurgeLv >= 3 ? 1.6 : comboSurgeLv === 2 ? 1.3 : comboSurgeLv === 1 ? 0.9 : 0;
    const comboSurgeAdd =
      surgePerCombo > 0 ? Math.min(surgeCap, surgePerCombo * this.combo) : 0;
    const comboAdd = baseComboAdd + comboSurgeAdd;

    const neonLv = Math.max(0, Math.min(3, this.save.upgrades.neon_sign));
    const neonAdd = NEON_TIP_BONUS[neonLv] - 1;
    const feverAdd = this.feverTimer > 0 ? 0.35 : 0;
    const helperAdd = this.save.upgrades.helper_king >= 2 ? 0.05 : 0;
    const rainAdd =
      rainGoldLv > 0 && this.isRainGoldActive()
        ? rainGoldLv >= 3
          ? 1.25
          : rainGoldLv === 2
            ? 0.85
            : 0.45
        : 0;

    let relicAdd = 0;
    if (glassLv > 0) {
      relicAdd += glassLv >= 3 ? 1.45 : glassLv === 2 ? 1.05 : 0.65;
    }
    if (infernoLv > 0 && friedOrBurgerTotal > 0) {
      relicAdd += infernoLv >= 3 ? 1.6 : infernoLv === 2 ? 1.15 : 0.7;
    }
    if (metrics.phoenixItems > 0) {
      relicAdd += phoenixLv >= 3 ? 1.8 : phoenixLv === 2 ? 1.4 : 1.0;
    }
    if (this.contagionCustomerIds.has(customer.id) && (customer.hookedStacks ?? 0) === 0) {
      relicAdd += 0.3;
    }
    if (greedLv >= 3 && this.save.money >= 250) {
      relicAdd += Math.min(
        ECONOMY_CAPS.maxGreedInterestBonus,
        Math.floor(this.save.money / 250) * 0.06,
      );
    }
    if (midasLv >= 3 && metrics.platedCountAtServe > 0) {
      relicAdd += Math.min(0.8, 0.2 * metrics.platedCountAtServe);
    }

    const priceCritAdd = Math.min(
      ECONOMY_CAPS.maxPriceBoostCritBonus,
      0.15 * (this.priceBoosts.spice_crit_price ?? 0),
    );

    const coreMult = Math.max(
      0.85,
      Math.min(
        ECONOMY_CAPS.maxCoreMult,
        1 +
          qualityAdd +
          comboAdd +
          neonAdd +
          feverAdd +
          helperAdd +
          rainAdd +
          relicAdd +
          priceCritAdd,
      ),
    );

    // Bucket 3: chainMult (oilChainMult + hookedAdd + iceFireAdd, hard-capped <= ECONOMY_CAPS.maxChainMult = 6.5)
    const oilChainApplied = this.oilChainMult;

    const hookedCount = Math.min(MAX_HOOKED_STACKS, customer.hookedStacks ?? 0);
    const perHooked = (contagionLv >= 2 ? 0.32 : 0.25) * (kingFormulaLv >= 3 ? 1.5 : 1.0);
    const hookedAdd = Math.min(2.4, hookedCount * perHooked);

    const isIceFireSynergy = icedLv >= 2 && this.smokeStacks > 0 && this.freshStacks > 0;
    const iceFireAdd = Math.min(
      2.6,
      this.smokeStacks * 0.16 + this.freshStacks * 0.18 + (isIceFireSynergy ? 0.45 : 0),
    );

    const chainMult = Math.min(
      ECONOMY_CAPS.maxChainMult,
      oilChainApplied + hookedAdd + iceFireAdd,
    );

    // Bucket 4: burstMult (ult 1.8x * wealthCharm 1.4x, hard-capped <= ECONOMY_CAPS.maxBurstMult = 2.6)
    const ultMult = this.ultActiveTimer > 0 ? 1.8 : 1.0;
    const wealthCharmMult = this.activeTacticals.includes('double_wealth_charm') ? 1.4 : 1.0;
    const burstMult = Math.min(ECONOMY_CAPS.maxBurstMult, ultMult * wealthCharmMult);

    // Combined Bounded Multiplier (hard-capped <= ECONOMY_CAPS.maxTotalMult = 24.0)
    const totalMult = Math.min(ECONOMY_CAPS.maxTotalMult, coreMult * chainMult * burstMult);

    // Flat card bonuses (additive, clamped sane)
    if (doubleDustLv > 0 && metrics.seasonedItems > 0) {
      const tipRate = doubleDustLv >= 2 ? 0.5 : 0.3;
      flatBonus += Math.round(baseReward * tipRate);
    }

    if (plumSootheLv > 0 && metrics.hasPlumOrCumin) {
      flatBonus += plumSootheLv >= 2 ? 18 : 10;
    }

    if (kingFormulaLv > 0) {
      flatBonus += kingFormulaLv >= 3 ? 65 : kingFormulaLv === 2 ? 40 : 22;
      this.healAllWaitingCustomers(4, customer.id);
    }

    if (tyrantLv > 0) {
      flatBonus += tyrantLv >= 3 ? 68 : tyrantLv === 2 ? 42 : 22;
    }

    if (comboSurgeLv > 0 && this.combo >= (comboSurgeLv >= 2 ? 3 : 5)) {
      this.healAllWaitingCustomers(comboSurgeLv >= 2 ? 4 : 3, customer.id);
    }

    if (glassLv >= 3) {
      this.healAllWaitingCustomers(2, customer.id);
    }

    if (expressLv > 0 && customer.items.length >= 2) {
      flatBonus += 22;
      this.flourStock = Math.min(this.maxFlourStock, this.flourStock + 2);
    }

    if (midasLv > 0 && metrics.hadMidasTray) {
      flatBonus += midasLv >= 2 ? 45 : 24;
      this.patienceFreezeTimer = Math.max(this.patienceFreezeTimer, 2.5);
      if (midasLv >= 2) {
        for (const item of this.plating) {
          if (item.quality === 'good') {
            item.quality = 'perfect';
          }
        }
      }
    }

    flatBonus = Math.min(1500, Math.max(0, flatBonus));

    const isRainOrder =
      customer.isRainCustomer ||
      this.activeEvent?.id === 'night_rain' ||
      this.activeContract === 'storm_flicker';
    const rainTipMult = isRainOrder ? 1.35 : 1.0;
    const baseTip =
      Math.max(0, customer.tipMultiplier - 1.0) * baseReward * 0.16 +
      metrics.seasoningBonusFlat;

    let orderPayout = Math.min(
      ECONOMY_CAPS.maxSingleOrderPayout,
      Math.round(baseReward * totalMult + baseTip * rainTipMult + flatBonus),
    );

    // Picky customer served non-perfect item: halve bonus tip above baseReward & deny viral buff!
    if (metrics.failedRequirePerfect) {
      const tipAboveBase = Math.max(0, orderPayout - baseReward);
      orderPayout = Math.min(
        ECONOMY_CAPS.maxSingleOrderPayout,
        baseReward + Math.floor(tipAboveBase * 0.5),
      );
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
      orderContractBonus += Math.min(250, Math.round(baseReward * contractDef.tipBonus));
    }
    if (this.activeContract === 'chili_fiesta' && metrics.hasDevilChili) {
      orderContractBonus += 14;
    }
    if (this.activeContract === 'king_parade' && customer.items.length >= 2) {
      orderContractBonus += 26;
    }

    // Enforce single-order grand ceiling <= ECONOMY_CAPS.maxSingleOrderPayout (¥8,888)
    const extraBonuses = orderEventBonus + orderContractBonus;
    if (orderPayout + extraBonuses > ECONOMY_CAPS.maxSingleOrderPayout) {
      orderPayout = Math.max(0, ECONOMY_CAPS.maxSingleOrderPayout - extraBonuses);
    }

    const grossPart = Math.min(orderPayout, baseReward);
    const tipPart = Math.max(0, orderPayout - grossPart);

    this.shiftGrossIncome += grossPart;
    this.shiftTipIncome += tipPart;
    this.shiftEventBonus += orderEventBonus;
    this.shiftContractBonus += orderContractBonus;
    this.recomputeEarnings();

    const totalDisplayedReward = orderPayout + orderEventBonus + orderContractBonus;

    // Reset oilChainMult on serve UNLESS blaze_chain_explosion Lv.3 keeps it alive!
    if (this.oilChainMult > 1 && this.getCardStacks('blaze_chain_explosion') < 3) {
      this.oilChainMult = 1.0;
      this.oilChainCount = 0;
      this.oilChainTimer = 0;
    }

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

    // Balatro-style Multiplier Avalanche popup when totalMult >= 1.8 OR total >= 55!
    if (totalMult >= 1.8 || totalDisplayedReward >= 55) {
      const factors: number[] = [];
      if (coreMult > 1.05) factors.push(Number(coreMult.toFixed(2)));
      if (chainMult > 1.05) factors.push(Number(chainMult.toFixed(2)));
      if (burstMult > 1.05) factors.push(Number(burstMult.toFixed(2)));

      const displayFactors =
        factors.length > 0 ? factors.slice(0, 3) : [Number(totalMult.toFixed(2))];
      const tag =
        this.ultActiveTimer > 0
          ? '⚡ 黄金时刻暴击!'
          : oilChainApplied > 1
            ? '🔥 爆油乘区暴击!'
            : isIceFireSynergy
              ? '🎆 冰火协同雪崩!'
              : hookedCount > 0
                ? '🌶️ 香气上头暴击!'
                : this.pigeonKingTier > 0
                  ? '👑 鸽王暴富!'
                  : '✨ 乘区大暴击!';

      this.emitFx({
        type: 'multiplier_avalanche',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.28,
        base: baseReward,
        factors: displayFactors,
        total: totalDisplayedReward,
        tag,
      });
    }

    // Single-Order Mega Burst triggers Cinematic Bullet Time (totalMult >= 5.0 || orderPayout >= 380)!
    if (totalMult >= 5.0 || orderPayout >= 380) {
      this.triggerBulletTime(
        `⚡ 满堂爆金 · ×${totalMult.toFixed(1)}!`,
        `+¥${totalDisplayedReward} 超级大爆!`,
        '#ffe41e',
      );
    }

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

    // === flex_combo_surge Lv.3: Every 5th combo explodes +¥50 firework! ===
    if (comboSurgeLv >= 3 && this.combo > 0 && this.combo % 5 === 0) {
      this.shiftEventBonus += 50;
      this.recomputeEarnings();
      this.emitFx({ type: 'firework_burst', xNorm: 0.5, yNorm: 0.24, color: '#ffe41e' });
      this.emitFx({ type: 'coin_shower', xNorm: 0.5, yNorm: 0.34, count: 14 });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.5,
        yNorm: 0.26,
        text: `🎯 ${this.combo}连击礼花! +¥50`,
        color: '#ffe41e',
        big: true,
      });
      this.emitChainLink('flex_combo_surge', 'customer', slotIndex, '#ffe41e', '连击礼花!');
    }

    // === 🕊️ Golden Crown Pigeon King Coin Rain on EVERY serve (hard-capped at ¥260)! ===
    if (this.pigeonKingTier > 0) {
      const bountyLv = this.getCardStacks('side_pigeon_bounty');
      const rainBase = bountyLv >= 2 ? 32 : 25;
      const dualKingMult = this.getCardStacks('side_king_turbo') >= 3 ? 2 : 1;
      const rawRain =
        (rainBase * Math.min(6, this.pigeonKingTier) + this.kingRainExtraBonus) * dualKingMult;
      const rain = Math.min(ECONOMY_CAPS.maxPigeonRainBonus, rawRain);
      this.shiftEventBonus += rain;
      this.recomputeEarnings();
      this.pigeonLastActionText = `👑 鸽王金币雨 +¥${rain}!`;
      this.pigeonActionFlashTimer = 1.5;
      this.emitFx({
        type: 'coin_shower',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.32,
        count: 14,
      });
      this.emitFx({
        type: 'floating_text',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.42,
        text: `👑 鸽王金币雨 +¥${rain}!`,
        color: '#ffe41e',
        big: true,
      });
      this.emitChainLink('side_pigeon_bounty', 'customer', slotIndex, '#ffe41e', `金币雨+¥${rain}`);
    }

    // === 🌶️ spice_plum_soothe: Heal + hookedStacks (+ DOUBLE at Lv.3, cap 8!) ===
    if (plumSootheLv > 0 && metrics.hasPlumOrCumin) {
      const healSec = plumSootheLv >= 2 ? 12 : 8;
      this.healAllWaitingCustomers(healSec, customer.id);
      if (plumSootheLv >= 2 && this.boss?.id === 'overtime_workers' && !this.boss.defeated) {
        this.boss.grudge = Math.max(0, this.boss.grudge - 25);
      }
      for (const other of this.customers) {
        if (!other || other.leaving || other.satisfied || other.id === customer.id) continue;
        if (plumSootheLv >= 3) {
          other.hookedStacks = Math.min(
            MAX_HOOKED_STACKS,
            Math.max(1, other.hookedStacks ?? 0) * 2,
          );
        } else {
          const add = plumSootheLv >= 2 ? 2 : 1;
          other.hookedStacks = Math.min(MAX_HOOKED_STACKS, (other.hookedStacks ?? 0) + add);
        }
        other.aromaFlashTimer = 1.2;
      }
      this.emitAudio({ type: 'heal_chime' });
      this.emitFx({ type: 'heal_wave', xNorm: 0.5, yNorm: 0.42 });
      this.emitChainLink('spice_plum_soothe', 'customer', slotIndex, '#d6789c', '甘梅回春!');
    }

    // === 🌶️ 香气传染蔓延流 (Spice Aroma Contagion + Free Auto-Serve Nuggets) ===
    const aromaFlavor: SeasoningKind | null =
      metrics.hasDevilChili
        ? 'devil_chili'
        : metrics.hasPlumPowder || metrics.lastSeasoning === 'plum_powder'
          ? 'plum_powder'
          : kingFormulaLv > 0 && metrics.lastSeasoning
            ? metrics.lastSeasoning
            : null;

    let aromaHitCount = 0;
    if (aromaFlavor && (contagionLv > 0 || kingFormulaLv > 0)) {
      aromaHitCount = this.triggerSpiceAromaWave(slotIndex, customer.id, aromaFlavor);
    }

    if (devilFeverLv > 0 && (aromaHitCount > 0 || metrics.hasDevilChili)) {
      const spawnFlavor = aromaFlavor ?? 'devil_chili';
      this.triggerSpiceDevilFever(slotIndex, customer.id, spawnFlavor, devilFeverLv);
    }

    // === 🎆 冰火套餐雪崩流: Fireworks Avalanche Detonation (capped <= ¥2,400!) ===
    let shouldFirework = false;
    let keepStacksRatio: number | undefined;
    if (expressLv > 0) {
      if (customer.items.length >= 2 || customer.isHiddenCombo) {
        shouldFirework = true;
      } else if (expressLv >= 2) {
        this.expressSingleCounter += 1;
        if (this.expressSingleCounter % 3 === 0) {
          shouldFirework = true;
          this.flourStock = Math.min(this.maxFlourStock, this.flourStock + 2);
        }
      }
    }
    if (triggerSausageLv3Firework) {
      shouldFirework = true;
    }
    if (burgerEmpLv >= 3 && metrics.burgersServed > 0) {
      shouldFirework = true;
      keepStacksRatio = 0.6;
    }

    if (shouldFirework) {
      this.triggerFireworkAvalanche(slotIndex, baseReward, chainMult, keepStacksRatio);
    }

    // === Boss Night Progress, 50% Phase-2 Enrage & Signature Mechanics ===
    if (this.boss && !this.boss.defeated) {
      this.handleBossOrderCompleted(customer, slotIndex, metrics, isPerfectOrder);
    }
  }

  private triggerSpiceAromaWave(
    fromSlot: number,
    excludeCustomerId: number,
    flavor: SeasoningKind,
  ): number {
    const contagionLv = this.getCardStacks('spice_contagion');
    const kingFormulaLv = this.getCardStacks('spice_king_formula');
    const spreadAll = contagionLv >= 2 || kingFormulaLv >= 1;

    const waiting = this.customers
      .filter(
        (c): c is CustomerEntity =>
          c !== null && !c.leaving && !c.satisfied && c.id !== excludeCustomerId,
      )
      .sort((a, b) => Math.abs(a.slotIndex - fromSlot) - Math.abs(b.slotIndex - fromSlot));

    const targets = spreadAll ? waiting : waiting.slice(0, 1);
    const sDef = SEASONINGS[flavor];

    let addStacks = contagionLv >= 3 ? 2 : 1;
    if (kingFormulaLv >= 2) {
      addStacks = Math.max(addStacks, 2);
    }

    if (targets.length > 0) {
      this.emitAudio({ type: 'aroma_wave' });
    }

    for (const target of targets) {
      for (const req of target.items) {
        if (!req.fulfilled && FOODS[req.food].needsSeasoning) {
          req.seasoning = flavor;
        }
      }
      target.hookedStacks = Math.min(MAX_HOOKED_STACKS, (target.hookedStacks ?? 0) + addStacks);
      target.aromaFlashTimer = 1.4;
      if (contagionLv >= 2) {
        target.patience = Math.min(target.maxPatience, target.patience + 5);
        target.healFlashTimer = 1.2;
        this.updateCustomerMood(target);
      }
      this.contagionCustomerIds.add(target.id);

      this.emitFx({
        type: 'aroma_wave',
        fromSlot,
        toSlot: target.slotIndex,
        color: sDef.color,
        flavorLabel: sDef.shortName,
      });
      this.emitChainLink(
        contagionLv > 0 ? 'spice_contagion' : 'spice_king_formula',
        'customer',
        target.slotIndex,
        sDef.color,
        `上头+${addStacks}`,
      );
    }

    // Lv.3 spice_contagion also auto-seasons any unseasoned fried items on tray!
    if (contagionLv >= 3) {
      for (let i = 0; i < this.plating.length; i++) {
        const item = this.plating[i];
        if (FOODS[item.food].needsSeasoning && item.seasoning === null) {
          item.seasoning = flavor;
          item.popAnim = 1;
          this.emitFx({ type: 'season_dust', platingIndex: i, color: sDef.color });
        }
      }
    }

    // Linger aroma onto next spawning customer too!
    this.contagionFlavor = flavor;
    return targets.length;
  }

  private triggerSpiceDevilFever(
    fromSlot: number,
    excludeCustomerId: number,
    flavor: SeasoningKind,
    devilFeverLv: number,
  ): void {
    this.devilChiliOrderCount += 1;
    if (devilFeverLv >= 2) {
      this.shiftEventBonus += 16;
      this.recomputeEarnings();
    }
    if (this.devilChiliOrderCount % 2 === 0) {
      this.feverTimer = Math.max(this.feverTimer, 8);
      this.emitAudio({ type: 'fever_start' });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.5,
        yNorm: 0.24,
        text: '🌶️ 魔鬼辣上头! FEVER 8s!',
        color: '#ff3b30',
        big: true,
      });
    }

    this.emitChainLink('spice_devil_fever', 'counter', fromSlot, '#ff3b30', '免费香酥鸡块!');

    // Lv.3 Gold Evolution: directly auto-deliver free nugget straight to an assimilated waiting customer!
    if (devilFeverLv >= 3 && this.aromaAutoServeDepth < MAX_AROMA_AUTO_CHAINS) {
      const candidates = this.customers
        .filter(
          (c): c is CustomerEntity =>
            c !== null &&
            !c.leaving &&
            !c.satisfied &&
            c.id !== excludeCustomerId &&
            c.items.some((it) => !it.fulfilled && FOODS[it.food].category === 'fried'),
        )
        .sort((a, b) => (b.hookedStacks ?? 0) - (a.hookedStacks ?? 0));

      const target = candidates[0];
      if (target) {
        const reqIdx = target.items.findIndex(
          (it) => !it.fulfilled && FOODS[it.food].category === 'fried',
        );
        if (reqIdx >= 0) {
          const metrics = this.getOrCreateMetrics(target.id);
          target.items[reqIdx].fulfilled = true;
          metrics.perfectItems += 1;
          metrics.seasonedItems += 1;
          metrics.lastSeasoning = flavor;
          if (flavor === 'devil_chili') metrics.hasDevilChili = true;
          if (flavor === 'plum_powder') metrics.hasPlumPowder = true;
          if (flavor === 'plum_powder' || flavor === 'cumin') metrics.hasPlumOrCumin = true;
          metrics.seasoningBonusFlat += SEASONINGS[flavor].bonusTip;
          target.pulseTimer = 0.65;

          this.emitFx({
            type: 'floating_text',
            xNorm: customerXNorm(target.slotIndex),
            yNorm: 0.26,
            text: '🌶️ 香气鸡块自动飞袋!',
            color: '#ff3b30',
            big: true,
          });

          this.aromaAutoServeDepth += 1;
          try {
            this.finalizeAfterItemDelivery(target, target.slotIndex, '免费鸡块飞袋!');
          } finally {
            this.aromaAutoServeDepth -= 1;
          }
          return;
        }
      }
    }

    // Otherwise spawn free seasoned nuggets onto plating tray (using Takeout Overflow if full!)
    const platedIdx = this.pushPlatingItemWithOverflow({
      id: this.nextPlatedId++,
      food: 'nuggets',
      quality: devilFeverLv >= 2 ? 'perfect' : 'good',
      seasoning: flavor,
      bonusFree: true,
      popAnim: 1,
    });
    this.emitFx({
      type: 'floating_text',
      xNorm: platingXNorm(platedIdx),
      yNorm: 0.64,
      text: `免费${SEASONINGS[flavor].shortName}鸡块!`,
      color: SEASONINGS[flavor].color,
    });
  }

  private triggerFireworkAvalanche(
    slotIndex: number,
    baseOrderReward: number,
    activeChainMult: number,
    keepStacksRatio?: number,
  ): void {
    const expressLv = Math.max(1, this.getCardStacks('flex_express_bag'));
    const comboFactor = Math.min(3.0, Math.max(1.2, Number((1 + this.combo * 0.1).toFixed(2))));
    const chainFactor = Math.min(
      ECONOMY_CAPS.maxChainMult,
      Math.max(1.2, Number(activeChainMult.toFixed(2))),
    );
    const lvFactor = 1 + (expressLv - 1) * 0.3;
    const priceCritAdd = Math.min(
      ECONOMY_CAPS.maxPriceBoostCritBonus,
      0.15 * (this.priceBoosts.spice_crit_price ?? 0),
    );
    const wealthMult = this.activeTacticals.includes('double_wealth_charm') ? 1.4 : 1.0;

    const baseFire = Math.min(260, Math.max(18, Math.round(baseOrderReward * 0.5)));
    const combinedFactor = Math.min(
      14.0,
      comboFactor * chainFactor * lvFactor * wealthMult * (1 + priceCritAdd * 0.5),
    );
    const fireworkBonus = Math.min(
      ECONOMY_CAPS.maxFireworkBonus,
      Math.round(baseFire * combinedFactor),
    );

    this.shiftEventBonus += fireworkBonus;
    this.recomputeEarnings();

    const intensity = Math.min(5, Math.max(1, Math.ceil(chainFactor + this.combo / 4)));
    this.emitAudio({ type: 'firework_avalanche', intensity });
    this.emitFx({ type: 'firework_burst', xNorm: 0.28, yNorm: 0.22, color: '#ffe41e' });
    this.emitFx({ type: 'firework_burst', xNorm: 0.52, yNorm: 0.18, color: '#ff4e88' });
    this.emitFx({ type: 'firework_burst', xNorm: 0.74, yNorm: 0.24, color: '#38e2f2' });
    this.emitFx({ type: 'coin_shower', xNorm: customerXNorm(slotIndex), yNorm: 0.3, count: 20 });
    this.emitFx({
      type: 'multiplier_avalanche',
      xNorm: 0.5,
      yNorm: 0.24,
      base: baseFire,
      factors: [comboFactor, chainFactor],
      total: fireworkBonus,
      tag: '🎆 冰火乘区烟花结算!',
    });

    const triggerCard: RogueCardId =
      this.getCardStacks('flex_express_bag') > 0
        ? 'flex_express_bag'
        : this.getCardStacks('side_burger_empire') >= 3
          ? 'side_burger_empire'
          : 'side_sausage_tycoon';
    this.emitChainLink(triggerCard, 'customer', slotIndex, '#ff4e88', `烟花+¥${fireworkBonus}!`);

    // side_iced_combo Lv.3: +20% ult charge on fireworks!
    if (this.getCardStacks('side_iced_combo') >= 3) {
      this.addUltCharge(20);
    }

    // Retain or cascade stacks
    if (keepStacksRatio !== undefined) {
      this.smokeStacks = Math.ceil(this.smokeStacks * keepStacksRatio);
      this.freshStacks = Math.ceil(this.freshStacks * keepStacksRatio);
    }

    // flex_express_bag Lv.3: secondary free sausage+drink cheer adds +1 smoke & +1 fresh & heals +4s!
    if (this.getCardStacks('flex_express_bag') >= 3) {
      const cap = this.getCardStacks('side_iced_combo') >= 3 ? 10 : 8;
      this.smokeStacks = Math.min(cap, this.smokeStacks + 1);
      this.freshStacks = Math.min(cap, this.freshStacks + 1);
      this.healAllWaitingCustomers(4);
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
          this.boss.progress = Math.min(this.boss.target, this.boss.progress + 3.0);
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
            text: '宿舍团建狂欢! +¥55 进度+3!',
            color: '#38e2f2',
            big: true,
          });
        }
      }
      this.checkBossPhase2Trigger();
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
        const progGain = hasPerfect && hasDrink ? 2.5 : 2.0;
        this.boss.progress = Math.min(this.boss.target, this.boss.progress + progGain);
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
        const baseProg = customer.items.length >= 2 ? 1.5 : 1.0;
        this.boss.progress = Math.min(this.boss.target, this.boss.progress + baseProg);
        this.emitAudio({ type: 'boss_progress' });
      }
      this.checkBossPhase2Trigger();
      this.checkBossVictory();
      return;
    }

    if (this.boss.id === 'rascal_frenzy') {
      const prog = customer.items.length >= 2 ? 1.5 : 1.0;
      this.boss.progress = Math.min(this.boss.target, this.boss.progress + prog);
      this.emitAudio({ type: 'boss_progress' });
      this.checkBossPhase2Trigger();
      this.checkBossVictory();
    }
  }

  private checkBossPhase2Trigger(): void {
    if (!this.boss || this.boss.defeated || this.boss.phase !== 1) return;
    if (this.boss.progress >= Math.ceil(this.boss.target * 0.5)) {
      this.enterBossPhase2();
    }
  }

  private enterBossPhase2(): void {
    if (!this.boss || this.boss.defeated || this.boss.phase === 2) return;
    this.boss.phase = 2;
    this.boss.phase2BannerTimer = 3.0;
    this.shakeTimer = Math.max(this.shakeTimer, 0.35);
    this.shakeIntensity = Math.max(this.shakeIntensity, 6);
    this.emitAudio({ type: 'boss_phase2' });
    this.triggerBulletTime(
      '⚡ Boss 二阶段狂暴!',
      this.boss.phase2Title,
      BOSS_DEFINITIONS[this.boss.id].color,
    );

    if (this.boss.id === 'college_horde') {
      this.boss.phase2Timer = 20.0;
      this.nextSpawnTimer = Math.min(this.nextSpawnTimer, 0.25);
    } else if (this.boss.id === 'overtime_workers') {
      this.boss.phase2Timer = 16.0;
    } else if (this.boss.id === 'rascal_frenzy') {
      this.boss.phase2Timer = 25.0;
      this.rascalSpawnTimer = 9.0;
      this.spawnDualRascalWave();
    }
  }

  private checkBossVictory(): void {
    if (!this.boss || this.boss.defeated) return;
    if (this.boss.progress < this.boss.target) return;

    this.boss.progress = this.boss.target;
    this.boss.defeated = true;
    this.boss.phase2Timer = 0;
    this.rascals[0].active = false;
    this.rascals[1].active = false;
    this.shiftEventBonus += 60;
    this.recomputeEarnings();

    this.emitAudio({ type: 'boss_clear' });
    this.triggerBulletTime('🏆 Boss 击破!!', `${this.boss.name} 彻底败退!`, '#ffe41e');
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
    const rawShift =
      this.shiftGrossIncome +
      this.shiftTipIncome +
      this.shiftEventBonus +
      this.shiftContractBonus -
      this.wastePenalty;
    this.shiftEarnings = Number.isFinite(rawShift)
      ? Math.min(ECONOMY_CAPS.maxMoneyCap, Math.max(0, Math.round(rawShift)))
      : ECONOMY_CAPS.maxMoneyCap;
    const rawMoney = this.moneyAtShiftStart + this.shiftEarnings;
    this.save.money = Number.isFinite(rawMoney)
      ? Math.min(ECONOMY_CAPS.maxMoneyCap, Math.max(0, Math.round(rawMoney)))
      : ECONOMY_CAPS.maxMoneyCap;
  }

  // ==================== Events, Pigeon Recruitment & Rascal ====================

  private planShiftEvents(): ScheduledEvent[] {
    const hasAutomation =
      this.save.upgrades.auto_fryer_arm >= 1 ||
      this.save.upgrades.smart_conveyor >= 1 ||
      this.save.upgrades.helper_king >= 2;

    if (this.activeContract === 'pigeon_revenge') {
      return [
        { triggerAtElapsed: this.shiftDuration * 0.22, eventId: 'pigeon_thief', fired: false },
        { triggerAtElapsed: this.shiftDuration * 0.52, eventId: 'pigeon_thief', fired: false },
        { triggerAtElapsed: this.shiftDuration * 0.78, eventId: 'pigeon_thief', fired: false },
      ];
    }

    if (this.activeContract === 'storm_flicker') {
      return [
        {
          triggerAtElapsed: this.shiftDuration * 0.28,
          eventId: hasAutomation ? 'circuit_overload' : 'power_flicker',
          fired: false,
        },
        { triggerAtElapsed: this.shiftDuration * 0.65, eventId: 'power_flicker', fired: false },
      ];
    }

    if (this.activeContract === 'vlogger_night' && this.day >= 3) {
      return [
        { triggerAtElapsed: this.shiftDuration * 0.28, eventId: 'vlogger_spotlight', fired: false },
        { triggerAtElapsed: this.shiftDuration * 0.62, eventId: 'inspection_audit', fired: false },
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
      second = this.heat >= 1 && this.rng() < 0.45 ? 'inspection_audit' : 'delivery_rush';
    } else if (this.boss !== null) {
      const pool: RandomEventId[] = ['pigeon_thief', 'night_rain', 'patrol_uncle'];
      if (hasAutomation && this.day >= 5) {
        pool.push('circuit_overload');
      }
      if (this.heat >= 1) {
        pool.push('inspection_audit');
      }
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
      if (this.day >= 3) {
        all.push('inspection_audit');
        if (this.heat >= 1) {
          all.push('inspection_audit');
        }
      }
      if (hasAutomation && this.day >= 5) {
        all.push('circuit_overload', 'circuit_overload');
      }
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
        const hasRecruit = this.getCardStacks('side_pigeon_bounty') > 0;
        this.activeEvent = {
          id: 'pigeon_thief',
          name: hasRecruit ? '野生肥鸽来袭(可收编!)' : '肥鸽子偷袭!',
          subtitle: hasRecruit
            ? `点它或按 [Space] 直接收编为打工鸽! +¥${previewBounty}`
            : `快点柜台肥鸽子或按 [Space] 轰走它! 护食奖 +¥${previewBounty}`,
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

      case 'circuit_overload': {
        this.circuitBreaker = {
          active: true,
          remaining: 8.0,
          duration: 8.0,
          clicksDone: 0,
          clicksNeeded: 4,
          flashTimer: 0.35,
        };
        this.powerDim = 0.62;
        this.activeEvent = {
          id: 'circuit_overload',
          name: '⚡ 电路过载跳闸!',
          subtitle: '自动化全部停摆! 狂点电闸或按 [V] 抢修 4 次 (+¥45)!',
          remaining: 8.0,
          duration: 8.0,
          bannerTimer: 3.0,
        };
        this.shakeTimer = Math.max(this.shakeTimer, 0.25);
        this.shakeIntensity = Math.max(this.shakeIntensity, 5);
        this.emitAudio({ type: 'breaker_trip' });
        break;
      }

      case 'inspection_audit': {
        this.inspection = {
          active: true,
          remaining: 15.0,
          duration: 15.0,
          strikes: 0,
          maxStrikes: 2,
          fineTotal: 0,
        };
        this.activeEvent = {
          id: 'inspection_audit',
          name: '🕵️ 深夜食安突击考!',
          subtitle: '15秒内零炸糊、零流失顾客 → 模范夜摊 +¥95 +10口碑!',
          remaining: 15.0,
          duration: 15.0,
          bannerTimer: 3.2,
        };
        this.emitAudio({ type: 'inspection_start' });
        break;
      }
    }
  }

  private computePigeonBounty(source: 'player' | 'helper' | 'chaos_tamer'): number {
    const hasBountyCard = this.getCardStacks('side_pigeon_bounty') > 0;
    const isRevengeContract = this.activeContract === 'pigeon_revenge';
    const chaosLv = this.getCardStacks('side_chaos_tamer');
    let bounty = PIGEON_SHOO_BONUS;
    if (hasBountyCard && isRevengeContract) {
      bounty = 65;
    } else if (hasBountyCard) {
      bounty = 45;
    } else if (isRevengeContract) {
      bounty = 42;
    }
    if (source === 'chaos_tamer') {
      bounty = Math.max(bounty, chaosLv >= 2 ? 72 : 42);
    }
    return bounty;
  }

  private recruitWorkerPigeon(): void {
    if (this.pigeonKingTier <= 0) {
      this.pigeonWorkers = Math.min(3, this.pigeonWorkers + 1);
      if (this.pigeonWorkers >= 3) {
        this.pigeonKingTier = 1;
        this.unlockAchievement('pigeon_king');
        this.pigeonLastActionText = '👑 3鸽合体·金冠鸽王驾到!';
        this.pigeonActionFlashTimer = 2.6;
        this.emitAudio({ type: 'pigeon_recruit', evolvedKing: true });
        this.emitFx({ type: 'coin_shower', xNorm: 0.5, yNorm: 0.25, count: 22 });
        this.emitFx({ type: 'firework_burst', xNorm: 0.5, yNorm: 0.2, color: '#ffe41e' });
        this.emitFx({
          type: 'floating_text',
          xNorm: 0.5,
          yNorm: 0.22,
          text: '👑 3鸽合体! 金冠鸽王进化成功!!',
          color: '#ffe41e',
          big: true,
        });
        this.emitChainLink('side_pigeon_bounty', 'pigeon', 0, '#ffe41e', '金冠鸽王!');
      } else {
        this.pigeonLastActionText = `🕊️ 收编打工鸽 (${this.pigeonWorkers}/3)!`;
        this.pigeonActionFlashTimer = 1.8;
        this.emitAudio({ type: 'pigeon_recruit', evolvedKing: false });
        this.emitFx({
          type: 'floating_text',
          xNorm: this.pigeon.xNorm,
          yNorm: Math.max(0.2, this.pigeon.yNorm - 0.08),
          text: this.pigeonLastActionText,
          color: '#7ef29d',
          big: true,
        });
        this.emitChainLink(
          'side_pigeon_bounty',
          'pigeon',
          0,
          '#7ef29d',
          `打工鸽 ${this.pigeonWorkers}/3`,
        );
      }
    } else {
      this.pigeonKingTier += 1;
      this.pigeonWorkers = 3;
      this.pigeonLastActionText = `👑 金冠鸽王升阶 T${this.pigeonKingTier}!`;
      this.pigeonActionFlashTimer = 2.2;
      this.emitAudio({ type: 'pigeon_recruit', evolvedKing: true });
      this.emitFx({ type: 'coin_shower', xNorm: 0.5, yNorm: 0.26, count: 14 });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.5,
        yNorm: 0.24,
        text: `👑 金冠鸽王升阶 Tier ${this.pigeonKingTier}!`,
        color: '#ffe41e',
        big: true,
      });
      this.emitChainLink(
        'side_pigeon_bounty',
        'pigeon',
        0,
        '#ffe41e',
        `鸽王T${this.pigeonKingTier}`,
      );
    }
  }

  private shooPigeonInternal(source: 'player' | 'helper' | 'chaos_tamer'): void {
    this.pigeon.phase = 'shooed';
    this.pigeonExitTimer = 0;

    const bounty = this.computePigeonBounty(source);
    this.shiftEventBonus += bounty;
    this.recomputeEarnings();
    this.save.totalPigeonsShooed += 1;
    this.unlockAchievement('pigeon_guard');

    const bountyLv = this.getCardStacks('side_pigeon_bounty');
    const turboLv = this.getCardStacks('side_king_turbo');
    const chaosLv = this.getCardStacks('side_chaos_tamer');

    // Recruit into Worker Pigeon squad -> evolves at 3 into Golden Crown Pigeon King!
    const shouldRecruit =
      bountyLv > 0 || source === 'chaos_tamer' || (source === 'helper' && turboLv > 0);
    if (shouldRecruit) {
      this.recruitWorkerPigeon();
    }

    // side_pigeon_bounty: +2 combo + free perfect nuggets on tray (via Takeout Overflow if full!)
    if (bountyLv > 0) {
      this.combo += 2;
      if (this.combo > this.maxCombo) {
        this.maxCombo = this.combo;
      }
      if (this.combo >= 5) this.unlockAchievement('combo_5');
      if (this.combo >= 10) this.unlockAchievement('combo_10');
      const autoS =
        this.save.upgrades.auto_seasoner >= 2 || this.getCardStacks('spice_double_dust') >= 2
          ? this.findAutoSeasoningFor('nuggets')
          : null;
      this.pushPlatingItemWithOverflow({
        id: this.nextPlatedId++,
        food: 'nuggets',
        quality: 'perfect',
        seasoning: autoS,
        bonusFree: true,
        popAnim: 1,
      });
    }

    this.emitAudio({ type: 'pigeon_shoo' });
    this.emitFx({ type: 'feathers', xNorm: this.pigeon.xNorm, yNorm: this.pigeon.yNorm });
    this.emitFx({
      type: 'floating_text',
      xNorm: this.pigeon.xNorm,
      yNorm: this.pigeon.yNorm - 0.05,
      text:
        source === 'chaos_tamer'
          ? `克星哨收编肥鸽! +¥${bounty}`
          : source === 'helper'
            ? `鸡王出手收编! +¥${bounty}`
            : bountyLv > 0
              ? `收编打工鸽! +¥${bounty}`
              : `成功防鸽! +¥${bounty}`,
      color: '#ffe41e',
      big: true,
    });

    if (source === 'helper') {
      this.helperAnimTimer = 2.2;
      this.helperSpeech = '鸡王出击! 肥鸽子休想抢鸡排!';
      this.emitFx({ type: 'helper_action', text: '鸡王自动拦截肥鸽子!' });
      this.triggerKingTurboDrop(this.pigeon.xNorm, this.pigeon.yNorm);
    }

    if (source === 'chaos_tamer') {
      this.healAllWaitingCustomersPercent(chaosLv >= 2 ? 0.35 : 0.25);
      this.emitAudio({ type: 'heal_chime' });
      this.emitFx({ type: 'heal_wave', xNorm: 0.5, yNorm: 0.42 });
      this.emitChainLink('side_chaos_tamer', 'pigeon', 0, '#ff4e88', '克星收编!');
      if (chaosLv >= 3) {
        this.shiftEventBonus += 40;
        this.recomputeEarnings();
        this.addUltCharge(25);
        this.emitFx({ type: 'coin_shower', xNorm: 0.5, yNorm: 0.34, count: 16 });
      }
      if (this.boss && !this.boss.defeated) {
        this.boss.progress = Math.min(this.boss.target, this.boss.progress + 1.5);
        this.emitAudio({ type: 'boss_progress' });
        this.checkBossPhase2Trigger();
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
      this.rascals[0] = {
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
      this.rascals[0] = {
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
    this.rascals[1] = createInactiveRascal();
    this.rascalExitTimers = [0, 0];
    this.helperInterceptedThisWave = false;
    this.emitAudio({ type: 'rascal_swap' });
  }

  private spawnDualRascalWave(): void {
    const activeFryers = this.fryers.filter(
      (f) => f.unlocked && f.food !== null && f.quality !== 'burnt',
    );
    const unlockedFryers = this.fryers.filter((f) => f.unlocked);
    const targetFryer =
      activeFryers.length > 0
        ? this.pickRandom(activeFryers)
        : unlockedFryers[0] ?? this.fryers[0];
    const targetFryerId = targetFryer ? targetFryer.id : 0;

    // Rascal 0 attacks Flour Bowl; Rascal 1 attacks Fryer (blocking auto_fryer_arm!)
    this.rascals[0] = {
      active: true,
      phase: 'incoming',
      targetStation: 'flour',
      targetFryerIndex: -1,
      timer: 0,
      maxTime: RASCAL_MISCHIEF_TIME,
      xNorm: 0.16,
      yNorm: 0.72,
      taunt: '嘻嘻！我拍翻你裹粉盆！',
    };
    this.rascals[1] = {
      active: true,
      phase: 'incoming',
      targetStation: 'fryer',
      targetFryerIndex: targetFryerId,
      timer: 0,
      maxTime: RASCAL_MISCHIEF_TIME,
      xNorm: fryerXNorm(targetFryerId),
      yNorm: 0.62,
      taunt: '嘻嘻！锁死你机械臂油锅！',
    };
    this.rascalExitTimers = [0, 0];
    this.helperInterceptedThisWave = false;
    this.emitAudio({ type: 'rascal_swap' });
  }

  private flickRascalInternal(
    index: 0 | 1,
    source: 'player' | 'helper' | 'chaos_tamer',
  ): void {
    const r = this.rascals[index];
    r.phase = 'flicked';
    this.rascalExitTimers[index] = 0;

    const chaosLv = this.getCardStacks('side_chaos_tamer');
    const reward = source === 'chaos_tamer' ? (chaosLv >= 2 ? 72 : 42) : 25;
    this.shiftEventBonus += reward;
    this.recomputeEarnings();

    this.emitAudio({ type: 'rascal_flick' });
    this.emitFx({ type: 'rascal_bonk', xNorm: r.xNorm, yNorm: r.yNorm });
    this.emitFx({
      type: 'floating_text',
      xNorm: r.xNorm,
      yNorm: r.yNorm - 0.06,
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
      this.triggerKingTurboDrop(r.xNorm, r.yNorm);
    }

    if (this.boss) {
      this.boss.mischiefCleared += 1;
      if (!this.boss.defeated) {
        const progGain = source === 'chaos_tamer' ? 3.5 : 2.0;
        this.boss.progress = Math.min(this.boss.target, this.boss.progress + progGain);
        this.emitAudio({ type: 'boss_progress' });
        this.checkBossPhase2Trigger();
        this.checkBossVictory();
      }
    }

    if (source === 'chaos_tamer') {
      this.recruitWorkerPigeon();
      this.healAllWaitingCustomersPercent(chaosLv >= 2 ? 0.35 : 0.25);
      this.emitAudio({ type: 'heal_chime' });
      this.emitFx({ type: 'heal_wave', xNorm: 0.5, yNorm: 0.42 });
      this.emitChainLink('side_chaos_tamer', 'counter', 0, '#ff4e88', '克星秒拦!');
      if (chaosLv >= 3) {
        this.shiftEventBonus += 40;
        this.recomputeEarnings();
        this.addUltCharge(25);
        this.emitFx({ type: 'coin_shower', xNorm: 0.5, yNorm: 0.34, count: 16 });
      }
    }
  }

  private triggerKingTurboDrop(xNorm: number, yNorm: number): void {
    const turboLv = this.getCardStacks('side_king_turbo');
    if (turboLv <= 0) return;
    this.shiftEventBonus += 26;
    if (turboLv >= 2) {
      this.kingRainExtraBonus = Math.min(120, this.kingRainExtraBonus + 12);
    }
    this.recomputeEarnings();
    this.emitFx({ type: 'coin_shower', xNorm, yNorm, count: 6 });
    this.emitFx({
      type: 'floating_text',
      xNorm,
      yNorm: Math.max(0.2, yNorm - 0.08),
      text: turboLv >= 2 ? '鸡王打工赏 +¥26 (雨+12)!' : '鸡王打工赏 +¥26!',
      color: '#ffe41e',
    });
    this.emitChainLink('side_king_turbo', 'pigeon', 0, '#ffe41e', '鸡王招鸽!');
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
        this.activeContract === 'boss_overdrive' ||
        this.getCardStacks('flex_rain_gold') >= 2,
    );

    const order = opts?.isPatrolUncle
      ? this.generatePatrolOrder()
      : this.generateOrderForArchetype(archetypeId);

    // Apply lingering spice_contagion flavor to newly spawned customer!
    let isContagionOrder = false;
    let initialHooked = 0;
    if (this.contagionFlavor !== null) {
      const friedReq = order.items.find((it) => FOODS[it.food].needsSeasoning);
      if (friedReq) {
        friedReq.seasoning = this.contagionFlavor;
        this.contagionFlavor = null;
        isContagionOrder = true;
        initialHooked += 1;
      }
    }
    // curse_spicy_tyrant Lv.2+: devil_chili orders arrive with +1 hooked stack!
    if (
      this.getCardStacks('curse_spicy_tyrant') >= 2 &&
      order.items.some((it) => it.seasoning === 'devil_chili')
    ) {
      initialHooked += 1;
    }
    initialHooked = Math.min(MAX_HOOKED_STACKS, initialHooked);

    const neonLv = Math.max(0, Math.min(3, this.save.upgrades.neon_sign));
    const heatDef = HEAT_LEVELS[this.heat] ?? HEAT_LEVELS[0];
    let patienceScale =
      NEON_PATIENCE_MULT[neonLv] *
      (this.difficulty === 'hard' ? 0.88 : 1.0) *
      heatDef.patienceMult;

    const glassLv = this.getCardStacks('curse_glass_patience');
    if (glassLv > 0) {
      patienceScale *= glassLv >= 2 ? 0.72 : 0.76;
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
      hookedStacks: initialHooked > 0 ? initialHooked : undefined,
      aromaFlashTimer: initialHooked > 0 ? 1.0 : 0,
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

    // v4 Instant Stock Re-Match on Customer Arrival!
    if (this.save.upgrades.auto_seasoner >= 2 || this.getCardStacks('spice_double_dust') >= 2) {
      this.autoSeasonPlatingForCustomers();
    }
    this.refreshPlatingMatchedFlags();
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

  private getBoostedFoodPrice(food: FoodKind): number {
    let price = FOODS[food].price;
    if (food === 'cutlet') {
      price += 6 * (this.priceBoosts.cutlet_price ?? 0);
    } else if (food === 'drumstick' || food === 'nuggets') {
      price += 5 * (this.priceBoosts.fry_sides_price ?? 0);
    } else if (food === 'burger') {
      price += 8 * (this.priceBoosts.burger_price ?? 0);
    } else if (food === 'sausage' || food === 'plum_juice' || food === 'lemon_tea') {
      price += 4 * (this.priceBoosts.sides_drinks_price ?? 0);
    }
    return price;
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
        baseReward: this.getBoostedFoodPrice('sausage'),
      };
    }
    const seasoning: SeasoningKind = this.rng() < 0.5 ? 'salt_pepper' : 'cumin';
    return {
      items: [{ food: 'cutlet', seasoning, fulfilled: false }],
      orderName: FOODS.cutlet.shortName,
      isHiddenCombo: false,
      baseReward: this.getBoostedFoodPrice('cutlet'),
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
      const baseReward = items.reduce((acc, it) => acc + this.getBoostedFoodPrice(it.food), 0);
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
      const sumPrice = items.reduce((acc, it) => acc + this.getBoostedFoodPrice(it.food), 0);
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
      const isBoss1Phase2 =
        this.boss?.id === 'college_horde' &&
        !this.boss.defeated &&
        this.boss.phase === 2 &&
        this.boss.phase2Timer > 0;
      multiChance = isBoss1Phase2 ? 1.0 : Math.max(multiChance, 0.78);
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

    const baseReward = items.reduce((acc, it) => acc + this.getBoostedFoodPrice(it.food), 0);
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

  // ==================== Draft, Shop Market & Contract Generation ====================

  private ensureShopMarket(): ShopMarketState {
    if (!this.shopMarket) {
      this.shopMarket = this.generateShopMarket();
    }
    return this.shopMarket;
  }

  private generateShopMarket(): ShopMarketState {
    const baseReroll = this.getCardStacks('curse_greed_bell') >= 2 ? 15 : 30;
    return {
      cardOffers: this.rollShopCardOffers(),
      rerollCount: 0,
      rerollCost: baseReroll,
      boughtTacticals: [],
    };
  }

  private rollShopCardOffers(excludePrevious?: RogueCardId[]): ShopCardOffer[] {
    const eligible = ROGUE_CARDS.filter((card) => {
      const curStacks = this.cards[card.id] ?? 0;
      if (curStacks >= card.maxStacks) return false;
      if (card.bossUnlock && !this.save.meta.unlockedLegendaries.includes(card.id)) {
        return false;
      }
      return true;
    });

    if (eligible.length === 0) return [];

    const preferredPool = excludePrevious
      ? eligible.filter((c) => !excludePrevious.includes(c.id))
      : eligible;
    const pool = preferredPool.length >= 4 ? [...preferredPool] : [...eligible];

    const offers: ShopCardOffer[] = [];
    while (offers.length < 4 && pool.length > 0) {
      const idx = this.pickWeightedCardIndex(pool, true);
      const [chosen] = pool.splice(idx, 1);
      offers.push({
        cardId: chosen.id,
        price: chosen.shopPrice,
        sold: false,
      });
    }
    return offers;
  }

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
    this.shopMarket = null;
    this.phase = 'draft';
    this.activeEvent = null;
    this.powerDim = 0;
    this.oilHeat = 0;
    this.oilLockTimer = 0;
    this.circuitBreaker = createInactiveCircuitBreaker();
    this.inspection = createInactiveInspection();
    this.bulletTime = createInactiveBulletTime();
    this.pigeon.active = false;
    this.rascals[0].active = false;
    this.rascals[1].active = false;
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
      const idx = this.pickWeightedCardIndex(pool, false);
      const [chosen] = pool.splice(idx, 1);
      picked.push(chosen.id);
    }

    return picked;
  }

  private pickWeightedCardIndex(pool: RogueCardDef[], favorStarUps: boolean): number {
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
    const deckFull = this.getUsedCardSlots() >= MAX_CORE_CARD_SLOTS;

    const weights = pool.map((card) => {
      let base: number;
      switch (card.rarity) {
        case 'common':
          base = Math.max(10, baseByAct.common * (1 - totalRareBoost * 0.45));
          break;
        case 'rare':
          base = baseByAct.rare * (1 + totalRareBoost * 1.8);
          break;
        case 'cursed':
          base = baseByAct.cursed * (1 + totalRareBoost * 0.5);
          break;
        case 'legendary':
          base = baseByAct.legendary * (1 + totalRareBoost * 2.4) * overdriveLegendMult;
          break;
      }
      // Favor star-ups for owned Lv.1/Lv.2 cards so Lv.3 Gold Evolutions shine inside the 6-slot deck!
      const ownedLv = this.cards[card.id] ?? 0;
      if (ownedLv > 0 && ownedLv < card.maxStacks) {
        base *= deckFull ? 2.2 : favorStarUps ? 1.55 : 1.3;
      }
      return base;
    });

    const total = weights.reduce((a, b) => a + b, 0);
    let roll = this.rng() * total;
    for (let i = 0; i < pool.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return i;
    }
    return 0;
  }

  private applyOnPickCardEffects(cardId: RogueCardId, newLevel: number): void {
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
      case 'side_pigeon_bounty':
        if (newLevel >= 3) {
          this.pigeonWorkers = 3;
          this.pigeonKingTier = Math.max(1, this.pigeonKingTier);
          this.unlockAchievement('pigeon_king');
        } else if (newLevel >= 2) {
          this.pigeonWorkers = Math.max(1, this.pigeonWorkers);
        }
        break;
      case 'curse_greed_bell': {
        const cashGrant = newLevel >= 3 ? 260 : newLevel === 2 ? 160 : 110;
        this.save.money = Math.min(ECONOMY_CAPS.maxMoneyCap, this.save.money + cashGrant);
        this.moneyAtShiftStart = this.save.money;
        this.runTotalEarned = Math.min(ECONOMY_CAPS.maxMoneyCap, this.runTotalEarned + cashGrant);
        if (newLevel >= 2 && this.shopMarket) {
          this.shopMarket.rerollCost = Math.max(15, Math.floor(this.shopMarket.rerollCost / 2));
        }
        break;
      }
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

  // ==================== Matching, Smart Helpers & Chain Links ====================

  private emitChainLink(
    cardId: RogueCardId,
    targetKind: 'fryer' | 'customer' | 'counter' | 'pigeon',
    targetIndex: number,
    color: string,
    label?: string,
  ): void {
    this.cardGlowTimers[cardId] = 0.85;
    this.chainTriggerCount += 1;
    this.chainStepCounter += 1;
    this.chainStepDecayTimer = 2.6;
    this.addUltCharge(6);
    this.emitFx({
      type: 'chain_link',
      cardId,
      targetKind,
      targetIndex,
      color,
      label,
    });
    this.emitAudio({ type: 'chain_trigger', step: this.chainStepCounter });
  }

  private addUltCharge(amount: number): void {
    if (amount <= 0) return;
    if (this.ultActiveTimer > 0) return;
    let mult = 1.0;
    if (this.getCardStacks('flex_rain_gold') >= 3) {
      mult *= 1.4;
    }
    if (this.getCardStacks('spice_king_formula') >= 3) {
      mult *= 2.0;
    }
    const prev = this.ultCharge;
    this.ultCharge = Math.min(100, Math.round((this.ultCharge + amount * mult) * 10) / 10);
    if (prev < 100 && this.ultCharge >= 100 && !this.ultReadyAnnounced) {
      this.ultReadyAnnounced = true;
      this.emitAudio({ type: 'ult_ready' });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.5,
        yNorm: 0.18,
        text: '⚡ 鸡王黄金时刻就绪! 按 [X] 爆发!',
        color: '#ffe41e',
        big: true,
      });
    }
  }

  private buildChainRuntimeState(): ChainRuntimeState {
    let totalHookedOnField = 0;
    for (const c of this.customers) {
      if (c && !c.leaving && !c.satisfied && c.hookedStacks) {
        totalHookedOnField += c.hookedStacks;
      }
    }

    const ownedCards: Array<{
      id: RogueCardId;
      level: number;
      glowTimer: number;
      rolePrio: number;
      orderIdx: number;
    }> = [];

    for (let i = 0; i < ROGUE_CARDS.length; i++) {
      const def = ROGUE_CARDS[i];
      const level = this.cards[def.id] ?? 0;
      if (level <= 0) continue;
      ownedCards.push({
        id: def.id,
        level,
        glowTimer: this.cardGlowTimers[def.id] ?? 0,
        rolePrio: CARD_ROLE_PRIORITY[def.chainRole],
        orderIdx: i,
      });
    }

    ownedCards.sort((a, b) => {
      if (b.level !== a.level) return b.level - a.level;
      if (a.rolePrio !== b.rolePrio) return a.rolePrio - b.rolePrio;
      return a.orderIdx - b.orderIdx;
    });

    return {
      oilChainMult: this.oilChainMult,
      oilChainTimer: this.oilChainTimer,
      smokeStacks: this.smokeStacks,
      freshStacks: this.freshStacks,
      totalHookedOnField,
      chainTriggerCount: this.chainTriggerCount,
      barCards: ownedCards.slice(0, 6).map((c) => ({
        id: c.id,
        level: c.level,
        glowTimer: c.glowTimer,
      })),
    };
  }

  private buildPigeonSquadState(): PigeonSquadState {
    return {
      workers: this.pigeonWorkers,
      kingEvolved: this.pigeonKingTier > 0,
      kingTier: this.pigeonKingTier,
      workProgress: this.pigeonWorkProgress,
      lastActionText: this.pigeonLastActionText,
      actionFlashTimer: this.pigeonActionFlashTimer,
    };
  }

  private cloneShopMarket(market: ShopMarketState | null): ShopMarketState | null {
    if (!market) return null;
    return {
      cardOffers: market.cardOffers.map((o) => ({ ...o })),
      rerollCount: market.rerollCount,
      rerollCost: market.rerollCost,
      boughtTacticals: [...market.boughtTacticals],
    };
  }

  private dropFoodIntoFryer(
    slot: FryerSlot,
    food: FriedFoodKind,
    opts: { consumeFlour: boolean; initialProgress: number; silent: boolean },
  ): void {
    if (this.oilLockTimer > 0) return;
    const foodDef = FOODS[food];
    if (opts.consumeFlour) {
      this.flourStock = Math.max(0, this.flourStock - 1);
    }
    const initProg = Math.max(0, Math.min(0.5, opts.initialProgress));
    slot.food = food;
    slot.progress = initProg;
    slot.elapsed = foodDef.fryDuration * initProg;
    slot.duration = foodDef.fryDuration;
    slot.quality = this.classifyFryQuality(slot.progress, this.getFryWindow());
    slot.dropAnim = 1;
    slot.chainFlash = 0;
    this.fryerPerfectPauseTimers[slot.id] = 1.5;

    if (!opts.silent) {
      if (opts.consumeFlour) {
        this.emitAudio({ type: 'flour_puff' });
        this.emitFx({ type: 'flour_puff', xNorm: 0.14, yNorm: 0.76 });
      }
      this.emitAudio({ type: 'oil_drop' });
      this.emitFx({ type: 'oil_splash', fryerIndex: slot.id });
    }
  }

  private getWaitingCustomersSortedByUrgency(): CustomerEntity[] {
    return this.customers
      .filter((c): c is CustomerEntity => c !== null && !c.leaving && !c.satisfied)
      .sort((a, b) => a.patience - b.patience);
  }

  private pickConveyorDeficitFood(): FriedFoodKind | null {
    const waiting = this.getWaitingCustomersSortedByUrgency();
    if (waiting.length === 0) return null;

    const canDrumNug = this.save.upgrades.unlock_drumstick_nuggets >= 1;
    const hasBurgerEmp = this.getCardStacks('side_burger_empire') > 0;
    const demand: Record<FriedFoodKind, number> = { cutlet: 0, drumstick: 0, nuggets: 0 };
    const supply: Record<FriedFoodKind, number> = { cutlet: 0, drumstick: 0, nuggets: 0 };
    let platedBurgers = 0;

    for (const p of this.plating) {
      if (p.food === 'burger') {
        platedBurgers += 1;
      } else {
        supply[p.food] += 1;
      }
    }
    for (const f of this.fryers) {
      if (f.unlocked && f.food !== null && f.quality !== 'burnt') {
        supply[f.food] += 1;
      }
    }

    let remainingBurgerDemand = 0;
    const priorityOrder: FriedFoodKind[] = [];

    for (const c of waiting) {
      for (const req of c.items) {
        if (req.fulfilled) continue;
        if (req.food === 'cutlet') {
          demand.cutlet += 1;
          if (!priorityOrder.includes('cutlet')) priorityOrder.push('cutlet');
        } else if (req.food === 'drumstick' && canDrumNug) {
          demand.drumstick += 1;
          if (!priorityOrder.includes('drumstick')) priorityOrder.push('drumstick');
        } else if (req.food === 'nuggets' && canDrumNug) {
          demand.nuggets += 1;
          if (!priorityOrder.includes('nuggets')) priorityOrder.push('nuggets');
        } else if (req.food === 'burger') {
          remainingBurgerDemand += 1;
        }
      }
    }

    // Cancel burger demand with plated burgers, then surplus fried bases, then request deficit cutlet/drumstick
    remainingBurgerDemand = Math.max(0, remainingBurgerDemand - platedBurgers);
    if (remainingBurgerDemand > 0) {
      const cutletSurplus = Math.max(0, supply.cutlet - demand.cutlet);
      const usedCutlet = Math.min(remainingBurgerDemand, cutletSurplus);
      demand.cutlet += usedCutlet;
      remainingBurgerDemand -= usedCutlet;
    }
    if (remainingBurgerDemand > 0 && canDrumNug) {
      const drumSurplus = Math.max(0, supply.drumstick - demand.drumstick);
      const usedDrum = Math.min(remainingBurgerDemand, drumSurplus);
      demand.drumstick += usedDrum;
      remainingBurgerDemand -= usedDrum;
    }
    if (remainingBurgerDemand > 0 && hasBurgerEmp) {
      const nugSurplus = Math.max(0, supply.nuggets - demand.nuggets);
      const usedNug = Math.min(remainingBurgerDemand, nugSurplus);
      demand.nuggets += usedNug;
      remainingBurgerDemand -= usedNug;
    }
    if (remainingBurgerDemand > 0) {
      const burgerBase: FriedFoodKind = canDrumNug ? 'drumstick' : 'cutlet';
      demand[burgerBase] += remainingBurgerDemand;
      if (!priorityOrder.includes(burgerBase)) priorityOrder.push(burgerBase);
    }

    for (const kind of priorityOrder) {
      if (demand[kind] - supply[kind] > 0) {
        return kind;
      }
    }
    for (const kind of ['cutlet', 'drumstick', 'nuggets'] as const) {
      if (kind !== 'cutlet' && !canDrumNug) continue;
      if (demand[kind] - supply[kind] > 0) {
        return kind;
      }
    }
    return null;
  }

  private pickNeededFriedForCustomers(): FriedFoodKind | null {
    return this.pickConveyorDeficitFood();
  }

  private autoSeasonPlatingForCustomers(): boolean {
    let seasonedAny = false;
    const waiting = this.getWaitingCustomersSortedByUrgency();
    if (waiting.length === 0) return false;

    for (let pIdx = 0; pIdx < this.plating.length; pIdx++) {
      const item = this.plating[pIdx];
      if (!FOODS[item.food].needsSeasoning || item.seasoning !== null) continue;

      let chosenSeasoning: SeasoningKind | null = null;
      for (const c of waiting) {
        const req = c.items.find(
          (it) => !it.fulfilled && it.food === item.food && it.seasoning !== null,
        );
        if (req && req.seasoning) {
          const alreadyHas = this.plating.some(
            (p) => p.food === item.food && p.seasoning === req.seasoning,
          );
          if (!alreadyHas) {
            chosenSeasoning = req.seasoning;
            break;
          }
          if (chosenSeasoning === null) {
            chosenSeasoning = req.seasoning;
          }
        }
      }

      if (chosenSeasoning) {
        this.selectedPlatingIndex = pIdx;
        if (this.applySeasoning(chosenSeasoning)) {
          seasonedAny = true;
        }
      }
    }
    return seasonedAny;
  }

  private findServeMatches(customer: CustomerEntity): ServeMatch[] {
    const matches: ServeMatch[] = [];
    const usedPlating = new Set<number>();
    const hasKingFormula = this.getCardStacks('spice_king_formula') > 0;
    const hasBurgerEmpire = this.getCardStacks('side_burger_empire') > 0;
    const canAutoBurger = this.save.upgrades.unlock_burger >= 1 || hasBurgerEmpire;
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
      let isAutoBurger = false;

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

      // v3 Auto-Burger: if customer needs 'burger' and no assembled burger on tray,
      // automatically press a plated crispy cutlet/drumstick (or nuggets with side_burger_empire)!
      if (bestIdx < 0 && req.food === 'burger' && canAutoBurger) {
        let bestBurgerBaseScore = -1;
        for (let pIdx = 0; pIdx < this.plating.length; pIdx++) {
          if (usedPlating.has(pIdx)) continue;
          const item = this.plating[pIdx];
          const eligibleBase =
            item.food === 'cutlet' ||
            item.food === 'drumstick' ||
            (hasBurgerEmpire && item.food === 'nuggets');
          if (!eligibleBase) continue;
          // Prefer unseasoned crispy chicken first so seasoned items stay available for fried orders
          const score = qualityScore(item.quality) * 2 + (item.seasoning === null ? 1 : 0);
          if (score > bestBurgerBaseScore) {
            bestBurgerBaseScore = score;
            bestIdx = pIdx;
            isAutoBurger = true;
          }
        }
      }

      if (bestIdx >= 0) {
        usedPlating.add(bestIdx);
        matches.push({
          reqIdx,
          source: 'plating',
          platingIndex: bestIdx,
          autoBurger: isAutoBurger || undefined,
        });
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

    if (this.circuitBreaker.active) {
      return `⚡ 电路跳闸停摆！连点电闸或狂按 [V] 抢修 (${this.circuitBreaker.clicksDone}/${this.circuitBreaker.clicksNeeded})!`;
    }

    if (this.oilLockTimer > 0) {
      return '🔥 油温爆表锁锅！立即按 [C] 或点「换油」降火解封 +¥18!';
    }

    if (this.oilHeat >= 75) {
      return '⚠️ 油温进入红区（焦糊×2）！按 [C] 换油降火领护锅奖 +¥18!';
    }

    if (this.ultCharge >= 100 && this.ultActiveTimer <= 0) {
      return '⚡ 鸡王黄金时刻已就绪！按 [X] 或点顶部大招引爆 ×1.8 全自动！';
    }

    const activeRascalCount = this.rascals.filter(
      (r) => r.active && (r.phase === 'incoming' || r.phase === 'mischief'),
    ).length;
    if (activeRascalCount >= 2) {
      return '⚠️ 双倍熊孩子左右夹击！连点或双按 [Space] 弹飞他们!';
    }
    if (activeRascalCount === 1) {
      return '⚠️ 快点捣蛋熊孩子弹走它! [Space] 赏金 +¥25';
    }

    if (this.mode !== 'story' || this.day !== 1) return '';

    if (
      this.pigeon.active &&
      (this.pigeon.phase === 'swooping' || this.pigeon.phase === 'stealing')
    ) {
      return `⚠️ 快点柜台上的肥鸽子或按 [Space] 轰走/收编它! +¥${this.computePigeonBounty('player')}`;
    }

    if (this.serveCount >= 3) {
      return '';
    }

    for (let i = 0; i < this.customers.length; i++) {
      const readiness = this.canServeCustomer(i);
      if (readiness.readyAll || readiness.readyPartial) {
        return '④ 点亮绿框的顾客头像或按 [Space]，一键装袋收钱！';
      }
    }

    const unseasoned = this.plating.find(
      (item) => FOODS[item.food].needsSeasoning && item.seasoning === null,
    );
    if (unseasoned) {
      const wanted = this.findAutoSeasoningFor(unseasoned.food as FriedFoodKind);
      if (wanted) {
        return `③ 点下方【${SEASONINGS[wanted].shortName}】或按 [Space] 自动撒料出餐！`;
      }
      return '③ 点下方粉罐或按 [Space] 撒上顾客要的口味！';
    }

    const activeFryer = this.fryers.find((f) => f.unlocked && f.food !== null);
    if (activeFryer) {
      if (activeFryer.quality === 'burnt') {
        return '⚠️ 炸糊啦！点油锅或按 [Space] 清理重新下锅';
      }
      if (activeFryer.quality === 'perfect' || activeFryer.quality === 'good') {
        return '② 就是现在！点油锅或按 [Space] 咔嚓起锅！';
      }
      return '② 等进度条进金黄区，点油锅或按 [Space] 咔嚓起锅！';
    }

    if (this.flourStock <= 0) {
      return '裹粉用完啦！点【裹粉盆】或直接按 [Q] 自动补粉下锅';
    }

    return '① 点左下【大鸡排】或按 [Q] 智能裹粉下油锅！';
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

    // One-night tactical consumables expire at end of shift
    this.activeTacticals = [];

    // Boss evaluation (Boss 3 allows surviving full shift with hearts > 0 AND >= 50% progress)
    const bossId: BossId | null = this.boss ? this.boss.id : null;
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
        if (contractDef.healHeartOnClear && this.hearts > 0 && this.hearts < this.maxHearts) {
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
    if (netProfit >= 800) this.unlockAchievement('rich_stall');

    // Run-level stats (clamped to maxMoneyCap)
    this.runMaxCombo = Math.max(this.runMaxCombo, this.maxCombo);
    this.runTotalServed += this.serveCount;
    this.runTotalEarned = Math.min(ECONOMY_CAPS.maxMoneyCap, this.runTotalEarned + netProfit);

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
        this.save.endlessBestScore = Math.min(ECONOMY_CAPS.maxMoneyCap, netProfit);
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
      chainTriggers: this.chainTriggerCount,
      takeoutClears: this.takeoutCount,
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
    this.oilHeat = 0;
    this.oilLockTimer = 0;
    this.circuitBreaker = createInactiveCircuitBreaker();
    this.inspection = createInactiveInspection();
    this.bulletTime = createInactiveBulletTime();
    this.pigeon.active = false;
    this.rascals[0].active = false;
    this.rascals[1].active = false;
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
    this.shopMarket = null;
    this.contractOffer = null;
    this.phase = 'run_over';
    this.activeEvent = null;
    this.powerDim = 0;
    this.oilHeat = 0;
    this.oilLockTimer = 0;
    this.circuitBreaker = createInactiveCircuitBreaker();
    this.inspection = createInactiveInspection();
    this.bulletTime = createInactiveBulletTime();
    this.pigeon.active = false;
    this.rascals[0].active = false;
    this.rascals[1].active = false;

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
      return 'Boss 攻势太猛丢了一颗招牌护盾心！赶紧去肉鸽大市场淘神装升金卡，明晚再战！';
    }
    if (rank === 'S') {
      return `今晚连环爆金 ${this.chainTriggerCount} 次，${this.perfectCount}次咔嚓金脆让整条夜市街香翻天！`;
    }
    if (rank === 'A') {
      return '雨夜烟火气正旺，热腾腾的鸡排和笑声把街角点得透亮。';
    }
    if (rank === 'B') {
      return '稳扎稳打收摊点钞，去大市场淘张核心连锁卡冲刺 Boss 夜！';
    }
    return '今晚手忙脚乱交了点学费，擦亮炸篮明晚一定把连锁节奏拉满！';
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
    this.priceBoosts = { ...createDefaultPriceBoosts(), ...(active.priceBoosts ?? {}) };
    this.activeTacticals = [...(active.activeTacticals ?? [])];
    this.pigeonWorkers = active.pigeonWorkers ?? 0;
    this.pigeonKingTier = active.pigeonKingTier ?? 0;
    this.activeContract = active.activeContract;
    this.bossesDefeated = [...active.bossesDefeated];
    this.runMaxCombo = active.runMaxCombo;
    this.runTotalServed = active.runTotalServed;
    this.runTotalEarned = active.runTotalEarned;
    this.runContractEmblems = active.runContractEmblems;
    this.draftState = active.draftState
      ? { ...active.draftState, options: [...active.draftState.options] }
      : null;
    this.shopMarket = this.cloneShopMarket(active.shopMarket ?? null);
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
      priceBoosts: { ...this.priceBoosts },
      activeTacticals: [...this.activeTacticals],
      pigeonWorkers: this.pigeonWorkers,
      pigeonKingTier: this.pigeonKingTier,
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
      shopMarket: this.cloneShopMarket(this.shopMarket),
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
    if (this.getCardStacks('flex_rain_gold') >= 3) return true;
    return (
      this.rainIntensity >= 0.5 ||
      this.activeEvent !== null ||
      this.boss !== null ||
      this.activeContract === 'storm_flicker'
    );
  }

  private computeExtraPigeonInterval(): number {
    const bountyLv = this.getCardStacks('side_pigeon_bounty');
    const hasContract = this.activeContract === 'pigeon_revenge';
    if (bountyLv >= 2) {
      return hasContract ? 6.5 : 8.5;
    }
    if (bountyLv === 1) {
      return hasContract ? 13 : 16;
    }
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
        chainFlash: 0,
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
    slot.chainFlash = 0;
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
        hasPlumPowder: false,
        hasPlumOrCumin: false,
        lastSeasoning: null,
        sausagesServed: 0,
        drinksServed: 0,
        burgersServed: 0,
        hadMidasTray: false,
        platedCountAtServe: 0,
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
