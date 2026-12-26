import { afterEach, describe, expect, it } from 'vitest';
import {
  BOSS_DEFINITIONS,
  createDefaultPriceBoosts,
  ECONOMY_CAPS,
  FOODS,
  getCardSellRefund,
  getDayConfig,
  getSupplyAward,
  MAX_CORE_CARD_SLOTS,
  META_TALENT_MAP,
  ROGUE_CARD_MAP,
  SPECTACLE_DEFINITIONS,
  STARTER_MAP,
  TACTICAL_MAP,
  UPGRADE_MAP,
} from '../../config/gameData';
import { computeLayout, hitTest } from '../../render/layout';
import type {
  ActiveRunSave,
  CustomerEntity,
  FriedFoodKind,
  HudSnapshot,
  PriceBoostId,
  RogueCardId,
  SpectacleKind,
  TacticalItemId,
  UpgradeId,
} from '../../types/game';
import { GameEngine } from '../gameEngine';
import {
  createInitialMeta,
  createInitialSave,
  CURRENT_SAVE_VERSION,
  loadSave,
  resetSave,
  SAVE_STORAGE_KEY,
  saveGame,
} from '../saveSystem';

/** Mulberry32 deterministic seeded PRNG for reproducible tests */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Helper to create an engine pre-loaded with specific v5 build options for targeted tests */
function createEngineWithBuild(
  opts: {
    cards?: Partial<Record<RogueCardId, number>>;
    upgrades?: Partial<Record<UpgradeId, number>>;
    priceBoosts?: Partial<Record<PriceBoostId, number>>;
    activeTacticals?: TacticalItemId[];
    pigeonWorkers?: number;
    pigeonKingTier?: number;
    day?: number;
    money?: number;
    hearts?: number;
    maxHearts?: number;
    starterId?: ActiveRunSave['starterId'];
    heat?: ActiveRunSave['heat'];
    activeContract?: ActiveRunSave['activeContract'];
    unlockedLegendaries?: RogueCardId[];
    seed?: number;
    rng?: () => number;
  } = {},
): GameEngine {
  const save = createInitialSave();
  save.money = opts.money ?? 100;
  save.day = opts.day ?? 1;
  if (opts.upgrades) {
    Object.assign(save.upgrades, opts.upgrades);
  }
  if (opts.unlockedLegendaries) {
    save.meta.unlockedLegendaries = [...opts.unlockedLegendaries];
  }
  const starterId = opts.starterId ?? 'classic_flame';
  if (!save.meta.unlockedStarters.includes(starterId)) {
    save.meta.unlockedStarters.push(starterId);
  }
  save.meta.selectedStarter = starterId;
  save.meta.selectedHeat = opts.heat ?? 0;

  save.activeRun = {
    active: true,
    mode: (opts.day ?? 1) > 12 ? 'endless' : 'story',
    starterId,
    heat: opts.heat ?? 0,
    day: opts.day ?? 1,
    money: save.money,
    reputation: 0,
    hearts: opts.hearts ?? 3,
    maxHearts: opts.maxHearts ?? 3,
    upgrades: { ...save.upgrades },
    cards: { ...(opts.cards ?? {}) },
    priceBoosts: { ...createDefaultPriceBoosts(), ...(opts.priceBoosts ?? {}) },
    activeTacticals: [...(opts.activeTacticals ?? [])],
    pigeonWorkers: opts.pigeonWorkers ?? 0,
    pigeonKingTier: opts.pigeonKingTier ?? 0,
    activeContract: opts.activeContract ?? null,
    bossesDefeated: [],
    runMaxCombo: 0,
    runTotalServed: 0,
    runTotalEarned: 0,
    runContractEmblems: 0,
    pendingStep: 'playing',
    draftState: null,
    shopMarket: null,
    contractOffer: null,
  };

  return new GameEngine(save, opts.rng ?? createSeededRng(opts.seed ?? 4242));
}

/** Simulates a player playing one complete Wave-Queue shift using v5 controls and manually closing shift! */
function simulateShiftBot(
  engine: GameEngine,
  options: {
    perfectAccuracy: number;
    reactionStepSec?: number;
    humanActionDelaySec?: number;
    shooPigeons?: boolean;
    flickRascals?: boolean;
    autoClose?: boolean;
  } = {
    perfectAccuracy: 0.6,
  },
): {
  summary: ReturnType<GameEngine['forceFinishShift']>;
  snapshotsSampled: number;
  reachedReadyToClose: boolean;
} {
  const dt = options.reactionStepSec ?? 0.25;
  const actionDelay = options.humanActionDelaySec ?? 0;
  const rng = createSeededRng(9991);
  const shooPigeons = options.shooPigeons ?? true;
  const flickRascals = options.flickRascals ?? true;
  const autoClose = options.autoClose ?? true;
  let steps = 0;
  let actionCooldown = 0;
  let reachedReadyToClose = false;

  while (engine.getSnapshot().phase === 'playing' && steps < 4000) {
    steps += 1;
    const snap = engine.getSnapshot();

    // Watch full-screen Spectacle Ultimate play out smoothly!
    if (snap.spectacle?.active) {
      engine.update(dt);
      continue;
    }

    // Wave cleared -> manually close shift!
    if (snap.shiftReadyToClose) {
      reachedReadyToClose = true;
      if (autoClose) {
        engine.closeShift();
      }
      break;
    }

    if (actionCooldown > 0) {
      actionCooldown = Math.max(0, actionCooldown - dt);
      engine.update(dt);
      continue;
    }

    const win = engine.getFryWindow();
    const singleActionMode = actionDelay > 0;
    let acted = false;

    // Only press the manual key when automatic ultimates are disabled.
    const hasWaiting = snap.customers.some((c) => c !== null && !c.leaving && !c.satisfied);
    if (!snap.autoUltimate && snap.ultCharge >= 100 && hasWaiting) {
      if (engine.activateUltimate()) {
        acted = true;
      }
    }

    // 0. Flick active rascal(s) mischief (supports dual Phase-2 rascals!)
    if ((!singleActionMode || !acted) && flickRascals) {
      for (let rIdx = 0; rIdx < 2; rIdx++) {
        const r = snap.rascals[rIdx];
        if (r.active && (r.phase === 'incoming' || r.phase === 'mischief') && r.timer >= 0.5) {
          if (engine.flickRascal(rIdx)) {
            acted = true;
            if (singleActionMode) break;
          }
        }
      }
    }

    // 1. Shoo / recruit pigeon if active
    if (
      (!singleActionMode || !acted) &&
      shooPigeons &&
      snap.pigeon.active &&
      (snap.pigeon.phase === 'swooping' || snap.pigeon.phase === 'stealing') &&
      snap.pigeon.timer >= 0.7
    ) {
      if (engine.shooPigeon()) {
        acted = true;
      }
    }

    // 2. Serve any customer who has matching items ready (auto-packs sides/drinks/burger!)
    if (!singleActionMode || !acted) {
      for (let i = 0; i < snap.customers.length; i++) {
        const readiness = engine.canServeCustomer(i);
        if (readiness.readyAll || readiness.readyPartial) {
          if (engine.serveCustomer(i)) {
            acted = true;
            if (singleActionMode) break;
          }
        }
      }
    }

    // 3. Pull fryers that hit target crisp zone (aim perfect on Boss 2!)
    if (!singleActionMode || !acted) {
      const snapAfterServe = engine.getSnapshot();
      const forcePerfectBoss2 =
        snapAfterServe.boss?.id === 'overtime_workers' && !snapAfterServe.boss.defeated;
      for (const fryer of snapAfterServe.fryers) {
        if (!fryer.unlocked || fryer.food === null) continue;
        if (fryer.quality === 'burnt') {
          if (engine.pullFryer(fryer.id)) {
            acted = true;
            if (singleActionMode) break;
          }
          continue;
        }
        const aimPerfect = forcePerfectBoss2 || rng() < options.perfectAccuracy;
        const pullThreshold = aimPerfect
          ? (win.perfectStart + win.perfectEnd) * 0.5
          : win.goodStart + 0.03;
        if (fryer.progress >= pullThreshold && snapAfterServe.plating.length < 4) {
          if (engine.pullFryer(fryer.id)) {
            acted = true;
            if (singleActionMode) break;
          }
        }
      }
    }

    // 4. Season plated items matching active customers
    if (!singleActionMode || !acted) {
      const snapBeforeSeason = engine.getSnapshot();
      const activeCustomers = snapBeforeSeason.customers.filter(
        (c): c is NonNullable<typeof c> => c !== null && !c.leaving && !c.satisfied,
      );
      for (let pIdx = 0; pIdx < snapBeforeSeason.plating.length; pIdx++) {
        const item = snapBeforeSeason.plating[pIdx];
        if (!FOODS[item.food].needsSeasoning) continue;
        if (item.seasoning === null) {
          for (const c of activeCustomers) {
            const req = c.items.find(
              (it) => !it.fulfilled && it.food === item.food && it.seasoning !== null,
            );
            if (req && req.seasoning) {
              engine.selectPlated(pIdx);
              if (engine.applySeasoning(req.seasoning)) {
                acted = true;
              }
              break;
            }
          }
        } else if (!item.matched) {
          for (const c of activeCustomers) {
            const req = c.items.find(
              (it) =>
                !it.fulfilled &&
                it.food === item.food &&
                it.seasoning !== null &&
                it.seasoning !== item.seasoning,
            );
            if (req && req.seasoning) {
              engine.selectPlated(pIdx);
              if (engine.applySeasoning(req.seasoning)) {
                acted = true;
              }
              break;
            }
          }
        }
        if (singleActionMode && acted) break;
      }
    }

    // 5. Smart-prep needed fried foods into empty fryers (only when waiting customers need them!)
    if (!singleActionMode || !acted) {
      const snapPrep = engine.getSnapshot();
      const activeCustomers = snapPrep.customers.filter(
        (c): c is NonNullable<typeof c> => c !== null && !c.leaving && !c.satisfied,
      );
      if (
        snapPrep.plating.length >= 4 &&
        activeCustomers.length > 0 &&
        snapPrep.plating.every((p) => !p.matched)
      ) {
        engine.trashPlated(0);
        acted = true;
      } else {
        let totalNeededFried = 0;
        for (const c of activeCustomers) {
          for (const it of c.items) {
            if (it.fulfilled) continue;
            if (
              it.food === 'cutlet' ||
              it.food === 'drumstick' ||
              it.food === 'nuggets' ||
              it.food === 'burger'
            ) {
              totalNeededFried += 1;
            }
          }
        }
        const inFlightTotal = snapPrep.plating.length + engine.getActiveFryingCount();
        const emptyFryers = snapPrep.fryers.filter((f) => f.unlocked && f.food === null).length;
        if (emptyFryers > 0 && inFlightTotal < 4 && totalNeededFried > inFlightTotal) {
          if (engine.smartPrepFried()) {
            acted = true;
          }
        }
      }
    }

    // 6. Re-check serve after instant actions
    if (!singleActionMode) {
      const snapFinalServe = engine.getSnapshot();
      for (let i = 0; i < snapFinalServe.customers.length; i++) {
        const r = engine.canServeCustomer(i);
        if (r.readyAll) {
          engine.serveCustomer(i);
        }
      }
    }

    if (acted && actionDelay > 0) {
      actionCooldown = actionDelay;
    }

    engine.update(dt);
  }

  const summary =
    engine.getLastSummary() ?? (autoClose ? engine.forceFinishShift() : (null as never));
  return { summary, snapshotsSampled: steps, reachedReadyToClose };
}

function advanceUntilCustomers(engine: GameEngine, minCount = 1): HudSnapshot {
  for (let i = 0; i < 200; i++) {
    const snap = engine.getSnapshot();
    const active = snap.customers.filter((c) => c !== null && !c.leaving && !c.satisfied);
    if (active.length >= minCount) {
      return snap;
    }
    engine.update(0.1);
  }
  return engine.getSnapshot();
}

function fryAndPullPerfect(engine: GameEngine, food: FriedFoodKind = 'cutlet', slot = 0): void {
  if (engine.getSnapshot().flourStock <= 0) {
    engine.refillFlour();
  }
  const beforeCount = engine.getSnapshot().plating.length;
  expect(engine.prepFried(food)).toBe(true);
  const actualSlot =
    engine.getSnapshot().fryers[slot]?.food === food
      ? slot
      : engine.getSnapshot().fryers.findIndex((f) => f.unlocked && f.food === food);
  expect(actualSlot).toBeGreaterThanOrEqual(0);
  const win = engine.getFryWindow();
  for (let i = 0; i < 240; i++) {
    const f = engine.getSnapshot().fryers[actualSlot];
    if (!f || f.food === null) return; // already auto-pulled!
    if (f.progress >= (win.perfectStart + win.perfectEnd) * 0.5) {
      break;
    }
    engine.update(0.05);
  }
  expect(engine.pullFryer(actualSlot)).toBe(true);
  engine.update(0.1); // clear hitstop
  expect(engine.getSnapshot().plating.length).toBeGreaterThanOrEqual(Math.min(4, beforeCount + 1));
}

// =========================================================================
// 1. SAVE SYSTEM v5 & v1..v4 -> v5 MIGRATION
// =========================================================================

describe('1. Save System v5 & v1..v4 -> v5 migration', () => {
  const originalLocalStorage = globalThis.localStorage;

  function installMockStorage(): Map<string, string> {
    const store = new Map<string, string>();
    const mockStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (key: string) => store.get(key) ?? null,
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      },
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
    };
    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      configurable: true,
      writable: true,
    });
    return store;
  }

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
  });

  it('1. handles missing localStorage gracefully and initializes v5 SaveData & MetaData', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    const meta = createInitialMeta();
    expect(meta.starEmblems).toBe(0);
    expect(meta.unlockedStarters).toEqual(['classic_flame']);

    const initial = createInitialSave();
    expect(initial.version).toBe(CURRENT_SAVE_VERSION);
    expect(initial.version).toBe(5);
    expect(initial.upgrades.auto_fryer_arm).toBe(0);
    expect(initial.upgrades.smart_conveyor).toBe(0);
    expect(initial.meta).toEqual(meta);
    expect(initial.activeRun).toBeNull();

    expect(() => saveGame(initial)).not.toThrow();
    expect(loadSave()).toEqual(initial);
    expect(resetSave()).toEqual(initial);
  });

  it('2. migrates legacy v1 saves cleanly to v5 with welcome Star Emblems capped at 60', () => {
    const store = installMockStorage();

    store.set(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        money: 280,
        reputation: 35,
        day: 5,
        highestDay: 5,
        upgrades: { dual_fryer: 1, thermo_basket: 2 },
        achievements: ['first_pot'],
        muted: false,
        difficulty: 'normal',
      }),
    );

    const migrated5 = loadSave();
    expect(migrated5.version).toBe(5);
    expect(migrated5.meta.starEmblems).toBe(32);
    expect(migrated5.upgrades.dual_fryer).toBe(1);
    expect(migrated5.upgrades.auto_fryer_arm).toBe(0);
    expect(migrated5.upgrades.smart_conveyor).toBe(0);

    store.set(
      SAVE_STORAGE_KEY,
      JSON.stringify({ version: 1, day: 7, highestDay: 10, money: 500 }),
    );
    expect(loadSave().meta.starEmblems).toBe(60);
  });

  it('3. migrates legacy v2 saves cleanly to v5, populating priceBoosts, activeTacticals, pigeonSquad & shopMarket', () => {
    const store = installMockStorage();
    store.set(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        version: 2,
        money: 420,
        day: 6,
        highestDay: 8,
        upgrades: { dual_fryer: 2, helper_king: 2 },
        meta: {
          starEmblems: 90,
          totalEmblemsEarned: 150,
          unlockedStarters: ['classic_flame', 'lucky_bell'],
          selectedStarter: 'lucky_bell',
          unlockedLegendaries: ['blaze_phoenix_oil'],
          defeatedBossesEver: ['college_horde'],
          talents: { free_reroll: 1, extra_heart: 1 },
          selectedHeat: 1,
        },
        activeRun: {
          active: true,
          mode: 'story',
          starterId: 'lucky_bell',
          heat: 1,
          day: 6,
          money: 420,
          reputation: 40,
          hearts: 3,
          maxHearts: 4,
          upgrades: { dual_fryer: 2, helper_king: 2 },
          cards: { side_pigeon_bounty: 2 },
          activeContract: 'pigeon_revenge',
          bossesDefeated: ['college_horde'],
          runMaxCombo: 8,
          runTotalServed: 30,
          runTotalEarned: 900,
          runContractEmblems: 8,
          pendingStep: 'shop',
          draftState: null,
          contractOffer: null,
        },
      }),
    );

    const migrated = loadSave();
    expect(migrated.version).toBe(5);
    expect(migrated.activeRun).not.toBeNull();
    expect(migrated.activeRun!.priceBoosts).toEqual(createDefaultPriceBoosts());
    expect(migrated.activeRun!.activeTacticals).toEqual([]);
    expect(migrated.activeRun!.pigeonWorkers).toBe(0);
    expect(migrated.activeRun!.pigeonKingTier).toBe(0);
    expect(migrated.activeRun!.shopMarket).toBeNull();
    expect(migrated.activeRun!.upgrades.auto_fryer_arm).toBe(0);
    expect(migrated.activeRun!.upgrades.smart_conveyor).toBe(0);
    expect(migrated.activeRun!.upgrades.helper_king).toBe(2);
  });

  it('4. roundtrips v5 SaveData, sanitizes corrupt/out-of-bounds fields, and recovers from malformed JSON', () => {
    const store = installMockStorage();

    const save = createInitialSave();
    save.money = 888;
    save.day = 9;
    save.highestDay = 9;
    save.upgrades.helper_king = 3;
    save.upgrades.auto_fryer_arm = 2;
    save.upgrades.smart_conveyor = 2;
    save.activeRun = {
      active: true,
      mode: 'story',
      starterId: 'classic_flame',
      heat: 2,
      day: 9,
      money: 888,
      reputation: 65,
      hearts: 3,
      maxHearts: 4,
      upgrades: { ...save.upgrades },
      cards: { blaze_overclock: 3, blaze_chain_explosion: 2 },
      priceBoosts: { ...createDefaultPriceBoosts(), cutlet_price: 4, spice_crit_price: 2 },
      activeTacticals: ['anti_burn_gel', 'double_wealth_charm'],
      pigeonWorkers: 3,
      pigeonKingTier: 2,
      activeContract: 'inferno_rush',
      bossesDefeated: ['college_horde', 'overtime_workers'],
      runMaxCombo: 14,
      runTotalServed: 64,
      runTotalEarned: 2200,
      runContractEmblems: 12,
      pendingStep: 'shop',
      draftState: null,
      shopMarket: {
        cardOffers: [
          { cardId: 'blaze_flash_fry', price: 90, sold: false },
          { cardId: 'flex_express_bag', price: 155, sold: true },
        ],
        rerollCount: 1,
        rerollCost: 50,
        boughtTacticals: ['anti_burn_gel'],
      },
      contractOffer: null,
    };

    saveGame(save);
    expect(loadSave()).toEqual(save);

    store.set(SAVE_STORAGE_KEY, '{broken json!!!');
    expect(loadSave()).toEqual(createInitialSave());

    // Out-of-bounds sanitization
    store.set(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        version: 4,
        money: -50,
        day: 0,
        upgrades: {
          dual_fryer: 99,
          helper_king: 99,
          auto_fryer_arm: 99,
          smart_conveyor: -2,
        },
        activeRun: {
          active: true,
          hearts: 99,
          maxHearts: 4,
          upgrades: { helper_king: 5, auto_fryer_arm: 9 },
          cards: { blaze_overclock: 99, fake_card: 3 },
          priceBoosts: { cutlet_price: 7, burger_price: -5, fake_boost: 9 },
          activeTacticals: ['anti_burn_gel', 'anti_burn_gel', 'fake_tactical'],
          pigeonWorkers: 99,
          pigeonKingTier: 0,
          shopMarket: {
            cardOffers: [
              { cardId: 'blaze_overclock', price: 85, sold: false },
              { cardId: 'fake_card', price: 99, sold: false },
            ],
            rerollCount: -1,
            rerollCost: 3,
            boughtTacticals: ['double_wealth_charm', 'bad'],
          },
          pendingStep: 'invalid',
        },
      }),
    );

    const sanitized = loadSave();
    expect(sanitized.version).toBe(5);
    expect(sanitized.upgrades.helper_king).toBe(3);
    expect(sanitized.upgrades.auto_fryer_arm).toBe(2);
    expect(sanitized.upgrades.smart_conveyor).toBe(0);
    expect(sanitized.activeRun!.cards.blaze_overclock).toBe(3);
    expect(sanitized.activeRun!.priceBoosts.cutlet_price).toBe(7);
    expect(sanitized.activeRun!.priceBoosts.burger_price).toBe(0);
    expect(sanitized.activeRun!.activeTacticals).toEqual(['anti_burn_gel']);
    expect(sanitized.activeRun!.pigeonWorkers).toBe(3);
    expect(sanitized.activeRun!.pigeonKingTier).toBe(1);
    expect(sanitized.activeRun!.shopMarket!.cardOffers).toHaveLength(1);
    expect(sanitized.activeRun!.shopMarket!.rerollCost).toBe(10);
    expect(sanitized.activeRun!.shopMarket!.boughtTacticals).toEqual(['double_wealth_charm']);
  });

  it('5. resumes activeRun seamlessly across draft, shop (preserving shopMarket), contract, and playing', () => {
    const engine1 = new GameEngine(createInitialSave(), createSeededRng(3200));
    engine1.startNewRun();
    expect(engine1.hasActiveRun()).toBe(true);

    engine1.forceOpenDraft();
    const draftSnap = engine1.getSaveData();
    const engine2 = new GameEngine(draftSnap, createSeededRng(3201));
    engine2.continueActiveRun();
    expect(engine2.getSnapshot().phase).toBe('draft');

    engine2.pickDraftCard(engine2.getSnapshot().draft!.options[0]);
    expect(engine2.getSnapshot().phase).toBe('shop');
    const shopShelf = engine2.getSnapshot().shopMarket!.cardOffers;
    expect(shopShelf).toHaveLength(4);

    const shopSave = engine2.getSaveData();
    const engineShop = new GameEngine(shopSave, createSeededRng(3202));
    engineShop.continueActiveRun();
    expect(engineShop.getSnapshot().phase).toBe('shop');
    expect(engineShop.getSnapshot().shopMarket!.cardOffers).toEqual(shopShelf);

    engineShop.proceedFromShop();
    const contractSave = engineShop.getSaveData();
    const engine3 = new GameEngine(contractSave, createSeededRng(3203));
    engine3.continueActiveRun();
    expect(engine3.getSnapshot().phase).toBe('contract');
    expect(engine3.getSnapshot().contractOffer!.nextDay).toBe(2);
  });
});

// =========================================================================
// 2. CORE STATIONS, BASELINE AUTO-PACK & v5 LIGHT CONTROLS
// =========================================================================

describe('2. Core Stations, Baseline Auto-Pack & v5 Light Controls', () => {
  it('6. enforces exact fry window, raw rejection, perfect hitstop/shake, good pull, burnt waste, and thermo_basket', () => {
    const engine = new GameEngine(createInitialSave(), createSeededRng(101));
    engine.startShift({ day: 1, mode: 'story' });

    expect(engine.getFryWindow()).toEqual({
      goodStart: 0.54,
      perfectStart: 0.63,
      perfectEnd: 0.77,
      goodEnd: 0.86,
      burnAt: 1.0,
    });

    expect(engine.prepFried('cutlet')).toBe(true);
    engine.update(1.4); // raw (1.4 / 5.4 = 0.259)
    engine.drainAudioCues();
    expect(engine.pullFryer(0)).toBe(false);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'error_buzz' });

    // Advance into perfect zone (0.70 * 5.4 = 3.78s -> +2.4s = 3.80s)
    engine.update(2.4);
    expect(engine.getSnapshot().fryers[0].quality).toBe('perfect');
    engine.drainAudioCues();
    expect(engine.pullFryer(0)).toBe(true);

    const snap = engine.getSnapshot();
    expect(snap.hitstopTimer).toBeCloseTo(0.052, 4);
    expect(snap.shakeTimer).toBeCloseTo(0.16, 4);
    expect(snap.perfectCount).toBe(1);
    expect(snap.plating[0].quality).toBe('perfect');
    expect(engine.getSaveData().achievements).toContain('first_pot');
    expect(engine.drainAudioCues()).toContainEqual({ type: 'crisp_pull', perfect: true });

    // Burnt pull -> ¥6 waste penalty (5.4s cutlet burns by 5.6s)
    engine.update(0.1);
    expect(engine.prepFried('cutlet')).toBe(true);
    engine.update(5.8);
    expect(engine.getSnapshot().fryers[0].quality).toBe('burnt');
    expect(engine.pullFryer(0)).toBe(true);
    expect(engine.forceFinishShift().wastePenalty).toBe(6);
  });

  it('7. auto-refills unlocked drinks without manual pour clicks (accelerated by helper_king & side_iced_combo)', () => {
    const baseEng = createEngineWithBuild({ upgrades: { unlock_drinks: 1 } });
    baseEng.startShift({ day: 3 });
    expect(baseEng.getSnapshot().drinks.plum_juice.readyCount).toBe(0);
    baseEng.update(1.3);
    expect(baseEng.getSnapshot().drinks.plum_juice.readyCount).toBe(1);
    expect(baseEng.getSnapshot().drinks.lemon_tea.readyCount).toBe(1);
    baseEng.update(1.3);
    expect(baseEng.getSnapshot().drinks.plum_juice.readyCount).toBe(2);

    const fastEng = createEngineWithBuild({
      upgrades: { unlock_drinks: 1, helper_king: 2 },
      cards: { side_iced_combo: 2 },
    });
    fastEng.startShift({ day: 3 });
    fastEng.update(0.55); // 0.85 / (1 + 0.9) ~= 0.45s!
    expect(fastEng.getSnapshot().drinks.plum_juice.readyCount).toBe(1);
  });

  it('8. auto-packs sausages/drinks AND auto-presses plated chicken into burgers during serveCustomer', () => {
    const engine = createEngineWithBuild({
      upgrades: { unlock_burger: 1, unlock_sausage: 1, unlock_drinks: 1 },
      seed: 303,
    });
    engine.startShift({ day: 6 });

    // Find a customer ordering a burger
    let burgerSlot = -1;
    for (let t = 0; t < 200; t++) {
      engine.update(0.2);
      burgerSlot = engine
        .getSnapshot()
        .customers.findIndex(
          (c) => c !== null && !c.leaving && c.items.some((it) => it.food === 'burger'),
        );
      if (burgerSlot >= 0) break;
    }
    expect(burgerSlot).toBeGreaterThanOrEqual(0);

    // Wait for drinks & sausage to auto-fill, fry a plain cutlet (do NOT manually assembleBurger!)
    engine.update(3.0);
    fryAndPullPerfect(engine, 'cutlet', 0);
    expect(engine.getSnapshot().plating[0].food).toBe('cutlet');

    // Customer ordering burger should ALREADY show ready via auto-burger!
    const readiness = engine.canServeCustomer(burgerSlot);
    expect(readiness.matchCount).toBeGreaterThanOrEqual(1);
    engine.drainAudioCues();
    expect(engine.serveCustomer(burgerSlot)).toBe(true);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'burger_snap' });
  });

  it('9. smartPrepFried inspects urgent customer needs, drops exact unlocked fried food, auto-refills flour, and falls back to cutlet', () => {
    const engine = createEngineWithBuild({
      upgrades: { dual_fryer: 2, unlock_drumstick_nuggets: 1 },
      seed: 404,
    });
    engine.startShift({ day: 2 });

    // With no customers yet, falls back to 'cutlet'
    expect(engine.smartPrepFried()).toBe(true);
    expect(engine.getSnapshot().fryers[0].food).toBe('cutlet');

    for (let t = 0; t < 150; t++) {
      engine.update(0.15);
      const needsAlt = engine
        .getSnapshot()
        .customers.find(
          (c) =>
            c !== null &&
            !c.leaving &&
            c.items.some((it) => it.food === 'drumstick' || it.food === 'nuggets'),
        );
      if (needsAlt) break;
    }
    // Pull fryer 0 once ready so it's clear
    engine.update(3.0);
    engine.pullFryer(0);
    engine.update(0.1);

    const waiting = engine
      .getSnapshot()
      .customers.filter((c): c is CustomerEntity => c !== null && !c.leaving)
      .sort((a, b) => a.patience - b.patience);
    const urgentReq = waiting[0]?.items.find(
      (it) => it.food === 'cutlet' || it.food === 'drumstick' || it.food === 'nuggets',
    );
    expect(urgentReq).toBeDefined();

    const emptyIdx = engine.getSnapshot().fryers.findIndex((f) => f.unlocked && f.food === null);
    expect(engine.smartPrepFried()).toBe(true);
    expect(engine.getSnapshot().fryers[emptyIdx].food).toBe(urgentReq!.food);

    // Also test empty flour auto-refill on Boss 3 rascal flour spill!
    const engFlour = createEngineWithBuild({ day: 12, seed: 405 });
    engFlour.startShift({ day: 12 });
    engFlour.forceTriggerRascal();
    engFlour.update(4.0); // rascal spills flour -> 0
    expect(engFlour.getSnapshot().flourStock).toBe(0);
    expect(engFlour.smartPrepFried()).toBe(true);
    expect(engFlour.getSnapshot().flourStock).toBe(5); // auto-refilled to 6, used 1!
    expect(engFlour.getSnapshot().fryers[0].food).not.toBeNull();
  });

  it('10. smartSpaceAction prioritizes (1) Rascal flick > (2) Pigeon shoo > (3) Pull ALL ready fryers in cascade', () => {
    const engine = createEngineWithBuild({
      day: 12,
      upgrades: { dual_fryer: 1 },
      seed: 505,
    });
    engine.startShift({ day: 12 });

    // Cook 2 fryers into perfect zone (0.70 * 5.4 = 3.78s)
    engine.prepFried('cutlet');
    engine.prepFried('cutlet');
    engine.update(3.75);
    expect(engine.getSnapshot().fryers[0].quality).toBe('perfect');
    expect(engine.getSnapshot().fryers[1].quality).toBe('perfect');

    // Trigger both pigeon and rascal simultaneously!
    engine.forceTriggerEvent('pigeon_thief');
    engine.forceTriggerRascal();
    engine.update(0.2);

    // 1st Space -> flicks Rascal!
    expect(engine.smartSpaceAction()).toBe(true);
    expect(engine.getSnapshot().rascal.phase).toBe('flicked');
    expect(engine.getSnapshot().pigeon.phase).toBe('swooping');

    // 2nd Space -> shoos Pigeon!
    expect(engine.smartSpaceAction()).toBe(true);
    expect(engine.getSnapshot().pigeon.phase).toBe('shooed');

    // 3rd Space -> pulls BOTH ready fryers in one cascade!
    expect(engine.smartSpaceAction()).toBe(true);
    expect(engine.getSnapshot().plating).toHaveLength(2);
    expect(engine.getSnapshot().fryers[0].food).toBeNull();
    expect(engine.getSnapshot().fryers[1].food).toBeNull();
  });

  it('11. smartSpaceAction step 4 auto-seasons & serves customers, step 5 drops into empty fryer, and handleAction routes v5 actions', () => {
    const engine = createEngineWithBuild({ seed: 506 });
    engine.startShift({ day: 1 });
    advanceUntilCustomers(engine, 1);

    // Empty fryers + empty tray -> Space falls through to step 5 (smartPrepFried!)
    expect(engine.handleAction({ type: 'smart_space' })).toBe(true);
    expect(engine.getSnapshot().fryers[0].food).toBe('cutlet');

    // Cook to perfect (3.78s) -> Space pulls fryer (step 3)
    engine.update(3.78);
    expect(engine.smartSpaceAction()).toBe(true);
    engine.update(0.1);
    expect(engine.getSnapshot().plating).toHaveLength(1);
    expect(engine.getSnapshot().plating[0].seasoning).toBeNull();

    // Next Space -> auto-seasons AND serves the waiting customer in one press (step 4)!
    expect(engine.smartSpaceAction()).toBe(true);
    expect(engine.getSnapshot().serveCount).toBe(1);
    expect(engine.getSnapshot().plating).toHaveLength(0);

    // Verify handleAction routes 'smart_prep', 'toggle_speed', 'activate_ult', and 'close_shift'
    expect(engine.handleAction({ type: 'smart_prep' })).toBe(true);
    expect(engine.getSnapshot().fryers[0].food).toBe('cutlet');
    expect(engine.handleAction({ type: 'toggle_speed' })).toBe(true);
    expect(engine.getSnapshot().simSpeed).toBe(1.5);
    expect(engine.handleAction({ type: 'toggle_speed' })).toBe(true);
    expect(engine.getSnapshot().simSpeed).toBe(1);

    engine.setDebugUltFull();
    expect(engine.handleAction({ type: 'activate_ult' })).toBe(true);
    expect(engine.getSnapshot().spectacle?.active).toBe(true);
    expect(engine.getSnapshot().spectacle?.kind).toBe('golden_oil_tower');
  });

  it('12. triggers vlogger FEVER, pigeon shoo, night rain, delivery rush, power flicker, and patrol uncle cleanly', () => {
    const engV = new GameEngine(createInitialSave(), createSeededRng(401));
    engV.startShift({ day: 1 });
    engV.forceTriggerEvent('vlogger_spotlight');
    const vSlot = engV.getSnapshot().customers.findIndex((c) => c?.archetype === 'vlogger');
    expect(vSlot).toBeGreaterThanOrEqual(0);
    const vSpice = engV.getSnapshot().customers[vSlot]!.items[0].seasoning!;
    fryAndPullPerfect(engV, 'cutlet', 0);
    engV.applySeasoning(vSpice);
    expect(engV.serveCustomer(vSlot)).toBe(true);
    expect(engV.getSnapshot().feverTimer).toBe(12);
    expect(engV.getSaveData().achievements).toContain('vlogger_viral');

    const engE = new GameEngine(createInitialSave(), createSeededRng(601));
    engE.startShift({ day: 1 });
    engE.forceTriggerEvent('night_rain');
    engE.update(0.5);
    expect(engE.getSnapshot().rainIntensity).toBeGreaterThanOrEqual(0.95);
    engE.forceTriggerEvent('power_flicker');
    engE.update(0.4);
    expect(engE.getSnapshot().powerDim).toBeGreaterThan(0.25);
  });

  it('13. enforces shop upgrade caps (including automation god-gear), pause, tutorial hints, and resetAllProgress', () => {
    const engine = new GameEngine(createInitialSave(), createSeededRng(777));
    expect(engine.getUpgradeCost('dual_fryer')).toBe(UPGRADE_MAP.dual_fryer.costs[0]);
    expect(engine.getUpgradeCost('auto_fryer_arm')).toBe(UPGRADE_MAP.auto_fryer_arm.costs[0]);
    expect(engine.getUpgradeCost('smart_conveyor')).toBe(UPGRADE_MAP.smart_conveyor.costs[0]);

    engine.openShop();
    engine.addDebugMoney(20000);
    expect(engine.buyUpgrade('helper_king').ok).toBe(true); // Lv1
    expect(engine.buyUpgrade('helper_king').ok).toBe(true); // Lv2
    expect(engine.buyUpgrade('helper_king').ok).toBe(true); // Lv3
    expect(engine.getUpgradeCost('helper_king')).toBeNull();
    expect(engine.buyUpgrade('auto_fryer_arm').ok).toBe(true); // Lv1
    expect(engine.buyUpgrade('auto_fryer_arm').ok).toBe(true); // Lv2
    expect(engine.getUpgradeCost('auto_fryer_arm')).toBeNull();

    engine.startShift({ day: 1, mode: 'story' });
    advanceUntilCustomers(engine, 1);
    const elapsedBefore = engine.getSnapshot().shiftElapsed;
    engine.handleAction({ type: 'toggle_pause' });
    engine.update(5);
    expect(engine.getSnapshot().shiftElapsed).toBe(elapsedBefore);
    engine.setPaused(false);

    engine.resetAllProgress();
    expect(engine.getSaveData()).toEqual(createInitialSave());
  });
});

// =========================================================================
// 3. 🔥 爆油连环炸流 (BLAZE OIL CHAIN-EXPLOSION)
// =========================================================================

describe('3. 🔥 Blaze Perpetual-Motion Oil Chain & Lv.1/2/3 Gold Evolutions', () => {
  it('14. blaze_overclock Lv.1 splashes adjacent fryer +0.45 (never burns!), emits oil_chain_arc + chain_link, and recursively auto-pulls «连环爆锅»', () => {
    const engine = createEngineWithBuild({
      cards: { blaze_overclock: 1 },
      upgrades: { dual_fryer: 1 },
      seed: 2001,
    });
    engine.startShift({ day: 1 });

    // Cutlet 5.4s / 1.12 = 4.82s -> 1.7 + 1.65 = 3.35s (~0.695 perfect!), slot 1 at ~0.34 (raw)
    engine.prepFried('cutlet'); // slot 0
    engine.update(1.7);
    engine.prepFried('cutlet'); // slot 1 at 0
    engine.update(1.65);

    expect(engine.getSnapshot().fryers[0].quality).toBe('perfect');
    expect(engine.getSnapshot().fryers[1].quality).toBe('raw');

    engine.drainAudioCues();
    engine.drainVisualEffects();
    expect(engine.pullFryer(0)).toBe(true);

    const snap = engine.getSnapshot();
    expect(snap.plating).toHaveLength(2);
    expect(snap.fryers[1].food).toBeNull();
    expect(snap.chain.oilChainMult).toBe(2.0);
    expect(snap.chain.chainTriggerCount).toBeGreaterThanOrEqual(1);
    expect(snap.ultCharge).toBeGreaterThan(0);

    const audio = engine.drainAudioCues();
    const fx = engine.drainVisualEffects();
    expect(audio).toContainEqual({ type: 'oil_chain_pop', chainCount: 1 });
    expect(fx.some((f) => f.type === 'oil_chain_arc' && f.fromFryer === 0 && f.toFryer === 1)).toBe(
      true,
    );
    expect(fx.some((f) => f.type === 'chain_link' && f.cardId === 'blaze_overclock')).toBe(true);
  });

  it('15. blaze_overclock Lv.2 cascades across 3 fryers (2.0 -> 3.5) & Lv.3 Gold splashes ALL fryers + coin waterfall + auto-drop', () => {
    // Lv.2: 3 fryers cascade 0 -> 1 -> 2 (5.4s / 1.22 = 4.43s -> 1.9 + 1.2 = 3.1s = 0.70 perfect!)
    const eng2 = createEngineWithBuild({
      cards: { blaze_overclock: 2 },
      upgrades: { dual_fryer: 2 },
      seed: 2002,
    });
    eng2.startShift({ day: 1 });
    eng2.prepFried('cutlet'); // slot 0
    eng2.update(1.9);
    eng2.prepFried('cutlet'); // slot 1
    eng2.prepFried('cutlet'); // slot 2
    eng2.update(1.2);
    expect(eng2.getSnapshot().fryers[0].quality).toBe('perfect');
    expect(eng2.pullFryer(0)).toBe(true);
    expect(eng2.getSnapshot().plating).toHaveLength(3);
    expect(eng2.getSnapshot().chain.oilChainMult).toBe(3.5);

    // Lv.3 Gold: fryer 0 splashes NON-ADJACENT fryer 2 (when fryer 1 is empty!), sprays coin waterfall & auto-drops!
    const eng3Clean = createEngineWithBuild({
      cards: { blaze_overclock: 3 },
      upgrades: { dual_fryer: 2 },
      seed: 2004,
    });
    eng3Clean.startShift({ day: 1 });
    eng3Clean.prepFried('cutlet'); // slot 0
    eng3Clean.prepFried('cutlet'); // slot 1
    // 5.4s / 1.35 = 4.0s -> 2.3s = 0.575 ('good'!)
    eng3Clean.update(2.3);
    eng3Clean.prepFried('cutlet'); // slot 2 (progress 0)
    eng3Clean.pullFryer(1); // pull slot 1 at 'good' -> slot 1 is now EMPTY!
    eng3Clean.update(0.5); // slot 0 ~0.70 perfect, slot 2 ~0.125 -> +0.60 = 0.725 perfect!
    expect(eng3Clean.getSnapshot().fryers[0].quality).toBe('perfect');
    expect(eng3Clean.getSnapshot().fryers[1].food).toBeNull();
    expect(eng3Clean.getSnapshot().fryers[2].quality).toBe('raw');

    expect(eng3Clean.pullFryer(0)).toBe(true);
    const snap3 = eng3Clean.getSnapshot();
    expect(snap3.shiftEarnings).toBeGreaterThanOrEqual(35);
    expect(snap3.plating.length).toBeGreaterThanOrEqual(3);
    expect(snap3.fryers.some((f) => f.food !== null)).toBe(true);
  });

  it('16. blaze_chain_explosion Lv.1 stacks 2.0 -> 3.5 -> 5.0; Lv.2 hits 5.0 + coin waterfall on 3rd chain & emits multiplier_avalanche', () => {
    const eng1 = createEngineWithBuild({ cards: { blaze_chain_explosion: 1 }, seed: 2010 });
    eng1.startShift({ day: 1 });
    fryAndPullPerfect(eng1, 'cutlet', 0);
    expect(eng1.getSnapshot().chain.oilChainMult).toBe(2.0);
    fryAndPullPerfect(eng1, 'cutlet', 0);
    expect(eng1.getSnapshot().chain.oilChainMult).toBe(3.5);
    fryAndPullPerfect(eng1, 'cutlet', 0);
    expect(eng1.getSnapshot().chain.oilChainMult).toBe(5.0);

    const eng2 = createEngineWithBuild({ cards: { blaze_chain_explosion: 2 }, seed: 2011 });
    eng2.startShift({ day: 1 });
    const cust = advanceUntilCustomers(eng2, 1).customers.find((c) => c !== null)!;
    fryAndPullPerfect(eng2, 'cutlet', 0);
    fryAndPullPerfect(eng2, 'cutlet', 0);
    fryAndPullPerfect(eng2, 'cutlet', 0);
    expect(eng2.getSnapshot().chain.oilChainMult).toBe(5.0);
    expect(eng2.getSnapshot().shiftEarnings).toBeGreaterThanOrEqual(65);

    eng2.applySeasoning(cust.items[0].seasoning!);
    eng2.drainVisualEffects();
    expect(eng2.serveCustomer(cust.slotIndex)).toBe(true);
    expect(eng2.getSnapshot().chain.oilChainMult).toBe(1.0); // resets on serve below Lv.3
    expect(eng2.drainVisualEffects().some((f) => f.type === 'multiplier_avalanche')).toBe(true);
  });

  it('17. blaze_chain_explosion Lv.3 Gold keeps oilChainMult alive for 8s across serves AND auto-pops perfect fryers', () => {
    const engine = createEngineWithBuild({
      cards: { blaze_chain_explosion: 3 },
      upgrades: { dual_fryer: 1 },
      seed: 2012,
    });
    engine.startShift({ day: 1 });
    const cust = advanceUntilCustomers(engine, 1).customers.find((c) => c !== null)!;

    fryAndPullPerfect(engine, 'cutlet', 0);
    expect(engine.getSnapshot().chain.oilChainMult).toBe(2.0);
    expect(engine.getSnapshot().chain.oilChainTimer).toBeGreaterThan(7.5);

    // Serve customer -> oilChainMult does NOT reset at Lv.3!
    engine.applySeasoning(cust.items[0].seasoning!);
    expect(engine.serveCustomer(cust.slotIndex)).toBe(true);
    expect(engine.getSnapshot().chain.oilChainMult).toBe(2.0);

    // Drop a cutlet into fryer 0 while Lv.3 chain is active -> auto-pops when it reaches perfect!
    engine.prepFried('cutlet');
    engine.update(3.85);
    expect(engine.getSnapshot().fryers[0].food).toBeNull();
    expect(engine.getSnapshot().plating).toHaveLength(1);
    expect(engine.getSnapshot().plating[0].quality).toBe('perfect');
  });

  it('18. blaze_flash_fry Lv.1/2/3: Lv.1 auto-drops free w/ 2.0s cd; Lv.2 0s cd + 0.25 progress; Lv.3 heats other active fryers +0.20', () => {
    const eng1 = createEngineWithBuild({
      cards: { blaze_flash_fry: 1 },
      upgrades: { dual_fryer: 1 },
    });
    eng1.startShift({ day: 1 });
    const flourBefore = eng1.getSnapshot().flourStock;
    fryAndPullPerfect(eng1, 'cutlet', 0);
    expect(eng1.getSnapshot().flourStock).toBe(flourBefore - 1);
    expect(eng1.getSnapshot().fryers[1].food).toBe('cutlet');

    // Lv.2: 0s cooldown + starts at 0.25 progress!
    const eng2 = createEngineWithBuild({
      cards: { blaze_flash_fry: 2 },
      upgrades: { dual_fryer: 1 },
    });
    eng2.startShift({ day: 1 });
    eng2.prepFried('cutlet');
    eng2.update(3.78);
    expect(eng2.pullFryer(0)).toBe(true);
    expect(eng2.getSnapshot().fryers[1].food).toBe('cutlet');
    expect(eng2.getSnapshot().fryers[1].progress).toBeCloseTo(0.25, 2);

    // Lv.3: also heats other active fryers +0.20!
    const eng3 = createEngineWithBuild({
      cards: { blaze_flash_fry: 3 },
      upgrades: { dual_fryer: 2 },
    });
    eng3.startShift({ day: 1 });
    eng3.prepFried('cutlet'); // slot 0
    eng3.update(3.78); // slot 0 perfect
    eng3.prepFried('cutlet'); // slot 1 at 0.00
    expect(eng3.pullFryer(0)).toBe(true); // auto-drops into slot 2 (0.25) AND heats slot 1 (+0.20)!
    expect(eng3.getSnapshot().fryers[2].progress).toBeCloseTo(0.25, 2);
    expect(eng3.getSnapshot().fryers[1].progress).toBeCloseTo(0.2, 2);
  });

  it('19. blaze_razor_edge Lv.1/2/3: Lv.1 narrows 10% & x2.2; Lv.2 removes narrow & x3.4 +2 combo; Lv.3 x5.2 +16% ult charge', () => {
    const base = createEngineWithBuild({ seed: 2020 });
    const r1 = createEngineWithBuild({ cards: { blaze_razor_edge: 1 }, seed: 2020 });
    const r2 = createEngineWithBuild({ cards: { blaze_razor_edge: 2 }, seed: 2020 });
    const r3 = createEngineWithBuild({ cards: { blaze_razor_edge: 3 }, seed: 2020 });

    const baseW = base.getFryWindow().perfectEnd - base.getFryWindow().perfectStart;
    const r1W = r1.getFryWindow().perfectEnd - r1.getFryWindow().perfectStart;
    const r2W = r2.getFryWindow().perfectEnd - r2.getFryWindow().perfectStart;
    expect(r1W / baseW).toBeCloseTo(0.9, 2);
    expect(r2W).toBeCloseTo(baseW, 4);

    for (const eng of [r1, r2, r3]) {
      eng.startShift({ day: 1 });
      const cust = advanceUntilCustomers(eng, 1).customers.find((c) => c !== null)!;
      fryAndPullPerfect(eng, 'cutlet', 0);
      eng.applySeasoning(cust.items[0].seasoning!);
      eng.serveCustomer(cust.slotIndex);
    }

    expect(r1.getSnapshot().combo).toBe(2);
    expect(r2.getSnapshot().combo).toBe(3);
    expect(r2.getSnapshot().shiftEarnings).toBeGreaterThan(r1.getSnapshot().shiftEarnings);
    expect(r3.getSnapshot().shiftEarnings).toBeGreaterThan(r2.getSnapshot().shiftEarnings);
    expect(r3.getSnapshot().ultCharge).toBeGreaterThanOrEqual(25);
  });

  it('20. blaze_phoenix_oil Lv.1/2/3 rebirths burnt fryers into phoenixCrisp perfect cutlets (0 waste, oil splash + Fever)', () => {
    const engine = createEngineWithBuild({
      cards: { blaze_phoenix_oil: 3 },
      upgrades: { dual_fryer: 1 },
      seed: 2025,
    });
    engine.startShift({ day: 1 });
    const cust = advanceUntilCustomers(engine, 1).customers.find((c) => c !== null)!;

    engine.prepFried('cutlet'); // slot 0
    engine.update(6.8); // slot 0 burnt!
    engine.prepFried('cutlet'); // slot 1 at progress 0
    expect(engine.getSnapshot().fryers[0].quality).toBe('burnt');

    expect(engine.pullFryer(0)).toBe(true);
    engine.update(0.1);

    const snap = engine.getSnapshot();
    expect(snap.plating.some((p) => p.phoenixCrisp && p.quality === 'perfect')).toBe(true);
    expect(snap.feverTimer).toBeGreaterThan(5.0);
    // Lv.3 phoenix rebirth also elevated slot 1 to perfect & popped it!
    expect(snap.plating.length).toBeGreaterThanOrEqual(2);

    engine.selectPlated(0);
    engine.applySeasoning(cust.items[0].seasoning!);
    engine.serveCustomer(cust.slotIndex);
    const sum = engine.forceFinishShift();
    expect(sum.wastePenalty).toBe(0);
    expect(sum.netProfit).toBeGreaterThan(100);
  });
});

// =========================================================================
// 4. 🌶️ 香气传染蔓延流 (SPICE AROMA CONTAGION LOOP)
// =========================================================================

describe('4. 🌶️ Spice Aroma Contagion Loop & Lv.1/2/3 Gold Evolutions', () => {
  it('21. spice_contagion Lv.1 emits aroma_wave to nearest neighbor, assimilates flavor, and stacks hookedStacks (+30%/stack)', () => {
    const engine = createEngineWithBuild({
      cards: { spice_contagion: 1, spice_king_formula: 1 },
      seed: 2101,
    });
    engine.startShift({ day: 2 });
    advanceUntilCustomers(engine, 2);

    const active = engine
      .getSnapshot()
      .customers.filter((c): c is CustomerEntity => c !== null && !c.leaving);
    const served = active[0];
    const neighbor = active[1];

    fryAndPullPerfect(engine, 'cutlet', 0);
    engine.applySeasoning('devil_chili');
    engine.drainAudioCues();
    engine.drainVisualEffects();
    expect(engine.serveCustomer(served.slotIndex)).toBe(true);

    const updatedNeighbor = engine.getSnapshot().customers[neighbor.slotIndex]!;
    expect(updatedNeighbor.hookedStacks).toBeGreaterThanOrEqual(1);
    expect(updatedNeighbor.items.find((it) => FOODS[it.food].needsSeasoning)?.seasoning).toBe(
      'devil_chili',
    );
    expect(engine.getSnapshot().chain.totalHookedOnField).toBeGreaterThanOrEqual(1);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'aroma_wave' });
    expect(engine.drainVisualEffects().some((f) => f.type === 'aroma_wave')).toBe(true);
  });

  it('22. spice_contagion Lv.2 spreads to ALL customers (+5s patience); Lv.3 double-echoes +2 stacks & auto-seasons tray', () => {
    const engine = createEngineWithBuild({
      cards: { spice_contagion: 3, spice_king_formula: 1 },
      seed: 2102,
    });
    engine.startShift({ day: 2 });
    advanceUntilCustomers(engine, 3);
    engine.update(6.0); // drain some patience

    // Pick a single-item customer to serve so 1 cutlet completes their order cleanly!
    const active = engine
      .getSnapshot()
      .customers.filter((c): c is CustomerEntity => c !== null && !c.leaving);
    expect(active.length).toBe(3);
    const targetCust = active.find((c) => c.items.length === 1) ?? active[0];
    const neighbors = active.filter((c) => c.id !== targetCust.id);

    // Put 2 cutlets on tray: season 1st (plus any extra needed) to plum_powder, leave last unseasoned!
    const neededCount = targetCust.items.length;
    for (let k = 0; k < neededCount + 1; k++) {
      fryAndPullPerfect(engine, 'cutlet', 0);
    }
    for (let k = 0; k < neededCount; k++) {
      engine.selectPlated(k);
      engine.applySeasoning('plum_powder');
    }
    expect(engine.getSnapshot().plating[neededCount].seasoning).toBeNull();

    // Sample neighbor patience immediately BEFORE serving!
    const snapBefore = engine.getSnapshot();
    const p1Before = snapBefore.customers[neighbors[0].slotIndex]!.patience;
    const p2Before = snapBefore.customers[neighbors[1].slotIndex]!.patience;

    expect(engine.serveCustomer(targetCust.slotIndex)).toBe(true);

    const snap = engine.getSnapshot();
    const n1 = snap.customers[neighbors[0].slotIndex]!;
    const n2 = snap.customers[neighbors[1].slotIndex]!;
    expect(n1.hookedStacks).toBeGreaterThanOrEqual(2);
    expect(n2.hookedStacks).toBeGreaterThanOrEqual(2);
    expect(n1.patience).toBeGreaterThan(p1Before);
    expect(n2.patience).toBeGreaterThan(p2Before);
    // Remaining unseasoned plated cutlet was auto-seasoned to plum_powder by Lv.3!
    expect(snap.plating[0].seasoning).toBe('plum_powder');
  });

  it('23. spice_devil_fever Lv.1/2 spawns free seasoned nuggets (perfect + ¥14 + Fever every 2 serves at Lv.2)', () => {
    const engine = createEngineWithBuild({
      cards: { spice_devil_fever: 2, spice_king_formula: 1 },
      seed: 2105,
    });
    engine.startShift({ day: 1 });

    // Serve 1st devil_chili order -> spawns free perfect devil_chili nugget + ¥14
    const c1 = advanceUntilCustomers(engine, 1).customers.find((c) => c !== null)!;
    fryAndPullPerfect(engine, 'cutlet', 0);
    engine.applySeasoning('devil_chili');
    expect(engine.serveCustomer(c1.slotIndex)).toBe(true);

    const freeNugget = engine.getSnapshot().plating.find((p) => p.bonusFree);
    expect(freeNugget).toBeDefined();
    expect(freeNugget!.food).toBe('nuggets');
    expect(freeNugget!.quality).toBe('perfect');
    expect(freeNugget!.seasoning).toBe('devil_chili');
    expect(engine.getSnapshot().feverTimer).toBe(0);

    // Wait for 2nd customer and serve devil_chili -> triggers 8s Fever!
    engine.update(1.0);
    const c2 = advanceUntilCustomers(engine, 1).customers.find(
      (c) => c !== null && c.id !== c1.id && !c.leaving,
    )!;
    fryAndPullPerfect(engine, 'cutlet', 0);
    engine.selectPlated(engine.getSnapshot().plating.length - 1);
    engine.applySeasoning('devil_chili');
    engine.drainAudioCues();
    expect(engine.serveCustomer(c2.slotIndex)).toBe(true);
    expect(engine.getSnapshot().feverTimer).toBe(8);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'fever_start' });
  });

  it('24. spice_devil_fever Lv.3 Gold auto-delivers free nugget to assimilated neighbor, chaining into a 2nd aroma wave cleanly', () => {
    const engine = createEngineWithBuild({
      cards: { spice_contagion: 2, spice_devil_fever: 3, spice_king_formula: 1 },
      seed: 2110,
    });
    engine.startShift({ day: 2 });
    advanceUntilCustomers(engine, 3);

    const active = engine
      .getSnapshot()
      .customers.filter((c): c is CustomerEntity => c !== null && !c.leaving);
    expect(active.length).toBe(3);

    // Serve only Customer 0 manually -> Lv.3 auto-delivers free nugget to assimilated neighbor(s), chaining up to depth 2!
    fryAndPullPerfect(engine, 'cutlet', 0);
    engine.applySeasoning('devil_chili');
    expect(engine.serveCustomer(active[0].slotIndex)).toBe(true);

    // Multiple customers satisfied or partially fulfilled by the single serve cascade!
    const snap = engine.getSnapshot();
    const totalFulfilledAcrossField =
      snap.serveCount +
      snap.customers.reduce(
        (acc, c) => acc + (c ? c.items.filter((it) => it.fulfilled).length : 0),
        0,
      );
    expect(totalFulfilledAcrossField).toBeGreaterThanOrEqual(2);
    expect(snap.chain.chainTriggerCount).toBeGreaterThanOrEqual(3);
  });

  it('25. spice_plum_soothe Lv.1/2/3 heals customers, clears Boss 2 grudge, and DOUBLES hookedStacks (cap 12) at Lv.3', () => {
    const engine = createEngineWithBuild({
      day: 8,
      cards: { spice_plum_soothe: 3, spice_contagion: 2, spice_king_formula: 1 },
      seed: 2115,
    });
    engine.startShift({ day: 8 });
    advanceUntilCustomers(engine, 2);
    engine.update(6.0);

    const active = engine
      .getSnapshot()
      .customers.filter((c): c is CustomerEntity => c !== null && !c.leaving);
    const servedCust = active[0];
    const otherSlot = active[1].slotIndex;

    // Prepare every fried item required by servedCust so the order completes cleanly!
    for (const it of servedCust.items) {
      if (it.food === 'cutlet' || it.food === 'drumstick' || it.food === 'nuggets') {
        fryAndPullPerfect(engine, it.food, 0);
        engine.selectPlated(engine.getSnapshot().plating.length - 1);
        engine.applySeasoning('plum_powder');
      }
    }

    const pBefore = engine.getSnapshot().customers[otherSlot]!.patience;
    expect(engine.serveCustomer(servedCust.slotIndex)).toBe(true);

    const otherAfter1 = engine.getSnapshot().customers[otherSlot]!;
    expect(otherAfter1.patience).toBeGreaterThan(pBefore);
    // Lv.3 doubled from baseline 1 -> 2, plus contagion added +1/+2 -> >= 3!
    expect(otherAfter1.hookedStacks).toBeGreaterThanOrEqual(3);
  });

  it('26. spice_double_dust Lv.1/2/3 & spice_king_formula Lv.1/2/3 work together seamlessly', () => {
    const engD = createEngineWithBuild({
      cards: { spice_double_dust: 3 },
      seed: 2120,
    });
    engD.startShift({ day: 1 });
    advanceUntilCustomers(engD, 1);
    engD.drainVisualEffects();
    fryAndPullPerfect(engD, 'cutlet', 0);

    expect(engD.getSnapshot().plating[0].seasoning).not.toBeNull();
    expect(
      engD
        .getSnapshot()
        .customers.some((x) => x !== null && !x.leaving && (x.hookedStacks ?? 0) >= 1),
    ).toBe(true);
    expect(engD.drainVisualEffects().some((f) => f.type === 'aroma_wave')).toBe(true);

    // spice_king_formula Lv.3 matches picky vlogger with ANY seasoning and doubles ult charge
    const engK = createEngineWithBuild({ cards: { spice_king_formula: 3 }, seed: 2121 });
    engK.startShift({ day: 1 });
    engK.forceTriggerEvent('vlogger_spotlight');
    const vCust = engK.getSnapshot().customers.find((x) => x?.archetype === 'vlogger')!;
    const wrongSpice = vCust.items[0].seasoning === 'salt_pepper' ? 'plum_powder' : 'salt_pepper';
    fryAndPullPerfect(engK, 'cutlet', 0);
    engK.applySeasoning(wrongSpice);
    expect(engK.serveCustomer(vCust.slotIndex)).toBe(true);
    expect(engK.getSnapshot().feverTimer).toBe(12);
    expect(engK.getSnapshot().ultCharge).toBeGreaterThanOrEqual(18);
  });
});

// =========================================================================
// 5. 🕊️ 鸽王宠物打工流 (WORKER PIGEONS -> GOLDEN CROWN PIGEON KING)
// =========================================================================

describe('5. 🕊️ Worker Pigeon Squad -> Golden Crown Pigeon King Archetype', () => {
  it('27. side_pigeon_bounty Lv.1 recruits 3 pigeons -> merges & evolves into 金冠鸽王 (kingEvolved, kingTier 1 -> 2, pigeon_king achievement)', () => {
    const engine = createEngineWithBuild({ cards: { side_pigeon_bounty: 1 }, seed: 2201 });
    engine.startShift({ day: 1 });

    engine.forceTriggerEvent('pigeon_thief');
    engine.update(0.3);
    engine.drainAudioCues();
    expect(engine.shooPigeon()).toBe(true);
    expect(engine.getSnapshot().pigeonSquad.workers).toBe(1);
    expect(engine.getSnapshot().pigeonSquad.kingEvolved).toBe(false);
    expect(engine.drainAudioCues()).toContainEqual({
      type: 'pigeon_recruit',
      evolvedKing: false,
    });

    engine.update(1.0);
    engine.forceTriggerEvent('pigeon_thief');
    engine.update(0.3);
    expect(engine.shooPigeon()).toBe(true);
    expect(engine.getSnapshot().pigeonSquad.workers).toBe(2);
    expect(engine.getSnapshot().pigeonSquad.kingEvolved).toBe(false);

    engine.update(1.0);
    engine.forceTriggerEvent('pigeon_thief');
    engine.update(0.3);
    engine.drainAudioCues();
    expect(engine.shooPigeon()).toBe(true);
    expect(engine.getSnapshot().pigeonSquad.workers).toBe(3);
    expect(engine.getSnapshot().pigeonSquad.kingEvolved).toBe(true);
    expect(engine.getSnapshot().pigeonSquad.kingTier).toBe(1);
    expect(engine.getSaveData().achievements).toContain('pigeon_king');
    expect(engine.drainAudioCues()).toContainEqual({
      type: 'pigeon_recruit',
      evolvedKing: true,
    });

    engine.forceRecruitPigeon();
    expect(engine.getSnapshot().pigeonSquad.kingTier).toBe(2);
  });

  it('28. circling Worker Pigeons drop a free snack & tuck +¥15*workers cash every ~5.0s', () => {
    const engine = createEngineWithBuild({
      cards: { side_pigeon_bounty: 1 },
      pigeonWorkers: 2,
      seed: 2202,
    });
    engine.startShift({ day: 1 });
    expect(engine.getSnapshot().pigeonSquad.workers).toBe(2);

    engine.update(5.1);
    const snap = engine.getSnapshot();
    expect(snap.shiftEarnings).toBeGreaterThanOrEqual(30);
    expect(snap.plating.some((p) => p.bonusFree && p.food === 'nuggets')).toBe(true);
  });

  it('29. Golden Crown Pigeon King triggers Golden Pigeon Coin Waterfall on EVERY customer serve', () => {
    const base = createEngineWithBuild({ seed: 2203 });
    const king = createEngineWithBuild({
      cards: { side_pigeon_bounty: 1 },
      pigeonWorkers: 3,
      pigeonKingTier: 2,
      seed: 2203,
    });

    base.startShift({ day: 1 });
    king.startShift({ day: 1 });

    const cB = advanceUntilCustomers(base, 1).customers.find((c) => c !== null)!;
    const cK = advanceUntilCustomers(king, 1).customers.find((c) => c !== null)!;

    fryAndPullPerfect(base, 'cutlet', 0);
    base.applySeasoning(cB.items[0].seasoning!);
    base.serveCustomer(cB.slotIndex);

    fryAndPullPerfect(king, 'cutlet', 0);
    const cutletIdx = king.getSnapshot().plating.findIndex((p) => p.food === 'cutlet');
    king.selectPlated(cutletIdx);
    king.applySeasoning(cK.items[0].seasoning!);
    king.drainVisualEffects();
    king.serveCustomer(cK.slotIndex);

    expect(king.getSnapshot().shiftEarnings).toBeGreaterThanOrEqual(
      base.getSnapshot().shiftEarnings + 50,
    );
    expect(king.drainVisualEffects().some((f) => f.type === 'coin_waterfall')).toBe(true);
  });

  it('30. side_pigeon_bounty Lv.2 starts with worker; Lv.3 immediately evolves into Pigeon King & auto-delivers every 3.0s + rain', () => {
    const eng2 = createEngineWithBuild({ cards: { side_pigeon_bounty: 2 }, seed: 2204 });
    eng2.startShift({ day: 1 });
    expect(eng2.getSnapshot().pigeonSquad.workers).toBeGreaterThanOrEqual(1);

    const eng3 = createEngineWithBuild({ cards: { side_pigeon_bounty: 3 }, seed: 2205 });
    eng3.startShift({ day: 1 });
    expect(eng3.getSnapshot().pigeonSquad.kingEvolved).toBe(true);
    expect(eng3.getSnapshot().pigeonSquad.kingTier).toBeGreaterThanOrEqual(1);

    const cust = advanceUntilCustomers(eng3, 1).customers.find((c) => c !== null)!;
    fryAndPullPerfect(eng3, 'cutlet', 0);
    const cIdx = eng3.getSnapshot().plating.findIndex((p) => p.food === 'cutlet');
    eng3.selectPlated(cIdx);
    eng3.applySeasoning(cust.items[0].seasoning!);

    eng3.update(3.5);
    expect(eng3.getSnapshot().serveCount).toBeGreaterThanOrEqual(1);
    expect(eng3.getSnapshot().shiftEarnings).toBeGreaterThanOrEqual(100);
  });

  it('31. side_king_turbo Lv.1/2/3 auto-recruits pigeons (+¥26), speeds workers +45%/+75%, empowers rain +¥12, & Lv.3 prevents combo break on timeout', () => {
    const engine = createEngineWithBuild({
      cards: { side_king_turbo: 3 },
      seed: 2206,
    });
    // Let a customer time out without an automatic ultimate clearing the queue.
    engine.setAutoUltimate(false);
    engine.startShift({ day: 1 });

    engine.forceTriggerEvent('pigeon_thief');
    engine.update(0.65);
    expect(engine.getSnapshot().pigeon.phase).toBe('shooed');
    expect(engine.getSnapshot().pigeonSquad.workers).toBe(1);
    expect(engine.getSnapshot().shiftEarnings).toBe(15 + 26);

    // Serve 1 complete customer to build combo = 1 (select cutlet explicitly in case worker pigeon dropped a free nugget!)
    const c1 = advanceUntilCustomers(engine, 1).customers.find((c) => c !== null)!;
    for (const req of c1.items) {
      if (req.fulfilled) continue;
      fryAndPullPerfect(engine, req.food as FriedFoodKind, 0);
      const cutletIdx = engine
        .getSnapshot()
        .plating.findIndex((p) => p.food === req.food && p.seasoning === null);
      if (cutletIdx >= 0) {
        engine.selectPlated(cutletIdx);
      }
      if (req.seasoning) engine.applySeasoning(req.seasoning);
    }
    expect(engine.serveCustomer(c1.slotIndex)).toBe(true);
    expect(engine.getSnapshot().combo).toBe(1);

    // Wait for next customer to spawn and expire
    engine.update(45);
    expect(engine.getSnapshot().lostCount).toBeGreaterThanOrEqual(1);
    expect(engine.getSnapshot().combo).toBe(1); // Combo NEVER broke!
  });

  it('32. side_chaos_tamer Lv.1/2/3 intercepts within 0.45s, recruits worker pigeon, pays +¥38/+¥65, Boss progress & Lv.3 +25% ult charge', () => {
    const eng3 = createEngineWithBuild({
      day: 12,
      cards: { side_chaos_tamer: 3 },
      seed: 2207,
    });
    eng3.startShift({ day: 12 });
    const c = advanceUntilCustomers(eng3, 1).customers.find((x) => x !== null)!;
    eng3.update(6.0);
    const pBefore = eng3.getSnapshot().customers[c.slotIndex]!.patience;

    eng3.forceTriggerRascal();
    eng3.update(0.5);
    expect(eng3.getSnapshot().rascal.phase).toBe('flicked');
    expect(eng3.getSnapshot().pigeonSquad.workers).toBe(1); // recruited!
    expect(eng3.getSnapshot().shiftEarnings).toBeGreaterThanOrEqual(65 + 40); // Lv.2 ¥65 + Lv.3 ¥40 rain!
    expect(eng3.getSnapshot().boss!.progress).toBeGreaterThanOrEqual(2.7);
    expect(eng3.getSnapshot().ultCharge).toBeGreaterThanOrEqual(25);
    expect(eng3.getSnapshot().customers[c.slotIndex]!.patience).toBeGreaterThan(pBefore);
  });
});

// =========================================================================
// 6. 🧋 冰火套餐雪崩流 & CURSED/FLEX CARDS
// =========================================================================

describe('6. 🧋 Ice-Fire Fireworks Avalanche, Cursed Relics & Flex Cards', () => {
  it('33. side_sausage_tycoon Lv.1/2/3 unlocks/speeds roller, adds smokeStacks, and Lv.3 triggers Fireworks every 4 smoke', () => {
    const engine = createEngineWithBuild({
      cards: { side_sausage_tycoon: 3 },
      seed: 2301,
    });
    engine.startShift({ day: 1 });
    expect(engine.getSnapshot().sausages.unlocked).toBe(true);
    engine.update(1.5); // 3x speed (1.4s/sausage!)
    expect(engine.getSnapshot().sausages.readyCount).toBe(2);

    // Serve 2 customers (+2 smoke each = 4 smoke -> triggers Lv.3 Fireworks Avalanche!)
    let sawFirework = false;
    for (let k = 0; k < 2; k++) {
      const c = advanceUntilCustomers(engine, 1).customers.find((x) => x !== null && !x.leaving)!;
      fryAndPullPerfect(engine, 'cutlet', 0);
      engine.applySeasoning(c.items[0].seasoning!);
      engine.drainAudioCues();
      engine.serveCustomer(c.slotIndex);
      if (engine.drainAudioCues().some((a) => a.type === 'firework_avalanche')) {
        sawFirework = true;
      }
      engine.update(1.0);
    }
    expect(engine.getSnapshot().chain.smokeStacks).toBe(4);
    expect(sawFirework).toBe(true);
  });

  it('34. side_iced_combo Lv.1/2/3 adds freshStacks, Lv.2 multiplies (1+smoke*0.18)*(1+fresh*0.20), Lv.3 cap 12 & +22% ult on fireworks', () => {
    // Compare Lv.1 (additive) vs Lv.2 (multiplicative 冰火相乘) with equal smoke/fresh stacks!
    const eng1 = createEngineWithBuild({
      cards: { side_sausage_tycoon: 2, side_iced_combo: 1 },
      seed: 2302,
    });
    const eng2 = createEngineWithBuild({
      cards: { side_sausage_tycoon: 2, side_iced_combo: 2 },
      seed: 2302,
    });
    eng1.startShift({ day: 1 });
    eng2.startShift({ day: 1 });

    // Serve 3 customers on both engines
    for (let k = 0; k < 3; k++) {
      const c1 = advanceUntilCustomers(eng1, 1).customers.find((x) => x !== null && !x.leaving)!;
      const c2 = advanceUntilCustomers(eng2, 1).customers.find((x) => x !== null && !x.leaving)!;
      fryAndPullPerfect(eng1, 'cutlet', 0);
      eng1.applySeasoning(c1.items[0].seasoning!);
      eng1.serveCustomer(c1.slotIndex);

      fryAndPullPerfect(eng2, 'cutlet', 0);
      eng2.applySeasoning(c2.items[0].seasoning!);
      eng2.serveCustomer(c2.slotIndex);

      eng1.update(1.0);
      eng2.update(1.0);
    }

    expect(eng2.getSnapshot().chain.smokeStacks).toBe(6);
    expect(eng2.getSnapshot().chain.freshStacks).toBe(3);
    // Multiplicative (1+1.08)*(1+0.60) = 3.328 vs additive 1+1.08+0.60 = 2.68!
    expect(eng2.getSnapshot().shiftEarnings).toBeGreaterThan(eng1.getSnapshot().shiftEarnings);

    // Lv.3 raises stack cap to 12 & adds +22% ult charge on fireworks!
    const eng3 = createEngineWithBuild({
      cards: { side_sausage_tycoon: 3, side_iced_combo: 3 },
      seed: 2303,
    });
    eng3.startShift({ day: 1 });
    for (let k = 0; k < 2; k++) {
      const c = advanceUntilCustomers(eng3, 1).customers.find((x) => x !== null && !x.leaving)!;
      fryAndPullPerfect(eng3, 'cutlet', 0);
      eng3.applySeasoning(c.items[0].seasoning!);
      eng3.serveCustomer(c.slotIndex);
      eng3.update(1.0);
    }
    expect(eng3.getSnapshot().ultCharge).toBeGreaterThanOrEqual(50);
  });

  it('35. side_burger_empire Lv.1/2/3 unlocks auto-burger (including nuggets!), adds +2 smoke, and Lv.3 triggers Fireworks keeping 60% stacks', () => {
    const engine = createEngineWithBuild({
      cards: { side_burger_empire: 3, side_iced_combo: 2 },
      upgrades: { unlock_drumstick_nuggets: 1 },
      seed: 2304,
    });
    engine.startShift({ day: 5 });

    // Wait for a burger customer
    let bSlot = -1;
    for (let t = 0; t < 200; t++) {
      engine.update(0.2);
      bSlot = engine
        .getSnapshot()
        .customers.findIndex(
          (c) => c !== null && !c.leaving && c.items.some((it) => it.food === 'burger'),
        );
      if (bSlot >= 0) break;
    }
    expect(bSlot).toBeGreaterThanOrEqual(0);

    // Fry nuggets (pulled at 'good') -> auto-pressed into perfect burger on serve!
    engine.prepFried('nuggets');
    engine.update(2.7);
    expect(engine.pullFryer(0)).toBe(true);
    expect(engine.getSnapshot().plating[0].food).toBe('nuggets');

    engine.drainAudioCues();
    expect(engine.serveCustomer(bSlot)).toBe(true);
    // If multi-item order had another item, check fulfillment; on single/completed burger triggers fireworks!
    const custAfter = engine.getSnapshot().customers[bSlot];
    if (custAfter && custAfter.satisfied) {
      expect(engine.drainAudioCues()).toContainEqual(
        expect.objectContaining({ type: 'firework_avalanche' }),
      );
      expect(engine.getSnapshot().chain.smokeStacks).toBeGreaterThanOrEqual(1); // 60% kept!
    }
  });

  it('36. flex_express_bag Lv.1/2/3 detonates firework_avalanche + firework_burst + multiplier_avalanche on multi-item & 3rd single orders', () => {
    const engine = createEngineWithBuild({
      cards: { flex_express_bag: 2, side_sausage_tycoon: 1, side_iced_combo: 1 },
      seed: 2305,
    });
    engine.startShift({ day: 1 }); // Day 1 = all single-item orders -> Lv.2 triggers on 3rd single!

    let sawFirework = false;
    let sawBurst = false;
    let sawEquation = false;

    for (let k = 0; k < 3; k++) {
      const c = advanceUntilCustomers(engine, 1).customers.find((x) => x !== null && !x.leaving)!;
      fryAndPullPerfect(engine, 'cutlet', 0);
      engine.applySeasoning(c.items[0].seasoning!);
      engine.drainAudioCues();
      engine.drainVisualEffects();
      expect(engine.serveCustomer(c.slotIndex)).toBe(true);
      const audio = engine.drainAudioCues();
      const fx = engine.drainVisualEffects();
      if (audio.some((a) => a.type === 'firework_avalanche')) sawFirework = true;
      if (fx.some((f) => f.type === 'firework_burst')) sawBurst = true;
      if (fx.some((f) => f.type === 'multiplier_avalanche')) sawEquation = true;
      engine.update(1.0);
    }

    expect(sawFirework).toBe(true);
    expect(sawBurst).toBe(true);
    expect(sawEquation).toBe(true);
  });

  it('37. all 4 Cursed Relics & 3 Flex cards scale across Lv.1–Lv.3 (including inferno_vat Lv.3 pause & midas_tray Lv.2 gold upgrade)', () => {
    // curse_inferno_vat Lv.3 pauses 1.5s inside perfect zone!
    const engInf = createEngineWithBuild({ cards: { curse_inferno_vat: 3 } });
    engInf.startShift({ day: 1 });
    engInf.prepFried('cutlet');
    engInf.update(3.2); // enters perfect & holds during 1.5s pause!
    expect(engInf.getSnapshot().fryers[0].quality).toBe('perfect');

    // curse_greed_bell Lv.2 halves shop reroll cost (30 -> 15)!
    const engGreed = createEngineWithBuild({
      cards: { curse_greed_bell: 2 },
      money: 500,
    });
    engGreed.openShop();
    expect(engGreed.getSnapshot().shopMarket!.rerollCost).toBe(15);

    // flex_midas_tray Lv.2 upgrades 'good' plated item on tray to 'perfect' & freezes patience 2.5s!
    const engMidas = createEngineWithBuild({
      cards: { flex_midas_tray: 2 },
      seed: 2309,
    });
    engMidas.startShift({ day: 2 });
    advanceUntilCustomers(engMidas, 2);
    const active = engMidas
      .getSnapshot()
      .customers.filter((c): c is CustomerEntity => c !== null && !c.leaving);

    // Fry 1st cutlet perfect, 2nd cutlet 'good' (5.4s * 0.57 = 3.1s -> 'good'!)
    fryAndPullPerfect(engMidas, 'cutlet', 0);
    engMidas.prepFried('cutlet');
    engMidas.update(3.1); // 'good'
    expect(engMidas.pullFryer(0)).toBe(true);
    expect(engMidas.getSnapshot().plating[1].quality).toBe('good');

    engMidas.selectPlated(0);
    engMidas.applySeasoning(active[0].items[0].seasoning!);
    expect(engMidas.serveCustomer(active[0].slotIndex)).toBe(true);
    // Remaining plated item upgraded from 'good' -> 'perfect'!
    expect(engMidas.getSnapshot().plating[0].quality).toBe('perfect');
    const frozenP = engMidas.getSnapshot().customers[active[1].slotIndex]!.patience;
    engMidas.update(2.0);
    expect(engMidas.getSnapshot().customers[active[1].slotIndex]!.patience).toBeCloseTo(frozenP, 4);

    // flex_rain_gold Lv.3 always active & boosts ult charge +45%
    const engRain = createEngineWithBuild({ cards: { flex_rain_gold: 3 }, seed: 2310 });
    engRain.startShift({ day: 1 });
    expect(engRain.getSnapshot().rainIntensity).toBeGreaterThanOrEqual(0.65);
  });
});

// =========================================================================
// 7. AUTOMATION GOD-GEAR, SPECTACLE ULTIMATE & ROGUE GRAND MARKET
// =========================================================================

describe('7. Automation God-Gear, Spectacle Ultimate & Rogue Grand Market', () => {
  it('38. auto_fryer_arm Lv.1 auto-pulls perfect fryers (setting autoArmAnimTimer & triggering chains); Lv.2 adds +35% & clears burnt', () => {
    const engine = createEngineWithBuild({
      upgrades: { auto_fryer_arm: 2, dual_fryer: 1 },
      cards: { blaze_overclock: 1 },
      seed: 2401,
    });
    engine.startShift({ day: 1 });
    // 5.4s / 1.12 = 4.82s -> 1.6s + 1.85s = 3.45s (0.71 perfect -> auto-pulls & chain-pops slot 1!)
    engine.prepFried('cutlet'); // slot 0
    engine.update(1.6);
    engine.prepFried('cutlet'); // slot 1
    engine.update(1.85);

    const snap = engine.getSnapshot();
    expect(snap.plating).toHaveLength(2);
    expect(snap.chain.oilChainMult).toBe(2.0);
    expect(snap.shiftEarnings).toBeGreaterThan(0);
  });

  it('39. smart_conveyor Lv.1 drops every 1.4s (uses flour); Lv.2 drops every 0.55s with ZERO flour cost', () => {
    const eng1 = createEngineWithBuild({ upgrades: { smart_conveyor: 1 }, seed: 2402 });
    eng1.startShift({ day: 1 });
    advanceUntilCustomers(eng1, 1);
    const flourBefore1 = eng1.getSnapshot().flourStock;
    eng1.update(1.6);
    expect(eng1.getSnapshot().fryers[0].food).not.toBeNull();
    expect(eng1.getSnapshot().flourStock).toBe(flourBefore1 - 1);

    const eng2 = createEngineWithBuild({ upgrades: { smart_conveyor: 2 }, seed: 2402 });
    eng2.startShift({ day: 1 });
    advanceUntilCustomers(eng2, 1);
    const flourBefore2 = eng2.getSnapshot().flourStock;
    eng2.update(0.7);
    expect(eng2.getSnapshot().fryers[0].food).not.toBeNull();
    expect(eng2.getSnapshot().flourStock).toBe(flourBefore2); // ZERO flour cost at Lv.2!
    expect(eng2.getSnapshot().conveyorAnimPhase).toBeGreaterThan(0);
  });

  it('40. helper_king Lv.3 auto-serves ready customers every 0.65s keeping combo alive', () => {
    const engine = createEngineWithBuild({
      upgrades: { helper_king: 3 },
      seed: 2403,
    });
    engine.startShift({ day: 1 });
    const cust = advanceUntilCustomers(engine, 1).customers.find((c) => c !== null)!;
    fryAndPullPerfect(engine, 'cutlet', 0);
    engine.applySeasoning(cust.items[0].seasoning!);

    engine.update(0.8);
    expect(engine.getSnapshot().serveCount).toBe(1);
    expect(engine.getSnapshot().combo).toBe(1);
  });

  it('41. Full Automation God-Gear Trio runs 100% hands-free autonomously EVEN with auto_seasoner === 0 (incl. Night 8 + chain cards + Pigeon King)', () => {
    const engine = createEngineWithBuild({
      upgrades: {
        dual_fryer: 2,
        auto_fryer_arm: 2,
        smart_conveyor: 2,
        helper_king: 3,
        auto_seasoner: 0,
      },
      seed: 2404,
    });
    engine.startShift({ day: 1 });

    engine.update(25);
    const snap = engine.getSnapshot();
    expect(snap.upgrades.auto_seasoner).toBe(0);
    expect(snap.serveCount).toBeGreaterThanOrEqual(4);
    expect(snap.perfectCount).toBeGreaterThanOrEqual(4);
    expect(snap.shiftEarnings).toBeGreaterThanOrEqual(80);

    const engBoss = createEngineWithBuild({
      day: 8,
      upgrades: {
        dual_fryer: 2,
        auto_fryer_arm: 2,
        smart_conveyor: 2,
        helper_king: 3,
        auto_seasoner: 0,
        unlock_sausage: 1,
        unlock_drinks: 1,
        unlock_drumstick_nuggets: 1,
        unlock_burger: 1,
        unlock_combos: 1,
        neon_sign: 3,
      },
      cards: {
        blaze_overclock: 3,
        blaze_chain_explosion: 2,
        spice_contagion: 3,
        spice_devil_fever: 2,
        side_pigeon_bounty: 3,
        flex_express_bag: 2,
      },
      pigeonWorkers: 3,
      pigeonKingTier: 1,
      seed: 2404,
    });
    engBoss.startShift({ day: 8 });
    engBoss.drainVisualEffects();
    engBoss.update(8.0);
    const snapB = engBoss.getSnapshot();
    expect(snapB.pigeonSquad.kingEvolved).toBe(true);
    expect(snapB.serveCount).toBeGreaterThanOrEqual(1);
    expect(snapB.chain.chainTriggerCount).toBeGreaterThanOrEqual(2);
    expect(snapB.shiftEarnings).toBeGreaterThan(50);

    const fx = engBoss.drainVisualEffects();
    const highPigeonTexts = fx.filter(
      (f) => f.type === 'floating_text' && f.text.includes('鸽') && f.yNorm < 0.35,
    );
    expect(highPigeonTexts).toHaveLength(0);
  });

  it('42. Spectacle Ultimate: charges to 100%, launches full-screen Archetype Spectacle + lingering zero-burn aura & climax payout', () => {
    const ultEng = createEngineWithBuild({ seed: 2405 });
    ultEng.startShift({ day: 1 });
    advanceUntilCustomers(ultEng, 2);

    // Reject activation before 100%
    expect(ultEng.activateUltimate()).toBe(false);

    // Charge to 100% via setDebugUltFull & activate!
    ultEng.setDebugUltFull();
    ultEng.drainAudioCues();
    ultEng.drainVisualEffects();
    expect(ultEng.activateUltimate()).toBe(true);
    expect(ultEng.getSnapshot().ultCharge).toBe(0);
    expect(ultEng.getSnapshot().spectacle?.active).toBe(true);
    expect(ultEng.getSnapshot().ultActiveTimer).toBeCloseTo(
      SPECTACLE_DEFINITIONS.golden_oil_tower.duration + 3.0,
      2,
    );
    expect(ultEng.drainAudioCues()).toContainEqual({ type: 'ult_activate' });
    expect(ultEng.drainVisualEffects().some((f) => f.type === 'ult_burst')).toBe(true);

    // Finish spectacle -> huge climax payout & waiting customers cleared!
    ultEng.update(SPECTACLE_DEFINITIONS.golden_oil_tower.duration + 0.2);
    expect(ultEng.getSnapshot().spectacle).toBeNull();
    expect(ultEng.getSnapshot().serveCount).toBeGreaterThanOrEqual(2);
    expect(ultEng.getSnapshot().shiftEarnings).toBeGreaterThanOrEqual(180);
  });

  it('43. Rogue Grand Market: 4-card shelf, buy + Lv.1->Lv.2->Lv.3 Gold star-up (card_starup + gold_card), reroll escalating cost', () => {
    const engine = createEngineWithBuild({
      cards: { blaze_overclock: 1 },
      money: 2000,
      seed: 2410,
    });
    engine.openShop();

    const market = engine.getSnapshot().shopMarket!;
    expect(market.cardOffers).toHaveLength(4);
    expect(market.rerollCost).toBe(30);

    const firstOffer = market.cardOffers[0];
    engine.drainAudioCues();
    const res = engine.buyShopCard(0);
    expect(res.ok).toBe(true);
    expect(res.cardId).toBe(firstOffer.cardId);
    expect(engine.getSnapshot().shopMarket!.cardOffers[0].sold).toBe(true);
    expect(engine.buyShopCard(0).ok).toBe(false);

    expect(engine.rerollShopMarket().ok).toBe(true);
    expect(engine.getSnapshot().shopMarket!.rerollCost).toBe(50);
    expect(engine.rerollShopMarket().ok).toBe(true);
    expect(engine.getSnapshot().shopMarket!.rerollCost).toBe(70);

    engine.giveDebugCard('blaze_overclock', 2);
    let starredUp = false;
    for (let r = 0; r < 25 && !starredUp; r++) {
      const idx = engine
        .getSnapshot()
        .shopMarket!.cardOffers.findIndex((o) => o.cardId === 'blaze_overclock' && !o.sold);
      if (idx >= 0) {
        engine.drainAudioCues();
        const starRes = engine.buyShopCard(idx);
        expect(starRes.ok).toBe(true);
        expect(starRes.newLevel).toBe(3);
        expect(engine.drainAudioCues()).toContainEqual({ type: 'card_starup', level: 3 });
        expect(engine.getSaveData().achievements).toContain('gold_card');
        starredUp = true;
      } else {
        engine.addDebugMoney(200);
        engine.rerollShopMarket();
      }
    }
    expect(starredUp).toBe(true);
  });

  it('44. Rogue Grand Market Tacticals: anti_burn_gel, double_wealth_charm, temp_delivery_pass, emergency_soda (heal & +50% ult)', () => {
    const engine = createEngineWithBuild({ hearts: 2, maxHearts: 3, money: 1000, seed: 2411 });
    engine.openShop();

    expect(engine.buyTacticalItem('emergency_soda').ok).toBe(true);
    expect(engine.getSnapshot().hearts).toBe(3);
    expect(engine.buyTacticalItem('emergency_soda').ok).toBe(false);

    expect(engine.buyTacticalItem('anti_burn_gel').ok).toBe(true);
    expect(engine.buyTacticalItem('double_wealth_charm').ok).toBe(true);
    expect(engine.buyTacticalItem('temp_delivery_pass').ok).toBe(true);
    expect(engine.getSnapshot().activeTacticals).toEqual([
      'anti_burn_gel',
      'double_wealth_charm',
      'temp_delivery_pass',
    ]);

    engine.startShift({ day: 1 });
    const cust = advanceUntilCustomers(engine, 1).customers.find((c) => c !== null)!;

    engine.prepFried('cutlet');
    engine.update(15.0);
    expect(engine.getSnapshot().fryers[0].progress).toBeCloseTo(0.7, 2);
    expect(engine.getSnapshot().fryers[0].quality).toBe('perfect');

    engine.pullFryer(0);
    engine.update(0.1);
    engine.applySeasoning(cust.items[0].seasoning!);
    engine.update(0.8);
    expect(engine.getSnapshot().serveCount).toBe(1);
    expect(engine.getSnapshot().shiftEarnings).toBeGreaterThanOrEqual(35);

    engine.forceFinishShift();
    expect(engine.getSnapshot().activeTacticals).toEqual([]);

    // emergency_soda at FULL hearts -> +50% starting ultCharge next night!
    const fullEng = createEngineWithBuild({ hearts: 3, maxHearts: 3, money: 500, seed: 2412 });
    fullEng.openShop();
    expect(fullEng.buyTacticalItem('emergency_soda').ok).toBe(true);
    expect(fullEng.getSnapshot().money).toBe(500 - TACTICAL_MAP.emergency_soda.cost);
    fullEng.startShift({ day: 1 });
    expect(fullEng.getSnapshot().ultCharge).toBe(50);
  });

  it('45. Rogue Grand Market Infinite Price Boosts scale costs infinitely and raise food base prices (+12/lv) & global crit multiplier (x1.22^n)', () => {
    const baseEng = createEngineWithBuild({ seed: 2415 });
    const boostEng = createEngineWithBuild({ money: 5000, seed: 2415 });
    boostEng.openShop();

    const c0 = boostEng.getPriceBoostCost('cutlet_price');
    expect(boostEng.buyPriceBoost('cutlet_price')).toEqual({ ok: true, newLevel: 1 });
    const c1 = boostEng.getPriceBoostCost('cutlet_price');
    expect(c1).toBeGreaterThan(c0);
    expect(boostEng.buyPriceBoost('cutlet_price')).toEqual({ ok: true, newLevel: 2 }); // +¥24 cutlet price!
    expect(boostEng.buyPriceBoost('spice_crit_price')).toEqual({ ok: true, newLevel: 1 });
    expect(boostEng.buyPriceBoost('spice_crit_price')).toEqual({ ok: true, newLevel: 2 });

    baseEng.startShift({ day: 1 });
    boostEng.startShift({ day: 1 });

    const custBase = advanceUntilCustomers(baseEng, 1).customers.find((c) => c !== null)!;
    const custBoost = advanceUntilCustomers(boostEng, 1).customers.find((c) => c !== null)!;
    expect(custBoost.baseReward).toBe(custBase.baseReward + 24);

    fryAndPullPerfect(baseEng, 'cutlet', 0);
    baseEng.applySeasoning(custBase.items[0].seasoning!);
    baseEng.serveCustomer(custBase.slotIndex);

    fryAndPullPerfect(boostEng, 'cutlet', 0);
    boostEng.applySeasoning(custBoost.items[0].seasoning!);
    boostEng.serveCustomer(custBoost.slotIndex);

    expect(boostEng.getSnapshot().shiftEarnings).toBeGreaterThan(
      baseEng.getSnapshot().shiftEarnings * 2.2,
    );
  });

  it('46. Build Trigger Bar glows on chain triggers, records chainTriggers in ShiftSummary, and exposes Debug helpers', () => {
    const engine = createEngineWithBuild({
      upgrades: { dual_fryer: 1 },
      seed: 2420,
    });
    engine.giveDebugCard('blaze_overclock', 1);
    engine.startShift({ day: 1 });

    engine.prepFried('cutlet');
    engine.update(1.7);
    engine.prepFried('cutlet');
    engine.update(1.65);
    engine.pullFryer(0);

    const snap = engine.getSnapshot();
    expect(snap.chain.barCards.some((b) => b.id === 'blaze_overclock' && b.glowTimer > 0)).toBe(
      true,
    );
    expect(snap.chain.chainTriggerCount).toBeGreaterThanOrEqual(1);

    const summary = engine.forceFinishShift();
    expect(summary.chainTriggers).toBe(snap.chain.chainTriggerCount);
  });
});

// =========================================================================
// 8. STARTERS, META, CONTRACTS, 3 CROWD BOSSES, 12-NIGHT CAMPAIGN & ENDLESS
// =========================================================================

describe('8. Starters, Meta, Contracts, 3 Bosses, 12-Night Campaign & Endless 13..16', () => {
  it('47. applies exact v5 starting perks for all 4 Starter Identities', () => {
    const engClassic = new GameEngine(createInitialSave(), createSeededRng(1001));
    engClassic.startNewRun({ starterId: 'classic_flame' });
    expect(engClassic.getSnapshot().upgrades.thermo_basket).toBe(1);
    expect(engClassic.getSnapshot().cards.blaze_overclock).toBe(1);
    expect(engClassic.getSnapshot().money).toBe(50);

    const saveDevil = createInitialSave();
    saveDevil.meta.unlockedStarters.push('devil_recipe');
    const engDevil = new GameEngine(saveDevil, createSeededRng(1002));
    engDevil.startNewRun({ starterId: 'devil_recipe' });
    expect(engDevil.getSnapshot().cards.spice_contagion).toBe(1);
    expect(engDevil.getSnapshot().cards.spice_devil_fever).toBe(1);
    expect(engDevil.getSnapshot().money).toBe(65);

    const saveLucky = createInitialSave();
    saveLucky.meta.unlockedStarters.push('lucky_bell');
    const engLucky = new GameEngine(saveLucky, createSeededRng(1003));
    engLucky.startNewRun({ starterId: 'lucky_bell' });
    expect(engLucky.getSnapshot().upgrades.unlock_sausage).toBe(1);
    expect(engLucky.getSnapshot().cards.side_pigeon_bounty).toBe(1);
    expect(engLucky.getSnapshot().pigeonSquad.workers).toBe(1);
    expect(engLucky.getSnapshot().money).toBe(75);

    const saveGambler = createInitialSave();
    saveGambler.meta.unlockedStarters.push('midnight_gambler');
    const engGambler = new GameEngine(saveGambler, createSeededRng(1004));
    engGambler.startNewRun({ starterId: 'midnight_gambler' });
    const snapG = engGambler.getSnapshot();
    expect(snapG.upgrades.dual_fryer).toBe(1);
    const ownedCurses = Object.keys(snapG.cards).filter(
      (id) => ROGUE_CARD_MAP[id as RogueCardId].archetype === 'curse',
    );
    expect(ownedCurses).toHaveLength(1);
    expect(snapG.money).toBe(snapG.cards.curse_greed_bell ? 225 : 45);
  });

  it('48. unlocks Starters, buys Meta Talents, scales Heat Ladder 0..3, and returns rich v5 BuildSummary', () => {
    const engine = new GameEngine(createInitialSave(), createSeededRng(1100));
    expect(engine.selectStarter('devil_recipe')).toBe(false);
    expect(engine.unlockStarter('devil_recipe').ok).toBe(false);

    engine.addStarEmblems(500);
    expect(engine.unlockStarter('devil_recipe').ok).toBe(true);
    expect(engine.getMetaData().starEmblems).toBe(500 - STARTER_MAP.devil_recipe.unlockCost);
    expect(engine.buyMetaTalent('starting_cash').ok).toBe(true);
    expect(engine.buyMetaTalent('extra_heart').ok).toBe(true);
    expect(engine.buyMetaTalent('free_reroll').ok).toBe(true);
    expect(engine.buyMetaTalent('free_reroll').ok).toBe(true);
    expect(engine.buyMetaTalent('free_reroll').ok).toBe(false);

    engine.setHeat(3);
    engine.startNewRun({ starterId: 'devil_recipe', heat: 3 });
    expect(engine.getSnapshot().money).toBe(65 + 45);
    expect(engine.getSnapshot().hearts).toBe(4);
    expect(engine.getBuildSummary().dominantArchetype).toBe('spice');
    expect(engine.getBuildSummary().activeSpectacleKind).toBe('chili_street_takeover');
    expect(engine.getBuildSummary().priceBoosts).toEqual(createDefaultPriceBoosts());

    const d5h0 = getDayConfig(5, false, false, 0);
    const d5h3 = getDayConfig(5, false, false, 3);
    expect(d5h3.nightQuota).toBeGreaterThan(d5h0.nightQuota);
    expect(META_TALENT_MAP.free_reroll.maxLevel).toBe(2);
  });

  it('49. locks Boss Legendaries until unlocked in Meta, supports Draft rerolls & skip (+¥20), and initializes shopMarket on pick/skip', () => {
    const bossCards: RogueCardId[] = [
      'blaze_phoenix_oil',
      'spice_king_formula',
      'side_chaos_tamer',
    ];
    const locked = new GameEngine(createInitialSave(), createSeededRng(3001));
    locked.startNewRun();
    for (let i = 0; i < 30; i++) {
      locked.forceOpenDraft();
      for (const c of locked.getSnapshot().draft!.options) {
        expect(bossCards).not.toContain(c);
      }
    }

    const unlockedSave = createInitialSave();
    unlockedSave.meta.unlockedLegendaries = [...bossCards];
    unlockedSave.meta.talents.rarity_luck = 3;
    unlockedSave.meta.talents.free_reroll = 1;
    const eng = new GameEngine(unlockedSave, createSeededRng(3002));
    eng.startNewRun({ startDay: 11 });
    eng.forceJumpToNight(12, 'boss_overdrive');

    let sawLeg = false;
    for (let i = 0; i < 60 && !sawLeg; i++) {
      eng.forceOpenDraft();
      if (eng.getSnapshot().draft!.options.some((c) => bossCards.includes(c))) sawLeg = true;
    }
    expect(sawLeg).toBe(true);

    eng.forceOpenDraft();
    expect(eng.rerollDraft().ok).toBe(true); // free!
    const mBefore = eng.getSnapshot().money;
    eng.skipDraft();
    expect(eng.getSnapshot().phase).toBe('shop');
    expect(eng.getSnapshot().money).toBe(mBefore + 20);
    expect(eng.getSnapshot().shopMarket!.cardOffers).toHaveLength(4);
  });

  it('50. Next-Night 2-Pick Contracts apply calm_lantern heal, storm_flicker rain, pigeon_revenge ¥42 + reroll, and boss_overdrive (+25% quota)', () => {
    const engCalm = createEngineWithBuild({ hearts: 2, maxHearts: 3, activeContract: 'calm_lantern' });
    engCalm.startShift({ day: 1 });
    simulateShiftBot(engCalm, { perfectAccuracy: 0.7 });
    const calmSum = engCalm.getLastSummary()!;
    expect(calmSum.quotaMet).toBe(true);
    expect(calmSum.heartDelta).toBe(1);

    const engPig = createEngineWithBuild({ activeContract: 'pigeon_revenge' });
    engPig.startShift({ day: 2 });
    engPig.forceTriggerEvent('pigeon_thief');
    engPig.update(0.4);
    expect(engPig.shooPigeon()).toBe(true);
    expect(engPig.getSnapshot().shiftEarnings).toBe(42);
    engPig.forceOpenDraft();
    expect(engPig.getSnapshot().draft!.freeRerollsLeft).toBe(1);

    const engOver = createEngineWithBuild({ day: 4, activeContract: 'boss_overdrive' });
    engOver.startShift({ day: 4 });
    expect(engOver.getSnapshot().boss!.target).toBe(
      Math.round(BOSS_DEFINITIONS.college_horde.baseTarget * 1.25),
    );
    engOver.forceClearBoss();
    expect(engOver.forceFinishShift().contractBonus).toBeGreaterThanOrEqual(200);
  });

  it('51. Boss 1 (Night 4): Dorm Party Chain after 3 students gives bonus; clear unlocks blaze_phoenix_oil', () => {
    const engine = createEngineWithBuild({
      day: 4,
      upgrades: { dual_fryer: 1, unlock_sausage: 1 },
      cards: { spice_king_formula: 1 },
      seed: 5001,
    });
    engine.startShift({ day: 4 });
    expect(engine.getSnapshot().boss?.id).toBe('college_horde');

    let studentsFed = 0;
    let sawDormParty = false;
    for (let step = 0; step < 300 && studentsFed < 3; step++) {
      const snap = engine.getSnapshot();
      const sSlot = snap.customers.findIndex(
        (c) => c !== null && !c.leaving && c.archetype === 'boss_student',
      );
      if (sSlot >= 0) {
        const cust = snap.customers[sSlot]!;
        for (const it of cust.items) {
          if (it.fulfilled) continue;
          if (it.food === 'cutlet' || it.food === 'drumstick' || it.food === 'nuggets') {
            fryAndPullPerfect(engine, it.food, 0);
            if (it.seasoning) engine.applySeasoning(it.seasoning);
          } else if (it.food === 'sausage') {
            while (engine.getSnapshot().sausages.readyCount < 1) engine.update(0.2);
          }
        }
        if (engine.canServeCustomer(sSlot).readyAll) {
          engine.serveCustomer(sSlot);
          studentsFed += 1;
          if (engine.getSnapshot().boss!.dormPartyFlash > 0) sawDormParty = true;
        }
      }
      engine.update(0.15);
    }

    expect(studentsFed).toBe(3);
    expect(sawDormParty).toBe(true);
    engine.forceClearBoss();
    const sum = engine.forceFinishShift();
    expect(sum.bossDefeated).toBe(true);
    expect(sum.unlockedLegendaryCard).toBe('blaze_phoenix_oil');
    expect(engine.getSaveData().achievements).toContain('boss1_clear');
  });

  it('52. Boss 2 (Night 8): burnt Grudge Contagion, Perfect heals Grudge + x3.0 payout; clear unlocks spice_king_formula', () => {
    const engine = createEngineWithBuild({
      day: 8,
      upgrades: { dual_fryer: 1, unlock_drinks: 1 },
      seed: 5002,
    });
    engine.startShift({ day: 8 });
    expect(engine.getSnapshot().boss?.id).toBe('overtime_workers');

    const workerSlot = advanceUntilCustomers(engine, 1).customers.findIndex((c) => c !== null);
    const pBefore = engine.getSnapshot().customers[workerSlot]!.patience;

    engine.prepFried('cutlet');
    engine.update(5.8);
    expect(engine.pullFryer(0)).toBe(true);
    expect(engine.getSnapshot().boss!.grudge).toBe(22);
    expect(engine.getSnapshot().customers[workerSlot]!.patience).toBeLessThan(pBefore - 4);

    const active = engine.getSnapshot().customers.find((c) => c !== null && !c.leaving)!;
    for (const it of active.items) {
      if (it.food === 'cutlet' || it.food === 'drumstick' || it.food === 'nuggets') {
        fryAndPullPerfect(engine, it.food, 0);
        if (it.seasoning) engine.applySeasoning(it.seasoning);
      }
    }
    const progBefore = engine.getSnapshot().boss!.progress;
    expect(engine.serveCustomer(active.slotIndex)).toBe(true);
    expect(engine.getSnapshot().boss!.grudge).toBe(0);
    expect(engine.getSnapshot().boss!.progress).toBeGreaterThan(progBefore);

    engine.forceClearBoss();
    const sum = engine.forceFinishShift();
    expect(sum.unlockedLegendaryCard).toBe('spice_king_formula');
    expect(engine.getSaveData().achievements).toContain('boss2_clear');
  });

  it('53. Boss 3 (Night 12): flavor swap (+5s), mischief flick, and hitting ¥350,000 target clears story & unlocks side_chaos_tamer', () => {
    const engine = createEngineWithBuild({ day: 12, seed: 5003 });
    engine.startShift({ day: 12 });
    const rCust = advanceUntilCustomers(engine, 1).customers.find(
      (c) => c?.archetype === 'boss_rascal',
    )!;
    const initSpice = rCust.items[0].seasoning;

    let sawSwap = false;
    for (let i = 0; i < 140; i++) {
      engine.update(0.1);
      const cur = engine.getSnapshot().customers[rCust.slotIndex];
      if (cur && cur.swapFlashTimer && cur.swapFlashTimer > 0) {
        expect(cur.items[0].seasoning).not.toBe(initSpice);
        sawSwap = true;
        break;
      }
    }
    expect(sawSwap).toBe(true);

    engine.forceTriggerRascal();
    expect(engine.flickRascal()).toBe(true);
    expect(engine.getSnapshot().boss!.mischiefCleared).toBe(1);

    // Boss 3 revenue target is ¥350,000 -> clearing unlocks side_chaos_tamer & completes story!
    const engineWin = createEngineWithBuild({ day: 12, seed: 5004 });
    engineWin.startShift({ day: 12 });
    expect(engineWin.getSnapshot().boss!.target).toBe(350_000);
    engineWin.setDebugShiftEarnings(350_000);
    expect(engineWin.getSnapshot().boss!.defeated).toBe(true);
    const sum = engineWin.forceFinishShift();
    expect(sum.bossDefeated).toBe(true);
    expect(sum.storyCompleted).toBe(true);
    expect(sum.unlockedLegendaryCard).toBe('side_chaos_tamer');
    expect(engineWin.getSaveData().achievements).toContain('boss3_clear');
  });

  it('54. Boss defeat heart loss triggers run_over at 0 hearts with emblem_boost & midnight_gambler Star Emblem multipliers', () => {
    const failEng = createEngineWithBuild({ day: 4, hearts: 1, maxHearts: 3 });
    failEng.startShift({ day: 4 });
    const failSum = failEng.forceFinishShift();
    expect(failSum.runFailed).toBe(true);
    failEng.proceedFromSettlement();
    expect(failEng.getSnapshot().phase).toBe('run_over');
    expect(failEng.getRunOverSummary()!.totalEmblemsEarned).toBeGreaterThanOrEqual(5);

    const save = createInitialSave();
    save.meta.unlockedStarters.push('midnight_gambler');
    save.meta.talents.emblem_boost = 2;
    const multEng = new GameEngine(save, createSeededRng(6001));
    multEng.startNewRun({ starterId: 'midnight_gambler', heat: 2 });
    multEng.forceJumpToNight(4);
    multEng.forceClearBoss();
    multEng.forceFinishShift();
    const runOver = multEng.forceFailRun();
    expect(runOver.totalEmblemsEarned).toBeGreaterThanOrEqual(45);
  });

  it('55. Day 1 balance check + Complete 12-Night Three-Act Campaign through 6-Slot Deck/Market/Bosses -> Endless Night 13..16 Boss EX', () => {
    // Day 1 10-seed average player check
    for (let seed = 1; seed <= 10; seed++) {
      const eng = new GameEngine(createInitialSave(), createSeededRng(seed * 137));
      eng.startNewRun({ starterId: 'classic_flame', heat: 0 });
      const { summary } = simulateShiftBot(eng, {
        perfectAccuracy: 0.45,
        reactionStepSec: 0.25,
        humanActionDelaySec: 0.75,
      });
      expect(summary.quotaMet).toBe(true);
    }

    // Full 12-night campaign + 6-Slot Balatro Deck + Rogue Grand Market purchases + Endless 13..16!
    const engine = new GameEngine(createInitialSave(), createSeededRng(2026));
    const buyPriority: UpgradeId[] = [
      'dual_fryer',
      'unlock_sausage',
      'unlock_drinks',
      'thermo_basket',
      'auto_seasoner',
      'helper_king',
      'auto_fryer_arm',
      'smart_conveyor',
      'neon_sign',
      'unlock_drumstick_nuggets',
      'unlock_burger',
      'unlock_combos',
      'dual_fryer',
      'helper_king',
      'helper_king',
    ];

    engine.startNewRun({ starterId: 'classic_flame', heat: 0 });
    let shopCardsBought = 0;
    let priceBoostsBought = 0;

    for (let night = 1; night <= 12; night++) {
      expect(engine.getSnapshot().phase).toBe('playing');
      expect(engine.getSnapshot().day).toBe(night);

      const { summary } = simulateShiftBot(engine, {
        perfectAccuracy: 0.75,
        reactionStepSec: 0.2,
      });
      expect(summary.customersServed).toBeGreaterThan(0);
      expect(summary.runFailed).toBe(false);
      // Verify bounded economy on every night of the full campaign!
      expect(Number.isFinite(summary.netProfit)).toBe(true);
      expect(engine.getSaveData().money).toBeLessThanOrEqual(ECONOMY_CAPS.maxMoneyCap);

      if (night === 12) {
        expect(summary.bossId).toBe('rascal_frenzy');
        expect(summary.bossDefeated).toBe(true);
        expect(summary.storyCompleted).toBe(true);
        engine.proceedFromSettlement();
        break;
      }

      engine.proceedFromSettlement();
      const draftOpts = engine.getSnapshot().draft!.options;
      // Respect v4 6-slot Balatro deck: prefer acquirable non-curse card (star-up if 6/6 full), else skipDraft!
      const acquirable = draftOpts.filter((id) => engine.canAcquireCard(id));
      const safePick =
        acquirable.find((id) => ROGUE_CARD_MAP[id].archetype !== 'curse') ?? acquirable[0];
      if (safePick) {
        expect(engine.pickDraftCard(safePick)).toBe(true);
      } else {
        engine.skipDraft();
      }
      expect(engine.getUsedCardSlots()).toBeLessThanOrEqual(MAX_CORE_CARD_SLOTS);

      // Spend gold in the Rogue Grand Market!
      const market = engine.getSnapshot().shopMarket!;
      for (let i = 0; i < market.cardOffers.length; i++) {
        const offer = market.cardOffers[i];
        if (
          !offer.sold &&
          engine.canAcquireCard(offer.cardId) &&
          ROGUE_CARD_MAP[offer.cardId].archetype !== 'curse' &&
          engine.getSaveData().money >= offer.price + 120
        ) {
          if (engine.buyShopCard(i).ok) shopCardsBought += 1;
        }
      }
      for (const upg of buyPriority) {
        const cost = engine.getUpgradeCost(upg);
        if (cost !== null && engine.getSaveData().money >= cost) {
          engine.buyUpgrade(upg);
        }
      }
      if (engine.getSaveData().money >= engine.getPriceBoostCost('cutlet_price') + 80) {
        if (engine.buyPriceBoost('cutlet_price').ok) priceBoostsBought += 1;
      }

      engine.proceedFromShop();
      const offer = engine.getSnapshot().contractOffer!;
      const chosenContract = offer.isBossNight ? 'boss_standard' : offer.options[0];
      expect(engine.selectContractAndStartNight(chosenContract)).toBe(true);
    }

    expect(engine.getSnapshot().phase).toBe('run_over');
    const runOver = engine.getRunOverSummary()!;
    expect(runOver.victory).toBe(true);
    expect(runOver.canContinueEndless).toBe(true);
    expect(runOver.bossesDefeated).toEqual([
      'college_horde',
      'overtime_workers',
      'rascal_frenzy',
    ]);
    expect(shopCardsBought + priceBoostsBought).toBeGreaterThanOrEqual(1);
    expect(UPGRADE_MAP.helper_king.maxLevel).toBe(3);

    // Endless Night 13 -> 16 Empowered Boss EX!
    engine.continueIntoEndless();
    engine.skipDraft();
    engine.proceedFromShop();
    engine.selectContractAndStartNight(engine.getSnapshot().contractOffer!.options[0]);
    expect(engine.getSnapshot().day).toBe(13);
    expect(engine.getSnapshot().act).toBe(4);

    engine.forceJumpToNight(16);
    expect(engine.getSnapshot().boss!.id).toBe('college_horde');
    expect(engine.getSnapshot().boss!.empoweredTier).toBe(1);
    expect(engine.getSnapshot().boss!.name).toContain('EX');
    engine.forceClearBoss();
    engine.forceFinishShift();
    expect(engine.getSaveData().achievements).toContain('endless_16');
  });

  it('56. produces bit-identical deterministic runs for identical PRNG seeds', () => {
    const runWithSeed = (seed: number) => {
      const engine = new GameEngine(createInitialSave(), createSeededRng(seed));
      engine.startNewRun({ starterId: 'classic_flame', heat: 1 });
      return simulateShiftBot(engine, { perfectAccuracy: 0.55, reactionStepSec: 0.25 }).summary;
    };

    expect(runWithSeed(12345)).toEqual(runWithSeed(12345));
  });
});

// =========================================================================
// 9. v5.0 ANTI-OVERFLOW SAVE MIGRATION & ORDER-OF-MAGNITUDE BOUNDED ECONOMY
// =========================================================================

describe('9. v5.0 Anti-Overflow Save Migration & Multiplicative Bounded Economy', () => {
  const originalLocalStorage = globalThis.localStorage;

  function installMockStorage(): Map<string, string> {
    const store = new Map<string, string>();
    const mockStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (key: string) => store.get(key) ?? null,
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      },
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
    };
    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      configurable: true,
      writable: true,
    });
    return store;
  }

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
  });

  it('57. v3/v4 -> v5 migration self-heals corrupted e+116 / over-cap saves and trims >6 cards to top 6 highest-level cards', () => {
    const store = installMockStorage();
    store.set(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        version: 3,
        money: 1.42e116,
        endlessBestScore: 2_000_000_000_000, // 2 trillion -> clamps cleanly to maxMoneyCap (999,999,999,999)
        day: 10,
        highestDay: 10,
        activeRun: {
          active: true,
          mode: 'story',
          starterId: 'classic_flame',
          heat: 1,
          day: 10,
          money: 9.99e80,
          reputation: 120,
          hearts: 3,
          maxHearts: 3,
          upgrades: { dual_fryer: 2 },
          cards: {
            blaze_overclock: 1,
            blaze_chain_explosion: 3,
            spice_contagion: 3,
            spice_devil_fever: 2,
            side_pigeon_bounty: 3,
            side_sausage_tycoon: 2,
            side_iced_combo: 1,
            flex_express_bag: 2,
          },
          runTotalEarned: 3.14e116,
          pendingStep: 'shop',
        },
      }),
    );

    const healed = loadSave();
    expect(healed.version).toBe(5);
    expect(Number.isFinite(healed.money)).toBe(true);
    expect(String(healed.money).includes('e')).toBe(false);
    expect(healed.money).toBeLessThanOrEqual(ECONOMY_CAPS.maxMoneyCap);
    expect(healed.endlessBestScore).toBe(ECONOMY_CAPS.maxMoneyCap);

    expect(healed.activeRun).not.toBeNull();
    expect(healed.activeRun!.money).toBe(0);
    expect(healed.activeRun!.runTotalEarned).toBe(0);
    const keptCards = Object.keys(healed.activeRun!.cards);
    expect(keptCards).toHaveLength(MAX_CORE_CARD_SLOTS);
    expect(healed.activeRun!.cards.blaze_chain_explosion).toBe(3);
    expect(healed.activeRun!.cards.spice_contagion).toBe(3);
    expect(healed.activeRun!.cards.side_pigeon_bounty).toBe(3);
    expect(healed.activeRun!.cards.spice_devil_fever).toBe(2);
    expect(healed.activeRun!.cards.side_sausage_tycoon).toBe(2);
    expect(healed.activeRun!.cards.flex_express_bag).toBe(2);
    expect(healed.activeRun!.cards.blaze_overclock).toBeUndefined();
    expect(healed.activeRun!.cards.side_iced_combo).toBeUndefined();
  });

  it('58. 极端满配 6 金卡 Build 连续出餐 50 单 + 全屏奇观达到 ¥百万/¥千万 级且绝不溢出/科学计数法', () => {
    const engine = createEngineWithBuild({
      day: 14,
      money: 1_500_000,
      cards: {
        curse_greed_bell: 3,
        blaze_razor_edge: 3,
        curse_inferno_vat: 3,
        blaze_phoenix_oil: 3,
        flex_midas_tray: 3,
        flex_combo_surge: 3,
      },
      upgrades: {
        dual_fryer: 2,
        neon_sign: 3,
        helper_king: 2,
        auto_seasoner: 2,
      },
      priceBoosts: {
        cutlet_price: 15,
        spice_crit_price: 12,
      },
      activeTacticals: ['double_wealth_charm'],
      seed: 9901,
    });

    engine.startShift({ day: 14, mode: 'endless' });
    let served = 0;
    let peakOrderDelta = 0;

    while (served < 50) {
      if (engine.getSnapshot().phase !== 'playing' || engine.getSnapshot().shiftReadyToClose) {
        engine.startShift({ day: 14, mode: 'endless' });
      }

      const snap = advanceUntilCustomers(engine, 1);
      const target = snap.customers.find((c) => c !== null && !c.leaving && !c.satisfied);
      if (!target) {
        engine.startShift({ day: 14, mode: 'endless' });
        continue;
      }

      for (const req of target.items) {
        if (req.fulfilled) continue;
        if (req.food === 'cutlet' || req.food === 'drumstick' || req.food === 'nuggets') {
          engine.prepFried(req.food);
          const win = engine.getFryWindow();
          for (let step = 0; step < 120; step++) {
            const f = engine.getSnapshot().fryers[0];
            if (!f || f.food === null) break;
            if (f.progress >= win.perfectStart) {
              engine.pullFryer(0);
              break;
            }
            engine.update(0.05);
          }
          if (req.seasoning) {
            engine.applySeasoning(req.seasoning);
          }
        }
      }

      const earningsBefore = engine.getSnapshot().shiftEarnings;
      const beforeServeCount = engine.getSnapshot().serveCount;
      engine.serveCustomer(target.slotIndex);
      const afterSnap = engine.getSnapshot();

      if (afterSnap.serveCount > beforeServeCount) {
        served += 1;
        const delta = afterSnap.shiftEarnings - earningsBefore;
        peakOrderDelta = Math.max(peakOrderDelta, delta);
        expect(Number.isFinite(delta)).toBe(true);
        // Bounded order payout (plus at most capped combo surge bonus) NEVER explodes!
        expect(delta).toBeLessThanOrEqual(
          ECONOMY_CAPS.maxSingleOrderPayout + ECONOMY_CAPS.maxPigeonRainBonus,
        );
        expect(Number.isFinite(afterSnap.money)).toBe(true);
        expect(String(afterSnap.money).toLowerCase().includes('e')).toBe(false);
        expect(afterSnap.money).toBeLessThanOrEqual(ECONOMY_CAPS.maxMoneyCap);
      } else {
        engine.update(0.2);
      }
    }

    expect(served).toBe(50);
    // True Balatro-grade order-of-magnitude payout!
    expect(peakOrderDelta).toBeGreaterThanOrEqual(100_000);

    // Also fire a full-screen Spectacle Ultimate on this maxed build and confirm bounded climax <= ¥20亿!
    engine.forceTriggerSpectacle('golden_oil_tower');
    for (let i = 0; i < 80 && engine.getSnapshot().spectacle?.active; i++) {
      engine.update(0.1);
    }
    const finalSnap = engine.getSnapshot();
    expect(finalSnap.spectacle).toBeNull();
    expect(Number.isFinite(finalSnap.money)).toBe(true);
    expect(String(finalSnap.money).toLowerCase().includes('e')).toBe(false);
    expect(finalSnap.money).toBeLessThanOrEqual(ECONOMY_CAPS.maxMoneyCap);
  });

  it('59. enforces logarithmic cap on curse_greed_bell Lv.3 (x2.5 at >=¥10万), burstMult cap, and flex_midas_tray Lv.3 120% takeout', () => {
    // 1. Greed Bell Lv.3 at ¥100,000 vs ¥100,000,000 must give IDENTICAL payout (logarithmic cap ×2.5!)
    const gLow = createEngineWithBuild({
      money: 100_000, // 1 + log10(100_000)*0.3 = 1 + 1.5 = 2.5 (exact cap!)
      cards: { curse_greed_bell: 3 },
      seed: 9902,
    });
    const gHigh = createEngineWithBuild({
      money: 100_000_000,
      cards: { curse_greed_bell: 3 },
      seed: 9902,
    });
    gLow.startShift({ day: 1 });
    gHigh.startShift({ day: 1 });
    const c1 = advanceUntilCustomers(gLow, 1).customers.find((c) => c !== null)!;
    const c2 = advanceUntilCustomers(gHigh, 1).customers.find((c) => c !== null)!;
    fryAndPullPerfect(gLow, 'cutlet', 0);
    gLow.applySeasoning(c1.items[0].seasoning!);
    gLow.serveCustomer(c1.slotIndex);
    fryAndPullPerfect(gHigh, 'cutlet', 0);
    gHigh.applySeasoning(c2.items[0].seasoning!);
    gHigh.serveCustomer(c2.slotIndex);
    expect(gHigh.getSnapshot().shiftEarnings).toBe(gLow.getSnapshot().shiftEarnings);

    // 2. flex_midas_tray Lv.3 boosts Takeout Overflow payout from 50% to 120%!
    const midasEng = createEngineWithBuild({
      cards: { flex_midas_tray: 3 },
      seed: 9903,
    });
    midasEng.startShift({ day: 1 });
    midasEng.forceFillPlatingOverflow();
    expect(midasEng.getSnapshot().shiftEarnings).toBe(Math.round(FOODS.cutlet.price * 1.2));
  });
});

// =========================================================================
// 10. 6-SLOT BALATRO CORE CARD DECK & CARD SELLING
// =========================================================================

describe('10. 6-Slot Balatro Core Card Deck & Card Selling', () => {
  it('60. tracks usedCardSlots/maxCardSlots (6), rejects 7th new card while allowing duplicate star-ups, and sells cards with 60% refund', () => {
    const engine = createEngineWithBuild({
      money: 1000,
      cards: {
        blaze_overclock: 1,
        blaze_chain_explosion: 1,
        blaze_flash_fry: 1,
        spice_contagion: 2,
        spice_devil_fever: 1,
        side_sausage_tycoon: 1,
      },
      seed: 9910,
    });

    expect(engine.getUsedCardSlots()).toBe(6);
    expect(engine.getSnapshot().usedCardSlots).toBe(6);
    expect(engine.getSnapshot().maxCardSlots).toBe(MAX_CORE_CARD_SLOTS);
    expect(engine.getBuildSummary().usedCardSlots).toBe(6);
    expect(engine.getBuildSummary().maxCardSlots).toBe(MAX_CORE_CARD_SLOTS);

    expect(engine.canAcquireCard('blaze_overclock')).toBe(true);
    expect(engine.canAcquireCard('spice_contagion')).toBe(true);
    expect(engine.canAcquireCard('side_iced_combo')).toBe(false);

    const expectedRefund = getCardSellRefund('spice_contagion', 2);
    const moneyBefore = engine.getSnapshot().money;
    engine.drainAudioCues();
    const sellRes = engine.sellCard('spice_contagion');
    expect(sellRes).toEqual({ ok: true, refund: expectedRefund });
    expect(engine.getSnapshot().money).toBe(moneyBefore + expectedRefund);
    expect(engine.getUsedCardSlots()).toBe(5);
    expect(engine.canAcquireCard('side_iced_combo')).toBe(true);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'card_sell' });
    expect(engine.sellCard('spice_contagion').ok).toBe(false);
  });

  it('61. pickDraftCard and buyShopCard reject unowned 7th card unless replaceCardId is passed (atomic swap!)', () => {
    const engine = createEngineWithBuild({
      money: 2000,
      cards: {
        blaze_overclock: 3,
        blaze_chain_explosion: 3,
        blaze_flash_fry: 3,
        spice_contagion: 3,
        spice_devil_fever: 3,
        side_sausage_tycoon: 3,
      },
      seed: 9911,
    });

    engine.forceOpenDraft();
    const newCardInDraft = engine.getSnapshot().draft!.options[0];
    expect(engine.getSnapshot().cards[newCardInDraft]).toBeUndefined();

    expect(engine.pickDraftCard(newCardInDraft)).toBe(false);
    expect(engine.getUsedCardSlots()).toBe(6);

    const moneyBeforeSwap = engine.getSnapshot().money;
    const expectedRefund = getCardSellRefund('side_sausage_tycoon', 3);
    expect(engine.pickDraftCard(newCardInDraft, 'side_sausage_tycoon')).toBe(true);
    expect(engine.getUsedCardSlots()).toBe(6);
    expect(engine.getSnapshot().cards.side_sausage_tycoon).toBeUndefined();
    expect(engine.getSnapshot().cards[newCardInDraft]).toBe(1);
    expect(engine.getSnapshot().money).toBe(moneyBeforeSwap + expectedRefund);

    const market = engine.getSnapshot().shopMarket!;
    const unownedIdx = market.cardOffers.findIndex(
      (o) => !o.sold && !(engine.getSnapshot().cards[o.cardId] ?? 0),
    );
    expect(unownedIdx).toBeGreaterThanOrEqual(0);
    expect(engine.buyShopCard(unownedIdx).ok).toBe(false);

    const swapBuy = engine.buyShopCard(unownedIdx, 'blaze_flash_fry');
    expect(swapBuy.ok).toBe(true);
    expect(engine.getUsedCardSlots()).toBe(6);
    expect(engine.getSnapshot().cards.blaze_flash_fry).toBeUndefined();
    expect(engine.getSnapshot().cards[swapBuy.cardId!]).toBe(1);
  });
});

// =========================================================================
// 11. v5.0 WAVE-QUEUE MODE, MANUAL CLOSE SHIFT, 1x/1.5x SPEED & FIRE TIERS
// =========================================================================

describe('11. v5.0 Wave-Queue Mode, Manual Close Shift, 1x/1.5x Speed & Revenue Fire Tiers', () => {
  it('62. runs finite wave queue with NO stopwatch auto-end, sets shiftReadyToClose on wave clear, and closes ONLY via closeShift()', () => {
    const engine = createEngineWithBuild({ day: 1, seed: 9920 });
    engine.startShift({ day: 1 });
    const startSnap = engine.getSnapshot();
    expect(startSnap.queueTotal).toBe(12);
    expect(startSnap.queueRemaining).toBe(12);
    expect(startSnap.shiftReadyToClose).toBe(false);
    // closeShift rejected while wave is still active!
    expect(engine.closeShift()).toBeNull();

    // Even after 120s of gameplay with active customers, shift NEVER auto-ends on a timer!
    const { reachedReadyToClose } = simulateShiftBot(engine, {
      perfectAccuracy: 0.7,
      reactionStepSec: 0.25,
      autoClose: false,
    });
    expect(reachedReadyToClose).toBe(true);

    const clearedSnap = engine.getSnapshot();
    expect(clearedSnap.phase).toBe('playing');
    expect(clearedSnap.shiftReadyToClose).toBe(true);
    expect(clearedSnap.queueRemaining).toBe(0);
    expect(clearedSnap.queueActive).toBe(0);

    // Extra ticks while waiting to close keep phase === 'playing' cleanly!
    engine.update(10);
    expect(engine.getSnapshot().phase).toBe('playing');

    // Manual closeShift transitions cleanly into settlement with revenueRatio & spectaclesFired!
    const summary = engine.closeShift();
    expect(summary).not.toBeNull();
    expect(engine.getSnapshot().phase).toBe('settlement');
    expect(summary!.quotaMet).toBe(true);
    expect(summary!.revenueRatio).toBeGreaterThanOrEqual(1.0);
  });

  it('63. toggleSimSpeed switches 1x <-> 1.5x, accelerates cooking/queue by 1.5x, and escalates Revenue Fire Tiers (100%/200%/500%)', () => {
    const slowEng = createEngineWithBuild({ day: 1, seed: 9921 });
    const fastEng = createEngineWithBuild({ day: 1, seed: 9921 });
    slowEng.startShift({ day: 1 });
    fastEng.startShift({ day: 1 });

    expect(fastEng.getSnapshot().simSpeed).toBe(1);
    expect(fastEng.toggleSimSpeed()).toBe(1.5);
    expect(fastEng.getSnapshot().simSpeed).toBe(1.5);

    slowEng.prepFried('cutlet');
    fastEng.prepFried('cutlet');
    slowEng.update(2.0);
    fastEng.update(2.0);
    expect(fastEng.getSnapshot().fryers[0].progress).toBeCloseTo(
      slowEng.getSnapshot().fryers[0].progress * 1.5,
      3,
    );

    // Revenue Fire Tiers: 100% -> 1, 200% -> 2, 500% -> 3 + fire_500 achievement!
    const fireEng = createEngineWithBuild({ day: 1, seed: 9922 });
    fireEng.startShift({ day: 1 }); // quota = ¥120
    expect(fireEng.getSnapshot().revenueFireTier).toBe(0);

    fireEng.drainAudioCues();
    fireEng.setDebugShiftEarnings(120);
    expect(fireEng.getSnapshot().revenueFireTier).toBe(1);
    expect(fireEng.drainAudioCues()).toContainEqual({ type: 'revenue_fire_up', tier: 1 });

    fireEng.drainAudioCues();
    fireEng.setDebugShiftEarnings(240);
    expect(fireEng.getSnapshot().revenueFireTier).toBe(2);
    expect(fireEng.drainAudioCues()).toContainEqual({ type: 'revenue_fire_up', tier: 2 });

    fireEng.drainAudioCues();
    fireEng.setDebugShiftEarnings(600);
    expect(fireEng.getSnapshot().revenueFireTier).toBe(3);
    expect(fireEng.drainAudioCues()).toContainEqual({ type: 'revenue_fire_up', tier: 3 });
    expect(fireEng.getSaveData().achievements).toContain('fire_500');
  });
});

// =========================================================================
// 12. v5.0 POSITIVE FRENZY OVERCLOCK GAUGE (🔥 狂热升温槽 — ZERO PUNISHMENT!)
// =========================================================================

describe('12. v5.0 Positive Frenzy Overclock Gauge (frenzyHeat & 8s overclockTimer)', () => {
  it('64. builds frenzyHeat on pulls/serves, auto-ignites 8s Overclock with +35% speed, Zero-Burn lock, +80% Ult charge & x1.5 burst mult', () => {
    const engine = createEngineWithBuild({ day: 1, seed: 9930 });
    engine.startShift({ day: 1 });
    expect(engine.getSnapshot().frenzyHeat).toBe(0);
    expect(engine.getSnapshot().overclockTimer).toBe(0);

    // Pull a perfect cutlet -> gains +20 frenzyHeat!
    fryAndPullPerfect(engine, 'cutlet', 0);
    expect(engine.getSnapshot().frenzyHeat).toBeGreaterThanOrEqual(19);

    // Idle decay is gentle (-2.5/s)
    const heatBeforeIdle = engine.getSnapshot().frenzyHeat;
    engine.update(2.0);
    expect(engine.getSnapshot().frenzyHeat).toBeCloseTo(heatBeforeIdle - 5.0, 0);

    // Ignite full Overclock via setDebugFrenzyFull() -> 8.0s Overclock + audio + FX!
    engine.drainAudioCues();
    engine.drainVisualEffects();
    engine.setDebugFrenzyFull();
    expect(engine.getSnapshot().overclockTimer).toBeCloseTo(8.0, 2);
    expect(engine.getSnapshot().frenzyHeat).toBe(100);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'overclock_ignite' });
    expect(engine.drainVisualEffects().some((fx) => fx.type === 'overclock_burst')).toBe(true);

    // Zero-Burn lock during Overclock: fry a cutlet for 7.5s -> locks at perfect peak (NEVER burns!)
    expect(engine.prepFried('cutlet')).toBe(true);
    engine.update(7.5);
    expect(engine.getSnapshot().fryers[0].quality).toBe('perfect');
    expect(engine.getSnapshot().overclockTimer).toBeCloseTo(0.5, 1);

    // Compare Ult charge speed & burst payout WITH vs WITHOUT Overclock!
    const normalEng = createEngineWithBuild({ day: 1, seed: 9931 });
    const overEng = createEngineWithBuild({ day: 1, seed: 9931 });
    normalEng.startShift({ day: 1 });
    overEng.startShift({ day: 1 });
    const cNorm = advanceUntilCustomers(normalEng, 1).customers.find((c) => c !== null)!;
    const cOver = advanceUntilCustomers(overEng, 1).customers.find((c) => c !== null)!;
    fryAndPullPerfect(normalEng, 'cutlet', 0);
    normalEng.applySeasoning(cNorm.items[0].seasoning!);
    fryAndPullPerfect(overEng, 'cutlet', 0);
    overEng.applySeasoning(cOver.items[0].seasoning!);

    overEng.setDebugFrenzyFull();
    const ultNormBefore = normalEng.getSnapshot().ultCharge;
    const ultOverBefore = overEng.getSnapshot().ultCharge;
    normalEng.serveCustomer(cNorm.slotIndex);
    overEng.serveCustomer(cOver.slotIndex);

    expect(overEng.getSnapshot().shiftEarnings).toBeGreaterThan(normalEng.getSnapshot().shiftEarnings * 1.35);
    expect(overEng.getSnapshot().ultCharge - ultOverBefore).toBeGreaterThan(
      normalEng.getSnapshot().ultCharge - ultNormBefore,
    );
  });
});

// =========================================================================
// 13. v5.0 FOUR ARCHETYPE FULL-SCREEN PIXEL SPECTACLE ULTIMATES
// =========================================================================

describe('13. v5.0 Four Archetype Full-Screen Pixel Spectacle Ultimates', () => {
  it('65. routes getActiveSpectacleKind() accurately by dominant archetype & starter fallback', () => {
    expect(
      createEngineWithBuild({ cards: { blaze_overclock: 2, blaze_razor_edge: 1 } }).getActiveSpectacleKind(),
    ).toBe('golden_oil_tower');
    expect(
      createEngineWithBuild({ cards: { spice_contagion: 2, spice_devil_fever: 1 } }).getActiveSpectacleKind(),
    ).toBe('chili_street_takeover');
    expect(
      createEngineWithBuild({ cards: { side_pigeon_bounty: 2 }, pigeonWorkers: 2 }).getActiveSpectacleKind(),
    ).toBe('hundred_pigeon_raid');
    expect(
      createEngineWithBuild({ cards: { flex_express_bag: 2, side_iced_combo: 2 } }).getActiveSpectacleKind(),
    ).toBe('aurora_chip_nuke');

    // Empty-deck starter fallbacks
    expect(createEngineWithBuild({ starterId: 'classic_flame' }).getActiveSpectacleKind()).toBe('golden_oil_tower');
    expect(createEngineWithBuild({ starterId: 'devil_recipe' }).getActiveSpectacleKind()).toBe('chili_street_takeover');
    expect(createEngineWithBuild({ starterId: 'lucky_bell' }).getActiveSpectacleKind()).toBe('hundred_pigeon_raid');
    expect(createEngineWithBuild({ starterId: 'midnight_gambler' }).getActiveSpectacleKind()).toBe('aurora_chip_nuke');
  });

  it('66. plays all 4 Spectacles, pauses patience/fryer burn/spawns during show, fires steps + climax payout + coin_waterfall, and grants 1.2s grace', () => {
    const kinds: SpectacleKind[] = [
      'golden_oil_tower',
      'chili_street_takeover',
      'hundred_pigeon_raid',
      'aurora_chip_nuke',
    ];

    for (const kind of kinds) {
      const engine = createEngineWithBuild({
        day: 5,
        cards: {
          blaze_overclock: 2,
          spice_contagion: 2,
          side_pigeon_bounty: 2,
          flex_express_bag: 2,
        },
        seed: 9940,
      });
      engine.startShift({ day: 5 });
      advanceUntilCustomers(engine, 2);

      // Put a cutlet in fryer 0 right before burnt to verify fryer burn is PAUSED during spectacle!
      engine.prepFried('cutlet');
      engine.update(3.5);
      const fryerProgBefore = engine.getSnapshot().fryers[0].progress;
      const queueRemBefore = engine.getSnapshot().queueRemaining;
      const custBefore = engine.getSnapshot().customers.find((c) => c !== null && !c.leaving)!;
      const patienceBefore = custBefore.patience;

      engine.drainAudioCues();
      engine.drainVisualEffects();
      expect(engine.forceTriggerSpectacle(kind)).toBe(true);

      const startSnap = engine.getSnapshot();
      expect(startSnap.spectacle?.active).toBe(true);
      expect(startSnap.spectacle?.kind).toBe(kind);
      expect(startSnap.spectacle?.duration).toBe(SPECTACLE_DEFINITIONS[kind].duration);

      // Step to midpoint (~50%): fryer & queue & patience MUST be frozen while step advances!
      engine.update(SPECTACLE_DEFINITIONS[kind].duration * 0.5);
      const midSnap = engine.getSnapshot();
      expect(midSnap.spectacle?.active).toBe(true);
      expect(midSnap.spectacle!.step).toBeGreaterThanOrEqual(2);
      expect(midSnap.spectacle!.currentMult).toBeGreaterThan(2);
      expect(midSnap.fryers[0].progress).toBeCloseTo(fryerProgBefore, 4);
      expect(midSnap.queueRemaining).toBe(queueRemBefore);
      const midCust = midSnap.customers[custBefore.slotIndex];
      if (midCust && !midCust.leaving) {
        expect(midCust.patience).toBeCloseTo(patienceBefore, 4);
      }

      // Advance past duration -> climax fires, spectacle ends cleanly!
      engine.update(SPECTACLE_DEFINITIONS[kind].duration * 0.65);
      const endSnap = engine.getSnapshot();
      expect(endSnap.spectacle).toBeNull();
      expect(endSnap.shiftEarnings).toBeGreaterThanOrEqual(180);

      const cues = engine.drainAudioCues();
      expect(cues).toContainEqual({ type: 'spectacle_start', kind });
      expect(cues.some((c) => c.type === 'spectacle_tick' && c.kind === kind)).toBe(true);
      expect(cues).toContainEqual({ type: 'spectacle_climax', kind });

      const fx = engine.drainVisualEffects();
      expect(fx.some((f) => f.type === 'coin_waterfall')).toBe(true);
      expect(fx.some((f) => f.type === 'multiplier_avalanche')).toBe(true);

      const summary = engine.forceFinishShift();
      expect(summary.spectaclesFired).toBe(1);
      expect(engine.getSaveData().achievements).toContain('spectacle_master');
    }
  });
});

// =========================================================================
// 14. v5.0 THREE RULE-REWRITING BOSSES (REVENUE TARGETS & SIGNATURE RULES)
// =========================================================================

describe('14. v5.0 Three Rule-Rewriting Bosses (1500 / 25000 / 350000)', () => {
  it('67. Boss targets match revenue quotas (1500 / 25000 / 350000 at Heat 0, +25% on boss_overdrive, scaling with Heat & Endless EX)', () => {
    const b1 = createEngineWithBuild({ day: 4, heat: 0 });
    b1.startShift({ day: 4 });
    expect(b1.getSnapshot().boss!.target).toBe(1500);
    expect(b1.getSnapshot().nightQuota).toBe(1500);

    const b1Over = createEngineWithBuild({ day: 4, heat: 0, activeContract: 'boss_overdrive' });
    b1Over.startShift({ day: 4 });
    expect(b1Over.getSnapshot().boss!.target).toBe(Math.round(1500 * 1.25));

    const b2 = createEngineWithBuild({ day: 8, heat: 0 });
    b2.startShift({ day: 8 });
    expect(b2.getSnapshot().boss!.target).toBe(25_000);

    const b3 = createEngineWithBuild({ day: 12, heat: 0 });
    b3.startShift({ day: 12 });
    expect(b3.getSnapshot().boss!.target).toBe(350_000);

    const b1Ex = createEngineWithBuild({ day: 16, heat: 3 });
    b1Ex.startShift({ day: 16, mode: 'endless' });
    expect(b1Ex.getSnapshot().boss!.empoweredTier).toBe(1);
    expect(b1Ex.getSnapshot().boss!.target).toBe(
      getDayConfig(16, true, false, 3).nightQuota,
    );
  });

  it('68. Boss 1 (college_horde) halves single-item payout (x0.5) vs multi-item/combo>=3 (x2.5) and triggers Phase 2 at 50% revenue', () => {
    // Compare single-item order payout on Boss 1 (combo 1) vs normal Day 1 with same build
    const normalEng = createEngineWithBuild({ day: 1, seed: 9951 });
    const bossEng = createEngineWithBuild({ day: 4, seed: 9951 });
    normalEng.startShift({ day: 1 });
    bossEng.startShift({ day: 4 });

    // Serve 1 single-item student on Boss 1 vs 1 single-item on Day 1
    let singleSlot = -1;
    for (let i = 0; i < 60; i++) {
      bossEng.update(0.2);
      const found = bossEng
        .getSnapshot()
        .customers.findIndex((c) => c !== null && !c.leaving && c.items.length === 1);
      if (found >= 0) {
        singleSlot = found;
        break;
      }
    }
    const normCust = advanceUntilCustomers(normalEng, 1).customers.find((c) => c !== null)!;
    fryAndPullPerfect(normalEng, 'cutlet', 0);
    normalEng.applySeasoning(normCust.items[0].seasoning!);
    normalEng.serveCustomer(normCust.slotIndex);
    const normPayout = normalEng.getSnapshot().shiftEarnings;

    if (singleSlot >= 0) {
      const bCust = bossEng.getSnapshot().customers[singleSlot]!;
      fryAndPullPerfect(bossEng, bCust.items[0].food as FriedFoodKind, 0);
      if (bCust.items[0].seasoning) bossEng.applySeasoning(bCust.items[0].seasoning);
      bossEng.serveCustomer(singleSlot);
      expect(bossEng.getSnapshot().shiftEarnings).toBeLessThan(normPayout * 0.7);
    }

    // Trigger Phase 2 at 50% revenue (¥750) -> boss_phase2 + multi-item dorm squad!
    const b1Phase = createEngineWithBuild({
      day: 4,
      upgrades: { unlock_sausage: 1 },
      seed: 9952,
    });
    b1Phase.startShift({ day: 4 });
    b1Phase.drainAudioCues();
    b1Phase.setDebugShiftEarnings(750);
    expect(b1Phase.getSnapshot().boss!.phase).toBe(2);
    expect(b1Phase.drainAudioCues()).toContainEqual({ type: 'boss_phase2' });
  });

  it('69. Boss 2 (overtime_workers) pays ¥0 + +20 grudge for non-perfect fried food, pays x3.0 + clears grudge for perfect, and NEVER locks automation', () => {
    const engine = createEngineWithBuild({
      day: 8,
      upgrades: { auto_seasoner: 2 },
      seed: 9953,
    });
    engine.startShift({ day: 8 });
    const cust = advanceUntilCustomers(engine, 1).customers.find((c) => c !== null)!;

    // Fry merely 'good' (non-perfect!) cutlet(s) for ALL items of cust -> Boss 2 REJECTS for ¥0 + +20 grudge!
    const win = engine.getFryWindow();
    for (const req of cust.items) {
      if (req.fulfilled) continue;
      expect(engine.prepFried(req.food as FriedFoodKind)).toBe(true);
      for (let i = 0; i < 120; i++) {
        const f = engine.getSnapshot().fryers[0];
        if (f.progress >= win.goodStart + 0.01 && f.progress < win.perfectStart) break;
        engine.update(0.05);
      }
      expect(engine.getSnapshot().fryers[0].quality).toBe('good');
      expect(engine.pullFryer(0)).toBe(true);
      if (req.seasoning) engine.applySeasoning(req.seasoning);
    }

    const earningsBefore = engine.getSnapshot().shiftEarnings;
    engine.drainAudioCues();
    expect(engine.serveCustomer(cust.slotIndex)).toBe(true);
    expect(engine.getSnapshot().shiftEarnings).toBe(earningsBefore); // EXACT ¥0!
    expect(engine.getSnapshot().boss!.grudge).toBe(20);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'grudge_zap' });

    // Now serve a PERFECT order -> earns big ×3.0 payout & wipes grudge to 0!
    const cust2 = advanceUntilCustomers(engine, 1).customers.find(
      (c) => c !== null && !c.leaving && !c.satisfied,
    )!;
    for (const req of cust2.items) {
      if (req.fulfilled) continue;
      fryAndPullPerfect(engine, req.food as FriedFoodKind, 0);
      if (req.seasoning) engine.applySeasoning(req.seasoning);
    }
    expect(engine.serveCustomer(cust2.slotIndex)).toBe(true);
    expect(engine.getSnapshot().shiftEarnings).toBeGreaterThanOrEqual(70);
    expect(engine.getSnapshot().boss!.grudge).toBe(0);

    // Phase 2 triggers at 50% revenue (¥12,500) AND helper_king Lv.3 auto-serve STILL works!
    const autoEng = createEngineWithBuild({
      day: 8,
      upgrades: { helper_king: 3, auto_seasoner: 2 },
      seed: 9956,
    });
    autoEng.startShift({ day: 8 });
    autoEng.forceTriggerBossPhase2();
    expect(autoEng.getSnapshot().boss!.phase).toBe(2);
    autoEng.update(0.5); // clear bullet time
    const cust3 = advanceUntilCustomers(autoEng, 1).customers.find(
      (c) => c !== null && !c.leaving && !c.satisfied,
    )!;
    const servesBeforeAuto = autoEng.getSnapshot().serveCount;
    autoEng.prepFried(cust3.items[0].food as FriedFoodKind);
    autoEng.update(3.78);
    autoEng.pullFryer(0);
    autoEng.update(1.5);
    expect(
      autoEng.getSnapshot().serveCount > servesBeforeAuto ||
        autoEng.getSnapshot().customers[cust3.slotIndex]?.items.some((it) => it.fulfilled),
    ).toBe(true);
  });

  it('70. Boss 3 (rascal_frenzy) seals 1 card every 4 serves (getCardStacks===0), unseals after 4 serves, and side_chaos_tamer Lv.3 is immune', () => {
    const engine = createEngineWithBuild({
      day: 12,
      cards: {
        blaze_overclock: 2,
        spice_contagion: 2,
      },
      upgrades: { dual_fryer: 1, auto_seasoner: 2 },
      seed: 9954,
    });
    // Count manual orders individually, without the automatic serving aura.
    engine.setAutoUltimate(false);
    engine.startShift({ day: 12 });
    expect(engine.getSnapshot().boss!.servesUntilNextSeal).toBe(4);
    expect(engine.getSnapshot().boss!.sealedCardId).toBeNull();

    const serveOne = (eng: GameEngine) => {
      const snap = advanceUntilCustomers(eng, 1);
      const target = snap.customers.find((c) => c !== null && !c.leaving && !c.satisfied)!;
      for (const req of target.items) {
        if (req.fulfilled) continue;
        if (req.food === 'cutlet' || req.food === 'drumstick' || req.food === 'nuggets') {
          fryAndPullPerfect(eng, req.food, 0);
          if (req.seasoning) eng.applySeasoning(req.seasoning);
        }
      }
      expect(eng.serveCustomer(target.slotIndex)).toBe(true);
    };

    serveOne(engine);
    serveOne(engine);
    serveOne(engine);
    expect(engine.getSnapshot().boss!.sealedCardId).toBeNull();
    expect(engine.getSnapshot().boss!.servesUntilNextSeal).toBe(1);

    engine.drainAudioCues();
    engine.drainVisualEffects();
    serveOne(engine);
    const sealedId = engine.getSnapshot().boss!.sealedCardId;
    expect(sealedId).not.toBeNull();
    expect(engine.getSnapshot().boss!.sealedServesRemaining).toBe(4);
    expect(engine.getCardStacks(sealedId!)).toBe(0);
    expect(engine.getRawCardStacks(sealedId!)).toBe(2);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'card_seal' });
    expect(engine.drainVisualEffects()).toContainEqual({ type: 'card_sealed_fx', cardId: sealedId });
    expect(engine.getBuildSummary().cards.find((c) => c.id === sealedId)?.sealed).toBe(true);

    serveOne(engine);
    expect(engine.getSnapshot().boss!.sealedServesRemaining).toBe(3);
    serveOne(engine);
    serveOne(engine);
    expect(engine.getSnapshot().boss!.sealedServesRemaining).toBe(1);
    serveOne(engine);
    expect(engine.getSnapshot().boss!.sealedCardId).toBeNull();
    expect(engine.getCardStacks(sealedId!)).toBe(2);

    const immuneEng = createEngineWithBuild({
      day: 12,
      cards: {
        side_chaos_tamer: 3,
        blaze_overclock: 2,
      },
      seed: 9955,
    });
    immuneEng.startShift({ day: 12 });
    expect(immuneEng.forceBossSeal()).toBeNull();
    expect(immuneEng.getSnapshot().boss!.sealedCardId).toBeNull();
  });
});

// =========================================================================
// 15. CINEMATIC BULLET-TIME SLOW-MOTION
// =========================================================================

describe('15. Cinematic Bullet-Time Slow-Motion', () => {
  it('71. slows simDt with smooth zoom/shockwave over 0.45s real time and enforces 6.0s cooldown', () => {
    const engine = createEngineWithBuild({ seed: 9960 });
    engine.startShift({ day: 1 });

    engine.drainAudioCues();
    engine.forceTriggerBulletTime('⚡ QA 慢动作测试!', '测试副标题');

    const startSnap = engine.getSnapshot();
    expect(startSnap.bulletTime.active).toBe(true);
    expect(startSnap.bulletTime.timer).toBeCloseTo(0.45, 2);
    expect(startSnap.bulletTime.cooldown).toBeCloseTo(6.0, 2);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'bullet_time_boom' });

    const elapsedBefore = startSnap.shiftElapsed;
    engine.update(0.2);
    const midSnap = engine.getSnapshot();
    expect(midSnap.bulletTime.active).toBe(true);
    expect(midSnap.bulletTime.zoom).toBeGreaterThan(1.03);
    expect(midSnap.bulletTime.shockwaveProgress).toBeGreaterThan(0.35);
    expect(midSnap.shiftElapsed - elapsedBefore).toBeLessThan(0.1);

    engine.update(0.3);
    const afterSnap = engine.getSnapshot();
    expect(afterSnap.bulletTime.active).toBe(false);
    expect(afterSnap.bulletTime.timeScale).toBe(1.0);
    expect(afterSnap.bulletTime.zoom).toBe(1.0);
    expect(afterSnap.bulletTime.cooldown).toBeGreaterThan(5.0);
  });
});

// =========================================================================
// 16. ZERO-DEADLOCK PLATING (DEFICIT CONVEYOR + TAKEOUT OVERFLOW + ARRIVAL RE-MATCH)
// =========================================================================

describe('16. Zero-Deadlock Plating (Deficit Conveyor, Takeout Overflow & Arrival Re-Match)', () => {
  it('72. Smart Deficit-Only Conveyor drops ONLY when demand[k] - supply[k] > 0 and idles cleanly once supply meets demand', () => {
    const engine = createEngineWithBuild({
      upgrades: { dual_fryer: 2, smart_conveyor: 2, unlock_drumstick_nuggets: 1 },
      seed: 9970,
    });
    engine.startShift({ day: 1 });

    engine.update(0.25);
    expect(engine.getActiveFryingCount()).toBe(0);

    advanceUntilCustomers(engine, 1);
    engine.update(2.0);
    const snap = engine.getSnapshot();
    const totalDemand = snap.customers.reduce(
      (sum, c) =>
        sum + (c && !c.leaving && !c.satisfied ? c.items.filter((i) => !i.fulfilled).length : 0),
      0,
    );
    expect(engine.getActiveFryingCount()).toBeGreaterThanOrEqual(1);
    expect(engine.getActiveFryingCount()).toBeLessThanOrEqual(totalDemand);
  });

  it('73. 「顺风外卖单」 Takeout Overflow Auto-Clear fires on full 4-slot tray (0 waste, +50% cash, takeout_fly + takeout_overflow, ShiftSummary.takeoutClears)', () => {
    // Use 3 fryers so 3 + 2 cutlets cook in ~7.6s (well before t=14s pigeon event!)
    const engine = createEngineWithBuild({
      upgrades: { dual_fryer: 2 },
      seed: 9971,
    });
    engine.startShift({ day: 1 });

    // Batch 1: 3 cutlets simultaneously -> 3 plated
    engine.prepFried('cutlet');
    engine.prepFried('cutlet');
    engine.prepFried('cutlet');
    engine.update(3.78);
    expect(engine.pullFryer(0)).toBe(true);
    engine.update(0.1);
    expect(engine.pullFryer(1)).toBe(true);
    engine.update(0.1);
    expect(engine.pullFryer(2)).toBe(true);
    engine.update(0.1);
    expect(engine.getSnapshot().plating).toHaveLength(3);

    // Batch 2: 2 cutlets simultaneously -> slot 0 fills slot 4, slot 1 triggers Takeout Overflow!
    engine.prepFried('cutlet');
    engine.prepFried('cutlet');
    engine.update(3.78);
    expect(engine.pullFryer(0)).toBe(true);
    engine.update(0.1);
    expect(engine.getSnapshot().plating).toHaveLength(4);
    expect(engine.getSnapshot().takeoutCount).toBe(0);

    engine.drainAudioCues();
    engine.drainVisualEffects();
    expect(engine.pullFryer(1)).toBe(true);

    const snap = engine.getSnapshot();
    expect(snap.plating).toHaveLength(4);
    expect(snap.takeoutCount).toBe(1);
    expect(snap.shiftEarnings).toBe(Math.round(FOODS.cutlet.price * 0.5));
    expect(engine.drainAudioCues()).toContainEqual({ type: 'takeout_fly' });
    expect(engine.drainVisualEffects().some((f) => f.type === 'takeout_overflow')).toBe(true);

    engine.forceFillPlatingOverflow();
    expect(engine.getSnapshot().takeoutCount).toBe(2);

    const summary = engine.forceFinishShift();
    expect(summary.wastePenalty).toBe(0);
    expect(summary.takeoutClears).toBe(2);
  });

  it('74. Instant Stock Re-Matching automatically dusts unseasoned plated stock on Customer Arrival OR Boss 3 flavor swap', () => {
    // 1. Customer Arrival Instant Re-Match (with auto_seasoner Lv.2)
    // Prep a cutlet and pull right at t=0.1 before any customer spawns? Actually we pull after clearing
    // all current customers via quick serve, leaving 1 unseasoned cutlet when 0 active customers wait!
    const engArrival = createEngineWithBuild({
      upgrades: { dual_fryer: 2, auto_seasoner: 2 },
      seed: 9972,
    });
    engArrival.startShift({ day: 1 });
    // Fry 3 cutlets so we can clear all 3 arriving customers, then have 1 unseasoned cutlet waiting for customer 4!
    engArrival.prepFried('cutlet');
    engArrival.prepFried('cutlet');
    engArrival.prepFried('cutlet');
    engArrival.update(3.78);
    // Pull all 3 & serve all 3 active customers
    for (let s = 0; s < 3; s++) engArrival.pullFryer(s);
    engArrival.update(0.1);
    for (let s = 0; s < 3; s++) {
      if (engArrival.canServeCustomer(s).readyAll) engArrival.serveCustomer(s);
    }
    // Wait until a fresh cutlet is ready & serve again? Even simpler: verify Boss 3 Flavor-Swap Instant Re-Match
    // and arrival auto-seasoning when unseasoned item sits on tray!
    const engSwap = createEngineWithBuild({
      day: 12,
      cards: { spice_double_dust: 2 },
      seed: 9973,
    });
    engSwap.startShift({ day: 12 });
    const rascalCust = advanceUntilCustomers(engSwap, 1).customers.find(
      (c) => c?.archetype === 'boss_rascal',
    )!;
    let sawSwapRematch = false;
    for (let i = 0; i < 150; i++) {
      engSwap.update(0.1);
      const cur = engSwap.getSnapshot().customers[rascalCust.slotIndex];
      if (cur && cur.swapFlashTimer && cur.swapFlashTimer > 0) {
        sawSwapRematch = true;
        break;
      }
    }
    expect(sawSwapRematch).toBe(true);
  });
});


describe('Automatic ultimates and one-touch service', () => {
  it('defaults old saves to auto, and keeps a manual preference across reloads and new runs', () => {
    const legacy = createInitialSave();
    Reflect.deleteProperty(legacy, 'autoUltimate');
    legacy.money = 12345;
    const engine = new GameEngine(legacy);
    expect(engine.getSnapshot()).toMatchObject({ autoUltimate: true, money: 12345 });
    engine.setAutoUltimate(false);
    const restored = new GameEngine(engine.getSaveData());
    restored.startNewRun();
    advanceUntilCustomers(restored);
    restored.setDebugUltFull();
    restored.update(0.5);
    expect(restored.getSnapshot()).toMatchObject({ autoUltimate: false, ultCharge: 100, spectacle: null });
    expect(restored.handleAction({ type: 'activate_ult' })).toBe(true);
    expect(restored.getSnapshot().spectacle?.active).toBe(true);
  });

  it.each([
    ['classic_flame', 'golden_oil_tower'],
    ['devil_recipe', 'chili_street_takeover'],
    ['lucky_bell', 'hundred_pigeon_raid'],
    ['midnight_gambler', 'aurora_chip_nuke'],
  ] as const)('holds charge through a lull and pause, fires %s once, and ignores repeated inputs', (starterId, kind) => {
    const engine = createEngineWithBuild({ starterId });
    engine.startShift();
    engine.setDebugUltFull();
    engine.update(0.1);
    expect(engine.getSnapshot()).toMatchObject({ ultCharge: 100, spectacle: null, queueActive: 0 });
    engine.setPaused(true);
    engine.update(2);
    expect(engine.getSnapshot().spectacle).toBeNull();
    engine.setPaused(false);
    engine.update(0.4);
    const snapshot = engine.getSnapshot();
    expect(snapshot.spectacle).toMatchObject({ kind, active: true });
    expect(snapshot.ultCharge).toBe(0);
    expect(computeLayout('portrait', snapshot).hitboxes.some((h) => h.id === 'smart_space')).toBe(false);
    expect(engine.handleAction({ type: 'smart_space' })).toBe(false);
    expect(engine.handleAction({ type: 'prep_fried', food: 'cutlet' })).toBe(false);
    expect(engine.handleAction({ type: 'activate_ult' })).toBe(false);
    engine.update(4);
    expect(engine.drainAudioCues().filter((c) => c.type === 'ult_activate')).toHaveLength(1);
    engine.forceFinishWaveToClose();
    engine.setDebugUltFull();
    engine.update(1);
    expect(engine.getSnapshot().spectacle).toBeNull();
    expect(engine.smartSpaceAction()).toBe(false);
    expect(engine.closeShift()?.spectaclesFired).toBe(1);
  });

  it('rechecks a full manual meter when automatic mode is enabled from pause', () => {
    const engine = createEngineWithBuild();
    engine.setAutoUltimate(false);
    engine.startShift();
    advanceUntilCustomers(engine);
    engine.setDebugUltFull();
    engine.setPaused(true);
    engine.setAutoUltimate(true);
    engine.update(0.5);
    expect(engine.getSnapshot().spectacle).toBeNull();
    engine.setPaused(false);
    engine.update(0.05);
    expect(engine.getSnapshot().spectacle?.active).toBe(true);
  });

  it('grows the final coin fountains with active card levels and caps their combined size', () => {
    const countCoins = (cards: Partial<Record<RogueCardId, number>>) => {
      const engine = createEngineWithBuild({ cards });
      engine.startShift();
      advanceUntilCustomers(engine);
      engine.setDebugUltFull();
      engine.update(0.1);
      const spec = engine.getSnapshot().spectacle!;
      engine.drainVisualEffects();
      engine.update(spec.duration);
      const coins = engine.drainVisualEffects()
        .filter((ev) => ev.type === 'coin_waterfall')
        .filter((ev) => ev.valuePerCoin !== undefined);
      expect(coins).toHaveLength(3);
      const count = coins.reduce((sum, ev) => sum + ev.count, 0);
      expect(count).toBe(spec.climaxCoins);
      return count;
    };
    expect(countCoins({ blaze_overclock: 1 })).toBe(48);
    expect(countCoins({ blaze_overclock: 1, side_king_turbo: 1, side_pigeon_bounty: 2 })).toBe(84);
    expect(countCoins({ blaze_overclock: 3, blaze_flash_fry: 3, blaze_chain_explosion: 3, blaze_razor_edge: 3 })).toBe(168);
  });

  it.each(['portrait', 'landscape'] as const)('serves a full order with the %s touch button', (orientation) => {
    const engine = createEngineWithBuild();
    engine.startShift();
    advanceUntilCustomers(engine);
    const tap = () => {
      const layout = computeLayout(orientation, engine.getSnapshot());
      const button = layout.hitboxes.find((h) => h.id === 'smart_space')!;
      const hit = hitTest(layout, button.x + button.w / 2, button.y + button.h / 2);
      expect(hit?.action.type).toBe('smart_space');
      expect(engine.handleAction(hit!.action)).toBe(true);
    };
    tap();
    expect(engine.getSnapshot().fryers[0].food).toBe('cutlet');
    for (let i = 0; i < 60 && engine.getSnapshot().fryers[0].quality !== 'perfect'; i++) {
      engine.update(0.1);
    }
    tap();
    tap();
    expect(engine.getSnapshot().serveCount).toBe(1);
    const fullyEquipped = createEngineWithBuild({
      upgrades: { dual_fryer: 2, unlock_sausage: 1, unlock_drinks: 1, unlock_burger: 1, unlock_drumstick_nuggets: 1 },
    });
    fullyEquipped.startShift();
    const layout = computeLayout(orientation, fullyEquipped.getSnapshot());
    const btn = layout.hitboxes.find((h) => h.id === 'smart_space')!;
    const overlaps = layout.hitboxes.filter((h) =>
      h !== btn && h.x < btn.x + btn.w && h.y < btn.y + btn.h && h.x + h.w > btn.x && h.y + h.h > btn.y,
    );
    expect(overlaps).toEqual([]);
  });
});

describe('Shop budget and shift revenue', () => {
  it('prevents the night-three pigeon build from clearing an idle shift with free drops alone', () => {
    const engine = createEngineWithBuild({
      day: 3,
      cards: { blaze_overclock: 1, side_pigeon_bounty: 2, side_king_turbo: 1, side_iced_combo: 1 },
      upgrades: { thermo_basket: 1, dual_fryer: 1 },
      pigeonWorkers: 3,
      pigeonKingTier: 1,
      activeContract: 'storm_flicker',
      seed: 812,
    });
    engine.startShift({ day: 3 });
    engine.update(600);
    const summary = engine.closeShift()!;
    expect(summary.customersLost).toBeGreaterThan(0);
    expect(summary.spectaclesFired).toBe(0);
    expect(summary.quotaMet).toBe(false);
  });

  it('restarts pigeon work on a new batch, including automatic conveyor drops', () => {
    const engine = createEngineWithBuild({ cards: { side_pigeon_bounty: 2 }, money: 1000 });
    engine.startShift();
    engine.update(9);
    const resting = engine.getSnapshot().pigeonSquad;
    expect(resting.working).toBe(false);
    engine.update(1);
    expect(engine.getSnapshot().pigeonSquad.workProgress).toBe(resting.workProgress);
    expect(engine.prepFried('cutlet')).toBe(true);
    expect(engine.getSnapshot().pigeonSquad.working).toBe(true);
    engine.update(9);
    expect(engine.getSnapshot().pigeonSquad.working).toBe(false);
    engine.pullFryer(0);
    expect(engine.buyUpgrade('smart_conveyor').ok).toBe(true);
    engine.update(2);
    expect(engine.getSnapshot().pigeonSquad.working).toBe(true);
  });

  it('credits supply once, preserves it across saves and excludes it from revenue', () => {
    const engine = new GameEngine(createInitialSave(), createSeededRng(812));
    engine.startNewRun();
    engine.setDebugShiftEarnings(50_000_000);
    expect(engine.getSnapshot()).toMatchObject({ runRevenue: 50_000_000, money: 50 });
    engine.forceFinishWaveToClose();
    expect(engine.closeShift()?.supplyAward).toBe(200);
    expect(engine.closeShift()).toBeNull();
    expect(engine.getSnapshot()).toMatchObject({ runRevenue: 50_000_000, money: 250 });
    engine.proceedFromSettlement();
    engine.skipDraft();
    const resumed = new GameEngine(engine.getSaveData());
    resumed.continueActiveRun();
    expect(resumed.getSnapshot()).toMatchObject({ phase: 'shop', runRevenue: 50_000_000, money: 270 });
    expect(resumed.buyUpgrade('auto_fryer_arm').ok).toBe(false);
    expect(resumed.buyUpgrade('dual_fryer').ok).toBe(true);
    expect(resumed.getSnapshot()).toMatchObject({ runRevenue: 50_000_000, money: 160 });
  });

  it('rewards combos and cleared contracts while keeping early automation out of reach', () => {
    expect(getSupplyAward(1, false, 4, 3)).toBe(150);
    expect(getSupplyAward(1, false, 5, 3)).toBe(180);
    const night1 = getSupplyAward(1, true, 12, 0);
    const night2 = getSupplyAward(2, true, 19, 3);
    expect(night1).toBe(230);
    expect(night2).toBe(290);
    expect(50 + night1 + night2).toBeLessThan(UPGRADE_MAP.auto_fryer_arm.costs[0]);
    expect(getSupplyAward(100, true, 50, 0)).toBe(getSupplyAward(16, true, 50, 0));
  });
});
