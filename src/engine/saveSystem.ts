import {
  BOSS_DEFINITIONS,
  createDefaultMetaTalents,
  createDefaultPriceBoosts,
  createDefaultUpgrades,
  ECONOMY_CAPS,
  MAX_CORE_CARD_SLOTS,
  META_TALENT_MAP,
  NIGHT_CONTRACTS,
  PRICE_BOOST_MAP,
  ROGUE_CARD_MAP,
  STARTER_MAP,
  TACTICAL_MAP,
  UPGRADE_MAP,
} from '../config/gameData';
import type {
  ActiveRunSave,
  BossId,
  ContractOfferState,
  DifficultyMode,
  DraftState,
  GameMode,
  HeatLevel,
  MetaData,
  MetaTalentId,
  NightContractId,
  PriceBoostId,
  RogueCardId,
  SaveData,
  ShopCardOffer,
  ShopMarketState,
  StarterId,
  TacticalItemId,
  UpgradeId,
} from '../types/game';

export const SAVE_STORAGE_KEY = 'zhengxin_pixel_night_stall_v1';

export const CURRENT_SAVE_VERSION = 5;

function getStorage(): Storage | null {
  try {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
      return null;
    }
    const storage = globalThis.localStorage;
    if (!storage || typeof storage.getItem !== 'function') {
      return null;
    }
    return storage;
  } catch {
    return null;
  }
}

function isOverflowNumber(value: number): boolean {
  return (
    !Number.isFinite(value) ||
    value > Number.MAX_SAFE_INTEGER ||
    String(value).toLowerCase().includes('e+')
  );
}

function toSafeNonNegInt(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || isOverflowNumber(value)) {
    return fallback;
  }
  return Math.max(0, Math.floor(value));
}

function toSafeMoney(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || isOverflowNumber(value)) {
    return fallback;
  }
  if (value < 0) {
    return 0;
  }
  return Math.min(ECONOMY_CAPS.maxMoneyCap, Math.floor(value));
}

function sanitizeDifficulty(value: unknown): DifficultyMode {
  return value === 'hard' ? 'hard' : 'normal';
}

function sanitizeMode(value: unknown): GameMode {
  return value === 'endless' ? 'endless' : 'story';
}

function sanitizeHeat(value: unknown): HeatLevel {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  const clamped = Math.min(3, Math.max(0, Math.floor(value)));
  return clamped as HeatLevel;
}

function isStarterId(value: unknown): value is StarterId {
  return typeof value === 'string' && value in STARTER_MAP;
}

function isRogueCardId(value: unknown): value is RogueCardId {
  return typeof value === 'string' && value in ROGUE_CARD_MAP;
}

function isBossId(value: unknown): value is BossId {
  return typeof value === 'string' && value in BOSS_DEFINITIONS;
}

function isNightContractId(value: unknown): value is NightContractId {
  return typeof value === 'string' && value in NIGHT_CONTRACTS;
}

function isTacticalItemId(value: unknown): value is TacticalItemId {
  return typeof value === 'string' && value in TACTICAL_MAP;
}

function sanitizeUpgrades(raw: unknown): Record<UpgradeId, number> {
  const result = createDefaultUpgrades();
  if (!raw || typeof raw !== 'object') {
    return result;
  }
  const source = raw as Record<string, unknown>;
  for (const key of Object.keys(result) as UpgradeId[]) {
    const def = UPGRADE_MAP[key];
    const parsed = toSafeNonNegInt(source[key], 0);
    result[key] = Math.min(def.maxLevel, parsed);
  }
  return result;
}

function sanitizePriceBoosts(raw: unknown): Record<PriceBoostId, number> {
  const result = createDefaultPriceBoosts();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }
  const source = raw as Record<string, unknown>;
  for (const key of Object.keys(PRICE_BOOST_MAP) as PriceBoostId[]) {
    result[key] = toSafeNonNegInt(source[key], 0);
  }
  return result;
}

function sanitizeTacticals(raw: unknown): TacticalItemId[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<TacticalItemId>();
  const clean: TacticalItemId[] = [];
  for (const entry of raw) {
    if (isTacticalItemId(entry) && !seen.has(entry)) {
      seen.add(entry);
      clean.push(entry);
    }
  }
  return clean;
}

function sanitizeShopMarket(raw: unknown): ShopMarketState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const src = raw as Record<string, unknown>;
  if (!Array.isArray(src.cardOffers)) {
    return null;
  }
  const cardOffers: ShopCardOffer[] = [];
  const seen = new Set<RogueCardId>();
  for (const entry of src.cardOffers) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    if (!isRogueCardId(obj.cardId) || seen.has(obj.cardId)) continue;
    seen.add(obj.cardId);
    const def = ROGUE_CARD_MAP[obj.cardId];
    cardOffers.push({
      cardId: obj.cardId,
      price: Math.max(10, toSafeMoney(obj.price, def.shopPrice)),
      sold: Boolean(obj.sold),
    });
  }
  if (cardOffers.length === 0) {
    return null;
  }
  return {
    cardOffers,
    rerollCount: toSafeNonNegInt(src.rerollCount, 0),
    rerollCost: Math.max(10, toSafeMoney(src.rerollCost, 30)),
    boughtTacticals: sanitizeTacticals(src.boughtTacticals),
  };
}

function sanitizeMetaTalents(raw: unknown): Record<MetaTalentId, number> {
  const result = createDefaultMetaTalents();
  if (!raw || typeof raw !== 'object') {
    return result;
  }
  const source = raw as Record<string, unknown>;
  for (const key of Object.keys(result) as MetaTalentId[]) {
    const def = META_TALENT_MAP[key];
    const parsed = toSafeNonNegInt(source[key], 0);
    result[key] = Math.min(def.maxLevel, parsed);
  }
  return result;
}

function sanitizeCards(raw: unknown): Partial<Record<RogueCardId, number>> {
  const result: Partial<Record<RogueCardId, number>> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }
  const source = raw as Record<string, unknown>;
  const entries: Array<{ id: RogueCardId; stacks: number; order: number }> = [];
  let order = 0;
  for (const [key, val] of Object.entries(source)) {
    if (!isRogueCardId(key)) continue;
    const def = ROGUE_CARD_MAP[key];
    const stacks = Math.min(def.maxStacks, toSafeNonNegInt(val, 0));
    if (stacks > 0) {
      entries.push({ id: key, stacks, order: order++ });
    }
  }
  if (entries.length > MAX_CORE_CARD_SLOTS) {
    entries.sort((a, b) => (b.stacks !== a.stacks ? b.stacks - a.stacks : a.order - b.order));
  }
  for (const entry of entries.slice(0, MAX_CORE_CARD_SLOTS)) {
    result[entry.id] = entry.stacks;
  }
  return result;
}

function sanitizeBossList(raw: unknown): BossId[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<BossId>();
  const clean: BossId[] = [];
  for (const entry of raw) {
    if (isBossId(entry) && !seen.has(entry)) {
      seen.add(entry);
      clean.push(entry);
    }
  }
  return clean;
}

function sanitizeUnlockedStarters(raw: unknown): StarterId[] {
  const seen = new Set<StarterId>();
  const clean: StarterId[] = [];
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (isStarterId(entry) && !seen.has(entry)) {
        seen.add(entry);
        clean.push(entry);
      }
    }
  }
  if (!seen.has('classic_flame')) {
    clean.unshift('classic_flame');
  }
  return clean;
}

function sanitizeUnlockedLegendaries(raw: unknown): RogueCardId[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<RogueCardId>();
  const clean: RogueCardId[] = [];
  for (const entry of raw) {
    if (isRogueCardId(entry) && ROGUE_CARD_MAP[entry].bossUnlock && !seen.has(entry)) {
      seen.add(entry);
      clean.push(entry);
    }
  }
  return clean;
}

function sanitizeAchievements(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string' && entry.length > 0 && !seen.has(entry)) {
      seen.add(entry);
      clean.push(entry);
    }
  }
  return clean;
}

function sanitizeDraftState(raw: unknown): DraftState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const src = raw as Record<string, unknown>;
  if (!Array.isArray(src.options)) {
    return null;
  }
  const options: RogueCardId[] = [];
  const seen = new Set<RogueCardId>();
  for (const opt of src.options) {
    if (isRogueCardId(opt) && !seen.has(opt)) {
      seen.add(opt);
      options.push(opt);
    }
  }
  if (options.length === 0) {
    return null;
  }
  return {
    options,
    rerollCount: toSafeNonNegInt(src.rerollCount, 0),
    freeRerollsLeft: toSafeNonNegInt(src.freeRerollsLeft, 0),
    rerollCost: Math.max(15, toSafeNonNegInt(src.rerollCost, 30)),
    pickedCardId: isRogueCardId(src.pickedCardId) ? src.pickedCardId : null,
  };
}

function sanitizeContractOffer(raw: unknown): ContractOfferState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const src = raw as Record<string, unknown>;
  if (!Array.isArray(src.options) || src.options.length < 2) {
    return null;
  }
  const opt0 = src.options[0];
  const opt1 = src.options[1];
  if (!isNightContractId(opt0) || !isNightContractId(opt1)) {
    return null;
  }
  return {
    nextDay: Math.max(1, toSafeNonNegInt(src.nextDay, 2)),
    isBossNight: Boolean(src.isBossNight),
    bossId: isBossId(src.bossId) ? src.bossId : null,
    options: [opt0, opt1],
  };
}

function sanitizePendingStep(value: unknown): ActiveRunSave['pendingStep'] {
  if (value === 'draft' || value === 'shop' || value === 'contract' || value === 'playing') {
    return value;
  }
  return 'playing';
}

function sanitizeActiveRun(raw: unknown): ActiveRunSave | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const src = raw as Record<string, unknown>;
  if (!src.active) {
    return null;
  }
  const maxHearts = Math.min(10, Math.max(1, toSafeNonNegInt(src.maxHearts, 3)));
  const hearts = Math.min(maxHearts, toSafeNonNegInt(src.hearts, maxHearts));
  const rawKingTier = toSafeNonNegInt(src.pigeonKingTier, 0);
  const rawWorkers = Math.min(3, toSafeNonNegInt(src.pigeonWorkers, 0));
  const pigeonKingTier = rawKingTier > 0 ? rawKingTier : rawWorkers >= 3 ? 1 : 0;
  const pigeonWorkers = pigeonKingTier > 0 ? 3 : rawWorkers;

  return {
    active: true,
    mode: sanitizeMode(src.mode),
    starterId: isStarterId(src.starterId) ? src.starterId : 'classic_flame',
    heat: sanitizeHeat(src.heat),
    day: Math.max(1, toSafeNonNegInt(src.day, 1)),
    money: toSafeMoney(src.money, 0),
    reputation: toSafeNonNegInt(src.reputation, 0),
    hearts,
    maxHearts,
    upgrades: sanitizeUpgrades(src.upgrades),
    cards: sanitizeCards(src.cards),
    priceBoosts: sanitizePriceBoosts(src.priceBoosts),
    activeTacticals: sanitizeTacticals(src.activeTacticals),
    pigeonWorkers,
    pigeonKingTier,
    activeContract: isNightContractId(src.activeContract) ? src.activeContract : null,
    bossesDefeated: sanitizeBossList(src.bossesDefeated),
    runMaxCombo: toSafeNonNegInt(src.runMaxCombo, 0),
    runTotalServed: toSafeNonNegInt(src.runTotalServed, 0),
    runTotalEarned: toSafeMoney(src.runTotalEarned, 0),
    runContractEmblems: toSafeNonNegInt(src.runContractEmblems, 0),
    pendingStep: sanitizePendingStep(src.pendingStep),
    draftState: sanitizeDraftState(src.draftState),
    shopMarket: sanitizeShopMarket(src.shopMarket),
    contractOffer: sanitizeContractOffer(src.contractOffer),
  };
}

function sanitizeMeta(raw: unknown, legacyHighestDay: number): MetaData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    // Graceful v1 -> v3 migration: grant welcome Star Emblems based on legacy highestDay
    const migrated = createInitialMeta();
    const welcomeEmblems = Math.min(60, Math.max(0, (legacyHighestDay - 1) * 8));
    migrated.starEmblems = welcomeEmblems;
    migrated.totalEmblemsEarned = welcomeEmblems;
    return migrated;
  }
  const src = raw as Record<string, unknown>;
  const unlockedStarters = sanitizeUnlockedStarters(src.unlockedStarters);
  const selectedStarter =
    isStarterId(src.selectedStarter) && unlockedStarters.includes(src.selectedStarter)
      ? src.selectedStarter
      : 'classic_flame';

  const starEmblems = toSafeNonNegInt(src.starEmblems, 0);
  const totalEmblemsEarned = Math.max(starEmblems, toSafeNonNegInt(src.totalEmblemsEarned, starEmblems));

  return {
    starEmblems,
    totalEmblemsEarned,
    unlockedStarters,
    selectedStarter,
    unlockedLegendaries: sanitizeUnlockedLegendaries(src.unlockedLegendaries),
    defeatedBossesEver: sanitizeBossList(src.defeatedBossesEver),
    talents: sanitizeMetaTalents(src.talents),
    selectedHeat: sanitizeHeat(src.selectedHeat),
    highestHeatCleared: Math.min(3, toSafeNonNegInt(src.highestHeatCleared, 0)),
    runsCompleted: toSafeNonNegInt(src.runsCompleted, 0),
    runsPlayed: toSafeNonNegInt(src.runsPlayed, 0),
  };
}

export function createInitialMeta(): MetaData {
  return {
    starEmblems: 0,
    totalEmblemsEarned: 0,
    unlockedStarters: ['classic_flame'],
    selectedStarter: 'classic_flame',
    unlockedLegendaries: [],
    defeatedBossesEver: [],
    talents: createDefaultMetaTalents(),
    selectedHeat: 0,
    highestHeatCleared: 0,
    runsCompleted: 0,
    runsPlayed: 0,
  };
}

export function createInitialSave(): SaveData {
  return {
    version: CURRENT_SAVE_VERSION,
    money: 0,
    reputation: 0,
    day: 1,
    highestDay: 1,
    endlessBestScore: 0,
    endlessBestCombo: 0,
    totalServed: 0,
    totalPerfects: 0,
    totalPigeonsShooed: 0,
    upgrades: createDefaultUpgrades(),
    achievements: [],
    muted: false,
    autoUltimate: true,
    difficulty: 'normal',
    customBgmUrl: '',
    meta: createInitialMeta(),
    activeRun: null,
  };
}

export function cloneSaveData(data: SaveData): SaveData {
  const src = (data ?? {}) as Partial<SaveData> & Record<string, unknown>;
  const sanitizedDay = Math.max(1, toSafeNonNegInt(src.day, 1));
  const sanitizedHighest = Math.max(sanitizedDay, toSafeNonNegInt(src.highestDay, 1));
  return {
    version: CURRENT_SAVE_VERSION,
    money: toSafeMoney(src.money, 0),
    reputation: toSafeNonNegInt(src.reputation, 0),
    day: sanitizedDay,
    highestDay: sanitizedHighest,
    endlessBestScore: toSafeMoney(src.endlessBestScore, 0),
    endlessBestCombo: toSafeNonNegInt(src.endlessBestCombo, 0),
    totalServed: toSafeNonNegInt(src.totalServed, 0),
    totalPerfects: toSafeNonNegInt(src.totalPerfects, 0),
    totalPigeonsShooed: toSafeNonNegInt(src.totalPigeonsShooed, 0),
    upgrades: sanitizeUpgrades(src.upgrades),
    achievements: sanitizeAchievements(src.achievements),
    muted: Boolean(src.muted),
    autoUltimate: src.autoUltimate !== false,
    difficulty: sanitizeDifficulty(src.difficulty),
    customBgmUrl: typeof src.customBgmUrl === 'string' ? src.customBgmUrl : '',
    meta: sanitizeMeta(src.meta, sanitizedHighest),
    activeRun: sanitizeActiveRun(src.activeRun),
  };
}

export function loadSave(): SaveData {
  const storage = getStorage();
  if (!storage) {
    return createInitialSave();
  }
  try {
    const raw = storage.getItem(SAVE_STORAGE_KEY);
    if (!raw) {
      return createInitialSave();
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return createInitialSave();
    }
    return cloneSaveData(parsed as SaveData);
  } catch {
    return createInitialSave();
  }
}

export function saveGame(data: SaveData): void {
  const storage = getStorage();
  if (!storage) {
    return;
  }
  try {
    const clean = cloneSaveData(data);
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota or security errors in restricted contexts.
  }
}

export function resetSave(): SaveData {
  const fresh = createInitialSave();
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(SAVE_STORAGE_KEY);
      storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(fresh));
    } catch {
      // Ignore storage errors gracefully.
    }
  }
  return fresh;
}
