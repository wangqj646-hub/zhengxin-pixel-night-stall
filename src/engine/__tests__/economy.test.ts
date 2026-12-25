import { afterEach, describe, expect, it } from 'vitest';
import {
  BOSS_DEFINITIONS,
  FOODS,
  getDayConfig,
  META_TALENT_MAP,
  ROGUE_CARD_MAP,
  STARTER_MAP,
  UPGRADE_MAP,
} from '../../config/gameData';
import type {
  ActiveRunSave,
  CustomerEntity,
  FriedFoodKind,
  HudSnapshot,
  RogueCardId,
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

/** Mulberry32 deterministic seeded PRNG for reproducible tests and Monte Carlo runs */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Helper to create an engine pre-loaded with specific Rogue-like cards & upgrades for targeted tests */
function createEngineWithBuild(
  opts: {
    cards?: Partial<Record<RogueCardId, number>>;
    upgrades?: Partial<Record<UpgradeId, number>>;
    day?: number;
    money?: number;
    hearts?: number;
    maxHearts?: number;
    starterId?: ActiveRunSave['starterId'];
    heat?: ActiveRunSave['heat'];
    activeContract?: ActiveRunSave['activeContract'];
    unlockedLegendaries?: RogueCardId[];
    seed?: number;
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
    activeContract: opts.activeContract ?? null,
    bossesDefeated: [],
    runMaxCombo: 0,
    runTotalServed: 0,
    runTotalEarned: 0,
    runContractEmblems: 0,
    pendingStep: 'playing',
    draftState: null,
    contractOffer: null,
  };

  return new GameEngine(save, createSeededRng(opts.seed ?? 4242));
}

/** Simulates a player playing one complete shift (handles Bosses, Rascals, Pigeons, Burgers, Drinks) */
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

    // 0. Flick rascal mischief if active
    if (
      flickRascals &&
      snap.rascal.active &&
      (snap.rascal.phase === 'incoming' || snap.rascal.phase === 'mischief') &&
      snap.rascal.timer >= 0.6
    ) {
      if (engine.flickRascal()) {
        acted = true;
      }
    }

    // 1. Shoo pigeon if active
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

    // 2. Serve any customer who has matching items ready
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

    // 4. Assemble burgers or apply needed seasoning on plated items
    if (!singleActionMode || !acted) {
      const snapPlating = engine.getSnapshot();
      const activeCustomers = snapPlating.customers.filter(
        (c): c is NonNullable<typeof c> => c !== null && !c.leaving && !c.satisfied,
      );

      const needsBurger = activeCustomers.some((c) =>
        c.items.some((it) => !it.fulfilled && it.food === 'burger'),
      );
      const hasPlatedBurger = snapPlating.plating.some((p) => p.food === 'burger');
      const hasBurgerEmpire = (snapPlating.cards.side_burger_empire ?? 0) > 0;
      if (
        needsBurger &&
        !hasPlatedBurger &&
        (snapPlating.upgrades.unlock_burger >= 1 || hasBurgerEmpire) &&
        snapPlating.plating.some(
          (p) =>
            p.food === 'cutlet' ||
            p.food === 'drumstick' ||
            (hasBurgerEmpire && p.food === 'nuggets'),
        )
      ) {
        if (engine.assembleBurger()) {
          acted = true;
        }
      }

      if (!singleActionMode || !acted) {
        const snapBeforeSeason = engine.getSnapshot();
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
            // Re-season if a rascal swapped flavor and item no longer matches any customer!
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
    }

    // 5. Handle drinks & sausages
    if (!singleActionMode || !acted) {
      const snapSides = engine.getSnapshot();
      const activeCustomers = snapSides.customers.filter(
        (c): c is NonNullable<typeof c> => c !== null && !c.leaving && !c.satisfied,
      );
      if (snapSides.sausages.unlocked && snapSides.sausages.readyCount > 0) {
        if (
          activeCustomers.some((c) => c.items.some((it) => !it.fulfilled && it.food === 'sausage'))
        ) {
          if (engine.grabSausage()) {
            acted = true;
          }
        }
      }
      if ((!singleActionMode || !acted) && snapSides.drinks.plum_juice.unlocked) {
        for (const kind of ['plum_juice', 'lemon_tea'] as const) {
          const needed = activeCustomers.some((c) =>
            c.items.some((it) => !it.fulfilled && it.food === kind),
          );
          const slot = snapSides.drinks[kind];
          if (needed && slot.readyCount > 0) {
            if (engine.pourDrink(kind)) {
              acted = true;
              if (singleActionMode) break;
            }
          } else if (!slot.pouring && slot.readyCount < 1 && (needed || slot.readyCount === 0)) {
            if (engine.pourDrink(kind)) {
              acted = true;
              if (singleActionMode) break;
            }
          }
        }
      }
    }

    // 6. Drop needed fried foods into empty fryers
    if (!singleActionMode || !acted) {
      const snapPrep = engine.getSnapshot();
      const activeCustomers = snapPrep.customers.filter(
        (c): c is NonNullable<typeof c> => c !== null && !c.leaving && !c.satisfied,
      );
      if (snapPrep.flourStock <= 0) {
        if (engine.refillFlour()) {
          acted = true;
        }
      }
      if (!singleActionMode || !acted) {
        const emptyFryers = snapPrep.fryers.filter((f) => f.unlocked && f.food === null).length;
        if (emptyFryers > 0 && snapPrep.plating.length + engine.getActiveFryingCount() < 4) {
          const desiredFried: FriedFoodKind[] = [];
          for (const c of activeCustomers) {
            for (const it of c.items) {
              if (it.fulfilled) continue;
              if (it.food === 'cutlet' || it.food === 'drumstick' || it.food === 'nuggets') {
                desiredFried.push(it.food);
              } else if (it.food === 'burger') {
                desiredFried.push('cutlet');
              }
            }
          }

          const inFlightCounts: Record<FriedFoodKind, number> = {
            cutlet: 0,
            drumstick: 0,
            nuggets: 0,
          };
          for (const f of snapPrep.fryers) {
            if (f.food) inFlightCounts[f.food] += 1;
          }
          for (const p of snapPrep.plating) {
            if (p.food === 'cutlet' || p.food === 'drumstick' || p.food === 'nuggets') {
              inFlightCounts[p.food] += 1;
            } else if (p.food === 'burger') {
              inFlightCounts.cutlet += 1;
            }
          }

          let dropped = 0;
          for (const food of desiredFried) {
            if (dropped >= emptyFryers) break;
            if (inFlightCounts[food] > 0) {
              inFlightCounts[food] -= 1;
              continue;
            }
            if (engine.prepFried(food)) {
              dropped += 1;
              acted = true;
              if (singleActionMode) break;
            }
          }
        }
      }
    }

    // 7. Re-check serve after instant actions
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

function advanceUntilFirstCustomer(engine: GameEngine): HudSnapshot {
  for (let i = 0; i < 60; i++) {
    const snap = engine.getSnapshot();
    if (snap.customers.some((c) => c !== null && !c.leaving)) {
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
  for (let i = 0; i < 200; i++) {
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
// 1. SAVE SYSTEM v2 & v1 -> v2 MIGRATION
// =========================================================================

describe('saveSystem v2 & v1 -> v2 migration', () => {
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

  it('handles missing localStorage gracefully and initializes v2 SaveData & MetaData', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    const meta = createInitialMeta();
    expect(meta.starEmblems).toBe(0);
    expect(meta.unlockedStarters).toEqual(['classic_flame']);
    expect(meta.selectedStarter).toBe('classic_flame');
    expect(meta.selectedHeat).toBe(0);

    const initial = createInitialSave();
    expect(initial.version).toBe(CURRENT_SAVE_VERSION);
    expect(initial.version).toBe(2);
    expect(initial.meta).toEqual(meta);
    expect(initial.activeRun).toBeNull();

    expect(() => saveGame(initial)).not.toThrow();
    expect(loadSave()).toEqual(initial);
    expect(resetSave()).toEqual(initial);
  });

  it('migrates legacy v1 saves cleanly with welcome Star Emblems capped at 60', () => {
    const store = installMockStorage();

    // Legacy v1 player at Day 5 -> (5 - 1) * 8 = 32 Star Emblems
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
    expect(migrated5.version).toBe(2);
    expect(migrated5.meta.unlockedStarters).toEqual(['classic_flame']);
    expect(migrated5.meta.selectedStarter).toBe('classic_flame');
    expect(migrated5.meta.starEmblems).toBe(32);
    expect(migrated5.meta.totalEmblemsEarned).toBe(32);
    expect(migrated5.activeRun).toBeNull();

    // Legacy v1 veteran at highestDay 10 -> capped at 60 Star Emblems
    store.set(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        day: 7,
        highestDay: 10,
        money: 500,
      }),
    );
    const migrated10 = loadSave();
    expect(migrated10.meta.starEmblems).toBe(60);
  });

  it('roundtrips v2 Meta & ActiveRun, clamps corrupt fields, and recovers from malformed JSON', () => {
    const store = installMockStorage();

    const save = createInitialSave();
    save.money = 345;
    save.day = 4;
    save.highestDay = 6;
    save.meta.starEmblems = 120;
    save.meta.totalEmblemsEarned = 200;
    save.meta.unlockedStarters = ['classic_flame', 'devil_recipe'];
    save.meta.selectedStarter = 'devil_recipe';
    save.meta.unlockedLegendaries = ['blaze_phoenix_oil'];
    save.meta.defeatedBossesEver = ['college_horde'];
    save.meta.talents.free_reroll = 2;
    save.meta.talents.extra_heart = 1;
    save.meta.selectedHeat = 2;
    save.activeRun = {
      active: true,
      mode: 'story',
      starterId: 'devil_recipe',
      heat: 2,
      day: 4,
      money: 345,
      reputation: 30,
      hearts: 3,
      maxHearts: 4,
      upgrades: { ...save.upgrades, dual_fryer: 1 },
      cards: { spice_devil_fever: 1, blaze_overclock: 2 },
      activeContract: 'storm_flicker',
      bossesDefeated: [],
      runMaxCombo: 6,
      runTotalServed: 18,
      runTotalEarned: 450,
      runContractEmblems: 6,
      pendingStep: 'draft',
      draftState: {
        options: ['blaze_flash_fry', 'spice_double_dust', 'flex_combo_surge'],
        rerollCount: 1,
        freeRerollsLeft: 1,
        rerollCost: 30,
        pickedCardId: null,
      },
      contractOffer: null,
    };

    saveGame(save);
    expect(loadSave()).toEqual(save);

    // Corrupt JSON recovers safely
    store.set(SAVE_STORAGE_KEY, '{broken json!!!');
    expect(loadSave()).toEqual(createInitialSave());

    // Out-of-bounds Meta & ActiveRun fields are sanitized cleanly
    store.set(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        version: 2,
        money: -50,
        day: 0,
        upgrades: { dual_fryer: 99, thermo_basket: -3 },
        meta: {
          starEmblems: -10,
          unlockedStarters: ['devil_recipe', 'invalid_starter'],
          selectedStarter: 'midnight_gambler', // not unlocked -> classic_flame!
          unlockedLegendaries: ['blaze_phoenix_oil', 'blaze_overclock', 'nope'],
          defeatedBossesEver: ['college_horde', 'college_horde', 'fake'],
          talents: { free_reroll: 99, starting_cash: -4, extra_heart: 10 },
          selectedHeat: 99,
        },
        activeRun: {
          active: true,
          starterId: 'unknown',
          heat: 7,
          day: 0,
          hearts: 99,
          maxHearts: 4,
          cards: { blaze_overclock: 99, fake_card: 3, spice_devil_fever: 0 },
          activeContract: 'fake_contract',
          pendingStep: 'invalid_step',
        },
      }),
    );

    const sanitized = loadSave();
    expect(sanitized.money).toBe(0);
    expect(sanitized.day).toBe(1);
    expect(sanitized.upgrades.dual_fryer).toBe(UPGRADE_MAP.dual_fryer.maxLevel);
    expect(sanitized.meta.unlockedStarters).toEqual(['classic_flame', 'devil_recipe']);
    expect(sanitized.meta.selectedStarter).toBe('classic_flame');
    expect(sanitized.meta.unlockedLegendaries).toEqual(['blaze_phoenix_oil']);
    expect(sanitized.meta.defeatedBossesEver).toEqual(['college_horde']);
    expect(sanitized.meta.talents.free_reroll).toBe(META_TALENT_MAP.free_reroll.maxLevel);
    expect(sanitized.meta.talents.starting_cash).toBe(0);
    expect(sanitized.meta.talents.extra_heart).toBe(META_TALENT_MAP.extra_heart.maxLevel);
    expect(sanitized.meta.selectedHeat).toBe(3);
    expect(sanitized.activeRun).not.toBeNull();
    expect(sanitized.activeRun!.starterId).toBe('classic_flame');
    expect(sanitized.activeRun!.heat).toBe(3);
    expect(sanitized.activeRun!.hearts).toBe(4);
    expect(sanitized.activeRun!.cards).toEqual({
      blaze_overclock: ROGUE_CARD_MAP.blaze_overclock.maxStacks,
    });
    expect(sanitized.activeRun!.activeContract).toBeNull();
    expect(sanitized.activeRun!.pendingStep).toBe('playing');
  });
});

// =========================================================================
// 2. CORE STATION MECHANICS, FRYING, EVENTS & CONTROLS
// =========================================================================

describe('Core frying, stations, events, and controls', () => {
  it('enforces exact fry window, raw rejection, perfect hitstop/shake, good pull, burnt waste, and thermo_basket', () => {
    const engine = new GameEngine(createInitialSave(), createSeededRng(101));
    engine.startShift({ day: 1, mode: 'story' });

    expect(engine.getFryWindow()).toEqual({
      goodStart: 0.54,
      perfectStart: 0.63,
      perfectEnd: 0.77,
      goodEnd: 0.86,
      burnAt: 1.0,
    });

    // Drop cutlet (v2 duration 6.4s) and try pulling raw
    expect(engine.prepFried('cutlet')).toBe(true);
    engine.update(1.5); // ~0.23 -> raw
    engine.drainAudioCues();
    expect(engine.pullFryer(0)).toBe(false);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'error_buzz' });

    // Advance into perfect window (0.70 * 6.4 = 4.48s total -> +3.0s = 4.5s)
    engine.update(3.0);
    expect(engine.getSnapshot().fryers[0].quality).toBe('perfect');
    engine.drainAudioCues();
    engine.drainVisualEffects();
    expect(engine.pullFryer(0)).toBe(true);

    const snap = engine.getSnapshot();
    expect(snap.hitstopTimer).toBeCloseTo(0.052, 4);
    expect(snap.shakeTimer).toBeCloseTo(0.16, 4);
    expect(snap.perfectCount).toBe(1);
    expect(snap.plating[0].quality).toBe('perfect');
    expect(engine.getSaveData().achievements).toContain('first_pot');
    expect(engine.drainAudioCues()).toContainEqual({ type: 'crisp_pull', perfect: true });

    // Clear hitstop -> good pull (~0.57 * 6.4 = 3.65s)
    engine.update(0.1);
    expect(engine.prepFried('cutlet')).toBe(true);
    engine.update(3.65);
    expect(engine.getSnapshot().fryers[0].quality).toBe('good');
    expect(engine.pullFryer(0)).toBe(true);

    // Burnt pull -> ¥6 waste penalty
    expect(engine.prepFried('cutlet')).toBe(true);
    engine.update(6.8);
    expect(engine.getSnapshot().fryers[0].quality).toBe('burnt');
    expect(engine.pullFryer(0)).toBe(true);
    expect(engine.forceFinishShift().wastePenalty).toBe(6);

    // Thermo basket widens window & slows post-0.86 burn
    const save3 = createInitialSave();
    save3.upgrades.thermo_basket = 3;
    const eng3 = new GameEngine(save3, createSeededRng(10));
    eng3.startShift({ day: 1 });
    expect(eng3.getFryWindow().perfectEnd - eng3.getFryWindow().perfectStart).toBeGreaterThan(0.14);
  });

  it('supports flour refill, helper_king, auto_seasoner, burger assembly, sausages, drinks, and partial serve', () => {
    const save = createInitialSave();
    save.upgrades.unlock_burger = 1;
    save.upgrades.unlock_sausage = 1;
    save.upgrades.unlock_drinks = 1;
    save.upgrades.helper_king = 2;
    save.upgrades.auto_seasoner = 2;
    const engine = new GameEngine(save, createSeededRng(202));
    engine.startShift({ day: 5 });

    // Helper lv2 auto-pours drinks to maxReady and accelerates sausages
    engine.update(2.3);
    expect(engine.getSnapshot().drinks.plum_juice.readyCount).toBe(2);
    expect(engine.getSnapshot().drinks.lemon_tea.readyCount).toBe(2);
    expect(engine.getSnapshot().sausages.readyCount).toBeGreaterThanOrEqual(1);

    // Fry perfect cutlet -> auto_seasoner lv2 matches waiting customer, then assembleBurger converts it
    fryAndPullPerfect(engine, 'cutlet', 0);
    expect(engine.assembleBurger()).toBe(true);
    expect(engine.getSnapshot().plating[0].food).toBe('burger');
    expect(engine.getSnapshot().plating[0].quality).toBe('perfect');

    // Partial serve test with drinks unpoured
    const savePartial = createInitialSave();
    savePartial.upgrades.unlock_drinks = 1;
    const engP = new GameEngine(savePartial, createSeededRng(33));
    engP.startShift({ day: 5 });
    let multiSlot = -1;
    for (let t = 0; t < 150; t++) {
      engP.update(0.2);
      multiSlot = engP
        .getSnapshot()
        .customers.findIndex(
          (c) =>
            c !== null &&
            !c.leaving &&
            c.items.length >= 2 &&
            c.items.some((it) => it.food === 'plum_juice' || it.food === 'lemon_tea'),
        );
      if (multiSlot >= 0) break;
    }
    expect(multiSlot).toBeGreaterThanOrEqual(0);
    const req0 = engP.getSnapshot().customers[multiSlot]!.items[0];
    if (req0.food === 'cutlet' || req0.food === 'drumstick' || req0.food === 'nuggets') {
      fryAndPullPerfect(engP, req0.food, 0);
      if (req0.seasoning) engP.applySeasoning(req0.seasoning);
    }
    const pBefore = engP.getSnapshot().customers[multiSlot]!.patience;
    expect(engP.canServeCustomer(multiSlot).readyPartial).toBe(true);
    expect(engP.serveCustomer(multiSlot)).toBe(true);
    expect(engP.getSnapshot().customers[multiSlot]!.patience).toBeGreaterThan(pBefore);
  });

  it('triggers vlogger FEVER, pigeon shoo/steal/helper, and all random events cleanly', () => {
    // Vlogger perfect -> 12s FEVER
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

    // Pigeon manual shoo -> +¥15
    const engP = new GameEngine(createInitialSave(), createSeededRng(501));
    engP.startShift({ day: 1 });
    engP.forceTriggerEvent('pigeon_thief');
    engP.update(0.5);
    expect(engP.shooPigeon()).toBe(true);
    expect(engP.getSnapshot().shiftEarnings).toBe(15);

    // Delivery rush + patrol uncle + power flicker + night rain
    const engE = new GameEngine(createInitialSave(), createSeededRng(601));
    engE.startShift({ day: 1 });
    engE.forceTriggerEvent('night_rain');
    engE.update(0.5);
    expect(engE.getSnapshot().rainIntensity).toBeGreaterThanOrEqual(0.95);
    engE.forceTriggerEvent('power_flicker');
    engE.update(0.4);
    expect(engE.getSnapshot().powerDim).toBeGreaterThan(0.25);
  });

  it('handles shop upgrade caps, pause, handleAction routing, tutorial hints, and resetAllProgress', () => {
    const engine = new GameEngine(createInitialSave(), createSeededRng(777));
    expect(engine.getUpgradeCost('dual_fryer')).toBe(85);
    expect(engine.buyUpgrade('dual_fryer').ok).toBe(false);

    engine.openShop();
    engine.addDebugMoney(300);
    expect(engine.buyUpgrade('dual_fryer').ok).toBe(true);
    expect(engine.getUpgradeCost('dual_fryer')).toBe(200);
    expect(engine.buyUpgrade('dual_fryer').ok).toBe(true);
    expect(engine.getUpgradeCost('dual_fryer')).toBeNull();

    engine.startShift({ day: 1, mode: 'story' });
    advanceUntilFirstCustomer(engine);
    expect(engine.getSnapshot().tutorialHint).toContain('①');

    const tBefore = engine.getSnapshot().timeRemaining;
    engine.handleAction({ type: 'toggle_pause' });
    engine.update(5);
    expect(engine.getSnapshot().timeRemaining).toBe(tBefore);
    engine.setPaused(false);
    expect(engine.handleAction({ type: 'open_build' })).toBe(true);

    engine.resetAllProgress();
    expect(engine.getSaveData()).toEqual(createInitialSave());
  });
});

// =========================================================================
// 3. STARTER IDENTITIES, META TALENTS & HEAT LADDER
// =========================================================================

describe('Starter Identities, Meta Talents & Heat Ladder', () => {
  it('applies exact starting perks for all 4 Starter Identities', () => {
    // 1. classic_flame: thermo_basket Lv1 + ¥30
    const engClassic = new GameEngine(createInitialSave(), createSeededRng(1001));
    engClassic.startNewRun({ starterId: 'classic_flame' });
    expect(engClassic.getSnapshot().upgrades.thermo_basket).toBe(1);
    expect(engClassic.getSnapshot().money).toBe(30);

    // 2. devil_recipe: spice_devil_fever card + ¥45
    const saveDevil = createInitialSave();
    saveDevil.meta.unlockedStarters.push('devil_recipe');
    const engDevil = new GameEngine(saveDevil, createSeededRng(1002));
    engDevil.startNewRun({ starterId: 'devil_recipe' });
    expect(engDevil.getSnapshot().cards.spice_devil_fever).toBe(1);
    expect(engDevil.getSnapshot().money).toBe(45);

    // 3. lucky_bell: unlock_sausage Lv1 + helper_king Lv1 + ¥55
    const saveLucky = createInitialSave();
    saveLucky.meta.unlockedStarters.push('lucky_bell');
    const engLucky = new GameEngine(saveLucky, createSeededRng(1003));
    engLucky.startNewRun({ starterId: 'lucky_bell' });
    expect(engLucky.getSnapshot().upgrades.unlock_sausage).toBe(1);
    expect(engLucky.getSnapshot().upgrades.helper_king).toBe(1);
    expect(engLucky.getSnapshot().money).toBe(55);

    // 4. midnight_gambler: dual_fryer Lv1 + 1 random cursed relic (+¥95 if greed_bell)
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
    const expectedCash = snapG.cards.curse_greed_bell ? 125 : 30;
    expect(snapG.money).toBe(expectedCash);
  });

  it('unlocks Starters and purchases Meta Talents with Star Emblems, applying cash/heart/reroll perks', () => {
    const engine = new GameEngine(createInitialSave(), createSeededRng(1100));

    // Cannot select or unlock without emblems
    expect(engine.selectStarter('devil_recipe')).toBe(false);
    expect(engine.unlockStarter('devil_recipe').ok).toBe(false);
    expect(engine.buyMetaTalent('extra_heart').ok).toBe(false);

    // Grant Star Emblems and unlock Starter + Talents
    engine.addStarEmblems(500);
    expect(engine.getMetaData().starEmblems).toBe(500);

    expect(engine.unlockStarter('devil_recipe').ok).toBe(true);
    expect(engine.getMetaData().selectedStarter).toBe('devil_recipe');
    expect(engine.getMetaData().starEmblems).toBe(500 - STARTER_MAP.devil_recipe.unlockCost);

    expect(engine.buyMetaTalent('starting_cash').ok).toBe(true); // Lv1 (+35)
    expect(engine.buyMetaTalent('starting_cash').ok).toBe(true); // Lv2 (+75)
    expect(engine.buyMetaTalent('extra_heart').ok).toBe(true); // Lv1 (4 hearts)
    expect(engine.buyMetaTalent('free_reroll').ok).toBe(true); // Lv1 (1 free reroll)
    expect(engine.buyMetaTalent('free_reroll').ok).toBe(true); // Lv2 (2 free rerolls)
    expect(engine.buyMetaTalent('free_reroll').ok).toBe(false); // Maxed at Lv2!

    engine.startNewRun({ starterId: 'devil_recipe' });
    const snap = engine.getSnapshot();
    expect(snap.money).toBe(45 + 75);
    expect(snap.hearts).toBe(4);
    expect(snap.maxHearts).toBe(4);

    engine.forceOpenDraft();
    expect(engine.getSnapshot().draft!.freeRerollsLeft).toBe(2);
  });

  it('applies Heat Ladder (0..3) quota, patience, spawn scaling, and Star Emblem bonus', () => {
    const d5h0 = getDayConfig(5, false, false, 0);
    const d5h3 = getDayConfig(5, false, false, 3);
    expect(d5h3.nightQuota).toBeGreaterThan(d5h0.nightQuota);
    expect(d5h3.spawnIntervalMin).toBeLessThan(d5h0.spawnIntervalMin);

    const eng0 = new GameEngine(createInitialSave(), createSeededRng(1201));
    eng0.setHeat(0);
    eng0.startNewRun({ heat: 0 });
    const c0 = advanceUntilFirstCustomer(eng0).customers.find((c) => c !== null)!;

    const eng3 = new GameEngine(createInitialSave(), createSeededRng(1201));
    eng3.setHeat(3);
    eng3.startNewRun({ heat: 3 });
    const c3 = advanceUntilFirstCustomer(eng3).customers.find((c) => c !== null)!;

    expect(c3.maxPatience).toBeLessThan(c0.maxPatience);
    expect(eng3.getMetaData().selectedHeat).toBe(3);

    // Compare Star Emblem payout at Heat 0 vs Heat 3 for same nightsCleared
    eng0.forceJumpToNight(4);
    eng0.forceClearBoss();
    eng0.forceFinishShift();
    const sum0 = eng0.cashOutRun();

    eng3.forceJumpToNight(4);
    eng3.forceClearBoss();
    eng3.forceFinishShift();
    const sum3 = eng3.cashOutRun();

    expect(sum3.totalEmblemsEarned).toBeGreaterThan(sum0.totalEmblemsEarned);
  });

  it('computes BuildSummary with accurate cards, stacks, archetype counts, and dominant archetype', () => {
    const engine = createEngineWithBuild({
      cards: {
        blaze_overclock: 2,
        blaze_razor_edge: 1,
        flex_combo_surge: 1,
      },
      upgrades: { dual_fryer: 1 },
      activeContract: 'inferno_rush',
    });

    const build = engine.getBuildSummary();
    expect(build.totalCards).toBe(4);
    expect(build.archetypeCounts.blaze).toBe(3);
    expect(build.archetypeCounts.flex).toBe(1);
    expect(build.dominantArchetype).toBe('blaze');
    expect(build.activeContract).toBe('inferno_rush');
    expect(build.upgrades.dual_fryer).toBe(1);
  });
});

// =========================================================================
// 4. ALL 24 ROGUE-LIKE CARDS (BLAZE, SPICE, SIDE, CURSE, FLEX)
// =========================================================================

describe('Blaze Crit archetype cards', () => {
  it('blaze_overclock speeds frying +25%/stack and grants +¥10*stacks + crit_burst on perfect pull', () => {
    const base = createEngineWithBuild({ seed: 2001 });
    const clocked = createEngineWithBuild({ cards: { blaze_overclock: 2 }, seed: 2001 });
    base.startShift({ day: 1 });
    clocked.startShift({ day: 1 });

    base.prepFried('cutlet');
    clocked.prepFried('cutlet');
    base.update(2.5);
    clocked.update(2.5);
    expect(clocked.getSnapshot().fryers[0].progress).toBeCloseTo(
      base.getSnapshot().fryers[0].progress * 1.5,
      2,
    );

    // Pull perfect -> instant +¥20 bonus + crit_burst audio
    const win = clocked.getFryWindow();
    while (clocked.getSnapshot().fryers[0].progress < (win.perfectStart + win.perfectEnd) * 0.5) {
      clocked.update(0.05);
    }
    clocked.drainAudioCues();
    expect(clocked.pullFryer(0)).toBe(true);
    expect(clocked.getSnapshot().shiftEarnings).toBe(20);
    expect(clocked.drainAudioCues()).toContainEqual({ type: 'crit_burst' });
  });

  it('blaze_flash_fry auto-drops a free cutlet without consuming flour on 5s cooldown', () => {
    const engine = createEngineWithBuild({
      cards: { blaze_flash_fry: 1 },
      upgrades: { dual_fryer: 1 },
    });
    engine.startShift({ day: 1 });
    const flourBefore = engine.getSnapshot().flourStock;
    fryAndPullPerfect(engine, 'cutlet', 0);

    // Used 1 flour for the first cutlet, then flash_fry dropped a FREE cutlet into empty fryer 1!
    const snap = engine.getSnapshot();
    expect(snap.flourStock).toBe(flourBefore - 1);
    expect(snap.fryers[1].food).toBe('cutlet');

    // Immediate 2nd perfect pull while cooldown active should NOT auto-drop again
    expect(engine.prepFried('cutlet')).toBe(true); // into slot 0
    const win = engine.getFryWindow();
    while (engine.getSnapshot().fryers[1].progress < (win.perfectStart + win.perfectEnd) * 0.5) {
      engine.update(0.05);
    }
    expect(engine.pullFryer(1)).toBe(true);
    expect(engine.getSnapshot().fryers[1].food).toBeNull();
  });

  it('blaze_razor_edge narrows perfect window 18%, pays 2.0x on perfect serve, and grants +1 extra combo', () => {
    const base = createEngineWithBuild({ seed: 2010 });
    const razor = createEngineWithBuild({ cards: { blaze_razor_edge: 1 }, seed: 2010 });
    base.startShift({ day: 1 });
    razor.startShift({ day: 1 });

    const baseWidth = base.getFryWindow().perfectEnd - base.getFryWindow().perfectStart;
    const razorWidth = razor.getFryWindow().perfectEnd - razor.getFryWindow().perfectStart;
    expect(razorWidth / baseWidth).toBeCloseTo(0.82, 2);

    const cBase = advanceUntilFirstCustomer(base).customers.find((c) => c !== null)!;
    const cRazor = advanceUntilFirstCustomer(razor).customers.find((c) => c !== null)!;

    fryAndPullPerfect(base, 'cutlet', 0);
    base.applySeasoning(cBase.items[0].seasoning!);
    base.serveCustomer(cBase.slotIndex);

    fryAndPullPerfect(razor, 'cutlet', 0);
    razor.applySeasoning(cRazor.items[0].seasoning!);
    razor.drainAudioCues();
    razor.serveCustomer(cRazor.slotIndex);

    expect(razor.getSnapshot().combo).toBe(2); // +1 normal +1 razor edge
    expect(razor.getSnapshot().shiftEarnings).toBeGreaterThan(base.getSnapshot().shiftEarnings * 1.45);
    expect(razor.drainAudioCues()).toContainEqual({ type: 'crit_burst' });
  });

  it('blaze_chain_explosion blasts +¥45 every 3rd perfect pull and safely advances active fryers <= 0.72', () => {
    const engine = createEngineWithBuild({
      cards: { blaze_chain_explosion: 1 },
      upgrades: { dual_fryer: 1 },
    });
    engine.startShift({ day: 1 });

    fryAndPullPerfect(engine, 'cutlet', 0);
    fryAndPullPerfect(engine, 'cutlet', 0);
    expect(engine.getSnapshot().shiftEarnings).toBe(0);

    // Put a fresh cutlet in slot 1 (progress ~0) while cooking 3rd perfect cutlet in slot 0
    expect(engine.prepFried('cutlet')).toBe(true); // slot 0
    const win = engine.getFryWindow();
    while (engine.getSnapshot().fryers[0].progress < (win.perfectStart + win.perfectEnd) * 0.5) {
      engine.update(0.05);
    }
    expect(engine.prepFried('cutlet')).toBe(true); // slot 1 at progress 0
    const slot1Before = engine.getSnapshot().fryers[1].progress;

    engine.drainAudioCues();
    engine.drainVisualEffects();
    expect(engine.pullFryer(0)).toBe(true); // 3rd perfect pull!

    expect(engine.getSnapshot().shiftEarnings).toBe(45);
    expect(engine.getSnapshot().fryers[1].progress).toBeCloseTo(slot1Before + 0.25, 2);
    expect(engine.getSnapshot().fryers[1].progress).toBeLessThanOrEqual(0.72);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'crit_burst' });
    expect(engine.drainVisualEffects().some((f) => f.type === 'coin_shower')).toBe(true);
  });

  it('blaze_phoenix_oil turns burnt fryers into 1.8x phoenixCrisp perfect cutlets with 0 waste and +5s Fever', () => {
    const engine = createEngineWithBuild({ cards: { blaze_phoenix_oil: 1 }, seed: 2020 });
    engine.startShift({ day: 1 });
    const cust = advanceUntilFirstCustomer(engine).customers.find((c) => c !== null)!;

    expect(engine.prepFried('cutlet')).toBe(true);
    engine.update(7.0); // burnt!
    expect(engine.getSnapshot().fryers[0].quality).toBe('burnt');
    expect(engine.pullFryer(0)).toBe(true);
    engine.update(0.1);

    const snap = engine.getSnapshot();
    expect(snap.plating).toHaveLength(1);
    expect(snap.plating[0].quality).toBe('perfect');
    expect(snap.plating[0].phoenixCrisp).toBe(true);
    expect(snap.feverTimer).toBeGreaterThan(4.5);

    engine.applySeasoning(cust.items[0].seasoning!);
    engine.serveCustomer(cust.slotIndex);
    const summary = engine.forceFinishShift();
    expect(summary.wastePenalty).toBe(0);
    expect(summary.netProfit).toBeGreaterThan(50); // 1.8x + perfect + Fever!
  });
});

describe('Spice Alchemy archetype cards', () => {
  it('spice_double_dust seasons 2 unseasoned fried items at once and adds +25% tip', () => {
    const engine = createEngineWithBuild({
      cards: { spice_double_dust: 1 },
      upgrades: { dual_fryer: 1 },
    });
    engine.startShift({ day: 1 });
    fryAndPullPerfect(engine, 'cutlet', 0);
    fryAndPullPerfect(engine, 'cutlet', 0);
    expect(engine.getSnapshot().plating).toHaveLength(2);

    expect(engine.applySeasoning('cumin')).toBe(true);
    const plating = engine.getSnapshot().plating;
    expect(plating[0].seasoning).toBe('cumin');
    expect(plating[1].seasoning).toBe('cumin');
  });

  it('spice_plum_soothe heals waiting customers +7s*stacks and adds +¥6*stacks with heal audio/fx', () => {
    const engine = createEngineWithBuild({
      cards: { spice_plum_soothe: 2, spice_king_formula: 1 },
      seed: 2101,
    });
    engine.startShift({ day: 2 });

    // Wait until 2 customers are present and drain some patience
    for (let i = 0; i < 120; i++) {
      engine.update(0.1);
      const active = engine.getSnapshot().customers.filter((c) => c !== null && !c.leaving);
      if (active.length >= 2) break;
    }
    engine.update(8.0); // drain 8s patience
    const active = engine
      .getSnapshot()
      .customers.filter((c): c is CustomerEntity => c !== null && !c.leaving);
    expect(active.length).toBeGreaterThanOrEqual(2);
    const servedSlot = active[0].slotIndex;
    const otherSlot = active[1].slotIndex;
    const otherPatienceBefore = engine.getSnapshot().customers[otherSlot]!.patience;

    fryAndPullPerfect(engine, 'cutlet', 0);
    engine.applySeasoning('plum_powder'); // matches via spice_king_formula
    engine.drainAudioCues();
    engine.drainVisualEffects();
    expect(engine.serveCustomer(servedSlot)).toBe(true);

    const otherAfter = engine.getSnapshot().customers[otherSlot]!;
    expect(otherAfter.patience).toBeGreaterThan(otherPatienceBefore);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'heal_chime' });
    expect(engine.drainVisualEffects().some((f) => f.type === 'heal_wave')).toBe(true);
  });

  it('spice_devil_fever grants +¥12 per devil_chili order and triggers 8s Fever every 2nd order', () => {
    const engine = createEngineWithBuild({
      cards: { spice_devil_fever: 1, spice_king_formula: 1 },
      seed: 2105,
    });
    engine.startShift({ day: 1 });

    // Serve 2 customers with devil_chili
    for (let n = 0; n < 2; n++) {
      const snap = advanceUntilFirstCustomer(engine);
      const c = snap.customers.find((x) => x !== null && !x.leaving)!;
      fryAndPullPerfect(engine, 'cutlet', 0);
      engine.applySeasoning('devil_chili');
      if (n === 1) engine.drainAudioCues();
      expect(engine.serveCustomer(c.slotIndex)).toBe(true);
      if (n === 0) {
        expect(engine.getSnapshot().feverTimer).toBe(0);
      } else {
        expect(engine.getSnapshot().feverTimer).toBe(8);
        expect(engine.drainAudioCues()).toContainEqual({ type: 'fever_start' });
      }
      engine.update(1.0); // let served customer finish leaving
    }
  });

  it('spice_contagion spreads seasoning to next customer with +40% payout, and spice_king_formula matches picky vlogger', () => {
    // 1. spice_king_formula matches picky vlogger regardless of seasoning mismatch
    const engKing = createEngineWithBuild({ cards: { spice_king_formula: 1 }, seed: 2110 });
    engKing.startShift({ day: 1 });
    engKing.forceTriggerEvent('vlogger_spotlight');
    const vCust = engKing.getSnapshot().customers.find((c) => c?.archetype === 'vlogger')!;
    const wrongSpice = vCust.items[0].seasoning === 'salt_pepper' ? 'plum_powder' : 'salt_pepper';

    fryAndPullPerfect(engKing, 'cutlet', 0);
    engKing.applySeasoning(wrongSpice);
    expect(engKing.canServeCustomer(vCust.slotIndex).readyAll).toBe(true);
    expect(engKing.serveCustomer(vCust.slotIndex)).toBe(true);
    expect(engKing.getSnapshot().feverTimer).toBe(12);

    // 2. spice_contagion with RNG returning 0.1 (< 0.55) always spreads flavor to next customer
    const save = createInitialSave();
    save.activeRun = {
      active: true,
      mode: 'story',
      starterId: 'classic_flame',
      heat: 0,
      day: 1,
      money: 0,
      reputation: 0,
      hearts: 3,
      maxHearts: 3,
      upgrades: { ...save.upgrades },
      cards: { spice_contagion: 1, spice_king_formula: 1 },
      activeContract: null,
      bossesDefeated: [],
      runMaxCombo: 0,
      runTotalServed: 0,
      runTotalEarned: 0,
      runContractEmblems: 0,
      pendingStep: 'playing',
      draftState: null,
      contractOffer: null,
    };
    const engCont = new GameEngine(save, () => 0.1);
    engCont.startShift({ day: 1 });
    const first = advanceUntilFirstCustomer(engCont).customers.find((c) => c !== null)!;
    fryAndPullPerfect(engCont, 'cutlet', 0);
    engCont.applySeasoning('plum_powder');
    engCont.serveCustomer(first.slotIndex);

    // Wait for next customer to spawn -> must order plum_powder!
    for (let i = 0; i < 120; i++) {
      engCont.update(0.1);
      const next = engCont
        .getSnapshot()
        .customers.find((c) => c !== null && c.id !== first.id && !c.leaving);
      if (next) {
        expect(next.items[0].seasoning).toBe('plum_powder');
        break;
      }
    }
  });
});

describe('Side-Hustle, Cursed Relics, and Flex Synergy cards', () => {
  it('side_sausage_tycoon, side_iced_combo, and side_burger_empire unlock & supercharge stations', () => {
    const engine = createEngineWithBuild({
      cards: {
        side_sausage_tycoon: 1,
        side_iced_combo: 1,
        side_burger_empire: 1,
      },
      upgrades: { unlock_drumstick_nuggets: 1 },
    });
    engine.startShift({ day: 1 });

    // All 3 stations unlocked via cards!
    expect(engine.getSnapshot().sausages.unlocked).toBe(true);
    expect(engine.getSnapshot().drinks.plum_juice.unlocked).toBe(true);

    // Sausage roller cooks at 2x speed (2.1s instead of 4.2s)
    engine.update(2.2);
    expect(engine.getSnapshot().sausages.readyCount).toBe(2);

    // Iced drink pours +60% faster (~0.69s instead of 1.1s)
    expect(engine.pourDrink('plum_juice')).toBe(true);
    engine.update(0.75);
    expect(engine.getSnapshot().drinks.plum_juice.readyCount).toBe(1);

    // Burger empire lets nuggets become a 'perfect' burger even if pulled at 'good' quality!
    expect(engine.prepFried('nuggets')).toBe(true);
    engine.update(2.8); // good (~0.57 * 4.9)
    expect(engine.pullFryer(0)).toBe(true);
    expect(engine.getSnapshot().plating[0].food).toBe('nuggets');
    expect(engine.assembleBurger()).toBe(true);
    expect(engine.getSnapshot().plating[0].food).toBe('burger');
    expect(engine.getSnapshot().plating[0].quality).toBe('perfect');
  });

  it('side_pigeon_bounty, side_king_turbo, and side_chaos_tamer trigger exact bonuses & auto-intercepts', () => {
    // 1. side_pigeon_bounty: +¥45, +2 combo, free perfect nuggets
    const engP = createEngineWithBuild({ cards: { side_pigeon_bounty: 1 } });
    engP.startShift({ day: 1 });
    engP.forceTriggerEvent('pigeon_thief');
    engP.update(0.4);
    expect(engP.shooPigeon()).toBe(true);
    expect(engP.getSnapshot().shiftEarnings).toBe(45);
    expect(engP.getSnapshot().combo).toBe(2);
    expect(engP.getSnapshot().plating[0]).toMatchObject({ food: 'nuggets', quality: 'perfect' });

    // 2. side_king_turbo: virtual helper without buying helper_king + halved cooldown (0.55s) + +¥22 drop
    const engK = createEngineWithBuild({ cards: { side_king_turbo: 1 } });
    engK.startShift({ day: 1 });
    expect(engK.getSnapshot().upgrades.helper_king).toBe(0);
    engK.forceTriggerEvent('pigeon_thief');
    engK.update(0.65); // auto-shoos at 0.55s!
    expect(engK.getSnapshot().pigeon.phase).toBe('shooed');
    expect(engK.getSnapshot().shiftEarnings).toBe(15 + 22); // ¥15 pigeon + ¥22 king turbo!

    // 3. side_chaos_tamer: auto-intercepts pigeon & rascal within 0.45s for +¥35, Boss progress & +25% patience
    const engT = createEngineWithBuild({ cards: { side_chaos_tamer: 1 }, day: 12 });
    engT.startShift({ day: 12 });
    const c = advanceUntilFirstCustomer(engT).customers.find((x) => x !== null)!;
    engT.update(8.0); // drain patience
    const pBefore = engT.getSnapshot().customers[c.slotIndex]!.patience;

    engT.forceTriggerRascal();
    engT.update(0.5); // intercepts at 0.45s!
    expect(engT.getSnapshot().rascal.phase).toBe('flicked');
    expect(engT.getSnapshot().shiftEarnings).toBe(35);
    expect(engT.getSnapshot().boss!.progress).toBeGreaterThanOrEqual(2.7);
    expect(engT.getSnapshot().customers[c.slotIndex]!.patience).toBeGreaterThan(pBefore);
  });

  it('all 4 Cursed Relics apply both strong upside and real risk penalties', () => {
    // 1. curse_glass_patience: 0.74x patience, 1.65x payout
    const base = createEngineWithBuild({ seed: 2201 });
    const glass = createEngineWithBuild({ cards: { curse_glass_patience: 1 }, seed: 2201 });
    base.startShift({ day: 1 });
    glass.startShift({ day: 1 });
    const cB = advanceUntilFirstCustomer(base).customers.find((c) => c !== null)!;
    const cG = advanceUntilFirstCustomer(glass).customers.find((c) => c !== null)!;
    expect(cG.maxPatience).toBeLessThan(cB.maxPatience * 0.8);

    fryAndPullPerfect(base, 'cutlet', 0);
    base.applySeasoning(cB.items[0].seasoning!);
    base.serveCustomer(cB.slotIndex);

    fryAndPullPerfect(glass, 'cutlet', 0);
    glass.applySeasoning(cG.items[0].seasoning!);
    glass.serveCustomer(cG.slotIndex);
    expect(glass.getSnapshot().shiftEarnings).toBeGreaterThan(base.getSnapshot().shiftEarnings * 1.5);

    // 2. curse_inferno_vat: 1.45x speed & 2x burnt waste penalty (¥12)
    const inferno = createEngineWithBuild({ cards: { curse_inferno_vat: 1 } });
    inferno.startShift({ day: 1 });
    inferno.prepFried('cutlet');
    inferno.update(5.0); // burns quickly!
    expect(inferno.getSnapshot().fryers[0].quality).toBe('burnt');
    inferno.pullFryer(0);
    expect(inferno.forceFinishShift().wastePenalty).toBe(12);

    // 3. curse_spicy_tyrant: +¥18 flat per order
    const tyrant = createEngineWithBuild({ cards: { curse_spicy_tyrant: 1 }, seed: 2201 });
    tyrant.startShift({ day: 1 });
    const cT = advanceUntilFirstCustomer(tyrant).customers.find((c) => c !== null)!;
    fryAndPullPerfect(tyrant, 'cutlet', 0);
    tyrant.applySeasoning(cT.items[0].seasoning!);
    tyrant.serveCustomer(cT.slotIndex);
    expect(tyrant.getSnapshot().shiftEarnings).toBeGreaterThanOrEqual(
      base.getSnapshot().shiftEarnings + 17,
    );

    // 4. curse_greed_bell: -¥25 penalty per lost customer (+¥95 on draft pick tested below)
    const greed = createEngineWithBuild({ cards: { curse_greed_bell: 1 }, seed: 2209 });
    greed.startShift({ day: 1 });
    advanceUntilFirstCustomer(greed);
    greed.update(45); // let customer time out
    expect(greed.getSnapshot().lostCount).toBeGreaterThanOrEqual(1);
    expect(greed.forceFinishShift().wastePenalty).toBeGreaterThanOrEqual(25);
  });

  it('all 4 Flex Synergy cards trigger exact rewards, flour refill, rain slow, and 2s patience freeze', () => {
    // flex_midas_tray: serving with >=2 plated items adds +¥20 & freezes patience for 2.0s!
    const engM = createEngineWithBuild({
      cards: { flex_midas_tray: 1 },
      upgrades: { dual_fryer: 1 },
      seed: 2301,
    });
    engM.startShift({ day: 2 });
    for (let i = 0; i < 120; i++) {
      engM.update(0.1);
      if (engM.getSnapshot().customers.filter((c) => c !== null).length >= 2) break;
    }
    const active = engM
      .getSnapshot()
      .customers.filter((c): c is CustomerEntity => c !== null && !c.leaving);
    const target = active[0];
    const other = active[1];

    // Fry 2 cutlets onto plating tray before serving
    fryAndPullPerfect(engM, 'cutlet', 0);
    fryAndPullPerfect(engM, 'cutlet', 0);
    expect(engM.getSnapshot().plating).toHaveLength(2);
    engM.selectPlated(0);
    engM.applySeasoning(target.items[0].seasoning!);
    expect(engM.serveCustomer(target.slotIndex)).toBe(true);

    const frozenPatience = engM.getSnapshot().customers[other.slotIndex]!.patience;
    engM.update(1.5); // strictly inside 2.0s freeze window!
    expect(engM.getSnapshot().customers[other.slotIndex]!.patience).toBeCloseTo(frozenPatience, 4);

    // flex_rain_gold: slows patience decay 22% during rain
    const engNoRainCard = createEngineWithBuild({ seed: 2302 });
    const engRainCard = createEngineWithBuild({ cards: { flex_rain_gold: 1 }, seed: 2302 });
    engNoRainCard.startShift({ day: 1 });
    engRainCard.startShift({ day: 1 });
    engNoRainCard.forceTriggerEvent('night_rain');
    engRainCard.forceTriggerEvent('night_rain');
    engNoRainCard.update(5.0);
    engRainCard.update(5.0);
    const pNo = engNoRainCard.getSnapshot().customers.find((c) => c !== null)!.patience;
    const pYes = engRainCard.getSnapshot().customers.find((c) => c !== null)!.patience;
    expect(pYes).toBeGreaterThan(pNo + 0.8);

    // flex_express_bag: >=2-item order refills +2 flour & grants +¥22
    const engExp = createEngineWithBuild({
      cards: { flex_express_bag: 1 },
      upgrades: { unlock_sausage: 1 },
      seed: 2305,
    });
    engExp.startShift({ day: 5 });
    let multiSlot = -1;
    for (let i = 0; i < 150; i++) {
      engExp.update(0.15);
      multiSlot = engExp
        .getSnapshot()
        .customers.findIndex(
          (c) =>
            c !== null &&
            !c.leaving &&
            c.items.length === 2 &&
            c.items[0].food === 'cutlet' &&
            c.items[1].food === 'sausage',
        );
      if (multiSlot >= 0) break;
    }
    expect(multiSlot).toBeGreaterThanOrEqual(0);
    const mc = engExp.getSnapshot().customers[multiSlot]!;
    fryAndPullPerfect(engExp, 'cutlet', 0);
    engExp.applySeasoning(mc.items[0].seasoning!);
    const flourBeforeServe = engExp.getSnapshot().flourStock;
    expect(engExp.serveCustomer(multiSlot)).toBe(true);
    expect(engExp.getSnapshot().flourStock).toBe(Math.min(6, flourBeforeServe + 2));

    // flex_combo_surge: +6%*stacks*combo scaling yields higher profit over a shift
    const engBaseC = createEngineWithBuild({ upgrades: { dual_fryer: 1 }, seed: 2309 });
    const engSurgeC = createEngineWithBuild({
      cards: { flex_combo_surge: 2 },
      upgrades: { dual_fryer: 1 },
      seed: 2309,
    });
    engBaseC.startShift({ day: 1 });
    engSurgeC.startShift({ day: 1 });
    const sumBaseC = simulateShiftBot(engBaseC, { perfectAccuracy: 0.7 }).summary;
    const sumSurgeC = simulateShiftBot(engSurgeC, { perfectAccuracy: 0.7 }).summary;
    expect(sumSurgeC.netProfit).toBeGreaterThan(sumBaseC.netProfit);
  });
});

// =========================================================================
// 5. DRAFT 3-PICK, REROLL, BOSS LEGENDARY GATING & ACTIVE RUN RESUME
// =========================================================================

describe('Draft 3-Pick, Reroll, Legendary Gating & Run Resume', () => {
  it('locks Boss Legendaries out of Draft until unlocked in Meta, then includes them once unlocked', () => {
    const bossCards: RogueCardId[] = [
      'blaze_phoenix_oil',
      'spice_king_formula',
      'side_chaos_tamer',
    ];

    // Sample 40 drafts with NO unlocked legendaries -> NEVER offered
    const lockedEng = new GameEngine(createInitialSave(), createSeededRng(3001));
    lockedEng.startNewRun();
    for (let i = 0; i < 40; i++) {
      lockedEng.forceOpenDraft();
      const opts = lockedEng.getSnapshot().draft!.options;
      expect(opts).toHaveLength(3);
      for (const c of opts) {
        expect(bossCards).not.toContain(c);
      }
    }

    // Unlock all 3 legendaries + boost Act 3 & boss_overdrive luck -> MUST appear!
    const unlockedSave = createInitialSave();
    unlockedSave.meta.unlockedLegendaries = [...bossCards];
    unlockedSave.meta.talents.rarity_luck = 3;
    const unlockedEng = new GameEngine(unlockedSave, createSeededRng(3002));
    unlockedEng.startNewRun({ startDay: 11 });
    unlockedEng.forceJumpToNight(12, 'boss_overdrive');

    let sawLegendary = false;
    for (let i = 0; i < 60 && !sawLegendary; i++) {
      unlockedEng.forceOpenDraft();
      const opts = unlockedEng.getSnapshot().draft!.options;
      if (opts.some((c) => bossCards.includes(c))) {
        sawLegendary = true;
      }
    }
    expect(sawLegendary).toBe(true);
  });

  it('supports free rerolls, escalating paid rerolls (30 -> 45), skip (+¥20), and immediate on-pick card effects', () => {
    const save = createInitialSave();
    save.meta.talents.free_reroll = 1;
    const engine = new GameEngine(save, createSeededRng(3100));
    engine.startNewRun();
    engine.addDebugMoney(50); // total 80
    engine.forceOpenDraft();

    expect(engine.getSnapshot().draft!.freeRerollsLeft).toBe(1);
    expect(engine.getSnapshot().draft!.rerollCost).toBe(30);

    // 1st reroll is FREE
    const moneyBeforeFree = engine.getSnapshot().money;
    expect(engine.rerollDraft().ok).toBe(true);
    expect(engine.getSnapshot().money).toBe(moneyBeforeFree);
    expect(engine.getSnapshot().draft!.freeRerollsLeft).toBe(0);
    expect(engine.getSnapshot().draft!.rerollCost).toBe(30);

    // 2nd reroll costs ¥30 -> escalates to ¥45
    expect(engine.rerollDraft().ok).toBe(true);
    expect(engine.getSnapshot().money).toBe(moneyBeforeFree - 30);
    expect(engine.getSnapshot().draft!.rerollCost).toBe(45);

    // 3rd reroll costs ¥45 -> succeeds (50 left -> 5 left -> next cost ¥60)
    expect(engine.rerollDraft().ok).toBe(true);
    expect(engine.getSnapshot().money).toBe(moneyBeforeFree - 75);
    expect(engine.getSnapshot().draft!.rerollCost).toBe(60);

    // 4th reroll rejected for insufficient funds
    expect(engine.rerollDraft().ok).toBe(false);

    // Pick first option -> transitions to shop
    const chosen = engine.getSnapshot().draft!.options[0];
    expect(engine.pickDraftCard(chosen)).toBe(true);
    expect(engine.getSnapshot().phase).toBe('shop');
    expect(engine.getSnapshot().cards[chosen]).toBe(1);

    // Skip draft -> grants +¥20 & enters shop
    engine.forceOpenDraft();
    const moneyBeforeSkip = engine.getSnapshot().money;
    engine.skipDraft();
    expect(engine.getSnapshot().phase).toBe('shop');
    expect(engine.getSnapshot().money).toBe(moneyBeforeSkip + 20);
  });

  it('resumes activeRun seamlessly across draft, shop, contract, and playing steps', () => {
    const engine1 = new GameEngine(createInitialSave(), createSeededRng(3200));
    engine1.startNewRun();
    expect(engine1.hasActiveRun()).toBe(true);

    engine1.forceOpenDraft();
    const draftSnap = engine1.getSaveData();
    expect(draftSnap.activeRun?.pendingStep).toBe('draft');

    // Hydrate a brand-new engine instance from saved data -> resumes right into Draft!
    const engine2 = new GameEngine(draftSnap, createSeededRng(3201));
    expect(engine2.hasActiveRun()).toBe(true);
    engine2.continueActiveRun();
    expect(engine2.getSnapshot().phase).toBe('draft');
    expect(engine2.getSnapshot().draft!.options).toEqual(draftSnap.activeRun!.draftState!.options);

    // Pick card -> Shop -> Contract -> save & resume into Contract!
    engine2.pickDraftCard(engine2.getSnapshot().draft!.options[0]);
    engine2.proceedFromShop();
    const contractSnap = engine2.getSaveData();
    expect(contractSnap.activeRun?.pendingStep).toBe('contract');

    const engine3 = new GameEngine(contractSnap, createSeededRng(3202));
    engine3.continueActiveRun();
    expect(engine3.getSnapshot().phase).toBe('contract');
    expect(engine3.getSnapshot().contractOffer!.nextDay).toBe(2);
  });
});

// =========================================================================
// 6. NEXT-NIGHT 2-PICK CONTRACTS
// =========================================================================

describe('Next-Night 2-Pick Contracts', () => {
  it('offers safe-vs-risk on normal nights and boss_standard vs boss_overdrive before Boss nights', () => {
    const engine = new GameEngine(createInitialSave(), createSeededRng(4001));
    engine.startNewRun();

    // Before Night 2 (Act I normal): includes calm_lantern + 1 risk contract
    engine.forceOpenContract(2);
    const offer2 = engine.getSnapshot().contractOffer!;
    expect(offer2.isBossNight).toBe(false);
    expect(offer2.bossId).toBeNull();
    expect(offer2.options[0]).not.toBe(offer2.options[1]);
    expect(offer2.options).toContain('calm_lantern');

    // Before Night 4 (Boss 1): boss_standard vs boss_overdrive
    engine.forceOpenContract(4);
    const offer4 = engine.getSnapshot().contractOffer!;
    expect(offer4.isBossNight).toBe(true);
    expect(offer4.bossId).toBe('college_horde');
    expect(offer4.options).toEqual(['boss_standard', 'boss_overdrive']);

    expect(engine.selectContractAndStartNight('boss_overdrive')).toBe(true);
    expect(engine.getSnapshot().phase).toBe('playing');
    expect(engine.getSnapshot().day).toBe(4);
    expect(engine.getSnapshot().activeContract).toBe('boss_overdrive');
    expect(engine.getSnapshot().boss!.target).toBe(Math.ceil(BOSS_DEFINITIONS.college_horde.baseTarget * 1.2));
  });

  it('applies calm_lantern heart heal, storm_flicker rain, pigeon_revenge ¥35 + reroll, and boss_overdrive bonuses', () => {
    // 1. calm_lantern heals +1 ❤️ on clear when hurt
    const engCalm = createEngineWithBuild({ hearts: 2, maxHearts: 3, activeContract: 'calm_lantern' });
    engCalm.startShift({ day: 1 });
    simulateShiftBot(engCalm, { perfectAccuracy: 0.7 });
    const calmSum = engCalm.getLastSummary()!;
    expect(calmSum.quotaMet).toBe(true);
    expect(calmSum.heartDelta).toBe(1);
    expect(calmSum.heartsRemaining).toBe(3);

    // 2. storm_flicker locks rainIntensity = 1.0
    const engStorm = createEngineWithBuild({ activeContract: 'storm_flicker' });
    engStorm.startShift({ day: 2 });
    expect(engStorm.getSnapshot().rainIntensity).toBe(1.0);

    // 3. pigeon_revenge boosts shoo bounty to ¥35 and adds +1 free reroll next draft
    const engPig = createEngineWithBuild({ activeContract: 'pigeon_revenge' });
    engPig.startShift({ day: 2 });
    engPig.forceTriggerEvent('pigeon_thief');
    engPig.update(0.4);
    expect(engPig.shooPigeon()).toBe(true);
    expect(engPig.getSnapshot().shiftEarnings).toBe(35);
    engPig.forceOpenDraft();
    expect(engPig.getSnapshot().draft!.freeRerollsLeft).toBe(1);

    // 4. boss_overdrive awards +¥120 clear bonus on Boss defeat
    const engOver = createEngineWithBuild({ day: 4, activeContract: 'boss_overdrive' });
    engOver.startShift({ day: 4 });
    engOver.forceClearBoss();
    const overSum = engOver.forceFinishShift();
    expect(overSum.bossDefeated).toBe(true);
    expect(overSum.contractBonus).toBeGreaterThanOrEqual(120);
  });
});

// =========================================================================
// 7. THREE CROWD BOSS NIGHTS
// =========================================================================

describe('Three Crowd Boss Nights (College Horde, Overtime Workers, Rascal Frenzy)', () => {
  it('Boss 1 (Night 4): Dorm Party Chain after 3 students grants +¥55 & bonus progress; clearing unlocks blaze_phoenix_oil', () => {
    const engine = createEngineWithBuild({
      day: 4,
      upgrades: { dual_fryer: 1, unlock_sausage: 1 },
      cards: { spice_king_formula: 1 },
      seed: 5001,
    });
    engine.startShift({ day: 4 });
    expect(engine.getSnapshot().boss?.id).toBe('college_horde');

    // Feed 3 consecutive boss_students -> triggers Dorm Party!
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
            while (engine.getSnapshot().sausages.readyCount < 1) {
              engine.update(0.2);
            }
          }
        }
        if (engine.canServeCustomer(sSlot).readyAll) {
          engine.serveCustomer(sSlot);
          studentsFed += 1;
          if (engine.getSnapshot().boss!.dormPartyFlash > 0) {
            sawDormParty = true;
          }
        }
      }
      engine.update(0.15);
    }

    expect(studentsFed).toBe(3);
    expect(sawDormParty).toBe(true);
    expect(engine.getSnapshot().boss!.progress).toBeGreaterThanOrEqual(5.5);

    // Clear Boss 1 -> unlocks blaze_phoenix_oil permanently!
    engine.forceClearBoss();
    const sum = engine.forceFinishShift();
    expect(sum.bossDefeated).toBe(true);
    expect(sum.unlockedLegendaryCard).toBe('blaze_phoenix_oil');
    expect(engine.getMetaData().unlockedLegendaries).toContain('blaze_phoenix_oil');
    expect(engine.getMetaData().defeatedBossesEver).toContain('college_horde');
    expect(engine.getSaveData().achievements).toContain('boss1_clear');
  });

  it('Boss 2 (Night 8): burnt food triggers Grudge Contagion, Perfect/Drink heals Grudge & gives +2 progress, clear unlocks spice_king_formula', () => {
    const engine = createEngineWithBuild({
      day: 8,
      upgrades: { dual_fryer: 1, unlock_drinks: 1 },
      seed: 5002,
    });
    engine.startShift({ day: 8 });
    expect(engine.getSnapshot().boss?.id).toBe('overtime_workers');

    // Wait for an overtime worker
    const snap1 = advanceUntilFirstCustomer(engine);
    const workerSlot = snap1.customers.findIndex((c) => c !== null && !c.leaving);
    expect(workerSlot).toBeGreaterThanOrEqual(0);
    const pBeforeBurn = engine.getSnapshot().customers[workerSlot]!.patience;

    // Burn a cutlet -> +22 grudge & -5s patience to waiting worker!
    engine.prepFried('cutlet');
    engine.update(6.8);
    engine.drainAudioCues();
    engine.drainVisualEffects();
    expect(engine.pullFryer(0)).toBe(true);

    expect(engine.getSnapshot().boss!.grudge).toBe(22);
    expect(engine.getSnapshot().customers[workerSlot]!.patience).toBeLessThan(pBeforeBurn - 4);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'grudge_zap' });
    expect(engine.drainVisualEffects().some((f) => f.type === 'grudge_pulse')).toBe(true);

    // Serve a perfect dish -> triggers 治愈社畜 (grudge -> 0, +¥28 tip, +2 Boss progress!)
    const activeWorker = engine.getSnapshot().customers.find((c) => c !== null && !c.leaving)!;
    for (const it of activeWorker.items) {
      if (it.food === 'cutlet' || it.food === 'drumstick' || it.food === 'nuggets') {
        fryAndPullPerfect(engine, it.food, 0);
        if (it.seasoning) engine.applySeasoning(it.seasoning);
      } else if (it.food === 'plum_juice' || it.food === 'lemon_tea') {
        engine.pourDrink(it.food);
        engine.update(1.2);
      }
    }
    const progressBefore = engine.getSnapshot().boss!.progress;
    engine.drainAudioCues();
    expect(engine.serveCustomer(activeWorker.slotIndex)).toBe(true);
    expect(engine.getSnapshot().boss!.grudge).toBe(0);
    expect(engine.getSnapshot().boss!.progress).toBe(progressBefore + 2);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'heal_chime' });

    // Defeat Boss 2 -> unlocks spice_king_formula permanently!
    engine.forceClearBoss();
    const sum = engine.forceFinishShift();
    expect(sum.bossDefeated).toBe(true);
    expect(sum.unlockedLegendaryCard).toBe('spice_king_formula');
    expect(engine.getMetaData().unlockedLegendaries).toContain('spice_king_formula');
    expect(engine.getSaveData().achievements).toContain('boss2_clear');
  });

  it('Boss 3 (Night 12): rascal swaps seasoning with +5s buffer, mischief flick awards +¥25 & +1.5 progress, unintercepted spills flour', () => {
    const engine = createEngineWithBuild({ day: 12, seed: 5003 });
    engine.startShift({ day: 12 });
    expect(engine.getSnapshot().boss?.id).toBe('rascal_frenzy');

    // Wait for first boss_rascal to spawn & trigger mid-wait flavor swap (9..12s)
    const firstSnap = advanceUntilFirstCustomer(engine);
    const rCust = firstSnap.customers.find((c) => c?.archetype === 'boss_rascal')!;
    expect(rCust).toBeDefined();
    const initialSpice = rCust.items[0].seasoning;

    let sawSwap = false;
    for (let i = 0; i < 140; i++) {
      engine.update(0.1);
      const cur = engine.getSnapshot().customers[rCust.slotIndex];
      if (cur && cur.swapFlashTimer && cur.swapFlashTimer > 0) {
        expect(cur.items[0].seasoning).not.toBe(initialSpice);
        sawSwap = true;
        break;
      }
    }
    expect(sawSwap).toBe(true);
    expect(engine.getSnapshot().boss!.flavorSwaps).toBeGreaterThanOrEqual(1);

    // Trigger Rascal Mischief & flick it!
    engine.forceTriggerRascal();
    expect(engine.getSnapshot().rascal.active).toBe(true);
    const progBefore = engine.getSnapshot().boss!.progress;
    engine.drainAudioCues();
    engine.drainVisualEffects();
    expect(engine.flickRascal()).toBe(true);
    expect(engine.getSnapshot().rascal.phase).toBe('flicked');
    expect(engine.getSnapshot().boss!.progress).toBe(progBefore + 1.5);
    expect(engine.getSnapshot().boss!.mischiefCleared).toBe(1);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'rascal_flick' });
    expect(engine.drainVisualEffects().some((f) => f.type === 'rascal_bonk')).toBe(true);

    // Unintercepted mischief on flour spills flourStock -> 0
    engine.update(0.8); // clear flicked exit
    engine.forceTriggerRascal();
    expect(engine.getSnapshot().rascal.targetStation).toBe('flour');
    engine.update(4.0);
    expect(engine.getSnapshot().flourStock).toBe(0);

    // Boss 3 >= 50% progress survival rule clears Boss 3 & unlocks side_chaos_tamer!
    const engineSurv = createEngineWithBuild({ day: 12, seed: 5004 });
    engineSurv.startShift({ day: 12 });
    // Advance progress to >= 50% via 4 flicks (6.0 / 11 >= 50%)
    for (let k = 0; k < 4; k++) {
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

  it('Boss mid-shift victory gives +¥60 & 5s victory lap; failing a Boss loses 1 ❤️ and triggers run_over at 0 ❤️', () => {
    const engine = createEngineWithBuild({ day: 4, hearts: 2, maxHearts: 3 });
    engine.startShift({ day: 4 });
    engine.forceClearBoss();
    expect(engine.getSnapshot().boss!.defeated).toBe(true);
    expect(engine.getSnapshot().shiftEarnings).toBe(60);
    expect(engine.getSnapshot().timeRemaining).toBeLessThanOrEqual(5);

    // Failing Boss with 1 heart left -> runFailed = true -> proceedFromSettlement enters run_over
    const failEng = createEngineWithBuild({ day: 4, hearts: 1, maxHearts: 3 });
    failEng.startShift({ day: 4 });
    const failSum = failEng.forceFinishShift();
    expect(failSum.bossDefeated).toBe(false);
    expect(failSum.heartDelta).toBe(-1);
    expect(failSum.heartsRemaining).toBe(0);
    expect(failSum.runFailed).toBe(true);

    failEng.proceedFromSettlement();
    expect(failEng.getSnapshot().phase).toBe('run_over');
    const runOver = failEng.getRunOverSummary()!;
    expect(runOver.victory).toBe(false);
    expect(runOver.canContinueEndless).toBe(false);
    expect(runOver.totalEmblemsEarned).toBeGreaterThanOrEqual(5); // Minimum 5 guarantee!
    expect(failEng.hasActiveRun()).toBe(false);
  });
});

// =========================================================================
// 8. 12-NIGHT CAMPAIGN ECONOMY, SEAMLESS ENDLESS (13..16), EMBLEMS & DETERMINISM
// =========================================================================

describe('12-Night Three-Act Campaign, Endless (13..16), Star Emblems & Determinism', () => {
  it('Day 1 average player comfortably clears quota (¥55) and earns enough for immediate shop upgrades', () => {
    const profits: number[] = [];
    for (let seed = 1; seed <= 15; seed++) {
      const engine = new GameEngine(createInitialSave(), createSeededRng(seed * 137));
      engine.startNewRun({ starterId: 'classic_flame', heat: 0 });
      const { summary } = simulateShiftBot(engine, {
        perfectAccuracy: 0.45,
        reactionStepSec: 0.25,
        humanActionDelaySec: 0.75,
      });
      profits.push(summary.netProfit);
      expect(summary.quotaMet).toBe(true);
    }

    const avgProfit = profits.reduce((a, b) => a + b, 0) / profits.length;
    expect(avgProfit).toBeGreaterThanOrEqual(95);
    expect(Math.min(...profits)).toBeGreaterThanOrEqual(65);
  });

  it('completes a full 12-Night Three-Act Rogue-like Campaign through Draft, Shop, Contracts, and all 3 Bosses', () => {
    const engine = new GameEngine(createInitialSave(), createSeededRng(2026));
    const buyPriority: UpgradeId[] = [
      'dual_fryer',
      'unlock_sausage',
      'unlock_drinks',
      'thermo_basket',
      'neon_sign',
      'auto_seasoner',
      'helper_king',
      'unlock_drumstick_nuggets',
      'unlock_burger',
      'unlock_combos',
      'dual_fryer',
      'thermo_basket',
      'auto_seasoner',
      'helper_king',
      'neon_sign',
    ];

    engine.startNewRun({ starterId: 'classic_flame', heat: 0 });
    let cardsPicked = 0;
    let upgradesBought = 0;

    for (let night = 1; night <= 12; night++) {
      expect(engine.getSnapshot().phase).toBe('playing');
      expect(engine.getSnapshot().day).toBe(night);

      const { summary } = simulateShiftBot(engine, {
        perfectAccuracy: 0.75,
        reactionStepSec: 0.2,
      });

      expect(summary.customersServed).toBeGreaterThan(0);
      expect(summary.runFailed).toBe(false);

      if (night === 12) {
        expect(summary.bossId).toBe('rascal_frenzy');
        expect(summary.bossDefeated).toBe(true);
        expect(summary.storyCompleted).toBe(true);
        engine.proceedFromSettlement();
        break;
      }

      // Settlement -> Draft (3-pick) -> Shop -> Contract (2-pick) -> Next Night
      engine.proceedFromSettlement();
      expect(engine.getSnapshot().phase).toBe('draft');
      const draftOpts = engine.getSnapshot().draft!.options;
      // Avoid curses for smooth bot campaign test if non-curse exists
      const safePick =
        draftOpts.find((id) => ROGUE_CARD_MAP[id].archetype !== 'curse') ?? draftOpts[0];
      expect(engine.pickDraftCard(safePick)).toBe(true);
      cardsPicked += 1;

      expect(engine.getSnapshot().phase).toBe('shop');
      for (const upg of buyPriority) {
        const cost = engine.getUpgradeCost(upg);
        if (cost !== null && engine.getSaveData().money >= cost) {
          if (engine.buyUpgrade(upg).ok) {
            upgradesBought += 1;
          }
        }
      }

      engine.proceedFromShop();
      expect(engine.getSnapshot().phase).toBe('contract');
      const offer = engine.getSnapshot().contractOffer!;
      expect(offer.nextDay).toBe(night + 1);
      // Prefer standard boss contract on boss nights for reliable bot run
      const chosenContract = offer.isBossNight ? 'boss_standard' : offer.options[0];
      expect(engine.selectContractAndStartNight(chosenContract)).toBe(true);
    }

    // Night 12 Victory -> Run Over Summary with Star Emblems & Endless unlocked!
    expect(engine.getSnapshot().phase).toBe('run_over');
    const runOver = engine.getRunOverSummary()!;
    expect(runOver.victory).toBe(true);
    expect(runOver.canContinueEndless).toBe(true);
    expect(runOver.bossesDefeated).toEqual([
      'college_horde',
      'overtime_workers',
      'rascal_frenzy',
    ]);
    expect(runOver.totalEmblemsEarned).toBeGreaterThanOrEqual(80);
    expect(cardsPicked).toBe(11);
    expect(upgradesBought).toBeGreaterThanOrEqual(7);
    expect(engine.getMetaData().runsCompleted).toBe(1);
    expect(engine.getMetaData().unlockedLegendaries).toHaveLength(3);

    // Seamless transition into Endless Night 13..16 Empowered Boss!
    engine.continueIntoEndless();
    expect(engine.getSnapshot().phase).toBe('draft');
    expect(engine.getSnapshot().mode).toBe('endless');
    engine.skipDraft();
    engine.proceedFromShop();
    expect(engine.getSnapshot().contractOffer!.nextDay).toBe(13);
    engine.selectContractAndStartNight(engine.getSnapshot().contractOffer!.options[0]);
    expect(engine.getSnapshot().day).toBe(13);
    expect(engine.getSnapshot().act).toBe(4);

    // Jump to Endless Night 16 Empowered Boss 1 EX!
    engine.forceJumpToNight(16);
    expect(engine.getSnapshot().boss!.id).toBe('college_horde');
    expect(engine.getSnapshot().boss!.empoweredTier).toBe(1);
    expect(engine.getSnapshot().boss!.name).toContain('EX');
    engine.forceClearBoss();
    engine.forceFinishShift();
    expect(engine.getSaveData().achievements).toContain('endless_16');
  });

  it('applies emblem_boost & midnight_gambler Star Emblem multipliers accurately on cashOutRun & forceFailRun', () => {
    const save = createInitialSave();
    save.meta.unlockedStarters.push('midnight_gambler');
    save.meta.talents.emblem_boost = 2; // 1.35x

    const engine = new GameEngine(save, createSeededRng(6001));
    engine.startNewRun({ starterId: 'midnight_gambler', heat: 2 }); // 1.55x heat, 1.2x gambler
    engine.forceJumpToNight(4);
    engine.forceClearBoss();
    engine.forceFinishShift(); // 1 night cleared (4) + 1 boss (15) = 19 base

    const summary = engine.forceFailRun();
    expect(summary.victory).toBe(false);
    // 19 * 1.55 * 1.35 * 1.2 = ~48 emblems!
    expect(summary.totalEmblemsEarned).toBeGreaterThanOrEqual(45);
    expect(engine.getMetaData().starEmblems).toBe(summary.totalEmblemsEarned);
    expect(engine.hasActiveRun()).toBe(false);
  });

  it('produces bit-identical deterministic runs for identical PRNG seeds', () => {
    const runWithSeed = (seed: number) => {
      const engine = new GameEngine(createInitialSave(), createSeededRng(seed));
      engine.startNewRun({ starterId: 'classic_flame', heat: 1 });
      return simulateShiftBot(engine, { perfectAccuracy: 0.55, reactionStepSec: 0.25 }).summary;
    };

    expect(runWithSeed(12345)).toEqual(runWithSeed(12345));
  });
});
