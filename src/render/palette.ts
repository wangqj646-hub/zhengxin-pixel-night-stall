/**
 * Master color palette & color utility helpers for 《正新鸡排：像素深夜摊》.
 * Designed for a warm-humid rainy neon night stall with unmistakable 正新鸡排 brand accents.
 */

export const PALETTE = {
  // Authentic 正新鸡排 Brand Colors
  zxRed: '#DC161E',
  zxRedDark: '#8F0B12',
  zxRedDeep: '#5C060B',
  zxRedLight: '#FF464D',
  zxYellow: '#FFE41E',
  zxYellowDark: '#C99B0A',
  zxYellowLight: '#FFF69E',
  zxWhite: '#FFFDF5',
  zxCream: '#FFF2CC',
  zxCreamShade: '#DDD1B4',

  // Midnight Rainy Alley Atmosphere
  skyTop: '#070B1D',
  skyUpper: '#0D132E',
  skyMid: '#131C3E',
  skyHorizon: '#1D2954',
  bldgFar: '#0C1229',
  bldgMid: '#121A38',
  bldgNear: '#19234A',
  bldgEdge: '#263466',
  windowWarm: '#FFD26A',
  windowAmber: '#FF9E3D',
  windowCool: '#46588A',
  asphalt: '#0D1221',
  asphaltWet: '#161F38',
  puddleGlint: '#283966',

  // Neon Accents
  neonCyan: '#36E5F5',
  neonCyanDim: '#155C70',
  neonPink: '#FF4E88',
  neonPinkDim: '#731C3D',
  neonGold: '#FFBE3B',
  neonGreen: '#4BE37D',
  neonPurple: '#B362FF',
  rainLight: '#9ED8FF',
  rainMid: '#5A8CC4',

  // Warm Tungsten Stall Lighting & Stainless Counter
  bulbCore: '#FFFBE0',
  bulbGlow: '#FFD05B',
  steelBright: '#C7D3E6',
  steelLight: '#9BAAC4',
  steelMid: '#6C7C96',
  steelDark: '#3E495E',
  steelDeep: '#232B3B',
  woodLight: '#73452C',
  woodMid: '#4D2B1A',
  woodDark: '#2E180D',

  // Sizzling Oil & Cook Stages
  oilHighlight: '#FFF2A6',
  oilBright: '#FFCA2C',
  oilMid: '#E08910',
  oilDeep: '#964505',
  oilShadow: '#5E2703',

  cookRawLight: '#FFF6DE',
  cookRawMid: '#EBDCBA',
  cookRawDark: '#C2AD86',

  cookGoodLight: '#FFD563',
  cookGoodMid: '#E89B23',
  cookGoodDark: '#A85C0B',

  cookPerfectLight: '#FFF180',
  cookPerfectMid: '#F7B318',
  cookPerfectDark: '#C46C06',

  cookOverLight: '#BA6525',
  cookOverMid: '#8A3E12',
  cookOverDark: '#4F1E07',

  cookBurntLight: '#4A3B39',
  cookBurntMid: '#292020',
  cookBurntDark: '#120D0D',

  // Side Menu Colors
  sausageLight: '#FF9361',
  sausageMid: '#D64222',
  sausageDark: '#8F1E0E',
  sausageScore: '#FFE0A3',

  plumLight: '#C75EA0',
  plumMid: '#8A2B68',
  plumDark: '#4F153B',

  lemonLight: '#FFE96B',
  lemonMid: '#F2AE24',
  lemonDark: '#B36A0B',

  iceLight: '#E0FCFF',
  iceMid: '#8AE3F5',

  bunLight: '#F2B866',
  bunMid: '#D48735',
  bunDark: '#8F4F14',
  lettuceLight: '#7BF06E',
  lettuceDark: '#2FA33B',
  tomatoRed: '#EB3636',

  // HUD & Status
  uiBg: '#0B1024',
  uiPanel: '#151E3D',
  uiCard: '#1B274D',
  uiCardHover: '#263669',
  uiBorder: '#3B5085',
  uiBorderBright: '#6B88C9',
  uiText: '#FFF8E7',
  uiMuted: '#99AED4',
  uiShadow: '#070A17',

  patienceGreen: '#4BE37D',
  patienceAmber: '#FFB830',
  patienceRed: '#FF3B47',

  // Pigeon
  pigeonLight: '#C4D1E3',
  pigeonMid: '#8596B0',
  pigeonDark: '#4A566B',
  pigeonNeckTeal: '#3EC4BA',
  pigeonNeckPurple: '#8B54C9',
  pigeonBeak: '#FFC83D',
  pigeonFoot: '#EB7882',
} as const;

export const PIXEL_FONT_FAMILY =
  '"Courier New", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", monospace';

export function pixelFont(size: number, bold = true): string {
  return `${bold ? 'bold ' : ''}${Math.floor(size)}px ${PIXEL_FONT_FAMILY}`;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  const clamped = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${clamped.toFixed(3)})`;
}

export function lerpColor(hexA: string, hexB: string, t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const r = Math.round(r1 + (r2 - r1) * clamped);
  const g = Math.round(g1 + (g2 - g1) * clamped);
  const b = Math.round(b1 + (b2 - b1) * clamped);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

/**
 * Draw crisp pixel text with 1px dark outline/shadow snapped to integer coordinates.
 */
export function drawPixelText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  options: {
    size?: number;
    color?: string;
    shadow?: string | false;
    align?: CanvasTextAlign;
    baseline?: CanvasTextBaseline;
    bold?: boolean;
    outline?: boolean;
  } = {},
): void {
  const {
    size = 9,
    color = PALETTE.uiText,
    shadow = PALETTE.uiShadow,
    align = 'left',
    baseline = 'top',
    bold = true,
    outline = false,
  } = options;

  const ix = Math.floor(x);
  const iy = Math.floor(y);

  ctx.font = pixelFont(size, bold);
  ctx.textAlign = align;
  ctx.textBaseline = baseline;

  if (outline && shadow !== false) {
    ctx.fillStyle = shadow;
    ctx.fillText(text, ix - 1, iy);
    ctx.fillText(text, ix + 1, iy);
    ctx.fillText(text, ix, iy - 1);
    ctx.fillText(text, ix, iy + 1);
  } else if (shadow !== false) {
    ctx.fillStyle = shadow;
    ctx.fillText(text, ix + 1, iy + 1);
  }

  ctx.fillStyle = color;
  ctx.fillText(text, ix, iy);
}

/**
 * Draw a crisp pixel beveled rectangle (classic 16-bit arcade frame).
 */
export function drawPixelBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  border: string,
  highlight?: string,
  shadow?: string,
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iw = Math.floor(w);
  const ih = Math.floor(h);
  if (iw <= 2 || ih <= 2) return;

  // Outer pixel frame (notched 1px corners for authentic retro pixel feel)
  ctx.fillStyle = border;
  ctx.fillRect(ix + 1, iy, iw - 2, 1);
  ctx.fillRect(ix + 1, iy + ih - 1, iw - 2, 1);
  ctx.fillRect(ix, iy + 1, 1, ih - 2);
  ctx.fillRect(ix + iw - 1, iy + 1, 1, ih - 2);

  // Fill
  ctx.fillStyle = fill;
  ctx.fillRect(ix + 1, iy + 1, iw - 2, ih - 2);

  if (highlight) {
    ctx.fillStyle = highlight;
    ctx.fillRect(ix + 1, iy + 1, iw - 2, 1);
    ctx.fillRect(ix + 1, iy + 1, 1, ih - 3);
  }
  if (shadow) {
    ctx.fillStyle = shadow;
    ctx.fillRect(ix + 1, iy + ih - 2, iw - 2, 1);
    ctx.fillRect(ix + iw - 2, iy + 2, 1, ih - 3);
  }
}
