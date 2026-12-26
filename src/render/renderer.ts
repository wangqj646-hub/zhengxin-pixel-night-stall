/**
 * High-craft Dual-Layer 2D Canvas Renderer for 《正新鸡排：像素深夜摊》 v5.0
 * ("Balatro × Raccoon Coin Pusher" Overhaul).
 *
 * Architecture — True Dual-Layer Pipeline:
 *   Layer 1 (`pixelCanvas`, 640x360 landscape or 360x640 portrait):
 *     100% pure retro pixel art drawn at integer coordinates with `imageSmoothingEnabled = false`.
 *     ZERO text is ever drawn onto `pixelCanvas`.
 *   Layer 2 (`this.canvas`, native CSS × DPR physical resolution):
 *     1. Nearest-neighbor blit of `pixelCanvas` (with centered Bullet-Time zoom when active).
 *     2. Switch to `imageSmoothingEnabled = true` and flush z-sorted HD UI / Chinese typography,
 *        Wave Queue Counter, Evolving On-Fire Revenue Bar (Gold / Blue Flame / Purple-Gold Lightning),
 *        Speed Toggle (`1x`/`1.5x`), Positive Frenzy Overclock Gauge, 4 Full-Screen Pixel Spectacles,
 *        Boss Rule-Rewrite Bar, Sealed Card Talisman 「封」, Manual Close-Shift Banner & Bullet-Time Cinema!
 */

import { formatCNDelta, formatCNMoney, formatMult } from '../config/format';
import {
  BOSS_DEFINITIONS,
  FOODS,
  ROGUE_CARD_MAP,
  SEASONINGS,
  SEASONING_LIST,
  SPECTACLE_DEFINITIONS,
} from '../config/gameData';
import type {
  BossId,
  BossState,
  BulletTimeState,
  CustomerEntity,
  FoodKind,
  FryerSlot,
  FryWindow,
  HudSnapshot,
  InspectionAuditState,
  LayoutOrientation,
  PlatedItem,
  RogueArchetype,
  SeasoningKind,
  SpectacleState,
  TacticalItemId,
  VisualEffectEvent,
} from '../types/game';
import {
  computeLayout,
  computeSeparatedRascalRect,
  getChainCardTileRect,
  getLogicalDimensions,
  getPigeonCenter,
  getSnapshotRascals,
  getStallZones,
  getTrashCornerRect,
  getWorkerPigeonPosition,
  type Rect,
  type StallLayout,
  type StallZoneBoxes,
} from './layout';
import {
  drawHdBox,
  drawHdHeart,
  drawHdText,
  drawPixelBox,
  lerpColor,
  PALETTE,
  rgba,
  type HdMetrics,
  type HdTextOptions,
} from './palette';
import {
  drawAutoFryerArmSprite,
  drawBluePixelFlames,
  drawChickenKingMascot,
  drawCometNuggetSprite,
  drawConveyorBeltSprite,
  drawCustomerSprite,
  drawDeliveryBag,
  drawDivingPigeonSprite,
  drawFeatherSprite,
  drawFlourBowl,
  drawFoodSprite,
  drawGoldenCutletTowerTile,
  drawGoldenSlashLine,
  drawHudIcon,
  drawMiniLanternSprite,
  drawPigeonSprite,
  drawPixelChiliSprite,
  drawPurpleGoldLightning,
  drawPurpleGrudgeAura,
  drawRascalMischiefSprite,
  drawSealedTalismanSprite,
  drawShootingStarSprite,
  drawSpinningCoinSprite,
  drawSwingingLantern,
  drawTakeoutScooterBag,
  drawWorkerPigeonSprite,
  drawZhengxinLogo,
  type HudIconKind,
} from './sprites';

interface PixelParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
  drag: number;
  kind: 'dot' | 'star' | 'smoke' | 'feather' | 'coin' | 'ring' | 'spark';
  phase: number;
}

interface PhysicsCoin {
  x: number;
  y: number;
  vx: number;
  vy: number;
  bounces: number;
  maxBounces: number;
  age: number;
  vacuumDelay: number;
  vacuumSpeed: number;
  spinPhase: number;
  spinRate: number;
  floorY: number;
  scale: number;
  glint: boolean;
}

interface FloatingTextItem {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  big: boolean;
  life: number;
  maxLife: number;
  arcToWallet?: boolean;
  startX?: number;
  startY?: number;
  targetX?: number;
  targetY?: number;
}

interface ServeArcItem {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  slotCenterX: number;
  slotTopY: number;
  progress: number;
  duration: number;
  reward: number;
  combo: number;
  perfect: boolean;
}

interface TakeoutArcItem {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  progress: number;
  duration: number;
  payout: number;
  foodName: string;
}

interface ChainBeamItem {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  color: string;
  label: string;
  life: number;
  maxLife: number;
}

interface OilChainArcItem {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  mult: number;
  life: number;
  maxLife: number;
}

interface AromaWaveItem {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  color: string;
  flavorLabel: string;
  life: number;
  maxLife: number;
}

interface MultiplierAvalancheItem {
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  lane: 0 | 1;
  base: number;
  factors: number[];
  total: number;
  tag: string;
  life: number;
  maxLife: number;
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  layer: 0 | 1;
}

interface CityBuilding {
  xFrac: number;
  wFrac: number;
  h: number;
  layer: 0 | 1;
  windows: Array<{ col: number; row: number; warm: boolean; blinkSeed: number }>;
  hasBeacon: boolean;
}

interface HdDrawOp {
  z: number;
  seq: number;
  draw: (ctx: CanvasRenderingContext2D, metrics: HdMetrics) => void;
}

const BOSS_ICONS: Record<BossId, string> = {
  college_horde: '🎓',
  overtime_workers: '💼',
  rascal_frenzy: '😈',
};

const BOSS_COMPACT_RULES: Record<BossId, string> = {
  college_horde: '🎓 散单×0.5 · 套餐/连击×2.5',
  overtime_workers: '💼 非完美¥0 · 完美金脆×3.0',
  rascal_frenzy: '😈 每4单贴封条禁卡 · 改口',
};

const TACTICAL_BADGES: Record<
  TacticalItemId,
  { short: string; compact: string; bg: string; border: string; text: string }
> = {
  anti_burn_gel: {
    short: '🧊防焦',
    compact: '🧊',
    bg: '#10354A',
    border: PALETTE.neonCyan,
    text: PALETTE.iceLight,
  },
  temp_delivery_pass: {
    short: '🛍️飞袋',
    compact: '🛍️',
    bg: '#173E26',
    border: PALETTE.neonGreen,
    text: '#D4FFE2',
  },
  double_wealth_charm: {
    short: '🧧1.5×',
    compact: '🧧',
    bg: '#4F121B',
    border: PALETTE.zxYellow,
    text: PALETTE.zxYellowLight,
  },
  emergency_soda: {
    short: '🥤回心',
    compact: '🥤',
    bg: '#1D2954',
    border: PALETTE.neonCyan,
    text: PALETTE.zxWhite,
  },
};

function getArchetypeColors(archetype: RogueArchetype): {
  bg: string;
  border: string;
  accent: string;
} {
  switch (archetype) {
    case 'blaze':
      return { bg: '#3B190B', border: PALETTE.chainBlaze, accent: PALETTE.ultGold };
    case 'spice':
      return { bg: '#3D1025', border: PALETTE.chainSpice, accent: '#FFA8C7' };
    case 'side':
      return { bg: '#0E2E3B', border: PALETTE.chainSide, accent: PALETTE.iceLight };
    case 'curse':
      return { bg: '#2B1442', border: PALETTE.chainCurse, accent: '#E0C2FF' };
    case 'flex':
    default:
      return { bg: '#332A0D', border: PALETTE.chainFlex, accent: PALETTE.zxYellowLight };
  }
}

function formatFactor(f: number): string {
  const r = Math.round(f * 10) / 10;
  return Number.isInteger(r) ? `${r}` : r.toFixed(1);
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function canItemSatisfyReq(
  item: PlatedItem,
  food: FoodKind,
  seasoning: SeasoningKind | null,
  requirePerfect?: boolean,
  hasKingFormula = false,
): boolean {
  if (item.food !== food) return false;
  if (food === 'burger') return true;
  if (hasKingFormula && item.seasoning !== null) return true;
  if (requirePerfect && item.quality !== 'perfect' && !item.phoenixCrisp) return false;
  return item.seasoning === seasoning;
}

function inspectCustomerServability(
  customer: CustomerEntity,
  snapshot: HudSnapshot,
): { anyReady: boolean; allReady: boolean } {
  if (customer.leaving || customer.satisfied) {
    return { anyReady: false, allReady: false };
  }

  const hasKingFormula = (snapshot.cards?.spice_king_formula ?? 0) >= 1;
  let unfulfilledCount = 0;
  let readyCount = 0;

  // Track simulated consumption so multi-item identical orders reflect true availability
  const usedPlated = new Set<number>();
  let usedSausages = 0;
  let usedPlum = 0;
  let usedLemon = 0;

  for (const req of customer.items) {
    if (req.fulfilled) continue;
    unfulfilledCount++;
    let found = false;

    if (req.food === 'sausage') {
      if (snapshot.sausages.unlocked && snapshot.sausages.readyCount > usedSausages) {
        usedSausages++;
        found = true;
      }
    } else if (req.food === 'plum_juice') {
      if (snapshot.drinks.plum_juice.unlocked && snapshot.drinks.plum_juice.readyCount > usedPlum) {
        usedPlum++;
        found = true;
      }
    } else if (req.food === 'lemon_tea') {
      if (snapshot.drinks.lemon_tea.unlocked && snapshot.drinks.lemon_tea.readyCount > usedLemon) {
        usedLemon++;
        found = true;
      }
    } else {
      for (let i = 0; i < snapshot.plating.length; i++) {
        if (usedPlated.has(i)) continue;
        if (
          canItemSatisfyReq(
            snapshot.plating[i],
            req.food,
            req.seasoning,
            req.requirePerfect,
            hasKingFormula,
          )
        ) {
          usedPlated.add(i);
          found = true;
          break;
        }
      }
    }

    if (found) readyCount++;
  }

  return {
    anyReady: readyCount > 0,
    allReady: unfulfilledCount > 0 && readyCount === unfulfilledCount,
  };
}

function getNeededSeasoningsForSelected(snapshot: HudSnapshot): Set<SeasoningKind> {
  const needed = new Set<SeasoningKind>();
  const sel = snapshot.plating[snapshot.selectedPlatingIndex];
  if (!sel || sel.food === 'burger' || sel.seasoning !== null) return needed;

  for (const c of snapshot.customers) {
    if (!c || c.leaving || c.satisfied) continue;
    for (const req of c.items) {
      if (req.fulfilled) continue;
      if (req.food === sel.food && req.seasoning) {
        if (!req.requirePerfect || sel.quality === 'perfect' || sel.phoenixCrisp) {
          needed.add(req.seasoning);
        }
      }
    }
  }
  return needed;
}

function doesPlatedMatchAnyCustomer(item: PlatedItem, snapshot: HudSnapshot): boolean {
  if (item.matched) return true;
  const hasKingFormula = (snapshot.cards?.spice_king_formula ?? 0) >= 1;
  for (const c of snapshot.customers) {
    if (!c || c.leaving || c.satisfied) continue;
    for (const req of c.items) {
      if (req.fulfilled) continue;
      if (canItemSatisfyReq(item, req.food, req.seasoning, req.requirePerfect, hasKingFormula)) {
        return true;
      }
    }
  }
  return false;
}

export class PixelRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly pixelCanvas: HTMLCanvasElement | null;
  private readonly pixelCtx: CanvasRenderingContext2D;

  private orientation: LayoutOrientation = 'landscape';
  private displayCssWidth = 1280;
  private displayCssHeight = 720;
  private displayDpr = 1;
  private hasExplicitDisplaySize = false;

  private lastLayout: StallLayout | null = null;
  private hoverHitboxId: string | null = null;
  private time = 0;
  private ambientTimer = 0;
  private walletPulseTimer = 0;
  private lastSpectacleStep = -1;
  private spectacleStepPulseTimer = 0;
  private lastSpectacleClimax = false;
  private spectacleClimaxFlashTimer = 0;
  private lastRenderedDay = -1;

  private readonly hdOps: HdDrawOp[] = [];
  private hdSeq = 0;

  private readonly pendingEffects: VisualEffectEvent[] = [];
  private readonly particles: PixelParticle[] = [];
  private readonly physicsCoins: PhysicsCoin[] = [];
  private readonly floatingTexts: FloatingTextItem[] = [];
  private readonly serveArcs: ServeArcItem[] = [];
  private readonly takeoutArcs: TakeoutArcItem[] = [];
  private readonly chainBeams: ChainBeamItem[] = [];
  private readonly oilArcs: OilChainArcItem[] = [];
  private readonly aromaWaves: AromaWaveItem[] = [];
  private readonly avalanches: MultiplierAvalancheItem[] = [];
  private readonly raindrops: RainDrop[] = [];
  private readonly buildings: CityBuilding[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Unable to acquire 2D canvas context');
    }
    this.ctx = context;

    // Layer 1 offscreen pixel-art buffer (headless/Node-safe fallback if document unavailable)
    const buffer = this.createPixelBuffer();
    if (buffer) {
      this.pixelCanvas = buffer.canvas;
      this.pixelCtx = buffer.ctx;
    } else {
      this.pixelCanvas = null;
      this.pixelCtx = context;
    }

    this.syncCanvasSize();
    this.initRain();
    this.initSkyline();
  }

  private createPixelBuffer(): {
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
  } | null {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return null;
    }
    const off = document.createElement('canvas');
    if (!off || typeof off.getContext !== 'function') {
      return null;
    }
    const offCtx = off.getContext('2d');
    if (!offCtx) return null;
    return { canvas: off, ctx: offCtx };
  }

  private syncCanvasSize(): void {
    const { width: logicalW, height: logicalH } = getLogicalDimensions(this.orientation);

    if (this.pixelCanvas) {
      if (this.pixelCanvas.width !== logicalW) this.pixelCanvas.width = logicalW;
      if (this.pixelCanvas.height !== logicalH) this.pixelCanvas.height = logicalH;
      this.pixelCtx.imageSmoothingEnabled = false;
    }

    if (!this.hasExplicitDisplaySize) {
      // Headless / uninitialized sensible default: 2x HD buffer (1280x720 or 720x1280)
      this.displayCssWidth = logicalW * 2;
      this.displayCssHeight = logicalH * 2;
      this.displayDpr = 1;
    }

    const targetW = Math.max(logicalW, Math.round(this.displayCssWidth * this.displayDpr));
    const targetH = Math.max(logicalH, Math.round(this.displayCssHeight * this.displayDpr));

    if (this.pixelCanvas) {
      if (this.canvas.width !== targetW) this.canvas.width = targetW;
      if (this.canvas.height !== targetH) this.canvas.height = targetH;
    } else {
      // Fallback when running in minimal Node mock without offscreen canvas
      if (this.canvas.width !== logicalW) this.canvas.width = logicalW;
      if (this.canvas.height !== logicalH) this.canvas.height = logicalH;
    }
  }

  private queueHdDraw(
    z: number,
    draw: (ctx: CanvasRenderingContext2D, metrics: HdMetrics) => void,
  ): void {
    this.hdOps.push({ z, seq: this.hdSeq++, draw });
  }

  private queueHdText(
    z: number,
    text: string,
    logicalX: number,
    logicalY: number,
    options: HdTextOptions = {},
  ): void {
    if (!text) return;
    this.hdOps.push({
      z,
      seq: this.hdSeq++,
      draw: (ctx, metrics) => {
        drawHdText(ctx, text, logicalX, logicalY, metrics, options);
      },
    });
  }

  private initRain(): void {
    const rand = seededRand(20261225);
    for (let i = 0; i < 95; i++) {
      this.raindrops.push({
        x: rand() * 680,
        y: rand() * 660,
        len: 5 + Math.floor(rand() * 8),
        speed: 190 + rand() * 140,
        layer: i % 3 === 0 ? 1 : 0,
      });
    }
  }

  private initSkyline(): void {
    const rand = seededRand(88888);
    // Far layer buildings
    for (let i = 0; i < 11; i++) {
      const wFrac = 0.08 + rand() * 0.06;
      const h = 38 + Math.floor(rand() * 54);
      const windows: CityBuilding['windows'] = [];
      for (let r = 0; r < 6; r++) {
        for (let c = 0; c < 4; c++) {
          if (rand() > 0.42) {
            windows.push({
              col: c,
              row: r,
              warm: rand() > 0.25,
              blinkSeed: rand() * 20,
            });
          }
        }
      }
      this.buildings.push({
        xFrac: i * 0.095 - 0.02,
        wFrac,
        h,
        layer: 0,
        windows,
        hasBeacon: rand() > 0.65,
      });
    }
    // Near layer buildings
    for (let i = 0; i < 8; i++) {
      const wFrac = 0.1 + rand() * 0.07;
      const h = 28 + Math.floor(rand() * 40);
      const windows: CityBuilding['windows'] = [];
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 4; c++) {
          if (rand() > 0.36) {
            windows.push({
              col: c,
              row: r,
              warm: rand() > 0.2,
              blinkSeed: rand() * 20,
            });
          }
        }
      }
      this.buildings.push({
        xFrac: i * 0.13 - 0.01,
        wFrac,
        h,
        layer: 1,
        windows,
        hasBeacon: false,
      });
    }
  }

  public setOrientation(orientation: LayoutOrientation): void {
    if (this.orientation !== orientation) {
      this.orientation = orientation;
      if (this.hasExplicitDisplaySize) {
        const aspectMismatch =
          (orientation === 'portrait' && this.displayCssWidth > this.displayCssHeight) ||
          (orientation === 'landscape' && this.displayCssHeight > this.displayCssWidth);
        if (aspectMismatch) {
          const prevW = this.displayCssWidth;
          this.displayCssWidth = this.displayCssHeight;
          this.displayCssHeight = prevW;
        }
      }
      this.syncCanvasSize();
    }
  }

  /**
   * Configure Layer 2 HD display canvas backing resolution for razor-sharp native-DPR typography.
   */
  public setDisplaySize(cssWidth: number, cssHeight: number, dpr: number): void {
    const { width: logicalW, height: logicalH } = getLogicalDimensions(this.orientation);
    const safeCssW = Math.max(logicalW * 0.5, Number.isFinite(cssWidth) ? cssWidth : logicalW);
    const safeCssH = Math.max(logicalH * 0.5, Number.isFinite(cssHeight) ? cssHeight : logicalH);
    const safeDpr = Math.max(1, Math.min(4, Number.isFinite(dpr) && dpr > 0 ? dpr : 1));

    this.displayCssWidth = safeCssW;
    this.displayCssHeight = safeCssH;
    this.displayDpr = safeDpr;
    this.hasExplicitDisplaySize = true;
    this.syncCanvasSize();
  }

  public getLogicalSize(): { width: number; height: number } {
    return getLogicalDimensions(this.orientation);
  }

  public getLastLayout(): StallLayout | null {
    return this.lastLayout;
  }

  public pushEffects(effects: VisualEffectEvent[]): void {
    for (let i = 0; i < effects.length; i++) {
      this.pendingEffects.push(effects[i]);
    }
  }

  public setHoverHitboxId(id: string | null): void {
    this.hoverHitboxId = id;
  }

  public render(snapshot: HudSnapshot, dt: number): StallLayout {
    const safeDt = Math.min(0.1, Math.max(0, dt));
    this.time += safeDt;

    this.syncCanvasSize();
    this.hdOps.length = 0;
    this.hdSeq = 0;

    const pCtx = this.pixelCtx;
    pCtx.imageSmoothingEnabled = false;

    const layout = computeLayout(this.orientation, snapshot);
    this.lastLayout = layout;
    const hasDrumstickNuggets = (snapshot.upgrades.unlock_drumstick_nuggets ?? 0) >= 1;
    const zones = getStallZones(this.orientation, hasDrumstickNuggets);

    // Clear stale toasts & avalanches across night transitions so prior-shift FX never bleed over
    if (
      snapshot.phase === 'title' ||
      (this.lastRenderedDay !== -1 && snapshot.day !== this.lastRenderedDay)
    ) {
      this.avalanches.length = 0;
      this.floatingTexts.length = 0;
    }
    this.lastRenderedDay = snapshot.day;

    // Flush queued effect events now that we have current layout coordinates
    this.consumeEffects(layout, zones, snapshot);
    this.updateParticles(safeDt, layout, zones, snapshot);

    const { width, height } = layout;

    // Base fill so screen shake never shows unrendered edges
    pCtx.fillStyle = PALETTE.skyTop;
    pCtx.fillRect(0, 0, width, height);

    const isTitle = snapshot.phase === 'title';
    const spectacleActive = Boolean(!isTitle && snapshot.spectacle?.active);

    // Track Spectacle step transitions (elastic multiplier bounce) & climax trigger (white-gold nuclear flash!)
    if (spectacleActive && snapshot.spectacle) {
      const spec = snapshot.spectacle;
      if (spec.step !== this.lastSpectacleStep) {
        this.lastSpectacleStep = spec.step;
        this.spectacleStepPulseTimer = 0.36;
      } else if (this.spectacleStepPulseTimer > 0) {
        this.spectacleStepPulseTimer = Math.max(0, this.spectacleStepPulseTimer - safeDt);
      }
      if (spec.climaxFired && !this.lastSpectacleClimax) {
        this.lastSpectacleClimax = true;
        this.spectacleClimaxFlashTimer = 0.36;
      } else if (this.spectacleClimaxFlashTimer > 0) {
        this.spectacleClimaxFlashTimer = Math.max(0, this.spectacleClimaxFlashTimer - safeDt);
      }
    } else {
      this.lastSpectacleStep = -1;
      this.spectacleStepPulseTimer = 0;
      this.lastSpectacleClimax = false;
      this.spectacleClimaxFlashTimer = 0;
    }

    // Integer screen shake offset (applied cleanly in lockstep to BOTH Layer 1 and Layer 2!)
    let shakeX = 0;
    let shakeY = 0;
    let shakeMag = 0;
    if (snapshot.shakeTimer > 0 && snapshot.shakeIntensity > 0) {
      shakeMag = Math.min(8, Math.max(1, Math.round(snapshot.shakeIntensity)));
    }
    if (spectacleActive && snapshot.spectacle && snapshot.spectacle.elapsed < 0.16) {
      // Vigorous entry shake synced with 0.16s full-screen white cut-in flash!
      shakeMag = Math.max(shakeMag, 5);
    }
    if (shakeMag > 0) {
      shakeX = Math.round((Math.random() * 2 - 1) * shakeMag);
      shakeY = Math.round((Math.random() * 2 - 1) * shakeMag);
    }

    pCtx.save();
    if (shakeX !== 0 || shakeY !== 0) {
      pCtx.translate(shakeX, shakeY);
    }

    // === LAYER 1: PURE RETRO PIXEL ART (ZERO TEXT ON pixelCanvas) ===

    // 1. Rainy Night Sky, Distant Pixel City (with Chili Street Takeover redness & Aurora curtains!)
    this.drawNightSkyAndCity(pCtx, layout, snapshot);

    // 2. Back-layer Rain Streaks
    this.drawRainLayer(pCtx, layout, snapshot.rainIntensity, 0);

    // 3. Power Flicker Dimming on Alley Backdrop
    if (snapshot.powerDim > 0) {
      const flickerPulse = 0.85 + 0.15 * Math.sin(this.time * 28);
      const baseDim = snapshot.powerDim * 0.78;
      pCtx.fillStyle = rgba('#040716', Math.min(0.84, baseDim * flickerPulse));
      pCtx.fillRect(0, 0, width, layout.counterY);
    }

    // 4. Stall Backframe, Signboard, Awning, Bulbs, Lanterns & Helper Mascot
    this.drawStallStructureAndSign(pCtx, layout, zones, snapshot, isTitle);

    // 5. Title Showcase OR Active Gameplay Window + Counter + Chain Bar
    if (isTitle) {
      this.drawTitleShowcase(pCtx, layout, zones, snapshot);
    } else {
      // Circling Worker Pigeons & 👑 金冠鸽王 along the upper awning sky lane!
      this.drawWorkerPigeonSquad(pCtx, layout, snapshot);

      // Customer Window
      this.drawCustomers(pCtx, layout, snapshot);

      // Stainless Steel Counter & All 4 Gameplay Zones + Automation God-Gear + Positive Frenzy Gauge
      this.drawCounterWorkspace(pCtx, layout, zones, snapshot);

      // Build 连锁触发栏 (with Boss 3 Crimson Sealed Talisman!) + Live Multiplier Pills + Smart Space Cue
      this.renderChainBar(pCtx, layout, zones, snapshot);

      // Helper Mascot speech bubble (queued onto Layer 2 so nothing bleeds through)
      const hasHelper =
        (snapshot.upgrades.helper_king ?? 0) >= 1 ||
        (snapshot.cards?.side_king_turbo ?? 0) >= 1 ||
        (snapshot.cards?.side_chaos_tamer ?? 0) >= 1;
      if (hasHelper && snapshot.helperAnimTimer > 0 && snapshot.helperSpeech && !spectacleActive) {
        this.queueHelperSpeech(zones.helperSpot, snapshot.helperSpeech, layout.width);
      }

      // Pigeon Thief (high-priority foreground threat!)
      if (snapshot.pigeon.active) {
        this.drawPigeon(pCtx, layout, snapshot);
      }

      // Boss 3 Dual Simultaneous Rascal Mischief Kids (highest-priority foreground threats!)
      this.drawRascals(pCtx, layout, zones, snapshot);

      // Hover feedback crisp pixel border
      if (this.hoverHitboxId) {
        const hovered = layout.hitboxes.find((h) => h.id === this.hoverHitboxId);
        if (
          hovered &&
          hovered.action.type !== 'shoo_pigeon' &&
          hovered.action.type !== 'flick_rascal' &&
          hovered.action.type !== 'close_shift'
        ) {
          pCtx.fillStyle = rgba(PALETTE.zxYellowLight, 0.12);
          pCtx.fillRect(hovered.x + 1, hovered.y + 1, hovered.w - 2, hovered.h - 2);
          drawPixelBox(
            pCtx,
            hovered.x,
            hovered.y,
            hovered.w,
            hovered.h,
            'rgba(0,0,0,0)',
            PALETTE.zxYellowLight,
          );
        }
      }
    }

    // 6. Foreground Rain Streaks & Awning Splashes
    this.drawRainLayer(pCtx, layout, snapshot.rainIntensity, 1);

    // 7. Dopamine Chain FX (Aroma Waves, Oil Arcs, Energy Beams), Takeout & Serve Arcs, Particles
    const bt = snapshot.bulletTime;
    const btActive = Boolean(bt?.active);
    this.drawAromaWaves(pCtx);
    this.drawOilChainArcs(pCtx);
    this.drawChainBeams(pCtx);
    this.drawServeArcs(pCtx);
    this.drawTakeoutArcs(pCtx);
    this.drawParticles(pCtx);
    // Skip gameplay floating toasts & avalanches during active Spectacle so Top Title & giant ×NN! stay 100% uncluttered!
    if (!spectacleActive) {
      this.queueMultiplierAvalanches(zones);
      this.queueFloatingTexts(zones, Boolean(snapshot.shiftReadyToClose), btActive);
    }

    // 7B. Full-Screen Pixel Spectacle Ultimate Stage Takeover (Layer 1 Pixel Art + Layer 2 HD Multiplier/Cards!)
    if (spectacleActive && snapshot.spectacle) {
      this.drawSpectacleLayer1(pCtx, layout, zones, snapshot, snapshot.spectacle);
      this.queueSpectacleLayer2(layout, zones, snapshot, snapshot.spectacle);
    }

    // 8. Boss Rule-Rewrite Bar / Cut-ins / Inspection / Tutorial / Event / Close-Shift CTA / Top HUD
    if (!isTitle) {
      const hasEventBanner = Boolean(snapshot.activeEvent && snapshot.activeEvent.bannerTimer > 0);
      const hasBoss = snapshot.boss !== null;
      const hasInspection = Boolean(snapshot.inspection?.active);

      if (hasBoss && snapshot.boss) {
        this.queueBossProgressBar(zones.bossBar, snapshot.boss, snapshot);
        if (snapshot.boss.introTimer > 0 && !spectacleActive) {
          this.queueBossIntroCutIn(layout, snapshot.boss, snapshot.day);
        }
        if ((snapshot.boss.phase2BannerTimer ?? 0) > 0 && !spectacleActive) {
          this.queueBossPhase2CutIn(layout, snapshot.boss);
        }
      } else if (
        snapshot.tutorialHint &&
        !hasEventBanner &&
        !hasInspection &&
        !spectacleActive &&
        !snapshot.shiftReadyToClose &&
        !btActive &&
        this.avalanches.length === 0
      ) {
        this.queueTutorialRibbon(zones.tutorialBar, snapshot.tutorialHint);
      }

      const hasBossCutIn = Boolean(
        hasBoss &&
          snapshot.boss &&
          (snapshot.boss.introTimer > 0 || (snapshot.boss.phase2BannerTimer ?? 0) > 0),
      );
      if (hasInspection && snapshot.inspection && !hasBossCutIn && !spectacleActive) {
        this.queueInspectionBadge(
          layout,
          zones.inspectionBadge,
          snapshot.inspection,
          hasBoss || hasEventBanner,
        );
      }

      if (hasEventBanner && !spectacleActive) {
        this.queueEventBanner(layout, snapshot);
      }

      if ((snapshot.ultActiveTimer ?? 0) > 0 && !spectacleActive) {
        this.queueGoldenUltBanner(layout, snapshot.ultActiveTimer ?? 0);
      }

      // Manual Close-Shift Lantern CTA Banner (when wave cleared & no spectacle running!)
      if (snapshot.shiftReadyToClose && !spectacleActive) {
        this.drawCloseShiftBanner(pCtx, zones.closeShiftRect, snapshot);
      }

      // Top HUD Bar (Wave Queue Counter, Evolving On-Fire Revenue Bar, Speed Toggle, Spectacle Ult, 6-Slot Build)
      this.drawTopHud(pCtx, layout, zones, snapshot);
    }

    // 8B. Physical Bouncing Pixel Coin Waterfall (bounces on counter & vacuums right into Top HUD wallet!)
    this.drawPhysicsCoins(pCtx);

    // 9. Spectacle / Golden Ult / Overclock / Fever Border & Hitstop Flash
    if (spectacleActive && snapshot.spectacle) {
      this.drawSpectacleBorder(pCtx, width, height, snapshot.spectacle);
    } else if ((snapshot.ultActiveTimer ?? 0) > 0) {
      this.drawGoldenUltBorder(pCtx, width, height);
    } else if ((snapshot.overclockTimer ?? 0) > 0) {
      this.drawOverclockBorder(pCtx, width, height);
    } else if (snapshot.feverTimer > 0) {
      this.drawFeverBorder(pCtx, width, height);
    }
    if (snapshot.hitstopTimer > 0) {
      pCtx.fillStyle = rgba(PALETTE.zxYellowLight, 0.14);
      pCtx.fillRect(0, 0, width, height);
    }

    pCtx.restore();

    // === LAYER 2: BLIT SHARP PIXEL BUFFER + FLUSH NATIVE-DPR HD TEXT & UI + BULLET-TIME CINEMA ===
    const displayCtx = this.ctx;
    const canvasW = this.canvas.width;
    const canvasH = this.canvas.height;
    const btZoom = btActive ? Math.max(1, Math.min(1.12, bt?.zoom || 1.0)) : 1;
    const applyZoom = btZoom > 1.001;
    const zoomCx = canvasW * 0.5;
    const zoomCy = canvasH * 0.5;

    if (this.pixelCanvas) {
      displayCtx.save();
      displayCtx.imageSmoothingEnabled = false;
      displayCtx.clearRect(0, 0, canvasW, canvasH);
      if (applyZoom) {
        displayCtx.translate(zoomCx, zoomCy);
        displayCtx.scale(btZoom, btZoom);
        displayCtx.translate(-zoomCx, -zoomCy);
      }
      displayCtx.drawImage(this.pixelCanvas, 0, 0, canvasW, canvasH);
      displayCtx.restore();
    }

    const scaleX = canvasW / width;
    const scaleY = canvasH / height;
    const metrics: HdMetrics = {
      scaleX,
      scaleY,
      scale: Math.min(scaleX, scaleY),
      cssScale: this.pixelCanvas ? this.displayCssWidth / width : 1,
      dpr: this.pixelCanvas ? this.displayDpr : 1,
      shakeX,
      shakeY,
    };

    displayCtx.save();
    displayCtx.imageSmoothingEnabled = true;
    if (applyZoom) {
      displayCtx.translate(zoomCx, zoomCy);
      displayCtx.scale(btZoom, btZoom);
      displayCtx.translate(-zoomCx, -zoomCy);
    }
    this.hdOps.sort((a, b) => a.z - b.z || a.seq - b.seq);
    for (let i = 0; i < this.hdOps.length; i++) {
      const op = this.hdOps[i];
      if (op.z >= 95) break;
      // During a Full-Screen Pixel Spectacle takeover, suppress lower-layer station/signboard/customer
      // & aroma/chain tag HD text (`z < 55 && z !== 51`) so the spectacle owns center stage cleanly
      // while radial sunburst rays (`z = 51`), Top HUD (`z = 55`), and Spectacle Layer 2 (`z = 76..78`) stay crisp!
      if (spectacleActive && op.z < 55 && op.z !== 51) continue;
      op.draw(displayCtx, metrics);
    }
    displayCtx.restore();

    // Unzoomed Screen-Space Cinema Pass: Bullet-Time Vignette, Golden Shockwave Ring & HD Burst Banner!
    if (btActive && bt) {
      displayCtx.save();
      displayCtx.imageSmoothingEnabled = true;
      this.drawBulletTimeCinemaOverlay(displayCtx, layout, metrics, bt);
      displayCtx.restore();
    }

    // Any z >= 95 screen-space HD ops
    const hasTopOps = this.hdOps.some((op) => op.z >= 95);
    if (hasTopOps) {
      displayCtx.save();
      displayCtx.imageSmoothingEnabled = true;
      for (let i = 0; i < this.hdOps.length; i++) {
        if (this.hdOps[i].z >= 95) {
          this.hdOps[i].draw(displayCtx, metrics);
        }
      }
      displayCtx.restore();
    }

    return layout;
  }

  // ==========================================================================
  // EFFECTS & PARTICLE SYSTEM
  // ==========================================================================

  private consumeEffects(
    layout: StallLayout,
    zones: StallZoneBoxes,
    snapshot: HudSnapshot,
  ): void {
    while (this.pendingEffects.length > 0) {
      const ev = this.pendingEffects.shift()!;
      switch (ev.type) {
        case 'flour_puff': {
          const cx = zones.flourRect.x + zones.flourRect.w * 0.5;
          const cy = zones.flourRect.y + zones.flourRect.h * 0.45;
          for (let i = 0; i < 14; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 18 + Math.random() * 44;
            this.particles.push({
              x: cx + (Math.random() - 0.5) * 14,
              y: cy + (Math.random() - 0.5) * 6,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 24,
              life: 0.42 + Math.random() * 0.25,
              maxLife: 0.67,
              size: 2 + Math.floor(Math.random() * 2),
              color: i % 2 === 0 ? PALETTE.zxWhite : PALETTE.zxCream,
              gravity: -18,
              drag: 0.92,
              kind: 'smoke',
              phase: Math.random() * 6,
            });
          }
          break;
        }

        case 'oil_splash': {
          const rect = layout.fryerRects[ev.fryerIndex] ?? layout.fryerRects[0];
          const cx = rect.x + rect.w * 0.5;
          const cy = rect.y + rect.h * 0.56;
          for (let i = 0; i < 16; i++) {
            const ang = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7;
            const spd = 35 + Math.random() * 55;
            this.particles.push({
              x: cx + (Math.random() - 0.5) * 20,
              y: cy,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              life: 0.35 + Math.random() * 0.25,
              maxLife: 0.6,
              size: i % 3 === 0 ? 2 : 1,
              color:
                i % 3 === 0
                  ? PALETTE.oilHighlight
                  : i % 2 === 0
                    ? PALETTE.oilBright
                    : PALETTE.zxWhite,
              gravity: 160,
              drag: 0.96,
              kind: 'dot',
              phase: 0,
            });
          }
          break;
        }

        case 'crisp_burst': {
          const rect = layout.fryerRects[ev.fryerIndex] ?? layout.fryerRects[0];
          const cx = rect.x + rect.w * 0.5;
          const cy = rect.y + rect.h * 0.46;
          const count = ev.perfect ? 22 : 12;
          if (ev.perfect) {
            this.particles.push({
              x: cx,
              y: cy,
              vx: 0,
              vy: 0,
              life: 0.36,
              maxLife: 0.36,
              size: 16,
              color: PALETTE.zxYellow,
              gravity: 0,
              drag: 1,
              kind: 'ring',
              phase: 0,
            });
          }
          for (let i = 0; i < count; i++) {
            const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.3;
            const spd = (ev.perfect ? 44 : 26) + Math.random() * 44;
            this.particles.push({
              x: cx,
              y: cy,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 14,
              life: 0.45 + Math.random() * 0.32,
              maxLife: 0.77,
              size: ev.perfect && i % 3 === 0 ? 3 : 2,
              color:
                i % 3 === 0
                  ? PALETTE.zxWhite
                  : i % 2 === 0
                    ? PALETTE.zxYellow
                    : PALETTE.neonGold,
              gravity: 90,
              drag: 0.94,
              kind: ev.perfect && i % 2 === 0 ? 'star' : 'dot',
              phase: Math.random() * 6,
            });
          }
          break;
        }

        case 'season_dust': {
          const rect = layout.platingRects[ev.platingIndex] ?? layout.platingRects[0];
          const cx = rect.x + rect.w * 0.45;
          const cy = rect.y + rect.h * 0.25;
          for (let i = 0; i < 18; i++) {
            this.particles.push({
              x: cx + (Math.random() - 0.5) * (rect.w * 0.65),
              y: cy - Math.random() * 10,
              vx: (Math.random() - 0.5) * 28,
              vy: 14 + Math.random() * 34,
              life: 0.38 + Math.random() * 0.25,
              maxLife: 0.63,
              size: i % 3 === 0 ? 2 : 1,
              color: i % 4 === 0 ? PALETTE.zxWhite : ev.color,
              gravity: 65,
              drag: 0.95,
              kind: 'dot',
              phase: 0,
            });
          }
          break;
        }

        case 'burger_pop': {
          const rect = layout.platingRects[ev.platingIndex] ?? layout.platingRects[0];
          const cx = rect.x + rect.w * 0.5;
          const cy = rect.y + rect.h * 0.5;
          const cols = [PALETTE.bunLight, PALETTE.lettuceLight, PALETTE.zxYellow, PALETTE.zxCream];
          for (let i = 0; i < 16; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 25 + Math.random() * 48;
            this.particles.push({
              x: cx,
              y: cy,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 20,
              life: 0.42 + Math.random() * 0.24,
              maxLife: 0.66,
              size: 2,
              color: cols[i % cols.length],
              gravity: 110,
              drag: 0.95,
              kind: i % 3 === 0 ? 'star' : 'dot',
              phase: 0,
            });
          }
          break;
        }

        case 'serve_arc': {
          const slot = layout.customerSlots[ev.customerSlot] ?? layout.customerSlots[0];
          const startRect = layout.platingRects[0];
          this.serveArcs.push({
            startX: startRect.x + startRect.w * 0.5,
            startY: startRect.y + 8,
            endX: slot.x + slot.w * 0.35,
            endY: slot.y + slot.h * 0.45,
            slotCenterX: slot.x + slot.w * 0.5,
            slotTopY: slot.y - 4,
            progress: 0,
            duration: 0.32,
            reward: ev.reward,
            combo: ev.combo,
            perfect: ev.perfect,
          });
          break;
        }

        case 'floating_text': {
          const isPortrait = this.orientation === 'portrait';
          const isServePayout =
            ev.text.includes('¥') ||
            ev.text.includes('连击') ||
            ev.text.includes('暴击') ||
            ev.text.includes('完美') ||
            ev.text.includes('套餐');
          const customerTopY =
            layout.customerSlots[0]?.y ?? (isPortrait ? 111 : 92);
          const customerBotY =
            customerTopY + (layout.customerSlots[0]?.h ?? (isPortrait ? 105 : 87));
          const x = Math.max(36, Math.min(layout.width - 36, ev.xNorm * layout.width));
          let y = Math.max(44, Math.min(layout.height - 24, ev.yNorm * layout.height));
          // Keep serve/combo payouts, FEVER/top-alley toasts (`yNorm <= 0.25`), and Portrait
          // mid-alley bursts that would overlap `备料裹粉` (`prepZone`) cleanly above `customerTopY - 4`!
          const inCustomerBand = y >= customerTopY - 12 && y <= customerBotY;
          const inPortraitPrepBand =
            isPortrait &&
            y >= zones.prepZone.y - 8 &&
            y <= zones.prepZone.y + zones.prepZone.h + 8;
          const arcToWallet =
            isServePayout && (inCustomerBand || inPortraitPrepBand || ev.yNorm <= 0.34);
          if (arcToWallet || ev.yNorm <= 0.25 || inPortraitPrepBand) {
            y = customerTopY - 4;
          }
          this.pushFloatingText(
            x,
            y,
            ev.text,
            ev.color,
            Boolean(ev.big),
            zones,
            snapshot.boss !== null,
            layout,
            arcToWallet,
          );
          break;
        }

        case 'feathers': {
          const pCenter = getPigeonCenter(this.orientation, {
            ...snapshot.pigeon,
            xNorm: ev.xNorm,
            yNorm: ev.yNorm,
          });
          const fCols = [PALETTE.pigeonLight, PALETTE.zxWhite, PALETTE.pigeonNeckTeal, PALETTE.pigeonMid];
          for (let i = 0; i < 18; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 28 + Math.random() * 68;
            this.particles.push({
              x: pCenter.x + (Math.random() - 0.5) * 14,
              y: pCenter.y + (Math.random() - 0.5) * 10,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 35,
              life: 0.75 + Math.random() * 0.45,
              maxLife: 1.2,
              size: 2,
              color: fCols[i % fCols.length],
              gravity: 34,
              drag: 0.94,
              kind: 'feather',
              phase: Math.random() * Math.PI * 2,
            });
          }
          break;
        }

        case 'burnt_smoke': {
          const rect = layout.fryerRects[ev.fryerIndex] ?? layout.fryerRects[0];
          const cx = rect.x + rect.w * 0.5;
          const cy = rect.y + rect.h * 0.48;
          for (let i = 0; i < 16; i++) {
            this.particles.push({
              x: cx + (Math.random() - 0.5) * 20,
              y: cy + (Math.random() - 0.5) * 10,
              vx: (Math.random() - 0.5) * 22,
              vy: -24 - Math.random() * 34,
              life: 0.7 + Math.random() * 0.45,
              maxLife: 1.15,
              size: 3 + Math.floor(Math.random() * 3),
              color: i % 2 === 0 ? '#2C2626' : '#524949',
              gravity: -12,
              drag: 0.96,
              kind: 'smoke',
              phase: Math.random() * 6,
            });
          }
          break;
        }

        case 'helper_action': {
          const hx = zones.helperSpot.x + zones.helperSpot.w * 0.5;
          const hy = zones.helperSpot.y + 12;
          for (let i = 0; i < 10; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 20 + Math.random() * 35;
            this.particles.push({
              x: hx,
              y: hy,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 12,
              life: 0.55,
              maxLife: 0.55,
              size: 2,
              color: i % 2 === 0 ? PALETTE.zxYellow : PALETTE.zxRedLight,
              gravity: 30,
              drag: 0.95,
              kind: 'star',
              phase: 0,
            });
          }
          // Skip duplicating text if helperSpeech white bubble is already showing!
          if (ev.text && !snapshot.helperSpeech) {
            this.pushFloatingText(
              Math.max(52, hx + 18),
              Math.max(46, hy - 6),
              ev.text,
              PALETTE.zxYellow,
              false,
              zones,
              snapshot.boss !== null,
              layout,
            );
          }
          break;
        }

        // === NEW v2 VISUAL FX ===

        case 'coin_shower': {
          // Physical bouncing pixel coin fountain + radiant gold stars!
          const cx = Math.max(24, Math.min(layout.width - 24, ev.xNorm * layout.width));
          const cy = Math.max(44, Math.min(layout.counterY - 6, ev.yNorm * layout.height));
          const count = Math.max(10, Math.min(80, ev.count || 18));
          this.spawnPhysicsCoins(cx, cy, count, layout, Boolean(snapshot.spectacle?.active));
          for (let i = 0; i < Math.min(14, count); i++) {
            const spread = (Math.random() - 0.5) * 120;
            const lift = -58 - Math.random() * 72;
            this.particles.push({
              x: cx + (Math.random() - 0.5) * 18,
              y: cy + (Math.random() - 0.5) * 10,
              vx: spread,
              vy: lift,
              life: 0.52 + Math.random() * 0.3,
              maxLife: 0.82,
              size: 2,
              color: i % 2 === 0 ? PALETTE.zxWhite : PALETTE.zxYellowLight,
              gravity: 120,
              drag: 0.96,
              kind: 'star',
              phase: Math.random() * Math.PI * 2,
            });
          }
          break;
        }

        case 'grudge_pulse': {
          // Purple-red lightning shockwave around customer!
          const slot = layout.customerSlots[ev.customerSlot] ?? layout.customerSlots[1] ?? layout.customerSlots[0];
          const cx = slot.x + slot.w * 0.4;
          const cy = slot.y + slot.h * 0.45;
          this.particles.push(
            {
              x: cx,
              y: cy,
              vx: 0,
              vy: 0,
              life: 0.48,
              maxLife: 0.48,
              size: 28,
              color: PALETTE.bossOvertimePurple,
              gravity: 0,
              drag: 1,
              kind: 'ring',
              phase: 0,
            },
            {
              x: cx,
              y: cy,
              vx: 0,
              vy: 0,
              life: 0.34,
              maxLife: 0.34,
              size: 20,
              color: PALETTE.heartRed,
              gravity: 0,
              drag: 1,
              kind: 'ring',
              phase: 1,
            },
          );
          for (let i = 0; i < 20; i++) {
            const ang = (Math.PI * 2 * i) / 20 + (Math.random() - 0.5) * 0.25;
            const spd = 48 + Math.random() * 68;
            this.particles.push({
              x: cx,
              y: cy,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              life: 0.42 + Math.random() * 0.22,
              maxLife: 0.64,
              size: i % 3 === 0 ? 3 : 2,
              color:
                i % 3 === 0
                  ? PALETTE.zxWhite
                  : i % 2 === 0
                    ? PALETTE.bossOvertimePurple
                    : PALETTE.heartRed,
              gravity: 10,
              drag: 0.92,
              kind: 'spark',
              phase: Math.random() * 6,
            });
          }
          break;
        }

        case 'heal_wave': {
          // Soothing emerald-cyan halo & rising sparkles!
          const cx = Math.max(24, Math.min(layout.width - 24, ev.xNorm * layout.width));
          const cy = Math.max(44, Math.min(layout.height - 24, ev.yNorm * layout.height));
          this.particles.push({
            x: cx,
            y: cy,
            vx: 0,
            vy: 0,
            life: 0.52,
            maxLife: 0.52,
            size: 26,
            color: PALETTE.neonGreen,
            gravity: 0,
            drag: 1,
            kind: 'ring',
            phase: 0,
          });
          for (let i = 0; i < 22; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 18 + Math.random() * 44;
            this.particles.push({
              x: cx + (Math.random() - 0.5) * 42,
              y: cy + (Math.random() - 0.5) * 18,
              vx: Math.cos(ang) * spd * 0.5,
              vy: -22 - Math.random() * 44,
              life: 0.62 + Math.random() * 0.35,
              maxLife: 0.97,
              size: i % 3 === 0 ? 3 : 2,
              color:
                i % 3 === 0
                  ? PALETTE.zxWhite
                  : i % 2 === 0
                    ? PALETTE.neonGreen
                    : PALETTE.neonCyan,
              gravity: -14,
              drag: 0.96,
              kind: i % 2 === 0 ? 'star' : 'dot',
              phase: Math.random() * 6,
            });
          }
          break;
        }

        case 'rascal_bonk': {
          // Comic yellow-magenta starburst on rascal flick!
          const cx = Math.max(24, Math.min(layout.width - 24, ev.xNorm * layout.width));
          const cy = Math.max(44, Math.min(layout.height - 24, ev.yNorm * layout.height));
          this.particles.push({
            x: cx,
            y: cy,
            vx: 0,
            vy: 0,
            life: 0.38,
            maxLife: 0.38,
            size: 26,
            color: PALETTE.zxYellow,
            gravity: 0,
            drag: 1,
            kind: 'ring',
            phase: 0,
          });
          for (let i = 0; i < 22; i++) {
            const ang = (Math.PI * 2 * i) / 22;
            const spd = 55 + Math.random() * 58;
            this.particles.push({
              x: cx,
              y: cy,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 12,
              life: 0.42 + Math.random() * 0.25,
              maxLife: 0.67,
              size: i % 2 === 0 ? 3 : 2,
              color:
                i % 3 === 0
                  ? PALETTE.zxYellow
                  : i % 3 === 1
                    ? PALETTE.bossRascalPink
                    : PALETTE.zxWhite,
              gravity: 95,
              drag: 0.92,
              kind: i % 2 === 0 ? 'star' : 'spark',
              phase: Math.random() * 6,
            });
          }
          break;
        }

        // === NEW v3.0 PERPETUAL-MOTION CHAIN & DOPAMINE FX ===

        case 'chain_link': {
          const barCards = snapshot.chain?.barCards ?? [];
          const cardIdx = barCards.findIndex((c) => c.id === ev.cardId);
          let startX = zones.chainBar.x + 28;
          let startY = zones.chainBar.y + zones.chainBar.h * 0.5;
          if (cardIdx >= 0 && cardIdx < 6) {
            const tile = getChainCardTileRect(zones.chainBar, cardIdx, this.orientation);
            startX = tile.x + tile.w * 0.5;
            startY = tile.y + tile.h * 0.5;
          }

          let endX = layout.width * 0.5;
          let endY = layout.counterY * 0.6;
          if (ev.targetKind === 'fryer') {
            const rect = layout.fryerRects[ev.targetIndex] ?? layout.fryerRects[0];
            endX = rect.x + rect.w * 0.5;
            endY = rect.y + rect.h * 0.5;
          } else if (ev.targetKind === 'customer') {
            const slot = layout.customerSlots[ev.targetIndex] ?? layout.customerSlots[0];
            endX = slot.x + slot.w * 0.5;
            endY = slot.y + slot.h * 0.5;
          } else if (ev.targetKind === 'pigeon') {
            const squad = snapshot.pigeonSquad;
            const pPos = getWorkerPigeonPosition(
              this.orientation,
              this.time,
              Math.max(0, ev.targetIndex),
              Math.max(1, squad?.kingEvolved ? 1 : squad?.workers ?? 1),
              Boolean(squad?.kingEvolved),
            );
            endX = pPos.x;
            endY = pPos.y;
          } else {
            const rect = layout.platingRects[ev.targetIndex] ?? zones.platingZone;
            endX = rect.x + rect.w * 0.5;
            endY = rect.y + rect.h * 0.5;
          }

          const beamColor = ev.color || PALETTE.ultGold;
          this.chainBeams.push({
            startX,
            startY,
            endX,
            endY,
            color: beamColor,
            label: ev.label ?? '',
            life: 0.55,
            maxLife: 0.55,
          });

          // Crisp spark burst at target arrival point
          for (let i = 0; i < 8; i++) {
            const ang = (Math.PI * 2 * i) / 8 + Math.random() * 0.3;
            const spd = 28 + Math.random() * 38;
            this.particles.push({
              x: endX,
              y: endY,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              life: 0.32 + Math.random() * 0.18,
              maxLife: 0.5,
              size: i % 2 === 0 ? 2 : 1,
              color: i % 3 === 0 ? PALETTE.zxWhite : beamColor,
              gravity: 40,
              drag: 0.92,
              kind: i % 2 === 0 ? 'star' : 'spark',
              phase: Math.random() * 6,
            });
          }
          break;
        }

        case 'oil_chain_arc': {
          const fromRect = layout.fryerRects[ev.fromFryer] ?? layout.fryerRects[0];
          const toRect =
            layout.fryerRects[ev.toFryer] ?? layout.fryerRects[1] ?? layout.fryerRects[0];
          const startX = fromRect.x + fromRect.w * 0.5;
          const startY = fromRect.y + fromRect.h * 0.48;
          const endX = toRect.x + toRect.w * 0.5;
          const endY = toRect.y + toRect.h * 0.48;

          this.oilArcs.push({
            startX,
            startY,
            endX,
            endY,
            mult: ev.mult,
            life: 0.48,
            maxLife: 0.48,
          });

          // Molten gold impact ring & sizzling droplets at destination fryer!
          this.particles.push({
            x: endX,
            y: endY,
            vx: 0,
            vy: 0,
            life: 0.36,
            maxLife: 0.36,
            size: 20,
            color: PALETTE.ultGold,
            gravity: 0,
            drag: 1,
            kind: 'ring',
            phase: 0,
          });
          for (let i = 0; i < 14; i++) {
            const ang = -Math.PI * 0.1 - Math.random() * Math.PI * 0.8;
            const spd = 42 + Math.random() * 58;
            this.particles.push({
              x: endX + (Math.random() - 0.5) * 14,
              y: endY,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              life: 0.36 + Math.random() * 0.22,
              maxLife: 0.58,
              size: i % 3 === 0 ? 3 : 2,
              color:
                i % 3 === 0
                  ? PALETTE.zxWhite
                  : i % 2 === 0
                    ? PALETTE.ultGold
                    : PALETTE.chainBlaze,
              gravity: 165,
              drag: 0.95,
              kind: i % 4 === 0 ? 'star' : 'dot',
              phase: 0,
            });
          }
          break;
        }

        case 'aroma_wave': {
          const fromSlot = layout.customerSlots[ev.fromSlot] ?? layout.customerSlots[0];
          const toSlot =
            layout.customerSlots[ev.toSlot] ?? layout.customerSlots[1] ?? layout.customerSlots[0];
          const startX = fromSlot.x + fromSlot.w * 0.5;
          const startY = fromSlot.y + fromSlot.h * 0.42;
          const endX = toSlot.x + toSlot.w * 0.5;
          const endY = toSlot.y + toSlot.h * 0.42;
          const waveColor = ev.color || PALETTE.chainSpice;

          this.aromaWaves.push({
            startX,
            startY,
            endX,
            endY,
            color: waveColor,
            flavorLabel: ev.flavorLabel || '香气',
            life: 0.72,
            maxLife: 0.72,
          });

          // Fragrant swirling cloud puffs at destination customer!
          for (let i = 0; i < 12; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 16 + Math.random() * 34;
            this.particles.push({
              x: endX + (Math.random() - 0.5) * 20,
              y: endY + (Math.random() - 0.5) * 14,
              vx: Math.cos(ang) * spd,
              vy: -14 - Math.random() * 24,
              life: 0.48 + Math.random() * 0.28,
              maxLife: 0.76,
              size: i % 2 === 0 ? 3 : 2,
              color: i % 3 === 0 ? PALETTE.zxWhite : waveColor,
              gravity: -10,
              drag: 0.94,
              kind: i % 3 === 0 ? 'star' : 'smoke',
              phase: Math.random() * 6,
            });
          }
          break;
        }

        case 'multiplier_avalanche': {
          // Cap simultaneous avalanches to <= 2 (dropping oldest), zero customer occlusion!
          while (this.avalanches.length >= 2) {
            this.avalanches.shift();
          }
          const isPortrait = this.orientation === 'portrait';
          const marginX = isPortrait ? 66 : 86;
          const rawAx = Number.isFinite(ev.xNorm) ? ev.xNorm * layout.width : layout.width * 0.5;
          let ax = Math.max(marginX, Math.min(layout.width - marginX, rawAx));
          const minSepX = isPortrait ? 116 : 138;
          // If an active avalanche occupies the same horizontal band, shift cleanly or replace it!
          for (let i = this.avalanches.length - 1; i >= 0; i--) {
            const prev = this.avalanches[i];
            if (Math.abs(prev.x - ax) < minSepX) {
              const tryRight = prev.x + minSepX;
              const tryLeft = prev.x - minSepX;
              if (tryRight <= layout.width - marginX) {
                ax = tryRight;
              } else if (tryLeft >= marginX) {
                ax = tryLeft;
              } else {
                this.avalanches.splice(i, 1);
              }
            }
          }
          const lane: 0 | 1 = this.avalanches.some((a) => a.lane === 0) ? 1 : 0;
          const cardTopY = layout.customerSlots[0]?.y ?? (isPortrait ? 111 : 92);
          const startY = Math.max(zones.hudBar.h + 18, cardTopY - 6);
          const targetX = zones.hudWalletRect.x + zones.hudWalletRect.w * 0.5;
          const targetY = zones.hudWalletRect.y + zones.hudWalletRect.h * 0.5;

          this.avalanches.push({
            x: ax,
            y: startY,
            startX: ax,
            startY,
            targetX,
            targetY,
            lane,
            base: ev.base,
            factors: [...ev.factors],
            total: ev.total,
            tag: ev.tag || '🔥 暴击雪崩!',
            life: 1.45,
            maxLife: 1.45,
          });

          // Celebratory burst of crisp golden stars framing the customer top rim!
          for (let i = 0; i < 14; i++) {
            const ang = (Math.PI * 2 * i) / 14;
            const spd = 38 + Math.random() * 52;
            this.particles.push({
              x: ax,
              y: startY,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 14,
              life: 0.45 + Math.random() * 0.3,
              maxLife: 0.75,
              size: i % 2 === 0 ? 3 : 2,
              color:
                i % 3 === 0
                  ? PALETTE.zxWhite
                  : i % 2 === 0
                    ? PALETTE.ultGold
                    : PALETTE.neonPink,
              gravity: 70,
              drag: 0.94,
              kind: i % 3 === 0 ? 'coin' : 'star',
              phase: Math.random() * 6,
            });
          }
          break;
        }

        case 'firework_burst': {
          const fx = Math.max(24, Math.min(layout.width - 24, ev.xNorm * layout.width));
          const fy = Math.max(36, Math.min(layout.counterY - 12, ev.yNorm * layout.height));
          this.spawnFireworkBurst(fx, fy, ev.color || PALETTE.ultGold);
          break;
        }

        case 'ult_burst': {
          const cx = layout.width * 0.5;
          const cy = layout.counterY * 0.75;
          // Triple expanding golden shockwave rings
          this.particles.push(
            {
              x: cx,
              y: cy,
              vx: 0,
              vy: 0,
              life: 0.52,
              maxLife: 0.52,
              size: 64,
              color: PALETTE.ultGold,
              gravity: 0,
              drag: 1,
              kind: 'ring',
              phase: 0,
            },
            {
              x: cx,
              y: cy,
              vx: 0,
              vy: 0,
              life: 0.38,
              maxLife: 0.38,
              size: 40,
              color: PALETTE.zxWhite,
              gravity: 0,
              drag: 1,
              kind: 'ring',
              phase: 1,
            },
          );
          // Golden star & coin eruption!
          for (let i = 0; i < 34; i++) {
            const ang = (Math.PI * 2 * i) / 34 + Math.random() * 0.15;
            const spd = 60 + Math.random() * 110;
            this.particles.push({
              x: cx + (Math.random() - 0.5) * 40,
              y: cy + (Math.random() - 0.5) * 20,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 30,
              life: 0.75 + Math.random() * 0.45,
              maxLife: 1.2,
              size: i % 2 === 0 ? 3 : 2,
              color:
                i % 4 === 0
                  ? PALETTE.zxWhite
                  : i % 3 === 0
                    ? PALETTE.ultGold
                    : i % 2 === 0
                      ? PALETTE.ultAmber
                      : PALETTE.zxRedLight,
              gravity: 130,
              drag: 0.96,
              kind: i % 3 === 0 ? 'coin' : 'star',
              phase: Math.random() * 6,
            });
          }
          // Celebratory multi-color night-sky fireworks!
          this.spawnFireworkBurst(layout.width * 0.22, layout.stallRoofY - 16, PALETTE.ultGold);
          this.spawnFireworkBurst(layout.width * 0.5, layout.stallRoofY - 22, PALETTE.neonPink);
          this.spawnFireworkBurst(layout.width * 0.78, layout.stallRoofY - 16, PALETTE.neonCyan);
          break;
        }

        // === NEW v5.0 POSITIVE OVERCLOCK, COIN WATERFALL, CARD SEAL & TAKEOUT OVERFLOW FX ===

        case 'overclock_burst': {
          // Joyful golden fryer supercharge burst across ALL unlocked oil vats!
          // (Note: GameEngine.igniteOverclock already emits the single overclock toast!)
          for (let fIdx = 0; fIdx < layout.fryerRects.length; fIdx++) {
            const rect = layout.fryerRects[fIdx];
            const cx = rect.x + rect.w * 0.5;
            const cy = rect.y + rect.h * 0.45;
            this.particles.push({
              x: cx,
              y: cy,
              vx: 0,
              vy: 0,
              life: 0.46,
              maxLife: 0.46,
              size: 28,
              color: PALETTE.frenzyGold,
              gravity: 0,
              drag: 1,
              kind: 'ring',
              phase: fIdx,
            });
            for (let i = 0; i < 12; i++) {
              const ang = -Math.PI * 0.1 - Math.random() * Math.PI * 0.8;
              const spd = 34 + Math.random() * 56;
              this.particles.push({
                x: rect.x + 6 + Math.random() * (rect.w - 12),
                y: rect.y + rect.h * 0.52,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd - 14,
                life: 0.55 + Math.random() * 0.35,
                maxLife: 0.9,
                size: i % 3 === 0 ? 3 : 2,
                color:
                  i % 3 === 0
                    ? PALETTE.zxWhite
                    : i % 2 === 0
                      ? PALETTE.frenzyGold
                      : PALETTE.frenzyOrange,
                gravity: 65,
                drag: 0.95,
                kind: i % 2 === 0 ? 'star' : 'spark',
                phase: Math.random() * 6,
              });
            }
          }
          break;
        }

        case 'coin_waterfall': {
          const cx = Math.max(20, Math.min(layout.width - 20, ev.xNorm * layout.width));
          const cy = Math.max(36, Math.min(layout.counterY - 4, ev.yNorm * layout.height));
          const count = Math.max(8, Math.min(140, ev.count || 24));
          this.spawnPhysicsCoins(cx, cy, count, layout, Boolean(snapshot.spectacle?.active));
          // Add extra celebratory golden sparkles
          for (let i = 0; i < Math.min(16, Math.ceil(count * 0.45)); i++) {
            const ang = -Math.PI * 0.1 - Math.random() * Math.PI * 0.8;
            const spd = 48 + Math.random() * 88;
            this.particles.push({
              x: cx + (Math.random() - 0.5) * 24,
              y: cy + (Math.random() - 0.5) * 10,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              life: 0.45 + Math.random() * 0.25,
              maxLife: 0.7,
              size: i % 2 === 0 ? 3 : 2,
              color: i % 2 === 0 ? PALETTE.zxWhite : PALETTE.zxYellowLight,
              gravity: 110,
              drag: 0.95,
              kind: 'star',
              phase: Math.random() * 6,
            });
          }
          break;
        }

        case 'card_sealed_fx': {
          const barCards = snapshot.chain?.barCards ?? [];
          const cardIdx = barCards.findIndex((c) => c.id === ev.cardId);
          let sx = zones.chainBar.x + 48;
          let sy = zones.chainBar.y + zones.chainBar.h * 0.5;
          if (cardIdx >= 0 && cardIdx < 6) {
            const tile = getChainCardTileRect(zones.chainBar, cardIdx, this.orientation);
            sx = tile.x + tile.w * 0.5;
            sy = tile.y + tile.h * 0.5;
          }
          this.particles.push({
            x: sx,
            y: sy,
            vx: 0,
            vy: 0,
            life: 0.48,
            maxLife: 0.48,
            size: 24,
            color: PALETTE.talismanRed,
            gravity: 0,
            drag: 1,
            kind: 'ring',
            phase: 0,
          });
          for (let i = 0; i < 16; i++) {
            const ang = (Math.PI * 2 * i) / 16 + Math.random() * 0.2;
            const spd = 34 + Math.random() * 52;
            this.particles.push({
              x: sx,
              y: sy,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 12,
              life: 0.42 + Math.random() * 0.25,
              maxLife: 0.67,
              size: i % 2 === 0 ? 3 : 2,
              color: i % 2 === 0 ? PALETTE.talismanRed : PALETTE.talismanYellow,
              gravity: 85,
              drag: 0.93,
              kind: i % 3 === 0 ? 'star' : 'spark',
              phase: Math.random() * 6,
            });
          }
          this.pushFloatingText(
            sx,
            Math.max(54, sy - 14),
            '📜 封条禁卡!',
            PALETTE.talismanYellow,
            true,
            zones,
            snapshot.boss !== null,
            layout,
          );
          break;
        }

        case 'takeout_overflow': {
          const rect = layout.platingRects[ev.platingIndex] ?? layout.platingRects[0];
          const startX = rect.x + rect.w * 0.5;
          const startY = rect.y + rect.h * 0.45;
          this.takeoutArcs.push({
            startX,
            startY,
            endX: layout.width + 18,
            endY: Math.max(54, startY - 46),
            progress: 0,
            duration: 0.54,
            payout: ev.payout,
            foodName: ev.foodName,
          });
          // Quick cyan-gold launch sparkles from plating slot
          for (let i = 0; i < 10; i++) {
            const ang = -Math.PI * 0.35 + (Math.random() - 0.5) * 1.1;
            const spd = 28 + Math.random() * 42;
            this.particles.push({
              x: startX,
              y: startY,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              life: 0.36 + Math.random() * 0.18,
              maxLife: 0.54,
              size: i % 2 === 0 ? 2 : 1,
              color: i % 3 === 0 ? PALETTE.zxYellowLight : PALETTE.neonCyan,
              gravity: 40,
              drag: 0.94,
              kind: i % 2 === 0 ? 'star' : 'dot',
              phase: Math.random() * 6,
            });
          }
          this.pushFloatingText(
            startX,
            startY - 8,
            `🛵顺风外卖 ${formatCNDelta(ev.payout, true)}`,
            PALETTE.neonCyan,
            false,
            zones,
            snapshot.boss !== null,
            layout,
          );
          break;
        }
      }
    }
  }

  /**
   * Spawn physical bouncing pixel coins (capped cleanly at 220 active coins for silky 60fps!)
   * that arc upward, bounce 1-2 times off the stainless counter, and then magnetically vacuum
   * straight into the Top HUD wallet badge!
   */
  private spawnPhysicsCoins(
    cx: number,
    cy: number,
    count: number,
    layout: StallLayout,
    isSpectacle = false,
  ): void {
    const MAX_PHYSICS_COINS = 220;
    const spawnN = Math.max(1, Math.min(140, Math.round(count)));
    if (this.physicsCoins.length + spawnN > MAX_PHYSICS_COINS) {
      const drop = this.physicsCoins.length + spawnN - MAX_PHYSICS_COINS;
      this.physicsCoins.splice(0, Math.min(this.physicsCoins.length, drop));
    }

    const baseFloorY = layout.counterY + 2;
    const spreadSpan = isSpectacle ? 245 : 185;
    const spawnJitterX = isSpectacle ? 48 : 26;
    for (let i = 0; i < spawnN; i++) {
      const spreadVx = (Math.random() - 0.5) * spreadSpan;
      const launchVy = -(isSpectacle ? 130 : 115) - Math.random() * (isSpectacle ? 175 : 145);
      const isJumbo = isSpectacle && i % 4 === 0;
      const isGleaming = isSpectacle && (isJumbo || i % 2 === 0);
      this.physicsCoins.push({
        x: Math.max(12, Math.min(layout.width - 12, cx + (Math.random() - 0.5) * spawnJitterX)),
        y: Math.max(32, Math.min(baseFloorY - 4, cy + (Math.random() - 0.5) * 18)),
        vx: spreadVx,
        vy: launchVy,
        bounces: 0,
        maxBounces: Math.random() < 0.62 ? 2 : 1,
        age: 0,
        vacuumDelay: (isSpectacle ? 0.62 : 0.55) + Math.random() * 0.34,
        vacuumSpeed: isSpectacle ? 140 : 120,
        spinPhase: Math.random() * 4,
        spinRate: (isSpectacle ? 16 : 13) + Math.random() * 10,
        floorY: baseFloorY + (Math.random() - 0.5) * 10,
        scale: isJumbo ? 2 : 1,
        glint: isGleaming,
      });
    }
  }

  /**
   * Push a floating text with Boss-bar clearance, duplicate/prefix suppression, wide Chinese
   * collision checking, optional upward wallet-arc trajectory (zero customer occlusion!), and
   * a strict 4-toast cap so mobile viewports never pile up overlapping bursts.
   */
  private pushFloatingText(
    rawX: number,
    rawY: number,
    text: string,
    color: string,
    big: boolean,
    zones: StallZoneBoxes,
    hasBoss: boolean,
    layout: StallLayout,
    arcToWallet = false,
  ): void {
    if (!text) return;
    const isPortrait = this.orientation === 'portrait';
    const marginX = Math.min(76, Math.floor(layout.width * 0.2));
    let x = Math.max(marginX, Math.min(layout.width - marginX, rawX));
    let y = Math.max(zones.hudBar.h + 12, Math.min(layout.height - 24, rawY));

    // Keep general floating texts strictly clear of Boss progress bar; serve pops start cleanly
    // at customer top rim and arc immediately upward so they never cross customer faces!
    if (hasBoss && !arcToWallet) {
      const bTop = zones.bossBar.y - 6;
      const bBot = zones.bossBar.y + zones.bossBar.h + 6;
      if (y >= bTop && y <= bBot) {
        y = zones.bossBar.y + zones.bossBar.h + 12;
      }
    }

    // Suppress/replace rapid duplicate or same-prefix burst (e.g. twin 连环爆锅! / 超频 toasts)
    const prefix = Array.from(text).slice(0, 4).join('');
    for (let i = 0; i < this.floatingTexts.length; i++) {
      const ft = this.floatingTexts[i];
      const elapsed = ft.maxLife - ft.life;
      if (ft.text === text && elapsed < 0.35) {
        return;
      }
      if (!arcToWallet && prefix.length >= 3 && ft.text.startsWith(prefix) && elapsed < 0.38) {
        ft.text = text;
        ft.color = color;
        ft.big = ft.big || big;
        ft.life = ft.big ? 1.15 : 0.92;
        ft.maxLife = ft.life;
        return;
      }
    }

    // Wide horizontal collision check & generous vertical de-stacking for Chinese toasts!
    const horizThreshold = arcToWallet ? (isPortrait ? 78 : 108) : isPortrait ? 155 : 195;
    const step = isPortrait ? 16 : 15;
    const minY = arcToWallet
      ? zones.hudBar.h + 12
      : hasBoss
        ? zones.bossBar.y + zones.bossBar.h + 10
        : 50;
    const maxY = layout.height - 22;
    for (let attempt = 0; attempt < 6; attempt++) {
      const collides = this.floatingTexts.some(
        (ft) => Math.abs(ft.x - x) < horizThreshold && Math.abs(ft.y - y) < step,
      );
      if (!collides) break;
      if (y - step >= minY) {
        y -= step;
      } else if (arcToWallet) {
        // Never push serve payouts downward into customer cards — stagger horizontally instead!
        const shift = attempt % 2 === 0 ? 22 : -22;
        x = Math.max(marginX, Math.min(layout.width - marginX, x + shift));
      } else {
        y = Math.min(maxY, y + step);
      }
    }

    // Strict cap of 4 simultaneous floating toasts: evict oldest non-big toast first!
    const maxActive = 4;
    while (this.floatingTexts.length >= maxActive) {
      const nonBigIdx = this.floatingTexts.findIndex((ft) => !ft.big);
      this.floatingTexts.splice(nonBigIdx >= 0 ? nonBigIdx : 0, 1);
    }

    const life = big ? 1.12 : 0.92;
    const targetX = zones.hudWalletRect.x + zones.hudWalletRect.w * 0.5;
    const targetY = zones.hudWalletRect.y + zones.hudWalletRect.h * 0.5;
    this.floatingTexts.push({
      x,
      y,
      vy: big ? -24 : -18,
      text,
      color,
      big,
      life,
      maxLife: life,
      arcToWallet,
      startX: x,
      startY: y,
      targetX,
      targetY,
    });
  }

  private spawnFireworkBurst(cx: number, cy: number, primaryColor: string): void {
    const palette = [
      primaryColor,
      PALETTE.ultGold,
      PALETTE.neonCyan,
      PALETTE.neonPink,
      PALETTE.neonGreen,
      PALETTE.zxWhite,
    ];
    this.particles.push({
      x: cx,
      y: cy,
      vx: 0,
      vy: 0,
      life: 0.42,
      maxLife: 0.42,
      size: 28,
      color: primaryColor,
      gravity: 0,
      drag: 1,
      kind: 'ring',
      phase: 0,
    });
    for (let i = 0; i < 24; i++) {
      const ang = (Math.PI * 2 * i) / 24 + (Math.random() - 0.5) * 0.16;
      const spd = 42 + Math.random() * 64;
      this.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.55 + Math.random() * 0.35,
        maxLife: 0.9,
        size: i % 3 === 0 ? 3 : 2,
        color: palette[i % palette.length],
        gravity: 68,
        drag: 0.94,
        kind: i % 2 === 0 ? 'star' : 'spark',
        phase: Math.random() * 6,
      });
    }
  }

  private updateParticles(
    dt: number,
    layout: StallLayout,
    zones: StallZoneBoxes,
    snapshot: HudSnapshot,
  ): void {
    // Raindrops
    const rainScale = Math.max(0.15, snapshot.rainIntensity);
    for (let i = 0; i < this.raindrops.length; i++) {
      const r = this.raindrops[i];
      const mult = (0.7 + rainScale * 0.85) * (r.layer === 1 ? 1.25 : 0.85);
      r.x -= 48 * mult * dt;
      r.y += r.speed * mult * dt;
      if (r.y > layout.height + 16) {
        r.y = -12 - Math.random() * 24;
        r.x = Math.random() * (layout.width + 90);
      }
      if (r.x < -16) {
        r.x += layout.width + 40;
      }
    }

    if (this.walletPulseTimer > 0) {
      this.walletPulseTimer = Math.max(0, this.walletPulseTimer - dt);
    }

    // Continuous ambient fryer steam, positive overclock embers, drink cold mist, fever & Golden Time sparkles
    this.ambientTimer += dt;
    if (this.ambientTimer >= 0.14) {
      this.ambientTimer = 0;

      // Active fryer rising steam wisps & joyful golden Overclock embers!
      const overclockActive = (snapshot.overclockTimer ?? 0) > 0;
      const frenzyHeat = snapshot.frenzyHeat ?? 0;
      for (let i = 0; i < snapshot.fryers.length; i++) {
        const f = snapshot.fryers[i];
        const rect = layout.fryerRects[i];
        if (!f || !f.unlocked || !rect) continue;
        if (overclockActive) {
          // Blazing golden overclock spark embers lifting off fryer rims!
          this.particles.push({
            x: rect.x + 8 + Math.random() * (rect.w - 16),
            y: rect.y + rect.h * 0.45,
            vx: (Math.random() - 0.5) * 20,
            vy: -26 - Math.random() * 24,
            life: 0.52 + Math.random() * 0.28,
            maxLife: 0.8,
            size: Math.random() < 0.4 ? 3 : 2,
            color: Math.random() < 0.35 ? PALETTE.zxWhite : Math.random() < 0.7 ? PALETTE.frenzyGold : PALETTE.frenzyOrange,
            gravity: -12,
            drag: 0.96,
            kind: Math.random() < 0.55 ? 'star' : 'spark',
            phase: Math.random() * 6,
          });
        } else if (f.food && Math.random() < 0.75) {
          const isBurnt = f.quality === 'burnt' || f.quality === 'overcooked';
          this.particles.push({
            x: rect.x + 12 + Math.random() * (rect.w - 24),
            y: rect.y + rect.h * 0.48,
            vx: (Math.random() - 0.5) * 8,
            vy: -16 - Math.random() * 14,
            life: 0.65,
            maxLife: 0.65,
            size: isBurnt ? 3 : 2,
            color: isBurnt
              ? '#3A3131'
              : frenzyHeat >= 70
                ? PALETTE.frenzyHotWhite
                : PALETTE.zxCream,
            gravity: -6,
            drag: 0.98,
            kind: frenzyHeat >= 75 && Math.random() < 0.35 ? 'star' : 'smoke',
            phase: Math.random() * 6,
          });
        }
      }

      // Cold icy mist over unlocked drinks
      if (
        snapshot.phase !== 'title' &&
        (snapshot.drinks.plum_juice.unlocked || snapshot.drinks.lemon_tea.unlocked) &&
        Math.random() < 0.55
      ) {
        const tank = Math.random() < 0.5 ? zones.plumRect : zones.lemonRect;
        this.particles.push({
          x: tank.x + 6 + Math.random() * (tank.w - 12),
          y: tank.y + 18,
          vx: (Math.random() - 0.5) * 6,
          vy: -10 - Math.random() * 8,
          life: 0.55,
          maxLife: 0.55,
          size: 2,
          color: PALETTE.iceLight,
          gravity: 4,
          drag: 0.97,
          kind: 'smoke',
          phase: 0,
        });
      }

      // Golden Time / Spectacle floating sparkles & stars!
      if (snapshot.spectacle?.active || (snapshot.ultActiveTimer ?? 0) > 0) {
        const specDef = snapshot.spectacle
          ? SPECTACLE_DEFINITIONS[snapshot.spectacle.kind]
          : null;
        for (let g = 0; g < 2; g++) {
          this.particles.push({
            x: 12 + Math.random() * (layout.width - 24),
            y: layout.height - 14 - Math.random() * (layout.height * 0.45),
            vx: (Math.random() - 0.5) * 18,
            vy: -30 - Math.random() * 28,
            life: 0.85,
            maxLife: 0.85,
            size: g === 0 ? 3 : 2,
            color: g === 0 ? (specDef?.accentColor ?? PALETTE.ultGold) : PALETTE.zxWhite,
            gravity: -10,
            drag: 0.99,
            kind: 'star',
            phase: Math.random() * 6,
          });
        }
      } else if (snapshot.feverTimer > 0 && Math.random() < 0.85) {
        // Fever floating golden stars
        this.particles.push({
          x: 16 + Math.random() * (layout.width - 32),
          y: layout.counterY - 6,
          vx: (Math.random() - 0.5) * 14,
          vy: -24 - Math.random() * 24,
          life: 0.85,
          maxLife: 0.85,
          size: 2,
          color: Math.random() < 0.5 ? PALETTE.zxYellow : PALETTE.neonPink,
          gravity: -6,
          drag: 0.99,
          kind: 'star',
          phase: Math.random() * 6,
        });
      }
    }

    // Update Serve Arcs (delivery paper bag flying to customer!)
    for (let i = this.serveArcs.length - 1; i >= 0; i--) {
      const arc = this.serveArcs[i];
      arc.progress += dt / arc.duration;
      if (arc.progress >= 1) {
        const coinCount = arc.perfect ? 8 : 5;
        this.spawnPhysicsCoins(
          arc.endX,
          arc.endY,
          coinCount,
          layout,
          Boolean(snapshot.spectacle?.active),
        );
        if (arc.reward > 0) {
          this.pushFloatingText(
            arc.slotCenterX,
            arc.slotTopY,
            `${formatCNDelta(arc.reward, true)}${arc.perfect ? ' ★' : ''}`,
            arc.perfect ? PALETTE.zxYellow : PALETTE.neonGreen,
            arc.perfect || arc.combo >= 3,
            zones,
            snapshot.boss !== null,
            layout,
            true,
          );
        }
        this.serveArcs.splice(i, 1);
      }
    }

    // Update Physical Bouncing Pixel Coins (gravity -> counter bounce -> magnetic vacuum to Top HUD wallet!)
    const walletTargetX = zones.hudWalletRect.x + Math.min(18, zones.hudWalletRect.w * 0.35);
    const walletTargetY = zones.hudWalletRect.y + zones.hudWalletRect.h * 0.5;
    for (let i = this.physicsCoins.length - 1; i >= 0; i--) {
      const c = this.physicsCoins[i];
      c.age += dt;
      c.spinPhase += c.spinRate * dt;

      if (c.age < c.vacuumDelay) {
        // Phase 1: Parabolic launch + gravity + elastic counter bounce!
        c.vy += 420 * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;

        if (c.x < 8) {
          c.x = 8;
          c.vx = Math.abs(c.vx) * 0.65;
        } else if (c.x > layout.width - 8) {
          c.x = layout.width - 8;
          c.vx = -Math.abs(c.vx) * 0.65;
        }

        if (c.y >= c.floorY && c.vy > 0) {
          c.y = c.floorY;
          if (c.bounces < c.maxBounces) {
            c.vy = -Math.abs(c.vy) * 0.52;
            c.vx *= 0.82;
            c.bounces++;
            if (this.particles.length < 340 && Math.random() < 0.55) {
              this.particles.push({
                x: c.x,
                y: c.y + 1,
                vx: (Math.random() - 0.5) * 32,
                vy: -14 - Math.random() * 18,
                life: 0.18,
                maxLife: 0.18,
                size: 1,
                color: PALETTE.zxYellowLight,
                gravity: 60,
                drag: 0.94,
                kind: 'dot',
                phase: 0,
              });
            }
          } else {
            c.vy = 0;
            c.vx *= Math.pow(0.84, dt * 60);
          }
        }
      } else {
        // Phase 2: Accelerating magnetic vacuum curving smoothly straight into Top HUD wallet!
        const dx = walletTargetX - c.x;
        const dy = walletTargetY - c.y;
        const dist = Math.hypot(dx, dy);

        if (dist < 10 || c.age > 2.35) {
          this.physicsCoins.splice(i, 1);
          this.walletPulseTimer = 0.16;
          if (this.particles.length < 360) {
            this.particles.push({
              x: walletTargetX + (Math.random() - 0.5) * 6,
              y: walletTargetY + (Math.random() - 0.5) * 4,
              vx: (Math.random() - 0.5) * 38,
              vy: (Math.random() - 0.5) * 28,
              life: 0.24,
              maxLife: 0.24,
              size: 2,
              color: Math.random() < 0.45 ? PALETTE.zxWhite : PALETTE.zxYellowLight,
              gravity: 0,
              drag: 0.9,
              kind: 'star',
              phase: 0,
            });
          }
          continue;
        }

        c.vacuumSpeed = Math.min(760, c.vacuumSpeed + 1080 * dt);
        const desiredVx = (dx / dist) * c.vacuumSpeed;
        const desiredVy = (dy / dist) * c.vacuumSpeed;
        const blend = Math.min(1, dt * 11);
        c.vx += (desiredVx - c.vx) * blend;
        c.vy += (desiredVy - c.vy) * blend;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
      }
    }

    // Update Takeout Overflow Fly-out Arcs (顺风外卖单 zipping off right edge!)
    for (let i = this.takeoutArcs.length - 1; i >= 0; i--) {
      const arc = this.takeoutArcs[i];
      arc.progress += dt / arc.duration;
      const t = Math.max(0, Math.min(1, arc.progress));
      const tx = arc.startX + (arc.endX - arc.startX) * t;
      const ty = arc.startY + (arc.endY - arc.startY) * t - Math.sin(t * Math.PI) * 34;

      if (Math.random() < 0.65) {
        this.particles.push({
          x: tx - 6,
          y: ty + (Math.random() - 0.5) * 4,
          vx: -26 - Math.random() * 18,
          vy: (Math.random() - 0.5) * 10,
          life: 0.24,
          maxLife: 0.24,
          size: 2,
          color: Math.random() < 0.5 ? PALETTE.neonCyan : PALETTE.zxYellowLight,
          gravity: 0,
          drag: 0.94,
          kind: 'dot',
          phase: 0,
        });
      }

      if (arc.progress >= 1) {
        this.spawnPhysicsCoins(
          layout.width - 14,
          Math.max(40, Math.min(layout.counterY - 10, arc.endY)),
          4,
          layout,
        );
        this.takeoutArcs.splice(i, 1);
      }
    }

    // Update Chain Energy Beams
    for (let i = this.chainBeams.length - 1; i >= 0; i--) {
      this.chainBeams[i].life -= dt;
      if (this.chainBeams[i].life <= 0) {
        this.chainBeams.splice(i, 1);
      }
    }
    if (this.chainBeams.length > 10) {
      this.chainBeams.splice(0, this.chainBeams.length - 10);
    }

    // Update Oil Splash Arcs (emitting sizzling gold droplets along flight!)
    for (let i = this.oilArcs.length - 1; i >= 0; i--) {
      const arc = this.oilArcs[i];
      arc.life -= dt;
      if (arc.life <= 0) {
        this.oilArcs.splice(i, 1);
        continue;
      }
      if (Math.random() < 0.6) {
        const t = 1 - arc.life / arc.maxLife;
        const px = arc.startX + (arc.endX - arc.startX) * t;
        const py = arc.startY + (arc.endY - arc.startY) * t - Math.sin(t * Math.PI) * 32;
        this.particles.push({
          x: px,
          y: py,
          vx: (Math.random() - 0.5) * 24,
          vy: -10 + Math.random() * 16,
          life: 0.25,
          maxLife: 0.25,
          size: 2,
          color: Math.random() < 0.5 ? PALETTE.ultGold : PALETTE.oilHighlight,
          gravity: 140,
          drag: 0.96,
          kind: 'dot',
          phase: 0,
        });
      }
    }

    // Update Spice Aroma Waves
    for (let i = this.aromaWaves.length - 1; i >= 0; i--) {
      const wave = this.aromaWaves[i];
      wave.life -= dt;
      if (wave.life <= 0) {
        this.aromaWaves.splice(i, 1);
        continue;
      }
      if (Math.random() < 0.45) {
        const t = 1 - wave.life / wave.maxLife;
        const px = wave.startX + (wave.endX - wave.startX) * t;
        const py =
          wave.startY +
          (wave.endY - wave.startY) * t +
          Math.sin(t * Math.PI * 3 + this.time * 12) * 8;
        this.particles.push({
          x: px,
          y: py,
          vx: (Math.random() - 0.5) * 10,
          vy: -14 - Math.random() * 12,
          life: 0.35,
          maxLife: 0.35,
          size: 2,
          color: wave.color,
          gravity: -8,
          drag: 0.96,
          kind: 'smoke',
          phase: 0,
        });
      }
    }

    // Update Multiplier Avalanche Equation Popups (strictly <= 2 simultaneous lanes)
    for (let i = this.avalanches.length - 1; i >= 0; i--) {
      const av = this.avalanches[i];
      av.life -= dt;
      if (av.life <= 0) {
        this.avalanches.splice(i, 1);
      }
    }
    if (this.avalanches.length > 2) {
      this.avalanches.splice(0, this.avalanches.length - 2);
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.vx *= Math.pow(p.drag, dt * 60);
      p.vy *= Math.pow(p.drag, dt * 60);
      if (p.kind === 'feather') {
        p.x += (p.vx + Math.sin(this.time * 9 + p.phase) * 26) * dt;
      } else {
        p.x += p.vx * dt;
      }
      p.y += p.vy * dt;
    }

    // Cap particle budget cleanly (slightly higher ceiling for firework/ult chains)
    if (this.particles.length > 380) {
      this.particles.splice(0, this.particles.length - 380);
    }

    // Update floating texts (with smooth upward wallet arc for serve/combo payouts!)
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      if (
        ft.arcToWallet &&
        ft.startX !== undefined &&
        ft.startY !== undefined &&
        ft.targetX !== undefined &&
        ft.targetY !== undefined
      ) {
        const elapsed = ft.maxLife - ft.life;
        const t = Math.max(0, Math.min(1, elapsed / ft.maxLife));
        // Briefly pop above customer top rim (0..0.22), then smoothly glide up toward top wallet!
        if (t < 0.22) {
          const lift = (t / 0.22) * 5;
          ft.x = ft.startX;
          ft.y = ft.startY - lift;
        } else {
          const g = (t - 0.22) / 0.78;
          const ease = g * g * (3 - 2 * g);
          const arcLift = Math.sin(g * Math.PI) * 10;
          ft.x = ft.startX + (ft.targetX - ft.startX) * ease * 0.78;
          ft.y = Math.min(
            ft.startY - 4,
            ft.startY - 5 + (ft.targetY + 12 - (ft.startY - 5)) * ease - arcLift,
          );
        }
      } else {
        ft.y += ft.vy * dt;
        ft.vy *= Math.pow(0.94, dt * 60);
      }
    }
  }

  // ==========================================================================
  // 1. NIGHT SKY, DITHERED HORIZON, PIXEL SKYLINE & NEON STREET SIGNS
  //    (with v5.1 Chili Street Takeover Redness & Tri-Color Aurora Galaxy!)
  // ==========================================================================

  private drawNightSkyAndCity(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    snapshot: HudSnapshot,
  ): void {
    const { width, counterY } = layout;
    const spec = snapshot.spectacle?.active ? snapshot.spectacle : null;
    const chiliRedness =
      spec && spec.kind === 'chili_street_takeover'
        ? Math.max(0, Math.min(1, spec.streetRedness ?? 0))
        : 0;
    const auroraActive = Boolean(spec && spec.kind === 'aurora_chip_nuke');

    // Banded midnight indigo pixel sky gradient with subtle pixel dithering
    const skyH = counterY;
    const bands = [
      {
        y: 0,
        h: Math.floor(skyH * 0.28),
        color: auroraActive
          ? PALETTE.galaxyDeep
          : chiliRedness > 0.2
            ? lerpColor(PALETTE.skyTop, '#2B0414', chiliRedness * 0.85)
            : PALETTE.skyTop,
      },
      {
        y: Math.floor(skyH * 0.28),
        h: Math.floor(skyH * 0.26),
        color: auroraActive
          ? PALETTE.galaxyIndigo
          : chiliRedness > 0.2
            ? lerpColor(PALETTE.skyUpper, '#470820', chiliRedness * 0.85)
            : PALETTE.skyUpper,
      },
      {
        y: Math.floor(skyH * 0.54),
        h: Math.floor(skyH * 0.24),
        color: auroraActive
          ? '#200D4A'
          : chiliRedness > 0.2
            ? lerpColor(PALETTE.skyMid, '#690D29', chiliRedness * 0.85)
            : PALETTE.skyMid,
      },
      {
        y: Math.floor(skyH * 0.78),
        h: skyH - Math.floor(skyH * 0.78),
        color: auroraActive
          ? '#2C1463'
          : chiliRedness > 0.2
            ? lerpColor(PALETTE.skyHorizon, '#961538', chiliRedness * 0.85)
            : PALETTE.skyHorizon,
      },
    ];
    for (let b = 0; b < bands.length; b++) {
      ctx.fillStyle = bands[b].color;
      ctx.fillRect(0, bands[b].y, width, bands[b].h);
      if (b > 0) {
        ctx.fillStyle = bands[b].color;
        const seamY = bands[b].y - 1;
        for (let dx = 0; dx < width; dx += 4) {
          ctx.fillRect(dx, seamY, 2, 1);
        }
      }
    }

    // Flowing Violet (#C25BFF) + Cyan (#38E2F2) + Gold (#FFE41E) Tri-Color Pixel Aurora Curtains (`aurora_chip_nuke`)!
    if (auroraActive) {
      const colW = 4;
      for (let x = 0; x < width; x += colW) {
        const wave1 = Math.sin(x * 0.028 + this.time * 4.2);
        const wave2 = Math.cos(x * 0.017 - this.time * 2.8);
        const wave3 = Math.sin(x * 0.044 + this.time * 5.6);
        const ribbonTop = Math.floor(14 + (wave1 * 0.5 + 0.5) * 28);
        const ribbonH = Math.floor(54 + (wave2 * 0.5 + 0.5) * (skyH * 0.52));
        const bandChoice = wave1 + wave2;
        const primary =
          bandChoice > 0.65
            ? PALETTE.auroraCyan
            : bandChoice < -0.55
              ? PALETTE.auroraPurple
              : PALETTE.zxYellow;
        const secondary = bandChoice > 0 ? PALETTE.auroraPurple : PALETTE.auroraCyan;

        ctx.fillStyle = rgba(primary, 0.34 + (wave2 * 0.5 + 0.5) * 0.26);
        ctx.fillRect(x, ribbonTop, colW, ribbonH);
        ctx.fillStyle = rgba(secondary, 0.28 + (wave3 * 0.5 + 0.5) * 0.16);
        ctx.fillRect(x, ribbonTop + Math.floor(ribbonH * 0.38), colW, Math.floor(ribbonH * 0.62));
        // Shimmering white-gold/cyan pixel aurora crest
        if (((x / colW) + Math.floor(this.time * 14)) % 3 === 0) {
          ctx.fillStyle = rgba(wave3 > 0 ? PALETTE.zxWhite : PALETTE.zxYellowLight, 0.85);
          ctx.fillRect(x, ribbonTop + 2, 2, 5);
        }
      }
    }

    // Distant warm horizon street haze (tinted vividly for Chili Takeover or Boss atmosphere!)
    const hazeColor =
      chiliRedness > 0.05
        ? PALETTE.chiliCrimson
        : snapshot.boss
          ? BOSS_DEFINITIONS[snapshot.boss.id].color
          : PALETTE.neonPink;
    ctx.fillStyle = rgba(hazeColor, chiliRedness > 0.05 ? 0.2 + chiliRedness * 0.35 : snapshot.boss ? 0.12 : 0.08);
    ctx.fillRect(0, counterY - 26, width, 26);

    // City building silhouettes (layer 0 far, layer 1 near)
    const flickerOff = snapshot.powerDim > 0 && Math.sin(this.time * 22) > 0.15;

    for (let layer = 0; layer <= 1; layer++) {
      for (const bldg of this.buildings) {
        if (bldg.layer !== layer) continue;
        const bx = Math.floor(bldg.xFrac * width);
        const bw = Math.max(22, Math.floor(bldg.wFrac * width));
        const bh = Math.floor(bldg.h * (layout.orientation === 'portrait' ? 1.15 : 1));
        const by = counterY - bh;
        const bldgInfected = chiliRedness > 0.02 && (bx + bw * 0.4) / width <= chiliRedness * 1.06;

        ctx.fillStyle = bldgInfected
          ? layer === 0
            ? '#260814'
            : '#380A1D'
          : layer === 0
            ? PALETTE.bldgFar
            : PALETTE.bldgMid;
        ctx.fillRect(bx, by, bw, bh);
        ctx.fillStyle = bldgInfected
          ? PALETTE.chiliCrimson
          : layer === 0
            ? PALETTE.bldgMid
            : PALETTE.bldgEdge;
        ctx.fillRect(bx, by, bw, 1);

        if (bldg.hasBeacon) {
          ctx.fillStyle = bldgInfected ? PALETTE.chiliCrimson : PALETTE.bldgEdge;
          ctx.fillRect(bx + Math.floor(bw * 0.5), by - 8, 1, 8);
          if ((Math.floor(this.time * 2 + bx) % 2 === 0 || bldgInfected) && !flickerOff) {
            ctx.fillStyle = bldgInfected ? PALETTE.zxYellow : PALETTE.zxRedLight;
            ctx.fillRect(bx + Math.floor(bw * 0.5) - 1, by - 9, 3, 2);
          }
        }

        if (!flickerOff) {
          const cols = Math.max(2, Math.floor((bw - 6) / 6));
          for (const win of bldg.windows) {
            if (win.col >= cols) continue;
            const wx = bx + 4 + win.col * 6;
            const wy = by + 5 + win.row * 8;
            if (wy + 4 >= counterY - 4) continue;
            const winInfected = chiliRedness > 0.01 && wx / width <= chiliRedness * 1.08;
            if (!winInfected) {
              const dimBlink = Math.sin(this.time * 0.5 + win.blinkSeed) > 0.96;
              if (dimBlink) continue;
            }
            if (winInfected) {
              const chiliBlink = (Math.floor(this.time * 12) + win.col + win.row) % 3 === 0;
              ctx.fillStyle = chiliBlink
                ? PALETTE.zxYellow
                : layer === 1
                  ? PALETTE.chiliCrimson
                  : PALETTE.chiliMagenta;
            } else {
              ctx.fillStyle = win.warm
                ? layer === 1
                  ? PALETTE.windowWarm
                  : PALETTE.windowAmber
                : PALETTE.windowCool;
            }
            ctx.fillRect(wx, wy, 3, 4);
          }
        }
      }
    }

    // Distant vertical street neon signs (夜市 / 24H / 宵夜 — dye blazing chili-crimson as redness sweeps!)
    if (!flickerOff) {
      const neonPulse = 0.72 + 0.28 * Math.sin(this.time * 4.5);
      const dimAlpha = snapshot.powerDim > 0 ? Math.max(0.25, 1 - snapshot.powerDim * 0.65) : 1;
      const signColor = (x: number, baseCol: string) =>
        chiliRedness > 0.02 && x / width <= chiliRedness * 1.1 ? PALETTE.chiliCrimson : baseCol;
      if (layout.orientation === 'landscape') {
        this.drawVerticalNeonSign(ctx, 18, 31, '夜市', signColor(18, PALETTE.neonCyan), neonPulse, dimAlpha);
        this.drawVerticalNeonSign(ctx, 118, 30, '24H', signColor(118, PALETTE.neonPink), neonPulse, dimAlpha);
        this.drawVerticalNeonSign(ctx, 502, 31, '宵夜', signColor(502, PALETTE.neonPink), neonPulse, dimAlpha);
        this.drawVerticalNeonSign(ctx, 608, 31, '夜市', signColor(608, PALETTE.neonCyan), neonPulse, dimAlpha);
      } else {
        this.drawVerticalNeonSign(ctx, 4, 45, '夜市', signColor(4, PALETTE.neonCyan), neonPulse, dimAlpha);
        this.drawVerticalNeonSign(ctx, 341, 45, '宵夜', signColor(341, PALETTE.neonPink), neonPulse, dimAlpha);
      }
    }

    // Wet dark night asphalt road strip along window base with shimmering neon reflections
    const roadTop = counterY - 14;
    ctx.fillStyle = chiliRedness > 0.1 ? lerpColor(PALETTE.asphalt, '#2B0614', chiliRedness * 0.75) : PALETTE.asphalt;
    ctx.fillRect(0, roadTop, width, 16);
    ctx.fillStyle = chiliRedness > 0.1 ? lerpColor(PALETTE.asphaltWet, '#470A20', chiliRedness * 0.75) : PALETTE.asphaltWet;
    ctx.fillRect(0, roadTop + 2, width, 12);

    const neonLv = snapshot.upgrades.neon_sign ?? 0;
    const reflectAlpha = (0.14 + neonLv * 0.06 + chiliRedness * 0.18) * (flickerOff ? 0.2 : 1);
    for (let i = 0; i < 16; i++) {
      const rx = Math.floor((((i * 47 + Math.sin(this.time * 2.3 + i) * 7) % width) + width) % width);
      const ry = roadTop + 3 + (i % 4) * 3;
      const rw = 10 + (i % 3) * 8;
      ctx.fillStyle = rgba(
        chiliRedness > 0.1 && rx / width <= chiliRedness * 1.1
          ? i % 2 === 0
            ? PALETTE.chiliCrimson
            : PALETTE.zxYellow
          : i % 3 === 0
            ? PALETTE.neonCyan
            : i % 3 === 1
              ? PALETTE.neonPink
              : PALETTE.zxYellow,
        reflectAlpha,
      );
      ctx.fillRect(rx, ry, rw, 1);
    }
  }

  private drawVerticalNeonSign(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    label: string,
    color: string,
    pulse: number,
    textAlpha: number,
  ): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const chars = Array.from(label);
    const step = chars.length >= 3 ? 9 : 11;
    const h = chars.length * step + 4;
    const w = 15;

    // Outer neon halo + box on Layer 1
    ctx.fillStyle = rgba(color, 0.16 * pulse);
    ctx.fillRect(ix - 3, iy - 3, w + 6, h + 6);
    drawPixelBox(ctx, ix, iy, w, h, PALETTE.uiBg, color);

    // Crisp vertical glyphs deferred to Layer 2 (z = 10)
    for (let i = 0; i < chars.length; i++) {
      this.queueHdText(10, chars[i], ix + w / 2, iy + 2 + i * step + step * 0.5, {
        size: chars.length >= 3 ? 7 : 8,
        minCssSize: 10,
        maxLogicalHeight: step - 1,
        maxWidth: w - 2,
        color: i % 2 === 0 ? PALETTE.zxWhite : color,
        outlineColor: PALETTE.uiShadow,
        outlineWidth: 1.8,
        align: 'center',
        baseline: 'middle',
        mono: chars.length >= 3,
        alpha: textAlpha,
      });
    }
  }

  // ==========================================================================
  // 2. ANIMATED SLANTED RAIN & AWNING SPLASHES
  // ==========================================================================

  private drawRainLayer(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    rainIntensity: number,
    layer: 0 | 1,
  ): void {
    const intensity = Math.max(0, Math.min(1.5, rainIntensity));
    if (intensity <= 0.02) return;

    const activeCount = Math.min(
      this.raindrops.length,
      Math.floor(14 + intensity * (this.raindrops.length - 14)),
    );
    const alpha = layer === 0 ? 0.18 + intensity * 0.14 : 0.24 + intensity * 0.18;
    ctx.fillStyle = rgba(layer === 0 ? PALETTE.rainMid : PALETTE.rainLight, Math.min(0.6, alpha));

    for (let i = 0; i < activeCount; i++) {
      const r = this.raindrops[i];
      if (r.layer !== layer) continue;
      if (r.y > layout.counterY + 12) continue;

      const x0 = Math.floor(r.x);
      const y0 = Math.floor(r.y);
      for (let step = 0; step < r.len; step += 2) {
        ctx.fillRect(x0 - Math.floor(step * 0.35), y0 + step, 1, 2);
      }
    }

    if (layer === 1) {
      const splashCount = Math.max(3, Math.floor(intensity * 11));
      const awningTopY = layout.stallRoofY - 12;
      for (let i = 0; i < splashCount; i++) {
        const tick = (this.time * 6.5 + i * 1.37) % 1;
        if (tick > 0.45) continue;
        const sx = Math.floor(((i * 73 + Math.floor(this.time * 3) * 19) % (layout.width - 20)) + 10);
        const spread = Math.floor(tick * 7);
        ctx.fillStyle = rgba(PALETTE.rainLight, 0.65 * (1 - tick / 0.45));
        ctx.fillRect(sx - spread, awningTopY - Math.max(1, 3 - spread), 1, 1);
        ctx.fillRect(sx + spread, awningTopY - Math.max(1, 3 - spread), 1, 1);
      }
    }
  }

  // ==========================================================================
  // 3. STALL SIGNBOARD, PROGRESSION UPGRADES, AWNING & TUNGSTEN LIGHTING
  // ==========================================================================

  private drawStallStructureAndSign(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    zones: StallZoneBoxes,
    snapshot: HudSnapshot,
    isTitle: boolean,
  ): void {
    const { width, counterY, stallRoofY } = layout;
    const neonLv = isTitle ? Math.max(2, snapshot.upgrades.neon_sign ?? 2) : (snapshot.upgrades.neon_sign ?? 0);
    const fever = snapshot.feverTimer > 0;
    const sb = zones.signboard;

    // Stall support steel posts framing the service window
    ctx.fillStyle = PALETTE.steelDeep;
    ctx.fillRect(0, stallRoofY, 6, counterY - stallRoofY);
    ctx.fillRect(width - 6, stallRoofY, 6, counterY - stallRoofY);
    ctx.fillStyle = PALETTE.steelMid;
    ctx.fillRect(1, stallRoofY, 2, counterY - stallRoofY);
    ctx.fillRect(width - 5, stallRoofY, 2, counterY - stallRoofY);

    // Lv 3 Landmark Chicken King Crown Neon Archway above signboard!
    if (neonLv >= 3) {
      const archX = sb.x - 8;
      const archW = sb.w + 16;
      const pulse = 0.7 + 0.3 * Math.sin(this.time * 6);
      ctx.fillStyle = rgba(PALETTE.zxYellow, 0.2 * pulse);
      ctx.fillRect(archX - 3, sb.y - 4, archW + 6, sb.h + 8);
      drawPixelBox(ctx, archX, sb.y - 2, archW, sb.h + 3, PALETTE.zxRedDeep, PALETTE.zxYellow);
      const step = 10;
      const phase = Math.floor(this.time * 8);
      for (let bx = archX + 4, idx = 0; bx < archX + archW - 4; bx += step, idx++) {
        const lit = (idx + phase) % 2 === 0;
        ctx.fillStyle = lit ? PALETTE.zxYellowLight : PALETTE.zxRedLight;
        ctx.fillRect(bx, sb.y - 1, 2, 2);
      }
    }

    // Signboard main red-yellow lightbox
    const glowPulse = 0.5 + 0.5 * Math.sin(this.time * 5);
    if (neonLv >= 1) {
      ctx.fillStyle = rgba(PALETTE.zxRedLight, 0.16 + neonLv * 0.06);
      ctx.fillRect(sb.x - 4, sb.y - 2, sb.w + 8, sb.h + 5);
    }

    const borderCol =
      fever && Math.floor(this.time * 10) % 2 === 0
        ? PALETTE.neonPink
        : neonLv >= 1
          ? PALETTE.zxYellow
          : PALETTE.zxYellowDark;
    drawPixelBox(
      ctx,
      sb.x,
      sb.y,
      sb.w,
      sb.h,
      PALETTE.zxRed,
      borderCol,
      PALETTE.zxRedLight,
      PALETTE.zxRedDark,
    );

    // Inner yellow trim stripe
    ctx.fillStyle = PALETTE.zxYellow;
    ctx.fillRect(sb.x + 3, sb.y + 3, sb.w - 6, 1);
    ctx.fillRect(sb.x + 3, sb.y + sb.h - 4, sb.w - 6, 1);

    // Authentic 正新鸡王 Logo Medallion proudly centered-left on signboard!
    const logoCx = sb.x + 20;
    const logoCy = sb.y + Math.floor(sb.h / 2);
    drawZhengxinLogo(ctx, logoCx, logoCy, 1, false, neonLv >= 1 ? glowPulse : 0);

    // Signboard HD Brand Typography (deferred to Layer 2, z = 20!)
    const textCenterX = sb.x + 35 + Math.floor((sb.w - 40) / 2);
    const textMaxW = sb.w - 44;
    this.queueHdText(20, '正新鸡排', textCenterX, sb.y + 12, {
      size: layout.orientation === 'landscape' ? 12.5 : 13.5,
      minCssSize: 15,
      maxLogicalHeight: 15,
      maxWidth: textMaxW,
      color: PALETTE.zxYellow,
      outlineColor: PALETTE.zxRedDeep,
      outlineWidth: 3.0,
      align: 'center',
      baseline: 'middle',
    });

    const slogan =
      neonLv >= 3
        ? '★ 街角鸡王地标 · 就爱这块 ★'
        : neonLv >= 2
          ? '就爱这块 · 正新鸡排'
          : neonLv >= 1
            ? '深夜热炸 · 咔嚓金脆'
            : '正新鸡排 · 深夜摊';
    const sloganColor =
      neonLv >= 2 && Math.floor(this.time * 4) % 2 === 0
        ? PALETTE.zxYellowLight
        : PALETTE.zxWhite;
    this.queueHdText(20, slogan, textCenterX, sb.y + sb.h - 8, {
      size: layout.orientation === 'landscape' ? 7 : 8.5,
      minCssSize: 11,
      maxLogicalHeight: 10,
      maxWidth: textMaxW,
      color: sloganColor,
      outlineColor: PALETTE.zxRedDeep,
      outlineWidth: 2.0,
      align: 'center',
      baseline: 'middle',
    });

    // Red-Yellow Striped Scalloped Stall Awning
    const awningTop = stallRoofY - 12;
    const awningH = 14;
    const stripeW = 16;
    for (let ax = 0, idx = 0; ax < width; ax += stripeW, idx++) {
      const isRed = idx % 2 === 0;
      ctx.fillStyle = isRed ? PALETTE.zxRed : PALETTE.zxYellow;
      ctx.fillRect(ax, awningTop, stripeW, awningH - 3);
      ctx.fillStyle = isRed ? PALETTE.zxRedDark : PALETTE.zxYellowDark;
      ctx.fillRect(ax + 1, awningTop + awningH - 3, stripeW - 2, 3);
      ctx.fillStyle = isRed ? PALETTE.zxRedLight : PALETTE.zxYellowLight;
      ctx.fillRect(ax, awningTop, stripeW, 1);
    }

    // Hanging Edison Tungsten Bulbs + Warm Golden Light Cones cutting through the rainy night!
    const bulbCount =
      neonLv >= 2 ? (layout.orientation === 'landscape' ? 9 : 6) : neonLv >= 1 ? 6 : 3;
    const bulbY = stallRoofY + 3;
    const coneStrength = snapshot.powerDim > 0 ? 0.16 : 0.11;

    if (neonLv >= 1) {
      ctx.fillStyle = PALETTE.steelDark;
      ctx.fillRect(8, stallRoofY + 1, width - 16, 1);
    }

    for (let i = 0; i < bulbCount; i++) {
      const bx = Math.floor(((i + 0.5) / bulbCount) * (width - 28) + 14);
      const discoIdx = (i + Math.floor(this.time * 10)) % 3;
      const bulbColor = fever
        ? discoIdx === 0
          ? PALETTE.zxYellow
          : discoIdx === 1
            ? PALETTE.neonPink
            : PALETTE.neonCyan
        : PALETTE.bulbGlow;

      ctx.fillStyle = rgba(bulbColor, coneStrength);
      ctx.beginPath();
      ctx.moveTo(bx - 3, bulbY + 2);
      ctx.lineTo(bx + 3, bulbY + 2);
      ctx.lineTo(bx + 38, counterY);
      ctx.lineTo(bx - 38, counterY);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = PALETTE.steelDeep;
      ctx.fillRect(bx, stallRoofY, 1, 3);
      ctx.fillStyle = rgba(bulbColor, 0.35);
      ctx.fillRect(bx - 3, bulbY, 7, 5);
      ctx.fillStyle = PALETTE.bulbCore;
      ctx.fillRect(bx - 1, bulbY + 1, 3, 3);
    }

    // Lv 2+ Swaying Red Pixel Lanterns flanking the signboard!
    if (neonLv >= 2) {
      drawSwingingLantern(ctx, Math.max(16, sb.x - 12), stallRoofY + 2, this.time, 0);
      drawSwingingLantern(ctx, Math.min(width - 16, sb.x + sb.w + 12), stallRoofY + 2, this.time, 1.8);
    }

    // Hidden Combos Chalkboard Mini-Sign (hidden during Boss or overlapping Portrait banner/inspection)
    const hideComboForOverlay =
      snapshot.boss !== null ||
      (layout.orientation === 'portrait' &&
        (Boolean(snapshot.tutorialHint) ||
          Boolean(snapshot.inspection?.active) ||
          Boolean(snapshot.activeEvent && snapshot.activeEvent.bannerTimer > 0)));
    if ((snapshot.upgrades.unlock_combos ?? 0) >= 1 && !isTitle && !hideComboForOverlay) {
      const cs = zones.comboSign;
      drawPixelBox(ctx, cs.x, cs.y, cs.w, cs.h, '#1C2421', PALETTE.woodLight, PALETTE.woodMid);
      this.queueHdText(22, '★深夜隐藏套餐', cs.x + cs.w / 2, cs.y + cs.h / 2, {
        size: 7.5,
        minCssSize: 11.5,
        maxLogicalHeight: cs.h - 3,
        maxWidth: cs.w - 6,
        color: PALETTE.zxYellow,
        align: 'center',
        baseline: 'middle',
      });
    }

    // 正新鸡王 IP Helper Mascot (unlocked via helper_king OR Rogue-like card side_king_turbo / side_chaos_tamer!)
    const helperLv = Math.max(
      snapshot.upgrades.helper_king ?? 0,
      (snapshot.cards?.side_chaos_tamer ?? 0) >= 1
        ? 2
        : (snapshot.cards?.side_king_turbo ?? 0) >= 1
          ? 1
          : 0,
    );
    const boss2Paralyzed = Boolean(
      snapshot.boss &&
        snapshot.boss.id === 'overtime_workers' &&
        snapshot.boss.phase === 2 &&
        (snapshot.boss.phase2Timer ?? 0) > 0,
    );

    if (!isTitle && helperLv >= 1) {
      const hs = zones.helperSpot;
      const mScale = layout.orientation === 'landscape' ? 2 : 1;
      const mx = hs.x + Math.floor((hs.w - 22 * mScale) / 2);
      const my = hs.y + Math.floor((hs.h - 27 * mScale) / 2);
      if (boss2Paralyzed) {
        drawPurpleGrudgeAura(ctx, hs.x, hs.y, hs.w, hs.h, this.time);
      }
      drawChickenKingMascot(
        ctx,
        mx,
        my,
        mScale,
        this.time,
        fever && !boss2Paralyzed,
        boss2Paralyzed ? 0 : snapshot.helperAnimTimer,
        helperLv,
      );
    } else if (!isTitle && layout.orientation === 'landscape') {
      // Cozy decorative left stall pillar menu strip when helper not yet unlocked
      drawPixelBox(ctx, 11, 100, 40, 74, PALETTE.zxRedDeep, PALETTE.zxYellowDark);
      const chars = ['现', '点', '现', '炸'];
      for (let i = 0; i < chars.length; i++) {
        this.queueHdText(20, chars[i], 31, 111 + i * 16, {
          size: 10,
          minCssSize: 13,
          maxLogicalHeight: 14,
          maxWidth: 32,
          color: PALETTE.zxYellow,
          outlineColor: PALETTE.zxRedDeep,
          align: 'center',
          baseline: 'middle',
        });
      }
    }

    // Boss 2 Phase-2 Enrage: purple static paralysis pill beside Chicken King Helper!
    if (!isTitle && boss2Paralyzed && snapshot.boss) {
      const remSec = Math.max(1, Math.ceil(snapshot.boss.phase2Timer ?? 0));
      const pulse = Math.floor(this.time * 10) % 2 === 0;
      const isPortrait = layout.orientation === 'portrait';
      const hasInspection = Boolean(snapshot.inspection?.active);

      if (!isPortrait) {
        // Landscape: sits cleanly at left helper lane (x: 3..58, y: 80..108), zero overlap with bossBar(x:60) & customers!
        const px = 3;
        const py = 80;
        const pw = 55;
        const ph = 28;
        this.queueHdDraw(46, (hdCtx, metrics) => {
          drawHdBox(
            hdCtx,
            px,
            py,
            pw,
            ph,
            metrics,
            pulse ? '#3D0F59' : '#26083B',
            pulse ? PALETTE.enrageCrimson : PALETTE.bossOvertimePurple,
            PALETTE.zxWhite,
          );
          drawHdText(hdCtx, '🚫怨气瘫痪', px + pw / 2, py + 8.5, metrics, {
            size: 7.2,
            minCssSize: 11,
            maxLogicalHeight: 10.5,
            maxWidth: pw - 4,
            color: '#F5B8FF',
            outlineColor: '#12031C',
            outlineWidth: 2.0,
            align: 'center',
            baseline: 'middle',
          });
          drawHdText(hdCtx, `飞袋 ${remSec}s`, px + pw / 2, py + 20, metrics, {
            size: 7.5,
            minCssSize: 11.5,
            maxLogicalHeight: 11,
            maxWidth: pw - 4,
            color: PALETTE.zxYellowLight,
            outlineColor: '#12031C',
            outlineWidth: 2.0,
            align: 'center',
            baseline: 'middle',
          });
        });
      } else if (!hasInspection) {
        const px = 6;
        const py = 78;
        const pw = 126;
        const ph = 14;
        this.queueHdDraw(46, (hdCtx, metrics) => {
          drawHdBox(
            hdCtx,
            px,
            py,
            pw,
            ph,
            metrics,
            pulse ? '#3D0F59' : '#26083B',
            pulse ? PALETTE.enrageCrimson : PALETTE.bossOvertimePurple,
          );
          drawHdText(hdCtx, `🚫怨气瘫痪飞袋 ${remSec}s`, px + pw / 2, py + ph / 2, metrics, {
            size: 8.8,
            minCssSize: 11,
            maxLogicalHeight: ph - 2,
            maxWidth: pw - 6,
            color: PALETTE.zxYellowLight,
            outlineColor: '#12031C',
            outlineWidth: 1.9,
            align: 'center',
            baseline: 'middle',
          });
        });
      } else {
        const px = 4;
        const py = 46;
        const pw = 59;
        const ph = 28;
        this.queueHdDraw(46, (hdCtx, metrics) => {
          drawHdBox(
            hdCtx,
            px,
            py,
            pw,
            ph,
            metrics,
            pulse ? '#3D0F59' : '#26083B',
            pulse ? PALETTE.enrageCrimson : PALETTE.bossOvertimePurple,
          );
          drawHdText(hdCtx, '🚫怨气瘫痪', px + pw / 2, py + 8.5, metrics, {
            size: 8.5,
            minCssSize: 11,
            maxLogicalHeight: 10.5,
            maxWidth: pw - 4,
            color: '#F5B8FF',
            outlineColor: '#12031C',
            outlineWidth: 1.9,
            align: 'center',
            baseline: 'middle',
          });
          drawHdText(hdCtx, `飞袋 ${remSec}s`, px + pw / 2, py + 20, metrics, {
            size: 8.5,
            minCssSize: 11,
            maxLogicalHeight: 10.5,
            maxWidth: pw - 4,
            color: PALETTE.zxYellowLight,
            outlineColor: '#12031C',
            outlineWidth: 1.9,
            align: 'center',
            baseline: 'middle',
          });
        });
      }
    }
  }

  /**
   * Draw circling recruited Worker Pigeons (with tiny red delivery bandanas)
   * or the majestic evolved 👑 金冠鸽王 gliding along the upper awning sky lane!
   */
  private drawWorkerPigeonSquad(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    snapshot: HudSnapshot,
  ): void {
    const squad = snapshot.pigeonSquad;
    if (!squad) return;

    const isKing = Boolean(squad.kingEvolved);
    const count = isKing ? 1 : Math.max(0, Math.min(3, squad.workers ?? 0));
    if (count <= 0) return;

    let leadX = layout.width * 0.5;
    let leadY = layout.stallRoofY - 10;

    for (let i = 0; i < count; i++) {
      const pos = getWorkerPigeonPosition(layout.orientation, this.time, i, count, isKing);
      if (i === 0) {
        leadX = pos.x;
        leadY = pos.y;
      }
      // Face travel direction (pixel sprite faces left by default)
      const facingRight = pos.vx > 0;
      drawWorkerPigeonSprite(ctx, pos.x, pos.y, this.time + i * 0.45, isKing, 1, facingRight);
    }

    // Brief celebratory floating badge when worker pigeon / 金冠鸽王 drops snack or coin rain!
    if (!snapshot.spectacle?.active && (squad.actionFlashTimer ?? 0) > 0 && squad.lastActionText) {
      const hasLeadingIcon = /^(👑|🕊️|🕊)/.test(squad.lastActionText);
      const displayText = hasLeadingIcon
        ? squad.lastActionText
        : `${isKing ? '👑 ' : '🕊️ '}${squad.lastActionText}`;
      const badgeW = Math.min(138, Math.max(70, displayText.length * 8.5 + 16));
      const badgeH = 14;
      const bx = Math.max(6, Math.min(layout.width - badgeW - 6, leadX - badgeW / 2));
      const minY = layout.orientation === 'portrait' ? 46 : 30;
      // Keep badge strictly above awning/Boss Bar (`stallRoofY`) so it never touches Boss Bar text!
      const maxY = Math.max(minY, layout.stallRoofY - badgeH - 3);
      const by = Math.max(minY, Math.min(maxY, leadY - 17));

      this.queueHdDraw(45, (hdCtx, metrics) => {
        drawHdBox(
          hdCtx,
          bx,
          by,
          badgeW,
          badgeH,
          metrics,
          isKing ? '#4A2B04' : '#14293D',
          isKing ? PALETTE.ultGold : PALETTE.neonCyan,
          isKing ? PALETTE.zxYellowLight : undefined,
        );
        drawHdText(hdCtx, displayText, bx + badgeW / 2, by + badgeH / 2, metrics, {
          size: layout.orientation === 'portrait' ? 9.5 : 7.5,
          minCssSize: 11.5,
          maxLogicalHeight: badgeH - 2,
          maxWidth: badgeW - 6,
          color: isKing ? PALETTE.zxYellowLight : PALETTE.zxWhite,
          outlineColor: '#0A0D18',
          outlineWidth: 2.0,
          align: 'center',
          baseline: 'middle',
        });
      });
    }
  }

  private queueHelperSpeech(spot: Rect, text: string, canvasW: number): void {
    const bw = Math.min(144, Math.max(76, text.length * 10 + 18));
    const bh = 18;
    const isPortrait = this.orientation === 'portrait';
    const bx = isPortrait
      ? Math.min(canvasW - bw - 6, spot.x + spot.w + 4)
      : Math.min(canvasW - bw - 6, Math.max(6, spot.x + 2));
    const by = isPortrait ? Math.max(44, spot.y + 4) : Math.max(30, spot.y - 18);

    this.queueHdDraw(45, (ctx, metrics) => {
      drawHdBox(ctx, bx, by, bw, bh, metrics, PALETTE.zxWhite, PALETTE.zxRed, PALETTE.zxCream);
      drawHdText(ctx, text, bx + bw / 2, by + bh / 2, metrics, {
        size: 8,
        minCssSize: 12.5,
        maxLogicalHeight: bh - 3,
        maxWidth: bw - 8,
        color: PALETTE.zxRedDark,
        outlineColor: false,
        align: 'center',
        baseline: 'middle',
      });
    });
  }

  // ==========================================================================
  // 4. TITLE SCREEN ANIMATED SHOWCASE BACKDROP
  // ==========================================================================

  private drawTitleShowcase(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    _zones: StallZoneBoxes,
    snapshot: HudSnapshot,
  ): void {
    const { width, height, counterY } = layout;

    ctx.fillStyle = PALETTE.steelDeep;
    ctx.fillRect(0, counterY, width, height - counterY);
    ctx.fillStyle = PALETTE.steelMid;
    ctx.fillRect(0, counterY, width, 6);
    ctx.fillStyle = PALETTE.steelBright;
    ctx.fillRect(0, counterY, width, 2);

    const vatY = counterY + 18;
    const vatCount = layout.orientation === 'landscape' ? 3 : 2;
    const vatW = 64;
    const vatGap = 14;
    const startX = Math.floor(width * 0.5 - (vatCount * vatW + (vatCount - 1) * vatGap) / 2);

    for (let i = 0; i < vatCount; i++) {
      const vx = startX + i * (vatW + vatGap);
      drawPixelBox(ctx, vx, vatY, vatW, 44, PALETTE.oilMid, PALETTE.steelBright, PALETTE.oilBright);
      ctx.fillStyle = PALETTE.oilBright;
      ctx.fillRect(vx + 4, vatY + 4, vatW - 8, 34);
      for (let b = 0; b < 4; b++) {
        const bx = vx + 10 + ((b * 13 + Math.floor(this.time * 12 + i * 7)) % (vatW - 20));
        const by = vatY + 8 + ((b * 9 + Math.floor(this.time * 8)) % 24);
        ctx.fillStyle = PALETTE.oilHighlight;
        ctx.fillRect(bx, by, 3, 2);
      }
      drawFoodSprite(
        ctx,
        i === 0 ? 'cutlet' : i === 1 ? 'drumstick' : 'nuggets',
        vx + vatW / 2,
        vatY + 22,
        { quality: 'perfect', scale: 2, sparkleTime: this.time + i },
      );
    }

    const mascotScale = layout.orientation === 'landscape' ? 3 : 2;
    const mascotX =
      layout.orientation === 'landscape' ? Math.floor(width * 0.14) : Math.floor(width * 0.08);
    const mascotY = counterY - 24 * mascotScale;
    drawChickenKingMascot(
      ctx,
      mascotX,
      mascotY,
      mascotScale,
      this.time,
      snapshot.feverTimer > 0,
      1,
      2,
    );

    const plateX =
      layout.orientation === 'landscape' ? Math.floor(width * 0.82) : Math.floor(width * 0.78);
    const plateY = counterY - 12;
    drawDeliveryBag(ctx, plateX - 24, plateY - 4, 2);
    drawFoodSprite(ctx, 'cutlet', plateX + 8, plateY, {
      quality: 'perfect',
      seasoning: 'devil_chili',
      scale: 2,
      sparkleTime: this.time,
    });
    drawFoodSprite(ctx, 'plum_juice', plateX + 34, plateY - 6, { scale: 2 });

    const streetY = counterY + 78;
    ctx.fillStyle = PALETTE.asphalt;
    ctx.fillRect(0, streetY, width, height - streetY);
    for (let r = 0; r < 24; r++) {
      const rx = Math.floor((((r * 53 + Math.sin(this.time * 2 + r) * 14) % width) + width) % width);
      const ry = streetY + 8 + ((r * 17) % Math.max(20, height - streetY - 14));
      const rw = 16 + (r % 4) * 12;
      const col =
        r % 4 === 0
          ? PALETTE.zxRedLight
          : r % 4 === 1
            ? PALETTE.zxYellow
            : r % 4 === 2
              ? PALETTE.neonCyan
              : PALETTE.neonPink;
      ctx.fillStyle = rgba(col, 0.22);
      ctx.fillRect(rx, ry, rw, 2);
    }
  }

  // ==========================================================================
  // 5. CUSTOMER SERVICE WINDOW (11 Distinct Pixel Characters + HD Order Cards)
  // ==========================================================================

  private drawCustomers(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    snapshot: HudSnapshot,
  ): void {
    const isPortrait = layout.orientation === 'portrait';
    const hasBoss = snapshot.boss !== null;

    for (let i = 0; i < layout.customerSlots.length; i++) {
      const slot = layout.customerSlots[i];
      const c = snapshot.customers[i];

      if (!c) {
        ctx.fillStyle = rgba(PALETTE.steelDeep, 0.28);
        ctx.fillRect(slot.x + 2, slot.y + slot.h - 4, slot.w - 4, 4);
        continue;
      }

      const enterOffset = Math.round((1 - Math.max(0, Math.min(1, c.enterAnim))) * 18);
      const leaveOffset = c.leaving ? Math.round(Math.max(0, Math.min(1, c.leaveAnim)) * 22) : 0;
      const slideY = enterOffset + leaveOffset;

      const { anyReady, allReady } = inspectCustomerServability(c, snapshot);
      const isHovered = this.hoverHitboxId === `customer_${i}`;
      const patienceRatio =
        c.maxPatience > 0 ? Math.max(0, Math.min(1, c.patience / c.maxPatience)) : 0;
      const urgentBlink = patienceRatio < 0.26 && Math.floor(this.time * 8) % 2 === 0;

      // Highlight aura when ready to serve, aroma contagion wave, or Boss grudge/heal flash!
      if (c.grudgeFlashTimer && c.grudgeFlashTimer > 0) {
        ctx.fillStyle = rgba(PALETTE.bossOvertimePurple, Math.min(0.45, c.grudgeFlashTimer * 0.45));
        ctx.fillRect(slot.x - 1, slot.y - 1, slot.w + 2, slot.h + 2);
      } else if (c.aromaFlashTimer && c.aromaFlashTimer > 0) {
        ctx.fillStyle = rgba(PALETTE.chainSpice, Math.min(0.42, c.aromaFlashTimer * 0.45));
        ctx.fillRect(slot.x - 1, slot.y - 1, slot.w + 2, slot.h + 2);
      } else if (c.healFlashTimer && c.healFlashTimer > 0) {
        ctx.fillStyle = rgba(PALETTE.neonGreen, Math.min(0.4, c.healFlashTimer * 0.4));
        ctx.fillRect(slot.x - 1, slot.y - 1, slot.w + 2, slot.h + 2);
      } else if (anyReady) {
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 9);
        const glowCol = allReady ? PALETTE.zxYellow : PALETTE.neonGreen;
        ctx.fillStyle = rgba(glowCol, 0.14 + pulse * 0.12);
        ctx.fillRect(slot.x - 1, slot.y - 1, slot.w + 2, slot.h + 2);
      }

      if (isPortrait) {
        this.drawCustomerSlotPortrait(
          ctx,
          slot,
          c,
          slideY,
          patienceRatio,
          urgentBlink,
          anyReady,
          allReady,
          isHovered,
          hasBoss,
        );
      } else {
        this.drawCustomerSlotLandscape(
          ctx,
          slot,
          c,
          slideY,
          patienceRatio,
          urgentBlink,
          anyReady,
          allReady,
          isHovered,
          hasBoss,
        );
      }
    }
  }

  private drawCustomerSlotLandscape(
    ctx: CanvasRenderingContext2D,
    slot: Rect,
    c: CustomerEntity,
    slideY: number,
    patienceRatio: number,
    urgentBlink: boolean,
    anyReady: boolean,
    allReady: boolean,
    isHovered: boolean,
    hasBoss: boolean,
  ): void {
    // Left portrait column (w = 52)
    const charX = slot.x + 4;
    const charY = slot.y + (hasBoss ? 12 : 14) + slideY;
    drawCustomerSprite(
      ctx,
      c.archetype,
      charX,
      charY,
      c.mood,
      this.time,
      c.isRainCustomer,
      c.pulseTimer,
      2,
    );

    // Glowing 🔥上头×N badge hovering cleanly above customer portrait head!
    const hooked = c.hookedStacks ?? 0;
    if (hooked > 0) {
      const hPulse = Math.floor(this.time * 8) % 2 === 0;
      const hx = slot.x + 2;
      const hy = slot.y + 1;
      const hw = 49;
      const hh = 12;
      drawPixelBox(
        ctx,
        hx,
        hy,
        hw,
        hh,
        hPulse ? '#6E1432' : '#4D0D23',
        hPulse ? PALETTE.zxYellow : PALETTE.chainSpice,
      );
      this.queueHdText(37, `🔥上头×${hooked}`, hx + hw / 2, hy + hh / 2, {
        size: 7,
        minCssSize: 11,
        maxLogicalHeight: 10.5,
        maxWidth: hw - 4,
        color: PALETTE.zxYellowLight,
        outlineColor: '#2B0414',
        outlineWidth: 2.0,
        align: 'center',
        baseline: 'middle',
      });
    }

    // Character name tag pill beneath chin
    const nameY = slot.y + slot.h - 14;
    drawPixelBox(
      ctx,
      slot.x + 1,
      nameY,
      51,
      13,
      PALETTE.uiBg,
      c.isBossUnit ? PALETTE.zxYellowDark : PALETTE.uiBorder,
    );
    this.queueHdText(35, c.name, slot.x + 26.5, nameY + 6.5, {
      size: 7.5,
      minCssSize: 12,
      maxLogicalHeight: 11,
      maxWidth: 47,
      color: c.isHiddenCombo || c.isBossUnit ? PALETTE.zxYellow : PALETTE.uiText,
      align: 'center',
      baseline: 'middle',
    });

    // Right Order Speech Bubble
    const bx = slot.x + 54;
    const by = slot.y + 2;
    const bw = slot.w - 56;
    const bh = slot.h - 4;

    const borderCol =
      c.grudgeFlashTimer && c.grudgeFlashTimer > 0
        ? PALETTE.bossOvertimePurple
        : c.aromaFlashTimer && c.aromaFlashTimer > 0
          ? PALETTE.chainSpice
          : c.healFlashTimer && c.healFlashTimer > 0
            ? PALETTE.neonGreen
            : allReady
              ? PALETTE.zxYellow
              : anyReady
                ? PALETTE.neonGreen
                : urgentBlink
                  ? PALETTE.patienceRed
                  : isHovered
                    ? PALETTE.uiBorderBright
                    : c.isBossUnit
                      ? PALETTE.zxYellowDark
                      : hooked > 0
                        ? PALETTE.chainSpice
                        : PALETTE.uiBorder;

    drawPixelBox(
      ctx,
      bx,
      by,
      bw,
      bh,
      rgba(PALETTE.uiPanel, 0.94),
      borderCol,
      anyReady ? PALETTE.zxYellowLight : PALETTE.uiCardHover,
    );

    // Bubble pointer notch toward character
    ctx.fillStyle = borderCol;
    ctx.fillRect(bx - 3, by + 24, 3, 6);
    ctx.fillStyle = rgba(PALETTE.uiPanel, 0.95);
    ctx.fillRect(bx - 2, by + 25, 3, 4);

    // Header row inside bubble: title / combo / ★必金脆 / 改口了!
    const requiresPerfect = c.items.some((it) => it.requirePerfect);
    const hasSwapFlash = Boolean(c.swapFlashTimer && c.swapFlashTimer > 0);
    const headerMaxW = requiresPerfect || hasSwapFlash ? bw - 52 : bw - 10;

    if (c.isHiddenCombo) {
      this.queueHdText(35, `★${c.orderName}`, bx + 5, by + 8, {
        size: 7.5,
        minCssSize: 12,
        maxLogicalHeight: 11,
        maxWidth: headerMaxW,
        color: PALETTE.zxYellow,
        baseline: 'middle',
      });
    } else {
      this.queueHdText(35, c.title, bx + 5, by + 8, {
        size: 7.5,
        minCssSize: 11.5,
        maxLogicalHeight: 11,
        maxWidth: headerMaxW,
        color: c.isBossUnit ? PALETTE.zxYellowLight : PALETTE.uiMuted,
        baseline: 'middle',
      });
    }

    if (hasSwapFlash) {
      const flashOn = Math.floor(this.time * 12) % 2 === 0;
      const sw = 44;
      const sx = bx + bw - sw - 2;
      const sy = by + 2;
      drawPixelBox(
        ctx,
        sx,
        sy,
        sw,
        12,
        flashOn ? PALETTE.bossRascalPink : PALETTE.zxYellow,
        PALETTE.zxWhite,
      );
      this.queueHdText(38, '改口了!', sx + sw / 2, sy + 6, {
        size: 7.5,
        minCssSize: 12,
        maxLogicalHeight: 10,
        maxWidth: sw - 4,
        color: flashOn ? PALETTE.zxWhite : '#170812',
        outlineColor: flashOn ? '#40061B' : false,
        align: 'center',
        baseline: 'middle',
      });
    } else if (requiresPerfect) {
      const pw = 44;
      const px = bx + bw - pw - 2;
      drawPixelBox(ctx, px, by + 2, pw, 12, PALETTE.zxRed, PALETTE.zxYellow);
      this.queueHdText(35, '★必金脆', px + pw / 2, by + 8, {
        size: 7,
        minCssSize: 11.5,
        maxLogicalHeight: 10,
        maxWidth: pw - 4,
        color: PALETTE.zxYellow,
        align: 'center',
        baseline: 'middle',
      });
    }

    // Order Items (up to 3 rows)
    const rowH = hasBoss ? 15.5 : 16;
    const itemsStartY = by + 15;
    for (let idx = 0; idx < Math.min(3, c.items.length); idx++) {
      const req = c.items[idx];
      const ry = Math.round(itemsStartY + idx * rowH);
      const foodDef = FOODS[req.food];

      if (req.fulfilled) {
        ctx.fillStyle = rgba(PALETTE.neonGreen, 0.16);
        ctx.fillRect(bx + 3, ry, bw - 6, Math.floor(rowH) - 2);
      }

      drawFoodSprite(ctx, req.food, bx + 13, ry + Math.floor(rowH / 2), {
        quality: req.requirePerfect ? 'perfect' : 'good',
        seasoning: req.seasoning,
        scale: 1,
      });

      this.queueHdText(35, foodDef.shortName, bx + 24, ry + rowH / 2, {
        size: 7.5,
        minCssSize: 13,
        maxLogicalHeight: rowH - 2,
        maxWidth: req.seasoning ? 42 : bw - 40,
        color: req.fulfilled ? PALETTE.neonGreen : PALETTE.uiText,
        baseline: 'middle',
      });

      if (req.seasoning) {
        const sDef = SEASONINGS[req.seasoning];
        const tagX = bx + 67;
        const tagW = 42;
        const tagH = Math.floor(rowH) - 3;
        drawPixelBox(ctx, tagX, ry + 1, tagW, tagH, sDef.accent, sDef.color);
        this.queueHdText(35, sDef.shortName, tagX + tagW / 2, ry + 1 + tagH / 2, {
          size: 7.5,
          minCssSize: 12.5,
          maxLogicalHeight: tagH - 1,
          maxWidth: tagW - 4,
          color: PALETTE.zxWhite,
          outlineColor: '#0A0D1A',
          outlineWidth: 2.0,
          align: 'center',
          baseline: 'middle',
        });
      }

      if (req.fulfilled) {
        this.queueHdText(35, '✓', bx + bw - 9, ry + rowH / 2, {
          size: 9,
          minCssSize: 13,
          maxLogicalHeight: rowH - 2,
          color: PALETTE.neonGreen,
          align: 'center',
          baseline: 'middle',
        });
      }
    }

    // Bottom Patience Bar + "★ 点击出餐!" glowing CTA
    const barY = by + bh - 12;
    this.drawPatienceAndServeFooter(
      ctx,
      bx + 4,
      barY,
      bw - 8,
      patienceRatio,
      urgentBlink,
      anyReady,
      allReady,
    );
  }

  private drawCustomerSlotPortrait(
    ctx: CanvasRenderingContext2D,
    slot: Rect,
    c: CustomerEntity,
    slideY: number,
    patienceRatio: number,
    urgentBlink: boolean,
    anyReady: boolean,
    allReady: boolean,
    isHovered: boolean,
    hasBoss: boolean,
  ): void {
    const hooked = c.hookedStacks ?? 0;
    const borderCol =
      c.grudgeFlashTimer && c.grudgeFlashTimer > 0
        ? PALETTE.bossOvertimePurple
        : c.aromaFlashTimer && c.aromaFlashTimer > 0
          ? PALETTE.chainSpice
          : c.healFlashTimer && c.healFlashTimer > 0
            ? PALETTE.neonGreen
            : allReady
              ? PALETTE.zxYellow
              : anyReady
                ? PALETTE.neonGreen
                : urgentBlink
                  ? PALETTE.patienceRed
                  : isHovered
                    ? PALETTE.uiBorderBright
                    : c.isBossUnit
                      ? PALETTE.zxYellowDark
                      : hooked > 0
                        ? PALETTE.chainSpice
                        : PALETTE.uiBorder;

    drawPixelBox(
      ctx,
      slot.x,
      slot.y,
      slot.w,
      slot.h,
      rgba(PALETTE.uiPanel, 0.94),
      borderCol,
      anyReady ? PALETTE.zxYellowLight : PALETTE.uiCardHover,
    );

    // Top row: Customer portrait (left) + Name & Special badge (right)
    drawCustomerSprite(
      ctx,
      c.archetype,
      slot.x + 4,
      slot.y + 3 + Math.min(5, slideY),
      c.mood,
      this.time,
      c.isRainCustomer,
      c.pulseTimer,
      1,
    );

    const requiresPerfect = c.items.some((it) => it.requirePerfect);
    const hasSwapFlash = Boolean(c.swapFlashTimer && c.swapFlashTimer > 0);

    this.queueHdText(35, c.name, slot.x + 30, slot.y + 10, {
      size: 11,
      minCssSize: 13,
      maxLogicalHeight: 13,
      maxWidth: hooked > 0 ? slot.w - 64 : slot.w - 34,
      color: c.isHiddenCombo || c.isBossUnit ? PALETTE.zxYellow : PALETTE.uiText,
      baseline: 'middle',
    });

    // Glowing 🔥×N hooked pill cleanly at top-right of Portrait card
    if (hooked > 0) {
      const hPulse = Math.floor(this.time * 8) % 2 === 0;
      const hw = 30;
      const hx = slot.x + slot.w - hw - 2;
      const hy = slot.y + 3;
      drawPixelBox(
        ctx,
        hx,
        hy,
        hw,
        12,
        hPulse ? '#6E1432' : '#4D0D23',
        hPulse ? PALETTE.zxYellow : PALETTE.chainSpice,
      );
      this.queueHdText(37, `🔥×${hooked}`, hx + hw / 2, hy + 6, {
        size: 9.5,
        minCssSize: 11,
        maxLogicalHeight: 10.5,
        maxWidth: hw - 3,
        color: PALETTE.zxYellowLight,
        outlineColor: '#2B0414',
        outlineWidth: 1.8,
        align: 'center',
        baseline: 'middle',
      });
    }

    if (hasSwapFlash) {
      const flashOn = Math.floor(this.time * 12) % 2 === 0;
      drawPixelBox(
        ctx,
        slot.x + 30,
        slot.y + 18,
        52,
        13,
        flashOn ? PALETTE.bossRascalPink : PALETTE.zxYellow,
        PALETTE.zxWhite,
      );
      this.queueHdText(38, '改口了!', slot.x + 56, slot.y + 24.5, {
        size: 10,
        minCssSize: 12.5,
        maxLogicalHeight: 11,
        maxWidth: 48,
        color: flashOn ? PALETTE.zxWhite : '#170812',
        outlineColor: flashOn ? '#40061B' : false,
        align: 'center',
        baseline: 'middle',
      });
    } else if (requiresPerfect) {
      drawPixelBox(ctx, slot.x + 30, slot.y + 18, 48, 13, PALETTE.zxRed, PALETTE.zxYellow);
      this.queueHdText(35, '★必金脆', slot.x + 54, slot.y + 24.5, {
        size: 10,
        minCssSize: 12,
        maxLogicalHeight: 11,
        maxWidth: 44,
        color: PALETTE.zxYellow,
        align: 'center',
        baseline: 'middle',
      });
    } else if (c.isHiddenCombo) {
      this.queueHdText(35, '★隐藏套', slot.x + 30, slot.y + 24, {
        size: 10,
        minCssSize: 12,
        maxLogicalHeight: 11,
        maxWidth: slot.w - 34,
        color: PALETTE.zxYellow,
        baseline: 'middle',
      });
    } else {
      this.queueHdText(35, c.title, slot.x + 30, slot.y + 24, {
        size: 10,
        minCssSize: 11.5,
        maxLogicalHeight: 11,
        maxWidth: slot.w - 34,
        color: PALETTE.uiMuted,
        baseline: 'middle',
      });
    }

    // Divider line
    ctx.fillStyle = PALETTE.uiBorder;
    ctx.fillRect(slot.x + 3, slot.y + 33, slot.w - 6, 1);

    // Order Items (up to 3 rows)
    const rowH = hasBoss ? 15 : 16;
    const startY = slot.y + 36;
    for (let idx = 0; idx < Math.min(3, c.items.length); idx++) {
      const req = c.items[idx];
      const ry = startY + idx * rowH;
      const foodDef = FOODS[req.food];

      if (req.fulfilled) {
        ctx.fillStyle = rgba(PALETTE.neonGreen, 0.16);
        ctx.fillRect(slot.x + 3, ry, slot.w - 6, rowH - 1);
      }

      drawFoodSprite(ctx, req.food, slot.x + 12, ry + Math.floor(rowH / 2), {
        quality: req.requirePerfect ? 'perfect' : 'good',
        seasoning: req.seasoning,
        scale: 1,
      });

      this.queueHdText(35, foodDef.shortName, slot.x + 22, ry + rowH / 2, {
        size: 11,
        minCssSize: 13,
        maxLogicalHeight: rowH - 2,
        maxWidth: req.seasoning ? 35 : slot.w - 36,
        color: req.fulfilled ? PALETTE.neonGreen : PALETTE.uiText,
        baseline: 'middle',
      });

      if (req.seasoning) {
        const sDef = SEASONINGS[req.seasoning];
        const tagX = slot.x + 58;
        const tagW = 40;
        const tagH = rowH - 2;
        drawPixelBox(ctx, tagX, ry + 1, tagW, tagH, sDef.accent, sDef.color);
        this.queueHdText(35, sDef.shortName, tagX + tagW / 2, ry + 1 + tagH / 2, {
          size: 11,
          minCssSize: 13,
          maxLogicalHeight: tagH,
          maxWidth: tagW - 4,
          color: PALETTE.zxWhite,
          outlineColor: '#0A0D1A',
          outlineWidth: 2.0,
          align: 'center',
          baseline: 'middle',
        });
      }

      if (req.fulfilled) {
        this.queueHdText(35, '✓', slot.x + slot.w - 8, ry + rowH / 2, {
          size: 11,
          minCssSize: 13,
          maxLogicalHeight: rowH - 2,
          color: PALETTE.neonGreen,
          align: 'center',
          baseline: 'middle',
        });
      }
    }

    // Bottom Patience & Serve Footer
    this.drawPatienceAndServeFooter(
      ctx,
      slot.x + 4,
      slot.y + slot.h - 13,
      slot.w - 8,
      patienceRatio,
      urgentBlink,
      anyReady,
      allReady,
    );
  }

  private drawPatienceAndServeFooter(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    patienceRatio: number,
    urgentBlink: boolean,
    anyReady: boolean,
    allReady: boolean,
  ): void {
    if (anyReady) {
      const pulse = Math.floor(this.time * 8) % 2 === 0;
      const bg = allReady
        ? pulse
          ? PALETTE.zxYellow
          : PALETTE.neonGold
        : pulse
          ? PALETTE.neonGreen
          : '#26A856';
      drawPixelBox(ctx, x, y - 2, w, 12, bg, PALETTE.zxWhite);
      this.queueHdText(36, allReady ? '★ 点击出餐!' : '✓ 点出餐!', x + w / 2, y + 4, {
        size: 7.5,
        minCssSize: 12.5,
        maxLogicalHeight: 11,
        maxWidth: w - 6,
        color: '#0D1326',
        outlineColor: false,
        align: 'center',
        baseline: 'middle',
      });
      return;
    }

    // Patience progress bar
    ctx.fillStyle = PALETTE.uiBg;
    ctx.fillRect(x, y + 1, w, 7);
    ctx.fillStyle = PALETTE.uiBorder;
    ctx.fillRect(x, y + 1, w, 1);
    const fillW = Math.max(0, Math.round((w - 2) * patienceRatio));
    const barCol =
      patienceRatio > 0.52
        ? PALETTE.patienceGreen
        : patienceRatio > 0.26
          ? PALETTE.patienceAmber
          : urgentBlink
            ? PALETTE.zxWhite
            : PALETTE.patienceRed;
    if (fillW > 0) {
      ctx.fillStyle = barCol;
      ctx.fillRect(x + 1, y + 2, fillW, 5);
    }
  }

  // ==========================================================================
  // 6. STAINLESS-STEEL COUNTER WORKSPACE (All 4 Zones)
  // ==========================================================================

  private drawCounterWorkspace(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    zones: StallZoneBoxes,
    snapshot: HudSnapshot,
  ): void {
    const { width, height, counterY } = layout;

    ctx.fillStyle = PALETTE.steelDeep;
    ctx.fillRect(0, counterY, width, height - counterY);
    ctx.fillStyle = PALETTE.steelDark;
    ctx.fillRect(0, counterY + 7, width, height - counterY - 7);

    ctx.fillStyle = PALETTE.steelBright;
    ctx.fillRect(0, counterY, width, 2);
    ctx.fillStyle = PALETTE.steelLight;
    ctx.fillRect(0, counterY + 2, width, 3);
    ctx.fillStyle = PALETTE.steelMid;
    ctx.fillRect(0, counterY + 5, width, 2);

    ctx.fillStyle = rgba(PALETTE.bulbGlow, 0.26);
    ctx.fillRect(28, counterY, width - 56, 2);

    this.drawZoneFrame(ctx, zones.prepZone, '备料裹粉');
    this.drawZoneFrame(ctx, zones.fryerZone, '滚油炸锅');
    this.drawZoneFrame(ctx, zones.platingZone, '切配撒料台');
    this.drawZoneFrame(ctx, zones.sidesZone, '烤肠·冰饮');

    this.drawPrepZone(ctx, zones, snapshot);
    this.drawFryerZone(ctx, layout, zones, snapshot);
    this.drawPlatingZone(ctx, layout, zones, snapshot);
    this.drawSidesZone(ctx, zones, snapshot);

    // Smart Conveyor Belt linking Prep -> Fryers (`smart_conveyor >= 1`)
    const conveyorLv = snapshot.upgrades.smart_conveyor ?? 0;
    if (conveyorLv >= 1) {
      const animPhase = (snapshot.conveyorAnimPhase ?? 0) + this.time * 0.4;
      const turbo = conveyorLv >= 2;
      const cx = layout.orientation === 'landscape' ? 74 : 88;
      const cy = layout.orientation === 'landscape' ? 199 : 336;
      const cw = layout.orientation === 'landscape' ? 60 : 142;
      const ch = 9;
      drawConveyorBeltSprite(ctx, cx, cy, cw, ch, animPhase, turbo);
    }
  }

  /**
   * Build 连锁触发栏 (`chainBar`) + Boss 3 Sealed Card Talisman 「封」 + Live Multiplier Pills + Smart Space Cue
   */
  private renderChainBar(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    zones: StallZoneBoxes,
    snapshot: HudSnapshot,
  ): void {
    const bar = zones.chainBar;
    const isPortrait = layout.orientation === 'portrait';
    const isUlt = Boolean(snapshot.spectacle?.active || (snapshot.ultActiveTimer ?? 0) > 0);

    // Sleek recessed metallic arcade rail frame
    drawPixelBox(
      ctx,
      bar.x,
      bar.y,
      bar.w,
      bar.h,
      rgba('#0B1124', 0.96),
      isUlt ? PALETTE.ultGold : PALETTE.steelMid,
      isUlt ? PALETTE.zxYellowLight : PALETTE.steelDark,
    );

    const chain = snapshot.chain;
    const barCards = chain?.barCards ?? [];
    const visibleCards = barCards.slice(0, 6);

    let cardsEndX = bar.x + 4;

    if (visibleCards.length === 0) {
      const emptyW = isPortrait ? 120 : 170;
      this.queueHdText(
        42,
        isPortrait ? '⚡ Build 连锁栏' : '⚡ Build 连锁触发栏 · 选卡激活',
        bar.x + 6,
        bar.y + bar.h / 2,
        {
          size: isPortrait ? 8.5 : 7,
          minCssSize: 10.5,
          maxLogicalHeight: bar.h - 3,
          maxWidth: emptyW,
          color: '#6E82B5',
          baseline: 'middle',
        },
      );
      cardsEndX = bar.x + emptyW + 4;
    } else {
      for (let i = 0; i < visibleCards.length; i++) {
        const entry = visibleCards[i];
        const def = ROGUE_CARD_MAP[entry.id];
        if (!def) continue;

        const baseTile = getChainCardTileRect(bar, i, layout.orientation);
        const isSealed = Boolean(entry.sealed);
        const isGold = entry.level >= 3;
        const isGlowing = !isSealed && (entry.glowTimer ?? 0) > 0;
        const glowPulse = isGlowing && Math.floor(this.time * 16) % 2 === 0;
        const colors = getArchetypeColors(def.archetype);

        // Expand by 1px on active chain trigger for juicy tactile scale pop!
        const tx = isGlowing ? baseTile.x - 1 : baseTile.x;
        const ty = isGlowing ? baseTile.y - 1 : baseTile.y;
        const tw = isGlowing ? baseTile.w + 2 : baseTile.w;
        const th = isGlowing ? baseTile.h + 2 : baseTile.h;

        if (isGlowing) {
          ctx.fillStyle = rgba(glowPulse ? PALETTE.zxYellow : PALETTE.neonCyan, 0.34);
          ctx.fillRect(tx - 1, ty - 1, tw + 2, th + 2);
        }

        drawPixelBox(
          ctx,
          tx,
          ty,
          tw,
          th,
          isSealed
            ? '#2B080D'
            : isGlowing
              ? glowPulse
                ? '#5C3B08'
                : '#133C4D'
              : isGold
                ? PALETTE.goldCardFill
                : colors.bg,
          isSealed
            ? PALETTE.talismanRed
            : isGlowing
              ? glowPulse
                ? PALETTE.zxYellowLight
                : PALETTE.neonCyan
              : isGold
                ? PALETTE.goldCardBorder
                : colors.border,
          !isSealed && (isGold || isGlowing) ? PALETTE.zxYellowLight : undefined,
        );

        const stars = entry.level >= 3 ? '★★★' : entry.level === 2 ? '★★' : '★';
        const label = `${def.icon}${stars}`;
        this.queueHdText(42, label, tx + tw / 2, ty + th / 2, {
          size: isPortrait ? 8.5 : 7,
          minCssSize: 10.5,
          maxLogicalHeight: th - 2,
          maxWidth: tw - 3,
          color: isSealed ? '#6E3842' : isGold || isGlowing ? PALETTE.zxYellowLight : colors.accent,
          outlineColor: '#070914',
          outlineWidth: 1.8,
          align: 'center',
          baseline: 'middle',
          alpha: isSealed ? 0.5 : 1,
        });

        // Boss 3 Rule Rewrite: Diagonal bright crimson paper talisman (`#D91E2A` / `#FFE44D`) + bold HD 「封」 (`z = 46`)!
        if (isSealed) {
          drawSealedTalismanSprite(ctx, tx, ty, tw, th, this.time);
          const sealPulse = Math.floor(this.time * 8) % 2 === 0;
          const sealW = Math.min(tw - 1, 18);
          const sealH = Math.min(th + 2, 15);
          const sealX = tx + (tw - sealW) / 2;
          const sealY = ty + (th - sealH) / 2;
          this.queueHdDraw(46, (hdCtx, metrics) => {
            // Diagonal bright crimson ribbon bar on Layer 2 for crisp legibility over dimmed icon
            const rx = Math.round((tx + metrics.shakeX) * metrics.scaleX);
            const ry = Math.round((ty + metrics.shakeY) * metrics.scaleY);
            const rw = Math.round(tw * metrics.scaleX);
            const rh = Math.round(th * metrics.scaleY);
            hdCtx.save();
            hdCtx.beginPath();
            hdCtx.moveTo(rx + 1, ry + 1);
            hdCtx.lineTo(rx + Math.max(7, rw * 0.3), ry + 1);
            hdCtx.lineTo(rx + rw - 1, ry + rh - 1);
            hdCtx.lineTo(rx + Math.min(rw - 7, rw * 0.7), ry + rh - 1);
            hdCtx.closePath();
            hdCtx.fillStyle = '#D91E2A';
            hdCtx.fill();
            hdCtx.strokeStyle = sealPulse ? '#FFE44D' : '#F2C529';
            hdCtx.lineWidth = Math.max(1.2, 1.3 * metrics.dpr);
            hdCtx.stroke();
            hdCtx.restore();

            drawHdBox(
              hdCtx,
              sealX,
              sealY,
              sealW,
              sealH,
              metrics,
              '#D91E2A',
              sealPulse ? '#FFE44D' : '#F2C529',
              '#FFE44D',
              1.3,
            );
            drawHdText(hdCtx, '封', tx + tw / 2, ty + th / 2, metrics, {
              size: isPortrait ? 10 : 9,
              minCssSize: 12.5,
              maxLogicalHeight: sealH - 1,
              maxWidth: sealW - 2,
              color: '#FFE44D',
              outlineColor: '#3B0408',
              outlineWidth: 2.4,
              align: 'center',
              baseline: 'middle',
            });
          });
        }

        cardsEndX = baseTile.x + baseTile.w + 3;
      }
    }

    // Far-right inside chainBar: Active One-Night Tactical Badges (`🧊防焦` / `🛍️飞袋` / `🧧1.5×`)
    const activeTacticals = (snapshot.activeTacticals ?? []).filter(
      (id) => id !== 'emergency_soda',
    );
    let rightLimitX = bar.x + bar.w - 3;

    for (let i = activeTacticals.length - 1; i >= 0; i--) {
      const tid = activeTacticals[i];
      const badge = TACTICAL_BADGES[tid];
      if (!badge) continue;
      const pillW = isPortrait ? 18 : 38;
      const pillX = rightLimitX - pillW;
      if (pillX < cardsEndX + 4) break;
      const pillY = bar.y + 1;
      const pillH = bar.h - 2;
      drawPixelBox(ctx, pillX, pillY, pillW, pillH, badge.bg, badge.border);
      this.queueHdText(42, isPortrait ? badge.compact : badge.short, pillX + pillW / 2, pillY + pillH / 2, {
        size: isPortrait ? 8.5 : 6.8,
        minCssSize: 10.5,
        maxLogicalHeight: pillH - 2,
        maxWidth: pillW - 3,
        color: badge.text,
        outlineColor: '#070A17',
        outlineWidth: 1.7,
        align: 'center',
        baseline: 'middle',
      });
      rightLimitX = pillX - 2;
    }

    // Middle-right: Compact Live Multiplier & Squad Pills (🔥×2.2, 🌭3, 🧋2, 🌶4, 👑鸽王)
    const pills: Array<{ text: string; bg: string; border: string; color: string; w: number }> = [];
    const oilMult = chain?.oilChainMult ?? 1;
    if (oilMult > 1.01) {
      pills.push({
        text: `🔥×${formatFactor(oilMult)}`,
        bg: '#4F1A08',
        border: PALETTE.ultGold,
        color: PALETTE.zxYellowLight,
        w: isPortrait ? 34 : 38,
      });
    }
    const smokeStacks = chain?.smokeStacks ?? 0;
    if (smokeStacks > 0) {
      pills.push({
        text: `🌭${smokeStacks}`,
        bg: '#451812',
        border: PALETTE.sausageLight,
        color: '#FFD7C4',
        w: isPortrait ? 24 : 28,
      });
    }
    const freshStacks = chain?.freshStacks ?? 0;
    if (freshStacks > 0) {
      pills.push({
        text: `🧋${freshStacks}`,
        bg: '#0E3342',
        border: PALETTE.neonCyan,
        color: PALETTE.iceLight,
        w: isPortrait ? 24 : 28,
      });
    }
    const hookedTotal = chain?.totalHookedOnField ?? 0;
    if (hookedTotal > 0) {
      pills.push({
        text: `🌶${hookedTotal}`,
        bg: '#4A0E26',
        border: PALETTE.chainSpice,
        color: '#FFB8D0',
        w: isPortrait ? 24 : 28,
      });
    }
    const squad = snapshot.pigeonSquad;
    if (squad?.kingEvolved) {
      pills.push({
        text: isPortrait ? '👑王' : '👑鸽王',
        bg: '#4F3005',
        border: PALETTE.ultGold,
        color: PALETTE.zxYellowLight,
        w: isPortrait ? 28 : 38,
      });
    } else if ((squad?.workers ?? 0) > 0) {
      pills.push({
        text: `🕊${squad.workers}`,
        bg: '#162D3B',
        border: PALETTE.pigeonNeckTeal,
        color: PALETTE.zxWhite,
        w: isPortrait ? 24 : 28,
      });
    }

    let cursorX = cardsEndX + 2;
    for (const pill of pills) {
      if (cursorX + pill.w > rightLimitX) break;
      const py = bar.y + 1;
      const ph = bar.h - 2;
      drawPixelBox(ctx, cursorX, py, pill.w, ph, pill.bg, pill.border);
      this.queueHdText(42, pill.text, cursorX + pill.w / 2, py + ph / 2, {
        size: isPortrait ? 8.5 : 7,
        minCssSize: 10.5,
        maxLogicalHeight: ph - 2,
        maxWidth: pill.w - 3,
        color: pill.color,
        outlineColor: '#070914',
        outlineWidth: 1.8,
        align: 'center',
        baseline: 'middle',
      });
      cursorX += pill.w + 2;
    }

    if (!snapshot.spectacle?.active) {
      this.drawSmartSpaceButton(ctx, zones.smartSpaceButton, snapshot);
    }
  }

  private drawSmartSpaceButton(ctx: CanvasRenderingContext2D, rect: Rect, snapshot: HudSnapshot): void {
    const { x, y, w, h } = rect;
    const portrait = this.orientation === 'portrait';
    const occupied = snapshot.fryers.filter((f) => f.unlocked && f.food !== null);
    const finished = snapshot.shiftReadyToClose;
    const threat = snapshot.rascals.some((r) => r.active && (r.phase === 'incoming' || r.phase === 'mischief')) ||
      (snapshot.pigeon.active && (snapshot.pigeon.phase === 'swooping' || snapshot.pigeon.phase === 'stealing'));
    const perfect = occupied.some((f) => f.quality === 'perfect');
    const late = occupied.some((f) => f.progress > snapshot.fryWindow.perfectEnd);
    const early = occupied.some((f) => f.quality === 'good' && f.progress < snapshot.fryWindow.perfectStart);
    const serve = snapshot.plating.some((item) => item.seasoning === null) ||
      snapshot.customers.some((c) => c && inspectCustomerServability(c, snapshot).anyReady);
    const canDrop = snapshot.fryers.some((f) => f.unlocked && f.food === null);
    let hint = '等金黄再点';
    if (finished) hint = '点上方打烊';
    else if (threat) hint = '点我护摊！';
    else if (perfect) hint = '金脆起锅！';
    else if (late) hint = '马上收锅！';
    else if (early) hint = '快到金黄了';
    else if (serve) hint = '撒料装袋';
    else if (canDrop) {
      const squad = snapshot.pigeonSquad;
      hint = squad.workers > 0 && !squad.working ? '下锅唤醒鸽群' : '点我下锅';
    }

    const hot = !finished && (threat || perfect || late || (serve && !early));
    const fill = finished ? '#18203A' : hot ? '#FFCB20' : '#C91A24';
    const edge = finished ? PALETTE.steelMid : hot ? '#FFF6A0' : '#FFD44B';
    drawPixelBox(ctx, x, y, w, h, fill, edge);
    ctx.fillStyle = hot ? '#C46A0C' : finished ? PALETTE.steelDark : '#801020';
    ctx.fillRect(x + 2, y + h - 5, w - 4, 3);
    ctx.fillStyle = hot ? '#FFE96B' : finished ? PALETTE.steelMid : '#FF6050';
    ctx.fillRect(x + 2, y + 2, w - 4, 2);
    const text = {
      align: 'center' as const, baseline: 'middle' as const,
      minCssSize: 11, maxWidth: w - 8, maxLogicalHeight: h * 0.36,
    };
    this.queueHdText(42, finished ? '本夜清场' : '一键出餐', x + w / 2, y + h * 0.35, {
      ...text, size: portrait ? 16 : 11, color: hot ? '#56170B' : PALETTE.zxWhite,
    });
    this.queueHdText(42, portrait || finished ? hint : hint + ' [Space]', x + w / 2, y + h * 0.72, {
      ...text, size: portrait ? 11 : 8, color: hot ? '#7D2400' : PALETTE.zxYellowLight,
    });
  }

  private drawZoneFrame(ctx: CanvasRenderingContext2D, rect: Rect, title: string): void {
    drawPixelBox(
      ctx,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      PALETTE.uiBg,
      PALETTE.steelMid,
      PALETTE.steelLight,
      PALETTE.steelDeep,
    );
    ctx.fillStyle = PALETTE.steelDeep;
    ctx.fillRect(rect.x + 2, rect.y + 1, rect.w - 4, 12);
    this.queueHdText(30, title, rect.x + 6, rect.y + 7, {
      size: 7.5,
      minCssSize: 13,
      maxLogicalHeight: 12.5,
      maxWidth: rect.w - 60,
      color: PALETTE.steelBright,
      baseline: 'middle',
    });
  }

  // --- ZONE 1: 备料裹粉区 ---
  private drawPrepZone(
    ctx: CanvasRenderingContext2D,
    zones: StallZoneBoxes,
    snapshot: HudSnapshot,
  ): void {
    const isPortrait = this.orientation === 'portrait';
    const hasExtraFried = (snapshot.upgrades.unlock_drumstick_nuggets ?? 0) >= 1;
    const rascalOnFlour = getSnapshotRascals(snapshot).some(
      (r) =>
        r.active &&
        r.targetStation === 'flour' &&
        (r.phase === 'incoming' || r.phase === 'mischief'),
    );

    // Flour Bowl (`refill_flour`)
    const fr = zones.flourRect;
    const ratio = snapshot.maxFlourStock > 0 ? snapshot.flourStock / snapshot.maxFlourStock : 0;
    const lowFlour = snapshot.flourStock <= 1;
    const lowPulse = lowFlour ? 0.5 + 0.5 * Math.sin(this.time * 10) : 0;

    drawPixelBox(
      ctx,
      fr.x,
      fr.y,
      fr.w,
      fr.h,
      lowFlour && Math.floor(this.time * 6) % 2 === 0 ? '#4D1820' : PALETTE.uiPanel,
      lowFlour ? PALETTE.zxYellow : PALETTE.steelLight,
      PALETTE.uiCardHover,
    );

    if (isPortrait) {
      drawFlourBowl(ctx, fr.x + fr.w / 2, fr.y + 26, ratio, lowPulse);
      if (!rascalOnFlour) {
        this.queueHdText(30, '裹粉', fr.x + fr.w / 2, fr.y + 50, {
          size: 10.5,
          minCssSize: 13,
          maxLogicalHeight: 13,
          maxWidth: fr.w - 6,
          color: PALETTE.uiMuted,
          align: 'center',
          baseline: 'middle',
        });
        this.queueHdText(
          30,
          lowFlour ? '点补粉!' : `${snapshot.flourStock}/${snapshot.maxFlourStock}`,
          fr.x + fr.w / 2,
          fr.y + 67,
          {
            size: 11,
            minCssSize: 13.5,
            maxLogicalHeight: 14,
            maxWidth: fr.w - 6,
            color: lowFlour ? PALETTE.zxYellow : PALETTE.zxWhite,
            align: 'center',
            baseline: 'middle',
          },
        );
      }
    } else {
      drawFlourBowl(ctx, fr.x + 21, fr.y + 18, ratio, lowPulse);
      if (!rascalOnFlour) {
        this.queueHdText(
          30,
          `裹粉 ${snapshot.flourStock}/${snapshot.maxFlourStock}`,
          fr.x + 39,
          fr.y + 11,
          {
            size: 8,
            minCssSize: 13,
            maxLogicalHeight: 12.5,
            maxWidth: fr.w - 43,
            color: lowFlour ? PALETTE.zxYellow : PALETTE.uiText,
            baseline: 'middle',
          },
        );
        this.queueHdText(30, lowFlour ? '★点此补粉!' : '点补满 [F]', fr.x + 39, fr.y + 25.5, {
          size: 7,
          minCssSize: 11.5,
          maxLogicalHeight: 11,
          maxWidth: fr.w - 43,
          color: lowFlour ? PALETTE.zxRedLight : PALETTE.uiMuted,
          baseline: 'middle',
        });
      }
    }

    // Raw Fried Prep Trays (`prep_cutlet` turns into Smart Prep once drumstick/nuggets unlocked!)
    const hasFreeFryer = snapshot.fryers.some((f) => f.unlocked && f.food === null);
    const hasFlour = snapshot.flourStock > 0;

    this.drawRawFoodButton(
      ctx,
      zones.rawCutletRect,
      'cutlet',
      hasFlour,
      hasFreeFryer,
      isPortrait && hasExtraFried,
      hasExtraFried,
    );
    if (hasExtraFried) {
      this.drawRawFoodButton(
        ctx,
        zones.rawDrumstickRect,
        'drumstick',
        hasFlour,
        hasFreeFryer,
        isPortrait,
        false,
      );
      this.drawRawFoodButton(
        ctx,
        zones.rawNuggetsRect,
        'nuggets',
        hasFlour,
        hasFreeFryer,
        isPortrait,
        false,
      );
    } else {
      const lr = zones.rawLockedRect;
      drawPixelBox(ctx, lr.x, lr.y, lr.w, lr.h, '#0E1429', '#273459');
      this.queueHdText(30, '鸡腿 / 鸡块', lr.x + lr.w / 2, lr.y + lr.h * 0.34, {
        size: 7.5,
        minCssSize: 12,
        maxLogicalHeight: 11,
        maxWidth: lr.w - 8,
        color: '#6C80B3',
        align: 'center',
        baseline: 'middle',
      });
      this.queueHdText(30, '商店解锁', lr.x + lr.w / 2, lr.y + lr.h * 0.7, {
        size: 7,
        minCssSize: 11,
        maxLogicalHeight: 10,
        maxWidth: lr.w - 8,
        color: '#526594',
        align: 'center',
        baseline: 'middle',
      });
    }
  }

  private drawRawFoodButton(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    food: 'cutlet' | 'drumstick' | 'nuggets',
    hasFlour: boolean,
    hasFreeFryer: boolean,
    compactSingleRow: boolean,
    isSmartPrep = false,
  ): void {
    const def = FOODS[food];
    const canDrop = hasFlour && hasFreeFryer;
    const titleLabel = isSmartPrep ? '⚡智能下锅' : def.shortName;
    const statusLabel = canDrop
      ? compactSingleRow
        ? isSmartPrep
          ? '智能'
          : '下锅'
        : isSmartPrep
          ? '按需下锅 [Q]'
          : `下锅 [${def.hotkey}]`
      : !hasFlour
        ? compactSingleRow
          ? '缺粉!'
          : '缺粉!先补粉'
        : compactSingleRow
          ? '油锅满'
          : '油锅已满';
    const statusColor = canDrop
      ? isSmartPrep
        ? PALETTE.neonCyan
        : PALETTE.zxYellow
      : !hasFlour
        ? PALETTE.zxRedLight
        : '#889AC4';

    drawPixelBox(
      ctx,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      canDrop ? (isSmartPrep ? '#1C2E54' : PALETTE.uiCard) : '#11172B',
      canDrop
        ? isSmartPrep
          ? PALETTE.neonCyan
          : PALETTE.zxYellowDark
        : !hasFlour
          ? '#6E2630'
          : '#2B3759',
      canDrop ? PALETTE.uiCardHover : undefined,
    );

    const iconX = rect.x + 16;
    const iconY = rect.y + Math.floor(rect.h / 2);
    drawFoodSprite(ctx, food, iconX, iconY, {
      quality: 'raw',
      scale: 1,
    });

    if (compactSingleRow) {
      // Portrait 26px-tall button: single horizontal row gives full 13px+ CSS legibility!
      this.queueHdText(30, titleLabel, rect.x + 29, rect.y + rect.h / 2, {
        size: 11.5,
        minCssSize: 13,
        maxLogicalHeight: 14,
        maxWidth: 50,
        color: canDrop ? (isSmartPrep ? PALETTE.zxYellowLight : PALETTE.uiText) : PALETTE.uiMuted,
        baseline: 'middle',
      });
      this.queueHdText(30, statusLabel, rect.x + rect.w - 5, rect.y + rect.h / 2, {
        size: 10,
        minCssSize: 11.5,
        maxLogicalHeight: 12,
        maxWidth: 32,
        color: statusColor,
        align: 'right',
        baseline: 'middle',
      });
    } else {
      const cy = rect.y + rect.h / 2;
      const offset = rect.h >= 44 ? 9 : 6.5;
      this.queueHdText(30, titleLabel, rect.x + 32, cy - offset, {
        size: 8.5,
        minCssSize: 13.5,
        maxLogicalHeight: 13,
        maxWidth: rect.w - 36,
        color: canDrop ? (isSmartPrep ? PALETTE.zxYellowLight : PALETTE.uiText) : PALETTE.uiMuted,
        baseline: 'middle',
      });
      this.queueHdText(30, statusLabel, rect.x + 32, cy + offset + 0.5, {
        size: 7.2,
        minCssSize: 11.5,
        maxLogicalHeight: 11,
        maxWidth: rect.w - 36,
        color: statusColor,
        baseline: 'middle',
      });
    }
  }

  // --- ZONE 2: 滚油炸锅区 (v5.0 Positive 「🔥 狂热升温槽」 + 「⚡超频爆金」 Golden Rim Sparks) ---
  private drawFryerZone(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    zones: StallZoneBoxes,
    snapshot: HudSnapshot,
  ): void {
    const isPortrait = layout.orientation === 'portrait';
    const thermoLv = snapshot.upgrades.thermo_basket ?? 0;
    const autoArmLv = snapshot.upgrades.auto_fryer_arm ?? 0;
    const hasPhoenix = (snapshot.cards?.blaze_phoenix_oil ?? 0) >= 1;
    const antiBurnActive = Boolean(snapshot.activeTacticals?.includes('anti_burn_gel'));
    const frenzyHeat = Math.max(0, Math.min(100, snapshot.frenzyHeat ?? 0));
    const overclockTimer = Math.max(0, snapshot.overclockTimer ?? 0);
    const overclockActive = overclockTimer > 0;
    const rascals = getSnapshotRascals(snapshot);
    const goldPulse = Math.floor(this.time * 12) % 2 === 0;

    // Digital LED Temperature Readout (thermo_basket lv 1+) — climbs excitedly in Overclock!
    if (thermoLv >= 1) {
      const ledW = 50;
      const ledX = zones.fryerZone.x + zones.fryerZone.w - ledW - 4;
      const ledY = zones.fryerZone.y + 1;
      ctx.fillStyle = overclockActive ? '#382004' : '#140808';
      ctx.fillRect(ledX, ledY, ledW, 11);
      ctx.fillStyle = overclockActive ? PALETTE.frenzyGold : '#591616';
      ctx.fillRect(ledX, ledY, ledW, 1);
      const temp =
        (overclockActive ? 248 : Math.round(180 + frenzyHeat * 0.55)) + (Math.floor(this.time * 2) % 2);
      this.queueHdText(31, `${temp}°C`, ledX + ledW / 2, ledY + 5.5, {
        size: 7.5,
        minCssSize: 11,
        maxLogicalHeight: 10,
        maxWidth: ledW - 4,
        color: overclockActive
          ? PALETTE.frenzyGold
          : antiBurnActive
            ? PALETTE.neonCyan
            : '#FF6B3D',
        outlineColor: overclockActive ? '#3D1A02' : antiBurnActive ? '#072436' : '#3B0000',
        align: 'center',
        baseline: 'middle',
        mono: true,
      });
    }

    // 1. Sleek Full-Width Positive 「🔥 狂热升温槽」 (`zones.frenzyGaugeRect`) — auto-ignites at 100%!
    const fg = zones.frenzyGaugeRect;
    const isHot = frenzyHeat >= 65 || overclockActive;
    if (overclockActive) {
      ctx.fillStyle = rgba(goldPulse ? PALETTE.frenzyHotWhite : PALETTE.frenzyGold, 0.32);
      ctx.fillRect(fg.x - 1, fg.y - 1, fg.w + 2, fg.h + 2);
    }

    const fgBg = overclockActive
      ? goldPulse
        ? '#5E3405'
        : '#422004'
      : '#12172B';
    const fgBorder = overclockActive
      ? goldPulse
        ? PALETTE.zxWhite
        : PALETTE.frenzyGold
      : isHot
        ? PALETTE.frenzyGold
        : PALETTE.frenzyOrange;
    drawPixelBox(
      ctx,
      fg.x,
      fg.y,
      fg.w,
      fg.h,
      fgBg,
      fgBorder,
      overclockActive ? PALETTE.zxWhite : PALETTE.frenzyGold,
    );

    // Warm orange -> blazing gold segmented frenzy bar along bottom half!
    const segCount = isPortrait ? 18 : 14;
    const segGap = 2;
    const segAreaX = fg.x + 4;
    const segAreaW = fg.w - 8;
    const segW = Math.max(4, Math.floor((segAreaW - (segCount - 1) * segGap) / segCount));
    const segY = fg.y + fg.h - 6;
    const segH = 4;
    const fillRatio = overclockActive ? Math.max(0.08, Math.min(1, overclockTimer / 8)) : frenzyHeat / 100;
    const filledSegs = Math.ceil(fillRatio * segCount);
    const sweepIdx = Math.floor(this.time * 16) % segCount;

    for (let s = 0; s < segCount; s++) {
      const sx = segAreaX + s * (segW + segGap);
      if (s < filledSegs) {
        const frac = s / Math.max(1, segCount - 1);
        const isSweep = s === sweepIdx && (overclockActive || frenzyHeat >= 35);
        const segCol = overclockActive
          ? isSweep || goldPulse
            ? PALETTE.zxWhite
            : PALETTE.frenzyGold
          : isSweep
            ? PALETTE.frenzyHotWhite
            : lerpColor(PALETTE.frenzyOrange, PALETTE.frenzyGold, frac);
        ctx.fillStyle = segCol;
      } else {
        ctx.fillStyle = '#1D223B';
      }
      ctx.fillRect(sx, segY, segW, segH);
    }

    // Animated golden corner sparks on gauge during Overclock!
    if (overclockActive) {
      const sparkX = fg.x + 4 + Math.floor((this.time * 95) % Math.max(10, fg.w - 10));
      ctx.fillStyle = PALETTE.zxWhite;
      ctx.fillRect(sparkX, fg.y, 4, 2);
      ctx.fillRect(fg.x + fg.w - 6, fg.y + (goldPulse ? 2 : 5), 2, 2);
    }

    const frenzyLabel = overclockActive
      ? isPortrait
        ? `⚡超频爆金 ${overclockTimer.toFixed(1)}s · 炸速&收益狂飙!`
        : `⚡超频爆金 ${overclockTimer.toFixed(1)}s`
      : isPortrait
        ? `🔥 狂热升温槽 ${Math.round(frenzyHeat)}% · 满100%自动超频爆金!`
        : `🔥 狂热升温槽 ${Math.round(frenzyHeat)}%`;

    this.queueHdText(31, frenzyLabel, fg.x + fg.w / 2, fg.y + 7.5, {
      size: isPortrait ? 9.8 : 7.6,
      minCssSize: 12,
      maxLogicalHeight: 11,
      maxWidth: fg.w - 8,
      color: overclockActive
        ? goldPulse
          ? PALETTE.zxWhite
          : PALETTE.frenzyGold
        : isHot
          ? PALETTE.frenzyHotWhite
          : PALETTE.frenzyGold,
      outlineColor: overclockActive ? '#361402' : '#090C1C',
      outlineWidth: 2.2,
      align: 'center',
      baseline: 'middle',
    });

    // 2. Individual Oil Vats (glowing golden rim & sparks during ⚡超频爆金!)
    for (let i = 0; i < layout.fryerRects.length; i++) {
      const rect = layout.fryerRects[i];
      const slot = snapshot.fryers[i];
      if (!slot || !slot.unlocked) {
        this.drawLockedFryerSlot(ctx, rect, i);
      } else {
        const rascalHere = rascals.some(
          (r) =>
            r.active &&
            r.targetStation === 'fryer' &&
            r.targetFryerIndex === i &&
            (r.phase === 'incoming' || r.phase === 'mischief'),
        );
        const armDipPhase =
          autoArmLv >= 1 &&
          (snapshot.autoArmAnimTimer ?? 0) > 0 &&
          snapshot.autoArmTargetFryer === i
            ? Math.max(0, Math.min(1, 1 - (snapshot.autoArmAnimTimer ?? 0) / 0.45))
            : 0;
        this.drawActiveFryerSlot(
          ctx,
          rect,
          slot,
          i,
          thermoLv,
          snapshot.powerDim > 0,
          hasPhoenix,
          snapshot.fryWindow,
          rascalHere,
          autoArmLv,
          armDipPhase,
          antiBurnActive,
          overclockActive,
        );
      }
    }
  }

  private drawLockedFryerSlot(ctx: CanvasRenderingContext2D, rect: Rect, index: number): void {
    drawPixelBox(ctx, rect.x, rect.y, rect.w, rect.h, '#12182C', '#2A3657');
    ctx.fillStyle = '#2B3A61';
    for (let dx = rect.x + 6; dx < rect.x + rect.w - 6; dx += 6) {
      ctx.fillRect(dx, rect.y + 8, 3, 1);
      ctx.fillRect(dx, rect.y + rect.h - 9, 3, 1);
    }
    this.queueHdText(30, `${index + 1}号锅`, rect.x + rect.w / 2, rect.y + rect.h * 0.4, {
      size: 8.5,
      minCssSize: 13,
      maxLogicalHeight: 13,
      maxWidth: rect.w - 8,
      color: '#6C80B3',
      align: 'center',
      baseline: 'middle',
    });
    this.queueHdText(30, '商店解锁', rect.x + rect.w / 2, rect.y + rect.h * 0.6, {
      size: 7.5,
      minCssSize: 11.5,
      maxLogicalHeight: 11,
      maxWidth: rect.w - 8,
      color: '#526594',
      align: 'center',
      baseline: 'middle',
    });
  }

  private drawActiveFryerSlot(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    slot: FryerSlot,
    index: number,
    thermoLv: number,
    powerDim: boolean,
    hasPhoenix: boolean,
    fryWindow: FryWindow,
    rascalHere: boolean,
    autoArmLv: number,
    armDipPhase: number,
    antiBurnActive: boolean,
    overclockActive: boolean,
  ): void {
    const isPerfect = slot.food !== null && slot.quality === 'perfect';
    const isGood = slot.food !== null && slot.quality === 'good';
    const isBurnt = slot.food !== null && slot.quality === 'burnt';
    const isOver = slot.food !== null && slot.quality === 'overcooked';
    const hasChainFlash = Boolean(slot.chainFlash && slot.chainFlash > 0);
    const pulse = Math.floor(this.time * 10) % 2 === 0;

    // Radiant golden aura around fryer vat during ⚡超频爆金!
    if (overclockActive) {
      ctx.fillStyle = rgba(pulse ? PALETTE.frenzyHotWhite : PALETTE.frenzyGold, pulse ? 0.34 : 0.2);
      ctx.fillRect(rect.x - 1, rect.y - 1, rect.w + 2, rect.h + 2);
    }

    const frameBorder = overclockActive
      ? pulse
        ? PALETTE.zxWhite
        : PALETTE.frenzyGold
      : hasChainFlash
        ? pulse
          ? PALETTE.zxWhite
          : PALETTE.chainBlaze
        : isPerfect
          ? pulse
            ? PALETTE.zxWhite
            : PALETTE.zxYellow
          : isBurnt
            ? hasPhoenix
              ? pulse
                ? PALETTE.phoenixGold
                : PALETTE.phoenixOrange
              : pulse
                ? PALETTE.zxRedLight
                : '#591212'
            : isGood
              ? PALETTE.neonGold
              : thermoLv >= 1
                ? PALETTE.zxYellowDark
                : PALETTE.steelLight;

    drawPixelBox(
      ctx,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      overclockActive ? '#2E1B07' : hasChainFlash ? '#361B0A' : PALETTE.uiPanel,
      frameBorder,
      overclockActive || thermoLv >= 1 || hasChainFlash
        ? PALETTE.zxYellowLight
        : PALETTE.steelMid,
    );

    const fryerKeys = ['A', 'S', 'D'] as const;
    const fKey = fryerKeys[index] ?? String(index + 1);
    const statusText = !slot.food
      ? overclockActive
        ? `⚡超频[${fKey}]`
        : `空锅[${fKey}]`
      : isPerfect
        ? '★金脆!'
        : isGood
          ? '可起锅'
          : isBurnt
            ? hasPhoenix
              ? '🔥涅槃!'
              : '糊了!'
            : isOver
              ? '快糊!'
              : overclockActive
                ? '⚡疾炸中'
                : '猛炸中';
    const statusCol = !slot.food
      ? overclockActive
        ? PALETTE.frenzyGold
        : PALETTE.uiMuted
      : isPerfect
        ? PALETTE.zxYellow
        : isGood
          ? PALETTE.neonGreen
          : isBurnt
            ? hasPhoenix
              ? PALETTE.phoenixGold
              : PALETTE.zxRedLight
            : isOver
              ? PALETTE.patienceAmber
              : overclockActive
                ? PALETTE.frenzyHotWhite
                : PALETTE.neonCyan;

    this.queueHdText(30, statusText, rect.x + rect.w / 2, rect.y + 8, {
      size: 7.5,
      minCssSize: 12.5,
      maxLogicalHeight: 11,
      maxWidth: rect.w - 6,
      color: statusCol,
      align: 'center',
      baseline: 'middle',
    });

    // Golden Crisp Timing Bar
    const barX = rect.x + 4;
    const barY = rect.y + 15;
    const barW = rect.w - 8;
    const barH = rect.h <= 92 ? 9 : 10;
    this.drawCrispTimingBar(
      ctx,
      barX,
      barY,
      barW,
      barH,
      slot,
      fryWindow,
      antiBurnActive,
    );

    // Sizzling Stainless Oil Vat
    const vatX = rect.x + 4;
    const vatY = barY + barH + 4;
    const vatW = rect.w - 8;
    const vatH = Math.max(24, rect.h - (vatY - rect.y) - 16);

    if (powerDim || hasChainFlash || overclockActive) {
      ctx.fillStyle = rgba(
        overclockActive ? PALETTE.frenzyGold : hasChainFlash ? PALETTE.ultGold : PALETTE.oilBright,
        overclockActive ? (pulse ? 0.34 : 0.2) : hasChainFlash ? 0.28 : 0.16,
      );
      ctx.fillRect(vatX - 2, vatY - 2, vatW + 4, vatH + 4);
    }

    const basketRim = overclockActive
      ? pulse
        ? PALETTE.zxWhite
        : PALETTE.frenzyGold
      : thermoLv >= 1
        ? PALETTE.zxYellow
        : PALETTE.steelBright;
    drawPixelBox(ctx, vatX, vatY, vatW, vatH, PALETTE.oilDeep, basketRim, PALETTE.oilMid);

    // Dancing golden sparks along the fryer rim during Overclock!
    if (overclockActive) {
      const sparkStep = Math.floor(this.time * 16 + index * 5) % 4;
      ctx.fillStyle = sparkStep % 2 === 0 ? PALETTE.zxWhite : PALETTE.frenzyGold;
      ctx.fillRect(vatX + 2 + sparkStep * Math.floor((vatW - 8) / 4), vatY - 1, 3, 2);
      ctx.fillRect(vatX + vatW - 5 - sparkStep * Math.floor((vatW - 8) / 4), vatY + vatH - 1, 3, 2);
    }

    const oilCol = isBurnt
      ? hasPhoenix
        ? '#7A270B'
        : '#5E2E14'
      : overclockActive
        ? '#FFD93B'
        : slot.food
          ? PALETTE.oilBright
          : PALETTE.oilMid;
    ctx.fillStyle = oilCol;
    ctx.fillRect(vatX + 2, vatY + 2, vatW - 4, vatH - 4);
    ctx.fillStyle = overclockActive ? PALETTE.frenzyOrange : PALETTE.oilMid;
    ctx.fillRect(vatX + 2, vatY + vatH - 7, vatW - 4, 5);

    // Animated sizzling golden oil bubbles
    const bubbleCount = overclockActive ? 9 : slot.food ? 7 : 3;
    for (let b = 0; b < bubbleCount; b++) {
      const seed = b * 17 + index * 31;
      const bx =
        vatX +
        4 +
        ((seed * 13 + Math.floor(this.time * (slot.food || overclockActive ? 20 : 6))) %
          Math.max(4, vatW - 10));
      const by =
        vatY +
        4 +
        ((seed * 7 + Math.floor(this.time * (slot.food || overclockActive ? 26 : 9) + b * 5)) %
          Math.max(4, vatH - 10));
      ctx.fillStyle = b % 2 === 0 ? PALETTE.oilHighlight : PALETTE.zxWhite;
      ctx.fillRect(bx, by, (slot.food || overclockActive) && b % 3 === 0 ? 3 : 2, 2);
    }

    // Glowing power LED indicator on fryer rim
    ctx.fillStyle = overclockActive ? PALETTE.frenzyGold : slot.food ? '#FF3838' : '#731818';
    ctx.fillRect(vatX + vatW - 5, vatY + 2, 3, 2);

    // Frying Food Pixel Sprite inside oil vat!
    if (slot.food) {
      const bounce = slot.dropAnim > 0 ? Math.round(Math.sin(slot.dropAnim * Math.PI * 3) * 4) : 0;
      const sizzleJitter = Math.round(Math.sin(this.time * 24 + index) * 1);
      const foodScale = vatW >= 78 && vatH >= 38 ? 2 : 1;
      drawFoodSprite(
        ctx,
        slot.food,
        vatX + vatW / 2 + sizzleJitter,
        vatY + vatH / 2 + bounce,
        {
          quality: slot.quality,
          scale: foodScale,
          sparkleTime: isPerfect || overclockActive || (isBurnt && hasPhoenix) ? this.time : 0,
          phoenixCrisp: isBurnt && hasPhoenix,
        },
      );
    } else {
      ctx.fillStyle = rgba(PALETTE.oilShadow, 0.35);
      for (let gx = vatX + 8; gx < vatX + vatW - 4; gx += 8) {
        ctx.fillRect(gx, vatY + 3, 1, vatH - 6);
      }
    }

    // Articulated Auto-Fryer Robotic Claw
    if (autoArmLv >= 1) {
      drawAutoFryerArmSprite(ctx, vatX + vatW / 2, vatY - 1, armDipPhase, autoArmLv >= 2 || overclockActive);
    }

    // Bottom action prompt pill (suppress if rascal currently overlaps this fryer)
    if (rascalHere) return;
    const footerY = rect.y + rect.h - 14;
    if (isPerfect) {
      ctx.fillStyle = pulse ? PALETTE.zxYellow : PALETTE.neonGold;
      ctx.fillRect(rect.x + 3, footerY, rect.w - 6, 12);
      this.queueHdText(30, `★起锅[${fKey}]`, rect.x + rect.w / 2, footerY + 6, {
        size: 7.5,
        minCssSize: 12.5,
        maxLogicalHeight: 11,
        maxWidth: rect.w - 8,
        color: '#1A0D02',
        outlineColor: false,
        align: 'center',
        baseline: 'middle',
      });
    } else if (isBurnt) {
      ctx.fillStyle = hasPhoenix
        ? pulse
          ? PALETTE.phoenixOrange
          : '#9E370D'
        : pulse
          ? PALETTE.zxRed
          : PALETTE.zxRedDark;
      ctx.fillRect(rect.x + 3, footerY, rect.w - 6, 12);
      this.queueHdText(
        30,
        hasPhoenix ? `🔥涅槃[${fKey}]` : `丢弃[${fKey}]`,
        rect.x + rect.w / 2,
        footerY + 6,
        {
          size: 7.5,
          minCssSize: 12,
          maxLogicalHeight: 11,
          maxWidth: rect.w - 8,
          color: hasPhoenix ? PALETTE.phoenixGold : PALETTE.zxWhite,
          align: 'center',
          baseline: 'middle',
        },
      );
    } else if (isGood || isOver) {
      ctx.fillStyle = isGood ? '#1F5C36' : '#6B3314';
      ctx.fillRect(rect.x + 3, footerY, rect.w - 6, 12);
      this.queueHdText(30, `起锅[${fKey}]`, rect.x + rect.w / 2, footerY + 6, {
        size: 7.5,
        minCssSize: 12,
        maxLogicalHeight: 11,
        maxWidth: rect.w - 8,
        color: PALETTE.zxWhite,
        align: 'center',
        baseline: 'middle',
      });
    } else {
      this.queueHdText(
        30,
        slot.food
          ? overclockActive
            ? '⚡超频热炸…'
            : '热炸中…'
          : autoArmLv >= 1
            ? '🦾自动臂就绪'
            : overclockActive
              ? '⚡爆金待下锅'
              : '待下锅',
        rect.x + rect.w / 2,
        footerY + 6,
        {
          size: 7.2,
          minCssSize: 11.5,
          maxLogicalHeight: 10.5,
          maxWidth: rect.w - 8,
          color: overclockActive
            ? PALETTE.frenzyGold
            : autoArmLv >= 1 && !slot.food
              ? PALETTE.armJoint
              : PALETTE.uiMuted,
          align: 'center',
          baseline: 'middle',
        },
      );
    }
  }

  private drawCrispTimingBar(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    slot: FryerSlot,
    fryWindow: FryWindow,
    antiBurnActive = false,
  ): void {
    ctx.fillStyle = PALETTE.uiShadow;
    ctx.fillRect(x, y, w, h);

    const { goodStart, goodEnd, perfectStart: perfStart, perfectEnd: perfEnd } = fryWindow;
    const innerW = w - 2;
    const ix = x + 1;
    const iy = y + 2;
    const ih = h - 4;

    ctx.fillStyle = '#2A385C';
    ctx.fillRect(ix, iy, innerW, ih);

    const gx1 = Math.floor(innerW * goodStart);
    const gx2 = Math.floor(innerW * goodEnd);
    ctx.fillStyle = '#C97B14';
    ctx.fillRect(ix + gx1, iy, Math.max(2, gx2 - gx1), ih);

    const px1 = Math.floor(innerW * perfStart);
    const px2 = Math.floor(innerW * perfEnd);
    ctx.fillStyle = PALETTE.zxYellow;
    ctx.fillRect(ix + px1, iy - 1, Math.max(2, px2 - px1), ih + 2);

    const bx1 = Math.floor(innerW * 0.92);
    ctx.fillStyle = antiBurnActive ? PALETTE.neonCyan : PALETTE.zxRed;
    ctx.fillRect(ix + bx1, iy, Math.max(2, innerW - bx1), ih);

    if (slot.food) {
      const clamped = Math.max(0, Math.min(1, slot.progress));
      const nx = ix + Math.floor(clamped * (innerW - 2));
      ctx.fillStyle = PALETTE.zxWhite;
      ctx.fillRect(nx, y, 2, h);
      if (slot.quality === 'perfect' || slot.quality === 'good') {
        ctx.fillStyle = slot.quality === 'perfect' ? PALETTE.zxYellowLight : PALETTE.neonGreen;
        ctx.fillRect(nx - 1, y - 1, 4, 2);
      }
    }
  }

  // --- ZONE 3: 切配撒料台 ---
  private drawPlatingZone(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    zones: StallZoneBoxes,
    snapshot: HudSnapshot,
  ): void {
    const autoLv = snapshot.upgrades.auto_seasoner ?? 0;
    const hasBurger = (snapshot.upgrades.unlock_burger ?? 0) >= 1;
    const hasBurgerEmpire = (snapshot.cards?.side_burger_empire ?? 0) >= 1;
    const isPortrait = layout.orientation === 'portrait';

    // Overhead stainless shaker rail when auto_seasoner >= 1!
    if (autoLv >= 1) {
      const railY = zones.platingZone.y + 12;
      const railX = zones.platingZone.x + 6;
      const railW = zones.platingZone.w - 12;
      ctx.fillStyle = PALETTE.steelBright;
      ctx.fillRect(railX, railY, railW, 2);
      for (let n = 0; n < 4; n++) {
        const nx = railX + Math.floor(((n + 0.5) / 4) * railW);
        ctx.fillStyle = autoLv >= 2 ? PALETTE.neonCyan : PALETTE.zxYellow;
        ctx.fillRect(nx - 1, railY + 2, 3, 2);
      }
      this.queueHdText(
        31,
        autoLv >= 2 ? '✦旋风自动撒粉' : '✦增香撒料架',
        zones.platingZone.x + zones.platingZone.w - 6,
        zones.platingZone.y + 6.5,
        {
          size: 7,
          minCssSize: 11,
          maxLogicalHeight: 10,
          maxWidth: zones.platingZone.w * 0.52,
          color: autoLv >= 2 ? PALETTE.neonCyan : PALETTE.zxYellow,
          align: 'right',
          baseline: 'middle',
        },
      );
    }

    // 4 Plating Slots
    for (let i = 0; i < layout.platingRects.length; i++) {
      const rect = layout.platingRects[i];
      const item = snapshot.plating[i] ?? null;
      const isSelected = item !== null && snapshot.selectedPlatingIndex === i;
      const isMatched = item !== null && doesPlatedMatchAnyCustomer(item, snapshot);
      const isPhoenix = Boolean(item?.phoenixCrisp);
      const flamePulse = Math.floor(this.time * 10) % 2 === 0;

      const borderCol = isPhoenix
        ? flamePulse
          ? PALETTE.phoenixGold
          : PALETTE.phoenixOrange
        : isSelected
          ? PALETTE.zxYellow
          : isMatched
            ? PALETTE.neonGreen
            : PALETTE.uiBorder;

      drawPixelBox(
        ctx,
        rect.x,
        rect.y,
        rect.w,
        rect.h,
        item
          ? isPhoenix
            ? '#33170A'
            : isSelected
              ? '#243463'
              : PALETTE.uiCard
          : '#10162B',
        borderCol,
        isPhoenix ? PALETTE.phoenixGold : isSelected ? PALETTE.zxYellowLight : undefined,
      );

      // Blazing golden flame pixels dancing on border for Phoenix Crisp items!
      if (isPhoenix) {
        ctx.fillStyle = rgba(PALETTE.phoenixOrange, 0.22);
        ctx.fillRect(rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2);
        for (let f = 0; f < 5; f++) {
          const fx = rect.x + 6 + Math.floor((f / 5) * (rect.w - 28));
          const fh = (f + Math.floor(this.time * 12)) % 2 === 0 ? 3 : 2;
          ctx.fillStyle = f % 2 === 0 ? PALETTE.phoenixGold : PALETTE.phoenixOrange;
          ctx.fillRect(fx, rect.y - fh + 1, 2, fh);
        }
      }

      if (!item) {
        this.queueHdText(30, `空位 ${i + 1}`, rect.x + rect.w / 2, rect.y + rect.h / 2, {
          size: 7.5,
          minCssSize: 12,
          maxLogicalHeight: 12,
          maxWidth: rect.w - 8,
          color: '#4E608E',
          align: 'center',
          baseline: 'middle',
        });
        continue;
      }

      const popOffset = item.popAnim > 0 ? -Math.round(Math.sin(item.popAnim * Math.PI) * 4) : 0;

      if (isPortrait) {
        drawFoodSprite(ctx, item.food, rect.x + rect.w / 2, rect.y + 29 + popOffset, {
          quality: item.quality,
          seasoning: item.seasoning,
          scale: 2,
          sparkleTime: item.quality === 'perfect' || isPhoenix ? this.time : 0,
          phoenixCrisp: isPhoenix,
        });

        const qLabel = isPhoenix
          ? '🔥黑金'
          : item.quality === 'perfect'
            ? '★金脆'
            : item.quality === 'good'
              ? '酥脆'
              : '微焦';
        const qColor = isPhoenix
          ? PALETTE.phoenixGold
          : item.quality === 'perfect'
            ? PALETTE.zxYellow
            : item.quality === 'good'
              ? PALETTE.neonGreen
              : PALETTE.patienceAmber;
        this.queueHdText(30, qLabel, rect.x + 4, rect.y + 9, {
          size: 9.5,
          minCssSize: 12,
          maxLogicalHeight: 12,
          maxWidth: rect.w - 28,
          color: qColor,
          baseline: 'middle',
        });

        if (item.food === 'burger') {
          this.queueHdText(30, '鸡腿堡', rect.x + rect.w / 2, rect.y + rect.h - 10, {
            size: 11,
            minCssSize: 13,
            maxLogicalHeight: 13,
            maxWidth: rect.w - 8,
            color: PALETTE.bunLight,
            align: 'center',
            baseline: 'middle',
          });
        } else if (item.seasoning) {
          const sDef = SEASONINGS[item.seasoning];
          drawPixelBox(ctx, rect.x + 6, rect.y + rect.h - 17, rect.w - 12, 14, sDef.accent, sDef.color);
          this.queueHdText(30, sDef.shortName, rect.x + rect.w / 2, rect.y + rect.h - 10, {
            size: 10.5,
            minCssSize: 13,
            maxLogicalHeight: 12.5,
            maxWidth: rect.w - 16,
            color: PALETTE.zxWhite,
            align: 'center',
            baseline: 'middle',
          });
        } else {
          this.queueHdText(30, '待撒料', rect.x + rect.w / 2, rect.y + rect.h - 10, {
            size: 10,
            minCssSize: 12.5,
            maxLogicalHeight: 12,
            maxWidth: rect.w - 8,
            color: PALETTE.uiMuted,
            align: 'center',
            baseline: 'middle',
          });
        }
      } else {
        // Landscape 88x38 horizontal card (trash button sits cleanly at top-right x+65..87, y+1..21)
        drawFoodSprite(ctx, item.food, rect.x + 15, rect.y + 19 + popOffset, {
          quality: item.quality,
          seasoning: item.seasoning,
          scale: 1,
          sparkleTime: item.quality === 'perfect' || isPhoenix ? this.time : 0,
          phoenixCrisp: isPhoenix,
        });

        const qLabel = isPhoenix
          ? '🔥黑金'
          : item.quality === 'perfect'
            ? '★金脆'
            : item.quality === 'good'
              ? '酥脆'
              : '微焦';
        const qColor = isPhoenix
          ? PALETTE.phoenixGold
          : item.quality === 'perfect'
            ? PALETTE.zxYellow
            : item.quality === 'good'
              ? PALETTE.neonGreen
              : PALETTE.patienceAmber;
        this.queueHdText(30, qLabel, rect.x + 28, rect.y + 10, {
          size: 7.2,
          minCssSize: 12,
          maxLogicalHeight: 11,
          maxWidth: 35,
          color: qColor,
          baseline: 'middle',
        });

        if (item.food === 'burger') {
          this.queueHdText(30, '鸡腿堡', rect.x + 28, rect.y + 28, {
            size: 7.5,
            minCssSize: 12.5,
            maxLogicalHeight: 12,
            maxWidth: 56,
            color: PALETTE.bunLight,
            baseline: 'middle',
          });
        } else if (item.seasoning) {
          const sDef = SEASONINGS[item.seasoning];
          drawPixelBox(ctx, rect.x + 28, rect.y + 22, 56, 13, sDef.accent, sDef.color);
          this.queueHdText(30, sDef.shortName, rect.x + 56, rect.y + 28.5, {
            size: 7.5,
            minCssSize: 12.5,
            maxLogicalHeight: 11.5,
            maxWidth: 50,
            color: PALETTE.zxWhite,
            align: 'center',
            baseline: 'middle',
          });
        } else {
          this.queueHdText(30, '待撒粉', rect.x + 28, rect.y + 28, {
            size: 7.5,
            minCssSize: 12,
            maxLogicalHeight: 11.5,
            maxWidth: 56,
            color: PALETTE.uiMuted,
            baseline: 'middle',
          });
        }
      }

      // Crisp top-right red trash corner button (22x20 logical px)
      const tr = getTrashCornerRect(rect);
      const trHover = this.hoverHitboxId === `trash_plated_${i}`;
      drawPixelBox(
        ctx,
        tr.x,
        tr.y,
        tr.w,
        tr.h,
        trHover ? PALETTE.zxRedLight : '#591620',
        trHover ? PALETTE.zxWhite : PALETTE.zxRedLight,
      );
      drawHudIcon(ctx, 'trash', tr.x + tr.w / 2, tr.y + tr.h / 2, PALETTE.zxWhite, 1);
    }

    // 4 Colored Seasoning Shaker Buttons
    const neededSeasonings = getNeededSeasoningsForSelected(snapshot);
    for (let i = 0; i < SEASONING_LIST.length; i++) {
      const kind = SEASONING_LIST[i];
      const def = SEASONINGS[kind];
      const sr = zones.seasonRects[i];
      const highlight = neededSeasonings.has(kind);
      const pulse = highlight && Math.floor(this.time * 8) % 2 === 0;

      drawPixelBox(
        ctx,
        sr.x,
        sr.y,
        sr.w,
        sr.h,
        pulse ? lerpColor(def.accent, def.color, 0.4) : def.accent,
        highlight ? PALETTE.zxYellow : def.color,
        def.color,
      );

      ctx.fillStyle = def.color;
      ctx.fillRect(sr.x + 3, sr.y + 2, sr.w - 6, 3);

      this.queueHdText(30, def.shortName, sr.x + sr.w / 2, sr.y + (isPortrait ? 16 : 12), {
        size: isPortrait ? 12 : 7.5,
        minCssSize: 13.5,
        maxLogicalHeight: isPortrait ? 14 : 11.5,
        maxWidth: sr.w - 5,
        color: PALETTE.zxWhite,
        outlineColor: '#090C18',
        outlineWidth: 2.3,
        align: 'center',
        baseline: 'middle',
      });
      this.queueHdText(30, `[${def.hotkey}]`, sr.x + sr.w / 2, sr.y + (isPortrait ? 31 : 22), {
        size: isPortrait ? 9.5 : 6.5,
        minCssSize: 10.5,
        maxLogicalHeight: isPortrait ? 11 : 9,
        maxWidth: sr.w - 6,
        color: highlight ? PALETTE.zxYellowLight : PALETTE.zxCream,
        align: 'center',
        baseline: 'middle',
        mono: true,
      });
    }

    // Burger Press Station Button
    const br = zones.burgerRect;
    if (hasBurger) {
      const sel = snapshot.plating[snapshot.selectedPlatingIndex];
      const canPress =
        sel !== undefined &&
        (sel.food === 'cutlet' ||
          sel.food === 'drumstick' ||
          (hasBurgerEmpire && sel.food === 'nuggets'));
      const pulse = canPress && Math.floor(this.time * 6) % 2 === 0;
      drawPixelBox(
        ctx,
        br.x,
        br.y,
        br.w,
        br.h,
        canPress ? (pulse ? '#6B3E17' : '#522E10') : '#1A2036',
        canPress ? PALETTE.zxYellow : PALETTE.bunMid,
        canPress ? PALETTE.bunLight : undefined,
      );
      drawFoodSprite(ctx, 'burger', br.x + 22, br.y + br.h / 2, { scale: 1 });
      this.queueHdText(
        30,
        canPress ? '★ 现压鸡腿堡 [B]' : isPortrait ? '选中炸鸡压堡' : '夹鸡腿堡 [B] (选中炸鸡)',
        br.x + 36 + (br.w - 40) / 2,
        br.y + br.h / 2,
        {
          size: isPortrait ? 11.5 : 7.5,
          minCssSize: 13,
          maxLogicalHeight: br.h - 6,
          maxWidth: br.w - 42,
          color: canPress ? PALETTE.zxYellow : PALETTE.uiMuted,
          align: 'center',
          baseline: 'middle',
        },
      );
    } else {
      drawPixelBox(ctx, br.x, br.y, br.w, br.h, '#0E1429', '#253257');
      this.queueHdText(30, isPortrait ? '鸡腿堡 · 商店解锁' : '现烤鸡腿堡压板 (商店解锁)', br.x + br.w / 2, br.y + br.h / 2, {
        size: isPortrait ? 11 : 7.5,
        minCssSize: 12.5,
        maxLogicalHeight: br.h - 6,
        maxWidth: br.w - 10,
        color: '#5C6F9C',
        align: 'center',
        baseline: 'middle',
      });
    }
  }

  // --- ZONE 4: 烤肠 & 冰饮区 ---
  private drawSidesZone(
    ctx: CanvasRenderingContext2D,
    zones: StallZoneBoxes,
    snapshot: HudSnapshot,
  ): void {
    const isPortrait = this.orientation === 'portrait';
    const hasSausage =
      snapshot.sausages.unlocked || (snapshot.upgrades.unlock_sausage ?? 0) >= 1;
    const hasDrinks =
      snapshot.drinks.plum_juice.unlocked ||
      snapshot.drinks.lemon_tea.unlocked ||
      (snapshot.upgrades.unlock_drinks ?? 0) >= 1;

    // Sausage Roller Box (`grab_sausage`)
    const sr = zones.sausageRect;
    if (hasSausage) {
      const ready = snapshot.sausages.readyCount;
      drawPixelBox(
        ctx,
        sr.x,
        sr.y,
        sr.w,
        sr.h,
        '#2B1512',
        ready > 0 ? PALETTE.sausageLight : PALETTE.woodLight,
        PALETTE.sausageMid,
      );

      ctx.fillStyle = rgba(PALETTE.neonGold, 0.14);
      ctx.fillRect(sr.x + 3, sr.y + 13, sr.w - 6, sr.h - 25);
      const rollerShift = Math.floor(this.time * 12) % 4;
      ctx.fillStyle = PALETTE.steelMid;
      ctx.fillRect(sr.x + 4, sr.y + sr.h - 19, sr.w - 8, 2);
      ctx.fillStyle = PALETTE.steelBright;
      ctx.fillRect(sr.x + 4 + rollerShift, sr.y + sr.h - 19, 6, 1);

      this.queueHdText(30, isPortrait ? '烤肠' : '烤肠 [R]', sr.x + 4, sr.y + 7.5, {
        size: isPortrait ? 10 : 7.5,
        minCssSize: 12.5,
        maxLogicalHeight: 11.5,
        maxWidth: sr.w - 26,
        color: PALETTE.zxCream,
        baseline: 'middle',
      });
      this.queueHdText(30, `x${ready}`, sr.x + sr.w - 4, sr.y + 7.5, {
        size: isPortrait ? 10.5 : 8,
        minCssSize: 12.5,
        maxLogicalHeight: 11.5,
        maxWidth: 22,
        color: ready > 0 ? PALETTE.zxYellow : PALETTE.uiMuted,
        align: 'right',
        baseline: 'middle',
        mono: true,
      });

      const drawCount = Math.min(isPortrait ? 2 : 3, ready);
      for (let sIdx = 0; sIdx < drawCount; sIdx++) {
        const sx = sr.x + Math.floor(((sIdx + 0.5) / Math.max(1, drawCount)) * (sr.w - 10) + 5);
        const sy = sr.y + Math.floor(sr.h * 0.52) + Math.round(Math.sin(this.time * 6 + sIdx) * 1);
        drawFoodSprite(ctx, 'sausage', sx, sy, { scale: 1 });
      }
      if (ready === 0) {
        this.queueHdText(30, '烤制中', sr.x + sr.w / 2, sr.y + sr.h * 0.5, {
          size: isPortrait ? 10 : 7.5,
          minCssSize: 12,
          maxLogicalHeight: 12,
          maxWidth: sr.w - 8,
          color: '#D48F7E',
          align: 'center',
          baseline: 'middle',
        });
      }

      const pBarW = sr.w - 8;
      ctx.fillStyle = PALETTE.uiShadow;
      ctx.fillRect(sr.x + 4, sr.y + sr.h - 8, pBarW, 4);
      ctx.fillStyle = PALETTE.sausageLight;
      ctx.fillRect(
        sr.x + 4,
        sr.y + sr.h - 8,
        Math.round(pBarW * Math.max(0, Math.min(1, snapshot.sausages.cookProgress))),
        4,
      );
    } else {
      drawPixelBox(ctx, sr.x, sr.y, sr.w, sr.h, '#0E1429', '#253257');
      this.queueHdText(30, '烤肠滚轮', sr.x + sr.w / 2, sr.y + sr.h * 0.38, {
        size: isPortrait ? 10 : 7.5,
        minCssSize: 12,
        maxLogicalHeight: 12,
        maxWidth: sr.w - 6,
        color: '#6478A6',
        align: 'center',
        baseline: 'middle',
      });
      this.queueHdText(30, '商店解锁', sr.x + sr.w / 2, sr.y + sr.h * 0.64, {
        size: isPortrait ? 9.5 : 7,
        minCssSize: 11,
        maxLogicalHeight: 11,
        maxWidth: sr.w - 6,
        color: '#4B5D87',
        align: 'center',
        baseline: 'middle',
      });
    }

    this.drawDrinkTank(ctx, zones.plumRect, 'plum_juice', snapshot, hasDrinks, isPortrait);
    this.drawDrinkTank(ctx, zones.lemonRect, 'lemon_tea', snapshot, hasDrinks, isPortrait);
  }

  private drawDrinkTank(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    kind: 'plum_juice' | 'lemon_tea',
    snapshot: HudSnapshot,
    unlocked: boolean,
    isPortrait: boolean,
  ): void {
    const slot = snapshot.drinks[kind];
    const isPlum = kind === 'plum_juice';
    const def = FOODS[kind];

    if (!unlocked) {
      drawPixelBox(ctx, rect.x, rect.y, rect.w, rect.h, '#0E1429', '#253257');
      this.queueHdText(30, isPlum ? '酸梅' : '柠茶', rect.x + rect.w / 2, rect.y + rect.h * 0.4, {
        size: isPortrait ? 10.5 : 7.5,
        minCssSize: 12.5,
        maxLogicalHeight: 12,
        maxWidth: rect.w - 6,
        color: '#6478A6',
        align: 'center',
        baseline: 'middle',
      });
      this.queueHdText(30, '解锁', rect.x + rect.w / 2, rect.y + rect.h * 0.64, {
        size: isPortrait ? 9.5 : 7,
        minCssSize: 11,
        maxLogicalHeight: 11,
        maxWidth: rect.w - 6,
        color: '#4B5D87',
        align: 'center',
        baseline: 'middle',
      });
      return;
    }

    const liquidTop = isPlum ? PALETTE.plumLight : PALETTE.lemonLight;
    const liquidMid = isPlum ? PALETTE.plumMid : PALETTE.lemonMid;
    const liquidDark = isPlum ? PALETTE.plumDark : PALETTE.lemonDark;

    drawPixelBox(
      ctx,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      PALETTE.uiPanel,
      slot.readyCount > 0 ? PALETTE.iceMid : PALETTE.uiBorder,
      PALETTE.iceLight,
    );

    this.queueHdText(30, isPlum ? '酸梅' : '柠茶', rect.x + rect.w / 2, rect.y + 8, {
      size: isPortrait ? 10.5 : 7.5,
      minCssSize: 13,
      maxLogicalHeight: 12,
      maxWidth: rect.w - 6,
      color: PALETTE.zxWhite,
      align: 'center',
      baseline: 'middle',
    });

    const tankX = rect.x + 4;
    const tankY = rect.y + 15;
    const tankW = rect.w - 8;
    const tankH = rect.h - (isPortrait ? 32 : 35);

    ctx.fillStyle = liquidDark;
    ctx.fillRect(tankX, tankY, tankW, tankH);
    ctx.fillStyle = liquidMid;
    ctx.fillRect(tankX + 1, tankY + 3, tankW - 2, tankH - 5);
    ctx.fillStyle = liquidTop;
    ctx.fillRect(tankX + 1, tankY + 2, tankW - 2, 3);

    for (let ic = 0; ic < 3; ic++) {
      const ix = tankX + 4 + ic * Math.floor((tankW - 10) / 2);
      const iy = tankY + 5 + Math.round(Math.sin(this.time * 3.5 + ic * 2.1) * 2);
      ctx.fillStyle = PALETTE.iceLight;
      ctx.fillRect(ix, iy, 5, 4);
      ctx.fillStyle = PALETTE.iceMid;
      ctx.fillRect(ix + 1, iy + 2, 4, 2);
    }

    drawFoodSprite(ctx, kind, rect.x + rect.w / 2, tankY + Math.floor(tankH * 0.62), { scale: 1 });

    const footY = rect.y + rect.h - 16;
    if (slot.pouring) {
      ctx.fillStyle = PALETTE.uiShadow;
      ctx.fillRect(rect.x + 4, footY + 1, rect.w - 8, 5);
      ctx.fillStyle = PALETTE.neonCyan;
      ctx.fillRect(
        rect.x + 4,
        footY + 1,
        Math.round((rect.w - 8) * Math.max(0, Math.min(1, slot.fillProgress))),
        5,
      );
      this.queueHdText(30, '打饮…', rect.x + rect.w / 2, footY + 11.5, {
        size: 8.5,
        minCssSize: 11,
        maxLogicalHeight: 10,
        maxWidth: rect.w - 6,
        color: PALETTE.neonCyan,
        align: 'center',
        baseline: 'middle',
      });
    } else {
      const label =
        slot.readyCount > 0
          ? isPortrait
            ? `x${slot.readyCount}`
            : `x${slot.readyCount}[${def.hotkey}]`
          : isPortrait
            ? '点打'
            : `打[${def.hotkey}]`;
      this.queueHdText(30, label, rect.x + rect.w / 2, footY + 8, {
        size: isPortrait ? 10.5 : 7.2,
        minCssSize: 12.5,
        maxLogicalHeight: 12,
        maxWidth: rect.w - 6,
        color: slot.readyCount > 0 ? PALETTE.zxYellow : PALETTE.iceLight,
        align: 'center',
        baseline: 'middle',
      });
    }
  }

  // ==========================================================================
  // 7. PIGEON THIEF & BOSS 3 RASCAL MISCHIEF OVERLAYS
  // ==========================================================================

  private drawPigeon(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    snapshot: HudSnapshot,
  ): void {
    const p = snapshot.pigeon;
    const center = getPigeonCenter(layout.orientation, p);
    const threatActive = p.phase === 'swooping' || p.phase === 'stealing';

    if (threatActive) {
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 14);
      const ringCol = pulse > 0.5 ? PALETTE.zxRedLight : PALETTE.zxYellow;

      const rx = center.x - 28;
      const ry = center.y - 24;
      const rw = 56;
      const rh = 48;

      ctx.fillStyle = rgba(PALETTE.zxRed, 0.22 + pulse * 0.14);
      ctx.fillRect(rx, ry, rw, rh);

      ctx.fillStyle = ringCol;
      ctx.fillRect(rx, ry, 10, 2);
      ctx.fillRect(rx, ry, 2, 10);
      ctx.fillRect(rx + rw - 10, ry, 10, 2);
      ctx.fillRect(rx + rw - 2, ry, 2, 10);
      ctx.fillRect(rx, ry + rh - 2, 10, 2);
      ctx.fillRect(rx, ry + rh - 10, 2, 10);
      ctx.fillRect(rx + rw - 10, ry + rh - 2, 10, 2);
      ctx.fillRect(rx + rw - 2, ry + rh - 10, 2, 10);

      if (p.phase === 'stealing' && p.maxStealTime > 0) {
        const frac = Math.max(0, Math.min(1, p.timer / p.maxStealTime));
        ctx.fillStyle = PALETTE.uiShadow;
        ctx.fillRect(rx + 4, ry + rh - 6, rw - 8, 4);
        ctx.fillStyle = PALETTE.zxRedLight;
        ctx.fillRect(rx + 4, ry + rh - 6, Math.round((rw - 8) * frac), 4);
      }

      // Bold clickable CTA tag on Layer 2 (opaque HD box so nothing bleeds through!)
      const tagW = 94;
      const tagH = 16;
      const tagX = Math.max(4, Math.min(layout.width - tagW - 4, center.x - tagW / 2));
      const tagY = Math.max(44, ry - 18);
      this.queueHdDraw(60, (hdCtx, metrics) => {
        drawHdBox(hdCtx, tagX, tagY, tagW, tagH, metrics, PALETTE.zxRed, PALETTE.zxYellow, PALETTE.zxRedLight);
        drawHdText(hdCtx, '点我轰走! [Space]', tagX + tagW / 2, tagY + tagH / 2, metrics, {
          size: 7.5,
          minCssSize: 12.5,
          maxLogicalHeight: 13,
          maxWidth: tagW - 8,
          color: PALETTE.zxYellow,
          outlineColor: PALETTE.zxRedDeep,
          align: 'center',
          baseline: 'middle',
        });
      });
    }

    drawPigeonSprite(ctx, center.x, center.y, p.phase, this.time, 2);
  }

  private drawRascals(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    zones: StallZoneBoxes,
    snapshot: HudSnapshot,
  ): void {
    const rascals = getSnapshotRascals(snapshot);
    const placedRects: Rect[] = [];
    const placedTags: Rect[] = [];

    for (let idx = 0; idx < rascals.length; idx++) {
      const r = rascals[idx];
      if (!r || !r.active) continue;

      const threatActive = r.phase === 'incoming' || r.phase === 'mischief';
      const rRect = computeSeparatedRascalRect(
        layout.orientation,
        r,
        zones,
        layout.fryerRects,
        placedRects,
      );
      if (threatActive) {
        placedRects.push(rRect);
      }

      const cx = rRect.x + rRect.w / 2;
      const cy = rRect.y + rRect.h / 2;
      const variant: 0 | 1 = idx === 0 ? 0 : 1;
      const isTwin = variant === 1;

      if (threatActive) {
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 16 + idx * 1.8);
        const primaryCol = isTwin ? PALETTE.neonCyan : PALETTE.bossRascalPink;
        const ringCol = pulse > 0.5 ? primaryCol : PALETTE.zxYellow;

        const { x: rx, y: ry, w: rw, h: rh } = rRect;

        // Pulsing target aura on Layer 1
        ctx.fillStyle = rgba(primaryCol, 0.25 + pulse * 0.16);
        ctx.fillRect(rx, ry, rw, rh);

        // Bold animated corner targeting brackets
        ctx.fillStyle = ringCol;
        ctx.fillRect(rx, ry, 12, 2);
        ctx.fillRect(rx, ry, 2, 12);
        ctx.fillRect(rx + rw - 12, ry, 12, 2);
        ctx.fillRect(rx + rw - 2, ry, 2, 12);
        ctx.fillRect(rx, ry + rh - 2, 12, 2);
        ctx.fillRect(rx, ry + rh - 12, 2, 12);
        ctx.fillRect(rx + rw - 12, ry + rh - 2, 12, 2);
        ctx.fillRect(rx + rw - 2, ry + rh - 12, 2, 12);

        // Mischief danger countdown bar along bottom of frame
        if (r.maxTime > 0) {
          const frac = Math.max(0, Math.min(1, r.timer / r.maxTime));
          ctx.fillStyle = PALETTE.uiShadow;
          ctx.fillRect(rx + 4, ry + rh - 6, rw - 8, 4);
          ctx.fillStyle = pulse > 0.5 ? PALETTE.zxYellow : primaryCol;
          ctx.fillRect(rx + 4, ry + rh - 6, Math.round((rw - 8) * frac), 4);
        }

        // High-visibility pulsing HD target badge on Layer 2 (`z = 62`), strictly clear of chainBar & de-stacked!
        const tagW = 114;
        const tagH = 17;
        const tagX = Math.max(4, Math.min(layout.width - tagW - 4, cx - tagW / 2));
        let tagY = Math.max(44, ry - 19);
        const hitsChainBar =
          tagY < zones.chainBar.y + zones.chainBar.h + 2 &&
          tagY + tagH > zones.chainBar.y - 2;
        if (hitsChainBar) {
          tagY = Math.min(layout.height - tagH - 4, ry + rh + 2);
        }
        for (const prevTag of placedTags) {
          const overlaps =
            tagX < prevTag.x + prevTag.w + 2 &&
            tagX + tagW + 2 > prevTag.x &&
            tagY < prevTag.y + prevTag.h + 2 &&
            tagY + tagH + 2 > prevTag.y;
          if (overlaps) {
            tagY = Math.min(layout.height - tagH - 4, ry + rh + 2);
          }
        }
        placedTags.push({ x: tagX, y: tagY, w: tagW, h: tagH });

        const isAlt = pulse > 0.5;
        const tagText =
          r.targetStation === 'flour' ? '弹走偷粉熊孩子! [Space]' : '弹走熊孩子! [Space]';
        this.queueHdDraw(62, (hdCtx, metrics) => {
          drawHdBox(
            hdCtx,
            tagX,
            tagY,
            tagW,
            tagH,
            metrics,
            isTwin
              ? isAlt
                ? '#0D5475'
                : '#0A3852'
              : isAlt
                ? '#A8104B'
                : '#7A0D3D',
            isAlt ? PALETTE.zxYellow : primaryCol,
            PALETTE.zxYellowLight,
            1.2,
          );
          drawHdText(hdCtx, tagText, tagX + tagW / 2, tagY + tagH / 2, metrics, {
            size: 7.8,
            minCssSize: 12.5,
            maxLogicalHeight: 14,
            maxWidth: tagW - 8,
            color: PALETTE.zxYellow,
            outlineColor: isTwin ? '#061A26' : '#2B0414',
            outlineWidth: 2.5,
            align: 'center',
            baseline: 'middle',
          });
        });
      }

      drawRascalMischiefSprite(ctx, cx, cy, r.phase, r.targetStation, this.time, 2, variant);
    }
  }

  /**
   * 🕵️ Midnight Food-Safety Inspection Audit official badge (`z = 44`).
   * Cleanly tucks above Boss Bar / Event Banner if active so it NEVER overlaps customers!
   */
  private queueInspectionBadge(
    layout: StallLayout,
    baseRect: Rect,
    inspection: InspectionAuditState,
    tuckAboveBar: boolean,
  ): void {
    const isPortrait = layout.orientation === 'portrait';
    const hasStrikes = (inspection.strikes ?? 0) > 0;
    const pulse = Math.floor(this.time * 10) % 2 === 0;
    const rem = Math.max(0, Math.ceil(inspection.remaining ?? 0));
    const maxStrikes = Math.max(1, inspection.maxStrikes || 2);

    const bx = tuckAboveBar ? (isPortrait ? 14 : 152) : baseRect.x;
    const bw = tuckAboveBar ? (isPortrait ? 332 : 336) : baseRect.w;
    const by = tuckAboveBar ? (isPortrait ? 75 : 56) : baseRect.y;
    const bh = tuckAboveBar ? 14 : baseRect.h;

    const bg = hasStrikes
      ? pulse
        ? '#6E1023'
        : '#4A0B18'
      : rgba(PALETTE.auditNavy, 0.96);
    const border = hasStrikes
      ? pulse
        ? PALETTE.auditStrikeRed
        : PALETTE.auditGold
      : PALETTE.auditGold;

    const text = hasStrikes
      ? `🚨 食安突击考 ${rem}s · 违章 ${inspection.strikes}/${maxStrikes}${inspection.fineTotal > 0 ? ` (-${formatCNMoney(inspection.fineTotal, true)})` : ''}`
      : `🕵️ 食安突击考 ${rem}s · 违章 0/${maxStrikes} · 0失误奖${formatCNMoney(95, true)}`;

    this.queueHdDraw(44, (hdCtx, metrics) => {
      drawHdBox(
        hdCtx,
        bx,
        by,
        bw,
        bh,
        metrics,
        bg,
        border,
        hasStrikes ? PALETTE.zxWhite : PALETTE.auditBlueLight,
        1.2,
      );
      drawHdText(hdCtx, text, bx + bw / 2, by + bh / 2, metrics, {
        size: isPortrait ? 9.5 : 7.8,
        minCssSize: 12,
        maxLogicalHeight: bh - 3,
        maxWidth: bw - 10,
        color: hasStrikes
          ? pulse
            ? PALETTE.zxYellowLight
            : PALETTE.zxWhite
          : PALETTE.auditGold,
        outlineColor: '#050C1F',
        outlineWidth: 2.2,
        align: 'center',
        baseline: 'middle',
      });
    });
  }

  // ==========================================================================
  // 8. BOSS BATTLE 2-ROW RULE-REWRITE BAR, PHASE-2 ENRAGE & DRAMATIC CUT-INS
  // ==========================================================================

  private queueBossProgressBar(bar: Rect, boss: BossState, snapshot: HudSnapshot): void {
    const def = BOSS_DEFINITIONS[boss.id];
    const icon = BOSS_ICONS[boss.id];
    const isPortrait = this.orientation === 'portrait';
    const ratio = boss.target > 0 ? Math.max(0, Math.min(1, boss.progress / boss.target)) : 1;
    const isPhase2 = boss.phase === 2 && !boss.defeated;
    const pulse = Math.floor(this.time * (isPhase2 ? 12 : 8)) % 2 === 0;

    const borderCol = boss.defeated
      ? PALETTE.zxYellow
      : isPhase2
        ? pulse
          ? PALETTE.enrageGold
          : PALETTE.enrageCrimson
        : boss.dormPartyFlash > 0
          ? pulse
            ? PALETTE.zxYellow
            : PALETTE.neonCyan
          : boss.grudgeAlertTimer > 0
            ? pulse
              ? PALETTE.heartRed
              : PALETTE.bossOvertimePurple
            : def.color;

    const fillBg = isPhase2
      ? pulse
        ? rgba('#360814', 0.97)
        : rgba(PALETTE.enrageDark, 0.97)
      : rgba('#111229', 0.97);

    // Compact legible Boss Rule Pill text (full ruleTitle on Landscape, crisp compact summary on Portrait!)
    const rulePillText = isPortrait
      ? BOSS_COMPACT_RULES[boss.id]
      : boss.ruleTitle || BOSS_COMPACT_RULES[boss.id];

    this.queueHdDraw(40, (ctx, metrics) => {
      // Full opaque 2-row Boss frame
      drawHdBox(
        ctx,
        bar.x,
        bar.y,
        bar.w,
        bar.h,
        metrics,
        fillBg,
        borderCol,
        isPhase2 ? PALETTE.enrageGold : rgba(def.accent, 0.7),
        isPhase2 ? 1.4 : 1.1,
      );

      // Row 1 (top half): Boss Name + Chinese Money Progress Bar + Live Mechanic
      const topRowH = isPortrait ? 14 : 13;
      const topCy = bar.y + topRowH * 0.5 + 0.5;
      const leftW = isPortrait ? 98 : 168;
      const rightW = isPortrait ? 96 : 154;
      const gaugeX = bar.x + leftW + 3;
      const gaugeW = Math.max(66, bar.w - leftW - rightW - 8);
      const gaugeY = bar.y + 2;
      const gaugeH = topRowH - 3;

      const exTag = boss.empoweredTier > 0 ? ' EX' : '';
      const phase2Tag = isPhase2 ? ' 🔥狂暴!' : '';
      drawHdText(ctx, `${icon} ${boss.name}${exTag}${phase2Tag}`, bar.x + 4, topCy, metrics, {
        size: isPortrait ? 9.5 : 7.6,
        minCssSize: 11.5,
        maxLogicalHeight: topRowH - 2,
        maxWidth: leftW - 4,
        color: boss.defeated
          ? PALETTE.zxYellow
          : isPhase2
            ? pulse
              ? PALETTE.enrageGold
              : '#FF8AA0'
            : def.accent,
        outlineColor: isPhase2 ? '#1F0309' : '#070812',
        outlineWidth: 2.2,
        baseline: 'middle',
      });

      // Vivid HD Progress Bar with Chinese Big Numbers (`¥1.85万 / ¥2.5万`)
      const px = Math.round((gaugeX + metrics.shakeX) * metrics.scaleX);
      const py = Math.round((gaugeY + metrics.shakeY) * metrics.scaleY);
      const pw = Math.max(8, Math.round(gaugeW * metrics.scaleX));
      const ph = Math.max(6, Math.round(gaugeH * metrics.scaleY));

      ctx.fillStyle = isPhase2 ? '#1F050B' : '#090C1C';
      ctx.fillRect(px, py, pw, ph);

      const fillW = Math.round(pw * ratio);
      if (fillW > 0) {
        ctx.fillStyle = boss.defeated
          ? PALETTE.zxYellow
          : isPhase2
            ? pulse
              ? PALETTE.enrageCrimson
              : '#FF6B1A'
            : boss.dormPartyFlash > 0
              ? pulse
                ? PALETTE.zxYellow
                : PALETTE.bossStudentCyan
              : def.color;
        ctx.fillRect(px, py, fillW, ph);
        ctx.fillStyle = rgba(isPhase2 ? PALETTE.enrageGold : PALETTE.zxWhite, 0.42);
        ctx.fillRect(px, py, fillW, Math.max(1, Math.round(ph * 0.34)));
      }

      ctx.strokeStyle = isPhase2 ? PALETTE.enrageGold : rgba(PALETTE.zxWhite, 0.35);
      ctx.lineWidth = Math.max(1, metrics.dpr);
      ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);

      const progressLabel = boss.defeated
        ? '★ BOSS 击破! ★'
        : `${formatCNMoney(Math.min(boss.target, boss.progress), true)} / ${formatCNMoney(boss.target, true)}`;
      drawHdText(ctx, progressLabel, gaugeX + gaugeW / 2, topCy, metrics, {
        size: isPortrait ? 9.5 : 7.6,
        minCssSize: 11.5,
        maxLogicalHeight: gaugeH,
        maxWidth: gaugeW - 6,
        color: boss.defeated ? '#1C0D02' : PALETTE.zxWhite,
        outlineColor: boss.defeated ? false : '#060814',
        outlineWidth: 2.1,
        align: 'center',
        baseline: 'middle',
        mono: !boss.defeated,
      });

      // Right: Boss-specific live mechanic indicator (or celebratory defeated trophy!)
      const rx = bar.x + bar.w - rightW - 3;
      const rCx = rx + rightW / 2;

      if (boss.defeated) {
        drawHdText(ctx, '🏆 已击破!', rCx, topCy, metrics, {
          size: isPortrait ? 9.5 : 7.8,
          minCssSize: 11.5,
          maxLogicalHeight: topRowH - 2,
          maxWidth: rightW - 4,
          color: PALETTE.zxYellow,
          outlineColor: '#2B1402',
          outlineWidth: 2.2,
          align: 'center',
          baseline: 'middle',
        });
      } else if (boss.id === 'college_horde') {
        if (isPhase2 && (boss.phase2Timer ?? 0) > 0 && boss.dormPartyFlash <= 0) {
          drawHdText(
            ctx,
            isPortrait
              ? `🔥连单 ${Math.ceil(boss.phase2Timer)}s`
              : `🔥狂暴连单潮 ${Math.ceil(boss.phase2Timer)}s`,
            rCx,
            topCy,
            metrics,
            {
              size: isPortrait ? 9.2 : 7.5,
              minCssSize: 11.5,
              maxLogicalHeight: topRowH - 2,
              maxWidth: rightW - 4,
              color: pulse ? PALETTE.enrageGold : PALETTE.zxWhite,
              align: 'center',
              baseline: 'middle',
            },
          );
        } else if (boss.dormPartyFlash > 0) {
          const partyCol =
            Math.floor(this.time * 12) % 3 === 0
              ? PALETTE.zxYellow
              : Math.floor(this.time * 12) % 3 === 1
                ? PALETTE.bossStudentCyan
                : PALETTE.neonPink;
          drawHdText(ctx, '★ 宿舍团建狂欢!', rCx, topCy, metrics, {
            size: isPortrait ? 9.5 : 7.6,
            minCssSize: 11.5,
            maxLogicalHeight: topRowH - 2,
            maxWidth: rightW - 4,
            color: partyCol,
            align: 'center',
            baseline: 'middle',
          });
        } else {
          const dots = `${'●'.repeat(Math.min(3, Math.max(0, boss.dormChain)))}${'○'.repeat(Math.max(0, 3 - boss.dormChain))}`;
          drawHdText(
            ctx,
            isPortrait ? `团建 ${dots}` : `团建连击 ${dots}`,
            rCx,
            topCy,
            metrics,
            {
              size: isPortrait ? 9.5 : 7.6,
              minCssSize: 11.5,
              maxLogicalHeight: topRowH - 2,
              maxWidth: rightW - 4,
              color: boss.dormChain >= 2 ? PALETTE.zxYellow : PALETTE.bossStudentCyan,
              align: 'center',
              baseline: 'middle',
            },
          );
        }
      } else if (boss.id === 'overtime_workers') {
        const gFrac = Math.max(0, Math.min(1, boss.grudge / 100));
        const gpx = Math.round((rx + metrics.shakeX) * metrics.scaleX);
        const gpy = Math.round((gaugeY + metrics.shakeY) * metrics.scaleY);
        const gpw = Math.max(8, Math.round(rightW * metrics.scaleX));
        ctx.fillStyle = '#1B0D2B';
        ctx.fillRect(gpx, gpy, gpw, ph);
        ctx.fillStyle =
          (boss.grudgeAlertTimer > 0 || isPhase2) && pulse
            ? PALETTE.heartRed
            : lerpColor(PALETTE.bossOvertimePurple, PALETTE.heartRed, gFrac);
        ctx.fillRect(gpx, gpy, Math.round(gpw * gFrac), ph);
        ctx.strokeStyle =
          boss.grudgeAlertTimer > 0 || isPhase2 ? PALETTE.zxYellow : PALETTE.bossOvertimePurple;
        ctx.strokeRect(gpx + 0.5, gpy + 0.5, gpw - 1, ph - 1);

        const gText =
          isPhase2 && (boss.phase2Timer ?? 0) > 0
            ? `🚫飞袋瘫痪 ${Math.ceil(boss.phase2Timer)}s`
            : boss.grudgeAlertTimer > 0
              ? '⚠ 怨气传染!'
              : `怨气值 ${Math.round(boss.grudge)}%`;
        drawHdText(ctx, gText, rCx, topCy, metrics, {
          size: isPortrait ? 9.2 : 7.4,
          minCssSize: 11,
          maxLogicalHeight: gaugeH,
          maxWidth: rightW - 6,
          color: boss.grudgeAlertTimer > 0 || isPhase2 ? PALETTE.zxYellow : PALETTE.zxWhite,
          align: 'center',
          baseline: 'middle',
        });
      } else {
        // Boss 3: Rascal Frenzy + Sealed Card Countdown!
        const activeRascalCount = getSnapshotRascals(snapshot).filter(
          (r) => r.active && (r.phase === 'incoming' || r.phase === 'mischief'),
        ).length;
        const sealText = boss.sealedCardId
          ? `📜封卡中(${boss.sealedServesRemaining}单)`
          : `封卡倒数${Math.max(1, boss.servesUntilNextSeal)}单`;
        const label =
          activeRascalCount >= 2
            ? '⚠ 双熊孩子夹击!!'
            : activeRascalCount === 1
              ? '⚠ 熊孩子捣蛋中!'
              : sealText;
        drawHdText(ctx, label, rCx, topCy, metrics, {
          size: isPortrait ? 9.2 : 7.4,
          minCssSize: 11,
          maxLogicalHeight: topRowH - 2,
          maxWidth: rightW - 4,
          color:
            activeRascalCount > 0 || boss.sealedCardId
              ? pulse
                ? PALETTE.talismanYellow
                : PALETTE.bossRascalPink
              : PALETTE.zxYellowLight,
          align: 'center',
          baseline: 'middle',
        });
      }

      // Row 2 (bottom strip): Crisp glowing Boss Rule-Rewrite Pill!
      const ruleY = bar.y + topRowH + 1;
      const ruleH = Math.max(9, bar.h - topRowH - 2);
      const rpx = Math.round((bar.x + 2 + metrics.shakeX) * metrics.scaleX);
      const rpy = Math.round((ruleY + metrics.shakeY) * metrics.scaleY);
      const rpw = Math.round((bar.w - 4) * metrics.scaleX);
      const rph = Math.max(4, Math.round(ruleH * metrics.scaleY));
      ctx.fillStyle = rgba(def.color, 0.16);
      ctx.fillRect(rpx, rpy, rpw, rph);
      ctx.fillStyle = rgba(def.accent, 0.35);
      ctx.fillRect(rpx, rpy, rpw, Math.max(1, Math.round(0.8 * metrics.scaleY)));

      drawHdText(ctx, rulePillText, bar.x + bar.w / 2, ruleY + ruleH * 0.5, metrics, {
        size: isPortrait ? 9.5 : 7.4,
        minCssSize: 11.5,
        maxLogicalHeight: ruleH - 1,
        maxWidth: bar.w - 10,
        color: PALETTE.zxYellowLight,
        outlineColor: '#070814',
        outlineWidth: 2.0,
        align: 'center',
        baseline: 'middle',
      });
    });
  }

  /**
   * Dramatic red-gold HD Cut-in Banner when Boss crosses 50% HP into Phase-2 Enrage (`z = 76`).
   */
  private queueBossPhase2CutIn(layout: StallLayout, boss: BossState): void {
    const icon = BOSS_ICONS[boss.id];
    const isPortrait = layout.orientation === 'portrait';
    const timer = boss.phase2BannerTimer ?? 0;

    const enterT = Math.max(0, Math.min(1, (2.6 - timer) / 0.22));
    const exitAlpha = Math.max(0, Math.min(1, timer / 0.35));
    const slideOffset = (1 - enterT) * (1 - enterT) * (isPortrait ? 95 : 150);
    const pulse = Math.floor(this.time * 14) % 2 === 0;

    const bandY = isPortrait ? 104 : 74;
    const bandH = isPortrait ? 78 : 70;

    this.queueHdDraw(76, (ctx, metrics) => {
      ctx.save();
      ctx.globalAlpha = exitAlpha;

      const x0 = Math.round(metrics.shakeX * metrics.scaleX);
      const y0 = Math.round((bandY + metrics.shakeY) * metrics.scaleY);
      const w0 = Math.round(layout.width * metrics.scaleX);
      const h0 = Math.round(bandH * metrics.scaleY);
      const stripeH = Math.max(4, Math.round(5 * metrics.scaleY));

      ctx.fillStyle = rgba('#22040B', 0.96);
      ctx.fillRect(x0, y0, w0, h0);

      ctx.fillStyle = rgba(PALETTE.enrageCrimson, pulse ? 0.42 : 0.3);
      ctx.beginPath();
      ctx.moveTo(x0 + w0 * 0.12, y0 + stripeH);
      ctx.lineTo(x0 + w0 * 0.92, y0 + stripeH);
      ctx.lineTo(x0 + w0 * 0.78, y0 + h0 - stripeH);
      ctx.lineTo(x0, y0 + h0 - stripeH);
      ctx.closePath();
      ctx.fill();

      const segW = Math.max(10, Math.round(16 * metrics.scaleX));
      const shift = Math.floor((this.time * 120 * metrics.scaleX) % (segW * 2));
      for (let sx = -segW * 2 + shift; sx < w0 + segW; sx += segW) {
        const isGold = Math.floor((sx - shift) / segW) % 2 === 0;
        ctx.fillStyle = isGold ? PALETTE.enrageGold : PALETTE.enrageCrimson;
        ctx.fillRect(x0 + sx, y0, segW, stripeH);
        ctx.fillRect(x0 + sx, y0 + h0 - stripeH, segW, stripeH);
      }

      const cx = layout.width / 2 + slideOffset;
      drawHdText(ctx, `🔥 ${icon} BOSS 营收过半 · 二阶段狂暴觉醒! 🔥`, cx, bandY + 15, metrics, {
        size: isPortrait ? 10.5 : 8.8,
        minCssSize: 12.5,
        maxWidth: layout.width - 20,
        color: pulse ? PALETTE.zxWhite : PALETTE.enrageGold,
        outlineColor: '#2B040A',
        outlineWidth: 2.6,
        align: 'center',
        baseline: 'middle',
      });

      drawHdText(
        ctx,
        boss.phase2Title || '⚠️ 二阶段狂暴!',
        cx - slideOffset * 0.3,
        bandY + 35,
        metrics,
        {
          size: isPortrait ? 14.5 : 13.5,
          minCssSize: 16,
          maxWidth: layout.width - 18,
          color: PALETTE.zxYellow,
          outlineColor: '#36040C',
          outlineWidth: 3.4,
          align: 'center',
          baseline: 'middle',
        },
      );

      drawHdText(
        ctx,
        `💡 ${boss.phase2Hint || ''}`,
        layout.width / 2,
        bandY + bandH - 13,
        metrics,
        {
          size: isPortrait ? 9.5 : 7.8,
          minCssSize: 12,
          maxWidth: layout.width - 16,
          color: PALETTE.zxWhite,
          outlineColor: '#170207',
          outlineWidth: 2.2,
          align: 'center',
          baseline: 'middle',
        },
      );

      ctx.restore();
    });
  }

  private queueBossIntroCutIn(layout: StallLayout, boss: BossState, day: number): void {
    const def = BOSS_DEFINITIONS[boss.id];
    const icon = BOSS_ICONS[boss.id];
    const isPortrait = layout.orientation === 'portrait';

    const enterT = Math.max(0, Math.min(1, (2.4 - boss.introTimer) / 0.26));
    const exitAlpha = Math.max(0, Math.min(1, boss.introTimer / 0.35));
    const slideOffset = (1 - enterT) * (1 - enterT) * (isPortrait ? 90 : 140);

    const bandY = isPortrait ? 88 : 66;
    const bandH = isPortrait ? 92 : 84;

    this.queueHdDraw(75, (ctx, metrics) => {
      ctx.save();
      ctx.globalAlpha = exitAlpha;

      const x0 = Math.round(metrics.shakeX * metrics.scaleX);
      const y0 = Math.round((bandY + metrics.shakeY) * metrics.scaleY);
      const w0 = Math.round(layout.width * metrics.scaleX);
      const h0 = Math.round(bandH * metrics.scaleY);
      const stripeH = Math.max(4, Math.round(6 * metrics.scaleY));

      ctx.fillStyle = rgba('#0B0614', 0.95);
      ctx.fillRect(x0, y0, w0, h0);

      ctx.fillStyle = rgba(PALETTE.zxRed, 0.28);
      ctx.beginPath();
      ctx.moveTo(x0, y0 + stripeH);
      ctx.lineTo(x0 + w0 * 0.72, y0 + stripeH);
      ctx.lineTo(x0 + w0 * 0.56, y0 + h0 - stripeH);
      ctx.lineTo(x0, y0 + h0 - stripeH);
      ctx.closePath();
      ctx.fill();

      const segW = Math.max(10, Math.round(16 * metrics.scaleX));
      const shift = Math.floor((this.time * 90 * metrics.scaleX) % (segW * 2));
      for (let sx = -segW * 2 + shift; sx < w0 + segW; sx += segW) {
        const isGold = Math.floor((sx - shift) / segW) % 2 === 0;
        ctx.fillStyle = isGold ? PALETTE.zxYellow : PALETTE.zxRed;
        ctx.fillRect(x0 + sx, y0, segW, stripeH);
        ctx.fillRect(x0 + sx, y0 + h0 - stripeH, segW, stripeH);
      }

      ctx.fillStyle = def.color;
      ctx.fillRect(x0, y0 + stripeH, w0, Math.max(2, Math.round(1.5 * metrics.scaleY)));
      ctx.fillRect(
        x0,
        y0 + h0 - stripeH - Math.max(2, Math.round(1.5 * metrics.scaleY)),
        w0,
        Math.max(2, Math.round(1.5 * metrics.scaleY)),
      );

      const cx = layout.width / 2 + slideOffset;
      const tag =
        boss.empoweredTier > 0
          ? `⚠ 无尽强化 BOSS 来袭 · 第 ${day} 夜 · 目标 ${formatCNMoney(boss.target, true)} ⚠`
          : `⚠ BOSS 规则改写 · 第 ${day} 夜 · 目标 ${formatCNMoney(boss.target, true)} ⚠`;
      drawHdText(ctx, tag, cx, bandY + 16, metrics, {
        size: isPortrait ? 10.5 : 8.8,
        minCssSize: 12.5,
        maxWidth: layout.width - 20,
        color: PALETTE.zxYellow,
        outlineColor: PALETTE.zxRedDeep,
        outlineWidth: 2.8,
        align: 'center',
        baseline: 'middle',
      });

      drawHdText(ctx, `${icon} ${boss.name}`, cx - slideOffset * 0.3, bandY + 37, metrics, {
        size: isPortrait ? 18 : 16.5,
        minCssSize: 19,
        maxWidth: layout.width - 20,
        color: PALETTE.zxWhite,
        outlineColor: '#2B0614',
        outlineWidth: 3.8,
        align: 'center',
        baseline: 'middle',
      });

      drawHdText(ctx, boss.ruleTitle || BOSS_COMPACT_RULES[boss.id], cx, bandY + 56, metrics, {
        size: isPortrait ? 10.2 : 8.6,
        minCssSize: 12.5,
        maxWidth: layout.width - 16,
        color: def.color,
        outlineColor: '#070812',
        outlineWidth: 2.3,
        align: 'center',
        baseline: 'middle',
      });

      drawHdText(ctx, `💡 ${boss.mechanicHint}`, layout.width / 2, bandY + bandH - 13, metrics, {
        size: isPortrait ? 9.5 : 7.8,
        minCssSize: 12,
        maxWidth: layout.width - 16,
        color: PALETTE.zxYellowLight,
        outlineColor: '#070812',
        outlineWidth: 2.0,
        align: 'center',
        baseline: 'middle',
      });

      ctx.restore();
    });
  }

  // ==========================================================================
  // 8B. v5.0 PHYSICAL BOUNCING PIXEL COINS, MANUAL CLOSE-SHIFT BANNER &
  //     ALL 4 FULL-SCREEN PIXEL SPECTACLE ULTIMATES
  // ==========================================================================

  /**
   * Draw all active bouncing & magnetically vacuuming 4-frame spinning pixel coins (Layer 1).
   */
  private drawPhysicsCoins(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.physicsCoins.length; i++) {
      const c = this.physicsCoins[i];
      if (c.age >= c.vacuumDelay) {
        // Golden magnetic suction speed trail behind flying coin!
        const speed = Math.hypot(c.vx, c.vy) || 1;
        const nx = c.vx / speed;
        const ny = c.vy / speed;
        const trailSz = c.scale > 1 ? 3 : 2;
        ctx.fillStyle = rgba(c.glint ? PALETTE.zxWhite : PALETTE.zxYellowLight, c.glint ? 0.85 : 0.72);
        ctx.fillRect(Math.floor(c.x - nx * 5) - 1, Math.floor(c.y - ny * 5) - 1, trailSz, trailSz);
        ctx.fillStyle = rgba(PALETTE.ultAmber, c.glint ? 0.62 : 0.45);
        ctx.fillRect(Math.floor(c.x - nx * 9), Math.floor(c.y - ny * 9), trailSz, trailSz);
      }
      drawSpinningCoinSprite(ctx, c.x, c.y, Math.floor(c.spinPhase) & 3, c.scale, c.glint);
    }
  }

  /**
   * 🏮 Manual Close-Shift Glowing Red-Gold Night-Market Arcade Button (`z = 70`).
   * Draws subtle lantern glow on Layer 1 + 100% opaque beveled red-gold backing box on Layer 2
   * so lower-z station/alley text NEVER bleeds through!
   */
  private drawCloseShiftBanner(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    snapshot: HudSnapshot,
  ): void {
    const hovered = this.hoverHitboxId === 'close_shift';
    const pulse = Math.floor(this.time * 8) % 2 === 0;
    const quota = Math.max(1, snapshot.nightQuota || 1);
    const quotaMet = snapshot.shiftEarnings >= quota;

    // Layer 1 warm lantern aura + pixel lanterns flanking button
    ctx.fillStyle = rgba(PALETTE.lanternGold, hovered ? 0.34 : 0.22);
    ctx.fillRect(rect.x - 4, rect.y - 4, rect.w + 8, rect.h + 8);
    drawMiniLanternSprite(ctx, rect.x + 15, rect.y + rect.h * 0.5, this.time);
    drawMiniLanternSprite(ctx, rect.x + rect.w - 15, rect.y + rect.h * 0.5, this.time + 0.5);

    const subtitle = quotaMet
      ? `本夜营收 ${formatCNMoney(snapshot.shiftEarnings, true)} · 目标已达成！`
      : `本夜营收 ${formatCNMoney(snapshot.shiftEarnings, true)} / 目标 ${formatCNMoney(quota, true)}`;

    // Layer 2 (`z = 70`) opaque glowing red-gold night-market arcade button!
    this.queueHdDraw(70, (hdCtx, metrics) => {
      const bob = Math.sin(this.time * 5.2) * 1.4;
      const by = rect.y + bob;

      // Outer golden lantern halo
      const hx = Math.round((rect.x - 3 + metrics.shakeX) * metrics.scaleX);
      const hy = Math.round((by - 3 + metrics.shakeY) * metrics.scaleY);
      const hw = Math.round((rect.w + 6) * metrics.scaleX);
      const hh = Math.round((rect.h + 6) * metrics.scaleY);
      hdCtx.fillStyle = rgba(
        hovered || pulse ? PALETTE.lanternGold : PALETTE.zxRedLight,
        hovered ? 0.36 : 0.24,
      );
      hdCtx.fillRect(hx, hy, hw, hh);

      // Opaque crimson-gold double arcade frame
      drawHdBox(
        hdCtx,
        rect.x,
        by,
        rect.w,
        rect.h,
        metrics,
        hovered ? '#9E111B' : pulse ? '#850D17' : '#6E0A12',
        hovered || pulse ? PALETTE.zxYellowLight : PALETTE.lanternGold,
        PALETTE.zxWhite,
        1.8,
      );

      // Inner recessed dark-gold rim
      drawHdBox(
        hdCtx,
        rect.x + 3,
        by + 3,
        rect.w - 6,
        rect.h - 6,
        metrics,
        hovered ? '#8A0F18' : '#57070E',
        PALETTE.zxRedLight,
        undefined,
        1,
      );

      drawHdText(
        hdCtx,
        '🏮 本夜客潮清场！点击打烊结算 → [Enter]',
        rect.x + rect.w / 2,
        by + rect.h * 0.37,
        metrics,
        {
          size: this.orientation === 'portrait' ? 11.2 : 10.2,
          minCssSize: 13.5,
          maxLogicalHeight: rect.h * 0.42,
          maxWidth: rect.w - 18,
          color: hovered || pulse ? PALETTE.zxWhite : PALETTE.zxYellow,
          outlineColor: '#2E0307',
          outlineWidth: 3.0,
          align: 'center',
          baseline: 'middle',
        },
      );

      drawHdText(hdCtx, subtitle, rect.x + rect.w / 2, by + rect.h * 0.72, metrics, {
        size: this.orientation === 'portrait' ? 10 : 8.8,
        minCssSize: 12.5,
        maxLogicalHeight: rect.h * 0.34,
        maxWidth: rect.w - 20,
        color: quotaMet ? PALETTE.neonGreen : PALETTE.zxYellowLight,
        outlineColor: '#210305',
        outlineWidth: 2.3,
        align: 'center',
        baseline: 'middle',
      });
    });
  }

  /**
   * 🎆 Layer 1 Full-Screen Arcade Super-Art Pixel Stage for ALL 4 Signature Spectacle Ultimates!
   * ZERO text drawn here — 100% pure crisp integer-grid pixel art spanning the ENTIRE viewport!
   */
  private drawSpectacleLayer1(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    zones: StallZoneBoxes,
    _snapshot: HudSnapshot,
    spec: SpectacleState,
  ): void {
    const { width, height } = layout;
    const isPortrait = layout.orientation === 'portrait';
    const progress = Math.max(0, Math.min(1, spec.elapsed / Math.max(0.1, spec.duration)));
    const fadeIn = Math.min(1, spec.elapsed / 0.14);
    const fadeOut = Math.min(1, (spec.duration - spec.elapsed) / 0.24);
    const alpha = Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));
    const topSafeY = zones.hudBar.h;

    if (spec.kind === 'golden_oil_tower') {
      // 1. Full-Screen Molten Golden-Orange Radiance + Warm Golden Light Wash across 100% viewport!
      ctx.fillStyle = rgba(PALETTE.dragonAmber, 0.24 * alpha);
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = rgba('#3A1502', 0.22 * alpha);
      ctx.fillRect(0, topSafeY, width, height - topSafeY);
      // Horizontal molten glow bands (warm sunrise bottom -> sunlit gold top)
      ctx.fillStyle = rgba(PALETTE.dragonGold, 0.16 * alpha);
      ctx.fillRect(0, Math.floor(height * 0.55), width, Math.ceil(height * 0.45));
      ctx.fillStyle = rgba(PALETTE.zxYellowLight, 0.12 * alpha);
      ctx.fillRect(0, topSafeY, width, Math.floor((height - topSafeY) * 0.35));

      // 2. Full-Screen-Height Center Golden Holy Light Pillar beaming down from sky (y=0..height)!
      const towerCx = Math.floor(width * 0.5);
      const pillarPulse = 0.85 + 0.15 * Math.sin(this.time * 16);
      const pillarOuterW = Math.floor((isPortrait ? 132 : 172) * pillarPulse);
      const pillarMidW = Math.floor(pillarOuterW * 0.62);
      const pillarCoreW = Math.floor(pillarOuterW * 0.26);
      ctx.fillStyle = rgba(PALETTE.dragonAmber, 0.28 * alpha);
      ctx.fillRect(towerCx - Math.floor(pillarOuterW / 2), 0, pillarOuterW, height);
      ctx.fillStyle = rgba(PALETTE.ultGold, 0.34 * alpha);
      ctx.fillRect(towerCx - Math.floor(pillarMidW / 2), 0, pillarMidW, height);
      ctx.fillStyle = rgba(PALETTE.supernovaWhite, 0.42 * alpha);
      ctx.fillRect(towerCx - Math.floor(pillarCoreW / 2), 0, pillarCoreW, height);

      // 3. Three Giant Spiralling Golden Dragon Oil Columns erupting from fryers THROUGH the TOP edge!
      const riseFrac = Math.min(1, progress * 3.8);
      for (let i = 0; i < layout.fryerRects.length; i++) {
        const fRect = layout.fryerRects[i];
        const gx = Math.floor(fRect.x + fRect.w * 0.5);
        const colW = Math.max(18, Math.floor(fRect.w * 0.52));
        const geyserBottom = fRect.y + fRect.h * 0.5;
        const geyserH = Math.floor(geyserBottom * riseFrac);
        const gTop = Math.max(0, Math.floor(geyserBottom - geyserH));

        // Outer molten orange dragon-oil aura
        ctx.fillStyle = rgba(PALETTE.dragonAmber, 0.46 * alpha);
        ctx.fillRect(gx - Math.floor(colW * 0.82), gTop, Math.floor(colW * 1.64), geyserH);
        // Inner molten gold column
        ctx.fillStyle = rgba(PALETTE.oilBright, 0.78 * alpha);
        ctx.fillRect(gx - Math.floor(colW * 0.52), gTop, colW, geyserH);
        // White-hot blazing core stream
        ctx.fillStyle = rgba(PALETTE.oilHighlight, 0.9 * alpha);
        ctx.fillRect(
          gx - Math.floor(colW * 0.22),
          gTop,
          Math.max(4, Math.floor(colW * 0.44)),
          geyserH,
        );

        // Twisting Golden-Crimson Dragon-Scale Energy Spirals wrapping each column!
        const spiralSteps = 22;
        for (let s = 0; s < spiralSteps; s++) {
          const frac = s / Math.max(1, spiralSteps - 1);
          const sy = Math.floor(geyserBottom - frac * geyserH);
          if (sy < gTop) continue;
          const ang = frac * Math.PI * 6 - this.time * 12 + i * 2.1;
          const ox = Math.round(Math.cos(ang) * (colW * 0.68));
          const isFront = Math.sin(ang) >= 0;
          ctx.fillStyle = isFront
            ? s % 2 === 0
              ? PALETTE.dragonCrimson
              : PALETTE.zxYellowLight
            : rgba(PALETTE.frenzyOrange, 0.75 * alpha);
          ctx.fillRect(gx + ox - 3, sy - 2, 6, 4);
          if (isFront) {
            ctx.fillStyle = PALETTE.zxWhite;
            ctx.fillRect(gx + ox - 1, sy - 1, 2, 2);
          }
        }

        // Dense rapidly rising boiling oil bubbles inside every column!
        for (let b = 0; b < 14; b++) {
          const by =
            Math.floor(geyserBottom) -
            Math.floor((this.time * 210 + b * 27 + i * 23) % Math.max(24, geyserH));
          if (by < gTop) continue;
          const bx = gx + Math.round(Math.sin(this.time * 14 + b + i) * (colW * 0.42));
          ctx.fillStyle = b % 3 === 0 ? PALETTE.zxWhite : PALETTE.zxYellow;
          const bSz = b % 3 === 0 ? 4 : 3;
          ctx.fillRect(bx, by, bSz, bSz);
        }
      }

      // 4. Colossal Golden Crispy Cutlet Skyscraper with Glowing Golden Halo Rings around each slab!
      const towerBaseY = isPortrait ? height * 0.72 : height * 0.84;
      const layerCount = Math.max(2, Math.min(10, (spec.step || 0) + 2));
      const layerSpacing = isPortrait ? 22 : 17;

      for (let l = 0; l < layerCount; l++) {
        const ly = Math.floor(towerBaseY - l * layerSpacing);
        if (ly < topSafeY + 24) break;
        const swayX = Math.round(Math.sin(l * 0.8 + this.time * 5.6) * (6 + l * 0.45));
        const slabCx = towerCx + swayX;
        const slabW = Math.max(52, (isPortrait ? 104 : 118) - l * 4);
        const slabH = isPortrait ? 19 : 16;

        // Glowing golden halo ring encircling each crispy cutlet slab!
        const haloW = slabW + 22 + Math.round(Math.sin(this.time * 12 + l) * 4);
        const haloH = slabH + 8;
        ctx.fillStyle = rgba(PALETTE.zxYellowLight, 0.28 * alpha);
        ctx.fillRect(slabCx - Math.floor(haloW / 2), ly - Math.floor(haloH / 2), haloW, 2);
        ctx.fillRect(slabCx - Math.floor(haloW / 2), ly + Math.floor(haloH / 2) - 2, haloW, 2);
        ctx.fillStyle = rgba(PALETTE.zxWhite, 0.72 * alpha);
        ctx.fillRect(slabCx - Math.floor(haloW / 2) - 2, ly - 1, 4, 2);
        ctx.fillRect(slabCx + Math.floor(haloW / 2) - 2, ly - 1, 4, 2);

        drawGoldenCutletTowerTile(ctx, slabCx, ly, slabW, slabH, l, this.time);
      }

      // 5. Coiling Golden-Crimson Dragon Energy Strands spiraling up around the skyscraper!
      const towerTopY = Math.max(
        topSafeY + 28,
        Math.floor(towerBaseY - (layerCount - 1) * layerSpacing),
      );
      for (let strand = 0; strand < 2; strand++) {
        for (let p = 0; p < 26; p++) {
          const t = p / 25;
          const py = Math.floor(towerBaseY - t * Math.max(56, towerBaseY - towerTopY + 28));
          const ang = t * Math.PI * 5.5 - this.time * 11 + strand * Math.PI;
          const px = Math.floor(towerCx + Math.cos(ang) * (54 - t * 16));
          const isHead = p === 25;
          ctx.fillStyle = isHead
            ? PALETTE.zxWhite
            : p % 3 === 0
              ? PALETTE.zxYellowLight
              : strand === 0
                ? PALETTE.dragonGold
                : PALETTE.dragonCrimson;
          const sz = isHead ? 9 : p > 20 ? 6 : 4;
          ctx.fillRect(px - Math.floor(sz / 2), py - Math.floor(sz / 2), sz, sz);
        }
      }

      // 6. Full-Screen Rising Glowing Embers & Sparks covering 100% of the viewport!
      for (let e = 0; e < 48; e++) {
        const ex = Math.floor(
          ((e * 67 + Math.sin(this.time * 3.8 + e * 1.3) * 18) % width + width) % width,
        );
        const ey = Math.floor(
          height - ((this.time * (95 + (e % 5) * 32) + e * 41) % (height + 16)),
        );
        const isSpark = e % 3 === 0;
        ctx.fillStyle =
          e % 4 === 0
            ? PALETTE.zxWhite
            : e % 3 === 0
              ? PALETTE.zxYellowLight
              : e % 2 === 0
                ? PALETTE.dragonGold
                : PALETTE.dragonCrimson;
        if (isSpark) {
          ctx.fillRect(ex - 2, ey, 5, 1);
          ctx.fillRect(ex, ey - 2, 1, 5);
        } else {
          ctx.fillRect(ex, ey, e % 5 === 0 ? 3 : 2, e % 5 === 0 ? 3 : 2);
        }
      }

      // 7. Climax Summit Supernova Starburst Explosion!
      if (spec.climaxFired) {
        const climaxT = Math.min(1, Math.max(0, (progress - 0.74) / 0.26));
        const radius = Math.floor(28 + climaxT * Math.max(width, height) * 0.72);
        for (let ray = 0; ray < 16; ray++) {
          const ang = (Math.PI * 2 * ray) / 16 + this.time * 2.2;
          for (let d = 10; d < radius; d += 12) {
            const rx = Math.floor(towerCx + Math.cos(ang) * d);
            const ry = Math.floor(towerTopY + Math.sin(ang) * d * 0.8);
            ctx.fillStyle = ray % 2 === 0 ? PALETTE.zxWhite : PALETTE.ultGold;
            ctx.fillRect(rx - 2, ry - 2, 5, 5);
          }
        }
      }
      return;
    }

    if (spec.kind === 'chili_street_takeover') {
      // 1. Massive Surging Violet-Crimson Pixel Hellfire Waves rising from VERY BOTTOM EDGE across entire screen!
      const waveReach = Math.min(1.05, 0.34 + progress * 0.82);
      const waveLayers: ReadonlyArray<{
        heightFrac: number;
        amp: number;
        freq: number;
        speed: number;
        color: string;
        crestColor: string;
        layerAlpha: number;
      }> = [
        {
          heightFrac: 0.78 * waveReach,
          amp: 14,
          freq: 0.024,
          speed: 7.5,
          color: PALETTE.hellfireViolet,
          crestColor: PALETTE.chiliMagenta,
          layerAlpha: 0.42,
        },
        {
          heightFrac: 0.56 * waveReach,
          amp: 12,
          freq: 0.035,
          speed: -9.2,
          color: PALETTE.chiliMagenta,
          crestColor: PALETTE.chiliCrimson,
          layerAlpha: 0.46,
        },
        {
          heightFrac: 0.35 * waveReach,
          amp: 10,
          freq: 0.048,
          speed: 11.4,
          color: PALETTE.hellfireCrimson,
          crestColor: PALETTE.zxYellow,
          layerAlpha: 0.54,
        },
      ];

      const stripW = 8;
      for (let wIdx = 0; wIdx < waveLayers.length; wIdx++) {
        const wl = waveLayers[wIdx];
        const baseTop = Math.floor(height - height * wl.heightFrac);
        for (let x = 0; x < width; x += stripW) {
          const offset = Math.round(
            Math.sin(x * wl.freq + this.time * wl.speed + wIdx * 1.7) * wl.amp +
              Math.cos(x * wl.freq * 1.9 - this.time * wl.speed * 0.6) * (wl.amp * 0.45),
          );
          const wy = Math.max(topSafeY, baseTop + offset);
          ctx.fillStyle = rgba(wl.color, wl.layerAlpha * alpha);
          ctx.fillRect(x, wy, stripW, height - wy);
          // Roaring fiery foam crest
          ctx.fillStyle = rgba(wl.crestColor, 0.78 * alpha);
          ctx.fillRect(x, wy, stripW, 3);
          if (((x / stripW + Math.floor(this.time * 16)) & 3) === 0) {
            ctx.fillStyle = rgba(PALETTE.zxWhite, 0.85 * alpha);
            ctx.fillRect(x + 2, wy - 2, 3, 3);
          }
        }
      }

      // 2. Jagged Glowing Scarlet-Magenta Pixel Lightning Cracks splitting across the FULL viewport!
      const boltCount = 7;
      const boltTick = Math.floor(this.time * 14);
      for (let b = 0; b < boltCount; b++) {
        const startX = Math.floor(((b + 0.5) / boltCount) * width + Math.sin(boltTick + b * 3) * 18);
        let curX = startX;
        let curY = topSafeY;
        const segments = 10;
        const segH = Math.ceil((height - topSafeY) / segments);
        const boltVisible = ((boltTick + b) % 3) !== 0 || spec.climaxFired;
        if (!boltVisible) continue;

        for (let s = 0; s < segments; s++) {
          const jitter = (((boltTick * 17 + b * 31 + s * 13) % 29) - 14) * (isPortrait ? 1.1 : 1.5);
          const nextX = Math.max(6, Math.min(width - 6, Math.floor(curX + jitter)));
          const nextY = Math.min(height, curY + segH);
          const steps = 6;
          for (let k = 0; k < steps; k++) {
            const t = k / steps;
            const px = Math.floor(curX + (nextX - curX) * t);
            const py = Math.floor(curY + (nextY - curY) * t);
            ctx.fillStyle = rgba(PALETTE.chiliMagenta, 0.45 * alpha);
            ctx.fillRect(px - 3, py - 2, 7, 5);
            ctx.fillStyle = rgba(PALETTE.chiliCrimson, 0.9 * alpha);
            ctx.fillRect(px - 2, py - 1, 5, 3);
            ctx.fillStyle = rgba(PALETTE.zxWhite, 0.95 * alpha);
            ctx.fillRect(px, py, 2, 2);
          }
          curX = nextX;
          curY = nextY;
        }
      }

      // 3. Dense Diagonal Torrent of Falling Pixel Chili Peppers (`drawPixelChiliSprite`) across 100% viewport!
      const chiliCount = 28;
      for (let c = 0; c < chiliCount; c++) {
        const speedX = 72 + (c % 4) * 24;
        const speedY = 148 + (c % 5) * 32;
        const cx = Math.floor(((c * 59 + this.time * speedX) % (width + 32)) - 16);
        const cy = Math.floor(
          topSafeY - 8 + ((c * 43 + this.time * speedY) % (height - topSafeY + 24)),
        );
        drawPixelChiliSprite(ctx, cx, cy, c % 4 === 0 ? 2 : 1, c % 2 === 0, this.time + c * 0.2);
      }

      // 4. Blazing Crispy Nuggets Trailing Bright Crimson-Orange Comet Flame Tails streaking across whole screen!
      const cometCount = 16;
      for (let n = 0; n < cometCount; n++) {
        const fromLeft = n % 2 === 0;
        const loopT = (this.time * (0.95 + (n % 4) * 0.22) + n * 0.27) % 1.2;
        const startX = fromLeft ? -18 : width + 18;
        const endX = fromLeft ? width + 24 : -24;
        const startY = height - 10 - (n % 5) * Math.floor(height * 0.14);
        const endY = topSafeY + 18 + ((n * 37) % Math.max(60, Math.floor(height * 0.55)));
        const nx = startX + (endX - startX) * loopT;
        const ny = startY + (endY - startY) * loopT - Math.sin(loopT * Math.PI) * 38;
        const vx = endX - startX;
        const vy = endY - startY;
        drawCometNuggetSprite(ctx, nx, ny, vx, vy, this.time + n * 0.17);

        // Periodic fiery starburst detonation ring along trajectory!
        if (loopT > 0.72 && loopT < 0.96) {
          const ringT = (loopT - 0.72) / 0.24;
          const rr = Math.floor(8 + ringT * 28);
          ctx.strokeStyle = rgba(n % 2 === 0 ? PALETTE.zxYellow : PALETTE.chiliCrimson, (1 - ringT) * 0.9 * alpha);
          ctx.lineWidth = 2;
          ctx.strokeRect(Math.floor(nx) - rr, Math.floor(ny) - rr, rr * 2, rr * 2);
        }
      }

      if (spec.climaxFired) {
        const flashPulse = Math.floor(this.time * 20) % 2 === 0;
        ctx.fillStyle = rgba(flashPulse ? PALETTE.chiliCrimson : PALETTE.auroraPurple, 0.22 * alpha);
        ctx.fillRect(0, 0, width, height);
      }
      return;
    }

    if (spec.kind === 'hundred_pigeon_raid') {
      // 1. Dynamic High-Contrast Midnight-Gold Hero Backdrop Wash
      ctx.fillStyle = rgba('#0B102E', 0.34 * alpha);
      ctx.fillRect(0, 0, width, height);

      // 2. Full-Screen High-Velocity Diagonal Anime/Arcade Speed-Lines (white + gold + cyan!)
      const lineCount = 38;
      for (let l = 0; l < lineCount; l++) {
        const speed = 380 + (l % 5) * 110;
        const offset = (this.time * speed + l * 89) % (width + height + 120);
        const lx = Math.floor(width + 40 - offset);
        const ly = Math.floor(((l * 47) % (height + 80)) - 40);
        const len = 36 + (l % 4) * 26;
        const col =
          l % 3 === 0 ? PALETTE.zxWhite : l % 3 === 1 ? PALETTE.ultGold : PALETTE.sonicCyan;
        const steps = 6;
        for (let k = 0; k < steps; k++) {
          const sx = lx + k * Math.floor(len / steps);
          const sy = ly + k * Math.floor((len * 0.32) / steps);
          ctx.fillStyle = rgba(col, (l % 2 === 0 ? 0.65 : 0.42) * alpha);
          ctx.fillRect(sx, sy, Math.ceil(len / steps) + 1, l % 4 === 0 ? 2 : 1);
        }
      }

      // 3. Razor-Sharp Glowing Golden Diagonal Slash Lines (`斩击线`) slicing across entire screen!
      const slashCount = 10;
      for (let sl = 0; sl < slashCount; sl++) {
        const cycle = (this.time * 2.4 + sl * 0.31) % 1.0;
        if (cycle > 0.55) continue;
        const slAlpha = Math.sin((cycle / 0.55) * Math.PI) * alpha;
        const dirDown = sl % 2 === 0;
        const anchorX = Math.floor(((sl * 97 + 45) % Math.max(80, width - 40)) + 20);
        const anchorY = Math.floor(topSafeY + 24 + ((sl * 61) % Math.max(60, height - topSafeY - 48)));
        const spanX = isPortrait ? 130 : 210;
        const spanY = isPortrait ? 95 : 105;
        const x1 = anchorX - Math.floor(spanX * 0.5);
        const y1 = dirDown ? anchorY - Math.floor(spanY * 0.5) : anchorY + Math.floor(spanY * 0.5);
        const x2 = anchorX + Math.floor(spanX * 0.5);
        const y2 = dirDown ? anchorY + Math.floor(spanY * 0.5) : anchorY - Math.floor(spanY * 0.5);
        drawGoldenSlashLine(
          ctx,
          x1,
          y1,
          x2,
          y2,
          sl % 3 === 0 ? 5 : 4,
          sl % 3 === 0 ? PALETTE.sonicCyan : PALETTE.slashGold,
          slAlpha,
        );
      }

      // 4. Giant Luminous Golden Crown Pigeon King Hero Close-Up (scaled 3.2x!) with Radiant Wing-Aura & Lens-Flare!
      const kingT = Math.max(-0.08, Math.min(1.12, progress * 1.18 - 0.06));
      const kingX = Math.floor(-28 + kingT * (width + 64));
      const kingY = Math.floor(
        topSafeY + (isPortrait ? height * 0.24 : height * 0.36) + Math.sin(this.time * 6.5) * 14,
      );
      const auraPulse = 1 + 0.14 * Math.sin(this.time * 16);

      // Sweeping golden jetstream banner behind the Pigeon King
      ctx.fillStyle = rgba(PALETTE.ultGold, 0.26 * alpha);
      ctx.fillRect(Math.max(0, kingX - 160), kingY - 24, 160, 48);
      ctx.fillStyle = rgba(PALETTE.zxYellowLight, 0.38 * alpha);
      ctx.fillRect(Math.max(0, kingX - 120), kingY - 12, 120, 24);

      // Radiant golden wing-aura halo behind the 3.2x King
      const auraR = Math.floor(42 * auraPulse);
      ctx.fillStyle = rgba(PALETTE.ultGold, 0.32 * alpha);
      ctx.fillRect(kingX - auraR, kingY - Math.floor(auraR * 0.72), auraR * 2, Math.floor(auraR * 1.44));
      ctx.fillStyle = rgba(PALETTE.zxWhite, 0.44 * alpha);
      ctx.fillRect(kingX - Math.floor(auraR * 0.65), kingY - Math.floor(auraR * 0.45), Math.floor(auraR * 1.3), Math.floor(auraR * 0.9));

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(kingX, kingY);
      ctx.scale(3.2, 3.2);
      drawDivingPigeonSprite(ctx, 0, 0, this.time, true, 'cutlet', 1, true);
      ctx.restore();

      // Dazzling 4-point Golden-White Lens-Flare Glint on King's Golden Crown!
      const crownX = kingX + 12;
      const crownY = kingY - 22;
      const flareLen = Math.floor(26 * auraPulse);
      ctx.fillStyle = rgba(PALETTE.zxYellowLight, 0.85 * alpha);
      ctx.fillRect(crownX - flareLen, crownY - 1, flareLen * 2 + 1, 3);
      ctx.fillRect(crownX - 1, crownY - flareLen, 3, flareLen * 2 + 1);
      ctx.fillStyle = rgba(PALETTE.zxWhite, alpha);
      ctx.fillRect(crownX - Math.floor(flareLen * 0.65), crownY, Math.floor(flareLen * 1.3), 1);
      ctx.fillRect(crownX, crownY - Math.floor(flareLen * 0.65), 1, Math.floor(flareLen * 1.3));
      ctx.fillRect(crownX - 3, crownY - 3, 7, 7);

      // 5. 36 Sonic Pixel Worker Pigeons with 3-Step Translucent White/Cyan Afterimage Trails diving from ALL edges!
      const carryItems: ReadonlyArray<'cutlet' | 'sausage' | 'coin'> = ['sausage', 'cutlet', 'coin'];
      const pigeonCount = 36;
      for (let p = 0; p < pigeonCount; p++) {
        const lane = p % 4;
        const idxInLane = Math.floor(p / 4);
        const dirRight = lane % 2 === 0;
        const fromTop = lane >= 2;
        const loopT = ((progress * 2.15 + lane * 0.24 + idxInLane * 0.095) % 1.32) - 0.14;
        const dxSign = dirRight ? 1 : -1;
        const px = dirRight
          ? -32 + loopT * (width + 88)
          : width + 32 - loopT * (width + 88);
        const baseY = fromTop
          ? topSafeY + 14 + idxInLane * ((height - topSafeY) / 9)
          : height - 18 - idxInLane * ((height - topSafeY) / 9);
        const py = baseY + (fromTop ? 1 : -1) * loopT * (isPortrait ? 130 : 72);

        // 3-step translucent white/cyan pixel afterimage trails behind each sonic pigeon!
        for (let g = 3; g >= 1; g--) {
          const gx = Math.floor(px - dxSign * g * 10);
          const gy = Math.floor(py - (fromTop ? 1 : -1) * g * 4);
          ctx.fillStyle = rgba(g === 1 ? PALETTE.zxWhite : PALETTE.sonicCyan, (0.48 - g * 0.12) * alpha);
          ctx.fillRect(gx - 7, gy - 3, 14, 6);
          ctx.fillRect(gx - 4, gy - 6, 8, 3);
        }

        drawDivingPigeonSprite(
          ctx,
          px,
          py,
          this.time + p * 0.11,
          false,
          carryItems[p % 3],
          1,
          dirRight,
        );
      }

      // 6. Dense Swirling Pixel White-Feather Blizzard (`drawFeatherSprite`, 56 feathers across 100% screen!)
      for (let f = 0; f < 56; f++) {
        const fx = Math.floor(
          ((f * 53 + this.time * (120 + (f % 4) * 28) + Math.sin(this.time * 4.5 + f) * 22) %
            (width + 24)) -
            12,
        );
        const fy = Math.floor(
          topSafeY + ((f * 37 + this.time * (74 + (f % 3) * 22)) % Math.max(60, height - topSafeY)),
        );
        drawFeatherSprite(ctx, fx, fy, this.time * 7 + f, f % 4 === 0, f % 7 === 0 ? 2 : 1);
      }
      return;
    }

    // 4. `aurora_chip_nuke` — 🌌《冰火极光 · 芯片核爆》
    // 1. Full-Screen Luminous Violet (#C25BFF) + Cyan (#38E2F2) + Gold (#FFE41E) Tri-Color Aurora Starfield Galaxy!
    ctx.fillStyle = rgba(PALETTE.galaxyDeep, 0.72 * alpha);
    ctx.fillRect(0, topSafeY, width, height - topSafeY);

    // Sweeping full-height flowing tri-color aurora ribbons across ENTIRE viewport!
    const colW = 6;
    for (let x = 0; x < width; x += colW) {
      const w1 = Math.sin(x * 0.022 + this.time * 3.6);
      const w2 = Math.cos(x * 0.015 - this.time * 2.5);
      const w3 = Math.sin(x * 0.036 + this.time * 4.8);
      const bandTop = Math.floor(topSafeY + (w1 * 0.5 + 0.5) * (height * 0.24));
      const bandH = Math.floor((height - topSafeY) * (0.48 + (w2 * 0.5 + 0.5) * 0.36));

      ctx.fillStyle = rgba(PALETTE.auroraPurple, (0.22 + (w1 * 0.5 + 0.5) * 0.2) * alpha);
      ctx.fillRect(x, bandTop, colW, bandH);
      ctx.fillStyle = rgba(PALETTE.auroraCyan, (0.2 + (w2 * 0.5 + 0.5) * 0.2) * alpha);
      ctx.fillRect(x, bandTop + Math.floor(bandH * 0.28), colW, Math.floor(bandH * 0.52));
      if (w3 > 0.25) {
        ctx.fillStyle = rgba(PALETTE.zxYellow, 0.22 * w3 * alpha);
        ctx.fillRect(x, bandTop + Math.floor(bandH * 0.14), colW, Math.floor(bandH * 0.24));
      }
    }

    // 64 Twinkling Cosmic Galaxy Starfield Pixels across 100% of screen!
    for (let s = 0; s < 64; s++) {
      const sx = Math.floor((s * 71 + Math.sin(this.time * 1.4 + s) * 8 + width) % width);
      const sy = Math.floor(
        topSafeY + 4 + ((s * 53 + this.time * (14 + (s % 4) * 6)) % Math.max(60, height - topSafeY - 8)),
      );
      const twinkle = (Math.floor(this.time * 10) + s) % 3 === 0;
      ctx.fillStyle = twinkle
        ? PALETTE.zxWhite
        : s % 3 === 0
          ? PALETTE.auroraCyan
          : s % 3 === 1
            ? PALETTE.auroraPurple
            : PALETTE.meteorGold;
      if (twinkle && s % 4 === 0) {
        ctx.fillRect(sx - 2, sy, 5, 1);
        ctx.fillRect(sx, sy - 2, 1, 5);
      } else {
        ctx.fillRect(sx, sy, s % 5 === 0 ? 3 : 2, s % 5 === 0 ? 3 : 2);
      }
    }

    // 14 Diagonal Streaking Pixel Shooting Stars / Meteors (`drawShootingStarSprite`) across entire galaxy!
    for (let m = 0; m < 14; m++) {
      const loopT = (this.time * (0.75 + (m % 4) * 0.22) + m * 0.29) % 1.3;
      const mx = Math.floor(-24 + loopT * (width + 80));
      const my = Math.floor(
        topSafeY - 12 + ((m * 57) % Math.max(80, Math.floor(height * 0.65))) + loopT * (height * 0.52),
      );
      const mCol =
        m % 3 === 0 ? PALETTE.auroraCyan : m % 3 === 1 ? PALETTE.auroraPurple : PALETTE.meteorGold;
      drawShootingStarSprite(ctx, mx, my, 24 + (m % 3) * 10, mCol, alpha * 0.92, -0.82, -0.57);
    }

    // Climax: Colossal Full-Height Violet-Cyan-Gold Pixel Super Hyper-Beam slamming into Wallet & Revenue HUD!
    if (spec.climaxFired) {
      const targetX = Math.floor(
        (zones.hudRevenueRect.x +
          zones.hudRevenueRect.w * 0.5 +
          zones.hudWalletRect.x +
          zones.hudWalletRect.w * 0.5) *
          0.5,
      );
      const targetY = Math.floor(zones.hudWalletRect.y + zones.hudWalletRect.h * 0.5);
      const coreX = Math.floor(width * 0.5);
      const beamPulse = Math.floor(this.time * 24) % 2 === 0;
      const beamSteps = 32;

      for (let i = 0; i <= beamSteps; i++) {
        const t = i / beamSteps;
        const bx = Math.floor(coreX + (targetX - coreX) * t);
        const by = Math.floor(height - t * (height - targetY));
        const bw = Math.floor((1.15 - t * 0.2) * (beamPulse ? 56 : 44));
        ctx.fillStyle = rgba(PALETTE.auroraPurple, 0.55 * alpha);
        ctx.fillRect(bx - Math.floor(bw * 0.75), by - 6, Math.floor(bw * 1.5), 12);
        ctx.fillStyle = rgba(PALETTE.auroraCyan, 0.78 * alpha);
        ctx.fillRect(bx - Math.floor(bw * 0.45), by - 5, Math.floor(bw * 0.9), 10);
        ctx.fillStyle = rgba(PALETTE.lightningGold, 0.88 * alpha);
        ctx.fillRect(bx - Math.floor(bw * 0.24), by - 4, Math.floor(bw * 0.48), 8);
        ctx.fillStyle = PALETTE.zxWhite;
        ctx.fillRect(bx - 5, by - 4, 10, 8);
      }

      // Massive Supernova Impact Starburst on Top HUD Revenue/Wallet Bar!
      ctx.fillStyle = rgba(PALETTE.auroraCyan, 0.7 * alpha);
      ctx.fillRect(targetX - 42, Math.max(0, targetY - 14), 84, 28);
      ctx.fillStyle = rgba(PALETTE.lightningGold, 0.88 * alpha);
      ctx.fillRect(targetX - 28, Math.max(0, targetY - 10), 56, 20);
      ctx.fillStyle = PALETTE.zxWhite;
      ctx.fillRect(targetX - 16, Math.max(0, targetY - 6), 32, 12);
    }
  }

  /**
   * 🎆 Layer 2 Full-Screen Arcade Super-Art VFX & Frameless Elastic Typography (`z = 51, 76..78, 96`)!
   * ZERO clunky dark rectangular boxes — pure rotating sunburst rays, 0.16s white cut-in flash,
   * massive elastic-bouncing frameless multipliers, crystalline aurora chip lasers & climax RGB detonation!
   */
  private queueSpectacleLayer2(
    layout: StallLayout,
    zones: StallZoneBoxes,
    _snapshot: HudSnapshot,
    spec: SpectacleState,
  ): void {
    const def = SPECTACLE_DEFINITIONS[spec.kind] ?? SPECTACLE_DEFINITIONS.golden_oil_tower;
    const isPortrait = layout.orientation === 'portrait';
    const progress = Math.max(0, Math.min(1, spec.elapsed / Math.max(0.1, spec.duration)));
    const fadeIn = Math.min(1, spec.elapsed / 0.12);
    const fadeOut = Math.min(1, (spec.duration - spec.elapsed) / 0.24);
    const masterAlpha = Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));
    const pulse = Math.floor(this.time * 16) % 2 === 0;
    const climaxActive = Boolean(spec.climaxFired || progress >= 0.78);

    // ------------------------------------------------------------------------
    // A. Universal Full-Screen Rotating Radial Arcade Speed-Lines / Sunburst Rays (`z = 51`, below HUD `z = 55`)
    // ------------------------------------------------------------------------
    const rayPrimary =
      spec.kind === 'golden_oil_tower'
        ? PALETTE.dragonGold
        : spec.kind === 'chili_street_takeover'
          ? PALETTE.chiliCrimson
          : spec.kind === 'hundred_pigeon_raid'
            ? PALETTE.slashGold
            : PALETTE.auroraCyan;
    const raySecondary =
      spec.kind === 'golden_oil_tower'
        ? PALETTE.supernovaWhite
        : spec.kind === 'chili_street_takeover'
          ? PALETTE.auroraPurple
          : spec.kind === 'hundred_pigeon_raid'
            ? PALETTE.sonicCyan
            : PALETTE.auroraPurple;

    this.queueHdDraw(51, (hdCtx, metrics) => {
      const cw = this.canvas.width;
      const ch = this.canvas.height;
      const focalX = cw * 0.5;
      const focalY =
        spec.kind === 'golden_oil_tower'
          ? ch * 0.44
          : spec.kind === 'aurora_chip_nuke'
            ? ch * (isPortrait ? 0.36 : 0.42)
            : ch * 0.5;
      const outerR = Math.hypot(cw, ch) * 1.05;
      const rayCount = 28;
      const baseRot = this.time * (climaxActive ? 1.45 : 0.82);

      hdCtx.save();
      // Batch 1: 28 broad rotating arcade holy sunburst wedges across 100% viewport
      hdCtx.beginPath();
      for (let i = 0; i < rayCount; i++) {
        const a0 = baseRot + (i * Math.PI * 2) / rayCount;
        const halfW = (Math.PI / rayCount) * (i % 2 === 0 ? 0.42 : 0.24);
        hdCtx.moveTo(focalX, focalY);
        hdCtx.lineTo(focalX + Math.cos(a0 - halfW) * outerR, focalY + Math.sin(a0 - halfW) * outerR);
        hdCtx.lineTo(focalX + Math.cos(a0 + halfW) * outerR, focalY + Math.sin(a0 + halfW) * outerR);
        hdCtx.closePath();
      }
      hdCtx.fillStyle = rgba(rayPrimary, (climaxActive ? 0.2 : 0.13) * masterAlpha);
      hdCtx.fill();

      // Batch 2: Razor-sharp high-energy speed-line spikes radiating from outer edge inward
      hdCtx.beginPath();
      const speedCount = 32;
      const innerStart = Math.min(cw, ch) * (climaxActive ? 0.14 : 0.26);
      for (let i = 0; i < speedCount; i++) {
        const a = -baseRot * 1.35 + (i * Math.PI * 2) / speedCount;
        const jitter = ((i * 19) % 7) * 0.03;
        const rIn = innerStart * (0.75 + jitter * 4);
        const halfW = 0.011 + (i % 3) * 0.004;
        hdCtx.moveTo(focalX + Math.cos(a) * rIn, focalY + Math.sin(a) * rIn);
        hdCtx.lineTo(focalX + Math.cos(a - halfW) * outerR, focalY + Math.sin(a - halfW) * outerR);
        hdCtx.lineTo(focalX + Math.cos(a + halfW) * outerR, focalY + Math.sin(a + halfW) * outerR);
        hdCtx.closePath();
      }
      hdCtx.fillStyle = rgba(raySecondary, (climaxActive ? 0.22 : 0.14) * masterAlpha);
      hdCtx.fill();

      // Subtle central radial starburst glow
      if (typeof hdCtx.createRadialGradient === 'function') {
        const glowR = Math.min(cw, ch) * (climaxActive ? 0.62 : 0.44);
        const rg = hdCtx.createRadialGradient(focalX, focalY, 0, focalX, focalY, glowR);
        rg.addColorStop(0, rgba(PALETTE.supernovaWhite, (climaxActive ? 0.28 : 0.14) * masterAlpha));
        rg.addColorStop(0.45, rgba(rayPrimary, (climaxActive ? 0.16 : 0.09) * masterAlpha));
        rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        hdCtx.fillStyle = rg;
        hdCtx.fillRect(0, 0, cw, ch);
      }

      // Extra razor-sharp HD diagonal motion slash streaks for `hundred_pigeon_raid`!
      if (spec.kind === 'hundred_pigeon_raid') {
        hdCtx.lineWidth = Math.max(1.5, 1.8 * metrics.dpr);
        for (let k = 0; k < 14; k++) {
          const t = (this.time * (2.6 + (k % 3) * 0.8) + k * 0.19) % 1.25;
          const x0 = cw * (1.1 - t * 1.35);
          const y0 = ch * (((k * 37) % 100) / 100);
          const len = cw * (0.16 + (k % 3) * 0.08);
          hdCtx.strokeStyle = rgba(
            k % 2 === 0 ? PALETTE.zxWhite : PALETTE.sonicCyan,
            0.48 * masterAlpha,
          );
          hdCtx.beginPath();
          hdCtx.moveTo(x0, y0);
          hdCtx.lineTo(x0 + len, y0 + len * 0.24);
          hdCtx.stroke();
        }
      }
      hdCtx.restore();
    });

    // ------------------------------------------------------------------------
    // B. Frameless Glowing Top Spectacle Super-Art Title (`z = 76`, NO Black Box!)
    // ------------------------------------------------------------------------
    const titleY = zones.hudBar.h + (isPortrait ? 20 : 17);
    const titleStr = `${def.icon} ${spec.title || def.name}`;

    this.queueHdDraw(76, (hdCtx, metrics) => {
      hdCtx.save();
      hdCtx.globalAlpha = masterAlpha;

      // Soft horizontal luminous neon flare streak behind frameless title (zero hard box!)
      const cxPx = (layout.width * 0.5 + metrics.shakeX) * metrics.scaleX;
      const cyPx = (titleY + metrics.shakeY) * metrics.scaleY;
      const flareHalfW = Math.round((isPortrait ? 168 : 240) * metrics.scaleX);
      const flareH = Math.round((isPortrait ? 20 : 18) * metrics.scaleY);

      if (typeof hdCtx.createLinearGradient === 'function') {
        const streak = hdCtx.createLinearGradient(cxPx - flareHalfW, cyPx, cxPx + flareHalfW, cyPx);
        streak.addColorStop(0, rgba(def.accentColor, 0));
        streak.addColorStop(0.24, rgba(def.secondaryColor, 0.28));
        streak.addColorStop(0.5, rgba(def.accentColor, 0.44));
        streak.addColorStop(0.76, rgba(def.secondaryColor, 0.28));
        streak.addColorStop(1, rgba(def.accentColor, 0));
        hdCtx.fillStyle = streak;
        hdCtx.fillRect(cxPx - flareHalfW, cyPx - flareH * 0.5, flareHalfW * 2, flareH);

        // Razor-thin shimmering white-gold horizontal light-ray core
        const coreGrad = hdCtx.createLinearGradient(cxPx - flareHalfW, cyPx, cxPx + flareHalfW, cyPx);
        coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
        coreGrad.addColorStop(0.5, rgba(PALETTE.zxWhite, 0.85));
        coreGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        hdCtx.fillStyle = coreGrad;
        hdCtx.fillRect(cxPx - flareHalfW, cyPx + flareH * 0.42, flareHalfW * 2, Math.max(1.5, 1.5 * metrics.dpr));
      }

      const entrySlide = spec.elapsed < 0.22 ? 1 + (1 - spec.elapsed / 0.22) * 0.22 : 1;
      drawHdText(hdCtx, titleStr, layout.width * 0.5, titleY, metrics, {
        size: isPortrait ? 16 : 15.5,
        minCssSize: 17.5,
        maxWidth: layout.width - 20,
        gradientColors: [PALETTE.supernovaWhite, pulse ? PALETTE.zxYellowLight : def.accentColor],
        outlineColor: '#14030E',
        outlineWidth: 5.5,
        innerOutlineColor: def.secondaryColor,
        innerOutlineWidth: 1.5,
        glowColor: def.accentColor,
        glowBlur: 14,
        scaleX: entrySlide,
        scaleY: entrySlide,
        align: 'center',
        baseline: 'middle',
      });
      hdCtx.restore();
    });

    // ------------------------------------------------------------------------
    // C. Spectacle-Specific Frameless / Crystalline Layer 2 Super-Art (`z = 77`)
    // ------------------------------------------------------------------------
    if (spec.kind === 'chili_street_takeover') {
      // Frameless neon-glowing `🌶️×8` chain pops (NO dark rectangular boxes!)
      const chainVal = Math.max(1, Math.min(8, 1 + spec.step));
      this.queueHdDraw(77, (hdCtx, metrics) => {
        hdCtx.save();
        hdCtx.globalAlpha = masterAlpha;
        for (let s = 0; s < layout.customerSlots.length; s++) {
          const slot = layout.customerSlots[s];
          const tx = slot.x + slot.w * 0.5;
          const ty =
            slot.y + (isPortrait ? 16 : 14) + Math.sin(this.time * 11 + s * 1.6) * 5;
          const slotMult = Math.min(8, chainVal + (s % 2));
          const popScale = 1 + 0.14 * Math.abs(Math.sin(this.time * 9 + s));
          const tilt = (s === 0 ? -0.08 : s === 2 ? 0.08 : 0.04) * Math.cos(this.time * 6 + s);

          drawHdText(hdCtx, `🌶️×${slotMult}!`, tx, ty, metrics, {
            size: isPortrait ? 17.5 : 16.5,
            minCssSize: 18,
            maxWidth: slot.w,
            gradientColors: [PALETTE.zxWhite, pulse ? PALETTE.zxYellow : PALETTE.chiliCrimson],
            outlineColor: '#2B030F',
            outlineWidth: 4.8,
            innerOutlineColor: PALETTE.chiliCrimson,
            innerOutlineWidth: 1.5,
            glowColor: PALETTE.chiliCrimson,
            glowBlur: 13,
            rotation: tilt,
            scaleX: popScale,
            scaleY: popScale,
            align: 'center',
            baseline: 'middle',
          });
        }
        hdCtx.restore();
      });
    } else if (spec.kind === 'hundred_pigeon_raid') {
      // Frameless glowing comic crit bursts (`💥暴击!` / `👑掠金!` / `⚡音速斩!`) — NO dark boxes!
      const labels = ['💥暴击!', '👑掠金!', '⚡音速斩!'];
      this.queueHdDraw(77, (hdCtx, metrics) => {
        hdCtx.save();
        hdCtx.globalAlpha = masterAlpha;
        for (let s = 0; s < layout.customerSlots.length; s++) {
          const slot = layout.customerSlots[s];
          const bx = slot.x + slot.w * 0.5;
          const by =
            slot.y + (isPortrait ? 18 : 16) + Math.sin(this.time * 13 + s * 2.1) * 6;
          const popScale = 1 + 0.16 * Math.abs(Math.sin(this.time * 10 + s * 1.4));
          const tilt = s === 0 ? -0.09 : s === 2 ? 0.09 : -0.03;

          drawHdText(hdCtx, labels[s % labels.length], bx, by, metrics, {
            size: isPortrait ? 15.5 : 15,
            minCssSize: 16,
            maxWidth: slot.w + 16,
            gradientColors: [PALETTE.zxWhite, s % 2 === 0 ? PALETTE.ultGold : PALETTE.sonicCyan],
            outlineColor: '#260405',
            outlineWidth: 4.6,
            innerOutlineColor: PALETTE.zxRedLight,
            innerOutlineWidth: 1.4,
            glowColor: s % 2 === 0 ? PALETTE.ultGold : PALETTE.sonicCyan,
            glowBlur: 12,
            rotation: tilt,
            scaleX: popScale,
            scaleY: popScale,
            align: 'center',
            baseline: 'middle',
          });
        }
        hdCtx.restore();
      });
    } else if (spec.kind === 'aurora_chip_nuke') {
      // 6 Glowing Build Chips in a Majestic Radiant Curved Arc + Multi-Color Intersecting Laser Beams
      // + Expanding Step Shockwave + Colossal Climax Super Hyper-Beam into hudWalletRect / hudRevenueRect!
      const cards =
        spec.featuredCards && spec.featuredCards.length > 0
          ? spec.featuredCards.slice(0, 6)
          : [
              { id: 'blaze_overclock' as const, level: 2, multContribution: 2.5 },
              { id: 'spice_devil_fever' as const, level: 2, multContribution: 3.0 },
              { id: 'side_iced_combo' as const, level: 3, multContribution: 4.0 },
            ];
      const count = cards.length;
      const gap = isPortrait ? 6 : 12;
      const cardW = isPortrait
        ? Math.min(54, Math.floor((layout.width - 20 - (count - 1) * gap) / count))
        : Math.min(78, Math.floor((layout.width - 52 - (count - 1) * gap) / count));
      const cardH = isPortrait ? 74 : 72;
      const totalW = count * cardW + (count - 1) * gap;
      const startX = Math.floor((layout.width - totalW) * 0.5);
      const baseRowY = Math.floor(layout.height * (isPortrait ? 0.28 : 0.31));
      const activeIdx = Math.min(count - 1, Math.max(0, spec.step));

      // Compute curved radiant arc positions for each chip
      const chipCenters: Array<{ x: number; y: number; cx: number; cy: number; cw: number; ch: number; slamming: boolean; charged: boolean }> = [];
      for (let i = 0; i < count; i++) {
        const frac = count > 1 ? i / (count - 1) : 0.5;
        const arcLift = -Math.sin(frac * Math.PI) * (isPortrait ? 14 : 18);
        const isSlamming = i === activeIdx && !climaxActive;
        const isCharged = i < activeIdx || climaxActive;
        const hoverBob = Math.sin(this.time * 5.2 + i * 0.9) * 2.5;
        const slamLift = isSlamming ? -9 : isCharged ? -3 : 0;
        const extra = isSlamming ? 5 : 0;
        const cx = startX + i * (cardW + gap) - extra * 0.5;
        const cy = baseRowY + arcLift + slamLift + hoverBob - extra * 0.5;
        const cw = cardW + extra;
        const ch = cardH + extra;
        chipCenters.push({
          x: cx + cw * 0.5,
          y: cy + ch * 0.5,
          cx,
          cy,
          cw,
          ch,
          slamming: isSlamming,
          charged: isCharged,
        });
      }

      const laserColors = [PALETTE.auroraPurple, PALETTE.auroraCyan, PALETTE.zxYellow];
      const nexusX = layout.width * 0.5;
      const nexusY = layout.height * (isPortrait ? 0.52 : 0.62);
      const hudTargetX =
        (zones.hudWalletRect.x +
          zones.hudWalletRect.w * 0.5 +
          zones.hudRevenueRect.x +
          zones.hudRevenueRect.w * 0.5) *
        0.5;
      const hudTargetY = zones.hudWalletRect.y + zones.hudWalletRect.h * 0.5;
      const stepPulseFrac = this.spectacleStepPulseTimer / 0.36;

      this.queueHdDraw(77, (hdCtx, metrics) => {
        hdCtx.save();
        hdCtx.globalAlpha = masterAlpha;

        const toPxX = (lx: number) => (lx + metrics.shakeX) * metrics.scaleX;
        const toPxY = (ly: number) => (ly + metrics.shakeY) * metrics.scaleY;

        // 1) High-Energy Multi-Color Intersecting Laser Beams crisscrossing between active chips & across full screen!
        const drawLaserBeam = (
          x1: number,
          y1: number,
          x2: number,
          y2: number,
          col: string,
          widthLogical: number,
          beamAlpha = 0.92,
        ) => {
          const px1 = toPxX(x1);
          const py1 = toPxY(y1);
          const px2 = toPxX(x2);
          const py2 = toPxY(y2);
          hdCtx.save();
          hdCtx.lineCap = 'round';
          // Outer neon plasma bloom
          hdCtx.strokeStyle = rgba(col, 0.36 * beamAlpha);
          hdCtx.lineWidth = Math.max(4, widthLogical * 2.8 * metrics.scale);
          hdCtx.beginPath();
          hdCtx.moveTo(px1, py1);
          hdCtx.lineTo(px2, py2);
          hdCtx.stroke();
          // Mid vivid laser hue
          hdCtx.strokeStyle = rgba(col, 0.88 * beamAlpha);
          hdCtx.lineWidth = Math.max(2, widthLogical * 1.4 * metrics.scale);
          hdCtx.beginPath();
          hdCtx.moveTo(px1, py1);
          hdCtx.lineTo(px2, py2);
          hdCtx.stroke();
          // Blazing white-hot laser core
          hdCtx.strokeStyle = rgba(PALETTE.zxWhite, 0.96 * beamAlpha);
          hdCtx.lineWidth = Math.max(1.2, widthLogical * 0.52 * metrics.scale);
          hdCtx.beginPath();
          hdCtx.moveTo(px1, py1);
          hdCtx.lineTo(px2, py2);
          hdCtx.stroke();
          hdCtx.restore();
        };

        // Inter-chip crisscrossing laser network
        const litCount = climaxActive ? count : Math.max(1, activeIdx + 1);
        for (let i = 0; i < litCount; i++) {
          const a = chipCenters[i];
          const col = laserColors[i % laserColors.length];
          // Connect every active chip to the next active chip AND diagonal cross-links!
          if (i + 1 < litCount) {
            const b = chipCenters[i + 1];
            drawLaserBeam(a.x, a.y, b.x, b.y, col, 2.2, 0.9);
          }
          if (i + 2 < litCount) {
            const c = chipCenters[i + 2];
            drawLaserBeam(a.x, a.y, c.x, c.y, laserColors[(i + 1) % 3], 1.6, 0.68);
          }
          // Fire diagonal full-screen energy beams from each charged chip through the nexus!
          const beamEndX = climaxActive
            ? nexusX
            : a.x + (nexusX - a.x) * 1.9 + Math.sin(this.time * 8 + i) * 24;
          const beamEndY = climaxActive ? nexusY : layout.height + 16;
          drawLaserBeam(a.x, a.y, beamEndX, beamEndY, col, climaxActive ? 3.0 : 2.1, climaxActive ? 1 : 0.72);
        }

        // 2) Step Collision Expanding Neon Ring Shockwave around the active slamming chip!
        const slamChip = chipCenters[activeIdx];
        if (slamChip && (stepPulseFrac > 0.02 || !climaxActive)) {
          const ringT = stepPulseFrac > 0.02 ? 1 - stepPulseFrac : (this.time * 2.4) % 1;
          const rPx = (14 + ringT * 92) * metrics.scale;
          const rAlpha = Math.max(0, (1 - ringT) * 0.92);
          const scx = toPxX(slamChip.x);
          const scy = toPxY(slamChip.y);
          hdCtx.strokeStyle = rgba(laserColors[activeIdx % 3], rAlpha);
          hdCtx.lineWidth = Math.max(2, 4.5 * metrics.scale * (1 - ringT * 0.4));
          hdCtx.beginPath();
          hdCtx.arc(scx, scy, rPx, 0, Math.PI * 2);
          hdCtx.stroke();
          hdCtx.strokeStyle = rgba(PALETTE.zxWhite, rAlpha * 0.9);
          hdCtx.lineWidth = Math.max(1.2, 1.8 * metrics.scale);
          hdCtx.beginPath();
          hdCtx.arc(scx, scy, rPx * 0.78, 0, Math.PI * 2);
          hdCtx.stroke();
        }

        // 3) Climax Colossal Full-Height Violet-Cyan-Gold Super Hyper-Beam slamming into HUD Wallet & Revenue!
        if (climaxActive) {
          const pulseW = pulse ? 18 : 14;
          drawLaserBeam(nexusX, layout.height, hudTargetX, hudTargetY, PALETTE.auroraPurple, pulseW, 0.95);
          drawLaserBeam(nexusX, layout.height, hudTargetX, hudTargetY, PALETTE.auroraCyan, pulseW * 0.62, 0.98);
          drawLaserBeam(nexusX, layout.height, hudTargetX, hudTargetY, PALETTE.lightningGold, pulseW * 0.34, 1);

          // Glowing Singularity Convergence Orb & HUD Impact Nova
          if (typeof hdCtx.createRadialGradient === 'function') {
            const hpx = toPxX(hudTargetX);
            const hpy = toPxY(hudTargetY);
            const novaR = 46 * metrics.scale;
            const nova = hdCtx.createRadialGradient(hpx, hpy, 0, hpx, hpy, novaR);
            nova.addColorStop(0, rgba(PALETTE.zxWhite, 0.95));
            nova.addColorStop(0.38, rgba(PALETTE.lightningGold, 0.65));
            nova.addColorStop(0.75, rgba(PALETTE.auroraCyan, 0.35));
            nova.addColorStop(1, 'rgba(0, 0, 0, 0)');
            hdCtx.fillStyle = nova;
            hdCtx.fillRect(hpx - novaR, hpy - novaR, novaR * 2, novaR * 2);
          }
        }

        // 4) Gleaming Translucent Crystalline Neon Chip Frames (ZERO muddy dark slate!)
        for (let i = 0; i < count; i++) {
          const item = cards[i];
          const pos = chipCenters[i];
          const cardDef = ROGUE_CARD_MAP[item.id];
          const chipCol = laserColors[i % laserColors.length];
          const px = Math.round(toPxX(pos.cx));
          const py = Math.round(toPxY(pos.cy));
          const pw = Math.round(pos.cw * metrics.scaleX);
          const ph = Math.round(pos.ch * metrics.scaleY);

          hdCtx.save();
          // Outer neon crystalline surge halo
          hdCtx.shadowColor = pos.slamming ? PALETTE.zxWhite : chipCol;
          hdCtx.shadowBlur = Math.max(6, (pos.slamming ? 20 : pos.charged ? 14 : 8) * metrics.dpr);

          // Translucent crystalline gradient body (luminous glass, zero muddy slate!)
          if (typeof hdCtx.createLinearGradient === 'function') {
            const cg = hdCtx.createLinearGradient(px, py, px + pw, py + ph);
            if (pos.slamming) {
              cg.addColorStop(0, rgba(PALETTE.auroraCyan, 0.62));
              cg.addColorStop(0.5, rgba(PALETTE.auroraPurple, 0.72));
              cg.addColorStop(1, rgba(PALETTE.lightningGold, 0.62));
            } else if (pos.charged) {
              cg.addColorStop(0, rgba(PALETTE.auroraPurple, 0.56));
              cg.addColorStop(1, rgba(PALETTE.auroraCyan, 0.44));
            } else {
              cg.addColorStop(0, rgba('#401A7A', 0.46));
              cg.addColorStop(1, rgba('#154566', 0.4));
            }
            hdCtx.fillStyle = cg;
          } else {
            hdCtx.fillStyle = rgba(pos.slamming ? PALETTE.auroraPurple : '#351866', 0.58);
          }
          hdCtx.fillRect(px, py, pw, ph);

          // Diagonal translucent crystal specular sheen
          hdCtx.shadowBlur = 0;
          hdCtx.fillStyle = rgba(PALETTE.zxWhite, pos.slamming ? 0.28 : 0.16);
          hdCtx.beginPath();
          hdCtx.moveTo(px + pw * 0.12, py);
          hdCtx.lineTo(px + pw * 0.52, py);
          hdCtx.lineTo(px + pw * 0.18, py + ph);
          hdCtx.lineTo(px, py + ph);
          hdCtx.closePath();
          hdCtx.fill();

          // Luminous crystalline double neon border
          hdCtx.strokeStyle = pos.slamming
            ? PALETTE.zxWhite
            : pos.charged
              ? PALETTE.lightningGold
              : PALETTE.auroraCyan;
          hdCtx.lineWidth = Math.max(1.5, (pos.slamming ? 2.6 : 1.8) * metrics.dpr);
          hdCtx.strokeRect(px, py, pw, ph);
          hdCtx.restore();

          // Card Icon
          drawHdText(hdCtx, cardDef?.icon ?? '✨', pos.cx + pos.cw * 0.5, pos.cy + pos.ch * 0.27, metrics, {
            size: 16,
            minCssSize: 16,
            maxLogicalHeight: pos.ch * 0.34,
            color: PALETTE.zxWhite,
            outlineColor: '#120624',
            outlineWidth: 2.6,
            glowColor: chipCol,
            glowBlur: 8,
            align: 'center',
            baseline: 'middle',
          });

          // Stars (`★`/`★★`/`★★★`)
          const stars = '★'.repeat(Math.max(1, Math.min(3, item.level || 1)));
          drawHdText(hdCtx, stars, pos.cx + pos.cw * 0.5, pos.cy + pos.ch * 0.54, metrics, {
            size: isPortrait ? 8.5 : 8,
            minCssSize: 11,
            maxLogicalHeight: 11,
            maxWidth: pos.cw - 6,
            color: PALETTE.zxYellowLight,
            outlineColor: '#260814',
            outlineWidth: 2.0,
            align: 'center',
            baseline: 'middle',
          });

          // Card Mult Contribution (`×2.5`, `×6`)
          drawHdText(
            hdCtx,
            formatMult(Math.max(1.2, item.multContribution || 2)),
            pos.cx + pos.cw * 0.5,
            pos.cy + pos.ch * 0.8,
            metrics,
            {
              size: isPortrait ? 11.5 : 10.5,
              minCssSize: 13.5,
              maxLogicalHeight: 15,
              maxWidth: pos.cw - 6,
              color: pos.slamming ? PALETTE.zxWhite : PALETTE.zxYellowLight,
              outlineColor: '#0A0618',
              outlineWidth: 2.8,
              glowColor: PALETTE.auroraCyan,
              glowBlur: 7,
              align: 'center',
              baseline: 'middle',
            },
          );
        }
        hdCtx.restore();
      });
    }

    // ------------------------------------------------------------------------
    // D. MASSIVE Frameless Elastic-Bouncing Central Multiplier (`z = 78`, NO Black Box!)
    // ------------------------------------------------------------------------
    const multCenterX =
      spec.kind === 'golden_oil_tower' && !isPortrait
        ? layout.width * 0.74
        : layout.width * 0.5;
    const multCenterY =
      spec.kind === 'aurora_chip_nuke'
        ? layout.height * (isPortrait ? 0.56 : 0.68)
        : spec.kind === 'golden_oil_tower' && !isPortrait
          ? layout.height * 0.46
          : layout.height * (isPortrait ? 0.47 : 0.52);

    const multStr = `${formatMult(Math.max(1, spec.currentMult || 1))}!`;
    const payoutStr =
      spec.accumulatedPayout > 0
        ? `${formatCNDelta(spec.accumulatedPayout, true)}!`
        : climaxActive
          ? '★ 终极核爆! ★'
          : `连段蓄力 ${spec.step}/${Math.max(1, spec.maxSteps)}`;

    // Elastic spring bounce on every `spectacle.step` increment + rhythmic climax pulse!
    let elasticScale = 1 + (climaxActive ? 0.08 : 0.04) * Math.abs(Math.sin(this.time * 12));
    if (this.spectacleStepPulseTimer > 0) {
      const st = 1 - this.spectacleStepPulseTimer / 0.36;
      elasticScale *= 1 + 0.38 * Math.exp(-st * 6.5) * Math.cos(st * Math.PI * 3);
    }
    const comicTilt = Math.sin(this.time * 7.2) * 0.064; // subtle ±3.7° comic tilt!

    this.queueHdDraw(78, (hdCtx, metrics) => {
      hdCtx.save();
      hdCtx.globalAlpha = masterAlpha;

      const mPxX = (multCenterX + metrics.shakeX) * metrics.scaleX;
      const mPxY = (multCenterY + metrics.shakeY) * metrics.scaleY;

      // Radiant frameless sunburst halo glow behind the massive multiplier (ZERO black rectangle!)
      if (typeof hdCtx.createRadialGradient === 'function') {
        const haloR = (isPortrait ? 96 : 112) * metrics.scale * Math.min(1.25, elasticScale);
        const halo = hdCtx.createRadialGradient(mPxX, mPxY, 0, mPxX, mPxY, haloR);
        halo.addColorStop(0, rgba(PALETTE.supernovaWhite, 0.38));
        halo.addColorStop(0.32, rgba(def.accentColor, 0.34));
        halo.addColorStop(0.68, rgba(def.secondaryColor, 0.14));
        halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        hdCtx.fillStyle = halo;
        hdCtx.fillRect(mPxX - haloR, mPxY - haloR, haloR * 2, haloR * 2);
      }

      // Rotating radiant flare spikes behind the massive multiplier
      const spikeCount = 12;
      const spikeR = (isPortrait ? 72 : 84) * metrics.scale * Math.min(1.2, elasticScale);
      hdCtx.beginPath();
      for (let i = 0; i < spikeCount; i++) {
        const a = this.time * 2.4 + (i * Math.PI * 2) / spikeCount;
        const rTip = i % 2 === 0 ? spikeR : spikeR * 0.68;
        hdCtx.moveTo(mPxX, mPxY);
        hdCtx.lineTo(mPxX + Math.cos(a - 0.06) * rTip, mPxY + Math.sin(a - 0.06) * rTip);
        hdCtx.lineTo(mPxX + Math.cos(a + 0.06) * rTip, mPxY + Math.sin(a + 0.06) * rTip);
        hdCtx.closePath();
      }
      hdCtx.fillStyle = rgba(pulse ? PALETTE.zxYellowLight : def.accentColor, 0.28);
      hdCtx.fill();

      // MASSIVE Frameless Arcade Multiplier (`38–42` logical px, ultra-thick dark outline, inner highlight, glow & tilt!)
      const multMaxW = isPortrait
        ? layout.width - 42
        : spec.kind === 'golden_oil_tower'
          ? layout.width * 0.36
          : layout.width * 0.48;
      drawHdText(hdCtx, multStr, multCenterX, multCenterY, metrics, {
        size: isPortrait ? 38 : 42,
        minCssSize: 38,
        maxWidth: multMaxW,
        gradientColors: [
          PALETTE.supernovaWhite,
          spec.kind === 'aurora_chip_nuke'
            ? pulse
              ? PALETTE.auroraCyan
              : PALETTE.zxYellow
            : pulse
              ? PALETTE.zxYellowLight
              : def.accentColor,
        ],
        outlineColor: '#1A020C',
        outlineWidth: 7.5,
        innerOutlineColor: def.secondaryColor,
        innerOutlineWidth: 2.2,
        glowColor: def.accentColor,
        glowBlur: 18,
        rotation: comicTilt,
        scaleX: elasticScale,
        scaleY: elasticScale,
        align: 'center',
        baseline: 'middle',
      });

      // Concise frameless glowing payout / climax tag tucked cleanly beneath multiplier
      const subOffsetY = isPortrait ? 30 : 32;
      drawHdText(hdCtx, payoutStr, multCenterX, multCenterY + subOffsetY, metrics, {
        size: isPortrait ? 15 : 14.5,
        minCssSize: 16,
        maxWidth: multMaxW,
        gradientColors: [PALETTE.zxWhite, PALETTE.zxYellow],
        outlineColor: '#14030E',
        outlineWidth: 4.5,
        glowColor: PALETTE.ultGold,
        glowBlur: 12,
        scaleX: Math.min(1.18, 0.96 + (elasticScale - 1) * 0.5),
        scaleY: Math.min(1.18, 0.96 + (elasticScale - 1) * 0.5),
        align: 'center',
        baseline: 'middle',
      });

      hdCtx.restore();
    });

    // ------------------------------------------------------------------------
    // E. Universal 0.16s Full-Screen White Cut-In Flash & Climax Nuclear Detonation (`z = 96`)
    // ------------------------------------------------------------------------
    const inEntryFlash = spec.elapsed < 0.16;
    if (inEntryFlash || climaxActive) {
      this.queueHdDraw(96, (hdCtx, metrics) => {
        const cw = this.canvas.width;
        const ch = this.canvas.height;
        const cx = cw * 0.5;
        const cy = ch * 0.5;
        const maxR = Math.hypot(cx, cy);

        hdCtx.save();

        // 1) 0.16s Full-Screen White-Gold Cut-In Flash + Diagonal Anime Impact Rays!
        if (inEntryFlash) {
          const entryAlpha = Math.max(0, (1 - spec.elapsed / 0.16) * 0.88);
          hdCtx.fillStyle = rgba(lerpColor('#FFFFFF', def.accentColor, 0.2), entryAlpha);
          hdCtx.fillRect(0, 0, cw, ch);

          // Crisp diagonal anime cut-in impact shards across full viewport!
          hdCtx.beginPath();
          for (let r = 0; r < 12; r++) {
            const a = (r * Math.PI * 2) / 12 + 0.28;
            const halfW = r % 2 === 0 ? 0.045 : 0.022;
            hdCtx.moveTo(cx, cy);
            hdCtx.lineTo(cx + Math.cos(a - halfW) * maxR * 1.1, cy + Math.sin(a - halfW) * maxR * 1.1);
            hdCtx.lineTo(cx + Math.cos(a + halfW) * maxR * 1.1, cy + Math.sin(a + halfW) * maxR * 1.1);
            hdCtx.closePath();
          }
          hdCtx.fillStyle = rgba(PALETTE.zxWhite, Math.min(1, entryAlpha * 1.15));
          hdCtx.fill();
        }

        // 2) Climax Nuclear Detonation: Expanding Double Shockwave Ring + 0.16s White-Gold Blast Flash + RGB Chromatic Aberration!
        if (climaxActive) {
          const climaxStart = spec.duration * 0.78;
          const climaxAge = Math.max(
            0,
            this.spectacleClimaxFlashTimer > 0
              ? 0.36 - this.spectacleClimaxFlashTimer
              : spec.elapsed - climaxStart,
          );
          const climaxP = Math.max(0, Math.min(1, (progress - 0.76) / 0.24));

          // 2a. Full-Screen Expanding Double Shockwave Ring
          const ringR1 = maxR * (0.06 + climaxP * 1.12);
          const ringAlpha = Math.max(0, (1 - climaxP * 0.85) * masterAlpha);
          if (ringAlpha > 0.02) {
            // Primary outer white-gold shockwave ring
            hdCtx.beginPath();
            hdCtx.arc(cx, cy, ringR1, 0, Math.PI * 2);
            hdCtx.strokeStyle = rgba(def.accentColor, ringAlpha * 0.65);
            hdCtx.lineWidth = Math.max(8, 22 * metrics.scale * (1 - climaxP * 0.45));
            hdCtx.stroke();

            hdCtx.beginPath();
            hdCtx.arc(cx, cy, ringR1, 0, Math.PI * 2);
            hdCtx.strokeStyle = rgba(PALETTE.zxWhite, ringAlpha * 0.96);
            hdCtx.lineWidth = Math.max(3, 6 * metrics.scale * (1 - climaxP * 0.3));
            hdCtx.stroke();

            // Secondary trailing inner shockwave ring
            const ringR2 = Math.max(12, ringR1 * 0.72);
            hdCtx.beginPath();
            hdCtx.arc(cx, cy, ringR2, 0, Math.PI * 2);
            hdCtx.strokeStyle = rgba(def.secondaryColor, ringAlpha * 0.78);
            hdCtx.lineWidth = Math.max(4, 11 * metrics.scale * (1 - climaxP * 0.4));
            hdCtx.stroke();
          }

          // 2b. 0.16s White-Gold Supernova Blast Flash!
          if (climaxAge < 0.16) {
            const blastAlpha = Math.max(0, (1 - climaxAge / 0.16) * 0.86);
            hdCtx.fillStyle = rgba(lerpColor('#FFFFFF', PALETTE.zxYellowLight, 0.25), blastAlpha);
            hdCtx.fillRect(0, 0, cw, ch);
          }

          // 2c. Neon Chromatic Aberration Flash (RGB split strobe: offset Cyan -3px & Magenta +3px!)
          const chromaStrength =
            climaxAge < 0.36
              ? (1 - climaxAge / 0.36) * 0.85
              : (0.28 + 0.16 * Math.sin(this.time * 36)) * (1 - climaxP * 0.6);
          if (chromaStrength > 0.05) {
            const shiftPx = Math.max(2, Math.round(3 * metrics.scale));

            // Offset Cyan (-3px) & Magenta (+3px) shockwave echo rings
            hdCtx.lineWidth = Math.max(2.5, 5.5 * metrics.scale);
            hdCtx.strokeStyle = rgba(PALETTE.chromaCyan, chromaStrength * 0.78);
            hdCtx.beginPath();
            hdCtx.arc(cx - shiftPx, cy, ringR1 * 0.98, 0, Math.PI * 2);
            hdCtx.stroke();

            hdCtx.strokeStyle = rgba(PALETTE.chromaMagenta, chromaStrength * 0.78);
            hdCtx.beginPath();
            hdCtx.arc(cx + shiftPx, cy, ringR1 * 1.02, 0, Math.PI * 2);
            hdCtx.stroke();

            // Offset Cyan & Magenta horizontal kinetic strobe streaks + screen-edge RGB bars!
            const edgeW = Math.max(4, Math.round(5 * metrics.scale));
            hdCtx.fillStyle = rgba(PALETTE.chromaCyan, chromaStrength * 0.42);
            hdCtx.fillRect(0, 0, edgeW, ch);
            hdCtx.fillStyle = rgba(PALETTE.chromaMagenta, chromaStrength * 0.42);
            hdCtx.fillRect(cw - edgeW, 0, edgeW, ch);

            for (let s = 0; s < 5; s++) {
              const sy = ch * (0.14 + s * 0.18) + Math.sin(this.time * 42 + s) * 8 * metrics.scale;
              const sh = Math.max(2, 3 * metrics.scale);
              hdCtx.fillStyle = rgba(PALETTE.chromaCyan, chromaStrength * 0.32);
              hdCtx.fillRect(0, sy - shiftPx * 0.5, cw, sh);
              hdCtx.fillStyle = rgba(PALETTE.chromaMagenta, chromaStrength * 0.32);
              hdCtx.fillRect(0, sy + shiftPx * 0.5, cw, sh);
            }
          }
        }

        hdCtx.restore();
      });
    }
  }

  // ==========================================================================
  // 9. v3.0 CHAIN FX, PARTICLES, SERVE ARCS, AVALANCHES, BANNERS & TOP HUD
  // ==========================================================================

  /**
   * Draw glowing dotted pixel energy beams (`chain_link` FX) tracing from the exact
   * card tile in `chainBar` straight to the triggered fryer, customer, pigeon, or counter!
   */
  private drawChainBeams(ctx: CanvasRenderingContext2D): void {
    const logicalW = getLogicalDimensions(this.orientation).width;
    const placedTags: Array<{ x: number; y: number }> = [];
    const labelStartIdx = Math.max(0, this.chainBeams.length - 3);

    for (let bIdx = 0; bIdx < this.chainBeams.length; bIdx++) {
      const beam = this.chainBeams[bIdx];
      const alpha = Math.max(0, Math.min(1, beam.life / beam.maxLife));
      const progress = 1 - alpha;
      const dx = beam.endX - beam.startX;
      const dy = beam.endY - beam.startY;
      const dist = Math.hypot(dx, dy);
      const steps = Math.max(8, Math.min(40, Math.floor(dist / 6)));
      const arch = Math.min(26, dist * 0.14) * (beam.endY < beam.startY ? -1 : 1);

      // Scrolling dotted pixel energy laser trail
      const scrollPhase = Math.floor(this.time * 28);
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        if (t > Math.min(1, progress * 2.4 + 0.15)) break;
        const px = Math.floor(beam.startX + dx * t);
        const py = Math.floor(beam.startY + dy * t + Math.sin(t * Math.PI) * arch);

        // Soft outer glow
        ctx.fillStyle = rgba(beam.color, alpha * 0.35);
        ctx.fillRect(px - 1, py - 1, 4, 4);

        // Dotted bright laser core
        if ((i + scrollPhase) % 2 === 0) {
          ctx.fillStyle = rgba(PALETTE.zxWhite, alpha * 0.92);
          ctx.fillRect(px, py, 2, 2);
        } else {
          ctx.fillStyle = rgba(beam.color, alpha * 0.9);
          ctx.fillRect(px, py, 2, 2);
        }
      }

      // Racing spark head streaking along beam!
      const headT = Math.min(1, progress * 1.65);
      const hx = Math.floor(beam.startX + dx * headT);
      const hy = Math.floor(beam.startY + dy * headT + Math.sin(headT * Math.PI) * arch);
      ctx.fillStyle = rgba(PALETTE.zxWhite, alpha);
      ctx.fillRect(hx - 2, hy, 5, 1);
      ctx.fillRect(hx, hy - 2, 1, 5);
      ctx.fillStyle = rgba(beam.color, alpha);
      ctx.fillRect(hx - 1, hy - 1, 3, 3);

      // Target impact starburst ring
      const ex = Math.floor(beam.endX);
      const ey = Math.floor(beam.endY);
      const r = Math.floor(4 + progress * 10);
      ctx.strokeStyle = rgba(beam.color, alpha * 0.85);
      ctx.lineWidth = 1;
      ctx.strokeRect(ex - r, ey - r, r * 2, r * 2);

      // Mini tag near target/midpoint (capped to 3 newest & vertically de-stacked!)
      if (beam.label && bIdx >= labelStartIdx) {
        const tagW = Math.min(84, Math.max(46, beam.label.length * 8 + 10));
        const tagH = 13;
        const lx = Math.max(tagW / 2 + 4, Math.min(logicalW - tagW / 2 - 4, beam.startX + dx * 0.72));
        let ly = Math.max(48, beam.startY + dy * 0.72 + arch * 0.6 - 8 - progress * 6);
        for (let attempt = 0; attempt < 4; attempt++) {
          const hit = placedTags.some((pt) => Math.abs(pt.x - lx) < 62 && Math.abs(pt.y - ly) < 15);
          if (!hit) break;
          ly = ly > 66 ? ly - 15 : ly + 15;
        }
        placedTags.push({ x: lx, y: ly });

        this.queueHdDraw(52, (hdCtx, metrics) => {
          hdCtx.save();
          hdCtx.globalAlpha = Math.min(1, alpha * 1.4);
          drawHdBox(
            hdCtx,
            lx - tagW / 2,
            ly - tagH / 2,
            tagW,
            tagH,
            metrics,
            rgba('#111429', 0.9),
            beam.color,
          );
          drawHdText(hdCtx, beam.label, lx, ly, metrics, {
            size: this.orientation === 'portrait' ? 9 : 7,
            minCssSize: 11,
            maxLogicalHeight: tagH - 2,
            maxWidth: tagW - 6,
            color: PALETTE.zxYellowLight,
            outlineColor: '#070914',
            outlineWidth: 2.0,
            align: 'center',
            baseline: 'middle',
          });
          hdCtx.restore();
        });
      }
    }
  }

  /**
   * Draw blazing molten gold parabolic splash arcs leaping between oil vats (`oil_chain_arc` FX).
   */
  private drawOilChainArcs(ctx: CanvasRenderingContext2D): void {
    for (const arc of this.oilArcs) {
      const alpha = Math.max(0, Math.min(1, arc.life / arc.maxLife));
      const progress = 1 - alpha;
      const dx = arc.endX - arc.startX;
      const dy = arc.endY - arc.startY;
      const arcLift = this.orientation === 'portrait' ? 40 : 34;

      const trailSteps = 14;
      for (let i = 0; i <= trailSteps; i++) {
        const t = i / trailSteps;
        if (t > Math.min(1, progress * 1.4 + 0.1)) break;
        if (t < Math.max(0, progress - 0.55)) continue;
        const px = Math.floor(arc.startX + dx * t);
        const py = Math.floor(arc.startY + dy * t - Math.sin(t * Math.PI) * arcLift);
        const sz = i % 3 === 0 ? 3 : 2;
        ctx.fillStyle = rgba(PALETTE.chainBlaze, alpha * 0.55);
        ctx.fillRect(px - 1, py - 1, sz + 2, sz + 2);
        ctx.fillStyle = rgba(i % 2 === 0 ? PALETTE.zxYellowLight : PALETTE.ultGold, alpha);
        ctx.fillRect(px, py, sz, sz);
      }

      // Leading molten droplet fireball
      const headT = Math.min(1, progress * 1.35);
      const hx = Math.floor(arc.startX + dx * headT);
      const hy = Math.floor(arc.startY + dy * headT - Math.sin(headT * Math.PI) * arcLift);
      ctx.fillStyle = rgba(PALETTE.zxWhite, alpha);
      ctx.fillRect(hx - 2, hy - 2, 4, 4);
      ctx.fillStyle = rgba(PALETTE.ultGold, alpha);
      ctx.fillRect(hx - 3, hy - 1, 6, 2);
      ctx.fillRect(hx - 1, hy - 3, 2, 6);

      // Crisp live multiplier pop right above arc apex!
      if (arc.mult > 1.01) {
        const mx = arc.startX + dx * 0.5;
        const my = Math.min(arc.startY, arc.endY) - arcLift * 0.85 - progress * 8;
        this.queueHdText(52, `🔥×${formatFactor(arc.mult)}`, mx, my, {
          size: this.orientation === 'portrait' ? 11 : 8.5,
          minCssSize: 13,
          color: PALETTE.zxYellowLight,
          outlineColor: '#4A1202',
          outlineWidth: 2.6,
          align: 'center',
          baseline: 'middle',
          alpha: Math.min(1, alpha * 1.5),
        });
      }
    }
  }

  /**
   * Draw glowing crimson/pink wavy pixel aroma smoke clouds drifting between customers (`aroma_wave` FX)
   * with floating `上头 +1` badge!
   */
  private drawAromaWaves(ctx: CanvasRenderingContext2D): void {
    const logicalW = getLogicalDimensions(this.orientation).width;
    for (const wave of this.aromaWaves) {
      const alpha = Math.max(0, Math.min(1, wave.life / wave.maxLife));
      const progress = 1 - alpha;
      const dx = wave.endX - wave.startX;
      const dy = wave.endY - wave.startY;
      const puffs = 14;

      for (let i = 0; i <= puffs; i++) {
        const t = i / puffs;
        if (t > Math.min(1, progress * 1.55 + 0.15)) break;
        const env = Math.sin(t * Math.PI);
        const wobble = Math.sin(t * Math.PI * 3.5 - this.time * 14) * (7 + env * 5);
        const px = Math.floor(wave.startX + dx * t);
        const py = Math.floor(wave.startY + dy * t + wobble - env * 6);
        const sz = 4 + Math.floor(env * 4);

        ctx.fillStyle = rgba(wave.color, alpha * 0.34);
        ctx.fillRect(px - Math.floor(sz / 2), py - Math.floor(sz / 2), sz, sz);
        if (i % 2 === 0) {
          ctx.fillStyle = rgba(PALETTE.zxWhite, alpha * 0.55);
          ctx.fillRect(px - 1, py - 1, 2, 2);
        }
      }

      // Floating `上头 +1` HD badge gliding cleanly along aroma wave!
      const bx = Math.max(38, Math.min(logicalW - 38, wave.startX + dx * Math.min(1, progress * 1.15)));
      const by = Math.max(46, wave.startY + dy * progress - 14 - progress * 10);
      const badgeText = `💨 ${wave.flavorLabel} 上头+1`;
      this.queueHdText(52, badgeText, bx, by, {
        size: this.orientation === 'portrait' ? 10 : 8,
        minCssSize: 12.5,
        color: '#FFD4E6',
        outlineColor: '#4A0822',
        outlineWidth: 2.5,
        align: 'center',
        baseline: 'middle',
        alpha: Math.min(1, alpha * 1.5),
      });
    }
  }

  /**
   * Render frameless, zero-occlusion neon-glowing arcade Multiplier Avalanche numbers (`z = 88`)!
   * ZERO dark backing rectangle — spawns strictly at the top rim of the served customer's card
   * and glides along a smooth upward arc directly toward `zones.hudWalletRect`!
   */
  private queueMultiplierAvalanches(zones: StallZoneBoxes): void {
    const isPortrait = this.orientation === 'portrait';
    const { width } = getLogicalDimensions(this.orientation);
    const walletX = zones.hudWalletRect.x + zones.hudWalletRect.w * 0.5;
    const walletY = zones.hudWalletRect.y + zones.hudWalletRect.h * 0.5;
    const marginX = isPortrait ? 52 : 66;

    for (const av of this.avalanches) {
      const elapsed = Math.max(0, av.maxLife - av.life);
      const t = Math.max(0, Math.min(1, elapsed / Math.max(0.1, av.maxLife)));
      const fadeIn = Math.min(1, elapsed / 0.07);
      const fadeOut = Math.min(1, av.life / 0.28);
      const alpha = Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));

      // Smooth upward arc from customer card top edge toward Top Wallet (NEVER dips into customer cards!)
      const holdFrac = 0.28;
      let curX = av.startX;
      let curY = av.startY;
      let glideShrink = 1;
      if (t < holdFrac) {
        const p = t / holdFrac;
        curX = av.startX;
        curY = av.startY - p * 5;
      } else {
        const g = (t - holdFrac) / (1 - holdFrac);
        const ease = g * g * (3 - 2 * g);
        const targetX = Number.isFinite(av.targetX) ? av.targetX : walletX;
        const targetY = Number.isFinite(av.targetY) ? av.targetY : walletY;
        const archLift = Math.sin(g * Math.PI) * 12;
        curX = av.startX + (targetX - av.startX) * ease;
        curY = Math.min(av.startY - 4, av.startY - 5 + (targetY + 8 - (av.startY - 5)) * ease - archLift);
        glideShrink = 1 - ease * 0.24;
      }
      curX = Math.max(marginX, Math.min(width - marginX, curX));
      curY = Math.max(zones.hudBar.h + 10, curY);
      av.x = curX;
      av.y = curY;

      // Punchy elastic pop on spawn settling cleanly during flight
      const bounceScale =
        (elapsed < 0.24
          ? 1.04 + 0.28 * Math.exp(-elapsed * 14) * Math.cos(elapsed * 22)
          : 1.02) * glideShrink;

      const validFactors = av.factors.filter((f) => Number.isFinite(f) && f > 1.01);
      const combinedMult = validFactors.reduce((acc, f) => acc * f, 1);
      const tagChars = Array.from(av.tag || '');
      const leadingIcon =
        tagChars.length > 0 && /[^\u4e00-\u9fa5A-Za-z0-9\s]/.test(tagChars[0])
          ? tagChars[0]
          : '🔥';
      const miniMultTag =
        combinedMult > 1.05 ? `${leadingIcon} ${formatMult(combinedMult)}` : av.tag;
      const payoutText = `${formatCNDelta(av.total, true)}!`;
      const flash = Math.floor(this.time * 16) % 2 === 0;
      const maxTextW = isPortrait ? 136 : 168;
      const tagGapY = (isPortrait ? 12.5 : 11.5) * Math.max(0.82, glideShrink);

      this.queueHdDraw(88, (hdCtx, metrics) => {
        hdCtx.save();
        hdCtx.globalAlpha = alpha;

        // Crisp frameless mini glowing multiplier tag tucked cleanly above main payout (`🔥 ×12.5`)
        if (miniMultTag) {
          drawHdText(hdCtx, miniMultTag, curX, curY - tagGapY, metrics, {
            size: isPortrait ? 9.5 : 8.5,
            minCssSize: 12,
            maxWidth: maxTextW,
            color: flash ? PALETTE.zxWhite : PALETTE.neonCyan,
            outlineColor: '#0A0418',
            outlineWidth: 3.4,
            glowColor: PALETTE.neonCyan,
            glowBlur: 8,
            scaleX: bounceScale,
            scaleY: bounceScale,
            align: 'center',
            baseline: 'middle',
          });
        }

        // Bold frameless blazing gold/white payout (`+¥1.85万!`) — ZERO solid black box!
        drawHdText(hdCtx, payoutText, curX, curY, metrics, {
          size: isPortrait ? 14 : 13,
          minCssSize: 16,
          maxWidth: maxTextW,
          gradientColors: [PALETTE.supernovaWhite, flash ? PALETTE.zxYellowLight : PALETTE.zxYellow],
          outlineColor: '#240504',
          outlineWidth: 4.2,
          innerOutlineColor: PALETTE.ultAmber,
          innerOutlineWidth: 1.2,
          glowColor: PALETTE.ultGold,
          glowBlur: 11,
          scaleX: bounceScale,
          scaleY: bounceScale,
          align: 'center',
          baseline: 'middle',
        });

        hdCtx.restore();
      });
    }
  }

  /**
   * Prominent glowing HD banner while 「鸡王黄金时刻」 Ultimate is active (`z = 68`).
   */
  private queueGoldenUltBanner(layout: StallLayout, ultTimer: number): void {
    const isPortrait = layout.orientation === 'portrait';
    const bw = isPortrait ? 242 : 264;
    const bh = 18;
    const bx = Math.floor((layout.width - bw) / 2);
    const by = isPortrait ? 46 : 30;
    const pulse = Math.floor(this.time * 12) % 2 === 0;

    this.queueHdDraw(68, (hdCtx, metrics) => {
      drawHdBox(
        hdCtx,
        bx,
        by,
        bw,
        bh,
        metrics,
        pulse ? '#6E3904' : '#4F2403',
        pulse ? PALETTE.zxYellowLight : PALETTE.ultGold,
        PALETTE.zxWhite,
        1.3,
      );
      drawHdText(
        hdCtx,
        `⚡ 鸡王黄金时刻 ${ultTimer.toFixed(1)}s · 2×暴击全自动!`,
        bx + bw / 2,
        by + bh / 2,
        metrics,
        {
          size: isPortrait ? 9.5 : 8,
          minCssSize: 12.5,
          maxLogicalHeight: bh - 3,
          maxWidth: bw - 10,
          color: PALETTE.zxYellowLight,
          outlineColor: '#2E0F02',
          outlineWidth: 2.5,
          align: 'center',
          baseline: 'middle',
        },
      );
    });
  }

  private drawServeArcs(ctx: CanvasRenderingContext2D): void {
    for (const arc of this.serveArcs) {
      const t = Math.max(0, Math.min(1, arc.progress));
      const x = arc.startX + (arc.endX - arc.startX) * t;
      const linearY = arc.startY + (arc.endY - arc.startY) * t;
      const lift = Math.sin(t * Math.PI) * 52;
      drawDeliveryBag(ctx, x, linearY - lift, 1);
    }
  }

  /**
   * 🛵 Draw mini flying pixel takeout bags arcing off to the right edge (`takeout_overflow` FX).
   */
  private drawTakeoutArcs(ctx: CanvasRenderingContext2D): void {
    for (const arc of this.takeoutArcs) {
      const t = Math.max(0, Math.min(1, arc.progress));
      const x = arc.startX + (arc.endX - arc.startX) * t;
      const linearY = arc.startY + (arc.endY - arc.startY) * t;
      const lift = Math.sin(t * Math.PI) * 34;
      drawTakeoutScooterBag(ctx, x, linearY - lift, this.time);
    }
  }

  /**
   * 🎬 Zero-Occlusion Cinematic 「超级大爆」 Bullet-Time Slow-Motion Overlay on Layer 2:
   *   1. Sleek outer-edge radial vignette with PURE transparent center (`0..0.45`) so customers stay 100% bright!
   *   2. Expanding golden radial shockwave ring (`shockwaveProgress: 0 -> 1`) + crimson echo
   *   3. Flying golden pixel sparkles radiating outward
   *   4. Ultra-thin translucent luminous kinetic light-ribbon (`height 22–26px`, fading to transparent at ends)
   *      tucked strictly along the bottom edge of the top signboard (ABOVE bossBar & customerSlots[0].y — 0 occlusion!).
   */
  private drawBulletTimeCinemaOverlay(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    metrics: HdMetrics,
    bt: BulletTimeState,
  ): void {
    const canvasW = this.canvas.width;
    const canvasH = this.canvas.height;
    const cx = canvasW * 0.5;
    const cy = canvasH * 0.5;
    const maxRadius = Math.hypot(cx, cy);
    const p = Math.max(0, Math.min(1, bt.shockwaveProgress ?? 0));
    const duration = Math.max(0.1, bt.duration || 0.45);
    const timer = Math.max(0, bt.timer ?? 0);
    const fadeIn = Math.min(1, (duration - timer) / 0.06);
    const fadeOut = Math.min(1, timer / 0.12);
    const masterAlpha = Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));
    const accentCol = bt.color || PALETTE.bulletGold;

    ctx.save();

    // 1. Sleek Outer-Edge Radial Vignette — pure transparent center `0..0.45` keeps customers 100% unobstructed!
    if (typeof ctx.createRadialGradient === 'function') {
      const vig = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxRadius * 1.02);
      vig.addColorStop(0, 'rgba(5, 8, 22, 0)');
      vig.addColorStop(0.45, 'rgba(5, 8, 22, 0)');
      vig.addColorStop(0.76, rgba('#050816', 0.22 * masterAlpha));
      vig.addColorStop(1, rgba('#050816', 0.56 * masterAlpha));
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, canvasW, canvasH);
    }

    // 2. Expanding Golden Radial Shockwave Ring sweeping across full viewport!
    const ringRadius = maxRadius * (0.08 + p * 0.96);
    const ringAlpha = Math.max(0, (1 - p * 0.92) * masterAlpha);
    if (ringAlpha > 0.02) {
      // Soft outer gold halo ring
      ctx.beginPath();
      ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(accentCol, ringAlpha * 0.52);
      ctx.lineWidth = Math.max(6, 14 * metrics.scale * (1 - p * 0.45));
      ctx.stroke();

      // Razor-sharp inner blazing white-gold shockwave core
      ctx.beginPath();
      ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(PALETTE.zxWhite, ringAlpha * 0.92);
      ctx.lineWidth = Math.max(2, 4.2 * metrics.scale * (1 - p * 0.35));
      ctx.stroke();

      // Secondary trailing crimson-gold echo shockwave
      if (p > 0.1) {
        const echoR = Math.max(8, ringRadius * 0.78);
        ctx.beginPath();
        ctx.arc(cx, cy, echoR, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(PALETTE.bulletCrimson, ringAlpha * 0.55);
        ctx.lineWidth = Math.max(2, 5 * metrics.scale * (1 - p * 0.4));
        ctx.stroke();
      }
    }

    // 3. Flying Golden Pixel Sparkles radiating outward!
    const sparkCount = 16;
    const spUnit = Math.max(2, Math.round(2.4 * metrics.scale));
    for (let i = 0; i < sparkCount; i++) {
      const ang = (Math.PI * 2 * i) / sparkCount + p * 0.45;
      const dist = maxRadius * (0.16 + ((p * 0.78 + (i % 4) * 0.11) % 0.84));
      const sx = Math.round(cx + Math.cos(ang) * dist);
      const sy = Math.round(cy + Math.sin(ang) * dist);
      const bright = (Math.floor(this.time * 18) + i) % 2 === 0;
      ctx.fillStyle = rgba(
        bright ? PALETTE.zxWhite : i % 3 === 0 ? PALETTE.bulletCrimson : accentCol,
        masterAlpha * 0.92,
      );
      ctx.fillRect(sx - spUnit * 2, sy, spUnit * 4 + 1, spUnit);
      ctx.fillRect(sx, sy - spUnit * 2, spUnit, spUnit * 4 + 1);
    }

    // 4. Ultra-Thin Translucent Luminous Kinetic Light-Ribbon tucked strictly ABOVE customerSlots[0].y!
    const isPortrait = layout.orientation === 'portrait';
    const minCustomerY = layout.customerSlots[0]?.y ?? (isPortrait ? 111 : 92);
    const ribbonH = isPortrait ? 26 : 22;
    // Landscape: y = 46..68 (clears bossBar @ 71 & customerSlots @ 92/98!)
    // Portrait:  y = 62..88 (clears bossBar @ 90 & customerSlots @ 111/119!)
    const ribbonY = Math.min(isPortrait ? 62 : 46, minCustomerY - ribbonH - 4);
    const ribbonW = isPortrait ? layout.width - 12 : Math.min(540, layout.width - 40);
    const ribbonX = (layout.width - ribbonW) * 0.5;
    const pulse = Math.floor(this.time * 16) % 2 === 0;
    const popScale = 1 + 0.12 * Math.exp(-p * 9) * Math.cos(p * 14);
    const cleanMetrics: HdMetrics = { ...metrics, shakeX: 0, shakeY: 0 };

    const rxPx = Math.round(ribbonX * cleanMetrics.scaleX);
    const ryPx = Math.round(ribbonY * cleanMetrics.scaleY);
    const rwPx = Math.round(ribbonW * cleanMetrics.scaleX);
    const rhPx = Math.round(ribbonH * cleanMetrics.scaleY);

    ctx.globalAlpha = masterAlpha;

    // Translucent horizontal light-ribbon fading smoothly to transparent at both ends
    if (typeof ctx.createLinearGradient === 'function') {
      const bgGrad = ctx.createLinearGradient(rxPx, ryPx, rxPx + rwPx, ryPx);
      bgGrad.addColorStop(0, 'rgba(42, 6, 24, 0)');
      bgGrad.addColorStop(0.14, rgba('#2A0618', 0.46));
      bgGrad.addColorStop(0.5, rgba('#2A0618', 0.56));
      bgGrad.addColorStop(0.86, rgba('#2A0618', 0.46));
      bgGrad.addColorStop(1, 'rgba(42, 6, 24, 0)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(rxPx, ryPx, rwPx, rhPx);

      // Shimmering gold top & bottom kinetic hairline borders fading at both ends
      const lineGrad = ctx.createLinearGradient(rxPx, ryPx, rxPx + rwPx, ryPx);
      lineGrad.addColorStop(0, rgba(accentCol, 0));
      lineGrad.addColorStop(0.22, rgba(accentCol, 0.85));
      lineGrad.addColorStop(0.5, rgba(PALETTE.zxWhite, 0.98));
      lineGrad.addColorStop(0.78, rgba(accentCol, 0.85));
      lineGrad.addColorStop(1, rgba(accentCol, 0));
      const lineH = Math.max(1.5, 1.5 * cleanMetrics.dpr);
      ctx.fillStyle = lineGrad;
      ctx.fillRect(rxPx, ryPx, rwPx, lineH);
      ctx.fillRect(rxPx, ryPx + rhPx - lineH, rwPx, lineH);
    } else {
      ctx.fillStyle = rgba('#2A0618', 0.54);
      ctx.fillRect(rxPx, ryPx, rwPx, rhPx);
    }

    // Sweeping diagonal kinetic golden light-sheen gliding across the ribbon
    const sheenX = rxPx + rwPx * (0.1 + p * 0.72);
    const sheenW = rwPx * 0.14;
    ctx.fillStyle = rgba(PALETTE.zxYellowLight, 0.22);
    ctx.beginPath();
    ctx.moveTo(sheenX, ryPx);
    ctx.lineTo(sheenX + sheenW, ryPx);
    ctx.lineTo(sheenX + sheenW - rhPx * 0.5, ryPx + rhPx);
    ctx.lineTo(sheenX - rhPx * 0.5, ryPx + rhPx);
    ctx.closePath();
    ctx.fill();

    const titleText = bt.bannerTitle || '⚡ 满堂爆金 · 超级大爆!';
    const subText = bt.bannerSub || '';

    if (!isPortrait) {
      // Landscape (`640×360` -> Desktop `1280×720` & Mobile Landscape `844×390`):
      // Single razor-sharp neon horizontal line so text stays spacious & crisp with 0 crowding!
      const combined = subText ? `${titleText}  ✦  ${subText}` : titleText;
      drawHdText(ctx, combined, layout.width * 0.5, ribbonY + ribbonH * 0.52, cleanMetrics, {
        size: 12.2,
        minCssSize: 13.5,
        maxLogicalHeight: ribbonH - 4,
        maxWidth: ribbonW - 28,
        gradientColors: [PALETTE.supernovaWhite, pulse ? PALETTE.zxYellowLight : accentCol],
        outlineColor: '#2B0410',
        outlineWidth: 3.8,
        glowColor: accentCol,
        glowBlur: 10,
        scaleX: Math.min(1.1, popScale),
        scaleY: Math.min(1.1, popScale),
        align: 'center',
        baseline: 'middle',
      });
    } else {
      // Portrait (`360×640` -> Mobile Portrait `390×844`):
      // Crisp 2-tier neon callout strictly inside `ribbonH = 26` (`y = 62..88`, >=23px above customers!)
      drawHdText(ctx, titleText, layout.width * 0.5, ribbonY + 9, cleanMetrics, {
        size: 11.2,
        minCssSize: 12,
        maxLogicalHeight: 11.5,
        maxWidth: ribbonW - 18,
        gradientColors: [PALETTE.supernovaWhite, pulse ? PALETTE.zxYellowLight : accentCol],
        outlineColor: '#2B0410',
        outlineWidth: 3.6,
        glowColor: accentCol,
        glowBlur: 9,
        scaleX: Math.min(1.08, popScale),
        scaleY: Math.min(1.08, popScale),
        align: 'center',
        baseline: 'middle',
      });
      if (subText) {
        drawHdText(ctx, subText, layout.width * 0.5, ribbonY + 20.5, cleanMetrics, {
          size: 8.6,
          minCssSize: 9.5,
          maxLogicalHeight: 8.5,
          maxWidth: ribbonW - 20,
          color: PALETTE.neonCyan,
          outlineColor: '#0A0618',
          outlineWidth: 2.6,
          glowColor: PALETTE.neonCyan,
          glowBlur: 6,
          align: 'center',
          baseline: 'middle',
        });
      }
    }

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      const ix = Math.floor(p.x);
      const iy = Math.floor(p.y);

      if (p.kind === 'ring') {
        const radius = Math.floor(6 + (1 - alpha) * (p.size || 20));
        ctx.strokeStyle = rgba(p.color, alpha);
        ctx.lineWidth = 2;
        ctx.strokeRect(ix - radius, iy - radius, radius * 2, radius * 2);
        continue;
      }

      if (p.kind === 'star') {
        ctx.fillStyle = rgba(p.color, alpha);
        ctx.fillRect(ix - p.size, iy, p.size * 2 + 1, 1);
        ctx.fillRect(ix, iy - p.size, 1, p.size * 2 + 1);
        continue;
      }

      if (p.kind === 'spark') {
        // Jagged lightning-bolt pixel spark!
        ctx.fillStyle = rgba(p.color, alpha);
        ctx.fillRect(ix, iy, p.size, 1);
        ctx.fillRect(ix + 1, iy + 1, p.size, 1);
        ctx.fillRect(ix - 1, iy + 2, p.size, 1);
        continue;
      }

      if (p.kind === 'coin') {
        const spinW = Math.floor(this.time * 18 + p.phase) % 2 === 0 ? 4 : 2;
        ctx.fillStyle = PALETTE.zxYellowDark;
        ctx.fillRect(ix - Math.floor(spinW / 2), iy - 2, spinW, 5);
        ctx.fillStyle = p.color;
        ctx.fillRect(ix - Math.floor(spinW / 2), iy - 1, Math.max(1, spinW - 1), 3);
        continue;
      }

      if (p.kind === 'smoke') {
        ctx.fillStyle = rgba(p.color, alpha * 0.55);
        ctx.fillRect(ix, iy, p.size, p.size);
        continue;
      }

      if (p.kind === 'feather') {
        ctx.fillStyle = rgba(p.color, alpha);
        ctx.fillRect(ix, iy, 3, 1);
        ctx.fillRect(ix + 1, iy + 1, 2, 1);
        continue;
      }

      ctx.fillStyle = rgba(p.color, alpha);
      ctx.fillRect(ix, iy, p.size, p.size);
    }
  }

  private queueFloatingTexts(
    zones: StallZoneBoxes,
    shiftReadyToClose: boolean,
    btActive: boolean,
  ): void {
    const isPortrait = this.orientation === 'portrait';
    const maxW = Math.min(168, getLogicalDimensions(this.orientation).width - 20);
    const cs = zones.closeShiftRect;
    const sb = zones.signboard;
    const btClearY = isPortrait ? 94 : 74;
    const avPadX = isPortrait ? 140 : 165;
    for (let i = 0; i < this.floatingTexts.length; i++) {
      const ft = this.floatingTexts[i];

      // Bullet-Time Polish: never let floating toasts stamp across the top Bullet-Time kinetic light-ribbon!
      if (btActive && ft.y < btClearY) {
        continue;
      }

      // Close-Shift Polish: suppress floating texts colliding with `zones.closeShiftRect` OR top `正新鸡排` signboard!
      if (shiftReadyToClose) {
        const hitCloseShift =
          ft.x >= cs.x - 48 &&
          ft.x <= cs.x + cs.w + 48 &&
          ft.y >= cs.y - 18 &&
          ft.y <= cs.y + cs.h + 18;
        const hitSignboard =
          ft.y >= sb.y - 6 &&
          ft.y <= sb.y + sb.h + 8 &&
          ft.x >= sb.x - 40 &&
          ft.x <= sb.x + sb.w + 40;
        if (hitCloseShift || hitSignboard) continue;
      }

      // Avalanche Priority: skip floating toasts that would collide with an active frameless `+¥...万!` avalanche!
      if (this.avalanches.length > 0) {
        let hitAvalanche = false;
        for (let a = 0; a < this.avalanches.length; a++) {
          const av = this.avalanches[a];
          if (Math.abs(ft.x - av.x) < avPadX && Math.abs(ft.y - av.y) < 28) {
            hitAvalanche = true;
            break;
          }
        }
        if (hitAvalanche) continue;
      }

      // Mobile Portrait Polish: keep `备料裹粉` (`智能下锅` / `炸鸡腿` / `香酥鸡块`) 100% unobstructed!
      if (
        isPortrait &&
        ft.y >= zones.prepZone.y - 6 &&
        ft.y <= zones.prepZone.y + zones.prepZone.h + 6
      ) {
        continue;
      }

      const elapsed = Math.max(0, ft.maxLife - ft.life);
      const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.65);
      const popScale =
        elapsed < 0.16
          ? 1 + 0.24 * Math.exp(-elapsed * 16) * Math.cos(elapsed * 22)
          : 1;
      const isGolden =
        ft.color === PALETTE.zxYellow ||
        ft.color === PALETTE.zxYellowLight ||
        ft.color === PALETTE.ultGold ||
        ft.color === PALETTE.neonGold;
      const glowCol = isGolden
        ? PALETTE.ultGold
        : ft.color === PALETTE.neonGreen
          ? PALETTE.neonGreen
          : PALETTE.neonCyan;

      this.queueHdText(80, ft.text, ft.x, ft.y, {
        size: ft.big ? 11.2 : 9.2,
        minCssSize: ft.big ? 14.5 : 13,
        maxWidth: maxW,
        color: ft.color,
        gradientColors: isGolden ? [PALETTE.supernovaWhite, ft.color] : undefined,
        outlineColor: '#0A0412',
        outlineWidth: ft.big ? 3.8 : 3.2,
        glowColor: glowCol,
        glowBlur: ft.big ? 9 : 6,
        scaleX: popScale,
        scaleY: popScale,
        align: 'center',
        baseline: 'middle',
        alpha,
      });
    }
  }

  private queueTutorialRibbon(bar: Rect, hint: string): void {
    this.queueHdDraw(65, (ctx, metrics) => {
      drawHdBox(ctx, bar.x, bar.y, bar.w, bar.h, metrics, rgba('#141A33', 0.94), PALETTE.zxYellow);
      drawHdText(ctx, `💡 ${hint}`, bar.x + bar.w / 2, bar.y + bar.h / 2, metrics, {
        size: this.orientation === 'portrait' ? 10 : 7.8,
        minCssSize: 12.5,
        maxLogicalHeight: bar.h - 2,
        maxWidth: bar.w - 10,
        color: PALETTE.zxYellowLight,
        align: 'center',
        baseline: 'middle',
      });
    });
  }

  private queueEventBanner(layout: StallLayout, snapshot: HudSnapshot): void {
    const ev = snapshot.activeEvent;
    if (!ev) return;

    const bw = layout.orientation === 'landscape' ? 336 : 304;
    const bh = 34;
    const bx = Math.floor((layout.width - bw) / 2);
    const by = layout.orientation === 'landscape' ? 76 : 94;
    const pulse = Math.floor(this.time * 8) % 2 === 0;

    this.queueHdDraw(70, (ctx, metrics) => {
      drawHdBox(
        ctx,
        bx,
        by,
        bw,
        bh,
        metrics,
        rgba('#260D1E', 0.96),
        pulse ? PALETTE.zxYellow : PALETTE.neonPink,
        PALETTE.zxRedLight,
        1.2,
      );
      drawHdText(ctx, `⚡ 突发事件 · ${ev.name} ⚡`, bx + bw / 2, by + 11, metrics, {
        size: layout.orientation === 'portrait' ? 11.5 : 9.5,
        minCssSize: 14,
        maxLogicalHeight: 14,
        maxWidth: bw - 12,
        color: PALETTE.zxYellow,
        outlineColor: '#12040D',
        outlineWidth: 2.6,
        align: 'center',
        baseline: 'middle',
      });
      drawHdText(ctx, ev.subtitle, bx + bw / 2, by + 24.5, metrics, {
        size: layout.orientation === 'portrait' ? 10 : 7.8,
        minCssSize: 12,
        maxLogicalHeight: 12,
        maxWidth: bw - 14,
        color: PALETTE.zxWhite,
        align: 'center',
        baseline: 'middle',
      });
    });
  }

  private drawTopHud(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    zones: StallZoneBoxes,
    snapshot: HudSnapshot,
  ): void {
    const bar = zones.hudBar;
    const isPortrait = layout.orientation === 'portrait';

    // Dark translucent HUD strip on Layer 1
    ctx.fillStyle = rgba(PALETTE.uiBg, 0.95);
    ctx.fillRect(bar.x, bar.y, bar.w, bar.h);
    ctx.fillStyle = PALETTE.uiBorder;
    ctx.fillRect(bar.x, bar.y + bar.h - 1, bar.w, 1);

    const isBoss = snapshot.boss !== null;
    const dayLabel = isBoss
      ? snapshot.mode === 'endless'
        ? `D${snapshot.day}·Boss`
        : isPortrait
          ? `D${snapshot.day}·Boss`
          : `第${snapshot.day}夜·Boss`
      : snapshot.mode === 'endless'
        ? `无尽D${snapshot.day}`
        : isPortrait
          ? `第${snapshot.day}夜`
          : `第${snapshot.day}夜·幕${snapshot.act}`;

    // Wave Queue Progress (NO stopwatch!)
    const queueTotal = Math.max(1, snapshot.queueTotal || 1);
    const queueRemaining = Math.max(0, snapshot.queueRemaining ?? 0);
    const queueActive = Math.max(0, snapshot.queueActive ?? 0);
    const waveCleared = Boolean(snapshot.shiftReadyToClose || (queueRemaining === 0 && queueActive === 0));
    const clearedCount = Math.max(0, queueTotal - queueRemaining - queueActive);
    const waveProgress = waveCleared ? 1 : Math.max(0, Math.min(1, clearedCount / queueTotal));

    const maxHearts = Math.max(1, Math.min(5, snapshot.maxHearts || 3));
    const hearts = Math.max(0, Math.min(maxHearts, snapshot.hearts ?? maxHearts));
    const walletFlash = this.walletPulseTimer > 0;

    if (!isPortrait) {
      // === LANDSCAPE 640x28 SINGLE SLEEK ROW (left 3..422, right 6 buttons 425..637!) ===

      // 1. Night & Act Pill (x: 3..65)
      drawPixelBox(
        ctx,
        3,
        3,
        62,
        22,
        isBoss ? '#6B0D27' : PALETTE.zxRed,
        isBoss && Math.floor(this.time * 6) % 2 === 0 ? PALETTE.zxWhite : PALETTE.zxYellow,
      );
      this.queueHdText(55, dayLabel, 34, 14, {
        size: 7.4,
        minCssSize: 12.5,
        maxLogicalHeight: 16,
        maxWidth: 56,
        color: PALETTE.zxYellow,
        outlineColor: PALETTE.zxRedDeep,
        align: 'center',
        baseline: 'middle',
      });

      // 2. Wave Queue Counter Pill (x: 67..131) — ZERO stopwatch!
      const qx = 67;
      const qw = 64;
      drawPixelBox(
        ctx,
        qx,
        3,
        qw,
        22,
        waveCleared ? '#13472B' : PALETTE.uiPanel,
        waveCleared ? PALETTE.neonGreen : PALETTE.uiBorder,
      );
      ctx.fillStyle = waveCleared ? '#1E7A46' : PALETTE.neonCyanDim;
      ctx.fillRect(qx + 1, 4, Math.round((qw - 2) * waveProgress), 20);
      const queueLabel = waveCleared
        ? '👥 清场✓'
        : queueRemaining > 0
          ? `👥余${queueRemaining}(场${queueActive})`
          : `👥在场${queueActive}/${queueTotal}`;
      this.queueHdText(55, queueLabel, qx + qw / 2, 14, {
        size: 7.4,
        minCssSize: 12,
        maxLogicalHeight: 16,
        maxWidth: qw - 6,
        color: waveCleared ? PALETTE.zxYellowLight : PALETTE.zxWhite,
        align: 'center',
        baseline: 'middle',
      });

      // 3. Evolving On-Fire Revenue Progress Bar Pill (`zones.hudRevenueRect`: x: 133..235)
      this.drawEvolvingRevenueBar(ctx, zones.hudRevenueRect, snapshot, false);

      // 4. Run Hearts ❤️ (x: 237..283)
      const hx = 237;
      const hw = 46;
      drawPixelBox(ctx, hx, 3, hw, 22, PALETTE.uiPanel, PALETTE.uiBorder);
      this.queueHdDraw(55, (hdCtx, metrics) => {
        const spacing = maxHearts <= 3 ? 12 : Math.floor((hw - 6) / maxHearts);
        const startX = hx + hw / 2 - ((maxHearts - 1) * spacing) / 2;
        const radius = maxHearts <= 3 ? 4.6 : 3.8;
        for (let i = 0; i < maxHearts; i++) {
          drawHdHeart(hdCtx, startX + i * spacing, 14.5, radius, metrics, i < hearts);
        }
      });

      // 5. Live run revenue (`zones.hudWalletRect`: x: 285..351) with CN Big Numbers & Coin Vacuum Flash!
      const wr = zones.hudWalletRect;
      drawPixelBox(
        ctx,
        wr.x,
        wr.y,
        wr.w,
        wr.h,
        walletFlash ? '#4A3106' : PALETTE.uiPanel,
        walletFlash ? PALETTE.zxWhite : PALETTE.zxYellowDark,
      );
      drawHudIcon(ctx, 'coin', wr.x + 9, wr.y + wr.h / 2, walletFlash ? PALETTE.zxWhite : PALETTE.zxYellow, 1);
      this.queueHdText(55, formatCNMoney(snapshot.runRevenue, true), wr.x + 16, wr.y + wr.h / 2, {
        size: 8.4,
        minCssSize: 13,
        maxLogicalHeight: 16,
        maxWidth: wr.w - 19,
        color: walletFlash ? PALETTE.zxWhite : PALETTE.zxYellow,
        baseline: 'middle',
        mono: false,
      });

      // 6. Combo / Fever + Optional Active Event Chip (x: 353..422, strictly clear of hudSpeed at 425!)
      const hasCompactEvent = Boolean(snapshot.activeEvent && snapshot.activeEvent.bannerTimer <= 0);
      if (hasCompactEvent && snapshot.activeEvent) {
        this.drawComboPill(ctx, 353, 3, 33, 22, snapshot, true);
        drawPixelBox(ctx, 388, 3, 34, 22, '#361229', PALETTE.neonPink);
        this.queueHdText(
          55,
          `${snapshot.activeEvent.name.slice(0, 2)}${Math.ceil(snapshot.activeEvent.remaining)}s`,
          405,
          14,
          {
            size: 6.5,
            minCssSize: 10.5,
            maxLogicalHeight: 15,
            maxWidth: 30,
            color: PALETTE.zxYellow,
            align: 'center',
            baseline: 'middle',
          },
        );
      } else {
        this.drawComboPill(ctx, 353, 3, 69, 22, snapshot, false);
      }
    } else {
      // === PORTRAIT 360x44 CLEAN TWO-ROW HUD (left 3..183, right 6 buttons 186..358!) ===

      // Row 1 (y: 2, h: 19): Night/Act + Wave Queue + Hearts + Wallet
      drawPixelBox(
        ctx,
        3,
        2,
        44,
        19,
        isBoss ? '#6B0D27' : PALETTE.zxRed,
        isBoss ? PALETTE.zxYellowLight : PALETTE.zxYellow,
      );
      this.queueHdText(55, dayLabel, 25, 11.5, {
        size: 9.2,
        minCssSize: 11.5,
        maxLogicalHeight: 14,
        maxWidth: 40,
        color: PALETTE.zxYellow,
        outlineColor: PALETTE.zxRedDeep,
        align: 'center',
        baseline: 'middle',
      });

      const qx = 49;
      const qw = 48;
      drawPixelBox(
        ctx,
        qx,
        2,
        qw,
        19,
        waveCleared ? '#13472B' : PALETTE.uiPanel,
        waveCleared ? PALETTE.neonGreen : PALETTE.uiBorder,
      );
      ctx.fillStyle = waveCleared ? '#1E7A46' : PALETTE.neonCyanDim;
      ctx.fillRect(qx + 1, 3, Math.round((qw - 2) * waveProgress), 17);
      const pQueueLabel = waveCleared
        ? '👥清场✓'
        : `👥余${queueRemaining}/${queueTotal}`;
      this.queueHdText(55, pQueueLabel, qx + qw / 2, 11.5, {
        size: 9.2,
        minCssSize: 11.5,
        maxLogicalHeight: 14,
        maxWidth: qw - 4,
        color: waveCleared ? PALETTE.zxYellowLight : PALETTE.zxWhite,
        align: 'center',
        baseline: 'middle',
      });

      const hx = 99;
      const hw = 36;
      drawPixelBox(ctx, hx, 2, hw, 19, PALETTE.uiPanel, PALETTE.uiBorder);
      this.queueHdDraw(55, (hdCtx, metrics) => {
        const spacing = maxHearts <= 3 ? 10 : Math.floor((hw - 4) / maxHearts);
        const startX = hx + hw / 2 - ((maxHearts - 1) * spacing) / 2;
        const radius = maxHearts <= 3 ? 3.8 : 3.0;
        for (let i = 0; i < maxHearts; i++) {
          drawHdHeart(hdCtx, startX + i * spacing, 12, radius, metrics, i < hearts);
        }
      });

      const wr = zones.hudWalletRect;
      drawPixelBox(
        ctx,
        wr.x,
        wr.y,
        wr.w,
        wr.h,
        walletFlash ? '#4A3106' : PALETTE.uiPanel,
        walletFlash ? PALETTE.zxWhite : PALETTE.zxYellowDark,
      );
      this.queueHdText(55, formatCNMoney(snapshot.runRevenue, true), wr.x + wr.w / 2, wr.y + wr.h / 2, {
        size: 9.8,
        minCssSize: 12,
        maxLogicalHeight: 14,
        maxWidth: wr.w - 4,
        color: walletFlash ? PALETTE.zxWhite : PALETTE.zxYellow,
        align: 'center',
        baseline: 'middle',
      });

      // Row 2 (y: 23, h: 19): Evolving On-Fire Revenue Bar (`hudRevenueRect`) + Combo/Fever
      this.drawEvolvingRevenueBar(ctx, zones.hudRevenueRect, snapshot, true);
      this.drawComboPill(ctx, 117, 23, 66, 19, snapshot, true);
    }

    // 6 Clean Top-Right HUD Buttons (`hud_speed`, `hud_ult`, `hud_build`, `hud_mute`, `hud_settings`, `hud_pause`)
    const usedSlots = Math.max(0, snapshot.usedCardSlots ?? Object.keys(snapshot.cards ?? {}).length);
    const maxSlots = Math.max(1, snapshot.maxCardSlots ?? 6);
    this.drawSpeedHudButton(ctx, zones.hudSpeed, snapshot.simSpeed, this.hoverHitboxId === 'hud_speed');
    this.drawUltHudButton(ctx, zones.hudUlt, snapshot, this.hoverHitboxId === 'hud_ult');
    this.drawBuildHudButton(ctx, zones.hudBuild, usedSlots, maxSlots, this.hoverHitboxId === 'hud_build');
    this.drawHudButton(ctx, zones.hudMute, 'sound', this.hoverHitboxId === 'hud_mute');
    this.drawHudButton(ctx, zones.hudSettings, 'settings', this.hoverHitboxId === 'hud_settings');
    this.drawHudButton(
      ctx,
      zones.hudPause,
      snapshot.phase === 'paused' ? 'play' : 'pause',
      this.hoverHitboxId === 'hud_pause',
    );
  }

  /**
   * 🔥 Evolving On-Fire Revenue Progress Bar (`revenueFireTier`: 0 / 1 / 2 / 3):
   * - Tier 0 (<100%): Clean crisp amber/gold fill bar
   * - Tier 1 (>=100%): Glowing golden metallic border + twinkling gold sparkles + `✓达标` shimmer
   * - Tier 2 (>=200%): Animated rising BLUE PIXEL FLAMES (`#38E2F2`/`#1E90FF`/`#E0FFFF`) + `🔥200%+`
   * - Tier 3 (>=500%): Blazing PURPLE-GOLD PIXEL LIGHTNING (`#D678FF`/`#FFE41E`/`#FFFFFF`) + `⚡500%暴走!`
   */
  private drawEvolvingRevenueBar(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    snapshot: HudSnapshot,
    isPortrait: boolean,
  ): void {
    const quota = Math.max(1, snapshot.nightQuota || 1);
    const ratio = snapshot.shiftEarnings / quota;
    const tier: 0 | 1 | 2 | 3 =
      snapshot.revenueFireTier !== undefined
        ? snapshot.revenueFireTier
        : ratio >= 5
          ? 3
          : ratio >= 2
            ? 2
            : ratio >= 1
              ? 1
              : 0;
    const fillFrac = Math.max(0, Math.min(1, ratio));
    const pulse = Math.floor(this.time * 12) % 2 === 0;

    // Tier 2 BLUE PIXEL FLAMES & Tier 3 PURPLE-GOLD LIGHTNING backing glow!
    if (tier === 2) {
      drawBluePixelFlames(ctx, rect.x, rect.y, rect.w, rect.h, this.time);
    } else if (tier === 3) {
      drawPurpleGoldLightning(ctx, rect.x, rect.y, rect.w, rect.h, this.time);
    } else if (tier === 1) {
      ctx.fillStyle = rgba(PALETTE.zxYellow, pulse ? 0.28 : 0.16);
      ctx.fillRect(rect.x - 1, rect.y - 1, rect.w + 2, rect.h + 2);
    }

    const bg =
      tier === 3
        ? '#2B0E4A'
        : tier === 2
          ? '#0B2E59'
          : tier === 1
            ? '#4A3106'
            : PALETTE.uiPanel;
    const border =
      tier === 3
        ? pulse
          ? PALETTE.lightningGold
          : PALETTE.lightningPurple
        : tier === 2
          ? pulse
            ? PALETTE.fireBlueCore
            : PALETTE.fireBlueBright
          : tier === 1
            ? pulse
              ? PALETTE.zxYellowLight
              : PALETTE.zxYellow
            : PALETTE.zxYellowDark;

    drawPixelBox(ctx, rect.x, rect.y, rect.w, rect.h, bg, border, tier >= 1 ? PALETTE.zxWhite : undefined);

    // Interior fill bar
    const innerW = rect.w - 2;
    const innerH = rect.h - 2;
    const fillW = Math.round(innerW * fillFrac);
    if (fillW > 0) {
      if (tier === 3) {
        ctx.fillStyle = PALETTE.lightningViolet;
        ctx.fillRect(rect.x + 1, rect.y + 1, innerW, innerH);
        ctx.fillStyle = rgba(PALETTE.lightningGold, pulse ? 0.55 : 0.35);
        ctx.fillRect(rect.x + 1, rect.y + 1, innerW, Math.max(3, Math.floor(innerH * 0.45)));
      } else if (tier === 2) {
        ctx.fillStyle = PALETTE.fireBlueMid;
        ctx.fillRect(rect.x + 1, rect.y + 1, innerW, innerH);
        ctx.fillStyle = rgba(PALETTE.fireBlueBright, 0.72);
        ctx.fillRect(rect.x + 1, rect.y + 1, innerW, Math.max(3, Math.floor(innerH * 0.45)));
      } else if (tier === 1) {
        ctx.fillStyle = '#B8780A';
        ctx.fillRect(rect.x + 1, rect.y + 1, innerW, innerH);
        ctx.fillStyle = PALETTE.ultGold;
        ctx.fillRect(rect.x + 1, rect.y + 1, innerW, Math.max(3, Math.floor(innerH * 0.35)));
      } else {
        ctx.fillStyle = '#9E610E';
        ctx.fillRect(rect.x + 1, rect.y + 1, fillW, innerH);
        ctx.fillStyle = PALETTE.oilWarmAmber;
        ctx.fillRect(rect.x + 1, rect.y + 1, fillW, Math.max(3, Math.floor(innerH * 0.4)));
      }
    }

    // Tier 1 twinkling golden metallic sparkles & shimmer sweep!
    if (tier === 1) {
      const sweepX = rect.x + 1 + Math.floor((this.time * 55) % Math.max(8, innerW));
      ctx.fillStyle = rgba(PALETTE.zxWhite, 0.52);
      ctx.fillRect(sweepX, rect.y + 1, Math.min(4, rect.x + rect.w - 1 - sweepX), innerH);
      for (let sp = 0; sp < 3; sp++) {
        const sx = rect.x + 6 + ((sp * 33 + Math.floor(this.time * 18)) % Math.max(8, rect.w - 12));
        const sy = rect.y + 2 + ((sp * 5) % Math.max(4, rect.h - 5));
        ctx.fillStyle = (Math.floor(this.time * 10) + sp) % 2 === 0 ? PALETTE.zxWhite : PALETTE.zxYellowLight;
        ctx.fillRect(sx, sy, 2, 2);
      }
    }

    // Re-draw foreground lightning/flames lightly over top rim so Tier 2 & Tier 3 pop on Layer 1!
    if (tier === 2) {
      drawBluePixelFlames(ctx, rect.x, rect.y, rect.w, 6, this.time + 0.35);
    } else if (tier === 3) {
      drawPurpleGoldLightning(ctx, rect.x, rect.y, rect.w, rect.h, this.time);
    }

    const earnedStr = formatCNMoney(snapshot.shiftEarnings, true);
    const quotaStr = formatCNMoney(quota, true);
    const label =
      tier === 3
        ? `⚡500%暴走! ${earnedStr}`
        : tier === 2
          ? `🔥200%+ ${earnedStr}`
          : tier === 1
            ? `✓达标 ${earnedStr}`
            : `${earnedStr}/${quotaStr}`;

    this.queueHdText(56, label, rect.x + rect.w / 2, rect.y + rect.h / 2, {
      size: isPortrait ? 9.4 : 7.4,
      minCssSize: 12,
      maxLogicalHeight: rect.h - 4,
      maxWidth: rect.w - 6,
      color:
        tier === 3
          ? pulse
            ? PALETTE.zxWhite
            : PALETTE.lightningGold
          : tier === 2
            ? PALETTE.fireBlueCore
            : tier === 1
              ? PALETTE.zxWhite
              : PALETTE.zxYellowLight,
      outlineColor: tier === 3 ? '#240542' : tier === 2 ? '#051E42' : '#0A0D1C',
      outlineWidth: 2.3,
      align: 'center',
      baseline: 'middle',
    });
  }

  /**
   * ⏩ Clean Speed Toggle Button (`hud_speed`, >= 24x24 logical px): `1x` cool dark / `1.5x` glowing amber-gold!
   */
  private drawSpeedHudButton(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    simSpeed: 1 | 1.5,
    hovered: boolean,
  ): void {
    const isFast = simSpeed === 1.5;
    const pulse = isFast && Math.floor(this.time * 8) % 2 === 0;

    if (isFast) {
      ctx.fillStyle = rgba(PALETTE.speedActiveBorder, pulse ? 0.32 : 0.18);
      ctx.fillRect(rect.x - 1, rect.y - 1, rect.w + 2, rect.h + 2);
    }

    drawPixelBox(
      ctx,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      isFast
        ? hovered
          ? '#875407'
          : PALETTE.speedActiveBg
        : hovered
          ? PALETTE.uiCardHover
          : '#141D38',
      isFast
        ? pulse
          ? PALETTE.zxWhite
          : PALETTE.speedActiveBorder
        : hovered
          ? PALETTE.zxYellow
          : PALETTE.uiBorderBright,
      isFast ? PALETTE.zxYellowLight : undefined,
    );

    this.queueHdText(55, isFast ? '1.5x' : '1x', rect.x + rect.w / 2, rect.y + rect.h / 2, {
      size: this.orientation === 'portrait' ? 9.5 : 7.8,
      minCssSize: 12,
      maxLogicalHeight: rect.h - 5,
      maxWidth: rect.w - 4,
      color: isFast ? PALETTE.zxYellowLight : PALETTE.uiText,
      outlineColor: isFast ? '#2E1602' : '#080B18',
      outlineWidth: 2.1,
      align: 'center',
      baseline: 'middle',
      mono: true,
    });
  }

  /**
   * 🎆 Spectacle-Aware Ultimate Button (`hud_ult`) showing active Spectacle icon & rainbow-gold pulse at 100%!
   */
  private drawUltHudButton(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    snapshot: HudSnapshot,
    hovered: boolean,
  ): void {
    const isPortrait = this.orientation === 'portrait';
    const charge = Math.max(0, Math.min(100, snapshot.ultCharge ?? 0));
    const specActive = Boolean(snapshot.spectacle?.active);
    const ultActive = specActive || (snapshot.ultActiveTimer ?? 0) > 0;
    const isReady = charge >= 100 && !ultActive;
    const specDef =
      SPECTACLE_DEFINITIONS[snapshot.activeSpectacleKind] ?? SPECTACLE_DEFINITIONS.golden_oil_tower;
    const rainbowPalette = [
      PALETTE.zxYellow,
      PALETTE.neonPink,
      PALETTE.neonCyan,
      PALETTE.lightningPurple,
      PALETTE.zxWhite,
    ];
    const rainbowCol = rainbowPalette[Math.floor(this.time * 12) % rainbowPalette.length];
    const pulse = Math.floor(this.time * 10) % 2 === 0;

    if (ultActive || isReady) {
      ctx.fillStyle = rgba(rainbowCol, 0.36);
      ctx.fillRect(rect.x - 1, rect.y - 1, rect.w + 2, rect.h + 2);
    }

    const bg = ultActive
      ? pulse
        ? '#7D3506'
        : '#541E05'
      : isReady
        ? pulse
          ? '#753B08'
          : '#4E1D3B'
        : hovered
          ? '#242F57'
          : '#141B36';
    const border =
      ultActive || isReady
        ? rainbowCol
        : hovered
          ? specDef.accentColor
          : '#4E5C8A';

    drawPixelBox(
      ctx,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      bg,
      border,
      ultActive || isReady ? PALETTE.zxWhite : undefined,
    );

    const innerW = rect.w - 2;
    const innerH = rect.h - 2;
    if (ultActive) {
      const activeFrac = specActive && snapshot.spectacle
        ? Math.max(0, Math.min(1, 1 - snapshot.spectacle.elapsed / Math.max(0.1, snapshot.spectacle.duration)))
        : Math.max(0, Math.min(1, (snapshot.ultActiveTimer ?? 0) / 6));
      ctx.fillStyle = pulse ? specDef.accentColor : specDef.secondaryColor;
      ctx.fillRect(rect.x + 1, rect.y + 1, Math.round(innerW * activeFrac), innerH);
    } else if (isReady) {
      ctx.fillStyle = pulse ? PALETTE.ultGold : specDef.accentColor;
      ctx.fillRect(rect.x + 1, rect.y + 1, innerW, innerH);
      const sweepX = rect.x + 1 + Math.floor((this.time * 54) % Math.max(6, innerW));
      ctx.fillStyle = rgba(PALETTE.zxWhite, 0.65);
      ctx.fillRect(sweepX, rect.y + 1, Math.min(4, rect.x + rect.w - 1 - sweepX), innerH);
    } else if (charge > 0) {
      const fillW = Math.round(innerW * (charge / 100));
      ctx.fillStyle = rgba(specDef.accentColor, 0.35);
      ctx.fillRect(rect.x + 1, rect.y + 1, fillW, innerH);
      ctx.fillStyle = specDef.accentColor;
      ctx.fillRect(rect.x + 1, rect.y + innerH - 2, fillW, 3);
    }

    const icon = specDef.icon;
    const label = specActive && snapshot.spectacle
      ? `${icon}${Math.max(0, snapshot.spectacle.duration - snapshot.spectacle.elapsed).toFixed(1)}s`
      : ultActive
        ? `${icon}${(snapshot.ultActiveTimer ?? 0).toFixed(1)}s`
        : snapshot.autoUltimate
          ? isPortrait ? '自动' : `${icon}自动 ${Math.floor(charge)}%`
          : isReady
            ? isPortrait ? `${icon}大招` : `${icon}大招[X]`
            : isPortrait ? `${icon}${Math.floor(charge)}%` : `${icon}${Math.floor(charge)}%[X]`;

    const twoLines = snapshot.autoUltimate && isPortrait && !ultActive;
    if (twoLines) {
      this.queueHdText(55, `${Math.floor(charge)}%`, rect.x + rect.w / 2, rect.y + 20, {
        size: 9, minCssSize: 10, maxLogicalHeight: 11, maxWidth: rect.w - 3,
        color: isReady ? '#251404' : PALETTE.zxWhite, align: 'center', baseline: 'middle',
      });
    }

    this.queueHdText(55, label, rect.x + rect.w / 2, rect.y + (twoLines ? 8 : rect.h / 2), {
      size: isPortrait ? 9.5 : 7.2,
      minCssSize: 12,
      maxLogicalHeight: rect.h - 5,
      maxWidth: rect.w - 4,
      color: isReady || ultActive ? '#1C0A02' : PALETTE.zxYellowLight,
      outlineColor: isReady || ultActive ? PALETTE.zxYellowLight : '#080B18',
      outlineWidth: isReady || ultActive ? 1.8 : 2.1,
      align: 'center',
      baseline: 'middle',
    });
  }

  private drawBuildHudButton(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    usedSlots: number,
    maxSlots: number,
    hovered: boolean,
  ): void {
    const isPortrait = this.orientation === 'portrait';
    const isFull = usedSlots >= maxSlots;
    const pulse = isFull && Math.floor(this.time * 6) % 2 === 0;

    if (isFull) {
      ctx.fillStyle = rgba(PALETTE.ultGold, pulse ? 0.3 : 0.16);
      ctx.fillRect(rect.x - 1, rect.y - 1, rect.w + 2, rect.h + 2);
    }

    drawPixelBox(
      ctx,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      isFull
        ? hovered
          ? '#7D4E0B'
          : '#593506'
        : hovered
          ? '#6E47E6'
          : PALETTE.buildPurple,
      isFull
        ? pulse
          ? PALETTE.zxWhite
          : PALETTE.zxYellow
        : hovered
          ? PALETTE.zxYellow
          : PALETTE.buildPurpleLight,
      isFull ? PALETTE.zxYellowLight : PALETTE.buildPurpleLight,
    );

    const textColor = isFull ? PALETTE.zxYellowLight : PALETTE.zxYellow;
    const outlineCol = isFull ? '#2E1602' : '#1E0E4D';

    if (!isPortrait) {
      const label = `卡 ${usedSlots}/${maxSlots}`;
      this.queueHdText(55, label, rect.x + rect.w / 2, rect.y + rect.h / 2, {
        size: 7.8,
        minCssSize: 12.5,
        maxLogicalHeight: rect.h - 6,
        maxWidth: rect.w - 6,
        color: textColor,
        outlineColor: outlineCol,
        outlineWidth: 2.2,
        align: 'center',
        baseline: 'middle',
      });
    } else {
      // Portrait 34x28 crisp 6-slot badge
      const label = `卡${usedSlots}/${maxSlots}`;
      this.queueHdText(55, label, rect.x + rect.w / 2, rect.y + rect.h / 2, {
        size: 10,
        minCssSize: 12,
        maxLogicalHeight: 16,
        maxWidth: rect.w - 4,
        color: textColor,
        outlineColor: outlineCol,
        outlineWidth: 2.1,
        align: 'center',
        baseline: 'middle',
      });
    }
  }

  private drawComboPill(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    snapshot: HudSnapshot,
    compact: boolean,
  ): void {
    const isFever = snapshot.feverTimer > 0;
    const isHot = snapshot.combo >= 3;

    if (isFever) {
      const pulse = Math.floor(this.time * 10) % 2 === 0;
      drawPixelBox(
        ctx,
        x,
        y,
        w,
        h,
        pulse ? '#66124A' : '#4D0C38',
        pulse ? PALETTE.zxYellow : PALETTE.neonPink,
      );
      if (!compact) {
        drawHudIcon(ctx, 'flame', x + 11, y + h / 2, PALETTE.zxYellow, 1);
      }
      const text = compact
        ? `FEVER ${Math.ceil(snapshot.feverTimer)}s`
        : `FEVER x${Math.max(1, snapshot.combo)} ${Math.ceil(snapshot.feverTimer)}s`;
      this.queueHdText(55, text, compact ? x + w / 2 : x + 20, y + h / 2, {
        size: 8,
        minCssSize: 12.5,
        maxLogicalHeight: h - 4,
        maxWidth: compact ? w - 6 : w - 24,
        color: PALETTE.zxYellow,
        align: compact ? 'center' : 'left',
        baseline: 'middle',
      });
      return;
    }

    if (snapshot.combo >= 1) {
      drawPixelBox(
        ctx,
        x,
        y,
        w,
        h,
        isHot ? '#4A1812' : PALETTE.uiPanel,
        isHot ? PALETTE.neonGold : PALETTE.uiBorder,
      );
      if (isHot && !compact) {
        drawHudIcon(ctx, 'flame', x + 11, y + h / 2, PALETTE.zxRedLight, 1);
      }
      const label = compact ? `x${snapshot.combo}连击` : `x${snapshot.combo} 连击${isHot ? '!' : ''}`;
      this.queueHdText(55, label, isHot && !compact ? x + 20 : x + w / 2, y + h / 2, {
        size: 8,
        minCssSize: 12.5,
        maxLogicalHeight: h - 4,
        maxWidth: isHot && !compact ? w - 24 : w - 8,
        color: isHot ? PALETTE.zxYellow : PALETTE.uiText,
        align: isHot && !compact ? 'left' : 'center',
        baseline: 'middle',
      });
      return;
    }

    drawPixelBox(ctx, x, y, w, h, '#10172E', '#253359');
    const idleLabel = compact
      ? `出餐 ${snapshot.serveCount}`
      : snapshot.heat > 0
        ? `出餐${snapshot.serveCount} · 热度${snapshot.heat}`
        : `已出餐 ${snapshot.serveCount} 单`;
    this.queueHdText(55, idleLabel, x + w / 2, y + h / 2, {
      size: 7.5,
      minCssSize: 12,
      maxLogicalHeight: h - 4,
      maxWidth: w - 8,
      color: PALETTE.uiMuted,
      align: 'center',
      baseline: 'middle',
    });
  }

  private drawHudButton(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    icon: HudIconKind,
    hovered: boolean,
  ): void {
    drawPixelBox(
      ctx,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      hovered ? PALETTE.uiCardHover : PALETTE.uiCard,
      hovered ? PALETTE.zxYellow : PALETTE.uiBorderBright,
    );
    drawHudIcon(
      ctx,
      icon,
      rect.x + rect.w / 2,
      rect.y + rect.h / 2,
      hovered ? PALETTE.zxYellow : PALETTE.uiText,
      1,
    );
  }

  private drawGoldenUltBorder(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const step = 10;
    const phase = Math.floor(this.time * 18);
    // Warm translucent golden edge glow
    ctx.fillStyle = rgba(PALETTE.ultGold, 0.14);
    ctx.fillRect(0, 0, w, 5);
    ctx.fillRect(0, h - 5, w, 5);
    ctx.fillRect(0, 0, 5, h);
    ctx.fillRect(w - 5, 0, 5, h);

    // Chasing blazing gold/white/amber double marquee dashes
    for (let x = 0, idx = 0; x < w; x += step, idx++) {
      const m = (idx + phase) % 3;
      const col = m === 0 ? PALETTE.zxWhite : m === 1 ? PALETTE.ultGold : PALETTE.ultAmber;
      ctx.fillStyle = col;
      ctx.fillRect(x, 0, Math.min(step - 1, w - x), 3);
      ctx.fillRect(x, h - 3, Math.min(step - 1, w - x), 3);
    }
    for (let y = 0, idx = 0; y < h; y += step, idx++) {
      const m = (idx + phase) % 3;
      const col = m === 0 ? PALETTE.ultGold : m === 1 ? PALETTE.zxWhite : PALETTE.ultAmber;
      ctx.fillStyle = col;
      ctx.fillRect(0, y, 3, Math.min(step - 1, h - y));
      ctx.fillRect(w - 3, y, 3, Math.min(step - 1, h - y));
    }
  }

  /**
   * 4-Edge Dynamic Elemental Energy Border for ALL 4 Full-Screen Spectacle Ultimates (Layer 1, 0 text):
   *   - golden_oil_tower      : Burning molten fire rings & leaping flame tongues along all 4 edges
   *   - chili_street_takeover : Crackling crimson-magenta-violet plasma arcs & jagged spikes
   *   - hundred_pigeon_raid   : Supersonic gold-cyan-white wind streaks tearing around all 4 edges
   *   - aurora_chip_nuke      : Flowing tri-color violet-cyan-gold aurora plasma energy waves
   */
  private drawSpectacleBorder(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    spec: SpectacleState,
  ): void {
    const def = SPECTACLE_DEFINITIONS[spec.kind] ?? SPECTACLE_DEFINITIONS.golden_oil_tower;
    const climaxBoost = spec.climaxFired ? 2 : 0;
    const glowThick = 9 + climaxBoost;

    // 1. Soft translucent elemental rim glow along all 4 edges
    ctx.fillStyle = rgba(def.accentColor, spec.climaxFired ? 0.34 : 0.24);
    ctx.fillRect(0, 0, w, glowThick);
    ctx.fillRect(0, h - glowThick, w, glowThick);
    ctx.fillRect(0, 0, glowThick, h);
    ctx.fillRect(w - glowThick, 0, glowThick, h);

    if (spec.kind === 'golden_oil_tower') {
      // Burning elemental fire tongues & ember sparks licking inward along ALL 4 edges!
      const step = 8;
      for (let x = 0, i = 0; x < w; x += step, i++) {
        const waveT = Math.sin(this.time * 16 + i * 0.9) * 0.5 + 0.5;
        const waveB = Math.cos(this.time * 18 - i * 1.1) * 0.5 + 0.5;
        const fTop = Math.round(4 + waveT * (5 + climaxBoost));
        const fBot = Math.round(4 + waveB * (5 + climaxBoost));

        ctx.fillStyle = PALETTE.dragonCrimson;
        ctx.fillRect(x, 0, step, fTop);
        ctx.fillRect(x, h - fBot, step, fBot);

        ctx.fillStyle = PALETTE.dragonAmber;
        ctx.fillRect(x + 1, 0, step - 2, Math.max(2, fTop - 2));
        ctx.fillRect(x + 1, h - Math.max(2, fBot - 2), step - 2, Math.max(2, fBot - 2));

        ctx.fillStyle = waveT > 0.65 ? PALETTE.zxWhite : PALETTE.zxYellow;
        ctx.fillRect(x + 2, 0, Math.max(2, step - 4), Math.max(2, Math.floor(fTop * 0.45)));
        ctx.fillStyle = waveB > 0.65 ? PALETTE.zxWhite : PALETTE.zxYellow;
        ctx.fillRect(
          x + 2,
          h - Math.max(2, Math.floor(fBot * 0.45)),
          Math.max(2, step - 4),
          Math.max(2, Math.floor(fBot * 0.45)),
        );
      }
      for (let y = 0, i = 0; y < h; y += step, i++) {
        const waveL = Math.sin(this.time * 17 + i * 1.05) * 0.5 + 0.5;
        const waveR = Math.cos(this.time * 15 - i * 0.95) * 0.5 + 0.5;
        const fL = Math.round(4 + waveL * (5 + climaxBoost));
        const fR = Math.round(4 + waveR * (5 + climaxBoost));

        ctx.fillStyle = PALETTE.dragonCrimson;
        ctx.fillRect(0, y, fL, step);
        ctx.fillRect(w - fR, y, fR, step);
        ctx.fillStyle = PALETTE.dragonGold;
        ctx.fillRect(0, y + 1, Math.max(2, fL - 2), step - 2);
        ctx.fillRect(w - Math.max(2, fR - 2), y + 1, Math.max(2, fR - 2), step - 2);
        ctx.fillStyle = PALETTE.zxWhite;
        ctx.fillRect(0, y + 2, 2, Math.max(2, step - 4));
        ctx.fillRect(w - 2, y + 2, 2, Math.max(2, step - 4));
      }
      return;
    }

    if (spec.kind === 'chili_street_takeover') {
      // Crackling crimson-magenta-violet plasma arcs racing around ALL 4 edges!
      const tick = Math.floor(this.time * 24);
      const seg = 10;
      for (let x = 0, i = 0; x < w; x += seg, i++) {
        const jagT = 2 + (((tick * 7 + i * 13) % 7) + climaxBoost);
        const jagB = 2 + (((tick * 11 + i * 17) % 7) + climaxBoost);
        const col = (i + tick) % 3 === 0 ? PALETTE.auroraPurple : PALETTE.chiliCrimson;
        ctx.fillStyle = col;
        ctx.fillRect(x, 0, seg, jagT);
        ctx.fillRect(x, h - jagB, seg, jagB);
        ctx.fillStyle = (i + tick) % 2 === 0 ? PALETTE.zxYellow : PALETTE.zxWhite;
        ctx.fillRect(x + 2, Math.max(0, jagT - 2), seg - 4, 2);
        ctx.fillRect(x + 2, Math.min(h - 2, h - jagB), seg - 4, 2);
      }
      for (let y = 0, i = 0; y < h; y += seg, i++) {
        const jagL = 2 + (((tick * 9 + i * 19) % 7) + climaxBoost);
        const jagR = 2 + (((tick * 13 + i * 23) % 7) + climaxBoost);
        const col = (i + tick) % 3 === 0 ? PALETTE.chiliMagenta : PALETTE.chiliCrimson;
        ctx.fillStyle = col;
        ctx.fillRect(0, y, jagL, seg);
        ctx.fillRect(w - jagR, y, jagR, seg);
        ctx.fillStyle = (i + tick) % 2 === 0 ? PALETTE.zxWhite : PALETTE.zxYellow;
        ctx.fillRect(Math.max(0, jagL - 2), y + 2, 2, seg - 4);
        ctx.fillRect(Math.min(w - 2, w - jagR), y + 2, 2, seg - 4);
      }
      return;
    }

    if (spec.kind === 'hundred_pigeon_raid') {
      // High-velocity sonic wind streaks tearing rapidly around ALL 4 edges!
      const streakW = 22;
      const shift = Math.floor(this.time * 280);
      ctx.fillStyle = PALETTE.ultGold;
      ctx.fillRect(0, 0, w, 3);
      ctx.fillRect(0, h - 3, w, 3);
      ctx.fillRect(0, 0, 3, h);
      ctx.fillRect(w - 3, 0, 3, h);

      for (let x = -(shift % streakW), i = 0; x < w; x += streakW, i++) {
        const col = i % 3 === 0 ? PALETTE.zxWhite : i % 3 === 1 ? PALETTE.sonicCyan : PALETTE.slashGold;
        ctx.fillStyle = col;
        ctx.fillRect(x, 2, streakW - 6, 3 + climaxBoost);
        ctx.fillRect(w - x - streakW + 6, h - 5 - climaxBoost, streakW - 6, 3 + climaxBoost);
      }
      for (let y = -(shift % streakW), i = 0; y < h; y += streakW, i++) {
        const col = i % 3 === 0 ? PALETTE.sonicCyan : i % 3 === 1 ? PALETTE.zxWhite : PALETTE.slashGold;
        ctx.fillStyle = col;
        ctx.fillRect(2, y, 3 + climaxBoost, streakW - 6);
        ctx.fillRect(w - 5 - climaxBoost, h - y - streakW + 6, 3 + climaxBoost, streakW - 6);
      }
      return;
    }

    // `aurora_chip_nuke`: Flowing Tri-Color Aurora Energy Waves (#C25BFF + #38E2F2 + #FFE41E)!
    const step = 8;
    for (let x = 0, i = 0; x < w; x += step, i++) {
      const wave = Math.sin(x * 0.045 + this.time * 9);
      const thick = Math.round(4 + (wave * 0.5 + 0.5) * (4 + climaxBoost));
      const col =
        wave > 0.35
          ? PALETTE.auroraCyan
          : wave < -0.35
            ? PALETTE.auroraPurple
            : PALETTE.lightningGold;
      ctx.fillStyle = col;
      ctx.fillRect(x, 0, step, thick);
      ctx.fillRect(x, h - thick, step, thick);
      if ((i + Math.floor(this.time * 16)) % 4 === 0) {
        ctx.fillStyle = PALETTE.zxWhite;
        ctx.fillRect(x + 2, 1, 3, 2);
        ctx.fillRect(x + 2, h - 3, 3, 2);
      }
    }
    for (let y = 0, i = 0; y < h; y += step, i++) {
      const wave = Math.cos(y * 0.045 - this.time * 9);
      const thick = Math.round(4 + (wave * 0.5 + 0.5) * (4 + climaxBoost));
      const col =
        wave > 0.35
          ? PALETTE.auroraPurple
          : wave < -0.35
            ? PALETTE.auroraCyan
            : PALETTE.lightningGold;
      ctx.fillStyle = col;
      ctx.fillRect(0, y, thick, step);
      ctx.fillRect(w - thick, y, thick, step);
      if ((i + Math.floor(this.time * 16)) % 4 === 0) {
        ctx.fillStyle = PALETTE.zxWhite;
        ctx.fillRect(1, y + 2, 2, 3);
        ctx.fillRect(w - 3, y + 2, 2, 3);
      }
    }
  }

  private drawOverclockBorder(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const step = 12;
    const phase = Math.floor(this.time * 16);
    ctx.fillStyle = rgba(PALETTE.frenzyGold, 0.11);
    ctx.fillRect(0, 0, w, 3);
    ctx.fillRect(0, h - 3, w, 3);
    ctx.fillRect(0, 0, 3, h);
    ctx.fillRect(w - 3, 0, 3, h);

    for (let x = 0, idx = 0; x < w; x += step, idx++) {
      const col = (idx + phase) % 2 === 0 ? PALETTE.frenzyGold : PALETTE.frenzyOrange;
      ctx.fillStyle = col;
      ctx.fillRect(x, 0, Math.min(step - 2, w - x), 2);
      ctx.fillRect(x, h - 2, Math.min(step - 2, w - x), 2);
    }
    for (let y = 0, idx = 0; y < h; y += step, idx++) {
      const col = (idx + phase) % 2 === 0 ? PALETTE.frenzyOrange : PALETTE.frenzyGold;
      ctx.fillStyle = col;
      ctx.fillRect(0, y, 2, Math.min(step - 2, h - y));
      ctx.fillRect(w - 2, y, 2, Math.min(step - 2, h - y));
    }
  }

  private drawFeverBorder(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const step = 12;
    const phase = Math.floor(this.time * 14);
    for (let x = 0, idx = 0; x < w; x += step, idx++) {
      const col = (idx + phase) % 2 === 0 ? PALETTE.zxYellow : PALETTE.neonPink;
      ctx.fillStyle = col;
      ctx.fillRect(x, 0, Math.min(step - 2, w - x), 2);
      ctx.fillRect(x, h - 2, Math.min(step - 2, w - x), 2);
    }
    for (let y = 0, idx = 0; y < h; y += step, idx++) {
      const col = (idx + phase) % 2 === 0 ? PALETTE.neonPink : PALETTE.zxYellow;
      ctx.fillStyle = col;
      ctx.fillRect(0, y, 2, Math.min(step - 2, h - y));
      ctx.fillRect(w - 2, y, 2, Math.min(step - 2, h - y));
    }
  }
}
