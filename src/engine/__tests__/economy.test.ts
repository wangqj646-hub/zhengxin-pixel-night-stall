import { afterEach, describe, expect, it } from 'vitest';
import { FOODS, getDayConfig, UPGRADE_MAP } from '../../config/gameData';
import type { FriedFoodKind, HudSnapshot, UpgradeId } from '../../types/game';
import { GameEngine } from '../gameEngine';
import {
  createInitialSave,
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

/**
 * Simulates a player playing one complete shift.
 * `skill` controls how accurately the bot pulls near the perfect window (0..1) and reaction lag.
 */
function simulateShiftBot(
  engine: GameEngine,
  options: {
    perfectAccuracy: number;
    reactionStepSec?: number;
    humanActionDelaySec?: number;
    shooPigeons?: boolean;
  } = {
    perfectAccuracy: 0.55,
  },
): {
  summary: ReturnType<GameEngine['forceFinishShift']>;
  snapshotsSampled: number;
} {
  const dt = options.reactionStepSec ?? 0.25;
  const actionDelay = options.humanActionDelaySec ?? 0;
  const rng = createSeededRng(9991);
  const shooPigeons = options.shooPigeons ?? true;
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

    // 1. Shoo pigeon if active
    if (
      shooPigeons &&
      snap.pigeon.active &&
      (snap.pigeon.phase === 'swooping' || snap.pigeon.phase === 'stealing') &&
      snap.pigeon.timer >= 0.8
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

    // 3. Pull fryers that hit target crisp zone (or discard burnt)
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
      if (
        needsBurger &&
        !hasPlatedBurger &&
        snapPlating.upgrades.unlock_burger >= 1 &&
        snapPlating.plating.some((p) => p.food === 'cutlet' || p.food === 'drumstick')
      ) {
        if (engine.assembleBurger()) {
          acted = true;
        }
      }

      if (!singleActionMode || !acted) {
        const snapBeforeSeason = engine.getSnapshot();
        for (let pIdx = 0; pIdx < snapBeforeSeason.plating.length; pIdx++) {
          const item = snapBeforeSeason.plating[pIdx];
          if (!FOODS[item.food].needsSeasoning || item.seasoning !== null) continue;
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

    // 7. Re-check serve after instant actions (only in fast multi-action mode)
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
  for (let i = 0; i < 40; i++) {
    const snap = engine.getSnapshot();
    if (snap.customers.some((c) => c !== null && !c.leaving)) {
      return snap;
    }
    engine.update(0.1);
  }
  return engine.getSnapshot();
}

describe('saveSystem', () => {
  const originalLocalStorage = globalThis.localStorage;

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
  });

  it('handles missing localStorage gracefully in Node test environment', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    const initial = createInitialSave();
    expect(initial.day).toBe(1);
    expect(initial.money).toBe(0);
    expect(initial.upgrades.dual_fryer).toBe(0);

    expect(() => saveGame(initial)).not.toThrow();
    expect(loadSave()).toEqual(initial);
    expect(resetSave()).toEqual(initial);
  });

  it('roundtrips save data, clamps corrupt fields, and recovers from malformed JSON', () => {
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

    const save = createInitialSave();
    save.money = 345;
    save.reputation = 42;
    save.day = 4;
    save.highestDay = 5;
    save.upgrades.dual_fryer = 2;
    save.upgrades.thermo_basket = 3;
    save.achievements = ['first_pot', 'pigeon_guard'];
    save.muted = true;
    save.difficulty = 'hard';
    save.customBgmUrl = 'https://example.com/night.mp3';

    saveGame(save);
    expect(store.has(SAVE_STORAGE_KEY)).toBe(true);

    const loaded = loadSave();
    expect(loaded).toEqual(save);

    // Corrupt JSON recovers safely
    store.set(SAVE_STORAGE_KEY, '{broken json!!!');
    expect(loadSave()).toEqual(createInitialSave());

    // Out-of-bounds fields get clamped cleanly
    store.set(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        money: -50,
        day: 0,
        upgrades: { dual_fryer: 99, thermo_basket: -3 },
        difficulty: 'invalid',
        achievements: ['first_pot', 'first_pot', 123],
      }),
    );
    const sanitized = loadSave();
    expect(sanitized.money).toBe(0);
    expect(sanitized.day).toBe(1);
    expect(sanitized.upgrades.dual_fryer).toBe(UPGRADE_MAP.dual_fryer.maxLevel);
    expect(sanitized.upgrades.thermo_basket).toBe(0);
    expect(sanitized.difficulty).toBe('normal');
    expect(sanitized.achievements).toEqual(['first_pot']);

    const reset = resetSave();
    expect(reset).toEqual(createInitialSave());
    expect(loadSave()).toEqual(createInitialSave());
  });
});

describe('GameEngine frying mechanics & thermo_basket', () => {
  it('enforces exact base fry window, raw rejection, good pull, perfect hitstop/shake, and burnt waste', () => {
    const engine = new GameEngine(createInitialSave(), createSeededRng(101));
    engine.startShift({ day: 1, mode: 'story' });

    const baseWin = engine.getFryWindow();
    expect(baseWin).toEqual({
      goodStart: 0.54,
      perfectStart: 0.63,
      perfectEnd: 0.77,
      goodEnd: 0.86,
      burnAt: 1.0,
    });

    // Drop cutlet and try pulling raw
    expect(engine.prepFried('cutlet')).toBe(true);
    expect(engine.getActiveFryingCount()).toBe(1);
    engine.update(1.5); // ~0.21 progress -> raw
    engine.drainAudioCues();
    engine.drainVisualEffects();

    expect(engine.pullFryer(0)).toBe(false);
    expect(engine.getActiveFryingCount()).toBe(1);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'error_buzz' });
    const rawFx = engine.drainVisualEffects();
    expect(rawFx.some((f) => f.type === 'floating_text' && f.text === '还没炸透!')).toBe(true);

    // Advance into perfect window (cutlet duration 7.2s; 0.70 * 7.2 = 5.04s total)
    engine.update(3.55); // total ~5.05s -> progress ~0.701 (perfect)
    expect(engine.getSnapshot().fryers[0].quality).toBe('perfect');

    engine.drainAudioCues();
    engine.drainVisualEffects();
    expect(engine.pullFryer(0)).toBe(true);

    const snapPerfect = engine.getSnapshot();
    expect(snapPerfect.hitstopTimer).toBeCloseTo(0.052, 4);
    expect(snapPerfect.shakeTimer).toBeCloseTo(0.16, 4);
    expect(snapPerfect.shakeIntensity).toBe(4);
    expect(snapPerfect.perfectCount).toBe(1);
    expect(snapPerfect.plating).toHaveLength(1);
    expect(snapPerfect.plating[0].quality).toBe('perfect');
    expect(engine.getSaveData().achievements).toContain('first_pot');

    const perfectAudio = engine.drainAudioCues();
    expect(perfectAudio).toContainEqual({ type: 'crisp_pull', perfect: true });
    const perfectFx = engine.drainVisualEffects();
    expect(perfectFx).toContainEqual({ type: 'crisp_burst', fryerIndex: 0, perfect: true });
    expect(
      perfectFx.some((f) => f.type === 'floating_text' && f.text === '咔嚓金脆! +25%'),
    ).toBe(true);

    // Clear hitstop, then test good pull (progress ~0.57 -> 4.1s)
    engine.update(0.1);
    expect(engine.prepFried('cutlet')).toBe(true);
    engine.update(4.15);
    expect(engine.getSnapshot().fryers[0].quality).toBe('good');
    engine.drainAudioCues();
    engine.drainVisualEffects();
    expect(engine.pullFryer(0)).toBe(true);
    expect(engine.getSnapshot().shakeTimer).toBeCloseTo(0.09, 4);
    expect(engine.getSnapshot().shakeIntensity).toBe(2);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'crisp_pull', perfect: false });
    expect(engine.drainVisualEffects()).toContainEqual({
      type: 'crisp_burst',
      fryerIndex: 0,
      perfect: false,
    });

    // Test burnt waste penalty (+6)
    expect(engine.prepFried('cutlet')).toBe(true);
    engine.update(7.5);
    expect(engine.getSnapshot().fryers[0].quality).toBe('burnt');
    engine.drainAudioCues();
    engine.drainVisualEffects();
    expect(engine.pullFryer(0)).toBe(true);
    expect(engine.getActiveFryingCount()).toBe(0);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'burnt_trash' });
    expect(engine.drainVisualEffects()).toContainEqual({ type: 'burnt_smoke', fryerIndex: 0 });

    const summary = engine.forceFinishShift();
    expect(summary.wastePenalty).toBe(6);
  });

  it('thermo_basket widens windows, speeds frying +8%/lv, and slows post-0.86 burn progression', () => {
    const save0 = createInitialSave();
    const save3 = createInitialSave();
    save3.upgrades.thermo_basket = 3;

    const eng0 = new GameEngine(save0, createSeededRng(10));
    const eng3 = new GameEngine(save3, createSeededRng(10));
    eng0.startShift({ day: 1 });
    eng3.startShift({ day: 1 });

    const win0 = eng0.getFryWindow();
    const win3 = eng3.getFryWindow();
    expect(win3.perfectEnd - win3.perfectStart).toBeGreaterThan(
      win0.perfectEnd - win0.perfectStart,
    );
    expect(win3.goodEnd - win3.goodStart).toBeGreaterThan(win0.goodEnd - win0.goodStart);

    // Faster frying to golden point
    eng0.prepFried('cutlet');
    eng3.prepFried('cutlet');
    eng0.update(4.0);
    eng3.update(4.0);
    const p0 = eng0.getSnapshot().fryers[0].progress;
    const p3 = eng3.getSnapshot().fryers[0].progress;
    expect(p3 / p0).toBeCloseTo(1.24, 2);

    // Measure time spent from >=0.86 until burnt (progress >= 1.0)
    const measurePost86BurnTime = (eng: GameEngine): number => {
      while (eng.getSnapshot().fryers[0].progress < 0.86) {
        eng.update(0.05);
      }
      let t = 0;
      while (eng.getSnapshot().fryers[0].quality !== 'burnt' && t < 10) {
        eng.update(0.05);
        t += 0.05;
      }
      return t;
    };

    const burn0 = measurePost86BurnTime(eng0);
    const burn3 = measurePost86BurnTime(eng3);
    expect(burn3).toBeGreaterThan(burn0 * 2.5);
  });
});

describe('GameEngine flour, seasoning, auto-seasoner, burger, sides & drinks', () => {
  it('consumes flour, refills manually or via empty prepFried, and auto-refills with helper_king', () => {
    const save = createInitialSave();
    save.upgrades.dual_fryer = 2; // 3 fryers
    const engine = new GameEngine(save, createSeededRng(7));
    engine.startShift({ day: 1 });

    expect(engine.getSnapshot().flourStock).toBe(6);

    // Use 6 flour across two cycles
    for (let cycle = 0; cycle < 2; cycle++) {
      expect(engine.prepFried('cutlet')).toBe(true);
      expect(engine.prepFried('cutlet')).toBe(true);
      expect(engine.prepFried('cutlet')).toBe(true);
      engine.update(7.6);
      engine.pullFryer(0);
      engine.pullFryer(1);
      engine.pullFryer(2);
    }
    expect(engine.getSnapshot().flourStock).toBe(0);

    // Tapping prepFried when flour == 0 triggers quick refill
    engine.drainAudioCues();
    expect(engine.prepFried('cutlet')).toBe(true);
    expect(engine.getSnapshot().flourStock).toBe(6);
    expect(engine.drainAudioCues()).toContainEqual({ type: 'flour_puff' });

    // Helper king lv1 automatically refills when flour drops to <= 1
    const saveHelper = createInitialSave();
    saveHelper.upgrades.helper_king = 1;
    saveHelper.upgrades.dual_fryer = 2;
    const engH = new GameEngine(saveHelper, createSeededRng(8));
    engH.startShift({ day: 1 });

    engH.prepFried('cutlet');
    engH.prepFried('cutlet');
    engH.prepFried('cutlet');
    engH.update(7.6);
    engH.pullFryer(0);
    engH.pullFryer(1);
    engH.pullFryer(2);
    engH.prepFried('cutlet');
    engH.prepFried('cutlet'); // flourStock now 1
    expect(engH.getSnapshot().flourStock).toBe(1);

    engH.update(0.4);
    expect(engH.getSnapshot().flourStock).toBe(6);
    expect(engH.getSnapshot().helperSpeech.length).toBeGreaterThan(0);
  });

  it('seasons fried items manually, supports auto_seasoner lv2, and assembles burgers preserving crisp quality', () => {
    const save = createInitialSave();
    save.upgrades.unlock_burger = 1;
    const engine = new GameEngine(save, createSeededRng(42));
    engine.startShift({ day: 1 });

    // Fry a perfect cutlet
    engine.prepFried('cutlet');
    engine.update(5.05);
    expect(engine.pullFryer(0)).toBe(true);
    expect(engine.getSnapshot().plating[0].seasoning).toBeNull();

    // Season it manually
    expect(engine.applySeasoning('cumin')).toBe(true);
    expect(engine.getSnapshot().plating[0].seasoning).toBe('cumin');

    // Convert into burger in-place
    engine.drainAudioCues();
    engine.drainVisualEffects();
    expect(engine.assembleBurger()).toBe(true);
    const snap = engine.getSnapshot();
    expect(snap.plating[0].food).toBe('burger');
    expect(snap.plating[0].seasoning).toBeNull();
    expect(snap.plating[0].quality).toBe('perfect');
    expect(engine.drainAudioCues()).toContainEqual({ type: 'burger_snap' });
    expect(engine.drainVisualEffects()).toContainEqual({ type: 'burger_pop', platingIndex: 0 });

    // Auto-seasoner lv2 matches waiting customer automatically on pull
    const saveAuto = createInitialSave();
    saveAuto.upgrades.auto_seasoner = 2;
    const engAuto = new GameEngine(saveAuto, createSeededRng(55));
    engAuto.startShift({ day: 1 });
    const withCust = advanceUntilFirstCustomer(engAuto);
    const cust = withCust.customers.find((c) => c !== null)!;
    const wantedSeasoning = cust.items[0].seasoning!;

    engAuto.prepFried('cutlet');
    engAuto.update(5.05);
    engAuto.pullFryer(0);
    expect(engAuto.getSnapshot().plating[0].seasoning).toBe(wantedSeasoning);
  });

  it('auto-cooks sausages, pours drinks, and supports helper_king lv2 drink auto-pouring', () => {
    const save = createInitialSave();
    save.upgrades.unlock_sausage = 1;
    save.upgrades.unlock_drinks = 1;
    const engine = new GameEngine(save, createSeededRng(202));
    engine.startShift({ day: 2 });

    expect(engine.getSnapshot().sausages.readyCount).toBe(1);
    engine.update(4.3);
    expect(engine.getSnapshot().sausages.readyCount).toBe(2);

    // Pour plum juice (1.1s)
    expect(engine.pourDrink('plum_juice')).toBe(true);
    expect(engine.getSnapshot().drinks.plum_juice.pouring).toBe(true);
    engine.update(1.2);
    expect(engine.getSnapshot().drinks.plum_juice.pouring).toBe(false);
    expect(engine.getSnapshot().drinks.plum_juice.readyCount).toBe(1);

    // Helper king lv2 automatically fills drinks up to maxReady
    const saveH2 = createInitialSave();
    saveH2.upgrades.unlock_drinks = 1;
    saveH2.upgrades.helper_king = 2;
    const engH2 = new GameEngine(saveH2, createSeededRng(203));
    engH2.startShift({ day: 2 });
    engH2.update(2.2);
    expect(engH2.getSnapshot().drinks.plum_juice.readyCount).toBe(2);
    expect(engH2.getSnapshot().drinks.lemon_tea.readyCount).toBe(2);
  });
});

describe('GameEngine smart serving, picky vlogger FEVER, and all 6 random events', () => {
  it('supports partial delivery with +6s patience refill and full combo delivery', () => {
    const save = createInitialSave();
    save.upgrades.unlock_drinks = 1; // Drinks start at readyCount=0 until poured
    const engine = new GameEngine(save, createSeededRng(33));
    engine.startShift({ day: 5 });

    // Wait until a multi-item customer with a drink arrives
    let multiSlot = -1;
    for (let t = 0; t < 150; t++) {
      engine.update(0.2);
      const snap = engine.getSnapshot();
      multiSlot = snap.customers.findIndex(
        (c) =>
          c !== null &&
          !c.leaving &&
          c.items.length >= 2 &&
          c.items.some((it) => it.food === 'plum_juice' || it.food === 'lemon_tea'),
      );
      if (multiSlot >= 0) break;
    }
    expect(multiSlot).toBeGreaterThanOrEqual(0);

    // Prepare only the first item (fried main) while drinks remain unpoured
    const targetCust = engine.getSnapshot().customers[multiSlot]!;
    const firstReq = targetCust.items[0];
    if (firstReq.food === 'cutlet' || firstReq.food === 'drumstick' || firstReq.food === 'nuggets') {
      engine.prepFried(firstReq.food);
      engine.update(5.05);
      engine.pullFryer(0);
      engine.update(0.1); // clear hitstop
      if (firstReq.seasoning) {
        engine.applySeasoning(firstReq.seasoning);
      }
    }

    const readiness = engine.canServeCustomer(multiSlot);
    expect(readiness.readyPartial).toBe(true);
    expect(readiness.readyAll).toBe(false);
    expect(readiness.matchCount).toBe(1);

    const patienceBefore = engine.getSnapshot().customers[multiSlot]!.patience;
    expect(engine.serveCustomer(multiSlot)).toBe(true);
    const custAfterPartial = engine.getSnapshot().customers[multiSlot]!;
    expect(custAfterPartial.leaving).toBe(false);
    expect(custAfterPartial.patience).toBeGreaterThan(patienceBefore);
    expect(custAfterPartial.items[0].fulfilled).toBe(true);

    // Now pour the required drink and complete the order
    const drinkReq = custAfterPartial.items.find(
      (it) => !it.fulfilled && (it.food === 'plum_juice' || it.food === 'lemon_tea'),
    )!;
    const drinkKind = drinkReq.food as 'plum_juice' | 'lemon_tea';
    expect(engine.pourDrink(drinkKind)).toBe(true);
    engine.update(1.2);
    expect(engine.canServeCustomer(multiSlot).readyAll).toBe(true);
    expect(engine.serveCustomer(multiSlot)).toBe(true);
    expect(engine.getSnapshot().serveCount).toBe(1);
    expect(engine.getSnapshot().combo).toBe(1);
  });

  it('triggers 12s FEVER on perfect vlogger order and penalizes non-perfect vlogger order', () => {
    // Case 1: Perfect vlogger order -> FEVER 12s + vlogger_viral achievement
    const engPerfect = new GameEngine(createInitialSave(), createSeededRng(401));
    engPerfect.startShift({ day: 1 });
    engPerfect.forceTriggerEvent('vlogger_spotlight');

    const vSlot = engPerfect
      .getSnapshot()
      .customers.findIndex((c) => c !== null && c.archetype === 'vlogger');
    expect(vSlot).toBeGreaterThanOrEqual(0);
    const vOrder = engPerfect.getSnapshot().customers[vSlot]!.items[0];

    engPerfect.prepFried('cutlet');
    engPerfect.update(5.05); // perfect
    engPerfect.pullFryer(0);
    engPerfect.update(0.1); // clear hitstop
    engPerfect.applySeasoning(vOrder.seasoning!);
    engPerfect.drainAudioCues();

    expect(engPerfect.serveCustomer(vSlot)).toBe(true);
    expect(engPerfect.getSnapshot().feverTimer).toBe(12);
    expect(engPerfect.drainAudioCues()).toContainEqual({ type: 'fever_start' });
    expect(engPerfect.getSaveData().achievements).toContain('vlogger_viral');
    const perfectEarnings = engPerfect.getSnapshot().shiftEarnings;

    // Case 2: Good (non-perfect) vlogger order -> halved tip & NO FEVER
    const engGood = new GameEngine(createInitialSave(), createSeededRng(401));
    engGood.startShift({ day: 1 });
    engGood.forceTriggerEvent('vlogger_spotlight');
    const vSlot2 = engGood
      .getSnapshot()
      .customers.findIndex((c) => c !== null && c.archetype === 'vlogger');
    const vOrder2 = engGood.getSnapshot().customers[vSlot2]!.items[0];

    engGood.prepFried('cutlet');
    engGood.update(4.15); // good, NOT perfect
    engGood.pullFryer(0);
    engGood.applySeasoning(vOrder2.seasoning!);
    engGood.drainAudioCues();

    expect(engGood.serveCustomer(vSlot2)).toBe(true);
    expect(engGood.getSnapshot().feverTimer).toBe(0);
    expect(engGood.getSaveData().achievements).not.toContain('vlogger_viral');
    expect(engGood.getSnapshot().shiftEarnings).toBeLessThan(perfectEarnings);
  });

  it('handles pigeon_thief manual shoo, unshooed steal, and helper_king auto-shoo', () => {
    // 1. Manual shoo -> +¥15 bonus + pigeon_guard achievement
    const eng1 = new GameEngine(createInitialSave(), createSeededRng(501));
    eng1.startShift({ day: 1 });
    eng1.forceTriggerEvent('pigeon_thief');
    eng1.update(0.5);
    expect(eng1.getSnapshot().pigeon.active).toBe(true);

    eng1.drainAudioCues();
    eng1.drainVisualEffects();
    expect(eng1.shooPigeon()).toBe(true);
    expect(eng1.getSnapshot().shiftEarnings).toBe(15);
    expect(eng1.getSaveData().achievements).toContain('pigeon_guard');
    expect(eng1.drainAudioCues()).toContainEqual({ type: 'pigeon_shoo' });
    expect(eng1.drainVisualEffects().some((f) => f.type === 'feathers')).toBe(true);

    // 2. Unshooed -> steals 1 plated item after 3.8s
    const eng2 = new GameEngine(createInitialSave(), createSeededRng(502));
    eng2.startShift({ day: 1 });
    eng2.prepFried('cutlet');
    eng2.update(4.2);
    eng2.pullFryer(0);
    expect(eng2.getSnapshot().plating).toHaveLength(1);

    eng2.forceTriggerEvent('pigeon_thief');
    eng2.update(4.0);
    expect(eng2.getSnapshot().plating).toHaveLength(0);
    expect(eng2.getSnapshot().pigeon.phase).toBe('escaped');

    // 3. Helper king lv1 -> auto-shoos at 1.1s for +¥15 bonus
    const saveH = createInitialSave();
    saveH.upgrades.helper_king = 1;
    const eng3 = new GameEngine(saveH, createSeededRng(503));
    eng3.startShift({ day: 1 });
    eng3.forceTriggerEvent('pigeon_thief');
    eng3.update(1.25);
    expect(eng3.getSnapshot().pigeon.phase).toBe('shooed');
    expect(eng3.getSnapshot().shiftEarnings).toBe(15);
    expect(eng3.getSaveData().achievements).toContain('pigeon_guard');
  });

  it('triggers night_rain, delivery_rush, power_flicker, and patrol_uncle bonuses cleanly', () => {
    // night_rain
    const engRain = new GameEngine(createInitialSave(), createSeededRng(601));
    engRain.startShift({ day: 1 });
    engRain.forceTriggerEvent('night_rain');
    engRain.update(0.5);
    expect(engRain.getSnapshot().rainIntensity).toBeGreaterThanOrEqual(0.95);
    expect(engRain.getSnapshot().customers.some((c) => c?.isRainCustomer)).toBe(true);

    // delivery_rush (+¥25 for rider)
    const engRush = new GameEngine(createInitialSave(), createSeededRng(602));
    engRush.startShift({ day: 1 });
    engRush.forceTriggerEvent('delivery_rush');
    const riderSlot = engRush
      .getSnapshot()
      .customers.findIndex((c) => c !== null && c.archetype === 'rider');
    expect(riderSlot).toBeGreaterThanOrEqual(0);
    const riderReq = engRush.getSnapshot().customers[riderSlot]!.items[0];
    engRush.prepFried('cutlet');
    engRush.update(4.2);
    engRush.pullFryer(0);
    engRush.applySeasoning(riderReq.seasoning!);
    engRush.serveCustomer(riderSlot);
    expect(engRush.forceFinishShift().eventBonus).toBe(25);

    // power_flicker (powerDim oscillates, +¥10 courage tip)
    const engFlicker = new GameEngine(createInitialSave(), createSeededRng(603));
    engFlicker.startShift({ day: 1 });
    advanceUntilFirstCustomer(engFlicker);
    engFlicker.forceTriggerEvent('power_flicker');
    engFlicker.update(0.4);
    expect(engFlicker.getSnapshot().powerDim).toBeGreaterThan(0.25);
    const cSlot = engFlicker.getSnapshot().customers.findIndex((c) => c !== null);
    const cReq = engFlicker.getSnapshot().customers[cSlot]!.items[0];
    engFlicker.prepFried('cutlet');
    engFlicker.update(4.2);
    engFlicker.pullFryer(0);
    engFlicker.applySeasoning(cReq.seasoning!);
    engFlicker.serveCustomer(cSlot);
    expect(engFlicker.forceFinishShift().eventBonus).toBe(10);

    // patrol_uncle (+¥25 bonus + >=6 rep)
    const engPatrol = new GameEngine(createInitialSave(), createSeededRng(604));
    engPatrol.startShift({ day: 1 });
    engPatrol.forceTriggerEvent('patrol_uncle');
    const pSlot = engPatrol
      .getSnapshot()
      .customers.findIndex((c) => c !== null && c.title === '夜巡保安');
    expect(pSlot).toBeGreaterThanOrEqual(0);
    const pReq = engPatrol.getSnapshot().customers[pSlot]!.items[0];
    engPatrol.prepFried('cutlet');
    engPatrol.update(4.2);
    engPatrol.pullFryer(0);
    engPatrol.applySeasoning(pReq.seasoning!);
    engPatrol.serveCustomer(pSlot);
    const patrolSummary = engPatrol.forceFinishShift();
    expect(patrolSummary.eventBonus).toBe(25);
    expect(patrolSummary.reputationDelta).toBeGreaterThanOrEqual(6);
  });

  it('produces step-by-step Day 1 tutorial hints and hides them on later days', () => {
    const engine = new GameEngine(createInitialSave(), createSeededRng(701));
    engine.startShift({ day: 1 });
    advanceUntilFirstCustomer(engine);

    expect(engine.getSnapshot().tutorialHint).toContain('①');

    engine.prepFried('cutlet');
    expect(engine.getSnapshot().tutorialHint).toContain('②');

    engine.update(4.2);
    engine.pullFryer(0);
    expect(engine.getSnapshot().tutorialHint).toContain('③');

    const wanted = engine.getSnapshot().customers[0]!.items[0].seasoning!;
    engine.applySeasoning(wanted);
    expect(engine.getSnapshot().tutorialHint).toContain('④');

    engine.serveCustomer(0);
    engine.startShift({ day: 2 });
    expect(engine.getSnapshot().tutorialHint).toBe('');
  });
});

describe('Economy Monte Carlo & Day 1->7 + Endless Progression', () => {
  it('Day 1 average player comfortably earns ¥140~240 (enough for 1-2 immediate upgrades)', () => {
    const profits: number[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      const engine = new GameEngine(createInitialSave(), createSeededRng(seed * 137));
      engine.startShift({ day: 1, mode: 'story', difficulty: 'normal' });
      // Model a typical first-time human player: ~45% perfect crisp rate and ~0.85s between clicks
      const { summary } = simulateShiftBot(engine, {
        perfectAccuracy: 0.45,
        reactionStepSec: 0.25,
        humanActionDelaySec: 0.85,
      });
      profits.push(summary.netProfit);
    }

    const avgProfit = profits.reduce((a, b) => a + b, 0) / profits.length;
    expect(avgProfit).toBeGreaterThanOrEqual(140);
    expect(avgProfit).toBeLessThanOrEqual(240);
    // Every single Day 1 run should easily afford at least Sausage Roller (¥75) or Dual Fryer (¥95)
    expect(Math.min(...profits)).toBeGreaterThanOrEqual(120);
  });

  it('completes a full Day 1->7 Story Campaign buying upgrades between shifts', () => {
    const engine = new GameEngine(createInitialSave(), createSeededRng(2026));
    const buyPriority: UpgradeId[] = [
      'unlock_sausage',
      'dual_fryer',
      'thermo_basket',
      'unlock_drinks',
      'neon_sign',
      'auto_seasoner',
      'helper_king',
      'unlock_drumstick_nuggets',
      'unlock_burger',
      'unlock_combos',
      'dual_fryer',
      'thermo_basket',
      'auto_seasoner',
      'neon_sign',
      'helper_king',
    ];

    let totalUpgradesBought = 0;
    let finalSummary = null;

    for (let day = 1; day <= 7; day++) {
      engine.startShift({ day, mode: 'story', difficulty: 'normal' });
      const { summary } = simulateShiftBot(engine, {
        perfectAccuracy: 0.65,
        reactionStepSec: 0.25,
      });
      finalSummary = summary;
      expect(summary.day).toBe(day);
      expect(summary.customersServed).toBeGreaterThan(0);
      expect(summary.netProfit).toBeGreaterThan(0);

      // Spend profits in the shop between shifts
      engine.openShop();
      for (const upg of buyPriority) {
        const cost = engine.getUpgradeCost(upg);
        if (cost !== null && engine.getSaveData().money >= cost) {
          const res = engine.buyUpgrade(upg);
          if (res.ok) {
            totalUpgradesBought += 1;
          }
        }
      }
    }

    expect(finalSummary).not.toBeNull();
    expect(finalSummary!.storyCompleted).toBe(true);
    expect(totalUpgradesBought).toBeGreaterThanOrEqual(8);
    expect(engine.getSaveData().achievements).toContain('day3_clear');
    expect(engine.getSaveData().achievements).toContain('story_king');
    expect(engine.getSaveData().highestDay).toBe(7);
  });

  it('scales Endless mode difficulty monotonically and tracks best scores', () => {
    const d1 = getDayConfig(1, true, false);
    const d5 = getDayConfig(5, true, false);
    const d10 = getDayConfig(10, true, false);
    const d5Hard = getDayConfig(5, true, true);

    expect(d5.spawnIntervalMin).toBeLessThan(d1.spawnIntervalMin);
    expect(d10.spawnIntervalMin).toBeLessThan(d5.spawnIntervalMin);
    expect(d10.targetEarnings).toBeGreaterThan(d5.targetEarnings);
    expect(d5Hard.targetEarnings).toBeGreaterThan(d5.targetEarnings);

    const save = createInitialSave();
    save.upgrades.dual_fryer = 1;
    save.upgrades.thermo_basket = 1;
    save.upgrades.unlock_sausage = 1;
    save.upgrades.unlock_drinks = 1;

    const engine = new GameEngine(save, createSeededRng(888));
    engine.startShift({ day: 3, mode: 'endless', difficulty: 'normal' });
    const { summary } = simulateShiftBot(engine, {
      perfectAccuracy: 0.7,
      reactionStepSec: 0.25,
    });

    expect(summary.mode).toBe('endless');
    expect(summary.storyCompleted).toBe(false);
    expect(engine.getSaveData().endlessBestScore).toBe(summary.netProfit);
    expect(engine.getSaveData().endlessBestCombo).toBe(summary.maxCombo);
  });

  it('produces bit-identical deterministic runs for identical seeds', () => {
    const runWithSeed = (seed: number) => {
      const engine = new GameEngine(createInitialSave(), createSeededRng(seed));
      engine.startShift({ day: 1, mode: 'story' });
      return simulateShiftBot(engine, { perfectAccuracy: 0.5, reactionStepSec: 0.25 }).summary;
    };

    const runA = runWithSeed(12345);
    const runB = runWithSeed(12345);
    expect(runA).toEqual(runB);
  });

  it('handles upgrade shop limits, pause/settings/trash lifecycle, handleAction routing, and resetAllProgress', () => {
    const engine = new GameEngine(createInitialSave(), createSeededRng(777));
    expect(engine.getSnapshot().phase).toBe('title');

    // Insufficient funds rejected
    expect(engine.getUpgradeCost('dual_fryer')).toBe(95);
    expect(engine.buyUpgrade('dual_fryer').ok).toBe(false);

    // Add debug money and max out dual_fryer
    engine.openShop();
    expect(engine.getSnapshot().phase).toBe('shop');
    engine.addDebugMoney(400);
    expect(engine.buyUpgrade('dual_fryer').ok).toBe(true);
    expect(engine.getUpgradeCost('dual_fryer')).toBe(220);
    expect(engine.buyUpgrade('dual_fryer').ok).toBe(true);
    expect(engine.getUpgradeCost('dual_fryer')).toBeNull();
    expect(engine.buyUpgrade('dual_fryer').ok).toBe(false);

    // Settings persistence
    engine.setDifficulty('hard');
    engine.setMuted(true);
    engine.setCustomBgmUrl('https://example.com/stall.mp3');
    expect(engine.getSaveData().difficulty).toBe('hard');
    expect(engine.getSaveData().muted).toBe(true);
    expect(engine.getSaveData().customBgmUrl).toBe('https://example.com/stall.mp3');

    // Start shift, test pause & handleAction routing & trashPlated
    engine.startShift({ day: 1, mode: 'story' });
    expect(engine.getSnapshot().fryers.filter((f) => f.unlocked)).toHaveLength(3);

    const tBeforePause = engine.getSnapshot().timeRemaining;
    engine.handleAction({ type: 'toggle_pause' });
    expect(engine.getSnapshot().phase).toBe('paused');
    engine.update(5.0);
    expect(engine.getSnapshot().timeRemaining).toBe(tBeforePause);
    engine.setPaused(false);
    expect(engine.getSnapshot().phase).toBe('playing');

    expect(engine.handleAction({ type: 'prep_fried', food: 'cutlet' })).toBe(true);
    engine.update(4.2);
    expect(engine.handleAction({ type: 'pull_fryer', index: 0 })).toBe(true);
    expect(engine.getSnapshot().plating).toHaveLength(1);
    expect(engine.handleAction({ type: 'trash_plated', index: 0 })).toBe(true);
    expect(engine.getSnapshot().plating).toHaveLength(0);

    engine.returnToTitle();
    expect(engine.getSnapshot().phase).toBe('title');

    // Full reset restores fresh save & initial stations
    engine.resetAllProgress();
    expect(engine.getSaveData()).toEqual(createInitialSave());
    expect(engine.getSnapshot().fryers.filter((f) => f.unlocked)).toHaveLength(1);
  });

  it('spawns hidden combos with bonus multiplier when required menu upgrades are unlocked', () => {
    const save = createInitialSave();
    save.upgrades.unlock_sausage = 1;
    save.upgrades.unlock_drinks = 1;
    save.upgrades.unlock_combos = 1;
    save.upgrades.unlock_drumstick_nuggets = 1;
    save.upgrades.unlock_burger = 1;

    let sawHiddenCombo = false;
    // Sample across multiple short shifts so dozens of fresh customers are generated
    for (let seed = 1; seed <= 12 && !sawHiddenCombo; seed++) {
      const engine = new GameEngine(save, createSeededRng(seed * 997));
      engine.startShift({ day: 6, mode: 'story' });
      for (let i = 0; i < 60 && !sawHiddenCombo; i++) {
        engine.update(0.25);
        const snap = engine.getSnapshot();
        for (const c of snap.customers) {
          if (c && c.isHiddenCombo) {
            sawHiddenCombo = true;
            const sumMenu = c.items.reduce((acc, it) => acc + FOODS[it.food].price, 0);
            expect(c.baseReward).toBeGreaterThan(sumMenu);
            break;
          }
        }
      }
    }
    expect(sawHiddenCombo).toBe(true);
  });
});

