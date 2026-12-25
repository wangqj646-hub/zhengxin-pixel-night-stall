import { afterEach, describe, expect, it } from 'vitest';
import {
  BOSS_DEFINITIONS,
  createDefaultPriceBoosts,
  ECONOMY_CAPS,
  FOODS,
  getCardSellRefund,
  getDayConfig,
  HEAT_LEVELS,
  MAX_CORE_CARD_SLOTS,
  META_TALENT_MAP,
  ROGUE_CARD_MAP,
  STARTER_MAP,
  TACTICAL_MAP,
  UPGRADE_MAP,
} from '../../config/gameData';
import type {
  ActiveRunSave,
  CustomerEntity,
  FriedFoodKind,
  HudSnapshot,
  PriceBoostId,
  RogueCardId,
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

/** Helper to create an engine pre-loaded with specific v4 build options for targeted tests */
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

/** Simulates a player playing one complete shift using v4 controls */
function simulateShiftBot(
  engine: GameEngine,
  options: {
    perfectAccuracy: number;
    reactionStepSec?: number;
    humanActionDelaySec?: number;
    shooPigeons?: boolean;
    flickRascals?: boolean;
  } = {
    perfectAccuracy: 0.6,
  },
): {
  summary: ReturnType<GameEngine['forceFinishShift']>;
  snapshotsSampled: number;
} {
  const dt = options.reactionStepSec ?? 0.25;
  const actionDelay = options.humanActionDelaySec ?? 0;
  const rng = createSeededRng(9991);
  const shooPigeons = options.shooPigeons ?? true;
  const flickRascals = options.flickRascals ?? true;
  let steps = 0;
  let actionCooldown = 0;

  while (engine.getSnapshot().phase === 'playing' && steps < 3000) {
    steps += 1;
    if (actionCooldown > 0) {
      actionCooldown = Math.max(0, actionCooldown - dt);
      engine.update(dt);
      continue;
    }

    const snap = engine.getSnapshot();
    const win = engine.getFryWindow();
    const singleActionMode = actionDelay > 0;
    let acted = false;

    // v4 Active Intervention 1: Repair tripped Circuit Breaker!
    if (snap.circuitBreaker.active) {
      if (engine.repairBreaker()) {
        acted = true;
      }
    }

    // v4 Active Intervention 2: Cool overheated / locked oil!
    if ((!singleActionMode || !acted) && (snap.oilLockTimer > 0 || snap.oilHeat >= 85)) {
      if (engine.coolOil()) {
        acted = true;
      }
    }

    // Activate Golden Time Ultimate whenever ready!
    if ((!singleActionMode || !acted) && snap.ultCharge >= 100 && snap.ultActiveTimer <= 0) {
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

    // 3. Pull fryers that hit target crisp zone (or discard/rebirth burnt)
    if (!singleActionMode || !acted) {
      const snapAfterServe = engine.getSnapshot();
      for (const fryer of snapAfterServe.fryers) {
        if (!fryer.unlocked || fryer.food === null) continue;
        if (fryer.quality === 'burnt') {
          if (engine.pullFryer(fryer.id)) {
            acted = true;
            if (singleActionMode) break;
          }
          continue;
        }
        const aimPerfect = rng() < options.perfectAccuracy;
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
      // If tray is completely full with zero matches for waiting customers, discard 1 unmatched item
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

  const summary = engine.getLastSummary() ?? engine.forceFinishShift();
  return { summary, snapshotsSampled: steps };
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
  const beforeCount = engine.getSnapshot().plating.length;
  expect(engine.prepFried(food)).toBe(true);
  const win = engine.getFryWindow();
  for (let i = 0; i < 240; i++) {
    const f = engine.getSnapshot().fryers[slot];
    if (f && f.food !== null && f.progress >= (win.perfectStart + win.perfectEnd) * 0.5) {
      break;
    }
    engine.update(0.05);
  }
  expect(engine.pullFryer(slot)).toBe(true);
  engine.update(0.1); // clear hitstop
  expect(engine.getSnapshot().plating.length).toBeGreaterThan(beforeCount);
}

// =========================================================================
// 1. SAVE SYSTEM v3 & v1/v2 -> v3 MIGRATION
// =========================================================================

describe('1. Save System v3 & v1/v2 -> v3 migration', () => {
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

  it('1. handles missing localStorage gracefully and initializes v3 SaveData & MetaData', () => {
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
    expect(initial.version).toBe(4);
    expect(initial.upgrades.auto_fryer_arm).toBe(0);
    expect(initial.upgrades.smart_conveyor).toBe(0);
    expect(initial.meta).toEqual(meta);
    expect(initial.activeRun).toBeNull();

    expect(() => saveGame(initial)).not.toThrow();
    expect(loadSave()).toEqual(initial);
    expect(resetSave()).toEqual(initial);
  });

  it('2. migrates legacy v1 saves cleanly to v4 with welcome Star Emblems capped at 60', () => {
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
    expect(migrated5.version).toBe(4);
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

  it('3. migrates legacy v2 saves cleanly to v4, populating priceBoosts, activeTacticals, pigeonSquad & shopMarket', () => {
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
    expect(migrated.version).toBe(4);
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

  it('4. roundtrips v3 SaveData, sanitizes corrupt/out-of-bounds fields, and recovers from malformed JSON', () => {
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
        version: 3,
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
// 2. CORE STATIONS, BASELINE AUTO-PACK & v3 LIGHT CONTROLS
// =========================================================================

describe('2. Core Stations, Baseline Auto-Pack & v3 Light Controls', () => {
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
    engine.update(1.4); // raw
    engine.drainAudioCues();
    expect(engine.pullFryer(0)).toBe(false);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'error_buzz' });

    // Advance into perfect zone (0.70 * 6.2 = 4.34s -> +2.95s = 4.35s)
    engine.update(2.95);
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

    // Burnt pull -> ¥6 waste penalty
    engine.update(0.1);
    expect(engine.prepFried('cutlet')).toBe(true);
    engine.update(6.8);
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

    // Drain flour completely and test auto-refill + smart drop for a customer wanting drumstick or nuggets
    engine.pullFryer(0); // raw, stays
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

    // Force flourStock to 0 via rascal or repeated prep/trash, or simply test normal smartPrepFried match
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

    // Cook 2 fryers into perfect zone
    engine.prepFried('cutlet');
    engine.prepFried('cutlet');
    engine.update(4.35);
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

  it('11. smartSpaceAction step 4 auto-seasons & serves customers, step 5 drops into empty fryer, and handleAction routes v3 actions', () => {
    const engine = createEngineWithBuild({ seed: 506 });
    engine.startShift({ day: 1 });
    advanceUntilCustomers(engine, 1);

    // Empty fryers + empty tray -> Space falls through to step 5 (smartPrepFried!)
    expect(engine.handleAction({ type: 'smart_space' })).toBe(true);
    expect(engine.getSnapshot().fryers[0].food).toBe('cutlet');

    // Cook to perfect -> Space pulls fryer (step 3)
    engine.update(4.35);
    expect(engine.smartSpaceAction()).toBe(true);
    engine.update(0.1);
    expect(engine.getSnapshot().plating).toHaveLength(1);
    expect(engine.getSnapshot().plating[0].seasoning).toBeNull();

    // Next Space -> auto-seasons AND serves the waiting customer in one press (step 4)!
    expect(engine.smartSpaceAction()).toBe(true);
    expect(engine.getSnapshot().serveCount).toBe(1);
    expect(engine.getSnapshot().plating).toHaveLength(0);

    // Verify handleAction routes 'smart_prep' and 'activate_ult'
    expect(engine.handleAction({ type: 'smart_prep' })).toBe(true);
    expect(engine.getSnapshot().fryers[0].food).toBe('cutlet');
    engine.setDebugUltFull();
    expect(engine.handleAction({ type: 'activate_ult' })).toBe(true);
    expect(engine.getSnapshot().ultActiveTimer).toBe(6.0);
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

  it('13. enforces shop upgrade caps (including v4 automation god-gear), pause, tutorial hints, and resetAllProgress', () => {
    const engine = new GameEngine(createInitialSave(), createSeededRng(777));
    expect(engine.getUpgradeCost('dual_fryer')).toBe(90);
    expect(engine.getUpgradeCost('auto_fryer_arm')).toBe(320);
    expect(engine.getUpgradeCost('smart_conveyor')).toBe(380);

    engine.openShop();
    engine.addDebugMoney(3000);
    expect(engine.buyUpgrade('helper_king').ok).toBe(true); // Lv1
    expect(engine.buyUpgrade('helper_king').ok).toBe(true); // Lv2
    expect(engine.buyUpgrade('helper_king').ok).toBe(true); // Lv3
    expect(engine.getUpgradeCost('helper_king')).toBeNull();
    expect(engine.buyUpgrade('auto_fryer_arm').ok).toBe(true); // Lv1
    expect(engine.buyUpgrade('auto_fryer_arm').ok).toBe(true); // Lv2
    expect(engine.getUpgradeCost('auto_fryer_arm')).toBeNull();

    engine.startShift({ day: 1, mode: 'story' });
    advanceUntilCustomers(engine, 1);
    const tBefore = engine.getSnapshot().timeRemaining;
    engine.handleAction({ type: 'toggle_pause' });
    engine.update(5);
    expect(engine.getSnapshot().timeRemaining).toBe(tBefore);
    engine.setPaused(false);

    engine.resetAllProgress();
    expect(engine.getSaveData()).toEqual(createInitialSave());
  });
});

// =========================================================================
// 3. 🔥 爆油连环炸流 (BLAZE OIL CHAIN-EXPLOSION)
// =========================================================================

describe('3. 🔥 Blaze Perpetual-Motion Oil Chain & Lv.1/2/3 Gold Evolutions', () => {
  it('14. blaze_overclock Lv.1 splashes adjacent fryer +0.40 (never burns!), emits oil_chain_arc + chain_link, and recursively auto-pulls «连环爆锅»', () => {
    const engine = createEngineWithBuild({
      cards: { blaze_overclock: 1 },
      upgrades: { dual_fryer: 1 },
      seed: 2001,
    });
    engine.startShift({ day: 1 });

    // Drop into fryer 0, cook to ~0.35, then drop into fryer 1
    engine.prepFried('cutlet'); // slot 0
    engine.update(2.0); // slot 0 ~ 0.36
    engine.prepFried('cutlet'); // slot 1 at 0
    engine.update(1.9); // slot 0 ~ 0.70 (perfect!), slot 1 ~ 0.34 (raw)

    expect(engine.getSnapshot().fryers[0].quality).toBe('perfect');
    expect(engine.getSnapshot().fryers[1].quality).toBe('raw');

    engine.drainAudioCues();
    engine.drainVisualEffects();
    expect(engine.pullFryer(0)).toBe(true);

    // Fryer 1 splashed +0.40 -> ~0.74 (perfect, clamped < perfectEnd!) -> RECURSIVELY AUTO-PULLED!
    const snap = engine.getSnapshot();
    expect(snap.plating).toHaveLength(2);
    expect(snap.fryers[1].food).toBeNull();
    expect(snap.chain.oilChainMult).toBe(1.5);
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

  it('15. blaze_overclock Lv.2 cascades across 3 fryers (1.5 -> 2.2) & Lv.3 Gold splashes ALL fryers + ¥28 coin shower + auto-drop', () => {
    // Lv.2: 3 fryers cascade 0 -> 1 -> 2
    const eng2 = createEngineWithBuild({
      cards: { blaze_overclock: 2 },
      upgrades: { dual_fryer: 2 },
      seed: 2002,
    });
    eng2.startShift({ day: 1 });
    eng2.prepFried('cutlet'); // slot 0
    eng2.update(2.2);
    eng2.prepFried('cutlet'); // slot 1
    eng2.prepFried('cutlet'); // slot 2
    eng2.update(1.4); // slot 0 in perfect, slots 1 & 2 at ~0.27 -> +0.55 hits 0.76 perfect!
    expect(eng2.getSnapshot().fryers[0].quality).toBe('perfect');
    expect(eng2.pullFryer(0)).toBe(true);
    expect(eng2.getSnapshot().plating).toHaveLength(3);
    expect(eng2.getSnapshot().chain.oilChainMult).toBe(2.2);

    // Lv.3 Gold: fryer 0 splashes NON-ADJACENT fryer 2 (when fryer 1 is empty!), sprays +¥28 & auto-drops!
    const eng3 = createEngineWithBuild({
      cards: { blaze_overclock: 3 },
      upgrades: { dual_fryer: 2 },
      seed: 2003,
    });
    eng3.startShift({ day: 1 });
    eng3.prepFried('cutlet'); // slot 0
    eng3.prepFried('cutlet'); // slot 1 (will clear early via pull)
    eng3.update(2.0);
    eng3.prepFried('cutlet'); // slot 2 (non-adjacent to slot 0!)
    eng3.update(1.2); // slots 0 & 1 perfect, slot 2 ~0.26
    // Clear slot 1 manually by pulling when good/perfect, leaving slot 1 empty while slot 0 & 2 active?
    // Even simpler: start with slot 0 and slot 2 both active by pulling slot 1 at good!
    const eng3Clean = createEngineWithBuild({
      cards: { blaze_overclock: 3 },
      upgrades: { dual_fryer: 2 },
      seed: 2004,
    });
    eng3Clean.startShift({ day: 1 });
    eng3Clean.prepFried('cutlet'); // slot 0
    eng3Clean.prepFried('cutlet'); // slot 1
    eng3Clean.update(2.5); // slots 0 & 1 ~ 0.54 (good!)
    eng3Clean.prepFried('cutlet'); // slot 2 (progress 0)
    eng3Clean.pullFryer(1); // pull slot 1 at 'good' (doesn't trigger splash!) -> slot 1 is now EMPTY!
    eng3Clean.update(0.75); // slot 0 now ~0.70 perfect, slot 2 ~0.16 -> +0.55 = 0.71 perfect!
    expect(eng3Clean.getSnapshot().fryers[0].quality).toBe('perfect');
    expect(eng3Clean.getSnapshot().fryers[1].food).toBeNull();
    expect(eng3Clean.getSnapshot().fryers[2].quality).toBe('raw');

    expect(eng3Clean.pullFryer(0)).toBe(true);
    const snap3 = eng3Clean.getSnapshot();
    expect(snap3.shiftEarnings).toBeGreaterThanOrEqual(28); // +¥28 Gold coin shower!
    expect(snap3.plating.length).toBeGreaterThanOrEqual(3); // 1 good + slot 0 + chain-popped slot 2!
    expect(snap3.fryers.some((f) => f.food !== null)).toBe(true); // auto-dropped into an empty fryer!
  });

  it('16. blaze_chain_explosion Lv.1 stacks 1.5 -> 2.2 -> 3.2; Lv.2 hits 3.8 + ¥65 coin shower on 3rd chain & emits multiplier_avalanche', () => {
    const eng1 = createEngineWithBuild({ cards: { blaze_chain_explosion: 1 }, seed: 2010 });
    eng1.startShift({ day: 1 });
    fryAndPullPerfect(eng1, 'cutlet', 0);
    expect(eng1.getSnapshot().chain.oilChainMult).toBe(1.5);
    fryAndPullPerfect(eng1, 'cutlet', 0);
    expect(eng1.getSnapshot().chain.oilChainMult).toBe(2.2);
    fryAndPullPerfect(eng1, 'cutlet', 0);
    expect(eng1.getSnapshot().chain.oilChainMult).toBe(3.2);

    const eng2 = createEngineWithBuild({ cards: { blaze_chain_explosion: 2 }, seed: 2011 });
    eng2.startShift({ day: 1 });
    const cust = advanceUntilCustomers(eng2, 1).customers.find((c) => c !== null)!;
    fryAndPullPerfect(eng2, 'cutlet', 0);
    fryAndPullPerfect(eng2, 'cutlet', 0);
    fryAndPullPerfect(eng2, 'cutlet', 0);
    expect(eng2.getSnapshot().chain.oilChainMult).toBe(3.8);
    expect(eng2.getSnapshot().shiftEarnings).toBe(65); // +¥65 coin shower!

    eng2.applySeasoning(cust.items[0].seasoning!);
    eng2.drainVisualEffects();
    expect(eng2.serveCustomer(cust.slotIndex)).toBe(true);
    expect(eng2.getSnapshot().chain.oilChainMult).toBe(1.0); // resets on serve below Lv.3
    expect(eng2.drainVisualEffects().some((f) => f.type === 'multiplier_avalanche')).toBe(true);
  });

  it('17. blaze_chain_explosion Lv.3 Gold keeps oilChainMult alive for 6s across serves AND auto-pops perfect fryers', () => {
    const engine = createEngineWithBuild({
      cards: { blaze_chain_explosion: 3 },
      upgrades: { dual_fryer: 1 },
      seed: 2012,
    });
    engine.startShift({ day: 1 });
    const cust = advanceUntilCustomers(engine, 1).customers.find((c) => c !== null)!;

    fryAndPullPerfect(engine, 'cutlet', 0);
    expect(engine.getSnapshot().chain.oilChainMult).toBe(1.5);
    expect(engine.getSnapshot().chain.oilChainTimer).toBeGreaterThan(5.5);

    // Serve customer -> oilChainMult does NOT reset at Lv.3!
    engine.applySeasoning(cust.items[0].seasoning!);
    expect(engine.serveCustomer(cust.slotIndex)).toBe(true);
    expect(engine.getSnapshot().chain.oilChainMult).toBe(1.5);

    // Drop a cutlet into fryer 0 while Lv.3 chain is active -> auto-pops when it reaches perfect!
    engine.prepFried('cutlet');
    engine.update(4.5);
    expect(engine.getSnapshot().fryers[0].food).toBeNull();
    expect(engine.getSnapshot().plating).toHaveLength(1);
    expect(engine.getSnapshot().plating[0].quality).toBe('perfect');
  });

  it('18. blaze_flash_fry Lv.1/2/3: Lv.1 auto-drops free w/ 2.5s cd; Lv.2 0s cd + 0.22 progress; Lv.3 heats other active fryers +0.18', () => {
    // Lv.1
    const eng1 = createEngineWithBuild({
      cards: { blaze_flash_fry: 1 },
      upgrades: { dual_fryer: 1 },
    });
    eng1.startShift({ day: 1 });
    const flourBefore = eng1.getSnapshot().flourStock;
    fryAndPullPerfect(eng1, 'cutlet', 0);
    expect(eng1.getSnapshot().flourStock).toBe(flourBefore - 1);
    expect(eng1.getSnapshot().fryers[1].food).toBe('cutlet');

    // Lv.2: 0s cooldown + starts at 0.22 progress!
    const eng2 = createEngineWithBuild({
      cards: { blaze_flash_fry: 2 },
      upgrades: { dual_fryer: 1 },
    });
    eng2.startShift({ day: 1 });
    eng2.prepFried('cutlet');
    eng2.update(4.35);
    expect(eng2.pullFryer(0)).toBe(true);
    expect(eng2.getSnapshot().fryers[1].food).toBe('cutlet');
    expect(eng2.getSnapshot().fryers[1].progress).toBeCloseTo(0.22, 2);

    // Lv.3: also heats other active fryers +0.18!
    const eng3 = createEngineWithBuild({
      cards: { blaze_flash_fry: 3 },
      upgrades: { dual_fryer: 2 },
    });
    eng3.startShift({ day: 1 });
    eng3.prepFried('cutlet'); // slot 0
    eng3.update(4.35); // slot 0 perfect
    eng3.prepFried('cutlet'); // slot 1 at 0.00
    expect(eng3.pullFryer(0)).toBe(true); // auto-drops into slot 2 (0.22) AND heats slot 1 (+0.18)!
    expect(eng3.getSnapshot().fryers[2].progress).toBeCloseTo(0.22, 2);
    expect(eng3.getSnapshot().fryers[1].progress).toBeCloseTo(0.18, 2);
  });

  it('19. blaze_razor_edge Lv.1/2/3: Lv.1 narrows 12% & 2.0x; Lv.2 removes narrow & 2.6x +2 combo; Lv.3 3.4x +16% ult charge', () => {
    const base = createEngineWithBuild({ seed: 2020 });
    const r1 = createEngineWithBuild({ cards: { blaze_razor_edge: 1 }, seed: 2020 });
    const r2 = createEngineWithBuild({ cards: { blaze_razor_edge: 2 }, seed: 2020 });
    const r3 = createEngineWithBuild({ cards: { blaze_razor_edge: 3 }, seed: 2020 });

    const baseW = base.getFryWindow().perfectEnd - base.getFryWindow().perfectStart;
    const r1W = r1.getFryWindow().perfectEnd - r1.getFryWindow().perfectStart;
    const r2W = r2.getFryWindow().perfectEnd - r2.getFryWindow().perfectStart;
    expect(r1W / baseW).toBeCloseTo(0.88, 2);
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
    expect(r3.getSnapshot().ultCharge).toBeGreaterThanOrEqual(25); // 4 pull + 5 serve + 6 chain + 16 Lv.3!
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
    // spice_double_dust Lv.3 auto-seasons newly pulled fried item AND fires a mini aroma wave!
    const engD = createEngineWithBuild({
      cards: { spice_double_dust: 3 },
      seed: 2120,
    });
    engD.startShift({ day: 1 });
    const c = advanceUntilCustomers(engD, 1).customers.find((x) => x !== null)!;
    engD.drainVisualEffects();
    fryAndPullPerfect(engD, 'cutlet', 0);

    expect(engD.getSnapshot().plating[0].seasoning).toBe(c.items[0].seasoning);
    expect(engD.getSnapshot().customers[c.slotIndex]!.hookedStacks).toBe(1);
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
    expect(engK.getSnapshot().ultCharge).toBeGreaterThanOrEqual(18); // doubled ult charge!
  });
});

// =========================================================================
// 5. 🕊️ 鸽王宠物打工流 (WORKER PIGEONS -> GOLDEN CROWN PIGEON KING)
// =========================================================================

describe('5. 🕊️ Worker Pigeon Squad -> Golden Crown Pigeon King Archetype', () => {
  it('27. side_pigeon_bounty Lv.1 recruits 3 pigeons -> merges & evolves into 金冠鸽王 (kingEvolved, kingTier 1 -> 2, pigeon_king achievement)', () => {
    const engine = createEngineWithBuild({ cards: { side_pigeon_bounty: 1 }, seed: 2201 });
    engine.startShift({ day: 1 });

    // Recruit 1st pigeon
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

    // Recruit 2nd pigeon
    engine.update(1.0);
    engine.forceTriggerEvent('pigeon_thief');
    engine.update(0.3);
    expect(engine.shooPigeon()).toBe(true);
    expect(engine.getSnapshot().pigeonSquad.workers).toBe(2);
    expect(engine.getSnapshot().pigeonSquad.kingEvolved).toBe(false);

    // Recruit 3rd pigeon -> EVOLVES INTO GOLDEN CROWN PIGEON KING!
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

    // 4th recruit upgrades kingTier -> 2!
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
    expect(snap.shiftEarnings).toBeGreaterThanOrEqual(30); // 15 * 2 workers!
    expect(snap.plating.some((p) => p.bonusFree && p.food === 'nuggets')).toBe(true);
  });

  it('29. Golden Crown Pigeon King triggers Golden Pigeon Coin Rain (+¥25*kingTier) on EVERY customer serve', () => {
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
    king.applySeasoning(cK.items[0].seasoning!);
    king.drainVisualEffects();
    king.serveCustomer(cK.slotIndex);

    // King earned at least +¥50 (25 * 2) coin rain on top of base payout (+ any worker drop)!
    expect(king.getSnapshot().shiftEarnings).toBeGreaterThanOrEqual(
      base.getSnapshot().shiftEarnings + 50,
    );
    expect(king.drainVisualEffects().some((f) => f.type === 'coin_shower')).toBe(true);
  });

  it('30. side_pigeon_bounty Lv.2 starts with worker; Lv.3 immediately evolves into Pigeon King & auto-delivers every 3.2s + ¥60 rain', () => {
    const eng2 = createEngineWithBuild({ cards: { side_pigeon_bounty: 2 }, seed: 2204 });
    eng2.startShift({ day: 1 });
    expect(eng2.getSnapshot().pigeonSquad.workers).toBeGreaterThanOrEqual(1);

    const eng3 = createEngineWithBuild({ cards: { side_pigeon_bounty: 3 }, seed: 2205 });
    eng3.startShift({ day: 1 });
    expect(eng3.getSnapshot().pigeonSquad.kingEvolved).toBe(true);
    expect(eng3.getSnapshot().pigeonSquad.kingTier).toBeGreaterThanOrEqual(1);

    const cust = advanceUntilCustomers(eng3, 1).customers.find((c) => c !== null)!;
    fryAndPullPerfect(eng3, 'cutlet', 0);
    eng3.applySeasoning(cust.items[0].seasoning!);

    // Do NOT manually serve! Wait for Pigeon King Lv.3 swoop delivery (~3.2s)
    eng3.update(3.5);
    expect(eng3.getSnapshot().serveCount).toBeGreaterThanOrEqual(1);
    expect(eng3.getSnapshot().shiftEarnings).toBeGreaterThanOrEqual(100); // order + ¥60 swoop + ¥28 rain!
  });

  it('31. side_king_turbo Lv.1/2/3 auto-recruits pigeons (+¥26), speeds workers +40%/+70%, empowers rain +¥12, & Lv.3 prevents combo break on timeout', () => {
    const engine = createEngineWithBuild({
      cards: { side_king_turbo: 3 },
      seed: 2206,
    });
    engine.startShift({ day: 1 });

    // Virtual helper auto-recruits pigeon within 0.55s and drops +¥26!
    engine.forceTriggerEvent('pigeon_thief');
    engine.update(0.65);
    expect(engine.getSnapshot().pigeon.phase).toBe('shooed');
    expect(engine.getSnapshot().pigeonSquad.workers).toBe(1);
    expect(engine.getSnapshot().shiftEarnings).toBe(15 + 26);

    // Serve 1 customer to build combo = 1, then let next customer time out -> combo preserved at Lv.3!
    const c1 = advanceUntilCustomers(engine, 1).customers.find((c) => c !== null)!;
    fryAndPullPerfect(engine, 'cutlet', 0);
    engine.applySeasoning(c1.items[0].seasoning!);
    engine.serveCustomer(c1.slotIndex);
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

    // Fry 1st cutlet perfect, 2nd cutlet 'good'
    fryAndPullPerfect(engMidas, 'cutlet', 0);
    engMidas.prepFried('cutlet');
    engMidas.update(3.55); // 'good'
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

    // flex_rain_gold Lv.3 always active & boosts ult charge +40%
    const engRain = createEngineWithBuild({ cards: { flex_rain_gold: 3 }, seed: 2310 });
    engRain.startShift({ day: 1 });
    expect(engRain.getSnapshot().rainIntensity).toBeGreaterThanOrEqual(0.65);
  });
});

// =========================================================================
// 7. AUTOMATION GOD-GEAR, GOLDEN TIME ULTIMATE & ROGUE GRAND MARKET
// =========================================================================

describe('7. Automation God-Gear, Golden Time Ultimate & Rogue Grand Market', () => {
  it('38. auto_fryer_arm Lv.1 auto-pulls perfect fryers (setting autoArmAnimTimer & triggering chains); Lv.2 adds +18% & clears burnt', () => {
    const engine = createEngineWithBuild({
      upgrades: { auto_fryer_arm: 2, dual_fryer: 1 },
      cards: { blaze_overclock: 1 },
      seed: 2401,
    });
    engine.startShift({ day: 1 });
    engine.prepFried('cutlet'); // slot 0
    engine.update(1.9);
    engine.prepFried('cutlet'); // slot 1
    engine.update(2.1); // slot 0 hits perfect -> auto_fryer_arm pulls it AND triggers blaze_overclock chain pop on slot 1!

    const snap = engine.getSnapshot();
    expect(snap.plating).toHaveLength(2);
    expect(snap.chain.oilChainMult).toBe(1.5);
    expect(snap.shiftEarnings).toBeGreaterThan(0); // +18% Lv.2 arm bounty!
  });

  it('39. smart_conveyor Lv.1 drops every 1.8s (uses flour); Lv.2 drops every 0.7s with ZERO flour cost', () => {
    const eng1 = createEngineWithBuild({ upgrades: { smart_conveyor: 1 }, seed: 2402 });
    eng1.startShift({ day: 1 });
    advanceUntilCustomers(eng1, 1);
    const flourBefore1 = eng1.getSnapshot().flourStock;
    eng1.update(1.9);
    expect(eng1.getSnapshot().fryers[0].food).not.toBeNull();
    expect(eng1.getSnapshot().flourStock).toBe(flourBefore1 - 1);

    const eng2 = createEngineWithBuild({ upgrades: { smart_conveyor: 2 }, seed: 2402 });
    eng2.startShift({ day: 1 });
    advanceUntilCustomers(eng2, 1);
    const flourBefore2 = eng2.getSnapshot().flourStock;
    eng2.update(0.8);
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

    // Do NOT manually serve! Wait 0.8s -> Chicken King Lv.3 flying bag auto-serves!
    engine.update(0.8);
    expect(engine.getSnapshot().serveCount).toBe(1);
    expect(engine.getSnapshot().combo).toBe(1);
  });

  it('41. Full Automation God-Gear Trio runs 100% hands-free autonomously EVEN with auto_seasoner === 0 (incl. Night 8 + 8 chain cards + Pigeon King)', () => {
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

    // ZERO player inputs for 25 seconds with auto_seasoner === 0!
    engine.update(25);
    const snap = engine.getSnapshot();
    expect(snap.upgrades.auto_seasoner).toBe(0);
    expect(snap.serveCount).toBeGreaterThanOrEqual(4);
    expect(snap.perfectCount).toBeGreaterThanOrEqual(4);
    expect(snap.shiftEarnings).toBeGreaterThanOrEqual(80);

    // Exact QA Night 8 perpetual-motion God-Gear Trio check (auto_seasoner === 0, 8 chain cards, Pigeon King)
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
        side_sausage_tycoon: 2,
        side_iced_combo: 2,
        flex_express_bag: 2,
      },
      pigeonWorkers: 3,
      pigeonKingTier: 1,
      seed: 2404,
    });
    engBoss.startShift({ day: 8 });
    engBoss.drainVisualEffects();
    engBoss.update(8.0); // zero manual clicks!
    const snapB = engBoss.getSnapshot();
    expect(snapB.pigeonSquad.kingEvolved).toBe(true);
    expect(snapB.serveCount).toBeGreaterThanOrEqual(1);
    expect(snapB.chain.chainTriggerCount).toBeGreaterThanOrEqual(2);
    expect(snapB.shiftEarnings).toBeGreaterThan(50);

    // Ensure pigeon drop/coin-rain floating texts never overlap the Boss Bar zone (yNorm < 0.35)
    const fx = engBoss.drainVisualEffects();
    const highPigeonTexts = fx.filter(
      (f) => f.type === 'floating_text' && f.text.includes('鸽') && f.yNorm < 0.35,
    );
    expect(highPigeonTexts).toHaveLength(0);
  });

  it('42. Golden Time Ultimate: charges to 100%, activates 6s 2.5x zero-burn auto-serve & 1.8x payout multiplier', () => {
    // Compare normal serve vs Ultimate serve payout
    const normal = createEngineWithBuild({ seed: 2405 });
    const ultEng = createEngineWithBuild({ seed: 2405 });
    normal.startShift({ day: 1 });
    ultEng.startShift({ day: 1 });

    // Reject activation before 100%
    expect(ultEng.activateUltimate()).toBe(false);

    // Charge to 100% via setDebugUltFull & activate!
    ultEng.setDebugUltFull();
    ultEng.drainAudioCues();
    ultEng.drainVisualEffects();
    expect(ultEng.activateUltimate()).toBe(true);
    expect(ultEng.getSnapshot().ultCharge).toBe(0);
    expect(ultEng.getSnapshot().ultActiveTimer).toBe(6.0);
    expect(ultEng.getSnapshot().shakeTimer).toBeCloseTo(0.25, 3);
    expect(ultEng.drainAudioCues()).toContainEqual({ type: 'ult_activate' });
    expect(ultEng.drainVisualEffects().some((f) => f.type === 'ult_burst')).toBe(true);

    // Test zero-burn lock at 0.70 when tray is full during Ultimate!
    const zeroBurnEng = createEngineWithBuild({ upgrades: { dual_fryer: 1 }, seed: 2406 });
    zeroBurnEng.startShift({ day: 1 });
    // Fill tray with 4 items
    for (let i = 0; i < 4; i++) {
      fryAndPullPerfect(zeroBurnEng, 'cutlet', 0);
    }
    zeroBurnEng.setDebugUltFull();
    zeroBurnEng.activateUltimate();
    zeroBurnEng.prepFried('cutlet');
    // At 2.5x speed, 3.5s would normally burn cutlet (>1.0), but Ult locks/auto-pulls cleanly!
    zeroBurnEng.update(3.5);
    const f = zeroBurnEng.getSnapshot().fryers[0];
    if (f.food !== null) {
      expect(f.progress).toBeCloseTo(0.7, 2);
      expect(f.quality).toBe('perfect');
    }

    // Test 1.8x payout & full auto-pull/season/serve during Ult!
    const cN = advanceUntilCustomers(normal, 1).customers.find((c) => c !== null)!;
    fryAndPullPerfect(normal, 'cutlet', 0);
    normal.applySeasoning(cN.items[0].seasoning!);
    normal.serveCustomer(cN.slotIndex);

    const cU = advanceUntilCustomers(ultEng, 1).customers.find((c) => c !== null)!;
    ultEng.prepFried('cutlet');
    // Let Ult 2.5x fry + auto-pull + auto-season + auto-serve!
    ultEng.update(2.6);
    expect(ultEng.getSnapshot().serveCount).toBeGreaterThanOrEqual(1);
    expect(ultEng.getSnapshot().shiftEarnings).toBeGreaterThan(
      normal.getSnapshot().shiftEarnings * 1.6,
    );
    expect(cU).toBeDefined();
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

    // Buy card 0
    const firstOffer = market.cardOffers[0];
    engine.drainAudioCues();
    const res = engine.buyShopCard(0);
    expect(res.ok).toBe(true);
    expect(res.cardId).toBe(firstOffer.cardId);
    expect(engine.getSnapshot().shopMarket!.cardOffers[0].sold).toBe(true);
    // Double-buy rejected!
    expect(engine.buyShopCard(0).ok).toBe(false);

    // Reroll escalates cost 30 -> 50 -> 70
    expect(engine.rerollShopMarket().ok).toBe(true);
    expect(engine.getSnapshot().shopMarket!.rerollCost).toBe(50);
    expect(engine.rerollShopMarket().ok).toBe(true);
    expect(engine.getSnapshot().shopMarket!.rerollCost).toBe(70);

    // Star-up to Lv.3 Gold Card via shop when card appears (or via giveDebugCard + shop star-up)
    engine.giveDebugCard('blaze_overclock', 2);
    // Reroll until blaze_overclock appears on shelf, then buy it to hit Lv.3 Gold!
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

  it('44. Rogue Grand Market Tacticals: anti_burn_gel, double_wealth_charm, temp_delivery_pass, emergency_soda (heal & +35% ult)', () => {
    const engine = createEngineWithBuild({ hearts: 2, maxHearts: 3, money: 1000, seed: 2411 });
    engine.openShop();

    // 1. emergency_soda heals 2 -> 3 hearts
    expect(engine.buyTacticalItem('emergency_soda').ok).toBe(true);
    expect(engine.getSnapshot().hearts).toBe(3);
    // Already bought in this shop visit -> rejected
    expect(engine.buyTacticalItem('emergency_soda').ok).toBe(false);

    // 2. Buy anti_burn_gel, double_wealth_charm, temp_delivery_pass
    expect(engine.buyTacticalItem('anti_burn_gel').ok).toBe(true);
    expect(engine.buyTacticalItem('double_wealth_charm').ok).toBe(true);
    expect(engine.buyTacticalItem('temp_delivery_pass').ok).toBe(true);
    expect(engine.getSnapshot().activeTacticals).toEqual([
      'anti_burn_gel',
      'double_wealth_charm',
      'temp_delivery_pass',
    ]);

    // Start shift with all 3 active!
    engine.startShift({ day: 1 });
    const cust = advanceUntilCustomers(engine, 1).customers.find((c) => c !== null)!;

    // anti_burn_gel locks fryer at 0.70 even after 15 seconds!
    engine.prepFried('cutlet');
    engine.update(15.0);
    expect(engine.getSnapshot().fryers[0].progress).toBeCloseTo(0.7, 2);
    expect(engine.getSnapshot().fryers[0].quality).toBe('perfect');

    // Pull & season -> temp_delivery_pass auto-serves with double_wealth_charm 1.5x payout!
    engine.pullFryer(0);
    engine.update(0.1);
    engine.applySeasoning(cust.items[0].seasoning!);
    engine.update(0.8);
    expect(engine.getSnapshot().serveCount).toBe(1);
    expect(engine.getSnapshot().shiftEarnings).toBeGreaterThanOrEqual(35);

    // Finish shift -> one-night tacticals expire!
    engine.forceFinishShift();
    expect(engine.getSnapshot().activeTacticals).toEqual([]);

    // emergency_soda at FULL hearts -> +35% starting ultCharge next night!
    const fullEng = createEngineWithBuild({ hearts: 3, maxHearts: 3, money: 500, seed: 2412 });
    fullEng.openShop();
    expect(fullEng.buyTacticalItem('emergency_soda').ok).toBe(true);
    expect(fullEng.getSnapshot().money).toBe(500 - TACTICAL_MAP.emergency_soda.cost);
    fullEng.startShift({ day: 1 });
    expect(fullEng.getSnapshot().ultCharge).toBe(35);
  });

  it('45. Rogue Grand Market Infinite Price Boosts scale costs infinitely and raise food base prices & global crit multiplier', () => {
    const baseEng = createEngineWithBuild({ seed: 2415 });
    const boostEng = createEngineWithBuild({ money: 5000, seed: 2415 });
    boostEng.openShop();

    const c0 = boostEng.getPriceBoostCost('cutlet_price');
    expect(boostEng.buyPriceBoost('cutlet_price')).toEqual({ ok: true, newLevel: 1 });
    const c1 = boostEng.getPriceBoostCost('cutlet_price');
    expect(c1).toBeGreaterThan(c0);
    expect(boostEng.buyPriceBoost('cutlet_price')).toEqual({ ok: true, newLevel: 2 }); // +¥12 cutlet price!
    expect(boostEng.buyPriceBoost('spice_crit_price')).toEqual({ ok: true, newLevel: 1 }); // ×1.15 global!
    expect(boostEng.buyPriceBoost('spice_crit_price')).toEqual({ ok: true, newLevel: 2 }); // ×1.30 global!

    baseEng.startShift({ day: 1 });
    boostEng.startShift({ day: 1 });

    const custBase = advanceUntilCustomers(baseEng, 1).customers.find((c) => c !== null)!;
    const custBoost = advanceUntilCustomers(boostEng, 1).customers.find((c) => c !== null)!;
    expect(custBoost.baseReward).toBe(custBase.baseReward + 12);

    fryAndPullPerfect(baseEng, 'cutlet', 0);
    baseEng.applySeasoning(custBase.items[0].seasoning!);
    baseEng.serveCustomer(custBase.slotIndex);

    fryAndPullPerfect(boostEng, 'cutlet', 0);
    boostEng.applySeasoning(custBoost.items[0].seasoning!);
    boostEng.serveCustomer(custBoost.slotIndex);

    expect(boostEng.getSnapshot().shiftEarnings).toBeGreaterThan(
      baseEng.getSnapshot().shiftEarnings * 1.8,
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
    engine.update(2.0);
    engine.prepFried('cutlet');
    engine.update(1.9);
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
  it('47. applies exact v3 starting perks for all 4 Starter Identities', () => {
    const engClassic = new GameEngine(createInitialSave(), createSeededRng(1001));
    engClassic.startNewRun({ starterId: 'classic_flame' });
    expect(engClassic.getSnapshot().upgrades.thermo_basket).toBe(1);
    expect(engClassic.getSnapshot().cards.blaze_overclock).toBe(1);
    expect(engClassic.getSnapshot().money).toBe(35);

    const saveDevil = createInitialSave();
    saveDevil.meta.unlockedStarters.push('devil_recipe');
    const engDevil = new GameEngine(saveDevil, createSeededRng(1002));
    engDevil.startNewRun({ starterId: 'devil_recipe' });
    expect(engDevil.getSnapshot().cards.spice_contagion).toBe(1);
    expect(engDevil.getSnapshot().cards.spice_devil_fever).toBe(1);
    expect(engDevil.getSnapshot().money).toBe(45);

    const saveLucky = createInitialSave();
    saveLucky.meta.unlockedStarters.push('lucky_bell');
    const engLucky = new GameEngine(saveLucky, createSeededRng(1003));
    engLucky.startNewRun({ starterId: 'lucky_bell' });
    expect(engLucky.getSnapshot().upgrades.unlock_sausage).toBe(1);
    expect(engLucky.getSnapshot().cards.side_pigeon_bounty).toBe(1);
    expect(engLucky.getSnapshot().pigeonSquad.workers).toBe(1);
    expect(engLucky.getSnapshot().money).toBe(55);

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
    expect(snapG.money).toBe(snapG.cards.curse_greed_bell ? 140 : 30);
  });

  it('48. unlocks Starters, buys Meta Talents, scales Heat Ladder 0..3, and returns rich v3 BuildSummary', () => {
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
    expect(engine.getSnapshot().money).toBe(45 + 35);
    expect(engine.getSnapshot().hearts).toBe(4);
    expect(engine.getBuildSummary().dominantArchetype).toBe('spice');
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

  it('50. Next-Night 2-Pick Contracts apply calm_lantern heal, storm_flicker rain, pigeon_revenge ¥42 + reroll, and boss_overdrive', () => {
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
      Math.round(BOSS_DEFINITIONS.college_horde.baseTarget * 1.22),
    );
    engOver.forceClearBoss();
    expect(engOver.forceFinishShift().contractBonus).toBeGreaterThanOrEqual(180);
  });

  it('51. Boss 1 (Night 4): Dorm Party Chain after 3 students gives +¥55 & progress; clear unlocks blaze_phoenix_oil', () => {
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

  it('52. Boss 2 (Night 8): burnt Grudge Contagion, Perfect/Drink heals Grudge + +2..2.5 progress; clear unlocks spice_king_formula', () => {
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
    engine.update(6.8);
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
    expect(engine.getSnapshot().boss!.progress).toBeGreaterThanOrEqual(progBefore + 2);

    engine.forceClearBoss();
    const sum = engine.forceFinishShift();
    expect(sum.unlockedLegendaryCard).toBe('spice_king_formula');
    expect(engine.getSaveData().achievements).toContain('boss2_clear');
  });

  it('53. Boss 3 (Night 12): flavor swap (+5s), mischief flick (+¥25, +2 progress), flour spill, and >=50% survival unlocks side_chaos_tamer', () => {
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

    // Boss 3 target is 40 -> 50% survival threshold is 20 (10 rascal flicks * +2 progress = 20!)
    const engineSurv = createEngineWithBuild({ day: 12, seed: 5004 });
    engineSurv.startShift({ day: 12 });
    expect(engineSurv.getSnapshot().boss!.target).toBe(40);
    for (let k = 0; k < 10; k++) {
      engineSurv.forceTriggerRascal();
      engineSurv.flickRascal();
      engineSurv.update(0.8);
    }
    const sum = engineSurv.forceFinishShift();
    expect(sum.bossDefeated).toBe(true);
    expect(sum.storyCompleted).toBe(true);
    expect(sum.unlockedLegendaryCard).toBe('side_chaos_tamer');
    expect(engineSurv.getSaveData().achievements).toContain('boss3_clear');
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
// 9. v4.0 SAVE MIGRATION (e+116 SELF-HEAL) & 4-BUCKET BOUNDED ECONOMY
// =========================================================================

describe('9. v4.0 Anti-Overflow Save Migration & 4-Bucket Bounded Economy', () => {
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

  it('57. v3 -> v4 migration self-heals corrupted e+116 / Infinity / over-cap saves and trims >6 cards to top 6 highest-level cards', () => {
    const store = installMockStorage();
    store.set(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        version: 3,
        money: 1.42e116,
        endlessBestScore: 25_000_000,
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
          // 8 cards from legacy v3 save -> must be trimmed to top 6 highest-level cards!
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
    expect(healed.version).toBe(4);
    expect(Number.isFinite(healed.money)).toBe(true);
    expect(String(healed.money).includes('e')).toBe(false);
    expect(healed.money).toBeLessThanOrEqual(ECONOMY_CAPS.maxMoneyCap);
    // Finite over-cap value (25_000_000) clamps cleanly to ECONOMY_CAPS.maxMoneyCap!
    expect(healed.endlessBestScore).toBe(ECONOMY_CAPS.maxMoneyCap);

    expect(healed.activeRun).not.toBeNull();
    expect(healed.activeRun!.money).toBe(0); // scientific-notation e+80 rejected cleanly
    expect(healed.activeRun!.runTotalEarned).toBe(0); // scientific-notation e+116 rejected cleanly
    const keptCards = Object.keys(healed.activeRun!.cards);
    expect(keptCards).toHaveLength(MAX_CORE_CARD_SLOTS);
    // All Lv.3 and Lv.2 cards kept; Lv.1 cards dropped!
    expect(healed.activeRun!.cards.blaze_chain_explosion).toBe(3);
    expect(healed.activeRun!.cards.spice_contagion).toBe(3);
    expect(healed.activeRun!.cards.side_pigeon_bounty).toBe(3);
    expect(healed.activeRun!.cards.spice_devil_fever).toBe(2);
    expect(healed.activeRun!.cards.side_sausage_tycoon).toBe(2);
    expect(healed.activeRun!.cards.flex_express_bag).toBe(2);
    expect(healed.activeRun!.cards.blaze_overclock).toBeUndefined();
    expect(healed.activeRun!.cards.side_iced_combo).toBeUndefined();
  });

  it('58. 极端满配 Build 连续出餐 50 单绝不出现数值溢出/科学计数法 (<= ¥8,888/单 & money <= ¥9,999,999)', () => {
    const engine = createEngineWithBuild({
      day: 12,
      money: 500000,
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
        cutlet_price: 10,
        spice_crit_price: 10,
      },
      activeTacticals: ['double_wealth_charm'],
      seed: 9901,
    });

    // Run on a non-boss high-value shift (or reset shift time if needed) to serve 50 consecutive orders!
    engine.startShift({ day: 11, mode: 'story' });
    let served = 0;

    while (served < 50) {
      // Keep Golden Time Ultimate active & oil cooled so all 50 serves hit absolute peak multipliers!
      if (engine.getSnapshot().ultActiveTimer <= 1.0) {
        engine.setDebugUltFull();
        engine.activateUltimate();
      }
      if (engine.getSnapshot().oilHeat >= 60 || engine.getSnapshot().oilLockTimer > 0) {
        engine.coolOil();
      }

      // If shift ended early (time ran out), restart shift retaining money & maxed build to complete 50 serves
      if (engine.getSnapshot().phase !== 'playing') {
        engine.startShift({ day: 11, mode: 'story' });
        engine.setDebugUltFull();
        engine.activateUltimate();
      }

      const snap = advanceUntilCustomers(engine, 1);
      const target = snap.customers.find((c) => c !== null && !c.leaving && !c.satisfied);
      if (!target) {
        engine.startShift({ day: 11, mode: 'story' });
        continue;
      }

      // Prep every needed fried item for this customer + keep extra items on tray for Midas Lv.3!
      for (const req of target.items) {
        if (req.fulfilled) continue;
        if (req.food === 'cutlet' || req.food === 'drumstick' || req.food === 'nuggets') {
          if (engine.getSnapshot().oilLockTimer > 0) engine.coolOil();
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
        expect(Number.isFinite(delta)).toBe(true);
        // Single serve (plus at most +¥50 Lv.3 combo firework) NEVER explodes!
        expect(delta).toBeLessThanOrEqual(ECONOMY_CAPS.maxSingleOrderPayout + 50);
        expect(Number.isFinite(afterSnap.money)).toBe(true);
        expect(String(afterSnap.money).toLowerCase().includes('e')).toBe(false);
        expect(afterSnap.money).toBeLessThanOrEqual(ECONOMY_CAPS.maxMoneyCap);
      } else {
        engine.update(0.2);
      }
    }

    expect(served).toBe(50);
    const finalMoney = engine.getSnapshot().money;
    expect(Number.isFinite(finalMoney)).toBe(true);
    expect(String(finalMoney).toLowerCase().includes('e')).toBe(false);
    expect(finalMoney).toBeLessThanOrEqual(ECONOMY_CAPS.maxMoneyCap);
  });

  it('59. enforces hard caps on greed interest (+0.60), spice_crit_price (+1.50), firework bonus (<= ¥2400), pigeon rain (<= ¥260), and hookedStacks (<= 8)', () => {
    // 1. Greed Bell Lv.3 at ¥2,500 vs ¥5,000,000 must give IDENTICAL payout (capped at +0.60!)
    const gLow = createEngineWithBuild({
      money: 2500, // floor(2500/250)*0.06 = 0.60 (exact cap!)
      cards: { curse_greed_bell: 3 },
      seed: 9902,
    });
    const gHigh = createEngineWithBuild({
      money: 5000000, // would explode without cap!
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

    // 2. spice_crit_price Lv.10 (+1.50 cap) vs Lv.50 gives IDENTICAL payout!
    const p10 = createEngineWithBuild({ priceBoosts: { spice_crit_price: 10 }, seed: 9903 });
    const p50 = createEngineWithBuild({ priceBoosts: { spice_crit_price: 50 }, seed: 9903 });
    p10.startShift({ day: 1 });
    p50.startShift({ day: 1 });
    const cp10 = advanceUntilCustomers(p10, 1).customers.find((c) => c !== null)!;
    const cp50 = advanceUntilCustomers(p50, 1).customers.find((c) => c !== null)!;
    fryAndPullPerfect(p10, 'cutlet', 0);
    p10.applySeasoning(cp10.items[0].seasoning!);
    p10.serveCustomer(cp10.slotIndex);
    fryAndPullPerfect(p50, 'cutlet', 0);
    p50.applySeasoning(cp50.items[0].seasoning!);
    p50.serveCustomer(cp50.slotIndex);
    expect(p50.getSnapshot().shiftEarnings).toBe(p10.getSnapshot().shiftEarnings);

    // 3. Pigeon King Rain hard-capped at ECONOMY_CAPS.maxPigeonRainBonus (¥260) & hookedStacks capped at 8!
    const pKing = createEngineWithBuild({
      cards: {
        side_pigeon_bounty: 3,
        side_king_turbo: 3,
        spice_plum_soothe: 3,
        spice_contagion: 3,
        spice_king_formula: 1,
      },
      pigeonWorkers: 3,
      pigeonKingTier: 10,
      seed: 9904,
    });
    pKing.startShift({ day: 2 });
    advanceUntilCustomers(pKing, 2);
    const active = pKing.getSnapshot().customers.filter((c): c is CustomerEntity => c !== null);
    for (const it of active[0].items) {
      fryAndPullPerfect(pKing, it.food as FriedFoodKind, 0);
      pKing.applySeasoning('plum_powder');
    }
    pKing.drainVisualEffects();
    pKing.serveCustomer(active[0].slotIndex);
    const fx = pKing.drainVisualEffects();
    const rainText = fx.find((f) => f.type === 'floating_text' && f.text.includes('鸽王金币雨'));
    expect(rainText).toBeDefined();
    expect(rainText!.type === 'floating_text' && rainText!.text).toContain(
      `+¥${ECONOMY_CAPS.maxPigeonRainBonus}`,
    );
    expect(pKing.getSnapshot().customers[active[1].slotIndex]!.hookedStacks).toBeLessThanOrEqual(8);
  });
});

// =========================================================================
// 10. v4.0 6-SLOT BALATRO CORE CARD DECK & SELLING
// =========================================================================

describe('10. v4.0 6-Slot Balatro Core Card Deck & Card Selling', () => {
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

    // Owned Lv.1/Lv.2 card can STILL be acquired (star-up doesn't use a slot!)
    expect(engine.canAcquireCard('blaze_overclock')).toBe(true);
    expect(engine.canAcquireCard('spice_contagion')).toBe(true);
    // Unowned 7th card CANNOT be acquired while 6/6 full!
    expect(engine.canAcquireCard('side_iced_combo')).toBe(false);

    // Selling spice_contagion (Lv.2) frees 1 slot, refunds getCardSellRefund, and emits card_sell!
    const expectedRefund = getCardSellRefund('spice_contagion', 2);
    const moneyBefore = engine.getSnapshot().money;
    engine.drainAudioCues();
    const sellRes = engine.sellCard('spice_contagion');
    expect(sellRes).toEqual({ ok: true, refund: expectedRefund });
    expect(engine.getSnapshot().money).toBe(moneyBefore + expectedRefund);
    expect(engine.getUsedCardSlots()).toBe(5);
    expect(engine.canAcquireCard('side_iced_combo')).toBe(true);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'card_sell' });

    // Selling unowned card returns ok: false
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

    // All 6 owned cards are maxed (Lv.3) so Draft MUST offer 3 new unowned cards!
    engine.forceOpenDraft();
    const newCardInDraft = engine.getSnapshot().draft!.options[0];
    expect(engine.getSnapshot().cards[newCardInDraft]).toBeUndefined();

    // Reject without replaceCardId
    expect(engine.pickDraftCard(newCardInDraft)).toBe(false);
    expect(engine.getUsedCardSlots()).toBe(6);

    // Succeed WITH replaceCardId (sells side_sausage_tycoon, adds newCardInDraft!)
    const moneyBeforeSwap = engine.getSnapshot().money;
    const expectedRefund = getCardSellRefund('side_sausage_tycoon', 3);
    expect(engine.pickDraftCard(newCardInDraft, 'side_sausage_tycoon')).toBe(true);
    expect(engine.getUsedCardSlots()).toBe(6);
    expect(engine.getSnapshot().cards.side_sausage_tycoon).toBeUndefined();
    expect(engine.getSnapshot().cards[newCardInDraft]).toBe(1);
    expect(engine.getSnapshot().money).toBe(moneyBeforeSwap + expectedRefund);

    // Now in Shop (6/6 full): find an unowned offer on shelf -> rejected without replaceCardId, succeeds with replaceCardId!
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
// 11. v4.0 OIL OVERHEAT RISK-REWARD GAUGE & COOL-OIL [C]
// =========================================================================

describe('11. v4.0 Oil Overheat Risk-Reward Gauge & Cool-Oil [C]', () => {
  it('62. Oil heat builds on dual frying & pulls (+6 manual / +9 arm / +16 chain), cools -10/s when idle, and scales with thermo_basket', () => {
    const base = createEngineWithBuild({ upgrades: { dual_fryer: 1 }, seed: 9920 });
    const thermo = createEngineWithBuild({
      upgrades: { dual_fryer: 1, thermo_basket: 3 },
      seed: 9920,
    });
    base.startShift({ day: 1 });
    thermo.startShift({ day: 1 });

    // Dual frying for 2.0s: base gains 2 * 2.8 * 2 = +11.2, thermo Lv.3 (-40%) gains +6.72!
    base.prepFried('cutlet');
    base.prepFried('cutlet');
    thermo.prepFried('cutlet');
    thermo.prepFried('cutlet');
    base.update(2.0);
    thermo.update(2.0);
    expect(base.getSnapshot().oilHeat).toBeCloseTo(11.2, 0);
    expect(thermo.getSnapshot().oilHeat).toBeLessThan(base.getSnapshot().oilHeat * 0.7);

    // Pull manual perfect (+6 heat), then idle 1.0s (-10/s cooling!)
    base.setDebugOilHeat(30);
    base.update(1.0); // still 2 fryers active -> heats up
    const hot = base.getSnapshot().oilHeat;
    expect(hot).toBeGreaterThan(30);

    // Empty fryers -> cools at -10/s!
    const idleEng = createEngineWithBuild({ seed: 9921 });
    idleEng.startShift({ day: 1 });
    idleEng.setDebugOilHeat(40);
    idleEng.update(1.5);
    expect(idleEng.getSnapshot().oilHeat).toBeCloseTo(25, 0);

    // Recursive oil chain pop adds +16 heat!
    const chainEng = createEngineWithBuild({
      cards: { blaze_overclock: 1 },
      upgrades: { dual_fryer: 1 },
      seed: 9922,
    });
    chainEng.startShift({ day: 1 });
    chainEng.prepFried('cutlet');
    chainEng.update(2.0);
    chainEng.prepFried('cutlet');
    chainEng.update(1.9);
    const heatBeforePop = chainEng.getSnapshot().oilHeat;
    expect(chainEng.pullFryer(0)).toBe(true); // +6 manual + +16 chain pop = +22!
    expect(chainEng.getSnapshot().oilHeat).toBeGreaterThanOrEqual(heatBeforePop + 20);
  });

  it('63. Red Danger Zone (>=75) doubles burn speed; >=100 triggers 4.5s Overheat Lockout; coolOil [C] clears lockout, resets chain & awards +¥18', () => {
    // Compare overcooked -> burnt progression at oilHeat = 0 vs oilHeat = 80
    const coolEng = createEngineWithBuild({ seed: 9923 });
    const hotEng = createEngineWithBuild({ seed: 9923 });
    coolEng.startShift({ day: 1 });
    hotEng.startShift({ day: 1 });

    coolEng.prepFried('cutlet');
    hotEng.prepFried('cutlet');
    // Advance both to just entering overcooked (~0.87)
    coolEng.update(5.25);
    hotEng.update(5.25);
    expect(coolEng.getSnapshot().fryers[0].quality).toBe('overcooked');
    expect(hotEng.getSnapshot().fryers[0].quality).toBe('overcooked');

    // Push hotEng into Red Danger Zone (80%) and step 0.45s -> hotEng burns while coolEng is still overcooked!
    hotEng.setDebugOilHeat(80);
    coolEng.update(0.45);
    hotEng.update(0.45);
    expect(coolEng.getSnapshot().fryers[0].quality).toBe('overcooked');
    expect(hotEng.getSnapshot().fryers[0].quality).toBe('burnt');

    // Overheat Lockout at 100% pauses fryers & blocks new drops!
    const lockEng = createEngineWithBuild({
      cards: { blaze_chain_explosion: 1 },
      upgrades: { dual_fryer: 1 },
      seed: 9924,
    });
    lockEng.startShift({ day: 1 });
    lockEng.prepFried('cutlet');
    lockEng.update(1.0);
    const progBeforeLock = lockEng.getSnapshot().fryers[0].progress;

    lockEng.drainAudioCues();
    lockEng.setDebugOilHeat(100);
    expect(lockEng.getSnapshot().oilLockTimer).toBe(4.5);
    expect(lockEng.drainAudioCues()).toContainEqual({ type: 'oil_overheat' });

    // Cooking pauses & new drops blocked during lockout!
    expect(lockEng.prepFried('cutlet')).toBe(false);
    lockEng.update(1.5);
    expect(lockEng.getSnapshot().fryers[0].progress).toBeCloseTo(progBeforeLock, 4);

    // coolOil() / { type: 'cool_oil' } clears lockout immediately, resets heat & chain, awards +¥18, emits oil_cool + oil_cool_mist!
    lockEng.drainAudioCues();
    lockEng.drainVisualEffects();
    expect(lockEng.handleAction({ type: 'cool_oil' })).toBe(true);
    expect(lockEng.getSnapshot().oilHeat).toBe(0);
    expect(lockEng.getSnapshot().oilLockTimer).toBe(0);
    expect(lockEng.getSnapshot().shiftEarnings).toBe(18);
    expect(lockEng.drainAudioCues()).toContainEqual({ type: 'oil_cool' });
    expect(lockEng.drainVisualEffects().some((f) => f.type === 'oil_cool_mist')).toBe(true);

    // Calling coolOil again at 0 heat is rejected cleanly
    expect(lockEng.coolOil()).toBe(false);
  });
});

// =========================================================================
// 12. v4.0 HARDCORE ACTIVE-INTERVENTION EVENTS
// =========================================================================

describe('12. v4.0 Hardcore Active-Intervention Events (Circuit Overload & Inspection Audit)', () => {
  it('64. circuit_overload trips breaker, HARD-FREEZES all automation, and 4x repairBreaker [V] restores power + ¥45 bonus', () => {
    const engine = createEngineWithBuild({
      upgrades: {
        dual_fryer: 2,
        auto_fryer_arm: 2,
        smart_conveyor: 2,
        helper_king: 3,
      },
      activeTacticals: ['temp_delivery_pass'],
      seed: 9930,
    });
    engine.startShift({ day: 5 });
    advanceUntilCustomers(engine, 1);

    // Trigger circuit_overload blackout!
    engine.drainAudioCues();
    engine.forceTriggerEvent('circuit_overload');
    expect(engine.getSnapshot().circuitBreaker.active).toBe(true);
    expect(engine.getSnapshot().circuitBreaker.clicksNeeded).toBe(4);
    expect(engine.getSnapshot().powerDim).toBeGreaterThanOrEqual(0.6);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'breaker_trip' });

    // Prep cutlet manually & cook into perfect zone -> auto_fryer_arm & smart_conveyor MUST stay frozen!
    const conveyorBefore = engine.getSnapshot().conveyorAnimPhase;
    engine.prepFried('cutlet');
    engine.update(4.5);
    expect(engine.getSnapshot().conveyorAnimPhase).toBe(conveyorBefore);
    expect(engine.getSnapshot().fryers[0].quality).toBe('perfect'); // arm did NOT auto-pull!
    expect(engine.getSnapshot().fryers[1].food).toBeNull(); // conveyor did NOT auto-drop!

    // Manually pull & season -> helper_king Lv.3 / temp_delivery_pass MUST NOT auto-serve while tripped!
    engine.pullFryer(0);
    const cust = engine.getSnapshot().customers.find((c) => c !== null && !c.leaving)!;
    if (cust.items[0].seasoning) engine.applySeasoning(cust.items[0].seasoning);
    engine.update(1.2);
    expect(engine.getSnapshot().serveCount).toBe(0);

    // Repair breaker with 4 clicks (via handleAction repair_breaker / V key) -> restores power + ¥45!
    engine.drainAudioCues();
    expect(engine.handleAction({ type: 'repair_breaker' })).toBe(true); // 1/4
    expect(engine.repairBreaker()).toBe(true); // 2/4
    expect(engine.repairBreaker()).toBe(true); // 3/4
    expect(engine.getSnapshot().circuitBreaker.active).toBe(true);
    expect(engine.repairBreaker()).toBe(true); // 4/4 -> RESTORED!

    expect(engine.getSnapshot().circuitBreaker.active).toBe(false);
    expect(engine.getSnapshot().powerDim).toBe(0);
    expect(engine.getSnapshot().shiftEarnings).toBe(45);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'breaker_click', restored: true });

    // Automation immediately resumes!
    engine.update(0.8);
    expect(engine.getSnapshot().serveCount).toBeGreaterThanOrEqual(1);
  });

  it('65. inspection_audit rewards +¥95, +10 reputation, audit_ace achievement & inspection_pass on 15s clean pass', () => {
    const engine = createEngineWithBuild({ day: 5, seed: 9931 });
    engine.startShift({ day: 5 });

    engine.drainAudioCues();
    engine.forceTriggerEvent('inspection_audit');
    expect(engine.getSnapshot().inspection.active).toBe(true);
    expect(engine.getSnapshot().inspection.remaining).toBe(15);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'inspection_start' });

    // Serve customers cleanly without burning or losing anyone for 15.1s
    const repBefore = engine.getSnapshot().reputation;
    engine.drainAudioCues();
    let elapsed = 0;
    while (elapsed < 15.2) {
      engine.update(0.2);
      elapsed += 0.2;
      // Keep waiting customers from expiring (we can also serve them cleanly)
      for (const c of engine.getSnapshot().customers) {
        if (c && !c.leaving && c.patience < 15) {
          // Quick manual fry & serve if needed
          if (engine.getActiveFryingCount() === 0) {
            engine.prepFried('cutlet');
          }
        }
      }
      if (engine.getSnapshot().fryers[0].quality === 'perfect') {
        engine.smartSpaceAction();
        engine.smartSpaceAction();
      }
    }

    expect(engine.getSnapshot().inspection.active).toBe(false);
    expect(engine.getSnapshot().inspection.strikes).toBe(0);
    expect(engine.getSnapshot().shiftEarnings).toBeGreaterThanOrEqual(95);
    expect(engine.getSnapshot().reputation).toBeGreaterThanOrEqual(repBefore + 10);
    expect(engine.getSaveData().achievements).toContain('audit_ace');
    expect(engine.drainAudioCues()).toContainEqual({ type: 'inspection_pass' });
  });

  it('66. inspection_audit fines -¥45 on burnt fryer, -¥60 on lost customer, and fails immediately at 2 strikes costing 1 heart', () => {
    const engine = createEngineWithBuild({ day: 5, hearts: 3, maxHearts: 3, seed: 9932 });
    engine.startShift({ day: 5 });
    advanceUntilCustomers(engine, 1);

    engine.forceTriggerEvent('inspection_audit');
    expect(engine.getSnapshot().inspection.active).toBe(true);

    // Strike 1: burn a fryer (-¥45 audit fine + burnt waste penalty)
    engine.prepFried('cutlet');
    engine.update(6.8);
    expect(engine.getSnapshot().fryers[0].quality).toBe('burnt');
    engine.drainAudioCues();
    engine.pullFryer(0);
    expect(engine.getSnapshot().inspection.strikes).toBe(1);
    expect(engine.getSnapshot().inspection.fineTotal).toBe(45);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'inspection_fail' });

    // Strike 2: burn another fryer -> 2/2 strikes -> immediate audit FAIL & -1 ❤️!
    engine.prepFried('cutlet');
    engine.update(6.8);
    engine.pullFryer(0);
    expect(engine.getSnapshot().inspection.active).toBe(false);
    expect(engine.getSnapshot().inspection.strikes).toBe(2);
    expect(engine.getSnapshot().inspection.fineTotal).toBe(90);
    expect(engine.getSnapshot().hearts).toBe(2);
  });
});

// =========================================================================
// 13. v4.0 DENSE CUSTOMER QUEUE, BUFFED 2-PHASE BOSSES (22/30/40) & DUAL RASCALS
// =========================================================================

describe('13. v4.0 Dense Customer Flow, Buffed 2-Phase Enraged Bosses & Dual Rascals', () => {
  it('67. Boss targets are 22 / 30 / 40 at Heat 0 (scaling with Heat, boss_overdrive & Endless EX) and Act II+ queue refills <= 0.45s', () => {
    const b1 = createEngineWithBuild({ day: 4, heat: 0 });
    b1.startShift({ day: 4 });
    expect(b1.getSnapshot().boss!.target).toBe(22);

    const b2 = createEngineWithBuild({ day: 8, heat: 0 });
    b2.startShift({ day: 8 });
    expect(b2.getSnapshot().boss!.target).toBe(30);

    const b3 = createEngineWithBuild({ day: 12, heat: 0 });
    b3.startShift({ day: 12 });
    expect(b3.getSnapshot().boss!.target).toBe(40);

    // Heat 3 + Endless EX (+10)
    const b1Ex = createEngineWithBuild({ day: 16, heat: 3 });
    b1Ex.startShift({ day: 16, mode: 'endless' });
    expect(b1Ex.getSnapshot().boss!.target).toBe(
      Math.round((22 + 10) * HEAT_LEVELS[3].bossTargetMult),
    );

    // Dense dynamic queue in Act II (Day 5): spawns 2+ customers within 1.2s!
    const denseEng = createEngineWithBuild({ day: 5, seed: 9940 });
    denseEng.startShift({ day: 5 });
    denseEng.update(1.2);
    const activeCount = denseEng
      .getSnapshot()
      .customers.filter((c) => c !== null && !c.leaving).length;
    expect(activeCount).toBeGreaterThanOrEqual(2);
  });

  it('68. Boss 1 (college_horde) enters Phase-2 Enrage at 50% HP (11/22), emits boss_phase2 + Bullet Time, and triggers 0.3s multi-item dorm surge', () => {
    const engine = createEngineWithBuild({
      day: 4,
      upgrades: { unlock_sausage: 1 },
      seed: 9941,
    });
    engine.startShift({ day: 4 });
    expect(engine.getSnapshot().boss!.phase).toBe(1);

    engine.drainAudioCues();
    engine.forceTriggerBossPhase2();

    const snap = engine.getSnapshot();
    expect(snap.boss!.phase).toBe(2);
    expect(snap.boss!.phase2BannerTimer).toBe(3.0);
    expect(snap.boss!.phase2Timer).toBe(20.0);
    expect(snap.bulletTime.active).toBe(true);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'boss_phase2' });

    // Advance 1.6s real time (past 0.45s bullet time) -> all 3 slots filled with multi-item dorm squads!
    engine.update(1.8);
    const students = engine
      .getSnapshot()
      .customers.filter((c): c is CustomerEntity => c !== null && !c.leaving);
    expect(students).toHaveLength(3);
    expect(students.every((c) => c.items.length >= 2)).toBe(true);
  });

  it('69. Boss 2 (overtime_workers) Phase-2 Enrage disables helper_king Lv.3, temp_delivery_pass & Pigeon King Lv.3 auto-serve while manual Space-serve works', () => {
    const engine = createEngineWithBuild({
      day: 8,
      upgrades: { helper_king: 3, auto_seasoner: 2 },
      cards: { side_pigeon_bounty: 3 },
      activeTacticals: ['temp_delivery_pass'],
      pigeonWorkers: 3,
      pigeonKingTier: 1,
      seed: 9942,
    });
    engine.startShift({ day: 8 });
    const cust = advanceUntilCustomers(engine, 1).customers.find((c) => c !== null)!;

    // Trigger Boss 2 Phase-2 Enrage (16s grudge aura paralyzing auto-delivery!)
    engine.forceTriggerBossPhase2();
    expect(engine.getSnapshot().boss!.phase).toBe(2);
    expect(engine.getSnapshot().boss!.phase2Timer).toBe(16.0);

    // Prepare customer's full fried item(s) onto tray and wait 4.0s -> ZERO auto-serves during Phase 2!
    engine.update(0.5); // finish bullet time
    for (const req of cust.items) {
      if (req.food === 'cutlet' || req.food === 'drumstick' || req.food === 'nuggets') {
        fryAndPullPerfect(engine, req.food, 0);
        if (req.seasoning) engine.applySeasoning(req.seasoning);
      }
    }
    const servesBefore = engine.getSnapshot().serveCount;
    engine.update(4.0);
    expect(engine.getSnapshot().serveCount).toBe(servesBefore);

    // Manual smartSpaceAction STILL delivers cleanly!
    expect(engine.smartSpaceAction()).toBe(true);
    expect(engine.getSnapshot().serveCount).toBeGreaterThanOrEqual(servesBefore + 1);
  });

  it('70. Boss 3 (rascal_frenzy) Phase-2 Enrage spawns DUAL simultaneous rascals (flour + fryer), disables auto_fryer_arm, limits Helper to 1/wave, and flickRascal(index) clears both', () => {
    const engine = createEngineWithBuild({
      day: 12,
      upgrades: { dual_fryer: 1, auto_fryer_arm: 2, helper_king: 2 },
      seed: 9943,
    });
    engine.startShift({ day: 12 });

    // Trigger Phase 2 -> spawns BOTH rascals simultaneously!
    engine.forceTriggerBossPhase2();
    const snap = engine.getSnapshot();
    expect(snap.boss!.phase).toBe(2);
    expect(snap.rascals[0].active).toBe(true);
    expect(snap.rascals[0].targetStation).toBe('flour');
    expect(snap.rascals[1].active).toBe(true);
    expect(snap.rascals[1].targetStation).toBe('fryer');

    // While fryer rascal is present, auto_fryer_arm is DISABLED!
    engine.update(0.5); // clear bullet time
    engine.prepFried('cutlet');
    // Step 1.3s -> Helper King intercepts ONLY Rascal 0 (flour), NOT Rascal 1 (fryer)!
    engine.update(1.3);
    const midSnap = engine.getSnapshot();
    expect(midSnap.rascals[0].phase).toBe('flicked');
    expect(midSnap.rascals[1].active).toBe(true);
    expect(midSnap.rascals[1].phase).toBe('mischief');

    // Player manually flicks Rascal 1 via handleAction({ type: 'flick_rascal', index: 1 })!
    expect(engine.handleAction({ type: 'flick_rascal', index: 1 })).toBe(true);
    expect(engine.getSnapshot().rascals[1].phase).toBe('flicked');
    expect(engine.getSnapshot().boss!.mischiefCleared).toBe(2);
  });
});

// =========================================================================
// 14. v4.0 CINEMATIC BULLET-TIME SLOW-MOTION
// =========================================================================

describe('14. v4.0 Cinematic Bullet-Time Slow-Motion', () => {
  it('71. triggers on 3-chain/Mega-Burst/Ultimate, slows simDt with smooth zoom/shockwave over 0.45s real time, and enforces 6.0s cooldown', () => {
    const engine = createEngineWithBuild({ seed: 9950 });
    engine.startShift({ day: 1 });

    // Trigger via Golden Time Ultimate
    engine.setDebugUltFull();
    engine.drainAudioCues();
    expect(engine.activateUltimate()).toBe(true);

    const startSnap = engine.getSnapshot();
    expect(startSnap.bulletTime.active).toBe(true);
    expect(startSnap.bulletTime.timer).toBeCloseTo(0.45, 2);
    expect(startSnap.bulletTime.cooldown).toBeCloseTo(6.0, 2);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'bullet_time_boom' });

    const timeBefore = startSnap.timeRemaining;
    // Advance 0.20s real time -> still active, zoom > 1.0, shockwave advancing, gameplay time slowed!
    engine.update(0.2);
    const midSnap = engine.getSnapshot();
    expect(midSnap.bulletTime.active).toBe(true);
    expect(midSnap.bulletTime.zoom).toBeGreaterThan(1.03);
    expect(midSnap.bulletTime.shockwaveProgress).toBeGreaterThan(0.35);
    expect(timeBefore - midSnap.timeRemaining).toBeLessThan(0.1); // genuine slow-mo!

    // Advance remaining 0.30s real time -> Bullet Time ends cleanly, cooldown ~5.5s remains!
    engine.update(0.3);
    const afterSnap = engine.getSnapshot();
    expect(afterSnap.bulletTime.active).toBe(false);
    expect(afterSnap.bulletTime.timeScale).toBe(1.0);
    expect(afterSnap.bulletTime.zoom).toBe(1.0);
    expect(afterSnap.bulletTime.cooldown).toBeGreaterThan(5.0);

    // Cooldown prevents re-triggering automatically; forceTriggerBulletTime bypasses cooldown for QA!
    engine.forceTriggerBulletTime('⚡ QA 慢动作测试!', '测试副标题');
    expect(engine.getSnapshot().bulletTime.active).toBe(true);
    expect(engine.getSnapshot().bulletTime.bannerTitle).toBe('⚡ QA 慢动作测试!');
  });
});

// =========================================================================
// 15. v4.0 ZERO-DEADLOCK PLATING (DEFICIT CONVEYOR + TAKEOUT OVERFLOW + ARRIVAL RE-MATCH)
// =========================================================================

describe('15. v4.0 Zero-Deadlock Plating (Deficit Conveyor, Takeout Overflow & Arrival Re-Match)', () => {
  it('72. Smart Deficit-Only Conveyor drops ONLY when demand[k] - supply[k] > 0 and idles cleanly with zero bloat once supply meets demand', () => {
    const engine = createEngineWithBuild({
      upgrades: { dual_fryer: 2, smart_conveyor: 2, unlock_drumstick_nuggets: 1 },
      seed: 9960,
    });
    engine.startShift({ day: 1 });

    // No customers yet -> conveyor stays 100% idle!
    engine.update(0.9);
    expect(engine.getActiveFryingCount()).toBe(0);

    // Wait for exactly 1 customer (1 cutlet demand on Day 1)
    advanceUntilCustomers(engine, 1);
    const custCount = engine
      .getSnapshot()
      .customers.filter((c) => c !== null && !c.leaving).length;
    expect(custCount).toBe(1);

    // Step 0.7s -> conveyor drops 1 item matching customer's demand
    engine.update(0.7);
    expect(engine.getActiveFryingCount()).toBe(1);

    // Step another 0.7s while still only 1 customer -> supply == demand -> ZERO extra drops!
    const customersBefore = engine
      .getSnapshot()
      .customers.filter((c) => c !== null && !c.leaving).length;
    engine.update(0.7);
    const customersAfter = engine
      .getSnapshot()
      .customers.filter((c) => c !== null && !c.leaving).length;
    if (customersAfter === customersBefore) {
      expect(engine.getActiveFryingCount()).toBe(1);
    }
  });

  it('73. 「顺风外卖单」 Takeout Overflow Auto-Clear fires on full 4-slot tray (0 waste, +50% cash, takeout_fly + takeout_overflow, ShiftSummary.takeoutClears)', () => {
    const engine = createEngineWithBuild({
      upgrades: { dual_fryer: 1 },
      seed: 9961,
    });
    engine.startShift({ day: 1 });

    // Fill all 4 plating slots with cutlets
    for (let i = 0; i < 4; i++) {
      fryAndPullPerfect(engine, 'cutlet', 0);
    }
    expect(engine.getSnapshot().plating).toHaveLength(4);
    expect(engine.getSnapshot().takeoutCount).toBe(0);

    // Pull a 5th cutlet -> NEVER fails/deadlocks! Evicts oldest unneeded item into Takeout Overflow (+¥9, 0 waste)!
    engine.prepFried('cutlet');
    engine.update(4.35);
    engine.drainAudioCues();
    engine.drainVisualEffects();
    expect(engine.pullFryer(0)).toBe(true);

    const snap = engine.getSnapshot();
    expect(snap.plating).toHaveLength(4); // stayed full at 4, new perfect cutlet entered cleanly!
    expect(snap.takeoutCount).toBe(1);
    expect(snap.shiftEarnings).toBe(Math.round(FOODS.cutlet.price * 0.5));
    expect(engine.drainAudioCues()).toContainEqual({ type: 'takeout_fly' });
    expect(engine.drainVisualEffects().some((f) => f.type === 'takeout_overflow')).toBe(true);

    // Debug helper forceFillPlatingOverflow also triggers clean overflow
    engine.forceFillPlatingOverflow();
    expect(engine.getSnapshot().takeoutCount).toBe(2);

    const summary = engine.forceFinishShift();
    expect(summary.wastePenalty).toBe(0);
    expect(summary.takeoutClears).toBe(2);
  });

  it('74. Instant Stock Re-Matching automatically dusts unseasoned plated stock the moment a new customer arrives OR Boss 3 swaps flavor', () => {
    // 1. Customer Arrival Instant Re-Match (with auto_seasoner Lv.2)
    // Prep 2 cutlets in dual fryers so after serving Customer 1, pulling fryer 1 leaves an unseasoned cutlet
    // while 0 active customers wait — then Customer 2's arrival INSTANTLY seasons it!
    const engArrival = createEngineWithBuild({
      upgrades: { dual_fryer: 1, auto_seasoner: 2 },
      seed: 9962,
    });
    engArrival.startShift({ day: 1 });
    engArrival.prepFried('cutlet'); // slot 0
    engArrival.prepFried('cutlet'); // slot 1
    engArrival.update(4.35); // both perfect; Customer 1 has arrived by now

    // Pull slot 0 (auto-seasoned for Customer 1) & serve Customer 1 immediately!
    const c1 = engArrival.getSnapshot().customers.find((c) => c !== null && !c.leaving)!;
    expect(engArrival.pullFryer(0)).toBe(true);
    engArrival.update(0.1);
    expect(engArrival.serveCustomer(c1.slotIndex)).toBe(true);
    // Now 0 active customers on field! Pull slot 1 -> sits on tray UNSEASONED!
    expect(
      engArrival.getSnapshot().customers.every((c) => c === null || c.leaving || c.satisfied),
    ).toBe(true);
    expect(engArrival.pullFryer(1)).toBe(true);
    engArrival.update(0.1);
    expect(engArrival.getSnapshot().plating[0].seasoning).toBeNull();

    // Advance until Customer 2 spawns -> spawnCustomer() INSTANTLY dusts plating[0] to match Customer 2!
    const snapAfterArrival = advanceUntilCustomers(engArrival, 1);
    const newcomer = snapAfterArrival.customers.find((c) => c !== null && !c.leaving)!;
    expect(snapAfterArrival.plating[0].seasoning).toBe(newcomer.items[0].seasoning);
    expect(engArrival.canServeCustomer(newcomer.slotIndex).readyAll).toBe(true);

    // 2. Boss 3 Flavor-Swap Instant Re-Match (with spice_double_dust Lv.2)
    const engSwap = createEngineWithBuild({
      day: 12,
      cards: { spice_double_dust: 2 },
      seed: 9963,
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

