import { formatCNDelta, formatCNMoney, formatMult } from '../config/format';
import {
  BOSS_DEFINITIONS,
  createDefaultPriceBoosts,
  createDefaultUpgrades,
  CUSTOMER_ARCHETYPES,
  ECONOMY_CAPS,
  FOODS,
  getBossForDay,
  getCardSellRefund,
  getClimaxCoinCount,
  getDayConfig,
  getPriceBoostCost as calcPriceBoostCost,
  getSupplyAward,
  HEAT_LEVELS,
  HIDDEN_COMBOS,
  MAX_CLIMAX_COINS,
  MAX_CORE_CARD_SLOTS,
  META_TALENT_MAP,
  NIGHT_CONTRACTS,
  NORMAL_CONTRACT_POOL,
  PIGEON_WORK_SECONDS,
  PRICE_BOOST_MAP,
  ROGUE_CARD_MAP,
  ROGUE_CARDS,
  SEASONING_LIST,
  SEASONINGS,
  SPECTACLE_DEFINITIONS,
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
  FryWindow,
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
  SimSpeed,
  SpectacleKind,
  SpectacleState,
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
const BASE_MAX_HOOKED_STACKS = 8;
const GOLD_MAX_HOOKED_STACKS = 10;
const OVERCLOCK_DURATION = 8.0;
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
const PIGEON_KING_DELIVERY_SEC = 3.0;
const RASCAL_MISCHIEF_TIME = 3.6;
const RASCAL_HELPER_FLICK_TIME = 1.1;
const CHAOS_TAMER_INTERCEPT_TIME = 0.45;
const MAX_SIM_STEP = 0.05;
const MAX_OIL_CHAIN_RECURSION = 6;
const MAX_AROMA_AUTO_CHAINS = 2;

const THERMO_BURN_SLOWDOWN = [1.0, 0.62, 0.42, 0.25] as const;
const THERMO_FRENZY_MULT = [1.0, 1.2, 1.35, 1.5] as const;
const NEON_REVENUE_MULT = [1.0, 1.2, 1.45, 1.8] as const;
const NEON_PATIENCE_MULT = [1.0, 1.18, 1.28, 1.38] as const;
const STARTING_CASH_BONUS = [0, 45, 100, 180] as const;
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

const STARTER_SPECTACLE_MAP: Record<StarterId, SpectacleKind> = {
  classic_flame: 'golden_oil_tower',
  devil_recipe: 'chili_street_takeover',
  lucky_bell: 'hundred_pigeon_raid',
  midnight_gambler: 'aurora_chip_nuke',
};

const STARTER_FALLBACK_CHIP: Record<StarterId, { id: RogueCardId; level: number; multContribution: number }> = {
  classic_flame: { id: 'blaze_overclock', level: 1, multContribution: 1.8 },
  devil_recipe: { id: 'spice_contagion', level: 1, multContribution: 1.8 },
  lucky_bell: { id: 'side_pigeon_bounty', level: 1, multContribution: 1.8 },
  midnight_gambler: { id: 'flex_express_bag', level: 1, multContribution: 1.9 },
};

const GOLDEN_TOWER_MULT_BASE = [2, 3.5, 5, 8, 12, 16, 20, 25, 30] as const;
const GOLDEN_TOWER_MULT_LV3 = [2.5, 5, 8, 12, 17, 23, 29, 35, 42] as const;
const CHILI_TAKEOVER_MULT = [2, 4, 7, 11, 16, 22, 28, 36] as const;
const PIGEON_RAID_MULT = [2, 5, 9, 15, 22, 32] as const;
const AURORA_NUKE_MULT = [2, 6, 14, 26, 38, 50] as const;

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

  // Wave-Queue Mode & Economy (NO hard stopwatch!)
  private queueTotal = 12;
  private queueRemaining = 12;
  private shiftReadyToClose = false;
  private simSpeed: SimSpeed = 1;
  private shiftElapsed = 0;
  private effectiveNightQuota = 120;
  private revenueFireTier: 0 | 1 | 2 | 3 = 0;
  private spectaclesFired = 0;

  private shiftGrossIncome = 0;
  private shiftTipIncome = 0;
  private shiftEventBonus = 0;
  private shiftContractBonus = 0;
  private wastePenalty = 0;
  private shiftEarnings = 0;
  private shiftRepDelta = 0;

  // Combo, Fever, Weather, Ultimate, Spectacle & Chain Runtime State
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
  private spectacle: SpectacleState | null = null;

  // 🔥 Positive Frenzy Overclock Gauge (0..100 -> auto-ignites 8s 超频爆金态! Zero punishment!)
  private frenzyHeat = 0;
  private overclockTimer = 0;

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
  private pigeonWorkTimer = 0;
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
  private nextSpawnTimer = 0.35;
  private customerMetrics = new Map<number, CustomerOrderMetrics>();
  private patrolCustomerIds = new Set<number>();
  private rushRiderIds = new Set<number>();

  // Optional Inspection Audit, Bullet-Time & Zero-Deadlock Takeout runtime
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
    this.effectiveNightQuota = this.dayConfig.nightQuota;
    this.queueTotal = this.dayConfig.waveCount;
    this.queueRemaining = this.dayConfig.waveCount;
    this.initStationsFromUpgrades(false);
  }

  // ==================== Public Queries & v5 Speed/Close Controls ====================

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
      queueRemaining: this.queueRemaining,
      queueActive: this.countActiveCustomers(),
      queueTotal: this.queueTotal,
      shiftReadyToClose: this.shiftReadyToClose,
      simSpeed: this.simSpeed,
      shiftElapsed: Number(this.shiftElapsed.toFixed(2)),
      money: this.save.money,
      runRevenue: Math.min(
        ECONOMY_CAPS.maxMoneyCap,
        this.runTotalEarned + (this.phase === 'playing' || this.phase === 'paused' ? this.shiftEarnings : 0),
      ),
      shiftEarnings: this.shiftEarnings,
      nightQuota: this.getEffectiveNightQuota(),
      revenueFireTier: this.revenueFireTier,
      hearts: this.hearts,
      maxHearts: this.maxHearts,
      reputation: this.save.reputation,
      combo: this.combo,
      maxCombo: this.maxCombo,
      feverTimer: this.feverTimer,
      ultCharge: this.ultCharge,
      autoUltimate: this.save.autoUltimate,
      ultActiveTimer: this.ultActiveTimer,
      activeSpectacleKind: this.getActiveSpectacleKind(),
      spectacle: this.spectacle
        ? {
            ...this.spectacle,
            featuredCards: this.spectacle.featuredCards.map((c) => ({ ...c })),
          }
        : null,
      frenzyHeat: Number(this.frenzyHeat.toFixed(2)),
      overclockTimer: Number(this.overclockTimer.toFixed(3)),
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
      fryWindow: this.getFryWindow(),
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

  toggleSimSpeed(): SimSpeed {
    this.simSpeed = this.simSpeed === 1 ? 1.5 : 1;
    this.emitAudio({ type: 'ui_click' });
    return this.simSpeed;
  }

  closeShift(): ShiftSummary | null {
    if (this.phase !== 'playing' || !this.shiftReadyToClose || this.spectacle?.active) {
      return null;
    }
    return this.finishShift();
  }

  getActiveSpectacleKind(): SpectacleKind {
    const scores: Record<SpectacleKind, number> = {
      golden_oil_tower: 0,
      chili_street_takeover: 0,
      hundred_pigeon_raid: 0,
      aurora_chip_nuke: 0,
    };

    for (const def of ROGUE_CARDS) {
      const stacks = this.getCardStacks(def.id);
      if (stacks <= 0) continue;
      if (def.id.startsWith('blaze_')) {
        scores.golden_oil_tower += stacks;
      } else if (def.id.startsWith('spice_')) {
        scores.chili_street_takeover += stacks;
      } else if (
        def.id === 'side_pigeon_bounty' ||
        def.id === 'side_king_turbo' ||
        def.id === 'side_chaos_tamer'
      ) {
        scores.hundred_pigeon_raid += stacks;
      } else if (
        def.id === 'side_sausage_tycoon' ||
        def.id === 'side_iced_combo' ||
        def.id === 'side_burger_empire' ||
        def.id.startsWith('flex_')
      ) {
        scores.aurora_chip_nuke += stacks;
      }
    }

    // Pigeon squad progression reinforces hundred_pigeon_raid
    if (this.pigeonKingTier > 0) {
      scores.hundred_pigeon_raid += 2;
    } else if (this.pigeonWorkers > 0) {
      scores.hundred_pigeon_raid += 1;
    }

    const maxScore = Math.max(
      scores.golden_oil_tower,
      scores.chili_street_takeover,
      scores.hundred_pigeon_raid,
      scores.aurora_chip_nuke,
    );
    const starterFallback = STARTER_SPECTACLE_MAP[this.starterId] ?? 'golden_oil_tower';
    if (maxScore <= 0 || scores[starterFallback] === maxScore) {
      return starterFallback;
    }

    const order: SpectacleKind[] = [
      'golden_oil_tower',
      'chili_street_takeover',
      'hundred_pigeon_raid',
      'aurora_chip_nuke',
    ];
    for (const kind of order) {
      if (scores[kind] === maxScore) {
        return kind;
      }
    }
    return starterFallback;
  }

  /** Effective active card stacks during play (returns 0 while sealed by Boss 3!). */
  getCardStacks(id: RogueCardId): number {
    if (
      this.phase === 'playing' &&
      this.boss &&
      !this.boss.defeated &&
      this.boss.sealedCardId === id
    ) {
      return 0;
    }
    return this.cards[id] ?? 0;
  }

  /** Raw owned card stacks regardless of Boss 3 seal (for Build UI, selling & deck display). */
  getRawCardStacks(id: RogueCardId): number {
    return this.cards[id] ?? 0;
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
    if (this.boss && this.boss.sealedCardId === cardId) {
      this.boss.sealedCardId = null;
      this.boss.sealedServesRemaining = 0;
    }

    this.save.money = Math.min(ECONOMY_CAPS.maxMoneyCap, this.save.money + refund);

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
    const cardsList: Array<{ id: RogueCardId; stacks: number; sealed?: boolean }> = [];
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
        const sealed = Boolean(
          this.boss && !this.boss.defeated && this.boss.sealedCardId === cardDef.id,
        );
        cardsList.push(sealed ? { id: cardDef.id, stacks, sealed: true } : { id: cardDef.id, stacks });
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
      activeSpectacleKind: this.getActiveSpectacleKind(),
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

    // blaze_razor_edge Lv.1 narrows the perfect window by 10%; Lv.2+ eliminates the penalty!
    if (this.getCardStacks('blaze_razor_edge') === 1) {
      const center = (perfectStart + perfectEnd) * 0.5;
      const halfWidth = (perfectEnd - perfectStart) * 0.5 * 0.9;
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
        startCash += 50;
        break;
      case 'devil_recipe':
        runCards.spice_contagion = 1;
        runCards.spice_devil_fever = 1;
        startCash += 65;
        break;
      case 'lucky_bell':
        runUpgrades.unlock_sausage = 1;
        runCards.side_pigeon_bounty = 1;
        this.pigeonWorkers = 1;
        startCash += 75;
        break;
      case 'midnight_gambler': {
        runUpgrades.dual_fryer = 1;
        startCash += 45;
        const cursedPick = this.pickRandom(CURSED_CARD_IDS);
        runCards[cursedPick] = 1;
        if (cursedPick === 'curse_greed_bell') {
          startCash += 180;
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
    this.dayConfig = getDayConfig(
      this.day,
      this.mode === 'endless',
      this.difficulty === 'hard',
      this.heat,
    );
    this.effectiveNightQuota = this.computeEffectiveNightQuota();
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
        return { ok: false, reason: '进货金不足' };
      }
      this.save.money -= this.draftState.rerollCost;
      this.draftState.rerollCost += Math.round(15 * this.getShopActPriceMult());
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
        return { ok: false, reason: '进货金不足' };
      }
      const sold = this.sellCard(replaceCardId);
      if (!sold.ok) {
        return { ok: false, reason: sold.reason ?? '出售旧卡失败' };
      }
    } else if (this.save.money < offer.price) {
      return { ok: false, reason: '进货金不足' };
    }

    this.save.money -= offer.price;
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
      return { ok: false, reason: '进货金不足' };
    }

    this.save.money -= market.rerollCost;
    market.rerollCount += 1;
    const baseStep = this.getRawCardStacks('curse_greed_bell') >= 2 ? 10 : 20;
    market.rerollCost = Math.round(market.rerollCost + baseStep * this.getShopActPriceMult());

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
      return { ok: false, reason: '进货金不足' };
    }

    this.save.money -= def.cost;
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
      return { ok: false, reason: '进货金不足' };
    }

    this.save.money -= cost;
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
    this.effectiveNightQuota = this.computeEffectiveNightQuota();
    this.phase = 'playing';

    // Wave-Queue Mode initialization (NO hard stopwatch!)
    const extraWave =
      this.activeContract === 'rider_blitz' ||
      this.activeContract === 'inferno_rush' ||
      this.activeContract === 'storm_flicker' ||
      this.activeContract === 'boss_overdrive'
        ? 4
        : 0;
    this.queueTotal = this.dayConfig.waveCount + extraWave;
    this.queueRemaining = this.queueTotal;
    this.shiftReadyToClose = false;
    this.shiftElapsed = 0;
    this.revenueFireTier = 0;
    this.spectaclesFired = 0;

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
    if (this.getRawCardStacks('flex_rain_gold') >= 2) {
      this.baseRainIntensity = Math.max(this.baseRainIntensity, 0.65);
    }
    this.rainIntensity = this.baseRainIntensity;
    this.powerDim = 0;
    this.stormFlickerTimer = 6.5;

    // Positive Frenzy Overclock, Spectacle, Inspection, Bullet-Time & Takeout reset
    this.frenzyHeat = 0;
    this.overclockTimer = 0;
    this.spectacle = null;
    this.inspection = createInactiveInspection();
    this.bulletTime = createInactiveBulletTime();
    this.takeoutCount = 0;

    // Ultimate & Chain runtime reset
    this.ultCharge = this.activeTacticals.includes('emergency_soda') ? 50 : 0;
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
    const bountyLv = this.getRawCardStacks('side_pigeon_bounty');
    if (bountyLv >= 3) {
      this.pigeonWorkers = 3;
      this.pigeonKingTier = Math.max(1, this.pigeonKingTier);
      this.unlockAchievement('pigeon_king');
    } else if (bountyLv >= 2) {
      this.pigeonWorkers = Math.max(1, this.pigeonWorkers);
    }
    this.pigeonWorkProgress = 0;
    this.pigeonWorkTimer = PIGEON_WORK_SECONDS;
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
    this.nextSpawnTimer = 0.35;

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

    // Initialize Rule-Rewriting Boss State if Boss Night (Day 4, 8, 12, 16, 20...)
    // Boss progress = shiftEarnings, target = effectiveNightQuota!
    this.bossSpawnsThisShift = 0;
    const bossInfo = getBossForDay(this.day);
    if (bossInfo) {
      const bossDef = BOSS_DEFINITIONS[bossInfo.bossId];
      const target = this.getEffectiveNightQuota();
      this.boss = {
        id: bossInfo.bossId,
        name: bossInfo.empoweredTier > 0 ? `${bossDef.name} EX` : bossDef.name,
        subtitle: bossDef.subtitle,
        ruleTitle: bossDef.ruleTitle,
        ruleDesc: bossDef.ruleDesc,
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
        sealedCardId: null,
        sealedServesRemaining: 0,
        servesUntilNextSeal: bossInfo.bossId === 'rascal_frenzy' ? 4 : 0,
      };
      this.nextSpawnTimer = 0.25;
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
    this.frenzyHeat = 0;
    this.overclockTimer = 0;
    this.spectacle = null;
    this.shiftReadyToClose = false;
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
    this.frenzyHeat = 0;
    this.overclockTimer = 0;
    this.spectacle = null;
    this.shiftReadyToClose = false;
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

  setAutoUltimate(enabled: boolean): void {
    this.save.autoUltimate = enabled;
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
    this.effectiveNightQuota = this.dayConfig.nightQuota;
    this.queueTotal = this.dayConfig.waveCount;
    this.queueRemaining = this.dayConfig.waveCount;
    this.shiftReadyToClose = false;
    this.simSpeed = 1;
    this.shiftElapsed = 0;
    this.revenueFireTier = 0;
    this.spectaclesFired = 0;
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
    this.frenzyHeat = 0;
    this.overclockTimer = 0;
    this.spectacle = null;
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
    this.pigeonWorkTimer = 0;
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

      // While a Full-Screen Spectacle Ultimate is active:
      // Advance spectacle in real-time (gently scaled by simSpeed, never cut short!)
      // and PAUSE queue spawning, customer patience decay, fryer burn/overcook, and hazards!
      if (this.spectacle?.active) {
        const specScale = this.simSpeed === 1.5 ? 1.2 : 1.0;
        const specDt = realStep * specScale;
        this.shiftElapsed += realStep;
        this.decayVisualTimersDuringSpectacle(specDt);
        this.updateSpectacle(specDt);
        continue;
      }

      const simDt = realStep * this.simSpeed * timeScale;
      if (simDt > 0) {
        this.stepSimulation(simDt);
        // Resolve the whole serve/chain before starting a show. Between groups,
        // keep the charge for the next customer so the climax has a target.
        if (
          this.save.autoUltimate &&
          this.ultCharge >= 100 &&
          this.ultActiveTimer <= 0 &&
          !this.shiftReadyToClose &&
          this.customers.some((c) => c && !c.satisfied && !c.leaving)
        ) {
          this.activateUltimate();
        }
      }
    }
  }

  private decayVisualTimersDuringSpectacle(dt: number): void {
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      if (this.shakeTimer === 0) {
        this.shakeIntensity = 0;
      }
    }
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
    // Allow satisfied/leaving customer exit animations to glide out smoothly
    for (let i = 0; i < this.customers.length; i++) {
      const c = this.customers[i];
      if (!c || !c.leaving) continue;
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

    // Advance informational shift clock (NO countdown cutoff!)
    this.shiftElapsed += dt;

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

    // Update Positive Frenzy Overclock Gauge (🔥 狂热升温槽)
    this.updateFrenzyHeat(dt);

    // Update fryers (includes Overclock +35% speed & Zero-Burn lock, Auto-Fryer Arm, Ult auto-pull, & Chain Lv.3 auto-pop)
    this.updateFryers(dt);

    // Update plating pop animations
    for (const item of this.plating) {
      if (item.popAnim > 0) {
        item.popAnim = Math.max(0, item.popAnim - dt * 3.5);
      }
    }

    // Update Smart Deficit-Only Conveyor God-Gear
    this.updateSmartConveyor(dt);

    // Update helper king flour refill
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

    // Update drink dispensers (baseline auto-refill!)
    this.updateDrinks(dt);

    // Update post-spectacle lingering aura auto-season & auto-serve loop (~0.35s cadence)
    this.updateUltimateAutomation(dt);

    // Update Helper King Lv.3 / temp_delivery_pass auto-serve flying bag (~0.65s cadence)
    this.updateHelperAutoServe(dt);

    // The first work period is free. Frying by hand or conveyor keeps drops
    // and extra recruits going without letting idle drops fund more ultimates.
    this.updatePigeonSquad(dt);

    // Once wave cleared & ready to close, halt random events, pigeons & rascals!
    if (!this.shiftReadyToClose) {
      this.updateEvents(dt);
      this.updatePigeon(dt);
      this.updateRascal(dt);
    }
    this.pigeonWorkTimer = Math.max(0, this.pigeonWorkTimer - dt);

    // Update customers & Wave-Queue spawning
    this.updateCustomers(dt);

    if (this.patienceFreezeTimer > 0) {
      this.patienceFreezeTimer = Math.max(0, this.patienceFreezeTimer - dt);
    }

    // Check Wave-Queue completion -> set shiftReadyToClose (NEVER auto-end shift!)
    if (
      !this.shiftReadyToClose &&
      this.queueRemaining <= 0 &&
      this.pendingSpawns.length === 0 &&
      !this.spectacle?.active &&
      this.customers.every((c) => c === null)
    ) {
      this.markShiftReadyToClose();
    }
  }

  private markShiftReadyToClose(): void {
    if (this.shiftReadyToClose) return;
    this.shiftReadyToClose = true;
    this.pendingSpawns = [];
    this.pigeon.active = false;
    this.rascals[0].active = false;
    this.rascals[1].active = false;

    // If Inspection Audit was active with 0 strikes when wave cleared, pass it cleanly!
    if (this.inspection.active) {
      const passedClean = this.inspection.strikes === 0;
      this.inspection.active = false;
      this.inspection.remaining = 0;
      if (passedClean) {
        const auditBonus = Math.round(95 * this.getActBonusScale());
        this.shiftEventBonus += auditBonus;
        this.recomputeEarnings();
        this.save.reputation += 10;
        this.shiftRepDelta += 10;
        this.emitAudio({ type: 'inspection_pass' });
        this.emitFx({ type: 'coin_waterfall', xNorm: 0.5, yNorm: 0.3, count: 16 });
      }
    }
    this.activeEvent = null;
    this.powerDim = 0;

    this.emitAudio({ type: 'wave_clear' });
  }

  private getFrenzyHeatRateMult(): number {
    const thermoLv = Math.max(0, Math.min(3, this.save.upgrades.thermo_basket));
    const thermoMult = THERMO_FRENZY_MULT[thermoLv];
    const antiBurnMult = this.activeTacticals.includes('anti_burn_gel') ? 1.3 : 1.0;
    const infernoCardMult = this.getCardStacks('curse_inferno_vat') > 0 ? 1.35 : 1.0;
    const overclockLv = this.getCardStacks('blaze_overclock');
    const overclockCardMult = overclockLv >= 3 ? 1.4 : overclockLv === 2 ? 1.25 : 1.0;
    const infernoContractMult = this.activeContract === 'inferno_rush' ? 1.25 : 1.0;
    return thermoMult * antiBurnMult * infernoCardMult * overclockCardMult * infernoContractMult;
  }

  private addFrenzyHeat(baseAmount: number): void {
    if (baseAmount <= 0 || this.overclockTimer > 0) return;
    const gain = baseAmount * this.getFrenzyHeatRateMult();
    this.frenzyHeat = Math.min(100, Number((this.frenzyHeat + gain).toFixed(2)));
    if (this.frenzyHeat >= 100 && this.overclockTimer <= 0) {
      this.igniteOverclock();
    }
  }

  private igniteOverclock(): void {
    this.overclockTimer = OVERCLOCK_DURATION;
    this.frenzyHeat = 100;
    this.shakeTimer = Math.max(this.shakeTimer, 0.22);
    this.shakeIntensity = Math.max(this.shakeIntensity, 4);
    this.emitAudio({ type: 'overclock_ignite' });
    this.emitFx({ type: 'overclock_burst' });
    this.emitFx({
      type: 'floating_text',
      xNorm: 0.42,
      yNorm: 0.46,
      text: '🔥 超频爆金态！极速免糊 + 充能飙升!',
      color: '#ffe41e',
      big: true,
    });
  }

  private updateFrenzyHeat(dt: number): void {
    if (this.overclockTimer > 0) {
      this.overclockTimer = Math.max(0, this.overclockTimer - dt);
      this.frenzyHeat = Number(((this.overclockTimer / OVERCLOCK_DURATION) * 100).toFixed(2));
      return;
    }

    // Slow gentle decay only when idle (-2.5/s)
    if (this.getActiveFryingCount() === 0 && this.frenzyHeat > 0) {
      this.frenzyHeat = Math.max(0, Number((this.frenzyHeat - 2.5 * dt).toFixed(2)));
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

  private updateFryers(dt: number): void {
    const win = this.getFryWindow();
    const thermoLv = Math.max(0, Math.min(3, this.save.upgrades.thermo_basket));
    const blazeOverLv = this.getCardStacks('blaze_overclock');
    const blazeSpeedMult =
      blazeOverLv >= 3 ? 1.35 : blazeOverLv === 2 ? 1.22 : blazeOverLv === 1 ? 1.12 : 1.0;
    const infernoLv = this.getCardStacks('curse_inferno_vat');
    const infernoVatSpeed = infernoLv >= 2 ? 1.6 : infernoLv === 1 ? 1.45 : 1.0;
    const infernoContractSpeed = this.activeContract === 'inferno_rush' ? 1.25 : 1.0;
    const frenzyOverclockSpeed = this.overclockTimer > 0 ? 1.35 : 1.0;
    const ultSpeedMult = this.ultActiveTimer > 0 ? 2.2 : 1.0;
    const speedMult =
      (1 + 0.08 * thermoLv) *
      blazeSpeedMult *
      infernoVatSpeed *
      infernoContractSpeed *
      frenzyOverclockSpeed *
      ultSpeedMult;

    const infernoVatBurn = infernoLv > 0 ? 1.55 : 1.0;
    const infernoContractBurn = this.activeContract === 'inferno_rush' ? 1.25 : 1.0;
    const burnSlowdown = THERMO_BURN_SLOWDOWN[thermoLv] * infernoVatBurn * infernoContractBurn;
    const isZeroBurn =
      this.overclockTimer > 0 ||
      this.ultActiveTimer > 0 ||
      this.shiftReadyToClose ||
      this.activeTacticals.includes('anti_burn_gel');
    const lockPeak = Math.min(0.7, win.perfectEnd - 0.01);

    for (const slot of this.fryers) {
      if (slot.dropAnim > 0) {
        slot.dropAnim = Math.max(0, slot.dropAnim - dt * 4);
      }
      if (slot.chainFlash && slot.chainFlash > 0) {
        slot.chainFlash = Math.max(0, slot.chainFlash - dt);
      }
    }

    for (const slot of this.fryers) {
      if (!slot.unlocked || slot.food === null || slot.duration <= 0) {
        continue;
      }

      slot.elapsed += dt;
      const postGoodSlowdown = slot.progress >= win.goodEnd ? burnSlowdown : 1.0;
      const rate = (speedMult * postGoodSlowdown) / slot.duration;

      if (isZeroBurn) {
        // Auto-lock cleanly at 0.70 perfect peak (ZERO burn!)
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

    // Auto-pulls: Post-Spectacle Aura, Auto-Fryer Arm (only blocked by Boss 3 Fryer Rascal), and blaze_chain_explosion Lv.3!
    const armLv = this.isFryerRascalBlockingArm() ? 0 : this.save.upgrades.auto_fryer_arm;
    const chainLv3AutoPop =
      this.getCardStacks('blaze_chain_explosion') >= 3 &&
      this.oilChainTimer > 0 &&
      this.oilChainMult > 1;

    for (const slot of this.fryers) {
      if (!slot.unlocked || slot.food === null) continue;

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
    if (convLv < 1 || this.shiftReadyToClose) return;

    this.conveyorAnimPhase = (this.conveyorAnimPhase + dt * (convLv >= 2 ? 3.2 : 1.6)) % 1000;
    const interval = convLv >= 2 ? 0.55 : 1.4;
    this.conveyorTimer += dt;
    if (this.conveyorTimer < interval) return;

    const emptySlot = this.fryers.find((f) => f.unlocked && f.food === null);
    if (!emptySlot) return;

    // Deficit-Only Conveyor: ONLY drop food when strict demand[k] - supply[k] > 0!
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
    if (this.ultActiveTimer <= 0 || this.spectacle?.active) return;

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
    const hasAutoDeliver =
      this.save.upgrades.helper_king >= 3 || this.activeTacticals.includes('temp_delivery_pass');
    if (!hasAutoDeliver) return;

    this.helperAutoServeTimer += dt;
    if (this.helperAutoServeTimer < 0.65) return;

    // Auto-season unseasoned plated fried items so the Automation God-Gear trio runs 100% hands-free even with auto_seasoner === 0!
    this.autoSeasonPlatingForCustomers();

    const waiting = this.getWaitingCustomersSortedByUrgency();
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
    if (this.shiftReadyToClose) return;

    const turboLv = this.getCardStacks('side_king_turbo');
    const speedMult = turboLv >= 2 ? 1.75 : turboLv === 1 ? 1.45 : 1.0;
    const cycleSec = PIGEON_WORK_CYCLE_SEC / speedMult;

    this.pigeonWorkProgress += Math.min(dt, this.pigeonWorkTimer) / cycleSec;
    if (this.pigeonWorkProgress >= 1) {
      this.pigeonWorkProgress -= 1;
      const workerCount = Math.max(1, this.pigeonWorkers);
      const tip = Math.min(
        ECONOMY_CAPS.maxPigeonRainBonus,
        Math.round(16 * workerCount * this.getActBonusScale()),
      );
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
        ? `🕊️ 打工鸽叼来${droppedSnack} ${formatCNDelta(tip, true)}!`
        : `🕊️ 打工鸽塞小费 ${formatCNDelta(tip, true)}!`;
      this.pigeonActionFlashTimer = 1.7;
      this.emitFx({ type: 'coin_waterfall', xNorm: 0.52, yNorm: 0.42, count: 8 });
      this.emitChainLink('side_pigeon_bounty', 'pigeon', 0, '#ffe41e', `打工${formatCNDelta(tip, true)}`);
    }

    // Golden Crown Pigeon King Lv.3 swoop auto-delivery every 3.0s + scaled Crown Rain!
    if (this.getCardStacks('side_pigeon_bounty') >= 3 && this.pigeonKingTier > 0) {
      this.pigeonKingDeliveryTimer -= dt;
      if (this.pigeonKingDeliveryTimer <= 0) {
        const waiting = this.getWaitingCustomersSortedByUrgency();
        // A free side by itself is not a completed delivery.
        const ready = waiting.find((c) => this.canServeCustomer(c.slotIndex).readyAll);
        if (ready && this.serveCustomer(ready.slotIndex)) {
          this.pigeonKingDeliveryTimer = PIGEON_KING_DELIVERY_SEC;
          const swoopBonus = Math.min(
            ECONOMY_CAPS.maxPigeonRainBonus,
            Math.round(65 * Math.max(1, this.computeCoreMult(false) * 0.4)),
          );
          this.shiftEventBonus += swoopBonus;
          this.recomputeEarnings();
          this.pigeonLastActionText = `👑 金冠鸽王俯冲送餐 ${formatCNDelta(swoopBonus, true)}!`;
          this.pigeonActionFlashTimer = 2.0;
          this.emitFx({
            type: 'coin_waterfall',
            xNorm: customerXNorm(ready.slotIndex),
            yNorm: 0.42,
            count: 16,
          });
          this.emitFx({
            type: 'floating_text',
            xNorm: customerXNorm(ready.slotIndex),
            yNorm: 0.42,
            text: `👑 金冠鸽王俯冲送餐! ${formatCNDelta(swoopBonus, true)}`,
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
        } else {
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
    const helperFast = this.save.upgrades.helper_king >= 2;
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
    const helperFast = this.save.upgrades.helper_king >= 2;
    let pourSec = helperFast ? DRINK_HELPER_POUR_SEC : DRINK_AUTO_POUR_SEC;
    const icedLv = this.getCardStacks('side_iced_combo');
    if (icedLv > 0) {
      pourSec /= 1 + 0.45 * icedLv;
    }

    for (const kind of ['plum_juice', 'lemon_tea'] as const) {
      const slot = this.drinks[kind];
      if (!slot.unlocked) continue;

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
    // Check scheduled events while wave still has customers coming
    if (
      !this.activeEvent &&
      !this.pigeon.active &&
      !this.inspection.active &&
      this.queueRemaining > 2
    ) {
      for (const sched of this.scheduledEvents) {
        if (!sched.fired && this.shiftElapsed >= sched.triggerAtElapsed) {
          sched.fired = true;
          this.triggerEventInternal(sched.eventId);
          break;
        }
      }
    }

    // Update Midnight Food-Safety Inspection Audit
    if (this.inspection.active) {
      this.inspection.remaining = Math.max(0, this.inspection.remaining - dt);
      if (this.inspection.remaining <= 0) {
        const passedClean = this.inspection.strikes === 0;
        this.inspection.active = false;
        if (this.activeEvent?.id === 'inspection_audit') {
          this.activeEvent = null;
        }
        if (passedClean) {
          const auditBonus = Math.round(95 * this.getActBonusScale());
          this.shiftEventBonus += auditBonus;
          this.recomputeEarnings();
          this.save.reputation += 10;
          this.shiftRepDelta += 10;
          this.emitAudio({ type: 'inspection_pass' });
          this.emitFx({ type: 'coin_waterfall', xNorm: 0.5, yNorm: 0.3, count: 18 });
          this.emitFx({
            type: 'floating_text',
            xNorm: 0.5,
            yNorm: 0.26,
            text: `🏅 模范夜摊 ${formatCNDelta(auditBonus, true)}`,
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
      this.queueRemaining > 2
    ) {
      this.extraPigeonTimer -= Math.min(dt, this.pigeonWorkTimer);
      if (this.extraPigeonTimer <= 0) {
        this.extraPigeonTimer = this.computeExtraPigeonInterval();
        this.triggerEventInternal('pigeon_thief');
      }
    }

    // Periodic atmospheric flicker under storm_flicker contract
    if (this.activeContract === 'storm_flicker' && this.activeEvent?.id !== 'power_flicker') {
      this.stormFlickerTimer -= dt;
      if (this.stormFlickerTimer <= 0) {
        this.stormFlickerTimer = 11;
        this.powerDim = 0.55;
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
        const stillLive =
          (this.activeEvent.id === 'pigeon_thief' && this.pigeon.active) ||
          (this.activeEvent.id === 'inspection_audit' && this.inspection.active);
        if (!stillLive) {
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

      // Helper King auto-shoos/recruits pigeon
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
    const anyRascalActive = this.rascals[0].active || this.rascals[1].active;

    // Periodic rascal mischief during Boss 3 (Dual simultaneous wave in Phase 2!)
    if (
      !anyRascalActive &&
      this.boss?.id === 'rascal_frenzy' &&
      !this.boss.defeated &&
      this.queueRemaining > 1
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

        // Helper King auto-intercepts (limited to 1 rascal per wave in Phase 2!)
        if (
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
    } else {
      if (this.isRainGoldActive() && this.getCardStacks('flex_rain_gold') > 0) {
        const rainLv = this.getCardStacks('flex_rain_gold');
        patienceDecayRate *= rainLv >= 2 ? 0.65 : 0.78;
      }
      // Boss 2 Phase 2 Overtime Grudge Surge: mild patience pressure (+18%), NO automation lockout!
      if (
        this.boss?.id === 'overtime_workers' &&
        !this.boss.defeated &&
        this.boss.phase === 2 &&
        this.boss.phase2Timer > 0
      ) {
        patienceDecayRate *= 1.18;
      }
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

    if (this.shiftReadyToClose) {
      return;
    }

    // Process pending event-triggered spawns while queueRemaining > 0
    if (this.pendingSpawns.length > 0) {
      const remainingPending: typeof this.pendingSpawns = [];
      for (const req of this.pendingSpawns) {
        if (this.queueRemaining <= 0) continue;
        req.delay -= dt;
        if (req.delay <= 0) {
          const spawned = this.spawnCustomer({
            archetype: req.archetype,
            isRain: req.isRain,
            isRushRider: req.isRushRider,
            isPatrolUncle: req.isPatrolUncle,
            allowOverflowToMaxSlots: true,
          });
          if (!spawned && this.queueRemaining > 0) {
            req.delay = 0.25;
            remainingPending.push(req);
          }
        } else {
          remainingPending.push(req);
        }
      }
      this.pendingSpawns = remainingPending;
    }

    // Wave-Queue Spawning: stop once queueRemaining === 0!
    if (this.queueRemaining <= 0) {
      return;
    }

    const activeCount = this.countActiveCustomers();
    const maxSlots = Math.min(
      MAX_CUSTOMERS,
      this.activeEvent?.id === 'delivery_rush' || this.boss !== null
        ? MAX_CUSTOMERS
        : this.dayConfig.maxConcurrentCustomers,
    );

    // Seamlessly keep all 3 customer slots filled while queueRemaining > 0 (fast 0.25–0.5s fill!)
    if (activeCount < maxSlots) {
      if (activeCount === 0) {
        this.nextSpawnTimer = Math.min(this.nextSpawnTimer, 0.25);
      } else {
        this.nextSpawnTimer = Math.min(this.nextSpawnTimer, 0.5);
      }

      this.nextSpawnTimer -= dt;
      if (this.nextSpawnTimer <= 0) {
        const spawned = this.spawnCustomer({
          isRain:
            this.activeEvent?.id === 'night_rain' ||
            this.activeContract === 'storm_flicker' ||
            this.activeContract === 'boss_overdrive' ||
            this.getCardStacks('flex_rain_gold') >= 2,
        });
        if (spawned) {
          this.nextSpawnTimer = 0.25 + this.rng() * 0.25;
        } else {
          this.nextSpawnTimer = 0.25;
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

    // Instant Stock Re-Match: immediately dust unseasoned plated stock for the swapped flavor!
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

    // Cursed Greed Bell penalty: 2% of nightQuota (min ¥25) per lost customer
    if (this.getCardStacks('curse_greed_bell') > 0) {
      const penalty = Math.max(25, Math.round(this.getEffectiveNightQuota() * 0.02));
      this.wastePenalty += penalty;
      this.recomputeEarnings();
      this.emitFx({
        type: 'floating_text',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.4,
        text: `贪婪铃违约 -${formatCNMoney(penalty, true)}`,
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

  // ==================== Player Actions & v5 Controls ====================

  handleAction(action: HitboxAction): boolean {
    switch (action.type) {
      case 'close_shift':
        return this.closeShift() !== null;
      case 'toggle_speed':
        this.toggleSimSpeed();
        return true;
      case 'toggle_mute':
        this.setMuted(!this.save.muted);
        this.emitAudio({ type: 'ui_click' });
        return true;
      case 'toggle_pause':
        this.togglePause();
        return true;
      case 'open_settings':
      case 'open_build':
        this.emitAudio({ type: 'ui_click' });
        return true;
    }
    // Repeated taps must not change orders or fryer contents behind a cut-in.
    if (this.spectacle?.active || this.shiftReadyToClose) return false;
    switch (action.type) {
      case 'prep_fried':
        return this.prepFried(action.food);
      case 'smart_prep':
        return this.smartPrepFried();
      case 'smart_space':
        return this.smartSpaceAction();
      case 'activate_ult':
        return this.activateUltimate();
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
    }
  }

  smartPrepFried(): boolean {
    if (this.phase !== 'playing') return false;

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
    if (this.phase !== 'playing' || this.spectacle?.active || this.shiftReadyToClose) return false;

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
    if (hasEmptyFryer) {
      return this.smartPrepFried();
    }

    return false;
  }

  // ==================== Four Archetype Full-Screen Pixel Spectacle Ultimates ====================

  activateUltimate(): boolean {
    if (this.phase !== 'playing' || this.shiftReadyToClose || this.spectacle?.active) return false;
    if (this.ultCharge < 100 || this.ultActiveTimer > 0) {
      this.emitAudio({ type: 'error_buzz' });
      return false;
    }

    this.ultCharge = 0;
    this.ultReadyAnnounced = false;
    this.launchSpectacle(this.getActiveSpectacleKind());
    return true;
  }

  private triggerShake(duration: number, intensity: number): void {
    this.shakeTimer = Math.max(this.shakeTimer, duration);
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
  }

  private launchSpectacle(kind: SpectacleKind): void {
    const def = SPECTACLE_DEFINITIONS[kind];

    // Collect equipped non-sealed cards sorted by mult contribution descending
    const featuredCards: Array<{ id: RogueCardId; level: number; multContribution: number }> = [];
    for (const cardDef of ROGUE_CARDS) {
      const lv = this.getCardStacks(cardDef.id);
      if (lv <= 0) continue;
      const multContribution = Number(this.getCardCoreMult(cardDef.id, lv).toFixed(2));
      featuredCards.push({ id: cardDef.id, level: lv, multContribution });
    }
    featuredCards.sort((a, b) =>
      b.multContribution !== a.multContribution
        ? b.multContribution - a.multContribution
        : b.level - a.level,
    );
    const trimmedCards = featuredCards.slice(0, MAX_CORE_CARD_SLOTS);
    if (trimmedCards.length === 0) {
      trimmedCards.push({ ...STARTER_FALLBACK_CHIP[this.starterId] });
    }

    const maxSteps =
      kind === 'golden_oil_tower'
        ? 9
        : kind === 'chili_street_takeover'
          ? 8
          : kind === 'hundred_pigeon_raid'
            ? 6
            : Math.max(3, trimmedCards.length);

    this.spectacle = {
      active: true,
      kind,
      title: def.name,
      tagline: def.tagline,
      elapsed: 0,
      duration: def.duration,
      step: 0,
      maxSteps,
      currentMult: 2,
      accumulatedPayout: 0,
      climaxCoins: getClimaxCoinCount(trimmedCards.reduce((sum, c) => sum + c.level, 0)),
      climaxFired: false,
      featuredCards: trimmedCards,
      streetRedness: 0,
    };

    this.spectaclesFired += 1;
    this.unlockAchievement('spectacle_master');
    this.ultActiveTimer = def.duration + 3.0;
    this.ultAutoServeTimer = 0.2;
    this.triggerShake(0.28, 5.5);

    this.emitAudio({ type: 'spectacle_start', kind });
    this.emitAudio({ type: 'ult_activate' });
    this.emitFx({ type: 'ult_burst' });
    this.emitFx({
      type: 'floating_text',
      xNorm: 0.5,
      yNorm: 0.22,
      text: `${def.icon} ${def.name}!!`,
      color: def.accentColor,
      big: true,
    });
  }

  private computeSpectacleStepMult(spec: SpectacleState, step: number): number {
    const idx = Math.max(0, step - 1);
    switch (spec.kind) {
      case 'golden_oil_tower': {
        const table =
          this.getCardStacks('blaze_overclock') >= 3
            ? GOLDEN_TOWER_MULT_LV3
            : GOLDEN_TOWER_MULT_BASE;
        return table[Math.min(table.length - 1, idx)];
      }
      case 'chili_street_takeover': {
        const base = CHILI_TAKEOVER_MULT[Math.min(CHILI_TAKEOVER_MULT.length - 1, idx)];
        const kingBoost = this.getCardStacks('spice_king_formula') >= 3 ? 1.5 : 1.0;
        return Number((base * kingBoost).toFixed(1));
      }
      case 'hundred_pigeon_raid': {
        const base = PIGEON_RAID_MULT[Math.min(PIGEON_RAID_MULT.length - 1, idx)];
        const chaosBoost = this.getCardStacks('side_chaos_tamer') >= 3 ? 1.5 : 1.0;
        return Number((base * chaosBoost).toFixed(1));
      }
      case 'aurora_chip_nuke': {
        const ratio = spec.maxSteps > 0 ? Math.min(1, step / spec.maxSteps) : 1;
        const tableIdx = Math.min(
          AURORA_NUKE_MULT.length - 1,
          Math.max(0, Math.round(ratio * (AURORA_NUKE_MULT.length - 1))),
        );
        const base = AURORA_NUKE_MULT[tableIdx];
        const expressBoost = this.getCardStacks('flex_express_bag') >= 3 ? 1.5 : 1.0;
        return Number((base * expressBoost).toFixed(1));
      }
    }
  }

  private updateSpectacle(dt: number): void {
    const spec = this.spectacle;
    if (!spec || !spec.active) return;

    spec.elapsed = Math.min(spec.duration, spec.elapsed + dt);
    const progress = spec.duration > 0 ? spec.elapsed / spec.duration : 1;

    // Advance discrete spectacle steps evenly across 0..78% of duration
    const targetStep = Math.min(spec.maxSteps, Math.floor((progress / 0.78) * spec.maxSteps));
    while (spec.step < targetStep) {
      spec.step += 1;
      spec.currentMult = this.computeSpectacleStepMult(spec, spec.step);
      this.applySpectacleStepEffects(spec);
    }

    // Fire climax detonation at >= 80% progress!
    if (progress >= 0.8 && !spec.climaxFired) {
      while (spec.step < spec.maxSteps) {
        spec.step += 1;
        spec.currentMult = this.computeSpectacleStepMult(spec, spec.step);
        this.applySpectacleStepEffects(spec);
      }
      this.fireSpectacleClimax(spec);
    }

    // Complete spectacle cleanly with 1.2s customer patience grace!
    if (spec.elapsed >= spec.duration) {
      this.spectacle = null;
      this.patienceFreezeTimer = Math.max(this.patienceFreezeTimer, 1.2);
      for (const c of this.customers) {
        if (c && !c.leaving && !c.satisfied) {
          c.patience = Math.min(c.maxPatience, c.patience + 1.2);
        }
      }
    }
  }

  private applySpectacleStepEffects(spec: SpectacleState): void {
    const step = spec.step;
    const stepLanes = [0.25, 0.5, 0.75] as const;
    const stepXNorm = stepLanes[(step - 1) % 3];
    const stepProgress = spec.maxSteps > 1 ? (step - 1) / (spec.maxSteps - 1) : 1;
    const density = 0.3 + 0.7 * (spec.climaxCoins / MAX_CLIMAX_COINS);
    const stepCoinCount = Math.round((18 + stepProgress * 8) * density);

    this.emitAudio({ type: 'spectacle_tick', step, kind: spec.kind });
    this.emitAudio({ type: 'coin_vacuum_ping', step });
    this.emitFx({
      type: 'coin_waterfall',
      xNorm: stepXNorm,
      yNorm: 0.32,
      count: stepCoinCount,
    });
    this.triggerShake(0.14, 3.2);

    if (spec.kind === 'chili_street_takeover') {
      spec.streetRedness = Number(Math.min(1, step / Math.max(1, spec.maxSteps)).toFixed(4));
      const maxHooked = this.getMaxHookedStacks();
      for (const c of this.customers) {
        if (!c || c.leaving || c.satisfied) continue;
        c.hookedStacks = Math.min(maxHooked, (c.hookedStacks ?? 0) + 2);
        c.aromaFlashTimer = 1.4;
        for (const req of c.items) {
          if (!req.fulfilled && FOODS[req.food].needsSeasoning) {
            req.seasoning = 'devil_chili';
          }
        }
        this.emitFx({
          type: 'aroma_wave',
          fromSlot: 1,
          toSlot: c.slotIndex,
          color: SEASONINGS.devil_chili.color,
          flavorLabel: SEASONINGS.devil_chili.shortName,
        });
      }
      // Drop free spicy nuggets onto tray if space available
      if (step % 2 === 0 && this.plating.length < MAX_PLATING) {
        this.plating.push({
          id: this.nextPlatedId++,
          food: 'nuggets',
          quality: 'perfect',
          seasoning: 'devil_chili',
          bonusFree: true,
          popAnim: 1,
        });
        this.selectedPlatingIndex = this.plating.length - 1;
      }
    } else if (spec.kind === 'hundred_pigeon_raid') {
      const targetSlot = (step - 1) % MAX_CUSTOMERS;
      this.emitFx({
        type: 'feathers',
        xNorm: customerXNorm(targetSlot),
        yNorm: 0.38,
      });
      // Swoop & auto-fulfill 1 unfulfilled item on an active waiting customer
      for (const c of this.customers) {
        if (!c || c.leaving || c.satisfied) continue;
        const missing = c.items.find((it) => !it.fulfilled);
        if (missing) {
          missing.fulfilled = true;
          c.pulseTimer = 0.65;
          break;
        }
      }
    } else if (spec.kind === 'aurora_chip_nuke') {
      const chip = spec.featuredCards[(step - 1) % spec.featuredCards.length];
      if (chip) {
        this.cardGlowTimers[chip.id] = 1.5;
      }
    } else if (spec.kind === 'golden_oil_tower') {
      const fryerIdx = (step - 1) % MAX_FRYERS;
      if (this.fryers[fryerIdx]) {
        this.fryers[fryerIdx].chainFlash = 0.6;
      }
    }
  }

  private computeSpectacleBasePower(): number {
    let sum = this.getBoostedFoodPrice('cutlet');
    let count = 1;
    if (this.save.upgrades.unlock_drumstick_nuggets >= 1) {
      sum += this.getBoostedFoodPrice('drumstick') + this.getBoostedFoodPrice('nuggets');
      count += 2;
    }
    if (this.save.upgrades.unlock_burger >= 1 || this.getCardStacks('side_burger_empire') > 0) {
      sum += this.getBoostedFoodPrice('burger');
      count += 1;
    }
    if (this.sausages.unlocked) {
      sum += this.getBoostedFoodPrice('sausage') * 0.6;
    }
    if (this.drinks.plum_juice.unlocked) {
      sum += this.getBoostedFoodPrice('plum_juice') * 0.6;
    }
    return Math.min(ECONOMY_CAPS.maxBaseDishValue, sum / count);
  }

  private computeSpectacleChainPower(): number {
    const activeChain = this.computeCurrentChainMult();
    let totalActiveLevels = 0;
    for (const def of ROGUE_CARDS) {
      totalActiveLevels += this.getCardStacks(def.id);
    }
    const buildSynergyFloor = 1 + totalActiveLevels * 0.16;
    return Math.min(18, Math.max(1.2, activeChain, buildSynergyFloor));
  }

  private fireSpectacleClimax(spec: SpectacleState): void {
    spec.climaxFired = true;
    if (spec.kind === 'chili_street_takeover') {
      spec.streetRedness = 1;
    }

    const def = SPECTACLE_DEFINITIONS[spec.kind];
    const basePower = this.computeSpectacleBasePower();
    const coreMult = this.computeCoreMult(true);
    const chainPower = this.computeSpectacleChainPower();
    const priceCritMult = Math.min(120, Math.pow(1.22, this.priceBoosts.spice_crit_price ?? 0));
    const wealthCharm = this.activeTacticals.includes('double_wealth_charm') ? 1.6 : 1.0;
    const overclockBonus = this.overclockTimer > 0 ? 1.3 : 1.0;

    const rawPayout =
      basePower *
      0.22 *
      coreMult *
      chainPower *
      spec.currentMult *
      priceCritMult *
      wealthCharm *
      overclockBonus;

    const climaxPayout = Math.min(
      ECONOMY_CAPS.maxSpectaclePayout,
      Math.max(180, Math.round(rawPayout)),
    );

    spec.accumulatedPayout = climaxPayout;
    this.shiftEventBonus += climaxPayout;
    this.recomputeEarnings();

    this.emitAudio({ type: 'spectacle_climax', kind: spec.kind });
    this.emitAudio({ type: 'bullet_time_boom' });
    // Cascading chimes and three coin fountains, with a stronger central burst.
    for (let k = 0; k < 6; k++) {
      this.emitAudio({ type: 'coin_vacuum_ping', step: spec.maxSteps + k });
    }
    const sideCount = Math.floor(spec.climaxCoins * 0.3);
    const climaxCoinBursts: ReadonlyArray<{ xNorm: number; yNorm: number; count: number }> = [
      { xNorm: 0.24, yNorm: 0.3, count: sideCount },
      { xNorm: 0.5, yNorm: 0.26, count: spec.climaxCoins - sideCount * 2 },
      { xNorm: 0.76, yNorm: 0.3, count: sideCount },
    ];
    const climaxCoinValue = Math.max(1, Math.round(climaxPayout / spec.climaxCoins));
    for (const burst of climaxCoinBursts) {
      this.emitFx({
        type: 'coin_waterfall',
        xNorm: burst.xNorm,
        yNorm: burst.yNorm,
        count: burst.count,
        valuePerCoin: climaxCoinValue,
      });
    }
    this.emitFx({
      type: 'multiplier_avalanche',
      xNorm: 0.5,
      yNorm: 0.26,
      base: Math.round(basePower * coreMult),
      factors: [Number(chainPower.toFixed(1)), Number(spec.currentMult.toFixed(1))],
      total: climaxPayout,
      tag: `${def.icon} ${spec.title} 终极核爆!`,
    });
    this.emitFx({ type: 'firework_burst', xNorm: 0.28, yNorm: 0.22, color: def.accentColor });
    this.emitFx({ type: 'firework_burst', xNorm: 0.72, yNorm: 0.22, color: def.secondaryColor });
    this.emitFx({
      type: 'floating_text',
      xNorm: 0.5,
      yNorm: 0.18,
      text: `${def.icon} ${formatMult(spec.currentMult)} 奇观爆金 ${formatCNDelta(climaxPayout, true)}!!`,
      color: def.accentColor,
      big: true,
    });
    this.triggerShake(0.42, 7.5);

    // Auto-clear all active waiting customers cleanly in ecstatic celebration!
    for (let i = 0; i < this.customers.length; i++) {
      const c = this.customers[i];
      if (!c || c.leaving || c.satisfied) continue;
      for (const req of c.items) {
        req.fulfilled = true;
      }
      c.satisfied = true;
      c.leaving = true;
      c.mood = 'ecstatic';
      c.dialogue = '神仙奇观！太震撼了！';
      this.serveCount += 1;
      this.save.totalServed += 1;
      this.combo += 1;
      if (this.combo > this.maxCombo) {
        this.maxCombo = this.combo;
      }
      if (this.combo >= 5) this.unlockAchievement('combo_5');
      if (this.combo >= 10) this.unlockAchievement('combo_10');
      this.save.reputation += c.reputationReward;
      this.shiftRepDelta += c.reputationReward;
      this.emitFx({
        type: 'serve_arc',
        customerSlot: i,
        reward: Math.round(climaxPayout / 3),
        combo: this.combo,
        perfect: true,
      });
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

        this.recordInspectionStrike('burnt', fryerXNorm(index));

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
    // Zero-Deadlock: ALWAYS enters plating tray via Takeout Overflow Auto-Clear if tray is full!
    const platedIdx = this.pushPlatingItemWithOverflow(plated);

    // Positive Frenzy Heat buildup on pulls (🔥 狂热升温槽!)
    if (opts.fromOilChain || opts.autoSource === 'oil_chain') {
      this.addFrenzyHeat(18);
    } else if (effectiveQuality === 'perfect') {
      this.addFrenzyHeat(20);
    } else if (effectiveQuality === 'good') {
      this.addFrenzyHeat(14);
    } else {
      this.addFrenzyHeat(12);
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
      this.addUltCharge(5);
      this.emitAudio({ type: 'crisp_pull', perfect: true });
      this.emitFx({ type: 'crisp_burst', fryerIndex: index, perfect: true });

      // Gold Auto-Fryer Arm Lv.2 ×1.35 mechanical crisp bounty!
      if (opts.autoSource === 'auto_arm' && this.save.upgrades.auto_fryer_arm >= 2) {
        const armBounty = Math.max(
          5,
          Math.round(this.getBoostedFoodPrice(pulledFood) * 0.35 * Math.max(1, this.computeCoreMult(false) * 0.25)),
        );
        this.shiftEventBonus += armBounty;
        this.recomputeEarnings();
        this.emitFx({
          type: 'floating_text',
          xNorm: fryerXNorm(index),
          yNorm: 0.56,
          text: `🦾黄金臂 ${formatCNDelta(armBounty, true)}!`,
          color: '#ffe41e',
        });
      }

      if (isPhoenixRebirth) {
        this.emitAudio({ type: 'crit_burst' });
        this.emitFx({
          type: 'floating_text',
          xNorm: fryerXNorm(index),
          yNorm: 0.61,
          text: `黑金涅槃脆排!`,
          color: '#ff9f1c',
          big: true,
        });
      } else {
        this.emitFx({
          type: 'floating_text',
          xNorm: fryerXNorm(index),
          yNorm: 0.63,
          text: opts.fromOilChain
            ? `🔥连环爆锅! ${formatMult(this.oilChainMult)}`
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
          this.addFrenzyHeat(25);
        }
        if (isPhoenixRebirth || phoenixLv >= 3) {
          this.emitChainLink('blaze_phoenix_oil', 'fryer', index, '#ff6b35', '黑金涅槃!');
          if (phoenixLv >= 3) {
            // Lv.3 Gold Phoenix: elevates ALL other active fryers to perfect peak!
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
        overclockLv > 0 || (phoenixLv > 0 && (isPhoenixRebirth || phoenixLv >= 2)) || infernoLv >= 2;

      if (shouldSplash) {
        const splashAll = overclockLv >= 3 || (phoenixLv >= 3 && isPhoenixRebirth);
        const splashDelta =
          overclockLv >= 2
            ? 0.6
            : overclockLv === 1
              ? 0.45
              : phoenixLv > 0
                ? 0.45
                : 0.28;
        const splashCardId: RogueCardId =
          overclockLv > 0
            ? 'blaze_overclock'
            : phoenixLv > 0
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
            willPop ? `连环爆锅${formatMult(this.oilChainMult)}` : '热油溅射!',
          );

          if (willPop) {
            if (overclockLv >= 3) {
              const geyserBonus = Math.min(
                ECONOMY_CAPS.maxPigeonRainBonus,
                Math.round(35 * Math.max(1, this.computeCoreMult(false) * 0.35)),
              );
              this.shiftEventBonus += geyserBonus;
              this.recomputeEarnings();
              this.emitFx({
                type: 'coin_waterfall',
                xNorm: fryerXNorm(other.id),
                yNorm: 0.54,
                count: 10,
              });
              this.emitFx({
                type: 'floating_text',
                xNorm: fryerXNorm(other.id),
                yNorm: 0.52,
                text: `🔥金卡爆油泉 ${formatCNDelta(geyserBonus, true)}!`,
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

            // Lv.3 blaze_overclock also auto-drops into an empty fryer on chain pop!
            if (overclockLv >= 3) {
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

      // blaze_flash_fry Lv.1/2/3: auto-drop needed fried item into 1 empty fryer (no flour)!
      const flashLv = this.getCardStacks('blaze_flash_fry');
      if (flashLv > 0 && (flashLv >= 2 || this.flashFryCooldown <= 0)) {
        const freeSlot =
          this.fryers.find((f) => f.unlocked && f.food === null && f.id !== index) ??
          this.fryers.find((f) => f.unlocked && f.food === null);
        if (freeSlot) {
          const dropFood = this.pickNeededFriedForCustomers() ?? 'cutlet';
          const initProg = flashLv >= 2 ? 0.25 : 0;
          this.dropFoodIntoFryer(freeSlot, dropFood, {
            consumeFlour: false,
            initialProgress: initProg,
            silent: false,
          });
          if (flashLv === 1) {
            this.flashFryCooldown = 2.0;
          }
          if (flashLv >= 3) {
            this.addFrenzyHeat(12);
            const safeCap = Number((win.perfectEnd - 0.01).toFixed(4));
            for (const activeOther of this.fryers) {
              if (
                activeOther.id !== freeSlot.id &&
                activeOther.unlocked &&
                activeOther.food !== null &&
                activeOther.quality !== 'burnt' &&
                activeOther.progress < safeCap
              ) {
                activeOther.progress = Math.min(safeCap, activeOther.progress + 0.2);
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
          target.hookedStacks = Math.min(this.getMaxHookedStacks(), (target.hookedStacks ?? 0) + 1);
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
    const overclockLv = this.getCardStacks('blaze_overclock');
    const chainExpLv = this.getCardStacks('blaze_chain_explosion');
    this.oilChainCount += 1;

    let maxCap = overclockLv >= 3 ? 6.0 : overclockLv === 2 ? 3.5 : 2.0;
    if (chainExpLv >= 2) {
      maxCap = Math.max(maxCap, 8.0);
    } else if (chainExpLv === 1) {
      maxCap = Math.max(maxCap, 5.0);
    }

    const steps = [2.0, 3.5, 5.0, 6.0, 8.0];
    const nextMult = steps[Math.min(steps.length - 1, this.oilChainCount - 1)];
    this.oilChainMult = Math.min(maxCap, nextMult);
    this.oilChainTimer = chainExpLv >= 3 ? 8.0 : 8.5;

    if (isChainPop) {
      this.emitAudio({ type: 'oil_chain_pop', chainCount: this.oilChainCount });
    } else {
      this.emitAudio({ type: 'crit_burst' });
      this.emitChainLink(
        cardId,
        'fryer',
        fryerIndex,
        '#ffe41e',
        `爆油${formatMult(this.oilChainMult)}`,
      );
    }

    // 3-Chain Oil Explosion triggers Cinematic Bullet Time!
    if (this.oilChainCount >= 3) {
      this.triggerBulletTime(
        `🔥 三连爆油 · ${formatMult(this.oilChainMult)}!`,
        '满屏热油连锁大爆!',
        '#ff9f1c',
      );
    }

    // blaze_chain_explosion Lv.2+: every 3rd chain sprays coin waterfall!
    if (chainExpLv >= 2 && this.oilChainCount % 3 === 0) {
      const burstBonus = Math.min(
        ECONOMY_CAPS.maxPigeonRainBonus,
        Math.round(65 * Math.max(1, this.computeCoreMult(false) * 0.4)),
      );
      this.shiftEventBonus += burstBonus;
      this.recomputeEarnings();
      this.emitAudio({ type: 'crit_burst' });
      this.emitFx({ type: 'coin_waterfall', xNorm: 0.4, yNorm: 0.5, count: 18 });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.4,
        yNorm: 0.46,
        text: `💥三连爆油金雨! ${formatCNDelta(burstBonus, true)}`,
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
        yNorm: 0.21,
        text: hintText,
        color: '#ffb347',
      });
      return false;
    }

    const metrics = this.getOrCreateMetrics(customer.id);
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
            (this.save.upgrades.auto_seasoner >= 1 ? 6 : 0) +
            (this.starterId === 'devil_recipe' ? 4 : 0);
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
      return { ok: false, reason: '进货金不足' };
    }

    this.save.money -= cost;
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

  forceTriggerSpectacle(kind?: SpectacleKind): boolean {
    if (this.phase !== 'playing') return false;
    this.ultCharge = 0;
    this.ultReadyAnnounced = false;
    this.launchSpectacle(kind ?? this.getActiveSpectacleKind());
    return true;
  }

  setDebugFrenzyFull(): void {
    if (this.phase !== 'playing') return;
    this.frenzyHeat = 100;
    this.igniteOverclock();
  }

  forceFinishWaveToClose(): void {
    if (this.phase !== 'playing') return;
    this.queueRemaining = 0;
    this.pendingSpawns = [];
    this.spectacle = null;
    this.customers = [null, null, null];
    this.customerMetrics.clear();
    this.markShiftReadyToClose();
  }

  forceBossSeal(): RogueCardId | null {
    if (this.phase !== 'playing' || !this.boss || this.boss.id !== 'rascal_frenzy' || this.boss.defeated) {
      return null;
    }
    return this.applyBoss3CardSeal();
  }

  setDebugMoney(amount: number): void {
    if (!Number.isFinite(amount)) return;
    const clamped = Math.min(ECONOMY_CAPS.maxMoneyCap, Math.max(0, Math.floor(amount)));
    this.save.money = clamped;
    if (this.runActive) {
      this.syncActiveRunSave(
        this.phase === 'draft' || this.phase === 'shop' || this.phase === 'contract'
          ? this.phase
          : 'playing',
      );
    }
    saveGame(this.save);
  }

  setDebugShiftEarnings(amount: number): void {
    if (!Number.isFinite(amount)) return;
    const target = Math.min(ECONOMY_CAPS.maxMoneyCap, Math.max(0, Math.floor(amount)));
    const nonEvent =
      this.shiftGrossIncome + this.shiftTipIncome + this.shiftContractBonus - this.wastePenalty;
    this.shiftEventBonus = target - nonEvent;
    this.recomputeEarnings();
  }

  addDebugMoney(amount: number): void {
    const delta = Math.floor(amount);
    if (!Number.isFinite(delta)) return;
    this.save.money = Math.min(ECONOMY_CAPS.maxMoneyCap, Math.max(0, this.save.money + delta));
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
    this.bulletTime.cooldown = 0;
    if (this.shiftEarnings < halfTarget) {
      this.setDebugShiftEarnings(halfTarget);
    }
    if (this.boss && this.boss.phase === 1 && !this.boss.defeated) {
      this.enterBossPhase2();
    }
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
    this.setDebugShiftEarnings(Math.max(this.shiftEarnings, this.boss.target));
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
    this.emitFx({ type: 'coin_waterfall', xNorm: 0.5, yNorm: 0.36, count: 22 });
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
      // flex_midas_tray Lv.3: Takeout Overflow pays 120% (vs 50% normal)!
      const midasRate = this.getCardStacks('flex_midas_tray') >= 3 ? 1.2 : 0.5;
      const payout = Math.max(5, Math.round(this.getBoostedFoodPrice(removed.food) * midasRate));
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
        text: `🛵顺风外卖 ${formatCNDelta(payout, true)}`,
        color: '#38e2f2',
      });
    }

    this.plating.push(item);
    this.selectedPlatingIndex = this.plating.length - 1;
    this.refreshPlatingMatchedFlags();
    return this.plating.length - 1;
  }

  // ==================== Internal Order Delivery & v5 Multiplicative Bounded Economy ====================

  private getCardCoreMult(
    cardId: RogueCardId,
    level: number,
    ctx?: {
      isPerfectOrder: boolean;
      hasPerfectItems: boolean;
      seasonedItems: number;
      friedOrBurgerTotal: number;
      phoenixItems: number;
    },
  ): number {
    if (level <= 0) return 1.0;
    const lv = Math.min(3, Math.max(1, level));
    const isPerfect = ctx ? ctx.isPerfectOrder : true;
    const hasPerfect = ctx ? ctx.hasPerfectItems : true;
    const hasSeasoned = ctx ? ctx.seasonedItems > 0 : true;
    const hasFriedOrBurger = ctx ? ctx.friedOrBurgerTotal > 0 : true;
    const hasPhoenix = ctx ? ctx.phoenixItems > 0 : false;

    switch (cardId) {
      case 'blaze_overclock':
        return ([1, 1.35, 1.75, 2.4] as const)[lv];
      case 'blaze_chain_explosion':
        return ([1, 1.8, 2.8, 4.5] as const)[lv];
      case 'blaze_flash_fry':
        return ([1, 1.4, 2.0, 3.2] as const)[lv];
      case 'blaze_razor_edge':
        if (isPerfect) return ([1, 2.2, 3.4, 5.2] as const)[lv];
        if (hasPerfect) return ([1, 1.5, 2.2, 3.2] as const)[lv];
        return 1.0;
      case 'blaze_phoenix_oil': {
        const base = ([1, 2.8, 4.2, 6.5] as const)[lv];
        return hasPhoenix ? base * 1.25 : base;
      }
      case 'spice_contagion':
        return ([1, 1.35, 1.7, 2.3] as const)[lv];
      case 'spice_devil_fever':
        return ([1, 1.8, 2.8, 4.4] as const)[lv];
      case 'spice_plum_soothe':
        return ([1, 1.45, 2.1, 3.3] as const)[lv];
      case 'spice_double_dust':
        return hasSeasoned ? ([1, 1.5, 2.3, 3.5] as const)[lv] : 1.0;
      case 'spice_king_formula':
        return ([1, 2.8, 4.4, 6.8] as const)[lv];
      case 'side_pigeon_bounty':
        return ([1, 1.35, 1.75, 2.5] as const)[lv];
      case 'side_king_turbo':
        return ([1, 1.8, 2.9, 4.6] as const)[lv];
      case 'side_chaos_tamer':
        return ([1, 2.8, 4.3, 6.6] as const)[lv];
      case 'side_sausage_tycoon':
        return ([1, 1.45, 2.1, 3.2] as const)[lv];
      case 'side_iced_combo':
        return ([1, 1.45, 2.2, 3.4] as const)[lv];
      case 'side_burger_empire':
        return ([1, 1.8, 2.8, 4.3] as const)[lv];
      case 'flex_express_bag':
        return ([1, 1.9, 3.0, 4.8] as const)[lv];
      case 'curse_glass_patience':
        return ([1, 2.1, 3.2, 4.8] as const)[lv];
      case 'curse_inferno_vat':
        return hasFriedOrBurger ? ([1, 2.2, 3.4, 5.0] as const)[lv] : 1.0;
      case 'curse_spicy_tyrant':
        return ([1, 1.9, 2.9, 4.3] as const)[lv];
      case 'curse_greed_bell':
        if (lv >= 3) {
          return Math.min(
            ECONOMY_CAPS.maxGreedInterestMult,
            1 + Math.log10(Math.max(10, this.save.money)) * 0.3,
          );
        }
        return lv === 2 ? 1.95 : 1.45;
      case 'flex_combo_surge':
        return ([1, 1.4, 2.0, 3.2] as const)[lv];
      case 'flex_rain_gold':
        return !ctx || this.isRainGoldActive() ? ([1, 1.6, 2.4, 3.8] as const)[lv] : 1.0;
      case 'flex_midas_tray':
        return ([1, 1.7, 2.6, 4.0] as const)[lv];
    }
  }

  private computeCoreMult(
    forSpectacle: boolean,
    ctx?: {
      isPerfectOrder: boolean;
      hasPerfectItems: boolean;
      seasonedItems: number;
      friedOrBurgerTotal: number;
      phoenixItems: number;
    },
  ): number {
    const neonLv = Math.max(0, Math.min(3, this.save.upgrades.neon_sign));
    let mult = NEON_REVENUE_MULT[neonLv];
    if (this.save.upgrades.helper_king >= 2) {
      mult *= 1.08;
    }

    for (const def of ROGUE_CARDS) {
      const lv = this.getCardStacks(def.id);
      if (lv <= 0) continue;
      mult *= this.getCardCoreMult(def.id, lv, forSpectacle ? undefined : ctx);
    }

    return Math.min(ECONOMY_CAPS.maxCoreMult, Math.max(1.0, mult));
  }

  private computeCurrentChainMult(hookedCount = 0): number {
    const contagionLv = this.getCardStacks('spice_contagion');
    const kingFormulaLv = this.getCardStacks('spice_king_formula');
    const icedLv = this.getCardStacks('side_iced_combo');
    const bountyLv = this.getCardStacks('side_pigeon_bounty');

    const oilChainApplied = Math.max(1.0, this.oilChainMult);

    const maxHooked = this.getMaxHookedStacks();
    const clampedHooked = Math.min(maxHooked, Math.max(0, hookedCount));
    const perHooked = (contagionLv >= 2 ? 0.7 : 0.45) * (kingFormulaLv >= 3 ? 2.0 : 1.0);
    const hookedMult = Math.min(10.0, 1 + clampedHooked * perHooked);

    const isIceFireSynergy = icedLv >= 2 && this.smokeStacks > 0 && this.freshStacks > 0;
    const iceFireMult = isIceFireSynergy
      ? Math.min(10.0, (1 + this.smokeStacks * 0.25) * (1 + this.freshStacks * 0.28))
      : Math.min(6.0, 1 + this.smokeStacks * 0.25 + this.freshStacks * 0.28);

    let pigeonAuraMult = 1.0;
    if (this.pigeonKingTier > 0) {
      pigeonAuraMult = bountyLv >= 3 ? 8.0 : bountyLv === 2 ? 5.0 : 3.2;
    } else if (this.pigeonWorkers > 0) {
      pigeonAuraMult = Math.pow(1.35, Math.min(3, this.pigeonWorkers));
    }

    return Math.min(
      ECONOMY_CAPS.maxChainMult,
      oilChainApplied * hookedMult * iceFireMult * pigeonAuraMult,
    );
  }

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
        yNorm: 0.21,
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
    const sausageLv = this.getCardStacks('side_sausage_tycoon');
    const icedLv = this.getCardStacks('side_iced_combo');
    const burgerEmpLv = this.getCardStacks('side_burger_empire');
    const expressLv = this.getCardStacks('flex_express_bag');
    const contagionLv = this.getCardStacks('spice_contagion');
    const devilFeverLv = this.getCardStacks('spice_devil_fever');
    const plumSootheLv = this.getCardStacks('spice_plum_soothe');
    const kingFormulaLv = this.getCardStacks('spice_king_formula');
    const tyrantLv = this.getCardStacks('curse_spicy_tyrant');
    const comboSurgeLv = this.getCardStacks('flex_combo_surge');
    const midasLv = this.getCardStacks('flex_midas_tray');

    // Boss 2 Rule Rewrite check: Non-perfect fried/burger order pays ¥0 + +20 grudge!
    const isBoss2Rejected = Boolean(
      this.boss?.id === 'overtime_workers' &&
        !this.boss.defeated &&
        friedOrBurgerTotal > 0 &&
        !isPerfectOrder,
    );

    if (isBoss2Rejected && this.boss) {
      this.boss.grudge = Math.min(100, this.boss.grudge + 20);
      this.boss.grudgeAlertTimer = 2.0;
      this.serveCount += 1;
      this.save.totalServed += 1;
      customer.satisfied = false;
      customer.leaving = true;
      customer.mood = 'angry';
      customer.dialogue = '不是完美金脆，一分钱不给！';
      if (this.getCardStacks('side_king_turbo') < 3) {
        this.combo = 0;
      }
      this.emitAudio({ type: 'grudge_zap' });
      this.emitFx({ type: 'grudge_pulse', customerSlot: slotIndex });
      this.emitFx({
        type: 'floating_text',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.21,
        text: '💢 非完美金脆 收益归零！(¥0)',
        color: '#ff3b6b',
        big: true,
      });
      return;
    }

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

    // Positive Frenzy heat & Spectacle Ult charge on serve!
    this.addFrenzyHeat(10);
    this.addUltCharge(6);
    if (razorLv >= 3 && (isPerfectOrder || metrics.perfectItems > 0)) {
      this.addUltCharge(16);
    }
    if (tyrantLv >= 3 && metrics.hasDevilChili) {
      this.addUltCharge(14);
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
      if (sausageLv >= 2 && (sausageLv >= 3 || this.rng() < 0.65)) {
        flatBonus += 22;
      }
      this.emitChainLink('side_sausage_tycoon', 'customer', slotIndex, '#ff7043', `烟火+${addSmoke}`);
    }
    if (sausageLv > 0 && metrics.sausagesServed > 0) {
      flatBonus += 10 * sausageLv * metrics.sausagesServed;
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
      flatBonus += (burgerEmpLv >= 2 ? 32 : 20) * metrics.burgersServed;
      this.smokeStacks = Math.min(maxIceFireCap, this.smokeStacks + 2 * metrics.burgersServed);
      if (burgerEmpLv >= 2) {
        this.freshStacks = Math.min(maxIceFireCap, this.freshStacks + 1);
      }
      this.emitChainLink('side_burger_empire', 'customer', slotIndex, '#ffd166', '汉堡+2烟火');
    }

    // === v5.0 BALATRO-GRADE 3-BUCKET MULTIPLICATIVE BOUNDED ECONOMY ===
    const maxOrderBase = ECONOMY_CAPS.maxBaseDishValue * Math.max(1, customer.items.length);
    const baseReward = Math.min(maxOrderBase, Math.max(1, customer.baseReward));

    // Bucket 1: coreMult (MULTIPLICATIVE across up to 6 non-sealed cards & Neon Sign, capped <= 140.0)
    const coreMult = this.computeCoreMult(false, {
      isPerfectOrder,
      hasPerfectItems: metrics.perfectItems > 0,
      seasonedItems: metrics.seasonedItems,
      friedOrBurgerTotal,
      phoenixItems: metrics.phoenixItems,
    });

    if (razorLv > 0 && (isPerfectOrder || metrics.perfectItems > 0)) {
      const razorMult = this.getCardCoreMult('blaze_razor_edge', razorLv, {
        isPerfectOrder,
        hasPerfectItems: metrics.perfectItems > 0,
        seasonedItems: metrics.seasonedItems,
        friedOrBurgerTotal,
        phoenixItems: metrics.phoenixItems,
      });
      this.emitAudio({ type: 'crit_burst' });
      this.emitChainLink(
        'blaze_razor_edge',
        'customer',
        slotIndex,
        '#ff595e',
        `${formatMult(razorMult)}暴击!`,
      );
    }

    // Bucket 2: chainMult (oilChain × hooked × iceFire × pigeonAura, capped <= 48.0)
    const oilChainApplied = Math.max(1.0, this.oilChainMult);
    const hookedCount = Math.min(this.getMaxHookedStacks(), customer.hookedStacks ?? 0);
    const isIceFireSynergy = icedLv >= 2 && this.smokeStacks > 0 && this.freshStacks > 0;
    const chainMult = this.computeCurrentChainMult(hookedCount);

    // Bucket 3: burstMult (Quality × Combo × Fever × Overclock × Ult × WealthCharm × PriceCrit × BossRule, capped <= 22.0)
    let qualityMult = 1.0;
    if (isPerfectOrder) {
      qualityMult = 1.25;
      if (this.starterId === 'classic_flame') {
        qualityMult *= 1.15;
      }
      if (this.activeContract === 'vlogger_night') {
        qualityMult *= 1.45;
      }
    } else if (metrics.perfectItems > 0 && metrics.overcookedItems === 0) {
      qualityMult = 1.12;
    } else if (metrics.overcookedItems > 0) {
      qualityMult = 0.85;
    }

    const comboStep = glassLv >= 2 ? 0.05 : glassLv === 1 ? 0.04 : 0.02;
    const comboCap = glassLv >= 2 ? 0.75 : glassLv === 1 ? 0.55 : 0.3;
    const baseComboAdd = Math.min(comboCap, Math.max(0, this.combo - 1) * comboStep);
    const surgePerCombo =
      comboSurgeLv >= 3 ? 0.24 : comboSurgeLv === 2 ? 0.16 : comboSurgeLv === 1 ? 0.1 : 0;
    const surgeCap =
      comboSurgeLv >= 3 ? 4.0 : comboSurgeLv === 2 ? 2.6 : comboSurgeLv === 1 ? 1.6 : 0;
    const comboSurgeAdd =
      surgePerCombo > 0 ? Math.min(surgeCap, surgePerCombo * this.combo) : 0;
    const comboMult = 1 + baseComboAdd + comboSurgeAdd;

    const feverMult = this.feverTimer > 0 ? 1.35 : 1.0;
    const overclockMult = this.overclockTimer > 0 ? 1.5 : 1.0;
    const ultMult = this.ultActiveTimer > 0 ? 1.5 : 1.0;
    const wealthCharmMult = this.activeTacticals.includes('double_wealth_charm') ? 1.6 : 1.0;
    const priceCritMult = Math.pow(1.22, this.priceBoosts.spice_crit_price ?? 0);

    // Boss 1 & Boss 2 Rule Rewrites!
    let bossRuleMult = 1.0;
    let bossRuleTag = '';
    if (this.boss && !this.boss.defeated) {
      if (this.boss.id === 'college_horde') {
        if (customer.items.length === 1 && this.combo < 3) {
          bossRuleMult = 0.5;
          bossRuleTag = '🎓 散单 ×0.5';
        } else if (customer.items.length >= 2 || this.combo >= 3) {
          bossRuleMult = 2.5;
          bossRuleTag = '🎓 宿舍拼单暴击 ×2.5!';
        }
      } else if (this.boss.id === 'overtime_workers') {
        if (isPerfectOrder || (friedOrBurgerTotal === 0 && metrics.drinksServed > 0)) {
          const phase2GrudgeBoost =
            this.boss.phase === 2 && this.boss.phase2Timer > 0
              ? Math.min(1.0, this.boss.grudge / 100)
              : 0;
          bossRuleMult = 3.0 + phase2GrudgeBoost;
          bossRuleTag = `💼 怨气转化 ${formatMult(bossRuleMult)}!`;
        }
      }
    }

    const burstMult = Math.min(
      ECONOMY_CAPS.maxBurstMult,
      qualityMult *
        comboMult *
        feverMult *
        overclockMult *
        ultMult *
        wealthCharmMult *
        priceCritMult *
        bossRuleMult,
    );

    // Combined Bounded Multiplier (hard-capped <= ECONOMY_CAPS.maxTotalMult = 40,000)
    const totalMult = Math.min(ECONOMY_CAPS.maxTotalMult, coreMult * chainMult * burstMult);

    // Flat card perks & utility effects
    if (tyrantLv > 0) {
      flatBonus += tyrantLv >= 3 ? 90 : tyrantLv === 2 ? 55 : 30;
    }

    if (kingFormulaLv > 0) {
      this.healAllWaitingCustomers(5, customer.id);
    }

    if (comboSurgeLv > 0 && this.combo >= (comboSurgeLv >= 2 ? 3 : 5)) {
      this.healAllWaitingCustomers(comboSurgeLv >= 2 ? 4 : 3, customer.id);
    }

    if (glassLv >= 3) {
      this.healAllWaitingCustomers(2.5, customer.id);
    }

    if (expressLv > 0 && customer.items.length >= 2) {
      flatBonus += 25;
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
      Math.max(1, Math.round(baseReward * totalMult + baseTip * rainTipMult + flatBonus)),
    );

    // Picky customer served non-perfect item: halve bonus tip above baseReward & deny viral buff!
    if (metrics.failedRequirePerfect) {
      const tipAboveBase = Math.max(0, orderPayout - baseReward);
      orderPayout = Math.min(
        ECONOMY_CAPS.maxSingleOrderPayout,
        baseReward + Math.floor(tipAboveBase * 0.5),
      );
    }

    // Event bonuses (scaled smoothly by Act)
    const actScale = this.getActBonusScale();
    let orderEventBonus = 0;
    const isRushRider =
      customer.archetype === 'rider' &&
      (this.activeEvent?.id === 'delivery_rush' || this.rushRiderIds.has(customer.id));
    if (isRushRider) {
      orderEventBonus += Math.round(25 * actScale);
    }
    if (this.activeEvent?.id === 'power_flicker') {
      orderEventBonus += Math.round(12 * actScale);
    }
    const isPatrolUncle = this.patrolCustomerIds.has(customer.id);
    if (isPatrolUncle) {
      orderEventBonus += Math.round(25 * actScale);
    }

    // Per-order contract multipliers/bonuses
    let orderContractBonus = 0;
    const contractDef = this.activeContract ? NIGHT_CONTRACTS[this.activeContract] : null;
    if (contractDef && contractDef.tipBonus > 0) {
      orderContractBonus += Math.round(orderPayout * contractDef.tipBonus);
    }
    if (this.activeContract === 'chili_fiesta' && metrics.hasDevilChili) {
      orderContractBonus += Math.round(orderPayout * 0.15);
    }
    if (this.activeContract === 'king_parade' && customer.items.length >= 2) {
      orderContractBonus += Math.round(orderPayout * 0.15);
    }

    // Enforce single-order grand ceiling <= ECONOMY_CAPS.maxSingleOrderPayout (¥5亿)
    const totalRawOrder = orderPayout + orderEventBonus + orderContractBonus;
    if (totalRawOrder > ECONOMY_CAPS.maxSingleOrderPayout) {
      const scaleDown = ECONOMY_CAPS.maxSingleOrderPayout / totalRawOrder;
      orderPayout = Math.floor(orderPayout * scaleDown);
      orderEventBonus = Math.floor(orderEventBonus * scaleDown);
      orderContractBonus = Math.floor(orderContractBonus * scaleDown);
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

    if (totalDisplayedReward >= 80 || totalMult >= 2.5 || this.combo >= 3) {
      const coinCount = Math.min(26, Math.max(6, Math.floor(Math.log10(Math.max(10, totalDisplayedReward)) * 5)));
      this.emitFx({
        type: 'coin_waterfall',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.34,
        count: coinCount,
        valuePerCoin: Math.max(1, Math.round(totalDisplayedReward / coinCount)),
      });
    }

    // Balatro-style Multiplier Avalanche popup when totalMult >= 1.8 OR total >= 60!
    if (totalMult >= 1.8 || totalDisplayedReward >= 60) {
      const factors: number[] = [];
      if (coreMult > 1.05) factors.push(Number(coreMult.toFixed(1)));
      if (chainMult > 1.05) factors.push(Number(chainMult.toFixed(1)));
      if (burstMult > 1.05) factors.push(Number(burstMult.toFixed(1)));

      const displayFactors =
        factors.length > 0 ? factors.slice(0, 3) : [Number(totalMult.toFixed(1))];
      const tag =
        bossRuleTag ||
        (this.overclockTimer > 0
          ? '🔥 超频爆金暴击!'
          : this.ultActiveTimer > 0
            ? '⚡ 奇观余韵暴击!'
            : oilChainApplied > 1
              ? '🔥 爆油乘区暴击!'
              : isIceFireSynergy
                ? '🎆 冰火协同雪崩!'
                : hookedCount > 0
                  ? '🌶️ 香气上头暴击!'
                  : this.pigeonKingTier > 0
                    ? '👑 鸽王暴富!'
                    : '✨ 乘区大暴击!');

      this.emitFx({
        type: 'multiplier_avalanche',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.21,
        base: baseReward,
        factors: displayFactors,
        total: totalDisplayedReward,
        tag,
      });
    }

    // Single-Order Mega Burst triggers Cinematic Bullet Time!
    if (totalMult >= 12.0 || totalDisplayedReward >= Math.max(400, this.getEffectiveNightQuota() * 0.4)) {
      this.triggerBulletTime(
        `⚡ 满堂爆金 · ${formatMult(totalMult)}!`,
        `${formatCNDelta(totalDisplayedReward, true)} 超级大爆!`,
        '#ffe41e',
      );
    }

    if (metrics.failedRequirePerfect) {
      this.emitFx({
        type: 'floating_text',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.21,
        text: `火候差了点! ${formatCNDelta(totalDisplayedReward, true)}`,
        color: '#ff9f43',
      });
    } else if (bossRuleMult === 0.5) {
      this.emitFx({
        type: 'floating_text',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.21,
        text: `🎓 散单×0.5 ${formatCNDelta(totalDisplayedReward, true)}`,
        color: '#ff9f43',
      });
    } else {
      this.emitFx({
        type: 'floating_text',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.21,
        text:
          this.combo >= 3
            ? `${formatCNDelta(totalDisplayedReward, true)}  x${this.combo}连击!`
            : formatCNDelta(totalDisplayedReward, true),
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
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.21,
        text: '博主爆红! FEVER 12s!',
        color: '#ff4e88',
        big: true,
      });
    } else if (customer.archetype === 'critic' && isPerfectOrder) {
      this.feverTimer = Math.max(this.feverTimer, 10);
      this.emitAudio({ type: 'fever_start' });
      this.emitFx({
        type: 'floating_text',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.21,
        text: '食神盛赞! FEVER 10s!',
        color: '#ffe41e',
        big: true,
      });
    }

    // === flex_combo_surge Lv.3: Every 5th combo explodes coin waterfall! ===
    if (comboSurgeLv >= 3 && this.combo > 0 && this.combo % 5 === 0) {
      const surgeBonus = Math.min(
        ECONOMY_CAPS.maxPigeonRainBonus,
        Math.round(50 * Math.max(1, coreMult * 0.4)),
      );
      this.shiftEventBonus += surgeBonus;
      this.recomputeEarnings();
      this.emitFx({ type: 'firework_burst', xNorm: 0.5, yNorm: 0.24, color: '#ffe41e' });
      this.emitFx({ type: 'coin_waterfall', xNorm: 0.5, yNorm: 0.34, count: 16 });
      this.emitFx({
        type: 'floating_text',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.21,
        text: `🎯 ${this.combo}连击礼花! ${formatCNDelta(surgeBonus, true)}`,
        color: '#ffe41e',
        big: true,
      });
      this.emitChainLink('flex_combo_surge', 'customer', slotIndex, '#ffe41e', '连击礼花!');
    }

    // === 🕊️ Golden Crown Pigeon King Coin Waterfall on EVERY serve! ===
    if (this.pigeonKingTier > 0) {
      const bountyLv = this.getCardStacks('side_pigeon_bounty');
      const rainBase = bountyLv >= 2 ? 32 : 25;
      const dualKingMult = this.getCardStacks('side_king_turbo') >= 3 ? 2 : 1;
      const buildScale = Math.max(1, coreMult * 0.35);
      const rawRain = Math.round(
        (rainBase * Math.min(6, this.pigeonKingTier) + this.kingRainExtraBonus) *
          dualKingMult *
          buildScale,
      );
      const rain = Math.min(ECONOMY_CAPS.maxPigeonRainBonus, rawRain);
      this.shiftEventBonus += rain;
      this.recomputeEarnings();
      this.pigeonLastActionText = `👑 鸽王金币瀑布 ${formatCNDelta(rain, true)}!`;
      this.pigeonActionFlashTimer = 1.5;
      this.emitFx({
        type: 'coin_waterfall',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.32,
        count: 16,
      });
      this.emitFx({
        type: 'floating_text',
        xNorm: customerXNorm(slotIndex),
        yNorm: 0.42,
        text: `👑 鸽王金币雨 ${formatCNDelta(rain, true)}!`,
        color: '#ffe41e',
        big: true,
      });
      this.emitChainLink('side_pigeon_bounty', 'customer', slotIndex, '#ffe41e', `金币雨${formatCNDelta(rain, true)}`);
    }

    // === 🌶️ spice_plum_soothe: Heal + hookedStacks (+ DOUBLE at Lv.3!) ===
    if (plumSootheLv > 0 && metrics.hasPlumOrCumin) {
      const healSec = plumSootheLv >= 2 ? 12 : 8;
      this.healAllWaitingCustomers(healSec, customer.id);
      if (plumSootheLv >= 2 && this.boss?.id === 'overtime_workers' && !this.boss.defeated) {
        this.boss.grudge = Math.max(0, this.boss.grudge - 30);
      }
      const maxHooked = this.getMaxHookedStacks();
      for (const other of this.customers) {
        if (!other || other.leaving || other.satisfied || other.id === customer.id) continue;
        if (plumSootheLv >= 3) {
          other.hookedStacks = Math.min(maxHooked, Math.max(1, other.hookedStacks ?? 0) * 2);
        } else {
          const add = plumSootheLv >= 2 ? 2 : 1;
          other.hookedStacks = Math.min(maxHooked, (other.hookedStacks ?? 0) + add);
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

    // === 🎆 冰火套餐雪崩流: Fireworks Avalanche Detonation ===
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
      keepStacksRatio = 0.65;
    }

    if (shouldFirework) {
      this.triggerFireworkAvalanche(slotIndex, baseReward, coreMult, chainMult, keepStacksRatio);
    }

    // === Boss Night Mechanics (Dorm Party, Grudge Cure, Boss 3 Card Seal every 4 serves!) ===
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
    const maxHooked = this.getMaxHookedStacks();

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
      target.hookedStacks = Math.min(maxHooked, (target.hookedStacks ?? 0) + addStacks);
      target.aromaFlashTimer = 1.4;
      if (contagionLv >= 2) {
        target.patience = Math.min(target.maxPatience, target.patience + 6);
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
      this.shiftEventBonus += Math.round(16 * this.getActBonusScale());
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
            yNorm: 0.21,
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
    activeCoreMult: number,
    activeChainMult: number,
    keepStacksRatio?: number,
  ): void {
    const expressLv = Math.max(1, this.getCardStacks('flex_express_bag'));
    const comboFactor = Math.min(4.0, Math.max(1.2, Number((1 + this.combo * 0.12).toFixed(2))));
    const chainFactor = Math.min(
      ECONOMY_CAPS.maxChainMult,
      Math.max(1.2, Number(activeChainMult.toFixed(2))),
    );
    const lvFactor = 1 + (expressLv - 1) * 0.35;
    const priceCritMult = Math.min(20, Math.pow(1.22, this.priceBoosts.spice_crit_price ?? 0));
    const wealthMult = this.activeTacticals.includes('double_wealth_charm') ? 1.6 : 1.0;

    const baseFire = Math.min(600, Math.max(20, Math.round(baseOrderReward * 0.55)));
    const rawFire =
      baseFire *
      Math.max(1, activeCoreMult * 0.5) *
      comboFactor *
      chainFactor *
      lvFactor *
      wealthMult *
      priceCritMult;
    const fireworkBonus = Math.min(ECONOMY_CAPS.maxFireworkBonus, Math.round(rawFire));

    this.shiftEventBonus += fireworkBonus;
    this.recomputeEarnings();

    const intensity = Math.min(5, Math.max(1, Math.ceil(chainFactor + this.combo / 4)));
    this.emitAudio({ type: 'firework_avalanche', intensity });
    this.emitFx({ type: 'firework_burst', xNorm: 0.28, yNorm: 0.22, color: '#ffe41e' });
    this.emitFx({ type: 'firework_burst', xNorm: 0.52, yNorm: 0.18, color: '#ff4e88' });
    this.emitFx({ type: 'firework_burst', xNorm: 0.74, yNorm: 0.24, color: '#38e2f2' });
    this.emitFx({ type: 'coin_waterfall', xNorm: customerXNorm(slotIndex), yNorm: 0.3, count: 22 });
    this.emitFx({
      type: 'multiplier_avalanche',
      xNorm: customerXNorm(slotIndex),
      yNorm: 0.21,
      base: Math.round(baseFire * Math.max(1, activeCoreMult * 0.5)),
      factors: [comboFactor, Number(chainFactor.toFixed(1))],
      total: fireworkBonus,
      tag: '🎆 冰火乘区烟花结算!',
    });

    const triggerCard: RogueCardId =
      this.getCardStacks('flex_express_bag') > 0
        ? 'flex_express_bag'
        : this.getCardStacks('side_burger_empire') >= 3
          ? 'side_burger_empire'
          : 'side_sausage_tycoon';
    this.emitChainLink(
      triggerCard,
      'customer',
      slotIndex,
      '#ff4e88',
      `烟花${formatCNDelta(fireworkBonus, true)}!`,
    );

    if (this.getCardStacks('side_iced_combo') >= 3) {
      this.addUltCharge(22);
    }
    if (this.getCardStacks('flex_express_bag') >= 3) {
      this.addUltCharge(18);
    }

    if (keepStacksRatio !== undefined) {
      this.smokeStacks = Math.ceil(this.smokeStacks * keepStacksRatio);
      this.freshStacks = Math.ceil(this.freshStacks * keepStacksRatio);
    }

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
      this.emitAudio({ type: 'boss_progress' });
      if (customer.archetype === 'boss_student') {
        this.boss.dormChain += 1;
        if (this.boss.dormChain >= 3) {
          this.boss.dormChain = 0;
          this.boss.dormPartyFlash = 2.5;
          const dormBonus = Math.min(
            ECONOMY_CAPS.maxPigeonRainBonus,
            Math.round(120 * Math.max(1, this.computeCoreMult(false) * 0.35)),
          );
          this.shiftEventBonus += dormBonus;
          this.recomputeEarnings();
          this.healAllWaitingCustomers(8, customer.id);
          this.emitAudio({ type: 'crit_burst' });
          this.emitFx({ type: 'coin_waterfall', xNorm: 0.5, yNorm: 0.42, count: 20 });
          this.emitFx({ type: 'heal_wave', xNorm: 0.5, yNorm: 0.42 });
          this.emitFx({
            type: 'floating_text',
            xNorm: 0.5,
            yNorm: 0.25,
            text: `🎓 宿舍团建狂欢! ${formatCNDelta(dormBonus, true)}!`,
            color: '#38e2f2',
            big: true,
          });
        }
      }
      return;
    }

    if (this.boss.id === 'overtime_workers') {
      const hasPerfect = isPerfectOrder || metrics.perfectItems > 0;
      const hasDrink = metrics.drinksServed > 0;
      if (hasPerfect || hasDrink) {
        this.boss.grudge = 0;
        this.healAllWaitingCustomers(6, customer.id);
        this.emitAudio({ type: 'heal_chime' });
        this.emitAudio({ type: 'boss_progress' });
        this.emitFx({ type: 'heal_wave', xNorm: customerXNorm(slotIndex), yNorm: 0.4 });
        this.emitFx({
          type: 'floating_text',
          xNorm: customerXNorm(slotIndex),
          yNorm: 0.24,
          text: '✨ 完美金脆治愈社畜 ×3.0！',
          color: '#4be37d',
          big: true,
        });
      }
      return;
    }

    if (this.boss.id === 'rascal_frenzy') {
      this.emitAudio({ type: 'boss_progress' });
      // Boss 3 Rule Rewrite: Seal 1 equipped card for 4 serves every 4 unsealed serves!
      if (this.boss.sealedCardId !== null) {
        this.boss.sealedServesRemaining = Math.max(0, this.boss.sealedServesRemaining - 1);
        if (this.boss.sealedServesRemaining === 0) {
          const prevId = this.boss.sealedCardId;
          this.boss.sealedCardId = null;
          this.boss.servesUntilNextSeal = 4;
          const cardName = ROGUE_CARD_MAP[prevId]?.name ?? prevId;
          this.emitAudio({ type: 'heal_chime' });
          this.emitFx({
            type: 'floating_text',
            xNorm: 0.5,
            yNorm: 0.28,
            text: `🔓 封条解除！【${cardName}】恢复生效！`,
            color: '#4be37d',
            big: true,
          });
        }
      } else {
        this.boss.servesUntilNextSeal = Math.max(0, this.boss.servesUntilNextSeal - 1);
        if (this.boss.servesUntilNextSeal === 0) {
          this.boss.servesUntilNextSeal = 4;
          this.applyBoss3CardSeal();
        }
      }
    }
  }

  private applyBoss3CardSeal(): RogueCardId | null {
    if (!this.boss || this.boss.id !== 'rascal_frenzy' || this.boss.defeated) {
      return null;
    }
    // side_chaos_tamer Lv.3 grants full immunity to Boss 3 card seal!
    if (this.getRawCardStacks('side_chaos_tamer') >= 3) {
      this.emitAudio({ type: 'heal_chime' });
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.5,
        yNorm: 0.28,
        text: '📣 熊孩子克星哨免疫封条！',
        color: '#ffe41e',
        big: true,
      });
      return null;
    }

    const ownedIds = (Object.keys(this.cards) as RogueCardId[]).filter(
      (id) => (this.cards[id] ?? 0) > 0,
    );
    if (ownedIds.length === 0) {
      return null;
    }

    const pickedId = this.pickRandom(ownedIds);
    this.boss.sealedCardId = pickedId;
    this.boss.sealedServesRemaining = 4;
    const cardName = ROGUE_CARD_MAP[pickedId]?.name ?? pickedId;

    this.emitAudio({ type: 'card_seal' });
    this.emitFx({ type: 'card_sealed_fx', cardId: pickedId });
    this.emitFx({
      type: 'floating_text',
      xNorm: 0.5,
      yNorm: 0.28,
      text: `📜 熊孩子贴封条！【${cardName}】禁用 4 单！`,
      color: '#ff4e88',
      big: true,
    });
    return pickedId;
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
      this.boss.phase2Timer = 18.0;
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
    this.boss.sealedCardId = null;
    this.boss.sealedServesRemaining = 0;
    this.rascals[0].active = false;
    this.rascals[1].active = false;

    const clearBonus = Math.min(
      ECONOMY_CAPS.maxPigeonRainBonus,
      Math.max(100, Math.round(this.boss.target * 0.08)),
    );
    this.shiftEventBonus += clearBonus;
    this.recomputeEarnings();

    this.emitAudio({ type: 'boss_clear' });
    this.triggerBulletTime('🏆 Boss 击破!!', `${this.boss.name} 彻底败退!`, '#ffe41e');
    this.emitFx({ type: 'coin_waterfall', xNorm: 0.5, yNorm: 0.36, count: 32 });
    this.emitFx({
      type: 'floating_text',
      xNorm: 0.5,
      yNorm: 0.24,
      text: `🏆 Boss 击破！${formatCNDelta(clearBonus, true)}`,
      color: '#ffe41e',
      big: true,
    });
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

  private updateRevenueFireTier(): void {
    const quota = Math.max(1, this.getEffectiveNightQuota());
    const ratio = this.shiftEarnings / quota;
    const nextTier: 0 | 1 | 2 | 3 =
      ratio >= 5.0 ? 3 : ratio >= 2.0 ? 2 : ratio >= 1.0 ? 1 : 0;

    if (nextTier > this.revenueFireTier) {
      this.revenueFireTier = nextTier;
      if (this.phase === 'playing') {
        this.emitAudio({ type: 'revenue_fire_up', tier: nextTier as 1 | 2 | 3 });
        const bannerText =
          nextTier === 3
            ? '⚡ 营收突破 500%！紫金雷电暴走!!'
            : nextTier === 2
              ? '🔥 营收突破 200%！蓝焰燃烧!!'
              : '✨ 营收达标 100%！金光营收槽激活!';
        const bannerColor =
          nextTier === 3 ? '#d678ff' : nextTier === 2 ? '#38e2f2' : '#ffe41e';
        this.emitFx({
          type: 'floating_text',
          xNorm: 0.5,
          yNorm: 0.16,
          text: bannerText,
          color: bannerColor,
          big: true,
        });
      }
      if (nextTier === 3) {
        this.unlockAchievement('fire_500');
      }
    } else if (nextTier < this.revenueFireTier) {
      this.revenueFireTier = nextTier;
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

    if (this.phase === 'playing') {
      this.updateRevenueFireTier();
      if (this.boss && !this.boss.defeated) {
        this.boss.progress = Math.min(this.boss.target, this.shiftEarnings);
        this.checkBossPhase2Trigger();
        this.checkBossVictory();
      }
    }
  }

  // ==================== Events, Pigeon Recruitment & Rascal ====================

  private planShiftEvents(): ScheduledEvent[] {
    if (this.activeContract === 'pigeon_revenge') {
      return [
        { triggerAtElapsed: 10, eventId: 'pigeon_thief', fired: false },
        { triggerAtElapsed: 24, eventId: 'pigeon_thief', fired: false },
        { triggerAtElapsed: 38, eventId: 'pigeon_thief', fired: false },
      ];
    }

    if (this.activeContract === 'storm_flicker') {
      return [
        { triggerAtElapsed: 12, eventId: 'night_rain', fired: false },
        { triggerAtElapsed: 28, eventId: 'power_flicker', fired: false },
      ];
    }

    if (this.activeContract === 'vlogger_night' && this.day >= 3) {
      return [
        { triggerAtElapsed: 12, eventId: 'vlogger_spotlight', fired: false },
        { triggerAtElapsed: 28, eventId: 'inspection_audit', fired: false },
      ];
    }

    const t1 = 14;
    const t2 = 30;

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
      if (this.day >= 3 && this.heat >= 1) {
        all.push('inspection_audit');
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
            ? `点它或按 [Space] 直接收编为打工鸽! ${formatCNDelta(previewBounty, true)}`
            : `快点柜台肥鸽子或按 [Space] 轰走它! 护食奖 ${formatCNDelta(previewBounty, true)}`,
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
        if (this.countActiveCustomers() === 0 && this.queueRemaining > 0) {
          this.spawnCustomer({ isRain: true });
        }
        break;
      }

      case 'delivery_rush': {
        this.activeEvent = {
          id: 'delivery_rush',
          name: '外卖爆单潮!',
          subtitle: '赶单骑手涌来，每单额外急单赏金!',
          remaining: 14,
          duration: 14,
          bannerTimer: 3.0,
        };
        this.rushWaveCounter += 1;
        if (this.queueRemaining > 0) {
          const firstSpawned = this.spawnCustomer({
            archetype: 'rider',
            isRushRider: true,
            allowOverflowToMaxSlots: true,
          });
          if (!firstSpawned) {
            this.pendingSpawns.push({ delay: 0.2, archetype: 'rider', isRushRider: true });
          }
          if (this.queueRemaining > 0) {
            this.pendingSpawns.push({ delay: 1.5, archetype: 'rider', isRushRider: true });
          }
        }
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
        if (this.queueRemaining > 0) {
          const spawned = this.spawnCustomer({
            archetype: 'vlogger',
            allowOverflowToMaxSlots: true,
          });
          if (!spawned) {
            this.pendingSpawns.push({ delay: 0.2, archetype: 'vlogger' });
          }
        }
        break;
      }

      case 'power_flicker': {
        this.activeEvent = {
          id: 'power_flicker',
          name: '小巷电压不稳!',
          subtitle: '应急灯闪亮，摸黑出餐享勇气小费!',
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
          subtitle: '照顾夜摊生意，出餐送赏金与 +6 口碑!',
          remaining: 16,
          duration: 16,
          bannerTimer: 3.0,
        };
        if (this.queueRemaining > 0) {
          const spawned = this.spawnCustomer({
            archetype: 'jogger',
            isPatrolUncle: true,
            allowOverflowToMaxSlots: true,
          });
          if (!spawned) {
            this.pendingSpawns.push({ delay: 0.2, archetype: 'jogger', isPatrolUncle: true });
          }
        }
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
          subtitle: '15秒内零炸糊、零流失顾客 → 模范夜摊奖励 +10口碑!',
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
    return Math.round(bounty * this.getActBonusScale());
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
        this.emitFx({ type: 'coin_waterfall', xNorm: 0.5, yNorm: 0.25, count: 24 });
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
      this.emitFx({ type: 'coin_waterfall', xNorm: 0.5, yNorm: 0.26, count: 16 });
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

    const shouldRecruit =
      bountyLv > 0 || source === 'chaos_tamer' || (source === 'helper' && turboLv > 0);
    if (shouldRecruit) {
      this.recruitWorkerPigeon();
    }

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
          ? `克星哨收编肥鸽! ${formatCNDelta(bounty, true)}`
          : source === 'helper'
            ? `鸡王出手收编! ${formatCNDelta(bounty, true)}`
            : bountyLv > 0
              ? `收编打工鸽! ${formatCNDelta(bounty, true)}`
              : `成功防鸽! ${formatCNDelta(bounty, true)}`,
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
      this.healAllWaitingCustomersPercent(chaosLv >= 2 ? 0.4 : 0.25);
      this.emitAudio({ type: 'heal_chime' });
      this.emitFx({ type: 'heal_wave', xNorm: 0.5, yNorm: 0.42 });
      this.emitChainLink('side_chaos_tamer', 'pigeon', 0, '#ff4e88', '克星收编!');
      if (chaosLv >= 2) {
        this.addUltCharge(20);
      }
      if (chaosLv >= 3) {
        const extra = Math.round(60 * this.getActBonusScale());
        this.shiftEventBonus += extra;
        this.recomputeEarnings();
        this.addUltCharge(10);
        this.emitFx({ type: 'coin_waterfall', xNorm: 0.5, yNorm: 0.34, count: 16 });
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
    const baseReward = source === 'chaos_tamer' ? (chaosLv >= 2 ? 72 : 42) : 25;
    const reward = Math.round(baseReward * this.getActBonusScale());
    this.shiftEventBonus += reward;
    this.recomputeEarnings();
    this.addUltCharge(8);

    this.emitAudio({ type: 'rascal_flick' });
    this.emitFx({ type: 'rascal_bonk', xNorm: r.xNorm, yNorm: r.yNorm });
    this.emitFx({
      type: 'floating_text',
      xNorm: r.xNorm,
      yNorm: r.yNorm - 0.06,
      text:
        source === 'chaos_tamer'
          ? `克星哨秒拦熊孩子! ${formatCNDelta(reward, true)}`
          : source === 'helper'
            ? `鸡王拦截熊孩子! ${formatCNDelta(reward, true)}`
            : `弹走熊孩子! ${formatCNDelta(reward, true)}`,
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
    }

    if (source === 'chaos_tamer') {
      this.recruitWorkerPigeon();
      this.healAllWaitingCustomersPercent(chaosLv >= 2 ? 0.4 : 0.25);
      this.emitAudio({ type: 'heal_chime' });
      this.emitFx({ type: 'heal_wave', xNorm: 0.5, yNorm: 0.42 });
      this.emitChainLink('side_chaos_tamer', 'counter', 0, '#ff4e88', '克星秒拦!');
      if (chaosLv >= 2) {
        this.addUltCharge(20);
      }
      if (chaosLv >= 3) {
        const extra = Math.round(60 * this.getActBonusScale());
        this.shiftEventBonus += extra;
        this.recomputeEarnings();
        this.addUltCharge(10);
        this.emitFx({ type: 'coin_waterfall', xNorm: 0.5, yNorm: 0.34, count: 16 });
      }
    }
  }

  private triggerKingTurboDrop(xNorm: number, yNorm: number): void {
    const turboLv = this.getCardStacks('side_king_turbo');
    if (turboLv <= 0) return;
    const bonus = Math.round(26 * this.getActBonusScale());
    this.shiftEventBonus += bonus;
    if (turboLv >= 2) {
      this.kingRainExtraBonus = Math.min(200, this.kingRainExtraBonus + 12);
    }
    this.recomputeEarnings();
    this.emitFx({ type: 'coin_waterfall', xNorm, yNorm, count: 6 });
    this.emitFx({
      type: 'floating_text',
      xNorm,
      yNorm: Math.max(0.2, yNorm - 0.08),
      text:
        turboLv >= 2
          ? `鸡王打工赏 ${formatCNDelta(bonus, true)} (雨+12)!`
          : `鸡王打工赏 ${formatCNDelta(bonus, true)}!`,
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
    ignoreQueueLimit?: boolean;
  }): boolean {
    if (!opts?.ignoreQueueLimit && this.queueRemaining <= 0) {
      return false;
    }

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
    // curse_spicy_tyrant Lv.2+: devil_chili orders arrive with +2 hooked stacks!
    if (
      this.getCardStacks('curse_spicy_tyrant') >= 2 &&
      order.items.some((it) => it.seasoning === 'devil_chili')
    ) {
      initialHooked += 2;
    }
    initialHooked = Math.min(this.getMaxHookedStacks(), initialHooked);

    const neonLv = Math.max(0, Math.min(3, this.save.upgrades.neon_sign));
    const heatDef = HEAT_LEVELS[this.heat] ?? HEAT_LEVELS[0];
    let patienceScale =
      NEON_PATIENCE_MULT[neonLv] *
      (this.difficulty === 'hard' ? 0.88 : 1.0) *
      heatDef.patienceMult;

    const glassLv = this.getCardStacks('curse_glass_patience');
    if (glassLv > 0) {
      patienceScale *= glassLv >= 2 ? 0.74 : 0.78;
    }
    if (this.activeContract === 'calm_lantern') {
      patienceScale *= 1.15;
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
    if (!opts?.ignoreQueueLimit) {
      this.queueRemaining = Math.max(0, this.queueRemaining - 1);
    }
    if (opts?.isPatrolUncle) {
      this.patrolCustomerIds.add(id);
    }
    if (opts?.isRushRider) {
      this.rushRiderIds.add(id);
    }
    if (isContagionOrder) {
      this.contagionCustomerIds.add(id);
    }

    // Instant Stock Re-Match on Customer Arrival!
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
      price += 12 * (this.priceBoosts.cutlet_price ?? 0);
    } else if (food === 'drumstick' || food === 'nuggets') {
      price += 10 * (this.priceBoosts.fry_sides_price ?? 0);
    } else if (food === 'burger') {
      price += 16 * (this.priceBoosts.burger_price ?? 0);
    } else if (food === 'sausage' || food === 'plum_juice' || food === 'lemon_tea') {
      price += 8 * (this.priceBoosts.sides_drinks_price ?? 0);
    }
    return Math.min(ECONOMY_CAPS.maxBaseDishValue, price);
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
    const baseReroll = this.getRawCardStacks('curse_greed_bell') >= 2 ? 15 : 30;
    return {
      cardOffers: this.rollShopCardOffers(),
      rerollCount: 0,
      rerollCost: Math.round(baseReroll * this.getShopActPriceMult()),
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
    const priceMult = this.getShopActPriceMult();

    const offers: ShopCardOffer[] = [];
    while (offers.length < 4 && pool.length > 0) {
      const idx = this.pickWeightedCardIndex(pool, true);
      const [chosen] = pool.splice(idx, 1);
      offers.push({
        cardId: chosen.id,
        price: Math.round(chosen.shopPrice * priceMult),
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
      rerollCost: Math.round(30 * this.getShopActPriceMult()),
      pickedCardId: null,
    };
    this.shopMarket = null;
    this.phase = 'draft';
    this.activeEvent = null;
    this.powerDim = 0;
    this.frenzyHeat = 0;
    this.overclockTimer = 0;
    this.spectacle = null;
    this.shiftReadyToClose = false;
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
    const greedLuck = this.getRawCardStacks('curse_greed_bell') > 0 ? 0.25 : 0;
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
        const cashGrant = newLevel >= 3 ? 800 : newLevel === 2 ? 380 : 180;
        this.save.money = Math.min(ECONOMY_CAPS.maxMoneyCap, this.save.money + cashGrant);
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
    if (this.spectacle?.active || this.ultActiveTimer > 0) return;
    let mult = 1.0;
    if (this.overclockTimer > 0) {
      mult *= 1.8;
    }
    if (this.getCardStacks('flex_rain_gold') >= 3) {
      mult *= 1.45;
    }
    if (this.getCardStacks('spice_king_formula') >= 3) {
      mult *= 2.0;
    }
    const prev = this.ultCharge;
    this.ultCharge = Math.min(100, Math.round((this.ultCharge + amount * mult) * 10) / 10);
    if (prev < 100 && this.ultCharge >= 100 && !this.ultReadyAnnounced) {
      this.ultReadyAnnounced = true;
      const specDef = SPECTACLE_DEFINITIONS[this.getActiveSpectacleKind()];
      this.emitAudio({ type: 'ult_ready' });
      if (this.save.autoUltimate) return;
      this.emitFx({
        type: 'floating_text',
        xNorm: 0.5,
        yNorm: 0.18,
        text: `${specDef.icon} ${specDef.name}就绪! 按 [X] 爆发全屏奇观!`,
        color: specDef.accentColor,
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
      sealed: boolean;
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
        sealed: Boolean(this.boss && !this.boss.defeated && this.boss.sealedCardId === def.id),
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
      barCards: ownedCards.slice(0, 6).map((c) =>
        c.sealed
          ? { id: c.id, level: c.level, glowTimer: c.glowTimer, sealed: true }
          : { id: c.id, level: c.level, glowTimer: c.glowTimer },
      ),
    };
  }

  private buildPigeonSquadState(): PigeonSquadState {
    return {
      workers: this.pigeonWorkers,
      kingEvolved: this.pigeonKingTier > 0,
      kingTier: this.pigeonKingTier,
      working: this.pigeonWorkTimer > 0,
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
    const foodDef = FOODS[food];
    if (opts.consumeFlour) {
      this.flourStock = Math.max(0, this.flourStock - 1);
    }
    const initProg = Math.max(0, Math.min(0.5, opts.initialProgress));
    this.pigeonWorkTimer = PIGEON_WORK_SECONDS;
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

    if (this.shiftReadyToClose) {
      return '🏮 本夜客潮已全部清场！点击「打烊结算」或按 [Enter] 收摊点钞！';
    }

    if (this.spectacle?.active) {
      return `${SPECTACLE_DEFINITIONS[this.spectacle.kind].icon} ${this.spectacle.title} 正在全屏爆金中!!`;
    }

    if (this.ultCharge >= 100) {
      const def = SPECTACLE_DEFINITIONS[this.getActiveSpectacleKind()];
      if (this.save.autoUltimate) return `${def.icon} ${def.shortName}蓄力完成，有顾客就自动释放！`;
      return `${def.icon} ${def.name}已就绪！按 [X] 或点顶部奇观按钮释放满屏爆金！`;
    }

    if (this.overclockTimer > 0) {
      return '🔥 超频爆金态激活中！全油锅零炸糊 + 极速充能，放手连炸！';
    }

    const activeRascalCount = this.rascals.filter(
      (r) => r.active && (r.phase === 'incoming' || r.phase === 'mischief'),
    ).length;
    if (activeRascalCount >= 2) {
      return '⚠️ 双倍熊孩子左右夹击！连点或双按 [Space] 弹飞他们!';
    }
    if (activeRascalCount === 1) {
      return '⚠️ 快点捣蛋熊孩子弹走它! [Space] 赚赏金 + 奇观充能!';
    }

    if (this.mode !== 'story' || this.day !== 1) return '';

    if (
      this.pigeon.active &&
      (this.pigeon.phase === 'swooping' || this.pigeon.phase === 'stealing')
    ) {
      return `⚠️ 快点柜台上的肥鸽子或按 [Space] 轰走/收编它! ${formatCNDelta(this.computePigeonBounty('player'), true)}`;
    }

    if (this.serveCount >= 3) {
      return '';
    }

    for (let i = 0; i < this.customers.length; i++) {
      const readiness = this.canServeCustomer(i);
      if (readiness.readyAll || readiness.readyPartial) {
        return '④ 点亮框顾客或【一键出餐】装袋收钱！';
      }
    }

    const unseasoned = this.plating.find(
      (item) => FOODS[item.food].needsSeasoning && item.seasoning === null,
    );
    if (unseasoned) {
      const wanted = this.findAutoSeasoningFor(unseasoned.food as FriedFoodKind);
      if (wanted) {
        return `③ 再点【一键出餐】自动撒${SEASONINGS[wanted].shortName}、装袋收钱！`;
      }
      return '③ 点下方粉罐或按 [Space] 撒上顾客要的口味！';
    }

    const activeFryer = this.fryers.find((f) => f.unlocked && f.food !== null);
    if (activeFryer) {
      if (activeFryer.quality === 'burnt') {
        return '⚠️ 炸糊啦！点油锅或按 [Space] 清理重新下锅';
      }
      if (activeFryer.quality === 'perfect') {
        return '② 就是现在！点【一键出餐】或按空格起锅！';
      }
      if (activeFryer.progress > this.getFryWindow().perfectEnd) {
        return '② 过了金黄区，快点【一键出餐】起锅！';
      }
      return '② 等白线进入金黄区，再点【一键出餐】起锅！';
    }

    if (this.flourStock <= 0) {
      return '裹粉用完啦！点【裹粉盆】或直接按 [Q] 自动补粉下锅';
    }

    return '① 点【一键出餐】或按空格，自动裹粉下锅！';
  }

  // ==================== Settlement & Run Over ====================

  private finishShift(): ShiftSummary {
    if (this.phase === 'settlement' && this.lastSummary) {
      return this.getLastSummary()!;
    }

    this.recomputeEarnings();
    const earningsBeforeClearBonus = this.shiftEarnings;
    const nightQuota = this.getEffectiveNightQuota();
    const contractDef = this.activeContract ? NIGHT_CONTRACTS[this.activeContract] : null;

    // One-night tactical consumables expire at end of shift
    this.activeTacticals = [];

    // Boss evaluation: Boss is defeated when shiftEarnings >= nightQuota!
    const bossId: BossId | null = this.boss ? this.boss.id : null;
    let bossDefeated = false;
    let unlockedLegendaryCard: RogueCardId | null = null;

    if (this.boss) {
      if (!this.boss.defeated && earningsBeforeClearBonus >= this.boss.target) {
        this.boss.defeated = true;
        this.boss.progress = this.boss.target;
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
    const revenueRatio = nightQuota > 0 ? Number((netProfit / nightQuota).toFixed(4)) : 1;
    let rank: ShiftRank;
    if (revenueRatio >= 2.0 || (revenueRatio >= 1.35 && this.lostCount <= 1) || (bossDefeated && revenueRatio >= 1.2)) {
      rank = 'S';
    } else if (revenueRatio >= 1.0 || bossDefeated) {
      rank = 'A';
    } else if (revenueRatio >= 0.65 || quotaMet) {
      rank = 'B';
    } else {
      rank = 'C';
    }

    // End-of-shift achievements
    if (this.maxCombo >= 5) this.unlockAchievement('combo_5');
    if (this.maxCombo >= 10) this.unlockAchievement('combo_10');
    if (netProfit >= 100_000) this.unlockAchievement('rich_stall');
    if (revenueRatio >= 5.0) this.unlockAchievement('fire_500');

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

    // 'money' is the saved shop balance. Only cash out once, after scoring
    // the shift, so huge multipliers cannot also buy out the whole market.
    const award = getSupplyAward(this.day, quotaMet, this.maxCombo, contractDef?.starEmblemBonus ?? 0);
    const supplyAward = Math.min(award, ECONOMY_CAPS.maxMoneyCap - this.save.money);
    this.save.money += supplyAward;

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
      supplyAward,
      nightQuota,
      revenueRatio,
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
      spectaclesFired: this.spectaclesFired,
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
    this.frenzyHeat = 0;
    this.overclockTimer = 0;
    this.spectacle = null;
    this.shiftReadyToClose = false;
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
    this.frenzyHeat = 0;
    this.overclockTimer = 0;
    this.spectacle = null;
    this.shiftReadyToClose = false;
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

  private computeEffectiveNightQuota(): number {
    const bossInfo = getBossForDay(this.day);
    if (bossInfo && this.activeContract === 'boss_overdrive') {
      return Math.round(this.dayConfig.nightQuota * 1.25);
    }
    return this.dayConfig.nightQuota;
  }

  private getEffectiveNightQuota(): number {
    return this.effectiveNightQuota || this.computeEffectiveNightQuota();
  }

  private getShopActPriceMult(): number {
    const act = this.dayConfig.act;
    if (act <= 1) return 1.0;
    if (act === 2) return 2.2;
    if (act === 3) return 5.0;
    return 8; // Supply income also plateaus in endless mode.
  }

  private getActBonusScale(): number {
    const act = this.dayConfig.act;
    if (act <= 1) return 1.0;
    if (act === 2) return 2.5;
    if (act === 3) return 8.0;
    return Math.min(400, Math.round(8.0 * Math.pow(1.6, Math.min(10, Math.max(1, this.day - 12)))));
  }

  private getMaxHookedStacks(): number {
    return this.getCardStacks('spice_contagion') >= 3
      ? GOLD_MAX_HOOKED_STACKS
      : BASE_MAX_HOOKED_STACKS;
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
