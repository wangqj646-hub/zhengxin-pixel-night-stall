/**
 * Master color palette, retro pixel helpers & native-DPR HD typography helpers
 * for 《正新鸡排：像素深夜摊》 v4.0 Dual-Layer Canvas Pipeline.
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

  // v2 Boss, Hearts, Phoenix & Build Accents
  heartRed: '#FF3B5C',
  heartHighlight: '#FF9BB0',
  heartDark: '#471525',
  phoenixOrange: '#FF6B1A',
  phoenixGold: '#FFE066',
  bossStudentCyan: '#38E2F2',
  bossOvertimePurple: '#B362FF',
  bossRascalPink: '#FF4E88',
  buildPurple: '#5B39C6',
  buildPurpleLight: '#C5B0FF',

  // v3.0 Golden Time Ultimate, Chain Bar, Automation & Pigeon King Accents
  ultGold: '#FFD93B',
  ultAmber: '#FF981A',
  ultGlow: '#FFF5B8',
  ultDeep: '#4F2805',
  chainBlaze: '#FF6B1A',
  chainSpice: '#FF4E88',
  chainSide: '#36E5F5',
  chainFlex: '#FFE41E',
  chainCurse: '#B362FF',
  goldCardBorder: '#FFE41E',
  goldCardFill: '#4A3108',
  armSilver: '#D4E0F2',
  armGold: '#FFCA3A',
  armJoint: '#36E5F5',
  conveyorBelt: '#28324A',
  conveyorChevron: '#526A99',
  conveyorTurbo: '#36E5F5',
  kingPigeonWhite: '#FFFDF5',
  kingPigeonCream: '#FFEFA8',
  kingPigeonGold: '#FFC824',
  kingPigeonShade: '#D4B76A',

  // v4.0 Inspection Audit, Phase-2 Enrage & Bullet-Time Cinema
  oilCoolCyan: '#38E8FF',
  oilCoolDeep: '#0C3A4F',
  oilWarmAmber: '#FFB422',
  oilDangerRed: '#FF2E3B',
  oilDangerDeep: '#4F0B12',
  oilSmokeDark: '#1C191C',
  breakerPanelBg: '#161C30',
  breakerHazardYellow: '#FFE135',
  breakerSparkCyan: '#52F4FF',
  breakerDangerRed: '#FF3347',
  auditNavy: '#0D2149',
  auditBlueLight: '#3B82F6',
  auditGold: '#FFD644',
  auditStrikeRed: '#FF2E4C',
  enrageCrimson: '#FF1E42',
  enrageDark: '#3B0612',
  enrageGold: '#FFD93B',
  bulletGold: '#FFE45E',
  bulletCrimson: '#E01E37',

  // v5.0 Evolving Revenue Fire Tiers, Positive Frenzy Overclock, 4 Spectacles & Sealed Talisman
  fireBlueCore: '#E0FFFF',
  fireBlueBright: '#38E2F2',
  fireBlueMid: '#1E90FF',
  fireBlueDeep: '#0B3D8C',
  lightningPurple: '#D678FF',
  lightningViolet: '#8E2DE2',
  lightningGold: '#FFE41E',
  lightningWhite: '#FFFFFF',
  frenzyOrange: '#FF7A1A',
  frenzyGold: '#FFD93B',
  frenzyHotWhite: '#FFF8C4',
  frenzyDeep: '#451A05',
  auroraPurple: '#C25BFF',
  auroraCyan: '#38E2F2',
  auroraDeep: '#1A0A36',
  chiliCrimson: '#FF2A55',
  chiliMagenta: '#D91E63',
  chiliSmokeDark: '#4A081E',
  talismanRed: '#C81D25',
  talismanYellow: '#FFE44D',
  talismanDark: '#59080E',
  speedActiveBg: '#6B4205',
  speedActiveBorder: '#FFE41E',
  lanternRed: '#C91822',
  lanternRedDeep: '#4F080E',
  lanternGold: '#FFD63B',

  // v5.1 Zero-Occlusion Neon & Full-Screen Arcade Super-Art Tokens
  dragonGold: '#FFBE1A',
  dragonAmber: '#FF9500',
  dragonCrimson: '#FF3B1A',
  supernovaWhite: '#FFFDF8',
  hellfireViolet: '#6E0C47',
  hellfireCrimson: '#FF1F4B',
  chiliBrightRed: '#FF2E3B',
  chiliStemGreen: '#4BE37D',
  slashGold: '#FFE44D',
  slashWhite: '#FFFFFF',
  sonicCyan: '#42F5FF',
  featherCream: '#FFF8DE',
  galaxyDeep: '#09041C',
  galaxyIndigo: '#170B3B',
  meteorGold: '#FFE666',
  hyperCyan: '#38E2F2',
  hyperMagenta: '#FF38B8',
  chromaCyan: '#00F5FF',
  chromaMagenta: '#FF1E8E',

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

export const HD_FONT_SANS =
  '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif';

export const HD_FONT_MONO = '"Courier New", ui-monospace, monospace';

export function pixelFont(size: number, bold = true): string {
  return `${bold ? 'bold ' : ''}${Math.floor(size)}px ${PIXEL_FONT_FAMILY}`;
}

export function hdFont(px: number, bold = true, mono = false): string {
  const weight = bold ? '700 ' : '500 ';
  return `${weight}${Math.max(8, Math.round(px))}px ${mono ? HD_FONT_MONO : HD_FONT_SANS}`;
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
 * Scale transform descriptor mapping logical game coords (640x360 or 360x640)
 * onto native-DPR HD display canvas physical pixels.
 */
export interface HdMetrics {
  scaleX: number;
  scaleY: number;
  scale: number;
  cssScale: number;
  dpr: number;
  shakeX: number;
  shakeY: number;
}

export interface HdTextOptions {
  /** Base font size in logical pixels */
  size?: number;
  /** Minimum equivalent CSS pixel size for comfortable legibility (default 13) */
  minCssSize?: number;
  /** Optional logical height cap so text stays inside compact boxes/pills */
  maxLogicalHeight?: number;
  /** Optional maxWidth in logical units — prevents overflow outside cards/buttons */
  maxWidth?: number;
  color?: string;
  /** Optional vertical gradient fill [topColor, bottomColor] for blazing arcade super-art text */
  gradientColors?: [string, string];
  outlineColor?: string | false;
  /** Outline stroke width in CSS pixels (default 2.4) */
  outlineWidth?: number;
  /** Optional secondary inner highlight outline between dark outer stroke and fill */
  innerOutlineColor?: string;
  innerOutlineWidth?: number;
  /** Optional neon shadow glow color & blur in CSS pixels (for frameless high-contrast arcade VFX) */
  glowColor?: string;
  glowBlur?: number;
  /** Optional rotation in radians around (logicalX, logicalY) for dynamic comic/arcade tilt */
  rotation?: number;
  /** Optional elastic spring scale around (logicalX, logicalY) */
  scaleX?: number;
  scaleY?: number;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  bold?: boolean;
  mono?: boolean;
  alpha?: number;
}

/**
 * Draw razor-sharp HD Chinese & numeric typography directly on the native-DPR
 * display canvas (Layer 2) with crisp dark outline, optional neon glow, elastic scale & maxWidth clamping.
 */
export function drawHdText(
  ctx: CanvasRenderingContext2D,
  text: string,
  logicalX: number,
  logicalY: number,
  metrics: HdMetrics,
  options: HdTextOptions = {},
): void {
  if (!text) return;
  const {
    size = 8,
    minCssSize = 13,
    maxLogicalHeight,
    maxWidth,
    color = PALETTE.uiText,
    gradientColors,
    outlineColor = '#070A17',
    outlineWidth = 2.4,
    innerOutlineColor,
    innerOutlineWidth = 1.6,
    glowColor,
    glowBlur = 8,
    rotation = 0,
    scaleX = 1,
    scaleY = 1,
    align = 'left',
    baseline = 'middle',
    bold = true,
    mono = false,
    alpha = 1,
  } = options;

  let cssSize = size * metrics.cssScale;
  if (minCssSize > 0) {
    cssSize = Math.max(cssSize, minCssSize);
  }
  if (maxLogicalHeight !== undefined && maxLogicalHeight > 0) {
    const capCss = maxLogicalHeight * metrics.cssScale;
    cssSize = Math.min(cssSize, Math.max(9.5, capCss));
  }

  const physSize = Math.max(9, Math.round(cssSize * metrics.dpr));
  const px = Math.round((logicalX + metrics.shakeX) * metrics.scaleX);
  const py = Math.round((logicalY + metrics.shakeY) * metrics.scaleY);
  const physMaxW =
    maxWidth !== undefined && maxWidth > 0
      ? Math.max(8, Math.floor(maxWidth * metrics.scaleX))
      : undefined;

  ctx.save();
  if (alpha < 1) {
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  }
  ctx.font = hdFont(physSize, bold, mono);
  ctx.textAlign = align;
  ctx.textBaseline = baseline;

  const hasTransform =
    rotation !== 0 || Math.abs(scaleX - 1) > 0.001 || Math.abs(scaleY - 1) > 0.001;
  let drawX = px;
  let drawY = py;
  if (hasTransform) {
    ctx.translate(px, py);
    if (rotation !== 0) {
      ctx.rotate(rotation);
    }
    if (Math.abs(scaleX - 1) > 0.001 || Math.abs(scaleY - 1) > 0.001) {
      ctx.scale(scaleX, scaleY);
    }
    drawX = 0;
    drawY = 0;
  }

  if (outlineColor !== false) {
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    if (glowColor) {
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = Math.max(2, glowBlur * metrics.dpr);
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    }
    ctx.lineWidth = Math.max(1.5, outlineWidth * metrics.dpr);
    ctx.strokeStyle = outlineColor;
    if (physMaxW !== undefined) {
      ctx.strokeText(text, drawX, drawY, physMaxW);
    } else {
      ctx.strokeText(text, drawX, drawY);
    }
    if (glowColor) {
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';
    }
  }

  if (innerOutlineColor) {
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = Math.max(1, innerOutlineWidth * metrics.dpr);
    ctx.strokeStyle = innerOutlineColor;
    if (physMaxW !== undefined) {
      ctx.strokeText(text, drawX, drawY, physMaxW);
    } else {
      ctx.strokeText(text, drawX, drawY);
    }
  }

  if (glowColor && outlineColor === false) {
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = Math.max(2, glowBlur * metrics.dpr);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }

  if (gradientColors && typeof ctx.createLinearGradient === 'function') {
    const halfH = Math.max(6, physSize * 0.56);
    const grad = ctx.createLinearGradient(drawX, drawY - halfH, drawX, drawY + halfH);
    grad.addColorStop(0, gradientColors[0]);
    grad.addColorStop(1, gradientColors[1]);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = color;
  }

  if (physMaxW !== undefined) {
    ctx.fillText(text, drawX, drawY, physMaxW);
  } else {
    ctx.fillText(text, drawX, drawY);
  }
  ctx.restore();
}

/**
 * Draw a crisp pixel-aligned beveled arcade box directly on Layer 2 (used for
 * high-z foreground overlays like Boss Cut-in, Event Banner, and Threat CTA pills
 * so lower-z HD text never bleeds through them).
 */
export function drawHdBox(
  ctx: CanvasRenderingContext2D,
  logicalX: number,
  logicalY: number,
  logicalW: number,
  logicalH: number,
  metrics: HdMetrics,
  fill: string,
  border: string,
  highlight?: string,
  borderPxLogical = 1,
): void {
  const x = Math.round((logicalX + metrics.shakeX) * metrics.scaleX);
  const y = Math.round((logicalY + metrics.shakeY) * metrics.scaleY);
  const w = Math.max(4, Math.round(logicalW * metrics.scaleX));
  const h = Math.max(4, Math.round(logicalH * metrics.scaleY));
  const bw = Math.max(1, Math.round(borderPxLogical * metrics.scale));

  ctx.fillStyle = border;
  ctx.fillRect(x + bw, y, w - bw * 2, bw);
  ctx.fillRect(x + bw, y + h - bw, w - bw * 2, bw);
  ctx.fillRect(x, y + bw, bw, h - bw * 2);
  ctx.fillRect(x + w - bw, y + bw, bw, h - bw * 2);

  ctx.fillStyle = fill;
  ctx.fillRect(x + bw, y + bw, w - bw * 2, h - bw * 2);

  if (highlight) {
    ctx.fillStyle = highlight;
    ctx.fillRect(x + bw, y + bw, w - bw * 2, bw);
  }
}

/**
 * Draw a crisp vector-sharp heart icon on Layer 2 for Run Hearts HUD.
 */
export function drawHdHeart(
  ctx: CanvasRenderingContext2D,
  logicalCx: number,
  logicalCy: number,
  logicalRadius: number,
  metrics: HdMetrics,
  filled: boolean,
): void {
  const cx = (logicalCx + metrics.shakeX) * metrics.scaleX;
  const cy = (logicalCy + metrics.shakeY) * metrics.scaleY;
  const r = Math.max(3, logicalRadius * metrics.scale);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy + r * 0.82);
  ctx.bezierCurveTo(cx - r * 1.15, cy + r * 0.12, cx - r * 1.05, cy - r * 0.85, cx, cy - r * 0.32);
  ctx.bezierCurveTo(cx + r * 1.05, cy - r * 0.85, cx + r * 1.15, cy + r * 0.12, cx, cy + r * 0.82);
  ctx.closePath();

  ctx.fillStyle = filled ? PALETTE.heartRed : PALETTE.heartDark;
  ctx.fill();
  ctx.lineWidth = Math.max(1.2, 1.3 * metrics.dpr);
  ctx.strokeStyle = filled ? '#FFF2F5' : '#7D3048';
  ctx.stroke();

  if (filled) {
    // Crisp glossy highlight dot
    ctx.fillStyle = PALETTE.heartHighlight;
    ctx.beginPath();
    ctx.arc(cx - r * 0.36, cy - r * 0.25, Math.max(1, r * 0.19), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Legacy helper retained for backward compatibility; Layer 1 pixel buffer draws zero text.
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
 * Draw a crisp pixel beveled rectangle (classic 16-bit arcade frame) on Layer 1.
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
