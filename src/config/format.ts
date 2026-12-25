/**
 * Clean Chinese big-number formatting for 《正新鸡排：像素深夜摊》 v5.0.
 * Formats hundreds -> thousands -> 万 -> 千万 -> 亿 with crisp readability
 * and guarantees ZERO scientific notation (never outputs "e+").
 */

export const MAX_SAFE_GAME_MONEY = 999_999_999_999; // 9999.99亿 (well under Number.MAX_SAFE_INTEGER)

function clampSafeNum(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.max(-MAX_SAFE_GAME_MONEY, Math.min(MAX_SAFE_GAME_MONEY, Math.round(raw)));
}

function trimTrailingZeros(str: string): string {
  if (!str.includes('.')) return str;
  return str.replace(/\.?0+$/, '');
}

/**
 * Format raw numeric amount into crisp Chinese unit string without currency symbol:
 * - 0..9999 -> "850", "1,500", "9,999" (or compact "1500" when compact=true)
 * - 10,000..99,999,999 -> "1.85万", "36.4万", "1280万"
 * - >= 100,000,000 -> "1.28亿", "25.6亿", "1200亿"
 */
export function formatCNNumber(raw: number, compact = false): string {
  const safe = clampSafeNum(raw);
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);

  if (abs < 10_000) {
    return `${sign}${compact ? String(abs) : abs.toLocaleString('en-US')}`;
  }

  if (abs < 100_000_000) {
    const wan = abs / 10_000;
    if (wan < 100) {
      return `${sign}${trimTrailingZeros(wan.toFixed(2))}万`;
    }
    if (wan < 1_000) {
      return `${sign}${trimTrailingZeros(wan.toFixed(1))}万`;
    }
    return `${sign}${Math.round(wan)}万`;
  }

  const yi = abs / 100_000_000;
  if (yi < 100) {
    return `${sign}${trimTrailingZeros(yi.toFixed(2))}亿`;
  }
  if (yi < 1_000) {
    return `${sign}${trimTrailingZeros(yi.toFixed(1))}亿`;
  }
  return `${sign}${Math.round(yi)}亿`;
}

/** Format currency amount as e.g. "¥1,500", "¥1.85万", "¥36.4万", "¥1.28亿" */
export function formatCNMoney(raw: number, compact = false): string {
  const safe = clampSafeNum(raw);
  if (safe < 0) {
    return `-¥${formatCNNumber(Math.abs(safe), compact)}`;
  }
  return `¥${formatCNNumber(safe, compact)}`;
}

/** Format signed currency delta as "+¥1.85万" or "-¥45" */
export function formatCNDelta(raw: number, compact = false): string {
  const safe = clampSafeNum(raw);
  if (safe > 0) return `+¥${formatCNNumber(safe, compact)}`;
  if (safe < 0) return `-¥${formatCNNumber(Math.abs(safe), compact)}`;
  return '¥0';
}

/** Format multiplier cleanly ("×2.5", "×18", "×125") */
export function formatMult(mult: number): string {
  if (!Number.isFinite(mult)) return '×1';
  if (mult >= 100) return `×${Math.round(mult)}`;
  if (mult >= 10) return `×${trimTrailingZeros(mult.toFixed(1))}`;
  return `×${trimTrailingZeros(mult.toFixed(2))}`;
}
