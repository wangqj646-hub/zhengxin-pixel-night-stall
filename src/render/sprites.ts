/**
 * Pure procedural pixel-art sprite engine for 《正新鸡排：像素深夜摊》.
 * Zero external image assets — every character, food, logo, mascot, and icon
 * is drawn on integer pixel grids for razor-sharp retro craft.
 */

import { SEASONINGS } from '../config/gameData';
import type {
  CustomerArchetypeId,
  CustomerMood,
  FoodKind,
  FryerQuality,
  PigeonState,
  RascalMischiefState,
  SeasoningKind,
} from '../types/game';
import { PALETTE, rgba } from './palette';

/**
 * Draw an ASCII pixel matrix using batched horizontal runs for speed and crispness.
 */
export function drawPixelMap(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rows: readonly string[],
  colors: Readonly<Record<string, string>>,
  scale = 1,
  flipX = false,
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const s = Math.max(1, Math.floor(scale));

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const len = row.length;
    let c = 0;
    while (c < len) {
      const ch = row[c];
      const color = colors[ch];
      if (!color) {
        c++;
        continue;
      }
      let end = c + 1;
      while (end < len && row[end] === ch) {
        end++;
      }
      const runLen = end - c;
      ctx.fillStyle = color;
      if (flipX) {
        ctx.fillRect(ix + (len - end) * s, iy + r * s, runLen * s, s);
      } else {
        ctx.fillRect(ix + c * s, iy + r * s, runLen * s, s);
      }
      c = end;
    }
  }
}

// ============================================================================
// 1. AUTHENTIC 正新鸡王 LOGO MEDALLION (24x24 & 12x12)
// Crimson ring, vivid yellow circle, 5-pointed crimson crown with ball tips,
// white rooster profile facing left, golden beak with red outline,
// red eye-patch + white eye + black pupil, red dangling wattle.
// ============================================================================

const LOGO_24_ROWS = [
  '.......KKKKKKKKKK.......',
  '.....KKRRRRRRRRRRKK.....',
  '...KKRRYYYYYYYYYYRRKK...',
  '..KRRYYyYYYYRYyYYYYRRK..',
  '.KRRYYyYRYYRRYRYyYYYRRK.',
  '.KRYYRYYRRYRRYRRYYRYYRK.',
  'KRYyYRRyRRRRRRRRyRRYyYRK',
  'KRYyYYRRRRRRRRRRRRYYyYRK',
  'KRYYYYYRRRRRRRRRRYYYYYRK',
  'KRYYYYYYWWWWWWWWYYYYYYRK',
  'KRYYYYYWWWRRRRWWWYYYYYRK',
  'KRYYYYWWWRWEWRWWWSYYYYRK',
  'KRYYRRWWWRRRRRWWWSYYYYRK',
  'KRWRBBBRWWWWWWWWWSYYYYRK',
  'KRYRRBBWWWWWWWWWWSSYYYRK',
  'KRYYRRRWWWWWWWWWWSSYYYRK',
  'KRYyYYRRWWWWWWWWWSSYYYRK',
  '.KRYYYRRWWWWWWWWWSSYYRK.',
  '.KRRYYYRWWWWWWWWSSSYYRK.',
  '..KRRYYYWWWWWWWSSYYRRK..',
  '...KKRRYYWWWWSSYYRRKK...',
  '.....KKRRRRRRRRRRKK.....',
  '.......KKKKKKKKKK.......',
] as const;

const LOGO_COLORS: Record<string, string> = {
  K: PALETTE.zxRedDeep,
  R: PALETTE.zxRed,
  r: PALETTE.zxRedLight,
  Y: PALETTE.zxYellow,
  y: PALETTE.zxYellowLight,
  W: PALETTE.zxWhite,
  S: PALETTE.zxCreamShade,
  B: '#FFB81C',
  E: '#11131C',
};

const LOGO_12_ROWS = [
  '...KKKKKK...',
  '.KKRRRRRRKK.',
  '.KRYYRRYYRK.',
  'KRYRRYRRYYRK',
  'KRYYRRRRYYRK',
  'KRYWWWRWWYRK',
  'KRBWWWEWWYRK',
  'KRBRWWWWWSRK',
  'KRYRWWWWWSRK',
  '.KRYWWWWSRK.',
  '.KKRRRRRRKK.',
  '...KKKKKK...',
] as const;

export function drawZhengxinLogo(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale = 1,
  compact = false,
  glowPulse = 0,
): void {
  const ix = Math.floor(cx);
  const iy = Math.floor(cy);

  if (glowPulse > 0) {
    const r = (compact ? 7 : 13) * scale;
    ctx.fillStyle = rgba(PALETTE.zxYellow, 0.18 + glowPulse * 0.14);
    ctx.fillRect(ix - r - 2, iy - r - 1, (r + 2) * 2, (r + 1) * 2);
  }

  if (compact) {
    drawPixelMap(ctx, ix - 6 * scale, iy - 6 * scale, LOGO_12_ROWS, LOGO_COLORS, scale);
  } else {
    drawPixelMap(ctx, ix - 12 * scale, iy - 12 * scale, LOGO_24_ROWS, LOGO_COLORS, scale);
  }
}

// ============================================================================
// 2. 正新鸡王 IP MASCOT / HELPER
// Plump white rooster, 5-point crimson ball-tipped crown, cool triangular
// black sunglasses (starry eyes in FEVER!), flowing crimson royal cape with
// yellow collar trim, yellow chicken feet, animated flapping wings.
// ============================================================================

export function drawChickenKingMascot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  time: number,
  fever: boolean,
  animTimer: number,
  helperLevel = 1,
): void {
  const s = Math.max(1, Math.floor(scale));
  const bob = Math.round(Math.sin(time * (animTimer > 0 ? 14 : 4.5)) * (animTimer > 0 ? 2 : 1));
  const ix = Math.floor(x);
  const iy = Math.floor(y) + bob * s;
  const wingUp = animTimer > 0 ? Math.floor(time * 16) % 2 === 0 : Math.floor(time * 4) % 2 === 0;
  const capeShift = Math.round(Math.sin(time * 6) * 1);

  // Soft organic radial glow + twinkling pixel stars (lv2+, lv3 launcher halo, or fever)
  if (helperLevel >= 2 || fever) {
    const auraColor = fever
      ? PALETTE.neonPink
      : helperLevel >= 3
        ? PALETTE.ultGold
        : PALETTE.zxYellow;
    const pulse = 0.5 + 0.5 * Math.sin(time * 7);
    const gcx = ix + 11 * s;
    const gcy = iy + 14 * s;
    if (typeof ctx.createRadialGradient === 'function') {
      const grad = ctx.createRadialGradient(
        gcx,
        gcy,
        2 * s,
        gcx,
        gcy,
        (helperLevel >= 3 ? 19 : 15) * s,
      );
      grad.addColorStop(0, rgba(auraColor, (helperLevel >= 3 ? 0.34 : 0.24) + pulse * 0.12));
      grad.addColorStop(0.55, rgba(auraColor, (helperLevel >= 3 ? 0.15 : 0.08) + pulse * 0.06));
      grad.addColorStop(1, rgba(auraColor, 0));
      ctx.fillStyle = grad;
      const boxPad = helperLevel >= 3 ? 7 : 4;
      ctx.fillRect(ix - boxPad * s, iy - (boxPad - 2) * s, (22 + boxPad * 2) * s, (24 + boxPad * 2) * s);
    }

    // Lv.3 Golden Delivery-Launcher Halo Ring behind crown & shoulders!
    if (helperLevel >= 3) {
      const haloStep = Math.floor(time * 10) % 2;
      const ringCol = haloStep === 0 ? PALETTE.zxYellowLight : PALETTE.ultGold;
      // Stepped pixel ring around upper back
      ctx.fillStyle = ringCol;
      ctx.fillRect(ix + 5 * s, iy - 3 * s, 12 * s, 1 * s);
      ctx.fillRect(ix + 2 * s, iy - 2 * s, 3 * s, 1 * s);
      ctx.fillRect(ix + 17 * s, iy - 2 * s, 3 * s, 1 * s);
      ctx.fillRect(ix, iy - 1 * s, 2 * s, 3 * s);
      ctx.fillRect(ix + 20 * s, iy - 1 * s, 2 * s, 3 * s);
      ctx.fillRect(ix - 2 * s, iy + 2 * s, 2 * s, 8 * s);
      ctx.fillRect(ix + 22 * s, iy + 2 * s, 2 * s, 8 * s);
      // Glowing cyan-gold launcher wing nodes
      ctx.fillStyle = PALETTE.neonCyan;
      ctx.fillRect(ix - 2 * s, iy + (4 + haloStep) * s, 2 * s, 2 * s);
      ctx.fillRect(ix + 22 * s, iy + (5 - haloStep) * s, 2 * s, 2 * s);
    }

    // Crisp twinkling golden pixel cross-sparkles orbiting crown/cape
    const twinkle = Math.floor(time * 8) % 2 === 0;
    const spCol = fever ? PALETTE.zxWhite : PALETTE.zxYellowLight;
    ctx.fillStyle = spCol;
    const sx1 = ix + (twinkle ? 0 : 1) * s;
    const sy1 = iy + (twinkle ? 3 : 5) * s;
    ctx.fillRect(sx1, sy1 + s, 3 * s, s);
    ctx.fillRect(sx1 + s, sy1, s, 3 * s);

    const sx2 = ix + (twinkle ? 20 : 19) * s;
    const sy2 = iy + (twinkle ? 6 : 3) * s;
    ctx.fillRect(sx2, sy2 + s, 3 * s, s);
    ctx.fillRect(sx2 + s, sy2, s, 3 * s);
  }

  // Flowing crimson royal cape behind body (with dynamic flutter)
  const capeX = ix + (1 + capeShift) * s;
  ctx.fillStyle = PALETTE.zxRedDeep;
  ctx.fillRect(capeX - 1 * s, iy + 14 * s, 22 * s, 12 * s);
  ctx.fillStyle = PALETTE.zxRed;
  ctx.fillRect(capeX, iy + 14 * s, 20 * s, 11 * s);
  ctx.fillStyle = PALETTE.zxRedDark;
  ctx.fillRect(capeX + 2 * s, iy + 17 * s, 3 * s, 7 * s);
  ctx.fillRect(capeX + 15 * s, iy + 17 * s, 3 * s, 7 * s);
  ctx.fillStyle = helperLevel >= 3 && Math.floor(time * 10) % 2 === 0 ? PALETTE.zxYellowLight : PALETTE.zxYellow;
  ctx.fillRect(capeX + 1 * s, iy + 24 * s, 18 * s, helperLevel >= 3 ? 2 * s : 1 * s);

  // 5-pointed crimson ball-tipped crown
  const crownRows = [
    '......R......',
    '...R..R..R...',
    '.R.R.RRR.R.R.',
    '.RRRRRRRRRRR.',
    '..RRRRRRRRR..',
    '..YYYYYYYYY..',
  ];
  drawPixelMap(
    ctx,
    ix + 5 * s,
    iy,
    crownRows,
    {
      R: PALETTE.zxRed,
      Y: PALETTE.zxYellow,
    },
    s,
  );
  // Highlight dots on the 5 crown ball tips
  ctx.fillStyle = PALETTE.zxRedLight;
  ctx.fillRect(ix + 6 * s, iy + 2 * s, s, s);
  ctx.fillRect(ix + 8 * s, iy + 1 * s, s, s);
  ctx.fillRect(ix + 11 * s, iy, s, s);
  ctx.fillRect(ix + 14 * s, iy + 1 * s, s, s);
  ctx.fillRect(ix + 16 * s, iy + 2 * s, s, s);

  // Plump white rooster head + body silhouette
  const bodyRows = [
    '.....KKKKKKKK.....',
    '...KKWWWWWWWWKK...',
    '..KWWWWWWWWWWWWK..',
    '..KWWWWWWWWWWWWK..',
    '..KWWWWWWWWWWWWK..',
    '...KWWWWWWWWWWK...',
    '..KYYYYYYYYYYYYK..',
    '.KKYRRRRRRRRRRYKK.',
    '.KWWWWWWWWWWWWWWK.',
    'KWWWWWWWWWWWWWWWWK',
    'KWWWWWWWWWWWWWWWSK',
    'KWWWWWWWWWWWWWWWSK',
    'KWWWWWWSWWWWWWSSSK',
    '.KWWWWWWSSSSSSSWK.',
    '..KWWWWWWWWWWWWK..',
    '...KKWWWWWWWWKK...',
    '.....KKKKKKKK.....',
  ];
  drawPixelMap(
    ctx,
    ix + 2 * s,
    iy + 6 * s,
    bodyRows,
    {
      K: '#1B1E2E',
      W: PALETTE.zxWhite,
      S: '#D9E1F0',
      Y: PALETTE.zxYellow,
      R: PALETTE.zxRed,
    },
    s,
  );

  // Yellow royal cape clasp on chest
  ctx.fillStyle = PALETTE.zxYellow;
  ctx.fillRect(ix + 9 * s, iy + 13 * s, 4 * s, 2 * s);
  ctx.fillStyle = PALETTE.zxRedLight;
  ctx.fillRect(ix + 10 * s, iy + 13 * s, 2 * s, 1 * s);

  // Cool triangular black sunglasses OR starry eyes in FEVER!
  if (fever) {
    // Ecstatic wide starry golden eyes!
    ctx.fillStyle = '#121524';
    ctx.fillRect(ix + 6 * s, iy + 8 * s, 4 * s, 4 * s);
    ctx.fillRect(ix + 12 * s, iy + 8 * s, 4 * s, 4 * s);
    const starCol = Math.floor(time * 12) % 2 === 0 ? PALETTE.zxYellow : PALETTE.zxWhite;
    ctx.fillStyle = starCol;
    ctx.fillRect(ix + 7 * s, iy + 8 * s, 2 * s, 4 * s);
    ctx.fillRect(ix + 6 * s, iy + 9 * s, 4 * s, 2 * s);
    ctx.fillRect(ix + 13 * s, iy + 8 * s, 2 * s, 4 * s);
    ctx.fillRect(ix + 12 * s, iy + 9 * s, 4 * s, 2 * s);
  } else {
    // Iconic triangular cool black shades with cyan specular slash!
    const shadesRows = [
      'KKKKKKKKKKKK',
      'KGGGGKKGGGGK',
      '.KGGK..KGGK.',
      '..KK....KK..',
    ];
    drawPixelMap(
      ctx,
      ix + 5 * s,
      iy + 8 * s,
      shadesRows,
      {
        K: '#0E111C',
        G: '#1F2845',
      },
      s,
    );
    // Cyan cool lens gleam
    ctx.fillStyle = PALETTE.neonCyan;
    ctx.fillRect(ix + 6 * s, iy + 9 * s, 2 * s, s);
    ctx.fillRect(ix + 12 * s, iy + 9 * s, 2 * s, s);
  }

  // Golden beak & red wattle
  ctx.fillStyle = PALETTE.zxRed;
  ctx.fillRect(ix + 9 * s, iy + 11 * s, 4 * s, 3 * s);
  ctx.fillStyle = '#FFBE1A';
  ctx.fillRect(ix + 10 * s, iy + 11 * s, 2 * s, 2 * s);
  ctx.fillStyle = PALETTE.zxRedLight;
  ctx.fillRect(ix + 10 * s, iy + 13 * s, 2 * s, 2 * s);

  // Flapping wings (left & right)
  const wingOffset = wingUp ? -2 * s : 1 * s;
  // Left wing
  ctx.fillStyle = '#1B1E2E';
  ctx.fillRect(ix - 1 * s, iy + 15 * s + wingOffset, 4 * s, 5 * s);
  ctx.fillStyle = PALETTE.zxWhite;
  ctx.fillRect(ix, iy + 16 * s + wingOffset, 3 * s, 3 * s);
  // Right wing (waving higher!)
  const rightWingY = wingUp ? iy + 12 * s : iy + 16 * s;
  ctx.fillStyle = '#1B1E2E';
  ctx.fillRect(ix + 19 * s, rightWingY, 4 * s, 5 * s);
  ctx.fillStyle = PALETTE.zxWhite;
  ctx.fillRect(ix + 19 * s, rightWingY + 1 * s, 3 * s, 3 * s);

  // Cute golden-yellow chicken feet
  const footTap = Math.floor(time * 5) % 2;
  ctx.fillStyle = '#E08B0A';
  ctx.fillRect(ix + 7 * s, iy + 23 * s, 2 * s, 3 * s);
  ctx.fillRect(ix + 13 * s, iy + 23 * s, 2 * s, 3 * s);
  ctx.fillStyle = PALETTE.zxYellow;
  ctx.fillRect(ix + 5 * s, iy + (25 + (footTap === 0 ? 0 : -1)) * s, 5 * s, 2 * s);
  ctx.fillRect(ix + 12 * s, iy + (25 + (footTap === 1 ? 0 : -1)) * s, 5 * s, 2 * s);

  // Lv.3 Auto-Delivery Launcher: mini glowing flying kraft bag hovering beside him!
  if (helperLevel >= 3) {
    const bagFloat = Math.round(Math.sin(time * 8.5) * 2);
    const bx = ix + 20 * s;
    const by = iy + (4 + bagFloat) * s;
    // Golden speed trail streaks behind mini bag
    ctx.fillStyle = rgba(PALETTE.ultGold, 0.72);
    ctx.fillRect(bx - 3 * s, by + 2 * s, 3 * s, 1 * s);
    ctx.fillRect(bx - 2 * s, by + 5 * s, 2 * s, 1 * s);
    // Mini 正新 kraft delivery bag (7x8 scaled pixels)
    ctx.fillStyle = '#5C3A14';
    ctx.fillRect(bx, by, 7 * s, 8 * s);
    ctx.fillStyle = '#F2C97D';
    ctx.fillRect(bx + 1 * s, by + 1 * s, 5 * s, 6 * s);
    ctx.fillStyle = PALETTE.zxRed;
    ctx.fillRect(bx + 1 * s, by + 1 * s, 5 * s, 2 * s);
    ctx.fillStyle = PALETTE.zxYellow;
    ctx.fillRect(bx + 2 * s, by + 4 * s, 3 * s, 2 * s);
    // Wing sparkle on bag
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(bx + 5 * s, by - 1 * s, 2 * s, 1 * s);
  }
}

// ============================================================================
// 3. FOOD PIXEL SPRITES (All 7 Menu Items + Cook Stages + Seasoning Specks)
// ============================================================================

function getCookColors(quality: FryerQuality): {
  light: string;
  mid: string;
  dark: string;
  outline: string;
} {
  switch (quality) {
    case 'raw':
      return {
        light: PALETTE.cookRawLight,
        mid: PALETTE.cookRawMid,
        dark: PALETTE.cookRawDark,
        outline: '#594A36',
      };
    case 'good':
      return {
        light: PALETTE.cookGoodLight,
        mid: PALETTE.cookGoodMid,
        dark: PALETTE.cookGoodDark,
        outline: '#4D2505',
      };
    case 'perfect':
      return {
        light: PALETTE.cookPerfectLight,
        mid: PALETTE.cookPerfectMid,
        dark: PALETTE.cookPerfectDark,
        outline: '#5C2B04',
      };
    case 'overcooked':
      return {
        light: PALETTE.cookOverLight,
        mid: PALETTE.cookOverMid,
        dark: PALETTE.cookOverDark,
        outline: '#290E04',
      };
    case 'burnt':
      return {
        light: PALETTE.cookBurntLight,
        mid: PALETTE.cookBurntMid,
        dark: PALETTE.cookBurntDark,
        outline: '#090606',
      };
  }
}

const CUTLET_ROWS = [
  '.....KKKKKKKKK......',
  '...KKLLLLLLLLLKK....',
  '..KLLMMMMMLMMMMMK...',
  '.KLMMMLMMMMMMMLMMK..',
  'KLMMLMMMMMMMMMLMMMK.',
  'KLMMMMMMMLMMMMMMMDK.',
  'KMMMLMMMMMMMMMLMMDK.',
  'KMMMMMMMMMMMLMMMMDK.',
  '.KMMMDMMMMMMMDMMDK..',
  '..KMMMDMMMMMDMMDK...',
  '...KKDDDDDDDDDKK....',
  '.....KKKKKKKKK......',
] as const;

const DRUMSTICK_ROWS = [
  '........KKKKKKK...',
  '......KKLLLLLLLKK.',
  '.....KLLMMMMMLMMMK',
  '....KLMMMLMMMMMMDK',
  'KKK.KMMMMMMMMMLMDK',
  'KWWKKMMMLMMMMMMMDK',
  'KWWKKMMMMMMMMMMMDK',
  'KKK..KMMMDMMMMMDK.',
  '......KKDDDDDDDKK.',
  '........KKKKKKK...',
] as const;

const NUGGETS_ROWS = [
  '..KKKKK.....KKKKK.',
  '.KLLLLLK...KLLLLLK',
  'KLMMMMMDK.KLMMMMDK',
  'KMMMLMMDK.KMMMLMDK',
  '.KDDDDDK...KDDDDK.',
  '..KKKKK.KKKKKKK...',
  '.......KLLLLLLLK..',
  '......KLMMMLMMMDK.',
  '......KMMMMMMMMDK.',
  '.......KDDDDDDDK..',
  '........KKKKKKK...',
] as const;

const BURGER_ROWS = [
  '....KKKKKKKKKK....',
  '..KKBBBBBBBBBBKK..',
  '.KBBSSBBBBSBBBBBK.',
  'KBBBBBBBBBBBBBBBDK',
  'KKKKKKKKKKKKKKKKKK',
  'KGGgGGgGGgGGgGGgGK',
  'KTTTTTTTTTTTTTTTTK',
  'KLLMMMMMMMMMMMMMDK',
  'KMMMMMMMMMMMMMMMDK',
  'KKKKKKKKKKKKKKKKKK',
  '.KBBBBBBBBBBBBBDK.',
  '..KKKKKKKKKKKKKK..',
] as const;

const SAUSAGE_ROWS = [
  '.....KKKKKKKKKKKK...',
  '...KKLLLLLLLLLLLLK..',
  '..KLLMMSSMMSSMMSSMK.',
  'KKKMMMSMMMSMMMSMMDK.',
  'KWWMMMMSSMMSSMMSSDK.',
  'KKKDDDDDDDDDDDDDDK..',
  '...KKKKKKKKKKKKKK...',
] as const;

const DRINK_CUP_ROWS = [
  '......KK....',
  '.....KSSK...',
  '..KKKKKKKK..',
  '.KIIIIIIIIK.',
  'KKKKKKKKKKKK',
  '.KLLLLLLLLK.',
  '.KLLCCCCLLK.',
  '.KLMMMMMMLK.',
  '.KRRRRRRRRK.',
  '.KYYYYYYYYK.',
  '.KMMMMMMMMK.',
  '..KMMMMMMK..',
  '..KDDDDDDK..',
  '...KKKKKK...',
] as const;

export interface FoodSpriteOptions {
  quality?: FryerQuality;
  seasoning?: SeasoningKind | null;
  scale?: number;
  sparkleTime?: number;
  phoenixCrisp?: boolean;
}

export function drawFoodSprite(
  ctx: CanvasRenderingContext2D,
  kind: FoodKind,
  cx: number,
  cy: number,
  opts: FoodSpriteOptions = {},
): void {
  const {
    quality = 'perfect',
    seasoning = null,
    scale = 1,
    sparkleTime = 0,
    phoenixCrisp = false,
  } = opts;
  const s = Math.max(1, Math.floor(scale));

  if (kind === 'cutlet' || kind === 'drumstick' || kind === 'nuggets') {
    const c = phoenixCrisp
      ? {
          light: PALETTE.phoenixGold,
          mid: PALETTE.phoenixOrange,
          dark: '#3D1308',
          outline: '#170704',
        }
      : getCookColors(quality);
    const palette: Record<string, string> = {
      K: c.outline,
      L: c.light,
      M: c.mid,
      D: c.dark,
      W: PALETTE.zxWhite,
    };
    const rows =
      kind === 'cutlet' ? CUTLET_ROWS : kind === 'drumstick' ? DRUMSTICK_ROWS : NUGGETS_ROWS;
    const w = rows[0].length * s;
    const h = rows.length * s;
    const ox = Math.floor(cx - w / 2);
    const oy = Math.floor(cy - h / 2);
    drawPixelMap(ctx, ox, oy, rows, palette, s);

    // Seasoning powder granules visibly sprinkled on top!
    if (seasoning) {
      drawSeasoningSpecks(ctx, ox + 3 * s, oy + 2 * s, w - 6 * s, h - 4 * s, seasoning, s);
    }

    // Golden crisp sparkle for perfect quality (or blazing phoenix embers!)
    if ((quality === 'perfect' || phoenixCrisp) && sparkleTime > 0) {
      const blink = Math.floor(sparkleTime * (phoenixCrisp ? 10 : 7)) % 2 === 0;
      ctx.fillStyle = phoenixCrisp ? (blink ? PALETTE.phoenixGold : PALETTE.zxWhite) : PALETTE.zxWhite;
      if (blink) {
        ctx.fillRect(ox + 3 * s, oy + 1 * s, s, 3 * s);
        ctx.fillRect(ox + 2 * s, oy + 2 * s, 3 * s, s);
      } else {
        ctx.fillRect(ox + w - 5 * s, oy + 2 * s, s, 3 * s);
        ctx.fillRect(ox + w - 6 * s, oy + 3 * s, 3 * s, s);
      }
      if (phoenixCrisp) {
        ctx.fillStyle = PALETTE.phoenixOrange;
        ctx.fillRect(ox + Math.floor(w * 0.45), oy - s, 2 * s, 2 * s);
      }
    }
    return;
  }

  if (kind === 'burger') {
    const c = getCookColors(quality === 'raw' ? 'perfect' : quality);
    const w = BURGER_ROWS[0].length * s;
    const h = BURGER_ROWS.length * s;
    drawPixelMap(
      ctx,
      Math.floor(cx - w / 2),
      Math.floor(cy - h / 2),
      BURGER_ROWS,
      {
        K: '#3B1D08',
        B: PALETTE.bunMid,
        S: PALETTE.zxCream,
        D: PALETTE.bunDark,
        G: PALETTE.lettuceLight,
        g: PALETTE.lettuceDark,
        T: PALETTE.tomatoRed,
        L: c.light,
        M: c.mid,
      },
      s,
    );
    return;
  }

  if (kind === 'sausage') {
    const w = SAUSAGE_ROWS[0].length * s;
    const h = SAUSAGE_ROWS.length * s;
    drawPixelMap(
      ctx,
      Math.floor(cx - w / 2),
      Math.floor(cy - h / 2),
      SAUSAGE_ROWS,
      {
        K: '#4A120A',
        L: PALETTE.sausageLight,
        M: PALETTE.sausageMid,
        D: PALETTE.sausageDark,
        S: PALETTE.sausageScore,
        W: '#E8C88E',
      },
      s,
    );
    return;
  }

  // Drinks: plum_juice or lemon_tea
  const isPlum = kind === 'plum_juice';
  const w = DRINK_CUP_ROWS[0].length * s;
  const h = DRINK_CUP_ROWS.length * s;
  drawPixelMap(
    ctx,
    Math.floor(cx - w / 2),
    Math.floor(cy - h / 2),
    DRINK_CUP_ROWS,
    {
      K: '#1B1F36',
      S: PALETTE.zxRedLight,
      I: PALETTE.iceLight,
      L: isPlum ? PALETTE.plumLight : PALETTE.lemonLight,
      C: isPlum ? PALETTE.iceMid : '#FFF578',
      M: isPlum ? PALETTE.plumMid : PALETTE.lemonMid,
      D: isPlum ? PALETTE.plumDark : PALETTE.lemonDark,
      R: PALETTE.zxRed,
      Y: PALETTE.zxYellow,
    },
    s,
  );
}

export function drawSeasoningSpecks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  seasoning: SeasoningKind,
  scale = 1,
): void {
  const def = SEASONINGS[seasoning];
  const s = Math.max(1, Math.floor(scale));
  const offsets: ReadonlyArray<[number, number, boolean]> = [
    [0.15, 0.2, false],
    [0.35, 0.15, true],
    [0.58, 0.28, false],
    [0.78, 0.22, true],
    [0.24, 0.52, true],
    [0.48, 0.56, false],
    [0.72, 0.58, false],
    [0.36, 0.78, false],
    [0.62, 0.76, true],
  ];
  for (const [ox, oy, isAccent] of offsets) {
    ctx.fillStyle = isAccent ? def.accent : def.color;
    ctx.fillRect(Math.floor(x + ox * w), Math.floor(y + oy * h), s, s);
  }
}

/**
 * Draw authentic kraft-yellow 正新鸡排 delivery paper bag with mini Chicken King medallion!
 */
export function drawDeliveryBag(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale = 1,
): void {
  const s = Math.max(1, Math.floor(scale));
  const ix = Math.floor(cx - 7 * s);
  const iy = Math.floor(cy - 8 * s);

  // Folded jagged paper bag top
  ctx.fillStyle = '#734B1D';
  ctx.fillRect(ix, iy, 14 * s, 16 * s);
  ctx.fillStyle = '#E8BE74';
  ctx.fillRect(ix + s, iy + s, 12 * s, 14 * s);
  // Crisp red-yellow stripe on top fold
  ctx.fillStyle = PALETTE.zxRed;
  ctx.fillRect(ix + s, iy + 2 * s, 12 * s, 2 * s);
  ctx.fillStyle = PALETTE.zxYellow;
  ctx.fillRect(ix + s, iy + 4 * s, 12 * s, s);
  // Subtle bag side crease
  ctx.fillStyle = '#C99B51';
  ctx.fillRect(ix + 11 * s, iy + 5 * s, 2 * s, 10 * s);

  // Mini 正新 medallion printed on the bag center!
  ctx.fillStyle = PALETTE.zxRed;
  ctx.fillRect(ix + 4 * s, iy + 7 * s, 6 * s, 6 * s);
  ctx.fillStyle = PALETTE.zxYellow;
  ctx.fillRect(ix + 5 * s, iy + 8 * s, 4 * s, 4 * s);
  ctx.fillStyle = PALETTE.zxWhite;
  ctx.fillRect(ix + 6 * s, iy + 9 * s, 2 * s, 2 * s);
}

// ============================================================================
// 4. ALL 8 DISTINCT CUSTOMER ARCHETYPE PIXEL PORTRAITS
// Each ~24x28 pixels with unique silhouette, outfit, props & dynamic moods!
// ============================================================================

interface ArchetypeStyle {
  skin: string;
  skinShade: string;
  hair: string;
  hairLight: string;
  shirt: string;
  shirtAccent: string;
}

const ARCHETYPE_STYLES: Record<CustomerArchetypeId, ArchetypeStyle> = {
  coder: {
    skin: '#F5CCA8',
    skinShade: '#D9A782',
    hair: '#1D2233',
    hairLight: '#36415E',
    shirt: '#233254',
    shirtAccent: '#36E5F5',
  },
  rider: {
    skin: '#EDBC92',
    skinShade: '#C9956D',
    hair: '#2B221D',
    hairLight: '#4A3B32',
    shirt: '#F2C12E',
    shirtAccent: '#1D3354',
  },
  vlogger: {
    skin: '#FFE0C8',
    skinShade: '#E6B89A',
    hair: '#4D2338',
    hairLight: '#853D62',
    shirt: '#FF709E',
    shirtAccent: '#FFF2CC',
  },
  jogger: {
    skin: '#E6B287',
    skinShade: '#C28A61',
    hair: '#525A6B',
    hairLight: '#8F9BB3',
    shirt: '#2A72B5',
    shirtAccent: '#FFFDF5',
  },
  student: {
    skin: '#FFE2CC',
    skinShade: '#E3B99D',
    hair: '#1F1B2E',
    hairLight: '#3D355C',
    shirt: '#264385',
    shirtAccent: '#FFFDF5',
  },
  tipsy: {
    skin: '#F5BFA1',
    skinShade: '#D99375',
    hair: '#2E231E',
    hairLight: '#523F36',
    shirt: '#E8EDF5',
    shirtAccent: '#D92B36',
  },
  superfan: {
    skin: '#F7CCA6',
    skinShade: '#D6A37A',
    hair: '#261D19',
    hairLight: '#4A3930',
    shirt: PALETTE.zxRed,
    shirtAccent: PALETTE.zxYellow,
  },
  critic: {
    skin: '#E8C5AD',
    skinShade: '#C49C82',
    hair: '#14161F',
    hairLight: '#2E344A',
    shirt: '#1B1E2B',
    shirtAccent: '#B81425',
  },
  boss_student: {
    skin: '#FFDCC2',
    skinShade: '#E0B292',
    hair: '#1A2036',
    hairLight: '#364473',
    shirt: '#1D7FA3',
    shirtAccent: '#FFE41E',
  },
  boss_overtime: {
    skin: '#E8CCB8',
    skinShade: '#C4A18B',
    hair: '#1A1826',
    hairLight: '#3A3452',
    shirt: '#DFE6F2',
    shirtAccent: '#B362FF',
  },
  boss_rascal: {
    skin: '#FFE0C4',
    skinShade: '#E3B491',
    hair: '#3B2314',
    hairLight: '#6B4226',
    shirt: '#FF4E88',
    shirtAccent: '#FFE41E',
  },
};

export function drawCustomerSprite(
  ctx: CanvasRenderingContext2D,
  archetype: CustomerArchetypeId,
  x: number,
  y: number,
  mood: CustomerMood,
  time: number,
  isRain: boolean,
  pulseTimer: number,
  scale = 1,
): void {
  const s = Math.max(1, Math.floor(scale));
  const style = ARCHETYPE_STYLES[archetype];
  const speed =
    archetype === 'boss_rascal'
      ? 10.5
      : mood === 'impatient' || mood === 'angry'
        ? 9
        : mood === 'ecstatic'
          ? 11
          : 3.6;
  const amp = mood === 'ecstatic' || archetype === 'boss_rascal' ? 2 : 1;
  const bob = Math.round(Math.sin(time * speed + (archetype.length % 5)) * amp);
  const sway = archetype === 'tipsy' ? Math.round(Math.sin(time * 3.2) * 1.4) : 0;

  const ix = Math.floor(x) + sway * s;
  const iy = Math.floor(y) + bob * s;

  // Translucent rain umbrella tucked behind customer when raining
  if (isRain) {
    ctx.fillStyle = rgba(PALETTE.neonCyan, 0.28);
    ctx.fillRect(ix - 3 * s, iy - 4 * s, 28 * s, 5 * s);
    ctx.fillStyle = rgba('#D8F6FF', 0.45);
    ctx.fillRect(ix - 1 * s, iy - 5 * s, 24 * s, 2 * s);
    ctx.fillStyle = '#52688F';
    ctx.fillRect(ix + 21 * s, iy + 1 * s, 1 * s, 14 * s);
  }

  // Boss unit backpack peeking behind shoulders for boss_student!
  if (archetype === 'boss_student') {
    ctx.fillStyle = '#141724';
    ctx.fillRect(ix, iy + 15 * s, 22 * s, 11 * s);
    ctx.fillStyle = '#D95A2B';
    ctx.fillRect(ix + 1 * s, iy + 16 * s, 20 * s, 9 * s);
    ctx.fillStyle = '#FF8C42';
    ctx.fillRect(ix + 1 * s, iy + 16 * s, 3 * s, 4 * s);
    ctx.fillRect(ix + 18 * s, iy + 16 * s, 3 * s, 4 * s);
  }

  // Match flash glow when item matches!
  if (pulseTimer > 0) {
    ctx.fillStyle = rgba(PALETTE.zxYellow, Math.min(0.45, pulseTimer * 0.6));
    ctx.fillRect(ix - 2 * s, iy - 2 * s, 26 * s, 30 * s);
  }

  // --- TORSO / SHOULDERS (y + 18 .. y + 27) ---
  ctx.fillStyle = '#111524';
  ctx.fillRect(ix + 2 * s, iy + 17 * s, 18 * s, 11 * s);
  ctx.fillStyle = style.shirt;
  ctx.fillRect(ix + 3 * s, iy + 18 * s, 16 * s, 9 * s);

  // Archetype-specific outfit details
  if (archetype === 'coder') {
    // Hoodie strings & lanyard badge
    ctx.fillStyle = '#162038';
    ctx.fillRect(ix + 5 * s, iy + 18 * s, 12 * s, 3 * s);
    ctx.fillStyle = style.shirtAccent;
    ctx.fillRect(ix + 10 * s, iy + 20 * s, 2 * s, 4 * s);
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(ix + 9 * s, iy + 23 * s, 4 * s, 3 * s);
  } else if (archetype === 'rider') {
    // High-vis blue reflective chest band
    ctx.fillStyle = style.shirtAccent;
    ctx.fillRect(ix + 3 * s, iy + 21 * s, 16 * s, 3 * s);
    ctx.fillStyle = '#E8F7FF';
    ctx.fillRect(ix + 3 * s, iy + 22 * s, 16 * s, 1 * s);
  } else if (archetype === 'jogger') {
    // White gym towel draped around neck
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(ix + 5 * s, iy + 18 * s, 3 * s, 8 * s);
    ctx.fillRect(ix + 14 * s, iy + 18 * s, 3 * s, 8 * s);
    ctx.fillStyle = '#D1D9E8';
    ctx.fillRect(ix + 6 * s, iy + 24 * s, 2 * s, 2 * s);
  } else if (archetype === 'student') {
    // Sailor collar + red bow
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(ix + 5 * s, iy + 18 * s, 12 * s, 3 * s);
    ctx.fillStyle = PALETTE.zxRed;
    ctx.fillRect(ix + 9 * s, iy + 20 * s, 4 * s, 3 * s);
    // Backpack straps
    ctx.fillStyle = '#D99138';
    ctx.fillRect(ix + 4 * s, iy + 18 * s, 2 * s, 9 * s);
    ctx.fillRect(ix + 16 * s, iy + 18 * s, 2 * s, 9 * s);
  } else if (archetype === 'tipsy') {
    // Vest sides + crooked loosened red necktie
    ctx.fillStyle = '#2B3347';
    ctx.fillRect(ix + 3 * s, iy + 18 * s, 5 * s, 9 * s);
    ctx.fillRect(ix + 14 * s, iy + 18 * s, 5 * s, 9 * s);
    ctx.fillStyle = style.shirtAccent;
    ctx.fillRect(ix + 10 * s, iy + 18 * s, 2 * s, 3 * s);
    ctx.fillRect(ix + 11 * s, iy + 21 * s, 2 * s, 5 * s);
  } else if (archetype === 'superfan') {
    // Bright yellow 正新 star emblem on crimson tee
    ctx.fillStyle = PALETTE.zxYellow;
    ctx.fillRect(ix + 8 * s, iy + 20 * s, 6 * s, 5 * s);
    ctx.fillStyle = PALETTE.zxRed;
    ctx.fillRect(ix + 10 * s, iy + 21 * s, 2 * s, 3 * s);
  } else if (archetype === 'critic') {
    // Dramatic crimson scarf & upturned coat lapels
    ctx.fillStyle = style.shirtAccent;
    ctx.fillRect(ix + 6 * s, iy + 18 * s, 10 * s, 4 * s);
    ctx.fillRect(ix + 12 * s, iy + 21 * s, 3 * s, 6 * s);
  } else if (archetype === 'vlogger') {
    // Pastel jacket collar + sparkling ring-light phone prop on right!
    ctx.fillStyle = style.shirtAccent;
    ctx.fillRect(ix + 7 * s, iy + 18 * s, 8 * s, 4 * s);
  } else if (archetype === 'boss_student') {
    // Dorm oversized hoodie collar + white drawstrings + varsity yellow chest crest + backpack straps
    ctx.fillStyle = '#135773';
    ctx.fillRect(ix + 5 * s, iy + 18 * s, 12 * s, 3 * s);
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(ix + 8 * s, iy + 19 * s, 1 * s, 5 * s);
    ctx.fillRect(ix + 13 * s, iy + 19 * s, 1 * s, 5 * s);
    ctx.fillStyle = style.shirtAccent;
    ctx.fillRect(ix + 9 * s, iy + 22 * s, 4 * s, 3 * s);
    // Heavy dorm backpack straps
    ctx.fillStyle = '#B8431A';
    ctx.fillRect(ix + 4 * s, iy + 18 * s, 2 * s, 9 * s);
    ctx.fillRect(ix + 16 * s, iy + 18 * s, 2 * s, 9 * s);
  } else if (archetype === 'boss_overtime') {
    // Dark charcoal open blazer + crooked purple-crimson tie + employee lanyard
    ctx.fillStyle = '#222638';
    ctx.fillRect(ix + 3 * s, iy + 18 * s, 5 * s, 9 * s);
    ctx.fillRect(ix + 14 * s, iy + 18 * s, 5 * s, 9 * s);
    // Crooked loosened tie swaying slightly
    ctx.fillStyle = PALETTE.bossOvertimePurple;
    ctx.fillRect(ix + 10 * s, iy + 18 * s, 2 * s, 3 * s);
    ctx.fillStyle = '#FF3B5C';
    ctx.fillRect(ix + 11 * s, iy + 21 * s, 2 * s, 5 * s);
  } else if (archetype === 'boss_rascal') {
    // Bold yellow horizontal mischief stripes on bright pink tee + overalls straps!
    ctx.fillStyle = style.shirtAccent;
    ctx.fillRect(ix + 3 * s, iy + 20 * s, 16 * s, 2 * s);
    ctx.fillRect(ix + 3 * s, iy + 24 * s, 16 * s, 2 * s);
    ctx.fillStyle = '#295EC7';
    ctx.fillRect(ix + 5 * s, iy + 18 * s, 2 * s, 9 * s);
    ctx.fillRect(ix + 15 * s, iy + 18 * s, 2 * s, 9 * s);
  }

  // --- NECK & HEAD (y + 5 .. y + 18) ---
  ctx.fillStyle = style.skinShade;
  ctx.fillRect(ix + 9 * s, iy + 16 * s, 4 * s, 3 * s);

  // Head outline + face
  ctx.fillStyle = '#111524';
  ctx.fillRect(ix + 4 * s, iy + 5 * s, 14 * s, 12 * s);
  ctx.fillStyle = style.skin;
  ctx.fillRect(ix + 5 * s, iy + 6 * s, 12 * s, 10 * s);
  ctx.fillStyle = style.skinShade;
  ctx.fillRect(ix + 5 * s, iy + 14 * s, 12 * s, 2 * s);

  // --- HAIR & HEADGEAR (distinctive silhouette per archetype!) ---
  if (archetype === 'rider') {
    // Bright yellow delivery helmet with raised dark visor & cute ear nubs!
    ctx.fillStyle = '#111524';
    ctx.fillRect(ix + 3 * s, iy + 1 * s, 16 * s, 8 * s);
    ctx.fillStyle = '#FFD426';
    ctx.fillRect(ix + 4 * s, iy + 2 * s, 14 * s, 6 * s);
    // Cute little helmet ears
    ctx.fillRect(ix + 5 * s, iy, 3 * s, 2 * s);
    ctx.fillRect(ix + 14 * s, iy, 3 * s, 2 * s);
    // Raised glossy visor bar
    ctx.fillStyle = '#20304F';
    ctx.fillRect(ix + 5 * s, iy + 5 * s, 12 * s, 3 * s);
    ctx.fillStyle = PALETTE.neonCyan;
    ctx.fillRect(ix + 6 * s, iy + 6 * s, 4 * s, 1 * s);
  } else if (archetype === 'vlogger') {
    // Long flowing hair + stylish coral-pink beret!
    ctx.fillStyle = style.hair;
    ctx.fillRect(ix + 3 * s, iy + 6 * s, 3 * s, 12 * s);
    ctx.fillRect(ix + 16 * s, iy + 6 * s, 3 * s, 12 * s);
    ctx.fillRect(ix + 5 * s, iy + 5 * s, 12 * s, 3 * s);
    // Pink beret tilted right
    ctx.fillStyle = '#111524';
    ctx.fillRect(ix + 4 * s, iy + 1 * s, 15 * s, 5 * s);
    ctx.fillStyle = '#FF5C94';
    ctx.fillRect(ix + 5 * s, iy + 2 * s, 13 * s, 3 * s);
    ctx.fillStyle = '#FFA3C4';
    ctx.fillRect(ix + 7 * s, iy + 2 * s, 5 * s, 1 * s);
  } else if (archetype === 'jogger') {
    // Short spiky hair + bright red sweatband!
    ctx.fillStyle = style.hair;
    ctx.fillRect(ix + 4 * s, iy + 2 * s, 14 * s, 5 * s);
    ctx.fillStyle = style.hairLight;
    ctx.fillRect(ix + 6 * s, iy + 3 * s, 4 * s, 1 * s);
    ctx.fillRect(ix + 13 * s, iy + 3 * s, 3 * s, 1 * s);
    // Red headband
    ctx.fillStyle = PALETTE.zxRed;
    ctx.fillRect(ix + 4 * s, iy + 6 * s, 14 * s, 2 * s);
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(ix + 9 * s, iy + 6 * s, 4 * s, 1 * s);
  } else if (archetype === 'student') {
    // Cute twin pigtails + yellow hairclips!
    ctx.fillStyle = style.hair;
    ctx.fillRect(ix + 4 * s, iy + 3 * s, 14 * s, 5 * s);
    // Pigtails on sides
    ctx.fillRect(ix + 1 * s, iy + 7 * s, 3 * s, 8 * s);
    ctx.fillRect(ix + 18 * s, iy + 7 * s, 3 * s, 8 * s);
    // Yellow hairclips
    ctx.fillStyle = PALETTE.zxYellow;
    ctx.fillRect(ix + 3 * s, iy + 7 * s, 2 * s, 2 * s);
    ctx.fillRect(ix + 17 * s, iy + 7 * s, 2 * s, 2 * s);
  } else if (archetype === 'superfan') {
    // Authentic 正新 red-yellow fan crown headband!
    ctx.fillStyle = style.hair;
    ctx.fillRect(ix + 4 * s, iy + 4 * s, 14 * s, 4 * s);
    ctx.fillStyle = PALETTE.zxRed;
    ctx.fillRect(ix + 5 * s, iy + 1 * s, 2 * s, 4 * s);
    ctx.fillRect(ix + 10 * s, iy, 2 * s, 5 * s);
    ctx.fillRect(ix + 15 * s, iy + 1 * s, 2 * s, 4 * s);
    ctx.fillRect(ix + 5 * s, iy + 3 * s, 12 * s, 2 * s);
    ctx.fillStyle = PALETTE.zxYellow;
    ctx.fillRect(ix + 5 * s, iy + 5 * s, 12 * s, 2 * s);
  } else if (archetype === 'critic') {
    // Dramatic dark fedora hat with crimson hatband!
    ctx.fillStyle = '#0B0D14';
    ctx.fillRect(ix + 1 * s, iy + 5 * s, 20 * s, 3 * s);
    ctx.fillRect(ix + 5 * s, iy + 1 * s, 12 * s, 5 * s);
    ctx.fillStyle = '#272D42';
    ctx.fillRect(ix + 6 * s, iy + 2 * s, 10 * s, 2 * s);
    ctx.fillStyle = PALETTE.zxRed;
    ctx.fillRect(ix + 5 * s, iy + 4 * s, 12 * s, 1 * s);
  } else if (archetype === 'boss_student') {
    // Messy dorm spikes + bright college fighting headband with fluttering ribbon tail!
    ctx.fillStyle = style.hair;
    ctx.fillRect(ix + 4 * s, iy + 2 * s, 14 * s, 5 * s);
    ctx.fillRect(ix + 5 * s, iy + 1 * s, 3 * s, 2 * s);
    ctx.fillRect(ix + 11 * s, iy, 4 * s, 3 * s);
    ctx.fillStyle = style.hairLight;
    ctx.fillRect(ix + 7 * s, iy + 3 * s, 4 * s, 1 * s);
    // Vivid cyan-gold college headband + animated fluttering tail!
    ctx.fillStyle = PALETTE.bossStudentCyan;
    ctx.fillRect(ix + 4 * s, iy + 5 * s, 14 * s, 2 * s);
    ctx.fillStyle = PALETTE.zxYellow;
    ctx.fillRect(ix + 9 * s, iy + 5 * s, 4 * s, 2 * s);
    const tailWag = Math.floor(time * 9) % 2 === 0 ? 0 : 1;
    ctx.fillStyle = PALETTE.bossStudentCyan;
    ctx.fillRect(ix + 18 * s, iy + (5 + tailWag) * s, 3 * s, 2 * s);
    ctx.fillRect(ix + 20 * s, iy + (7 - tailWag) * s, 2 * s, 2 * s);
  } else if (archetype === 'boss_overtime') {
    // Disheveled frazzled overtime hair with crooked antenna cowlicks!
    ctx.fillStyle = style.hair;
    ctx.fillRect(ix + 4 * s, iy + 3 * s, 14 * s, 5 * s);
    ctx.fillRect(ix + 6 * s, iy + 1 * s, 2 * s, 3 * s);
    ctx.fillRect(ix + 13 * s, iy, 2 * s, 4 * s);
    ctx.fillRect(ix + 15 * s, iy + 1 * s, 2 * s, 2 * s);
    ctx.fillStyle = style.hairLight;
    ctx.fillRect(ix + 8 * s, iy + 4 * s, 5 * s, 1 * s);
  } else if (archetype === 'boss_rascal') {
    // Iconic BACKWARDS bright red baseball cap + spiky front bangs!
    ctx.fillStyle = '#111524';
    ctx.fillRect(ix + 3 * s, iy + 1 * s, 16 * s, 6 * s);
    ctx.fillStyle = PALETTE.zxRed;
    ctx.fillRect(ix + 4 * s, iy + 2 * s, 14 * s, 4 * s);
    // White front cap crest patch
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(ix + 8 * s, iy + 2 * s, 5 * s, 2 * s);
    // Backwards cap brim sticking right!
    ctx.fillStyle = '#111524';
    ctx.fillRect(ix + 17 * s, iy + 4 * s, 5 * s, 3 * s);
    ctx.fillStyle = PALETTE.zxRedLight;
    ctx.fillRect(ix + 17 * s, iy + 5 * s, 4 * s, 1 * s);
    // Spiky brown hair peeking under cap!
    ctx.fillStyle = style.hair;
    ctx.fillRect(ix + 5 * s, iy + 6 * s, 3 * s, 2 * s);
    ctx.fillRect(ix + 10 * s, iy + 6 * s, 3 * s, 2 * s);
    ctx.fillRect(ix + 14 * s, iy + 6 * s, 2 * s, 2 * s);
  } else {
    // Coder & Tipsy messy hair
    ctx.fillStyle = style.hair;
    ctx.fillRect(ix + 4 * s, iy + 3 * s, 14 * s, 5 * s);
    ctx.fillRect(ix + 6 * s, iy + 2 * s, 3 * s, 2 * s);
    ctx.fillRect(ix + 12 * s, iy + 2 * s, 4 * s, 2 * s);
    ctx.fillStyle = style.hairLight;
    ctx.fillRect(ix + 7 * s, iy + 4 * s, 5 * s, 1 * s);
  }

  // --- FACIAL EXPRESSION (eyes, brows, mouth, cheeks) ---
  if (archetype === 'tipsy' || archetype === 'boss_rascal') {
    // Rosy cheeks
    ctx.fillStyle = '#FF6E8A';
    ctx.fillRect(ix + 6 * s, iy + 11 * s, 2 * s, 2 * s);
    ctx.fillRect(ix + 14 * s, iy + 11 * s, 2 * s, 2 * s);
  }

  if (archetype === 'boss_overtime') {
    // Heavy purple-blue dark eyebags!
    ctx.fillStyle = '#533B7A';
    ctx.fillRect(ix + 6 * s, iy + 12 * s, 4 * s, 1 * s);
    ctx.fillRect(ix + 12 * s, iy + 12 * s, 4 * s, 1 * s);
  }

  if (mood === 'ecstatic') {
    // Sparkling gold eyes + big happy smile!
    ctx.fillStyle = PALETTE.zxYellow;
    ctx.fillRect(ix + 7 * s, iy + 9 * s, 2 * s, 2 * s);
    ctx.fillRect(ix + 13 * s, iy + 9 * s, 2 * s, 2 * s);
    ctx.fillStyle = '#732929';
    ctx.fillRect(ix + 9 * s, iy + 13 * s, 4 * s, 2 * s);
    ctx.fillStyle = '#FF7A8A';
    ctx.fillRect(ix + 10 * s, iy + 14 * s, 2 * s, 1 * s);
  } else if (mood === 'angry') {
    // Furrowed angry brows + frowning mouth
    ctx.fillStyle = '#12141F';
    ctx.fillRect(ix + 7 * s, iy + 10 * s, 2 * s, 2 * s);
    ctx.fillRect(ix + 13 * s, iy + 10 * s, 2 * s, 2 * s);
    ctx.fillStyle = '#5C1111';
    ctx.fillRect(ix + 6 * s, iy + 8 * s, 3 * s, 1 * s);
    ctx.fillRect(ix + 13 * s, iy + 8 * s, 3 * s, 1 * s);
    ctx.fillRect(ix + 9 * s, iy + 14 * s, 4 * s, 1 * s);
  } else if (archetype === 'boss_rascal') {
    // Cheeky mischievous toothy grin!
    ctx.fillStyle = '#12141F';
    ctx.fillRect(ix + 7 * s, iy + 9 * s, 2 * s, 2 * s);
    ctx.fillRect(ix + 13 * s, iy + 9 * s, 2 * s, 2 * s);
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(ix + 8 * s, iy + 13 * s, 6 * s, 2 * s);
    ctx.fillStyle = '#12141F';
    ctx.fillRect(ix + 9 * s, iy + 13 * s, 1 * s, 2 * s);
    ctx.fillRect(ix + 12 * s, iy + 13 * s, 1 * s, 2 * s);
  } else if (mood === 'impatient') {
    // Tense eyes + flat worried mouth
    ctx.fillStyle = '#12141F';
    ctx.fillRect(ix + 7 * s, iy + 10 * s, 2 * s, 2 * s);
    ctx.fillRect(ix + 13 * s, iy + 10 * s, 2 * s, 2 * s);
    ctx.fillStyle = '#6E453A';
    ctx.fillRect(ix + 9 * s, iy + 13 * s, 4 * s, 1 * s);
  } else if (mood === 'happy') {
    // Cheerful eyes + warm grin
    ctx.fillStyle = '#12141F';
    ctx.fillRect(ix + 7 * s, iy + 9 * s, 2 * s, 2 * s);
    ctx.fillRect(ix + 13 * s, iy + 9 * s, 2 * s, 2 * s);
    ctx.fillStyle = '#8F3E3E';
    ctx.fillRect(ix + 9 * s, iy + 13 * s, 4 * s, 1 * s);
    ctx.fillRect(ix + 8 * s, iy + 12 * s, 1 * s, 1 * s);
    ctx.fillRect(ix + 13 * s, iy + 12 * s, 1 * s, 1 * s);
  } else {
    // Waiting neutral expression
    ctx.fillStyle = '#12141F';
    ctx.fillRect(ix + 7 * s, iy + 10 * s, 2 * s, 2 * s);
    ctx.fillRect(ix + 13 * s, iy + 10 * s, 2 * s, 2 * s);
    ctx.fillStyle = '#7A4D3E';
    ctx.fillRect(ix + 10 * s, iy + 13 * s, 2 * s, 1 * s);
  }

  // Coder glasses (with cyan monitor glint!)
  if (archetype === 'coder') {
    ctx.fillStyle = '#111626';
    ctx.fillRect(ix + 6 * s, iy + 9 * s, 4 * s, 3 * s);
    ctx.fillRect(ix + 12 * s, iy + 9 * s, 4 * s, 3 * s);
    ctx.fillRect(ix + 10 * s, iy + 10 * s, 2 * s, 1 * s);
    ctx.fillStyle = PALETTE.neonCyan;
    ctx.fillRect(ix + 7 * s, iy + 10 * s, 2 * s, 1 * s);
    ctx.fillRect(ix + 13 * s, iy + 10 * s, 2 * s, 1 * s);
  }

  // Critic sharp glinting monocle!
  if (archetype === 'critic') {
    const glint = Math.floor(time * 4) % 3 === 0 ? PALETTE.zxYellow : PALETTE.zxWhite;
    ctx.fillStyle = glint;
    ctx.fillRect(ix + 12 * s, iy + 9 * s, 3 * s, 3 * s);
    ctx.fillStyle = '#111524';
    ctx.fillRect(ix + 13 * s, iy + 10 * s, 1 * s, 1 * s);
  }

  // Vlogger smartphone & ring-light selfie stick!
  if (archetype === 'vlogger') {
    ctx.fillStyle = '#20263B';
    ctx.fillRect(ix + 19 * s, iy + 14 * s, 2 * s, 11 * s);
    ctx.fillStyle = '#FFFDF5';
    ctx.fillRect(ix + 18 * s, iy + 9 * s, 4 * s, 5 * s);
    ctx.fillStyle = PALETTE.neonCyan;
    ctx.fillRect(ix + 19 * s, iy + 10 * s, 2 * s, 3 * s);
    // Live red recording dot pulsing!
    if (Math.floor(time * 5) % 2 === 0) {
      ctx.fillStyle = PALETTE.zxRedLight;
      ctx.fillRect(ix + 21 * s, iy + 8 * s, 2 * s, 2 * s);
    }
  }

  // Boss 2 Overtime Worker props: glowing laptop/coffee cup + crackling purple grudge sparks!
  if (archetype === 'boss_overtime') {
    // Glowing mini laptop tucked on right arm + hot coffee cup
    ctx.fillStyle = '#141929';
    ctx.fillRect(ix + 17 * s, iy + 17 * s, 6 * s, 7 * s);
    ctx.fillStyle = PALETTE.neonCyan;
    ctx.fillRect(ix + 18 * s, iy + 18 * s, 4 * s, 4 * s);
    ctx.fillStyle = '#C7D3E6';
    ctx.fillRect(ix + 17 * s, iy + 23 * s, 6 * s, 1 * s);
    // Crackling purple grudge sparks!
    const sparkTick = Math.floor(time * 11) % 3;
    ctx.fillStyle = sparkTick === 0 ? PALETTE.bossOvertimePurple : '#FF3B5C';
    ctx.fillRect(ix + (sparkTick === 1 ? 1 : 2) * s, iy + (3 + sparkTick) * s, 2 * s, 2 * s);
    ctx.fillRect(ix + 18 * s, iy + (2 + ((sparkTick + 1) % 3)) * s, 2 * s, 2 * s);
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(ix + 2 * s, iy + (4 + sparkTick) * s, 1 * s, 1 * s);
  }

  // Boss 3 Rascal prop: swirling lollipop + playful bounce!
  if (archetype === 'boss_rascal') {
    const waveY = Math.round(Math.sin(time * 8) * 1);
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(ix + 20 * s, iy + (16 + waveY) * s, 1 * s, 8 * s);
    ctx.fillStyle = '#111524';
    ctx.fillRect(ix + 18 * s, iy + (11 + waveY) * s, 5 * s, 5 * s);
    ctx.fillStyle = PALETTE.bossRascalPink;
    ctx.fillRect(ix + 19 * s, iy + (12 + waveY) * s, 3 * s, 3 * s);
    ctx.fillStyle = PALETTE.zxYellow;
    ctx.fillRect(ix + 20 * s, iy + (13 + waveY) * s, 1 * s, 1 * s);
  }

  // --- MOOD OVERLAYS ---
  if (mood === 'impatient') {
    // Bouncing cyan pixel sweat drop on temple
    const dropY = iy + 6 * s + (Math.floor(time * 6) % 3) * s;
    ctx.fillStyle = PALETTE.neonCyan;
    ctx.fillRect(ix + 18 * s, dropY, 2 * s, 3 * s);
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(ix + 18 * s, dropY, 1 * s, 1 * s);
  } else if (mood === 'angry') {
    // Red anger cross + rising steam puff
    ctx.fillStyle = PALETTE.zxRedLight;
    ctx.fillRect(ix + 17 * s, iy + 2 * s, 3 * s, 1 * s);
    ctx.fillRect(ix + 18 * s, iy + 1 * s, 1 * s, 3 * s);
    const puff = Math.floor(time * 7) % 3;
    ctx.fillStyle = rgba(PALETTE.zxWhite, 0.75);
    ctx.fillRect(ix + 2 * s, iy + (2 - puff) * s, 3 * s, 2 * s);
  } else if (mood === 'ecstatic') {
    // Twinkling golden stars!
    const twinkle = Math.floor(time * 9) % 2 === 0;
    ctx.fillStyle = PALETTE.zxYellow;
    ctx.fillRect(ix + (twinkle ? 1 : 2) * s, iy + 1 * s, 3 * s, 1 * s);
    ctx.fillRect(ix + (twinkle ? 2 : 3) * s, iy, 1 * s, 3 * s);
    ctx.fillStyle = PALETTE.neonPink;
    ctx.fillRect(ix + 18 * s, iy + (twinkle ? 2 : 0) * s, 2 * s, 2 * s);
  }
}

// ============================================================================
// 5. HILARIOUS PLUMP PIXEL PIGEON THIEF
// ============================================================================

export function drawPigeonSprite(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  phase: PigeonState['phase'],
  time: number,
  scale = 1,
): void {
  const s = Math.max(1, Math.floor(scale));
  const flap = Math.floor(time * 16) % 2 === 0;
  const peck = phase === 'stealing' ? Math.round(Math.max(0, Math.sin(time * 12)) * 2) : 0;
  const ix = Math.floor(cx - 11 * s);
  const iy = Math.floor(cy - 8 * s);

  const colors: Record<string, string> = {
    K: '#1B2030',
    L: PALETTE.pigeonLight,
    M: PALETTE.pigeonMid,
    D: PALETTE.pigeonDark,
    T: PALETTE.pigeonNeckTeal,
    P: PALETTE.pigeonNeckPurple,
    B: PALETTE.pigeonBeak,
    O: '#FF6A00',
    W: PALETTE.zxWhite,
    F: PALETTE.pigeonFoot,
  };

  if (phase === 'swooping' || phase === 'shooed' || phase === 'escaped') {
    const flyRows = flap
      ? [
          '.....KKK.....KKK......',
          '....KLLLK...KLLLK.....',
          '...KLLMMMK.KMMLLLK....',
          '..KKLMMMMKKKMMMMLKK...',
          '.KBBKMMMMTTPMMMMDKK...',
          'KBBKOWMMMTTMMMMMDDDK..',
          '.KKKMMMLMMMMLLMMDDDDK.',
          '....KMMMMMMMMMMDDDDK..',
          '.....KKMMMMMMKKKKKK...',
          '.......KFK.KFK........',
        ]
      : [
          '......................',
          '......KKKKK...........',
          '....KKMMMMMKK.........',
          '...KMMTTPMMMMK........',
          '.KBBKOWMTTMMMMKK......',
          'KBBKKMMMMMMMMMMMDKK...',
          '.KK..KLLMMMMMMDDDDDK..',
          '....KLLLMMMMMDDDDKK...',
          '...KLLMMKKKKKKK.......',
          '....KKK..KFK.KFK......',
        ];
    drawPixelMap(ctx, ix, iy, flyRows, colors, s, phase === 'escaped');
    // If escaped, draw stolen mini golden cutlet in beak!
    if (phase === 'escaped') {
      ctx.fillStyle = PALETTE.cookPerfectMid;
      ctx.fillRect(ix + 19 * s, iy + 5 * s, 5 * s, 4 * s);
      ctx.fillStyle = PALETTE.cookPerfectLight;
      ctx.fillRect(ix + 20 * s, iy + 6 * s, 3 * s, 2 * s);
    }
    return;
  }

  // Perched & greedily pecking!
  const perchRows = [
    '.....KKKKK............',
    '....KMMMMMK...........',
    '..KKMMOWMMMK..........',
    '.KBBKMMMMMMK..........',
    '..KKKMMTTPMMKK........',
    '....KMMTTPMMMMK.......',
    '...KMMMMLMMMMMMKK.....',
    '..KMMMLLLMMMMDDDDKK...',
    '..KMMLLLLMMMMMDDDDDK..',
    '...KMMMMMMMMMMDDDDK...',
    '....KKMMMMMMMMKKKK....',
    '......KKKKKKKK........',
    '.......KFK..KFK.......',
    '......KFFK.KFFK.......',
  ];
  drawPixelMap(ctx, ix - peck * s, iy + Math.floor(peck / 2) * s, perchRows, colors, s);
}

// ============================================================================
// 5B. BOSS 3 RASCAL MISCHIEF KID (Bouncing Kid with Water Balloon / Flour Grab)
// ============================================================================

export function drawRascalMischiefSprite(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  phase: RascalMischiefState['phase'],
  targetStation: RascalMischiefState['targetStation'],
  time: number,
  scale = 2,
  variant: 0 | 1 = 0,
): void {
  const s = Math.max(1, Math.floor(scale));
  const isFlicked = phase === 'flicked';
  const isTwin = variant === 1;
  const hop = isFlicked
    ? -Math.round((time * 24) % 10)
    : -Math.round(Math.abs(Math.sin(time * (isTwin ? 14.5 : 13) + (isTwin ? 1.4 : 0))) * 3.5);
  const wiggle = isFlicked ? Math.round(Math.sin(time * 28) * 2) : Math.round(Math.sin(time * 9 + variant) * 1);

  const ix = Math.floor(cx - 10 * s) + wiggle * s;
  const iy = Math.floor(cy - 11 * s) + hop * s;

  // Ground shadow under jumping feet (only when not flying away)
  if (!isFlicked) {
    ctx.fillStyle = rgba('#070A17', 0.42);
    ctx.fillRect(Math.floor(cx - 8 * s), Math.floor(cy + 10 * s), 16 * s, 2 * s);
  }

  // Kicking sneakers
  const kick = Math.floor(time * 14 + variant) % 2;
  ctx.fillStyle = '#111524';
  ctx.fillRect(ix + 5 * s, iy + (18 + (kick === 0 ? 0 : 1)) * s, 4 * s, 3 * s);
  ctx.fillRect(ix + 11 * s, iy + (18 + (kick === 1 ? 0 : 1)) * s, 4 * s, 3 * s);
  ctx.fillStyle = isTwin ? PALETTE.neonCyan : PALETTE.zxWhite;
  ctx.fillRect(ix + 6 * s, iy + (19 + (kick === 0 ? 0 : 1)) * s, 2 * s, 1 * s);
  ctx.fillRect(ix + 12 * s, iy + (19 + (kick === 1 ? 0 : 1)) * s, 2 * s, 1 * s);

  // Striped mischief shirt + overalls (variant 0: pink/yellow; variant 1: orange/purple twin!)
  ctx.fillStyle = '#111524';
  ctx.fillRect(ix + 4 * s, iy + 12 * s, 12 * s, 7 * s);
  ctx.fillStyle = isTwin ? PALETTE.phoenixOrange : PALETTE.bossRascalPink;
  ctx.fillRect(ix + 5 * s, iy + 13 * s, 10 * s, 5 * s);
  ctx.fillStyle = isTwin ? PALETTE.neonGreen : PALETTE.zxYellow;
  ctx.fillRect(ix + 5 * s, iy + 15 * s, 10 * s, 1 * s);
  ctx.fillStyle = isTwin ? '#4D2B8C' : '#295EC7';
  ctx.fillRect(ix + 6 * s, iy + 13 * s, 2 * s, 5 * s);
  ctx.fillRect(ix + 12 * s, iy + 13 * s, 2 * s, 5 * s);

  // Head & face
  ctx.fillStyle = '#111524';
  ctx.fillRect(ix + 4 * s, iy + 3 * s, 12 * s, 10 * s);
  ctx.fillStyle = '#FFE0C4';
  ctx.fillRect(ix + 5 * s, iy + 4 * s, 10 * s, 8 * s);
  ctx.fillStyle = '#FF6E8A';
  ctx.fillRect(ix + 5 * s, iy + 8 * s, 2 * s, 2 * s);
  ctx.fillRect(ix + 13 * s, iy + 8 * s, 2 * s, 2 * s);

  // Backwards baseball cap (variant 0: bright red; variant 1: electric cyan-purple twin!)
  ctx.fillStyle = '#111524';
  ctx.fillRect(ix + 3 * s, iy, 14 * s, 5 * s);
  ctx.fillStyle = isTwin ? '#0D8DB8' : PALETTE.zxRed;
  ctx.fillRect(ix + 4 * s, iy + 1 * s, 12 * s, 3 * s);
  ctx.fillStyle = isTwin ? PALETTE.zxYellow : PALETTE.zxWhite;
  ctx.fillRect(ix + 7 * s, iy + 1 * s, 4 * s, 2 * s);
  // Rear cap brim sticking right (or left for twin!)
  ctx.fillStyle = '#111524';
  if (isTwin) {
    ctx.fillRect(ix, iy + 2 * s, 5 * s, 3 * s);
    ctx.fillStyle = PALETTE.neonCyan;
    ctx.fillRect(ix + 1 * s, iy + 3 * s, 4 * s, 1 * s);
  } else {
    ctx.fillRect(ix + 15 * s, iy + 2 * s, 5 * s, 3 * s);
    ctx.fillStyle = PALETTE.zxRedLight;
    ctx.fillRect(ix + 15 * s, iy + 3 * s, 4 * s, 1 * s);
  }
  // Spiky brown hair bangs
  ctx.fillStyle = '#3B2314';
  ctx.fillRect(ix + 5 * s, iy + 4 * s, 2 * s, 2 * s);
  ctx.fillRect(ix + 9 * s, iy + 4 * s, 3 * s, 2 * s);

  if (isFlicked) {
    // Dizzy X-eyes + spinning stars when flicked away!
    ctx.fillStyle = '#111524';
    ctx.fillRect(ix + 6 * s, iy + 6 * s, 2 * s, 2 * s);
    ctx.fillRect(ix + 12 * s, iy + 6 * s, 2 * s, 2 * s);
    ctx.fillStyle = PALETTE.zxRed;
    ctx.fillRect(ix + 8 * s, iy + 9 * s, 4 * s, 2 * s);
    // Spinning dizzy stars overhead
    const starFlip = Math.floor(time * 16) % 2 === 0;
    ctx.fillStyle = PALETTE.zxYellow;
    ctx.fillRect(ix + (starFlip ? 2 : 5) * s, iy - 2 * s, 2 * s, 2 * s);
    ctx.fillRect(ix + (starFlip ? 14 : 11) * s, iy - 3 * s, 2 * s, 2 * s);
  } else {
    // Cheeky wink + sticking out pink tongue!
    ctx.fillStyle = '#111524';
    ctx.fillRect(ix + 6 * s, iy + 6 * s, 2 * s, 2 * s);
    ctx.fillRect(ix + 11 * s, iy + 7 * s, 3 * s, 1 * s); // cheeky wink
    // Big toothy grin + cheeky tongue
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(ix + 7 * s, iy + 9 * s, 6 * s, 2 * s);
    ctx.fillStyle = '#FF5C8D';
    ctx.fillRect(ix + 10 * s, iy + 10 * s, 2 * s, 2 * s);
  }

  // Station-specific mischief prop!
  const reachShift = Math.floor(time * 12) % 2;
  if (targetStation === 'fryer') {
    // Raised arm holding a wobbling translucent CYAN WATER BALLOON over the oil!
    ctx.fillStyle = '#FFE0C4';
    ctx.fillRect(ix + 15 * s, iy + (11 - reachShift) * s, 3 * s, 3 * s);
    // Balloon knot & wobbling water sphere
    const bx = ix + 15 * s;
    const by = iy + (6 - reachShift) * s;
    ctx.fillStyle = '#111524';
    ctx.fillRect(bx, by, 6 * s, 6 * s);
    ctx.fillStyle = PALETTE.neonCyan;
    ctx.fillRect(bx + 1 * s, by + 1 * s, 4 * s, 4 * s);
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(bx + 2 * s, by + 1 * s, 2 * s, 1 * s);
    ctx.fillStyle = PALETTE.zxYellow;
    ctx.fillRect(bx + 2 * s, by - 1 * s, 2 * s, 1 * s);
  } else {
    // Reaching mischievous flour-dusted hands down toward the flour bowl!
    ctx.fillStyle = '#111524';
    ctx.fillRect(ix + (1 + reachShift) * s, iy + 13 * s, 4 * s, 4 * s);
    ctx.fillRect(ix + (15 - reachShift) * s, iy + 13 * s, 4 * s, 4 * s);
    ctx.fillStyle = PALETTE.zxWhite; // flour smudges on naughty fingers!
    ctx.fillRect(ix + (1 + reachShift) * s, iy + 14 * s, 3 * s, 2 * s);
    ctx.fillRect(ix + (16 - reachShift) * s, iy + 14 * s, 3 * s, 2 * s);
    // Floating flour puff specks around hands
    ctx.fillStyle = PALETTE.zxCream;
    ctx.fillRect(ix, iy + (11 + reachShift) * s, 2 * s, 2 * s);
    ctx.fillRect(ix + 18 * s, iy + (12 - reachShift) * s, 2 * s, 2 * s);
  }
}

// ============================================================================
// 6. STALL PROPS & CRISP HUD PIXEL ICONS
// ============================================================================

export function drawFlourBowl(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  ratio: number,
  lowPulse: number,
): void {
  const ix = Math.floor(cx - 14);
  const iy = Math.floor(cy - 8);
  const clamped = Math.max(0, Math.min(1, ratio));

  // White flour mountain (height scales smoothly with stock!)
  if (clamped > 0.01) {
    const moundH = Math.max(2, Math.round(clamped * 7));
    ctx.fillStyle = '#DED6C1';
    ctx.fillRect(ix + 4, iy + 8 - moundH, 20, moundH);
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(ix + 6, iy + 7 - moundH, 16, Math.max(1, moundH - 1));
    if (moundH >= 4) {
      ctx.fillRect(ix + 9, iy + 5 - moundH, 10, 2);
    }
  } else if (lowPulse > 0) {
    // Empty red pulse warning inside bowl
    ctx.fillStyle = rgba(PALETTE.zxRedLight, 0.4 + lowPulse * 0.4);
    ctx.fillRect(ix + 4, iy + 5, 20, 4);
  }

  // Stainless steel mixing bowl
  ctx.fillStyle = PALETTE.steelDeep;
  ctx.fillRect(ix + 1, iy + 7, 26, 9);
  ctx.fillRect(ix + 3, iy + 15, 22, 2);
  ctx.fillStyle = PALETTE.steelMid;
  ctx.fillRect(ix + 2, iy + 8, 24, 7);
  ctx.fillStyle = PALETTE.steelBright;
  ctx.fillRect(ix + 2, iy + 8, 24, 2);
  ctx.fillRect(ix + 4, iy + 10, 5, 4);
  ctx.fillStyle = PALETTE.steelDark;
  ctx.fillRect(ix + 4, iy + 14, 20, 2);
}

export function drawSwingingLantern(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  time: number,
  phaseOffset = 0,
): void {
  const sway = Math.round(Math.sin(time * 2.6 + phaseOffset) * 1.5);
  const ix = Math.floor(x) + sway;
  const iy = Math.floor(y);

  // Warm lantern glow halo
  ctx.fillStyle = rgba(PALETTE.zxRedLight, 0.22);
  ctx.fillRect(ix - 8, iy + 1, 17, 17);
  ctx.fillStyle = rgba(PALETTE.zxYellow, 0.14);
  ctx.fillRect(ix - 6, iy + 3, 13, 13);

  // Cord
  ctx.fillStyle = PALETTE.zxYellowDark;
  ctx.fillRect(Math.floor(x), iy - 3, 1, 4);

  // Gold top cap
  ctx.fillStyle = PALETTE.zxYellow;
  ctx.fillRect(ix - 3, iy + 1, 7, 2);

  // Red ribbed lantern body
  ctx.fillStyle = PALETTE.zxRedDark;
  ctx.fillRect(ix - 5, iy + 3, 11, 9);
  ctx.fillStyle = PALETTE.zxRed;
  ctx.fillRect(ix - 4, iy + 3, 9, 9);
  ctx.fillStyle = PALETTE.zxRedLight;
  ctx.fillRect(ix - 2, iy + 4, 4, 7);
  ctx.fillStyle = PALETTE.zxYellowLight;
  ctx.fillRect(ix - 1, iy + 6, 2, 3);

  // Gold bottom cap & swaying red-gold tassel
  ctx.fillStyle = PALETTE.zxYellow;
  ctx.fillRect(ix - 3, iy + 12, 7, 2);
  ctx.fillStyle = PALETTE.zxRedLight;
  ctx.fillRect(ix + sway, iy + 14, 1, 4);
  ctx.fillStyle = PALETTE.zxYellow;
  ctx.fillRect(ix + sway, iy + 14, 1, 1);
}

export type HudIconKind =
  | 'sound'
  | 'muted'
  | 'settings'
  | 'pause'
  | 'play'
  | 'star'
  | 'coin'
  | 'flame'
  | 'trash'
  | 'build'
  | 'heart'
  | 'ult';

const HUD_ICON_MAPS: Record<HudIconKind, readonly string[]> = {
  sound: [
    '....XX..X..',
    '...XXX...X.',
    '.XXXXX.X..X',
    '.XXXXX..X.X',
    '.XXXXX.X..X',
    '...XXX...X.',
    '....XX..X..',
  ],
  muted: [
    '....XX.....',
    '...XXX.X..X',
    '.XXXXX..XX.',
    '.XXXXX..XX.',
    '.XXXXX.X..X',
    '...XXX.....',
    '....XX.....',
  ],
  settings: [
    '...X.X...',
    '.X.XXX.X.',
    '..XX.XX..',
    'XXX...XXX',
    '..XX.XX..',
    '.X.XXX.X.',
    '...X.X...',
  ],
  pause: [
    '.XX...XX.',
    '.XX...XX.',
    '.XX...XX.',
    '.XX...XX.',
    '.XX...XX.',
    '.XX...XX.',
    '.XX...XX.',
  ],
  play: [
    '.XX......',
    '.XXXX....',
    '.XXXXXX..',
    '.XXXXXXXX',
    '.XXXXXX..',
    '.XXXX....',
    '.XX......',
  ],
  star: [
    '....X....',
    '...XXX...',
    'XXXXXXXXX',
    '.XXXXXXX.',
    '..XXXXX..',
    '.XXX.XXX.',
    '.X.....X.',
  ],
  coin: [
    '..XXXXX..',
    '.XYYYYYX.',
    'XYXYYXYXX',
    'XYYXXYYYX',
    'XYYYXXYYX',
    '.XYYYYYX.',
    '..XXXXX..',
  ],
  flame: [
    '....X....',
    '...XX....',
    '..XXXX...',
    '.XXYYXX..',
    '.XYYYYX..',
    '..XYYX...',
    '...XX....',
  ],
  trash: [
    '..XXXXX..',
    'XXXXXXXXX',
    '.X.....X.',
    '.X.X.X.X.',
    '.X.X.X.X.',
    '.X.X.X.X.',
    '..XXXXX..',
  ],
  build: [
    '..XXXXX..',
    '.XY...YX.',
    'XXY.Y.YXX',
    'X.Y...Y.X',
    'X.YYYYY.X',
    'X.X...X.X',
    'XXXXXXX..',
  ],
  heart: [
    '.XX...XX.',
    'XXXX.XXXX',
    'XYYXXXXXX',
    'XXXXXXXXX',
    '.XXXXXXX.',
    '..XXXXX..',
    '....X....',
  ],
  ult: [
    '....XXX..',
    '...XXY...',
    '..XXY....',
    '.XXXXXXX.',
    '....YXX..',
    '...YXX...',
    '..XXX....',
  ],
};

export function drawHudIcon(
  ctx: CanvasRenderingContext2D,
  kind: HudIconKind,
  cx: number,
  cy: number,
  color: string = PALETTE.uiText,
  scale = 1,
): void {
  const rows = HUD_ICON_MAPS[kind];
  const s = Math.max(1, Math.floor(scale));
  const w = rows[0].length * s;
  const h = rows.length * s;
  drawPixelMap(
    ctx,
    Math.floor(cx - w / 2),
    Math.floor(cy - h / 2),
    rows,
    {
      X: color,
      Y: PALETTE.zxYellowLight,
    },
    s,
  );
}

// ============================================================================
// 7. v3.0 WORKER PIGEON & GOLDEN CROWN PIGEON KING (👑 金冠鸽王)
// ============================================================================

const WORKER_PIGEON_UP_ROWS = [
  '.....KKK....KKK...',
  '....KLLLK..KLLLK..',
  '...KLLMMKKKMMLLK..',
  '..KKMMWKKMMMLMDKK.',
  '.KBBKMMRRRRMMMDDK.',
  'KBBKOWMRRrRMMMMDDK',
  '.KKKMMMLRRMMMMDDDK',
  '....KMMMMMMMMDDDK.',
  '.....KKMMMMKKKKK..',
  '.......KFK.KFK....',
] as const;

const WORKER_PIGEON_DOWN_ROWS = [
  '..................',
  '.....KKKKK........',
  '...KKMMMMMKK......',
  '..KMMWKKMMMMK.....',
  '.KBBKOWMRRRRMMKK..',
  'KBBKKMMMRRrRMMMMK.',
  '.KK..KLLLRRMMMMDDK',
  '....KLLLMKKMMMDDK.',
  '...KLLMMKKKKKKK...',
  '....KKK..KFK.KFK..',
] as const;

const KING_PIGEON_UP_ROWS = [
  '....Y.R.Y.............',
  '...YRRYRRY...KKK..KKK.',
  '...RRRRRRR..KWWKKKWWWK',
  '...YYYYYYY.KWWCCKKCCWK',
  '..KKWWWWWWKKWCCGGCCWGK',
  '.KBBKWWOWWWWRRRRRWWGGK',
  'KBBKKWWWWWRRRRRRRRWGGK',
  '.KK.KWWCWRRYRRRRRWWGGK',
  '....KWWCCWRRRRRRWWGGDK',
  '.....KWWCCWYYYYWWGGDK.',
  '......KKWWWWWWWWKKKK..',
  '........KKKKKKKK......',
  '.........KFK..KFK.....',
] as const;

const KING_PIGEON_DOWN_ROWS = [
  '....Y.R.Y.............',
  '...YRRYRRY............',
  '...RRRRRRR............',
  '...YYYYYYY............',
  '..KKWWWWWWKK..........',
  '.KBBKWWOWWWWKK........',
  'KBBKKWWWWWRRRRRKK.....',
  '.KK.KWWCWRRRRRRRWWKK..',
  '....KWWCCRYRRRRRWWGGK.',
  '....KWWCCWRRRRRWWGGDK.',
  '...KWWCCCKKYYYYWGGDK..',
  '...KWWCGGKKWWKKKKKK...',
  '....KKKK...KFK..KFK...',
] as const;

/**
 * Draw an adorable circling pixel Worker Pigeon (with red delivery bandana)
 * or the majestic evolved 👑 金冠鸽王 (Golden Crown Pigeon King with 5-point
 * crimson-gold crown, royal cape, and sparkling golden trail!).
 */
export function drawWorkerPigeonSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  time: number,
  isGoldKing: boolean,
  scale = 1,
  flipX = false,
): void {
  const s = Math.max(1, Math.floor(scale));
  const flapUp = Math.floor(time * (isGoldKing ? 10 : 13)) % 2 === 0;
  const bob = Math.round(Math.sin(time * (isGoldKing ? 6 : 8.5)) * 1.5);
  const cx = Math.floor(x);
  const cy = Math.floor(y) + bob;

  if (isGoldKing) {
    // Soft radial golden aura behind 金冠鸽王
    const pulse = 0.5 + 0.5 * Math.sin(time * 8);
    if (typeof ctx.createRadialGradient === 'function') {
      const grad = ctx.createRadialGradient(cx, cy, 2 * s, cx, cy, 16 * s);
      grad.addColorStop(0, rgba(PALETTE.ultGold, 0.34 + pulse * 0.14));
      grad.addColorStop(0.6, rgba(PALETTE.ultAmber, 0.14 + pulse * 0.06));
      grad.addColorStop(1, rgba(PALETTE.ultGold, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(cx - 17 * s, cy - 16 * s, 34 * s, 32 * s);
    }

    // Sparkling golden trail drifting behind flight direction
    const trailDir = flipX ? -1 : 1;
    for (let t = 0; t < 4; t++) {
      const tx = cx + trailDir * (12 + t * 5) * s;
      const ty = cy + Math.round(Math.sin(time * 10 + t * 1.6) * 3) * s;
      const sparkleBright = (Math.floor(time * 12) + t) % 2 === 0;
      ctx.fillStyle = sparkleBright ? PALETTE.zxWhite : PALETTE.ultGold;
      ctx.fillRect(tx, ty, (t < 2 ? 2 : 1) * s, (t < 2 ? 2 : 1) * s);
      if (t === 0 && sparkleBright) {
        ctx.fillStyle = PALETTE.zxYellowLight;
        ctx.fillRect(tx - s, ty, 3 * s, s);
        ctx.fillRect(tx, ty - s, s, 3 * s);
      }
    }

    const rows = flapUp ? KING_PIGEON_UP_ROWS : KING_PIGEON_DOWN_ROWS;
    const w = rows[0].length * s;
    const h = rows.length * s;
    drawPixelMap(
      ctx,
      Math.floor(cx - w / 2),
      Math.floor(cy - h / 2),
      rows,
      {
        K: '#3B2306',
        W: PALETTE.kingPigeonWhite,
        C: PALETTE.kingPigeonCream,
        G: PALETTE.kingPigeonGold,
        D: PALETTE.kingPigeonShade,
        R: PALETTE.zxRed,
        Y: PALETTE.zxYellow,
        B: '#FFB81C',
        O: '#141724',
        F: PALETTE.pigeonFoot,
      },
      s,
      flipX,
    );

    // Blinking royal gem highlight on crown tip
    if (Math.floor(time * 10) % 2 === 0) {
      const crownX = flipX ? cx + 4 * s : cx - 6 * s;
      ctx.fillStyle = PALETTE.zxWhite;
      ctx.fillRect(crownX, cy - 7 * s, 2 * s, 1 * s);
    }
    return;
  }

  // Adorable Worker Pigeon with bright red delivery bandana!
  const rows = flapUp ? WORKER_PIGEON_UP_ROWS : WORKER_PIGEON_DOWN_ROWS;
  const w = rows[0].length * s;
  const h = rows.length * s;
  drawPixelMap(
    ctx,
    Math.floor(cx - w / 2),
    Math.floor(cy - h / 2),
    rows,
    {
      K: '#1B2030',
      L: PALETTE.pigeonLight,
      M: PALETTE.pigeonMid,
      D: PALETTE.pigeonDark,
      W: PALETTE.zxWhite,
      R: PALETTE.zxRed,
      r: PALETTE.zxRedLight,
      B: PALETTE.pigeonBeak,
      O: '#151926',
      F: PALETTE.pigeonFoot,
    },
    s,
    flipX,
  );

  // Subtle fluttering bandana tail behind neck
  const tailDir = flipX ? -1 : 1;
  const tailY = cy + (flapUp ? -1 : 1) * s;
  ctx.fillStyle = PALETTE.zxRedLight;
  ctx.fillRect(cx + tailDir * 3 * s, tailY, 2 * s, 1 * s);
}

// ============================================================================
// 8. v3.0 AUTOMATION GOD-GEAR: AUTO FRYER ARM & SMART CONVEYOR BELT
// ============================================================================

/**
 * Crisp pixel articulated stainless/gold robotic claw mounted above oil vats.
 * `dippingPhase` in [0..1] animates the claw smoothly dipping down to scoop food!
 */
export function drawAutoFryerArmSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dippingPhase: number,
  goldTier: boolean,
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const phase = Math.max(0, Math.min(1, dippingPhase));
  const dip = Math.round(Math.sin(phase * Math.PI) * 18);
  const isGrabbing = phase > 0.25 && phase < 0.78;

  const metalBright = goldTier ? PALETTE.zxYellowLight : PALETTE.armSilver;
  const metalMid = goldTier ? PALETTE.armGold : PALETTE.steelLight;
  const metalDark = goldTier ? '#9E6B0C' : PALETTE.steelDark;
  const outline = goldTier ? '#3D2404' : '#182033';
  const ledCol = goldTier ? PALETTE.zxYellow : PALETTE.armJoint;

  // Overhead gantry rail anchor bracket (16x5)
  ctx.fillStyle = outline;
  ctx.fillRect(ix - 8, iy - 3, 16, 6);
  ctx.fillStyle = metalDark;
  ctx.fillRect(ix - 7, iy - 2, 14, 4);
  ctx.fillStyle = metalBright;
  ctx.fillRect(ix - 7, iy - 2, 14, 1);
  // Central shoulder servo & glowing LED eye
  ctx.fillStyle = metalMid;
  ctx.fillRect(ix - 3, iy - 1, 6, 4);
  ctx.fillStyle = dip > 0 ? PALETTE.zxWhite : ledCol;
  ctx.fillRect(ix - 1, iy, 2, 2);

  // Articulated vertical telescopic piston extending downward on dip!
  const shaftLen = 4 + dip;
  ctx.fillStyle = outline;
  ctx.fillRect(ix - 2, iy + 3, 4, shaftLen);
  ctx.fillStyle = metalMid;
  ctx.fillRect(ix - 1, iy + 3, 2, shaftLen);
  if (dip > 4) {
    // Segmented hydraulic rings along extended arm
    ctx.fillStyle = metalBright;
    for (let ry = iy + 5; ry < iy + 3 + shaftLen - 2; ry += 4) {
      ctx.fillRect(ix - 2, ry, 4, 1);
    }
  }

  // Wrist joint + twin articulated pincer claws
  const wristY = iy + 3 + shaftLen;
  ctx.fillStyle = outline;
  ctx.fillRect(ix - 4, wristY - 1, 8, 4);
  ctx.fillStyle = metalBright;
  ctx.fillRect(ix - 3, wristY, 6, 2);
  ctx.fillStyle = ledCol;
  ctx.fillRect(ix - 1, wristY, 2, 1);

  const spread = isGrabbing ? 3 : 6;
  // Left pincer claw
  ctx.fillStyle = outline;
  ctx.fillRect(ix - spread - 2, wristY + 2, 3, 5);
  ctx.fillRect(ix - spread - 1, wristY + 6, 3, 2);
  ctx.fillStyle = metalMid;
  ctx.fillRect(ix - spread - 1, wristY + 3, 1, 3);
  ctx.fillStyle = metalBright;
  ctx.fillRect(ix - spread, wristY + 6, 1, 1);

  // Right pincer claw
  ctx.fillStyle = outline;
  ctx.fillRect(ix + spread - 1, wristY + 2, 3, 5);
  ctx.fillRect(ix + spread - 2, wristY + 6, 3, 2);
  ctx.fillStyle = metalMid;
  ctx.fillRect(ix + spread, wristY + 3, 1, 3);
  ctx.fillStyle = metalBright;
  ctx.fillRect(ix + spread - 1, wristY + 6, 1, 1);

  // Crisp golden/cyan catch spark when scooping!
  if (isGrabbing) {
    ctx.fillStyle = goldTier ? PALETTE.zxYellowLight : PALETTE.neonCyan;
    ctx.fillRect(ix - 2, wristY + 5, 5, 1);
    ctx.fillRect(ix, wristY + 3, 1, 5);
  }
}

/**
 * Crisp animated rolling pixel conveyor belt linking Prep to Fryers (`smart_conveyor >= 1`).
 */
export function drawConveyorBeltSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  animPhase: number,
  turbo: boolean,
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iw = Math.max(16, Math.floor(w));
  const ih = Math.max(7, Math.floor(h));

  const railCol = turbo ? PALETTE.armGold : PALETTE.steelLight;
  const railEdge = turbo ? '#5C3908' : PALETTE.steelDeep;
  const chevronCol = turbo ? PALETTE.conveyorTurbo : PALETTE.zxYellow;

  // Outer industrial steel casing
  ctx.fillStyle = railEdge;
  ctx.fillRect(ix, iy, iw, ih);
  ctx.fillStyle = railCol;
  ctx.fillRect(ix + 1, iy, iw - 2, 1);
  ctx.fillRect(ix + 1, iy + ih - 1, iw - 2, 1);

  // Dark moving rubber track
  const trackY = iy + 1;
  const trackH = ih - 2;
  ctx.fillStyle = PALETTE.conveyorBelt;
  ctx.fillRect(ix + 3, trackY, iw - 6, trackH);

  // Scrolling directional pixel chevron treads (`>>>`)
  const step = 7;
  const speed = turbo ? 28 : 14;
  const shift = Math.floor((((animPhase * speed) % step) + step) % step);
  const midY = trackY + Math.floor(trackH / 2);

  for (let cx = ix + 4 + shift; cx < ix + iw - 5; cx += step) {
    ctx.fillStyle = PALETTE.conveyorChevron;
    ctx.fillRect(cx - 1, trackY, 1, trackH);
    // Bright directional arrow tip pointing right
    ctx.fillStyle = chevronCol;
    ctx.fillRect(cx, midY, 2, 1);
    if (trackH >= 5) {
      ctx.fillRect(cx - 1, midY - 1, 1, 1);
      ctx.fillRect(cx - 1, midY + 1, 1, 1);
    }
  }

  // Mini raw chicken cutlet nugget gliding smoothly along the belt!
  const travelW = Math.max(8, iw - 14);
  const foodOffset = Math.floor((((animPhase * (turbo ? 32 : 16)) % travelW) + travelW) % travelW);
  const fx = ix + 5 + foodOffset;
  const fy = midY - 1;
  ctx.fillStyle = '#594A36';
  ctx.fillRect(fx, fy - 1, 6, 4);
  ctx.fillStyle = PALETTE.cookRawLight;
  ctx.fillRect(fx + 1, fy, 4, 2);

  // Spinning left & right roller end-caps
  const spin = Math.floor(animPhase * (turbo ? 16 : 8)) % 2 === 0;
  for (const rx of [ix + 1, ix + iw - 4]) {
    ctx.fillStyle = PALETTE.steelDark;
    ctx.fillRect(rx, trackY, 3, trackH);
    ctx.fillStyle = spin ? railCol : chevronCol;
    ctx.fillRect(rx + 1, midY, 1, 1);
  }
}

// ============================================================================
// 9. v4.0 OIL COOL ICON, CIRCUIT BREAKER PANEL, ELECTRIC SPARKS,
//    BOSS 2 GRUDGE AURA & TAKEOUT OVERFLOW SCOOTER BAG
// ============================================================================

/**
 * Crisp pixel ice-cube / cool oil droplet icon for the `cool_oil` button.
 */
export function drawOilCoolIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  urgent: boolean,
  time: number,
): void {
  const ix = Math.floor(cx - 5);
  const iy = Math.floor(cy - 5);
  const pulse = urgent && Math.floor(time * 10) % 2 === 0;

  // Outer ice crystal border
  ctx.fillStyle = '#072233';
  ctx.fillRect(ix + 1, iy, 8, 10);
  ctx.fillRect(ix, iy + 1, 10, 8);

  // Translucent cyan ice cube body
  ctx.fillStyle = pulse ? PALETTE.zxWhite : PALETTE.oilCoolCyan;
  ctx.fillRect(ix + 1, iy + 1, 8, 8);
  ctx.fillStyle = PALETTE.iceLight;
  ctx.fillRect(ix + 2, iy + 2, 4, 3);
  ctx.fillStyle = '#1896BA';
  ctx.fillRect(ix + 5, iy + 5, 3, 3);

  // Specular glint
  ctx.fillStyle = PALETTE.zxWhite;
  ctx.fillRect(ix + 2, iy + 2, 2, 1);
  if (urgent) {
    ctx.fillStyle = pulse ? PALETTE.zxYellow : PALETTE.zxWhite;
    ctx.fillRect(ix + 7, iy + 1, 2, 2);
  }
}

/**
 * Industrial pixel Electric Breaker Panel with caution stripes, flip lever,
 * crackling sparks, and segmented progress pips (`circuitBreaker.active`).
 * Layer 1 pure pixel art — ZERO text!
 */
export function drawCircuitBreakerPanelSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  clicksDone: number,
  clicksNeeded: number,
  time: number,
  flashTimer: number,
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iw = Math.floor(w);
  const ih = Math.floor(h);
  const pulse = Math.floor(time * 12) % 2 === 0;
  const flash = flashTimer > 0;

  // Pulsing outer electric danger glow
  ctx.fillStyle = rgba(
    flash ? PALETTE.zxWhite : pulse ? PALETTE.breakerHazardYellow : PALETTE.breakerSparkCyan,
    flash ? 0.45 : 0.24,
  );
  ctx.fillRect(ix - 3, iy - 3, iw + 6, ih + 6);

  // Heavy steel enclosure
  ctx.fillStyle = '#070A17';
  ctx.fillRect(ix, iy, iw, ih);
  ctx.fillStyle = flash
    ? PALETTE.zxWhite
    : pulse
      ? PALETTE.breakerHazardYellow
      : PALETTE.breakerDangerRed;
  ctx.fillRect(ix + 1, iy, iw - 2, 2);
  ctx.fillRect(ix + 1, iy + ih - 2, iw - 2, 2);
  ctx.fillRect(ix, iy + 1, 2, ih - 2);
  ctx.fillRect(ix + iw - 2, iy + 1, 2, ih - 2);

  // Panel interior
  ctx.fillStyle = PALETTE.breakerPanelBg;
  ctx.fillRect(ix + 2, iy + 2, iw - 4, ih - 4);

  // Top & bottom hazard yellow/black stripes
  const stripeW = 8;
  const shift = Math.floor(time * 24) % (stripeW * 2);
  for (let sx = ix + 3; sx < ix + iw - 3; sx += stripeW) {
    const idx = Math.floor((sx + shift) / stripeW);
    ctx.fillStyle = idx % 2 === 0 ? PALETTE.breakerHazardYellow : '#1B1D26';
    const segW = Math.min(stripeW, ix + iw - 3 - sx);
    ctx.fillRect(sx, iy + 2, segW, 3);
    ctx.fillRect(sx, iy + ih - 5, segW, 3);
  }

  // Left chunky mechanical breaker switch housing & flip lever
  const lx = ix + 7;
  const ly = iy + 8;
  const lw = 18;
  const lh = ih - 16;
  ctx.fillStyle = '#0A0E1B';
  ctx.fillRect(lx, ly, lw, lh);
  ctx.fillStyle = PALETTE.steelMid;
  ctx.fillRect(lx + 1, ly + 1, lw - 2, lh - 2);
  ctx.fillStyle = '#0D1322';
  ctx.fillRect(lx + 4, ly + 3, lw - 8, lh - 6);

  // Lever moves upward smoothly as clicksDone progresses from 0 -> clicksNeeded!
  const frac = clicksNeeded > 0 ? Math.max(0, Math.min(1, clicksDone / clicksNeeded)) : 0;
  const knobH = 8;
  const travel = Math.max(2, lh - 6 - knobH);
  const knobY = Math.round(ly + 3 + travel * (1 - frac));
  ctx.fillStyle = frac >= 0.75 ? PALETTE.neonGreen : PALETTE.breakerDangerRed;
  ctx.fillRect(lx + 2, knobY, lw - 4, knobH);
  ctx.fillStyle = PALETTE.zxWhite;
  ctx.fillRect(lx + 3, knobY + 1, lw - 6, 2);

  // Targeting animated corner brackets around the panel
  const bracketCol = pulse ? PALETTE.breakerHazardYellow : PALETTE.breakerSparkCyan;
  ctx.fillStyle = bracketCol;
  ctx.fillRect(ix - 2, iy - 2, 12, 2);
  ctx.fillRect(ix - 2, iy - 2, 2, 12);
  ctx.fillRect(ix + iw - 10, iy - 2, 12, 2);
  ctx.fillRect(ix + iw, iy - 2, 2, 12);
  ctx.fillRect(ix - 2, iy + ih, 12, 2);
  ctx.fillRect(ix - 2, iy + ih - 10, 2, 12);
  ctx.fillRect(ix + iw - 10, iy + ih, 12, 2);
  ctx.fillRect(ix + iw, iy + ih - 10, 2, 12);

  // Crackling pixel lightning arcs around breaker corners!
  drawElectricSparks(ctx, ix - 4, iy - 4, iw + 8, ih + 8, time, 7);
}

/**
 * Crackling cyan-yellow pixel electric arcs drawn over frozen automation gear
 * or the tripped circuit breaker panel.
 */
export function drawElectricSparks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  time: number,
  seed = 1,
): void {
  const tick = Math.floor(time * 16 + seed * 3);
  const boltCount = 3;
  for (let b = 0; b < boltCount; b++) {
    const hash = (tick * 17 + b * 31 + seed * 13) % 100;
    const bx = Math.floor(x + ((hash * 7) % Math.max(8, Math.floor(w - 8))));
    const by = Math.floor(y + ((hash * 11) % Math.max(6, Math.floor(h - 6))));
    const col = (tick + b) % 2 === 0 ? PALETTE.breakerSparkCyan : PALETTE.breakerHazardYellow;
    ctx.fillStyle = col;
    // Jagged 3-segment zigzag pixel bolt
    ctx.fillRect(bx, by, 4, 1);
    ctx.fillRect(bx + 2, by + 1, 3, 1);
    ctx.fillRect(bx + 1, by + 2, 4, 1);
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(bx + 2, by + 1, 1, 1);
  }
}

/**
 * Crackling purple-crimson dark static aura orbiting Chicken King Helper
 * during Boss 2 Phase 2 auto-serve paralysis!
 */
export function drawPurpleGrudgeAura(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  time: number,
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iw = Math.floor(w);
  const ih = Math.floor(h);
  const pulse = 0.5 + 0.5 * Math.sin(time * 12);

  ctx.fillStyle = rgba(PALETTE.bossOvertimePurple, 0.22 + pulse * 0.14);
  ctx.fillRect(ix - 2, iy - 2, iw + 4, ih + 4);

  // Orbiting purple-red static blocks
  const tick = Math.floor(time * 14);
  for (let i = 0; i < 6; i++) {
    const ang = time * 4.2 + (i * Math.PI * 2) / 6;
    const sx = Math.floor(ix + iw * 0.5 + Math.cos(ang) * (iw * 0.52));
    const sy = Math.floor(iy + ih * 0.5 + Math.sin(ang) * (ih * 0.48));
    ctx.fillStyle = (tick + i) % 2 === 0 ? PALETTE.bossOvertimePurple : PALETTE.enrageCrimson;
    ctx.fillRect(sx - 1, sy - 1, 3, 2);
    if (i % 2 === 0) {
      ctx.fillStyle = PALETTE.zxWhite;
      ctx.fillRect(sx, sy, 1, 1);
    }
  }
}

/**
 * Cute mini flying pixel takeout delivery bag with flapping speed-wings
 * & scooter wind streaks for `takeout_overflow` (顺风外卖单)!
 */
export function drawTakeoutScooterBag(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  time: number,
): void {
  const ix = Math.floor(cx);
  const iy = Math.floor(cy);
  const wingUp = Math.floor(time * 18) % 2 === 0;

  // Cyan-gold scooter speed wind streaks trailing to the left
  ctx.fillStyle = rgba(PALETTE.neonCyan, 0.85);
  ctx.fillRect(ix - 15, iy - 3, 7, 1);
  ctx.fillRect(ix - 18, iy + 1, 10, 2);
  ctx.fillStyle = rgba(PALETTE.zxYellow, 0.8);
  ctx.fillRect(ix - 13, iy + 5, 6, 1);

  // Flapping little white speed-wing on top-left of bag
  ctx.fillStyle = PALETTE.zxWhite;
  if (wingUp) {
    ctx.fillRect(ix - 9, iy - 8, 5, 2);
    ctx.fillRect(ix - 6, iy - 6, 4, 2);
  } else {
    ctx.fillRect(ix - 9, iy - 2, 5, 2);
    ctx.fillRect(ix - 6, iy - 4, 4, 2);
  }

  // Mini 正新 takeout kraft bag (10x12)
  ctx.fillStyle = '#5E3812';
  ctx.fillRect(ix - 5, iy - 6, 10, 12);
  ctx.fillStyle = '#F2C97D';
  ctx.fillRect(ix - 4, iy - 5, 8, 10);
  // Signature red-yellow stripe
  ctx.fillStyle = PALETTE.zxRed;
  ctx.fillRect(ix - 4, iy - 4, 8, 2);
  ctx.fillStyle = PALETTE.zxYellow;
  ctx.fillRect(ix - 4, iy - 2, 8, 1);
  // Glowing cyan takeout seal dot
  ctx.fillStyle = PALETTE.neonCyan;
  ctx.fillRect(ix - 2, iy + 1, 4, 3);
  ctx.fillStyle = PALETTE.zxWhite;
  ctx.fillRect(ix - 1, iy + 2, 2, 1);
}

// ============================================================================
// 10. v5.0 SPINNING PHYSICS COINS, DIVING PIGEON RAID, GOLDEN CUTLET TOWER,
//     SEALED CARD TALISMAN, BLUE PIXEL FLAMES & PURPLE-GOLD LIGHTNING
// ============================================================================

/**
 * 4-frame crisp pixel-art spinning golden coin for the physical bouncing coin waterfall!
 * Frame 0: Full round coin face | Frame 1: 3/4 left turn | Frame 2: Thin gleaming edge | Frame 3: 3/4 right turn
 */
export function drawSpinningCoinSprite(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  frame: number,
  scale = 1,
  glint = false,
): void {
  const s = Math.max(1, Math.floor(scale));
  const ix = Math.floor(cx);
  const iy = Math.floor(cy);
  const f = ((frame % 4) + 4) % 4;

  if (glint) {
    // Subtle radiant gold aura behind gleaming spectacle coin
    ctx.fillStyle = rgba(PALETTE.zxYellowLight, 0.32);
    ctx.fillRect(ix - 4 * s, iy - 4 * s, 9 * s, 9 * s);
  }

  if (f === 0) {
    // Full face (7x7)
    ctx.fillStyle = '#5C3204';
    ctx.fillRect(ix - 2 * s, iy - 3 * s, 5 * s, 7 * s);
    ctx.fillRect(ix - 3 * s, iy - 2 * s, 7 * s, 5 * s);
    ctx.fillStyle = PALETTE.zxYellowDark;
    ctx.fillRect(ix - 2 * s, iy - 2 * s, 5 * s, 5 * s);
    ctx.fillStyle = PALETTE.zxYellow;
    ctx.fillRect(ix - 2 * s, iy - 2 * s, 4 * s, 4 * s);
    // Embossed center glint & specular highlight
    ctx.fillStyle = PALETTE.zxYellowLight;
    ctx.fillRect(ix - 1 * s, iy - 2 * s, 2 * s, 1 * s);
    ctx.fillRect(ix - 2 * s, iy - 1 * s, 1 * s, 2 * s);
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(ix - 1 * s, iy - 1 * s, 1 * s, 1 * s);
    ctx.fillStyle = '#B87206';
    ctx.fillRect(ix, iy - 1 * s, 1 * s, 3 * s);
  } else if (f === 1 || f === 3) {
    // 3/4 oblique coin (5x7)
    ctx.fillStyle = '#5C3204';
    ctx.fillRect(ix - 2 * s, iy - 3 * s, 5 * s, 7 * s);
    ctx.fillStyle = PALETTE.zxYellowDark;
    ctx.fillRect(ix - 1 * s, iy - 2 * s, 3 * s, 5 * s);
    const brightX = f === 1 ? ix - 1 * s : ix;
    ctx.fillStyle = PALETTE.zxYellow;
    ctx.fillRect(brightX, iy - 2 * s, 2 * s, 5 * s);
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(brightX, iy - 1 * s, 1 * s, 2 * s);
  } else {
    // Frame 2: Thin gleaming edge glint (2x7 + sparkle!)
    ctx.fillStyle = '#6B3D06';
    ctx.fillRect(ix - 1 * s, iy - 3 * s, 3 * s, 7 * s);
    ctx.fillStyle = PALETTE.zxYellowLight;
    ctx.fillRect(ix, iy - 2 * s, 1 * s, 5 * s);
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(ix, iy - 1 * s, 1 * s, 2 * s);
  }

  if (glint && (f === 0 || f === 2)) {
    // Crisp pixel starburst glint sparkle on coin rim
    const gx = ix - 2 * s;
    const gy = iy - 2 * s;
    ctx.fillStyle = PALETTE.zxWhite;
    ctx.fillRect(gx - 2, gy, 5, 1);
    ctx.fillRect(gx, gy - 2, 1, 5);
  }
}

/**
 * Aerodynamic diving pixel pigeon for 《百鸽朝凤 · 狂掠金街》 spectacle!
 * Flaps wings rapidly with speed-streak trails and carries a mini sausage/cutlet/coin in beak!
 */
export function drawDivingPigeonSprite(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  time: number,
  isKing: boolean,
  carryKind: 'cutlet' | 'sausage' | 'coin',
  scale = 1,
  flipX = false,
): void {
  const s = Math.max(1, Math.floor(scale));
  const ix = Math.floor(cx);
  const iy = Math.floor(cy);
  const dir = flipX ? 1 : -1; // facing right when flipX=true, left when flipX=false

  // High-speed diagonal motion streaks behind diving pigeon
  ctx.fillStyle = rgba(isKing ? PALETTE.ultGold : PALETTE.zxWhite, isKing ? 0.72 : 0.45);
  ctx.fillRect(ix - dir * (11 * s), iy - 3 * s, 8 * s, 1 * s);
  ctx.fillRect(ix - dir * (14 * s), iy, 10 * s, 1 * s);
  if (isKing) {
    ctx.fillStyle = rgba(PALETTE.zxYellowLight, 0.8);
    ctx.fillRect(ix - dir * (16 * s), iy + 3 * s, 12 * s, 2 * s);
  }

  // Reuse crisp Worker Pigeon / Golden Crown Pigeon King art with rapid dive flap!
  drawWorkerPigeonSprite(ctx, ix, iy, time * 1.45, isKing, s, flipX);

  // Mini loot carried in beak!
  const beakX = ix + dir * (isKing ? 11 : 9) * s;
  const beakY = iy + (isKing ? 1 : 0) * s;
  if (carryKind === 'sausage') {
    ctx.fillStyle = '#4A120A';
    ctx.fillRect(beakX - 3 * s, beakY, 7 * s, 3 * s);
    ctx.fillStyle = PALETTE.sausageMid;
    ctx.fillRect(beakX - 2 * s, beakY + s, 5 * s, 1 * s);
    ctx.fillStyle = PALETTE.sausageScore;
    ctx.fillRect(beakX - s, beakY + s, s, s);
    ctx.fillRect(beakX + s, beakY + s, s, s);
  } else if (carryKind === 'cutlet') {
    ctx.fillStyle = '#5C2B04';
    ctx.fillRect(beakX - 3 * s, beakY - s, 6 * s, 5 * s);
    ctx.fillStyle = PALETTE.cookPerfectMid;
    ctx.fillRect(beakX - 2 * s, beakY, 4 * s, 3 * s);
    ctx.fillStyle = PALETTE.cookPerfectLight;
    ctx.fillRect(beakX - s, beakY, 2 * s, s);
  } else {
    drawSpinningCoinSprite(ctx, beakX, beakY + s, Math.floor(time * 16), Math.max(1, Math.floor(s * 0.7)));
  }
}

/**
 * Huge gleaming crispy golden cutlet slab for 《黄金油龙 · 冲天爆塔》 spiraling skyscraper!
 */
export function drawGoldenCutletTowerTile(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  layerIdx: number,
  time: number,
): void {
  const iw = Math.max(24, Math.floor(w));
  const ih = Math.max(10, Math.floor(h));
  const x = Math.floor(cx - iw / 2);
  const y = Math.floor(cy - ih / 2);
  const flash = Math.floor(time * 14 + layerIdx) % 3 === 0;

  // Molten golden radiant outer aura behind each cutlet layer
  ctx.fillStyle = rgba(flash ? PALETTE.zxYellowLight : PALETTE.ultGold, 0.36);
  ctx.fillRect(x - 3, y - 2, iw + 6, ih + 4);

  // Dark crispy crust outline with jagged breaded silhouette
  ctx.fillStyle = '#4A1D03';
  ctx.fillRect(x + 2, y, iw - 4, ih);
  ctx.fillRect(x, y + 2, iw, ih - 4);

  // Rich golden-fried interior
  ctx.fillStyle = PALETTE.cookPerfectDark;
  ctx.fillRect(x + 2, y + 2, iw - 4, ih - 3);
  ctx.fillStyle = flash ? PALETTE.ultGold : PALETTE.cookPerfectMid;
  ctx.fillRect(x + 3, y + 1, iw - 6, ih - 4);

  // Crispy serrated top breading highlights
  ctx.fillStyle = PALETTE.cookPerfectLight;
  ctx.fillRect(x + 4, y + 2, iw - 8, Math.max(2, Math.floor(ih * 0.32)));

  // Crunchy pixel breading crumb nodules across the surface
  for (let i = 0; i < 6; i++) {
    const nx = x + 5 + ((i * 17 + layerIdx * 7) % Math.max(8, iw - 12));
    const ny = y + 2 + ((i * 5 + layerIdx * 3) % Math.max(3, ih - 5));
    ctx.fillStyle = i % 2 === 0 ? PALETTE.zxWhite : PALETTE.frenzyOrange;
    ctx.fillRect(nx, ny, 2, 2);
  }

  // Specular glint slash sweeping across tower layers
  const glintShift = Math.floor((time * 48 + layerIdx * 11) % Math.max(8, iw - 8));
  ctx.fillStyle = rgba(PALETTE.zxWhite, 0.85);
  ctx.fillRect(x + 4 + glintShift, y + 2, 3, Math.max(2, ih - 5));
}

/**
 * Striking diagonal crimson-red paper talisman with yellow border (`#C81D25` / `#FFE44D`)
 * slapped across a sealed Build Chain Bar card during Boss 3 Rule Rewrite!
 * Layer 1 pure pixel art — bold HD `封` character is drawn on Layer 2.
 */
export function drawSealedTalismanSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  time: number,
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iw = Math.floor(w);
  const ih = Math.floor(h);
  const pulse = Math.floor(time * 8) % 2 === 0;

  // Darken sealed card underneath
  ctx.fillStyle = rgba('#1C0307', 0.62);
  ctx.fillRect(ix + 1, iy + 1, Math.max(2, iw - 2), Math.max(2, ih - 2));

  // Diagonal crimson paper strip crossing from top-left to bottom-right
  const steps = Math.max(6, Math.min(iw, ih + 8));
  for (let i = 0; i < steps; i++) {
    const t = i / Math.max(1, steps - 1);
    const sx = Math.floor(ix + 1 + t * Math.max(1, iw - 7));
    const sy = Math.floor(iy + 1 + t * Math.max(1, ih - 5));
    // Yellow paper border
    ctx.fillStyle = pulse ? PALETTE.talismanYellow : '#E8BA24';
    ctx.fillRect(sx - 1, sy, 7, 4);
    // Crimson talisman core
    ctx.fillStyle = PALETTE.talismanRed;
    ctx.fillRect(sx, sy + 1, 5, 2);
  }

  // Center square seal medallion backing for crisp Layer-2 `封` glyph
  const cx = ix + Math.floor(iw / 2);
  const cy = iy + Math.floor(ih / 2);
  ctx.fillStyle = PALETTE.talismanDark;
  ctx.fillRect(cx - 6, cy - 6, 12, 12);
  ctx.fillStyle = pulse ? PALETTE.talismanYellow : '#E0B224';
  ctx.fillRect(cx - 5, cy - 5, 10, 10);
  ctx.fillStyle = PALETTE.talismanRed;
  ctx.fillRect(cx - 4, cy - 4, 8, 8);
}

/**
 * Animated rising BLUE PIXEL FLAMES (`#38E2F2` / `#1E90FF` / `#E0FFFF`)
 * licking above & across the Top Revenue Bar at Fire Tier 2 (`>= 200%`)!
 */
export function drawBluePixelFlames(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  time: number,
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iw = Math.floor(w);
  const ih = Math.floor(h);

  // Bright cyan-blue plasma aura around bar
  const pulse = 0.5 + 0.5 * Math.sin(time * 12);
  ctx.fillStyle = rgba(PALETTE.fireBlueBright, 0.24 + pulse * 0.14);
  ctx.fillRect(ix - 2, iy - 3, iw + 4, ih + 5);

  // Rising pixel flame tongues licking across the top edge & upper bar interior!
  const tongueStep = 6;
  const count = Math.max(4, Math.floor(iw / tongueStep));
  for (let i = 0; i < count; i++) {
    const phase = time * 14 + i * 1.7;
    const wave = Math.sin(phase) * 0.5 + 0.5;
    const flameH = Math.max(3, Math.round(3 + wave * 5));
    const fx = ix + 2 + i * tongueStep + Math.round(Math.sin(phase * 0.7) * 1);
    const baseY = iy + 3;

    // Outer royal blue tongue
    ctx.fillStyle = PALETTE.fireBlueMid;
    ctx.fillRect(fx, Math.max(0, baseY - flameH), 4, flameH + 2);
    // Mid bright cyan flame body
    ctx.fillStyle = PALETTE.fireBlueBright;
    ctx.fillRect(fx + 1, Math.max(0, baseY - flameH + 1), 2, Math.max(2, flameH));
    // Hot white-cyan core spark at base + dancing tip
    ctx.fillStyle = PALETTE.fireBlueCore;
    ctx.fillRect(fx + 1, Math.max(0, baseY - 2), 2, 2);
    if (wave > 0.72) {
      ctx.fillRect(fx + (i % 2), Math.max(0, baseY - flameH - 1), 1, 1);
    }
  }
}

/**
 * Blazing PURPLE-GOLD PIXEL LIGHTNING BOLTS (`#D678FF` / `#FFE41E` / `#FFFFFF`)
 * crackling across the Top Revenue Bar at Fire Tier 3 (`>= 500%`)!
 */
export function drawPurpleGoldLightning(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  time: number,
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iw = Math.floor(w);
  const ih = Math.floor(h);
  const tick = Math.floor(time * 20);
  const pulse = tick % 2 === 0;

  // Vibrant violet-gold plasma outer glow
  ctx.fillStyle = rgba(pulse ? PALETTE.lightningPurple : PALETTE.lightningGold, 0.34);
  ctx.fillRect(ix - 3, Math.max(0, iy - 3), iw + 6, ih + 6);

  // Horizontal crackling zigzag plasma arc spanning the entire bar!
  const segments = Math.max(6, Math.floor(iw / 9));
  const segW = Math.max(4, Math.floor(iw / segments));
  let prevY = iy + Math.floor(ih * 0.45);
  for (let s = 0; s < segments; s++) {
    const hash = ((tick * 13 + s * 29) % 11) - 5;
    const nextY = Math.max(Math.max(0, iy - 2), Math.min(iy + ih + 1, iy + Math.floor(ih * 0.5) + hash));
    const sx = ix + s * segW;
    const col = (s + tick) % 2 === 0 ? PALETTE.lightningPurple : PALETTE.lightningGold;
    // Outer glow pixel stroke
    ctx.fillStyle = col;
    ctx.fillRect(sx, Math.min(prevY, nextY), segW + 1, Math.abs(nextY - prevY) + 2);
    // Razor-sharp white-hot core
    ctx.fillStyle = PALETTE.lightningWhite;
    ctx.fillRect(sx, Math.round((prevY + nextY) / 2), segW, 1);
    prevY = nextY;
  }

  // Vertical crackling lightning forks bursting off the edges!
  for (let b = 0; b < 4; b++) {
    const bx = ix + 4 + (((tick * 19 + b * 37) % Math.max(8, iw - 8)));
    const by = Math.max(0, iy - 2 + (b % 2) * (ih - 2));
    ctx.fillStyle = b % 2 === 0 ? PALETTE.lightningGold : PALETTE.lightningPurple;
    ctx.fillRect(bx, by, 2, 4);
    ctx.fillRect(bx + (b % 2 === 0 ? 2 : -2), by + 3, 2, 3);
    ctx.fillStyle = PALETTE.lightningWhite;
    ctx.fillRect(bx, by + 1, 1, 2);
  }
}

/**
 * Cute pulsing crimson-gold night-market lantern icon for the Close-Shift CTA banner!
 */
export function drawMiniLanternSprite(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  time: number,
): void {
  const ix = Math.floor(cx);
  const iy = Math.floor(cy);
  const sway = Math.round(Math.sin(time * 5.5) * 1);
  const glow = 0.5 + 0.5 * Math.sin(time * 8);

  // Warm lantern halo
  ctx.fillStyle = rgba(PALETTE.lanternGold, 0.25 + glow * 0.16);
  ctx.fillRect(ix - 8 + sway, iy - 8, 16, 16);

  // Top gold cap & hanging string
  ctx.fillStyle = PALETTE.lanternGold;
  ctx.fillRect(ix - 1, iy - 9, 2, 2);
  ctx.fillRect(ix - 3 + sway, iy - 7, 6, 2);

  // Rounded red lantern body
  ctx.fillStyle = PALETTE.lanternRedDeep;
  ctx.fillRect(ix - 5 + sway, iy - 5, 10, 9);
  ctx.fillStyle = PALETTE.lanternRed;
  ctx.fillRect(ix - 4 + sway, iy - 4, 8, 7);
  ctx.fillStyle = PALETTE.zxRedLight;
  ctx.fillRect(ix - 2 + sway, iy - 3, 4, 5);
  ctx.fillStyle = PALETTE.lanternGold;
  ctx.fillRect(ix - 1 + sway, iy - 2, 2, 3);

  // Bottom gold rim & swaying tassel
  ctx.fillStyle = PALETTE.lanternGold;
  ctx.fillRect(ix - 3 + sway, iy + 4, 6, 2);
  ctx.fillStyle = PALETTE.zxRedLight;
  ctx.fillRect(ix - 1 + sway * 2, iy + 6, 2, 3);
}

// ============================================================================
// 11. v5.1 FULL-SCREEN ARCADE SUPER-ART PIXEL SPRITES (ZERO TEXT)
// ============================================================================

/**
 * Glossy curved pixel-art red chili pepper with green stem & sizzling flame wisp
 * for 《魔鬼辣浪 · 整街沦陷》 diagonal chili torrent!
 */
export function drawPixelChiliSprite(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale = 1,
  flipX = false,
  time = 0,
): void {
  const s = Math.max(1, Math.floor(scale));
  const ix = Math.floor(cx);
  const iy = Math.floor(cy);
  const d = flipX ? -1 : 1;

  // Faint crimson heat trail behind falling chili
  ctx.fillStyle = rgba(PALETTE.chiliCrimson, 0.42);
  ctx.fillRect(ix - d * 5 * s, iy - 6 * s, 3 * s, 3 * s);
  ctx.fillStyle = rgba(PALETTE.zxYellow, 0.35);
  ctx.fillRect(ix - d * 7 * s, iy - 8 * s, 2 * s, 2 * s);

  // Dark outline silhouette (curved banana-arc chili)
  ctx.fillStyle = '#3B040E';
  ctx.fillRect(ix - 3 * s, iy - 3 * s, 5 * s, 4 * s);
  ctx.fillRect(ix - 1 * s, iy, 5 * s, 4 * s);
  ctx.fillRect(ix + d * 2 * s, iy + 3 * s, 3 * s, 3 * s);

  // Green calyx & stem at top-back
  ctx.fillStyle = PALETTE.lettuceDark;
  ctx.fillRect(ix - d * 3 * s, iy - 5 * s, 3 * s, 2 * s);
  ctx.fillStyle = PALETTE.chiliStemGreen;
  ctx.fillRect(ix - d * 2 * s, iy - 4 * s, 3 * s, 2 * s);

  // Glossy scarlet chili body
  ctx.fillStyle = PALETTE.zxRed;
  ctx.fillRect(ix - 2 * s, iy - 2 * s, 4 * s, 3 * s);
  ctx.fillRect(ix, iy + 1 * s, 4 * s, 3 * s);
  ctx.fillStyle = PALETTE.chiliBrightRed;
  ctx.fillRect(ix - 1 * s, iy - 2 * s, 3 * s, 3 * s);
  ctx.fillRect(ix + d * 1 * s, iy + 1 * s, 3 * s, 3 * s);
  ctx.fillRect(ix + d * 3 * s, iy + 3 * s, 2 * s, 2 * s);

  // Specular glossy highlight + ember sparkle
  const spark = Math.floor(time * 16 + ix) % 3 === 0;
  ctx.fillStyle = spark ? PALETTE.zxWhite : PALETTE.zxYellowLight;
  ctx.fillRect(ix - 1 * s, iy - 1 * s, 2 * s, 1 * s);
  ctx.fillRect(ix + d * 1 * s, iy + 2 * s, 1 * s, 1 * s);
}

/**
 * Blazing crispy spicy nugget streaking across the screen with a fiery multi-layer
 * crimson-orange-gold comet flame tail for 《魔鬼辣浪 · 整街沦陷》!
 */
export function drawCometNuggetSprite(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  vx: number,
  vy: number,
  time: number,
): void {
  const ix = Math.floor(cx);
  const iy = Math.floor(cy);
  const mag = Math.hypot(vx, vy) || 1;
  const nx = -vx / mag;
  const ny = -vy / mag;

  // 7-step blazing crimson -> orange -> yellow-white comet flame tail
  for (let i = 6; i >= 1; i--) {
    const dist = i * 4.5;
    const tx = Math.floor(ix + nx * dist + Math.sin(time * 24 + i * 1.4) * 1.5);
    const ty = Math.floor(iy + ny * dist + Math.cos(time * 20 + i * 1.2) * 1.5);
    const sz = Math.max(2, 9 - i);
    const half = Math.floor(sz / 2);
    ctx.fillStyle =
      i >= 5
        ? rgba(PALETTE.hellfireViolet, 0.55)
        : i >= 3
          ? rgba(PALETTE.chiliCrimson, 0.78)
          : rgba(PALETTE.dragonAmber, 0.9);
    ctx.fillRect(tx - half, ty - half, sz, sz);
    if (i <= 3) {
      ctx.fillStyle = i === 1 ? PALETTE.zxWhite : PALETTE.zxYellowLight;
      ctx.fillRect(tx - 1, ty - 1, Math.max(1, sz - 3), Math.max(1, sz - 3));
    }
  }

  // Radiant golden-red aura around nugget core
  ctx.fillStyle = rgba(PALETTE.zxYellow, 0.36);
  ctx.fillRect(ix - 6, iy - 6, 12, 12);

  // Crisp golden spicy pixel nugget chunk (9x8)
  ctx.fillStyle = '#4A1205';
  ctx.fillRect(ix - 4, iy - 4, 8, 8);
  ctx.fillRect(ix - 5, iy - 2, 10, 5);
  ctx.fillStyle = PALETTE.cookPerfectDark;
  ctx.fillRect(ix - 3, iy - 3, 6, 6);
  ctx.fillStyle = PALETTE.cookPerfectMid;
  ctx.fillRect(ix - 4, iy - 2, 8, 4);
  ctx.fillStyle = PALETTE.cookPerfectLight;
  ctx.fillRect(ix - 3, iy - 2, 5, 2);
  // Devil chili spice flakes + blazing specular
  ctx.fillStyle = PALETTE.chiliCrimson;
  ctx.fillRect(ix + 1, iy - 1, 2, 2);
  ctx.fillRect(ix - 2, iy + 1, 2, 1);
  ctx.fillStyle = PALETTE.zxWhite;
  ctx.fillRect(ix - 2, iy - 2, 2, 1);
}

/**
 * Crisp fluttering pixel pigeon feather (white/cream or radiant gold) with 3 discrete
 * pixel flutter orientations for 《百鸽朝凤 · 狂掠金街》 feather blizzard!
 */
export function drawFeatherSprite(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  phase: number,
  isGold = false,
  scale = 1,
): void {
  const s = Math.max(1, Math.floor(scale));
  const ix = Math.floor(cx);
  const iy = Math.floor(cy);
  const frame = ((Math.floor(phase) % 3) + 3) % 3;
  const edgeCol = isGold ? PALETTE.zxYellowDark : PALETTE.pigeonMid;
  const bodyCol = isGold ? PALETTE.ultGold : PALETTE.zxWhite;
  const hiCol = isGold ? PALETTE.zxWhite : PALETTE.featherCream;

  if (frame === 0) {
    // Diagonal sleek gliding feather (7x4)
    ctx.fillStyle = edgeCol;
    ctx.fillRect(ix - 3 * s, iy - 1 * s, 6 * s, 3 * s);
    ctx.fillStyle = bodyCol;
    ctx.fillRect(ix - 2 * s, iy - 1 * s, 5 * s, 2 * s);
    ctx.fillRect(ix + 1 * s, iy + 1 * s, 3 * s, 1 * s);
    ctx.fillStyle = hiCol;
    ctx.fillRect(ix - 1 * s, iy - 1 * s, 3 * s, 1 * s);
  } else if (frame === 1) {
    // Tilted upward flutter (6x5)
    ctx.fillStyle = edgeCol;
    ctx.fillRect(ix - 2 * s, iy + 1 * s, 4 * s, 2 * s);
    ctx.fillRect(ix, iy - 1 * s, 4 * s, 2 * s);
    ctx.fillStyle = bodyCol;
    ctx.fillRect(ix - 2 * s, iy, 3 * s, 2 * s);
    ctx.fillRect(ix, iy - 2 * s, 3 * s, 2 * s);
    ctx.fillStyle = hiCol;
    ctx.fillRect(ix + 1 * s, iy - 2 * s, 2 * s, 1 * s);
  } else {
    // Broad swooping feather (7x3)
    ctx.fillStyle = edgeCol;
    ctx.fillRect(ix - 3 * s, iy, 7 * s, 2 * s);
    ctx.fillStyle = bodyCol;
    ctx.fillRect(ix - 3 * s, iy - 1 * s, 6 * s, 2 * s);
    ctx.fillStyle = hiCol;
    ctx.fillRect(ix - 2 * s, iy - 1 * s, 3 * s, 1 * s);
  }
}

/**
 * Razor-sharp glowing diagonal anime/arcade slash line (`斩击线`) with tapered tips,
 * golden outer flare, and pure white-hot core on Layer 1!
 */
export function drawGoldenSlashLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness = 4,
  primaryColor: string = PALETTE.slashGold,
  alpha = 1,
): void {
  if (alpha <= 0.02) return;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 4) return;
  const steps = Math.max(10, Math.min(54, Math.floor(dist / 4)));

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const taper = Math.sin(t * Math.PI); // 0 at tips -> 1 at blazing center
    if (taper < 0.06) continue;
    const px = Math.floor(x1 + dx * t);
    const py = Math.floor(y1 + dy * t);
    const outerW = Math.max(2, Math.round(thickness * 1.9 * taper));
    const coreW = Math.max(1, Math.round(thickness * 0.72 * taper));

    // Radiant golden outer slash glow
    ctx.fillStyle = rgba(primaryColor, alpha * 0.42 * taper);
    ctx.fillRect(px - Math.floor(outerW / 2), py - Math.floor(outerW / 2), outerW, outerW);

    // Mid blazing gold stroke
    const midW = Math.max(1, Math.round(thickness * 1.15 * taper));
    ctx.fillStyle = rgba(primaryColor, alpha * 0.92);
    ctx.fillRect(px - Math.floor(midW / 2), py - Math.floor(midW / 2), midW, midW);

    // Razor-sharp pure white core
    ctx.fillStyle = rgba(PALETTE.slashWhite, alpha);
    ctx.fillRect(px - Math.floor(coreW / 2), py - Math.floor(coreW / 2), coreW, coreW);
  }
}

/**
 * Diagonal streaking pixel shooting star / meteor for 《冰火极光 · 芯片核爆》 starfield galaxy!
 */
export function drawShootingStarSprite(
  ctx: CanvasRenderingContext2D,
  headX: number,
  headY: number,
  length = 26,
  color: string = PALETTE.auroraCyan,
  alpha = 1,
  dirX = -0.82,
  dirY = -0.57,
): void {
  if (alpha <= 0.02) return;
  const hx = Math.floor(headX);
  const hy = Math.floor(headY);
  const steps = Math.max(6, Math.min(20, Math.floor(length / 2.5)));

  // Fading stepped pixel meteor tail
  for (let i = steps; i >= 1; i--) {
    const frac = i / steps;
    const tx = Math.floor(hx + dirX * length * frac);
    const ty = Math.floor(hy + dirY * length * frac);
    const a = alpha * (1 - frac) * 0.85;
    const sz = frac < 0.35 ? 3 : frac < 0.7 ? 2 : 1;
    ctx.fillStyle = rgba(color, a);
    ctx.fillRect(tx, ty, sz, sz);
    if (frac < 0.3) {
      ctx.fillStyle = rgba(PALETTE.zxWhite, a * 0.9);
      ctx.fillRect(tx, ty, 1, 1);
    }
  }

  // Radiant 4-point diamond star head
  ctx.fillStyle = rgba(color, alpha * 0.55);
  ctx.fillRect(hx - 3, hy - 3, 7, 7);
  ctx.fillStyle = rgba(PALETTE.zxWhite, alpha);
  ctx.fillRect(hx - 4, hy, 9, 1);
  ctx.fillRect(hx, hy - 4, 1, 9);
  ctx.fillRect(hx - 1, hy - 1, 3, 3);
}

