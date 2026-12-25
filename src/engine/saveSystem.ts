import { createDefaultUpgrades, UPGRADE_MAP } from '../config/gameData';
import type { DifficultyMode, SaveData, UpgradeId } from '../types/game';

export const SAVE_STORAGE_KEY = 'zhengxin_pixel_night_stall_v1';

const CURRENT_SAVE_VERSION = 1;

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

function toSafeNonNegInt(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, Math.floor(value));
}

function sanitizeDifficulty(value: unknown): DifficultyMode {
  return value === 'hard' ? 'hard' : 'normal';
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
    difficulty: 'normal',
    customBgmUrl: '',
  };
}

export function cloneSaveData(data: SaveData): SaveData {
  const sanitizedDay = Math.max(1, toSafeNonNegInt(data.day, 1));
  const sanitizedHighest = Math.max(sanitizedDay, toSafeNonNegInt(data.highestDay, 1));
  return {
    version: CURRENT_SAVE_VERSION,
    money: toSafeNonNegInt(data.money, 0),
    reputation: toSafeNonNegInt(data.reputation, 0),
    day: sanitizedDay,
    highestDay: sanitizedHighest,
    endlessBestScore: toSafeNonNegInt(data.endlessBestScore, 0),
    endlessBestCombo: toSafeNonNegInt(data.endlessBestCombo, 0),
    totalServed: toSafeNonNegInt(data.totalServed, 0),
    totalPerfects: toSafeNonNegInt(data.totalPerfects, 0),
    totalPigeonsShooed: toSafeNonNegInt(data.totalPigeonsShooed, 0),
    upgrades: sanitizeUpgrades(data.upgrades),
    achievements: sanitizeAchievements(data.achievements),
    muted: Boolean(data.muted),
    difficulty: sanitizeDifficulty(data.difficulty),
    customBgmUrl: typeof data.customBgmUrl === 'string' ? data.customBgmUrl : '',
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
