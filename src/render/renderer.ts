/**
 * High-craft Dual-Layer 2D Canvas Renderer for 《正新鸡排：像素深夜摊》 v4.0.
 *
 * Architecture — True Dual-Layer Pipeline:
 *   Layer 1 (`pixelCanvas`, 640x360 landscape or 360x640 portrait):
 *     100% pure retro pixel art drawn at integer coordinates with `imageSmoothingEnabled = false`.
 *     ZERO text is ever drawn onto `pixelCanvas`.
 *   Layer 2 (`this.canvas`, native CSS × DPR physical resolution):
 *     1. Nearest-neighbor blit of `pixelCanvas` (with centered Bullet-Time zoom when active).
 *     2. Switch to `imageSmoothingEnabled = true` and flush z-sorted HD UI / Chinese typography,
 *        Oil Overheat gauge & Cool-Oil CTA, Hardcore Circuit Breaker panel, Inspection Audit badge,
 *        Boss Phase-2 Enrage Cut-in, Dual Rascals, Takeout Overflow FX, and Bullet-Time Cinema!
 */

import {
  BOSS_DEFINITIONS,
  FOODS,
  ROGUE_CARD_MAP,
  SEASONINGS,
  SEASONING_LIST,
} from '../config/gameData';
import type {
  BossId,
  BossState,
  BulletTimeState,
  CircuitBreakerState,
  CustomerEntity,
  FoodKind,
  FryerSlot,
  HudSnapshot,
  InspectionAuditState,
  LayoutOrientation,
  PlatedItem,
  RogueArchetype,
  SeasoningKind,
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
  drawChickenKingMascot,
  drawCircuitBreakerPanelSprite,
  drawConveyorBeltSprite,
  drawCustomerSprite,
  drawDeliveryBag,
  drawElectricSparks,
  drawFlourBowl,
  drawFoodSprite,
  drawHudIcon,
  drawOilCoolIcon,
  drawPigeonSprite,
  drawPurpleGrudgeAura,
  drawRascalMischiefSprite,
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

interface FloatingTextItem {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  big: boolean;
  life: number;
  maxLife: number;
}

interface ServeArcItem {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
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
  rascal_frenzy: '😜',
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

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.ceil(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatBossProgress(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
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

  private readonly hdOps: HdDrawOp[] = [];
  private hdSeq = 0;

  private readonly pendingEffects: VisualEffectEvent[] = [];
  private readonly particles: PixelParticle[] = [];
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

    // Flush queued effect events now that we have current layout coordinates
    this.consumeEffects(layout, zones, snapshot);
    this.updateParticles(safeDt, layout, zones, snapshot);

    const { width, height } = layout;

    // Base fill so screen shake never shows unrendered edges
    pCtx.fillStyle = PALETTE.skyTop;
    pCtx.fillRect(0, 0, width, height);

    // Integer screen shake offset (applied cleanly in lockstep to BOTH Layer 1 and Layer 2!)
    let shakeX = 0;
    let shakeY = 0;
    if (snapshot.shakeTimer > 0 && snapshot.shakeIntensity > 0) {
      const mag = Math.min(6, Math.max(1, Math.round(snapshot.shakeIntensity)));
      shakeX = Math.round((Math.random() * 2 - 1) * mag);
      shakeY = Math.round((Math.random() * 2 - 1) * mag);
    }

    pCtx.save();
    if (shakeX !== 0 || shakeY !== 0) {
      pCtx.translate(shakeX, shakeY);
    }

    const isTitle = snapshot.phase === 'title';

    // === LAYER 1: PURE RETRO PIXEL ART (ZERO TEXT ON pixelCanvas) ===

    // 1. Rainy Night Sky, Distant Pixel City & Street Neon Boxes
    this.drawNightSkyAndCity(pCtx, layout, snapshot);

    // 2. Back-layer Rain Streaks
    this.drawRainLayer(pCtx, layout, snapshot.rainIntensity, 0);

    // 3. Power Flicker OR Hardcore Circuit Overload Blackout Dimming on Alley Backdrop
    const breakerActive = Boolean(snapshot.circuitBreaker?.active);
    if (snapshot.powerDim > 0 || breakerActive) {
      const flickerPulse = 0.85 + 0.15 * Math.sin(this.time * 28);
      const baseDim = breakerActive
        ? Math.max(0.56, snapshot.powerDim * 0.78)
        : snapshot.powerDim * 0.78;
      pCtx.fillStyle = rgba('#040716', Math.min(0.84, baseDim * flickerPulse));
      pCtx.fillRect(0, 0, width, layout.counterY);
    }

    // 4. Stall Backframe, Signboard, Awning, Bulbs, Lanterns & Helper Mascot
    this.drawStallStructureAndSign(pCtx, layout, zones, snapshot, isTitle);

    // 5. Title Showcase OR Active Gameplay Window + Counter + v3/v4 Chain Bar
    if (isTitle) {
      this.drawTitleShowcase(pCtx, layout, zones, snapshot);
    } else {
      // Circling Worker Pigeons & 👑 金冠鸽王 along the upper awning sky lane!
      this.drawWorkerPigeonSquad(pCtx, layout, snapshot);

      // Customer Window
      this.drawCustomers(pCtx, layout, snapshot);

      // Stainless Steel Counter & All 4 Gameplay Zones + Automation God-Gear + Oil Overheat Gauge
      this.drawCounterWorkspace(pCtx, layout, zones, snapshot);

      // Build 连锁触发栏 + Live Multiplier Pills + Active Tactical Badges + Smart Space Cue
      this.renderChainBar(pCtx, layout, zones, snapshot);

      // Helper Mascot speech bubble (queued onto Layer 2 so nothing bleeds through)
      const hasHelper =
        (snapshot.upgrades.helper_king ?? 0) >= 1 ||
        (snapshot.cards?.side_king_turbo ?? 0) >= 1 ||
        (snapshot.cards?.side_chaos_tamer ?? 0) >= 1;
      if (hasHelper && snapshot.helperAnimTimer > 0 && snapshot.helperSpeech) {
        this.queueHelperSpeech(zones.helperSpot, snapshot.helperSpeech, layout.width);
      }

      // Pigeon Thief (high-priority foreground threat!)
      if (snapshot.pigeon.active) {
        this.drawPigeon(pCtx, layout, snapshot);
      }

      // Boss 3 Dual Simultaneous Rascal Mischief Kids (highest-priority foreground threats!)
      this.drawRascals(pCtx, layout, zones, snapshot);

      // Hardcore Circuit Overload Electric Breaker Panel (highest-priority interactive overlay!)
      if (breakerActive && snapshot.circuitBreaker) {
        this.drawCircuitBreakerOverlay(pCtx, zones.breakerOverlay, snapshot.circuitBreaker);
      }

      // Hover feedback crisp pixel border
      if (this.hoverHitboxId) {
        const hovered = layout.hitboxes.find((h) => h.id === this.hoverHitboxId);
        if (
          hovered &&
          hovered.action.type !== 'shoo_pigeon' &&
          hovered.action.type !== 'flick_rascal' &&
          hovered.action.type !== 'repair_breaker'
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

    // 7. v3/v4 Dopamine Chain FX (Aroma Waves, Oil Arcs, Energy Beams), Takeout & Serve Arcs, Particles
    this.drawAromaWaves(pCtx);
    this.drawOilChainArcs(pCtx);
    this.drawChainBeams(pCtx);
    this.drawServeArcs(pCtx);
    this.drawTakeoutArcs(pCtx);
    this.drawParticles(pCtx);
    this.queueFloatingTexts();
    this.queueMultiplierAvalanches();

    // 8. Boss Progress Bar / Boss Cut-ins / Inspection Audit / Tutorial Ribbon / Event Banner / Golden Time / Top HUD
    if (!isTitle) {
      const hasEventBanner = Boolean(snapshot.activeEvent && snapshot.activeEvent.bannerTimer > 0);
      const hasBoss = snapshot.boss !== null;
      const hasInspection = Boolean(snapshot.inspection?.active);

      if (hasBoss && snapshot.boss) {
        this.queueBossProgressBar(zones.bossBar, snapshot.boss, snapshot);
        if (snapshot.boss.introTimer > 0) {
          this.queueBossIntroCutIn(layout, snapshot.boss, snapshot.day);
        }
        if ((snapshot.boss.phase2BannerTimer ?? 0) > 0) {
          this.queueBossPhase2CutIn(layout, snapshot.boss);
        }
      } else if (snapshot.tutorialHint && !hasEventBanner && !hasInspection) {
        this.queueTutorialRibbon(zones.tutorialBar, snapshot.tutorialHint);
      }

      const hasBossCutIn = Boolean(
        hasBoss &&
          snapshot.boss &&
          (snapshot.boss.introTimer > 0 || (snapshot.boss.phase2BannerTimer ?? 0) > 0),
      );
      if (hasInspection && snapshot.inspection && !hasBossCutIn) {
        this.queueInspectionBadge(
          layout,
          zones.inspectionBadge,
          snapshot.inspection,
          hasBoss || hasEventBanner,
        );
      }

      if (hasEventBanner) {
        this.queueEventBanner(layout, snapshot);
      }

      if ((snapshot.ultActiveTimer ?? 0) > 0) {
        this.queueGoldenUltBanner(layout, snapshot.ultActiveTimer ?? 0);
      }

      // Top HUD Bar (Layer 1 pixel frame & icons + Layer 2 crisp HD text, hearts, quota gauge, ult & 6-slot build button)
      this.drawTopHud(pCtx, layout, zones, snapshot);
    }

    // 9. Golden Time Ultimate Border OR Fever Mode Neon Border & Hitstop Flash
    if ((snapshot.ultActiveTimer ?? 0) > 0) {
      this.drawGoldenUltBorder(pCtx, width, height);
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
    const bt = snapshot.bulletTime;
    const btActive = Boolean(bt?.active);
    const btZoom = btActive ? Math.max(1, Math.min(1.12, bt.zoom || 1.0)) : 1;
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
      if (this.hdOps[i].z >= 95) break;
      this.hdOps[i].draw(displayCtx, metrics);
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
            progress: 0,
            duration: 0.32,
            reward: ev.reward,
            combo: ev.combo,
            perfect: ev.perfect,
          });
          break;
        }

        case 'floating_text': {
          const x = Math.max(36, Math.min(layout.width - 36, ev.xNorm * layout.width));
          const y = Math.max(44, Math.min(layout.height - 24, ev.yNorm * layout.height));
          this.pushFloatingText(x, y, ev.text, ev.color, Boolean(ev.big), zones, snapshot.boss !== null, layout);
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
          // Joyful fountain of spinning gold pixel coins + radiant stars!
          const cx = Math.max(24, Math.min(layout.width - 24, ev.xNorm * layout.width));
          const cy = Math.max(44, Math.min(layout.height - 24, ev.yNorm * layout.height));
          const count = Math.max(12, Math.min(36, ev.count || 18));
          for (let i = 0; i < count; i++) {
            const spread = (Math.random() - 0.5) * 140;
            const lift = -72 - Math.random() * 88;
            this.particles.push({
              x: cx + (Math.random() - 0.5) * 18,
              y: cy + (Math.random() - 0.5) * 10,
              vx: spread,
              vy: lift,
              life: 0.8 + Math.random() * 0.45,
              maxLife: 1.25,
              size: 3,
              color: i % 4 === 0 ? PALETTE.zxWhite : i % 2 === 0 ? PALETTE.zxYellow : PALETTE.neonGold,
              gravity: 215,
              drag: 0.985,
              kind: i % 5 === 0 ? 'star' : 'coin',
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
          // Cap simultaneous avalanches to <= 2 (dropping oldest) with distinct non-overlapping vertical lanes!
          while (this.avalanches.length >= 2) {
            this.avalanches.shift();
          }
          const lane: 0 | 1 = this.avalanches.some((a) => a.lane === 0) ? 1 : 0;
          const isPortrait = this.orientation === 'portrait';
          const laneY = isPortrait ? (lane === 0 ? 140 : 180) : lane === 0 ? 113 : 151;
          const ax = layout.width * 0.5;

          this.avalanches.push({
            x: ax,
            y: laneY,
            lane,
            base: ev.base,
            factors: [...ev.factors],
            total: ev.total,
            tag: ev.tag || '🔥 暴击雪崩!',
            life: 1.55,
            maxLife: 1.55,
          });

          // Celebratory burst of crisp golden stars framing the equation popup!
          for (let i = 0; i < 14; i++) {
            const ang = (Math.PI * 2 * i) / 14;
            const spd = 38 + Math.random() * 52;
            this.particles.push({
              x: ax,
              y: laneY,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 10,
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

        // === NEW v4.0 OIL COOL MIST & TAKEOUT OVERFLOW FX ===

        case 'oil_cool_mist': {
          // Refreshing cyan-white pixel steam burst & ice sparkles rising across ALL oil vats!
          const fZone = zones.fryerZone;
          for (let fIdx = 0; fIdx < layout.fryerRects.length; fIdx++) {
            const rect = layout.fryerRects[fIdx];
            const cx = rect.x + rect.w * 0.5;
            const cy = rect.y + rect.h * 0.45;
            this.particles.push({
              x: cx,
              y: cy,
              vx: 0,
              vy: 0,
              life: 0.44,
              maxLife: 0.44,
              size: 24,
              color: PALETTE.oilCoolCyan,
              gravity: 0,
              drag: 1,
              kind: 'ring',
              phase: fIdx,
            });
            for (let i = 0; i < 10; i++) {
              this.particles.push({
                x: rect.x + 6 + Math.random() * (rect.w - 12),
                y: rect.y + rect.h * 0.65 - Math.random() * 14,
                vx: (Math.random() - 0.5) * 34,
                vy: -32 - Math.random() * 44,
                life: 0.58 + Math.random() * 0.34,
                maxLife: 0.92,
                size: i % 3 === 0 ? 3 : 2,
                color:
                  i % 3 === 0
                    ? PALETTE.zxWhite
                    : i % 2 === 0
                      ? PALETTE.oilCoolCyan
                      : PALETTE.iceLight,
                gravity: -16,
                drag: 0.95,
                kind: i % 3 === 0 ? 'star' : 'smoke',
                phase: Math.random() * 6,
              });
            }
          }
          this.pushFloatingText(
            fZone.x + fZone.w * 0.5,
            fZone.y + 18,
            '🧊 换油降温 · 油锅清爽!',
            PALETTE.oilCoolCyan,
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
            `🛵顺风外卖 +¥${ev.payout}`,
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
   * Push a floating text with Boss-bar clearance, duplicate suppression, and arcade vertical
   * de-stacking so simultaneous fryer/chain bursts never pile on the exact same pixel line.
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
  ): void {
    if (!text) return;
    const x = Math.max(40, Math.min(layout.width - 40, rawX));
    let y = Math.max(46, Math.min(layout.height - 20, rawY));

    // Keep floating text strictly clear of Boss progress bar (`0 / 10`)!
    if (hasBoss) {
      const bTop = zones.bossBar.y - 6;
      const bBot = zones.bossBar.y + zones.bossBar.h + 6;
      if (y >= bTop && y <= bBot) {
        y = zones.bossBar.y + zones.bossBar.h + 11;
      }
    }

    // Suppress identical rapid duplicate at virtually the same spot
    for (let i = 0; i < this.floatingTexts.length; i++) {
      const ft = this.floatingTexts[i];
      if (
        ft.text === text &&
        ft.maxLife - ft.life < 0.25 &&
        Math.abs(ft.x - x) < 36 &&
        Math.abs(ft.y - y) < 22
      ) {
        return;
      }
    }

    // Vertically de-stack nearby bursts by 13px increments
    const step = 13;
    const minY = hasBoss ? zones.bossBar.y + zones.bossBar.h + 9 : 48;
    for (let attempt = 0; attempt < 6; attempt++) {
      const collides = this.floatingTexts.some(
        (ft) => Math.abs(ft.x - x) < 56 && Math.abs(ft.y - y) < step,
      );
      if (!collides) break;
      if (y - step >= minY) {
        y -= step;
      } else {
        y = Math.min(layout.height - 20, y + step);
      }
    }

    while (this.floatingTexts.length >= 8) {
      this.floatingTexts.shift();
    }

    const life = big ? 1.15 : 0.92;
    this.floatingTexts.push({
      x,
      y,
      vy: big ? -24 : -18,
      text,
      color,
      big,
      life,
      maxLife: life,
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

    // Continuous ambient fryer steam, drink cold mist, fever & Golden Time sparkles
    this.ambientTimer += dt;
    if (this.ambientTimer >= 0.14) {
      this.ambientTimer = 0;

      // Active fryer rising steam wisps & Oil Overheat / Lockout thick black pixel smoke!
      const oilHeat = snapshot.oilHeat ?? 0;
      const oilLocked = (snapshot.oilLockTimer ?? 0) > 0;
      for (let i = 0; i < snapshot.fryers.length; i++) {
        const f = snapshot.fryers[i];
        const rect = layout.fryerRects[i];
        if (!f || !f.unlocked || !rect) continue;
        if (oilLocked) {
          // Thick rising black smoke clouds during oil lockout!
          for (let s = 0; s < 2; s++) {
            this.particles.push({
              x: rect.x + 8 + Math.random() * (rect.w - 16),
              y: rect.y + rect.h * 0.52,
              vx: (Math.random() - 0.5) * 14,
              vy: -24 - Math.random() * 24,
              life: 0.72 + Math.random() * 0.3,
              maxLife: 1.02,
              size: 4 + Math.floor(Math.random() * 3),
              color: s === 0 ? '#181518' : '#382F32',
              gravity: -10,
              drag: 0.96,
              kind: 'smoke',
              phase: Math.random() * 6,
            });
          }
        } else if (oilHeat >= 75 && Math.random() < 0.7) {
          // Overheating danger dark-amber smoke wisps!
          this.particles.push({
            x: rect.x + 10 + Math.random() * (rect.w - 20),
            y: rect.y + rect.h * 0.45,
            vx: (Math.random() - 0.5) * 12,
            vy: -20 - Math.random() * 18,
            life: 0.65,
            maxLife: 0.65,
            size: 3,
            color: Math.random() < 0.5 ? '#362626' : PALETTE.oilDangerRed,
            gravity: -8,
            drag: 0.97,
            kind: 'smoke',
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
            color: isBurnt ? '#3A3131' : PALETTE.zxCream,
            gravity: -6,
            drag: 0.98,
            kind: 'smoke',
            phase: Math.random() * 6,
          });
        }
      }

      // Crackling electric sparks emitting from tripped circuit breaker panel
      if (snapshot.circuitBreaker?.active) {
        const bo = zones.breakerOverlay;
        for (let e = 0; e < 2; e++) {
          this.particles.push({
            x: bo.x + Math.random() * bo.w,
            y: bo.y + Math.random() * bo.h,
            vx: (Math.random() - 0.5) * 68,
            vy: -18 - Math.random() * 38,
            life: 0.28 + Math.random() * 0.16,
            maxLife: 0.44,
            size: 2,
            color: e === 0 ? PALETTE.breakerSparkCyan : PALETTE.breakerHazardYellow,
            gravity: 110,
            drag: 0.92,
            kind: 'spark',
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

      // Golden Time Ultimate floating golden sparkles & stars!
      if ((snapshot.ultActiveTimer ?? 0) > 0) {
        for (let g = 0; g < 2; g++) {
          this.particles.push({
            x: 12 + Math.random() * (layout.width - 24),
            y: layout.height - 14 - Math.random() * (layout.height * 0.45),
            vx: (Math.random() - 0.5) * 18,
            vy: -30 - Math.random() * 28,
            life: 0.85,
            maxLife: 0.85,
            size: g === 0 ? 3 : 2,
            color: g === 0 ? PALETTE.ultGold : PALETTE.zxWhite,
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
        const coinCount = arc.perfect ? 10 : 6;
        for (let c = 0; c < coinCount; c++) {
          const ang = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7;
          const spd = 34 + Math.random() * 48;
          this.particles.push({
            x: arc.endX,
            y: arc.endY,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 16,
            life: 0.55 + Math.random() * 0.25,
            maxLife: 0.8,
            size: 3,
            color: c % 3 === 0 ? PALETTE.zxWhite : PALETTE.zxYellow,
            gravity: 130,
            drag: 0.96,
            kind: 'coin',
            phase: Math.random() * 6,
          });
        }
        if (arc.reward > 0) {
          this.pushFloatingText(
            arc.endX,
            arc.endY - 8,
            `+¥${arc.reward}${arc.perfect ? ' ★' : ''}`,
            arc.perfect ? PALETTE.zxYellow : PALETTE.neonGreen,
            arc.perfect || arc.combo >= 3,
            zones,
            snapshot.boss !== null,
            layout,
          );
        }
        this.serveArcs.splice(i, 1);
      }
    }

    // Update v4.0 Takeout Overflow Fly-out Arcs (顺风外卖单 zipping off right edge!)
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
        for (let c = 0; c < 4; c++) {
          this.particles.push({
            x: layout.width - 6,
            y: Math.max(40, Math.min(layout.height - 20, arc.endY)),
            vx: -24 - Math.random() * 34,
            vy: -18 - Math.random() * 28,
            life: 0.45,
            maxLife: 0.45,
            size: 2,
            color: c % 2 === 0 ? PALETTE.zxYellow : PALETTE.neonCyan,
            gravity: 110,
            drag: 0.95,
            kind: 'coin',
            phase: Math.random() * 6,
          });
        }
        this.takeoutArcs.splice(i, 1);
      }
    }

    // Update v3.0 Chain Energy Beams
    for (let i = this.chainBeams.length - 1; i >= 0; i--) {
      this.chainBeams[i].life -= dt;
      if (this.chainBeams[i].life <= 0) {
        this.chainBeams.splice(i, 1);
      }
    }
    if (this.chainBeams.length > 10) {
      this.chainBeams.splice(0, this.chainBeams.length - 10);
    }

    // Update v3.0 Oil Splash Arcs (emitting sizzling gold droplets along flight!)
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

    // Update v3.0 Spice Aroma Waves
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

    // Update v3.0 Multiplier Avalanche Equation Popups (strictly <= 2 simultaneous lanes)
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

    // Update floating texts
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
      ft.vy *= Math.pow(0.94, dt * 60);
    }
  }

  // ==========================================================================
  // 1. NIGHT SKY, DITHERED HORIZON, PIXEL SKYLINE & NEON STREET SIGNS
  // ==========================================================================

  private drawNightSkyAndCity(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    snapshot: HudSnapshot,
  ): void {
    const { width, counterY } = layout;

    // Banded midnight indigo pixel sky gradient with subtle pixel dithering
    const skyH = counterY;
    const bands = [
      { y: 0, h: Math.floor(skyH * 0.28), color: PALETTE.skyTop },
      { y: Math.floor(skyH * 0.28), h: Math.floor(skyH * 0.26), color: PALETTE.skyUpper },
      { y: Math.floor(skyH * 0.54), h: Math.floor(skyH * 0.24), color: PALETTE.skyMid },
      { y: Math.floor(skyH * 0.78), h: skyH - Math.floor(skyH * 0.78), color: PALETTE.skyHorizon },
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

    // Distant warm horizon street haze (tinted subtly for Boss atmosphere!)
    const hazeColor = snapshot.boss
      ? BOSS_DEFINITIONS[snapshot.boss.id].color
      : PALETTE.neonPink;
    ctx.fillStyle = rgba(hazeColor, snapshot.boss ? 0.12 : 0.08);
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

        ctx.fillStyle = layer === 0 ? PALETTE.bldgFar : PALETTE.bldgMid;
        ctx.fillRect(bx, by, bw, bh);
        ctx.fillStyle = layer === 0 ? PALETTE.bldgMid : PALETTE.bldgEdge;
        ctx.fillRect(bx, by, bw, 1);

        if (bldg.hasBeacon) {
          ctx.fillStyle = PALETTE.bldgEdge;
          ctx.fillRect(bx + Math.floor(bw * 0.5), by - 8, 1, 8);
          if (Math.floor(this.time * 2 + bx) % 2 === 0 && !flickerOff) {
            ctx.fillStyle = PALETTE.zxRedLight;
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
            const dimBlink = Math.sin(this.time * 0.5 + win.blinkSeed) > 0.96;
            if (dimBlink) continue;
            ctx.fillStyle = win.warm
              ? layer === 1
                ? PALETTE.windowWarm
                : PALETTE.windowAmber
              : PALETTE.windowCool;
            ctx.fillRect(wx, wy, 3, 4);
          }
        }
      }
    }

    // Distant vertical street neon signs (夜市 / 24H / 宵夜 — box on Layer 1, crisp glyphs on Layer 2!)
    if (!flickerOff) {
      const neonPulse = 0.72 + 0.28 * Math.sin(this.time * 4.5);
      const dimAlpha = snapshot.powerDim > 0 ? Math.max(0.25, 1 - snapshot.powerDim * 0.65) : 1;
      if (layout.orientation === 'landscape') {
        this.drawVerticalNeonSign(ctx, 18, 31, '夜市', PALETTE.neonCyan, neonPulse, dimAlpha);
        this.drawVerticalNeonSign(ctx, 118, 30, '24H', PALETTE.neonPink, neonPulse, dimAlpha);
        this.drawVerticalNeonSign(ctx, 502, 31, '宵夜', PALETTE.neonPink, neonPulse, dimAlpha);
        this.drawVerticalNeonSign(ctx, 608, 31, '夜市', PALETTE.neonCyan, neonPulse, dimAlpha);
      } else {
        this.drawVerticalNeonSign(ctx, 4, 45, '夜市', PALETTE.neonCyan, neonPulse, dimAlpha);
        this.drawVerticalNeonSign(ctx, 341, 45, '宵夜', PALETTE.neonPink, neonPulse, dimAlpha);
      }
    }

    // Wet dark night asphalt road strip along window base with shimmering neon reflections
    const roadTop = counterY - 14;
    ctx.fillStyle = PALETTE.asphalt;
    ctx.fillRect(0, roadTop, width, 16);
    ctx.fillStyle = PALETTE.asphaltWet;
    ctx.fillRect(0, roadTop + 2, width, 12);

    const neonLv = snapshot.upgrades.neon_sign ?? 0;
    const reflectAlpha = (0.14 + neonLv * 0.06) * (flickerOff ? 0.2 : 1);
    for (let i = 0; i < 16; i++) {
      const rx = Math.floor((((i * 47 + Math.sin(this.time * 2.3 + i) * 7) % width) + width) % width);
      const ry = roadTop + 3 + (i % 4) * 3;
      const rw = 10 + (i % 3) * 8;
      ctx.fillStyle = rgba(
        i % 3 === 0 ? PALETTE.neonCyan : i % 3 === 1 ? PALETTE.neonPink : PALETTE.zxYellow,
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
    const breakerTripped = Boolean(snapshot.circuitBreaker?.active);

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
        fever && !boss2Paralyzed && !breakerTripped,
        boss2Paralyzed || breakerTripped ? 0 : snapshot.helperAnimTimer,
        helperLv,
      );
      if (breakerTripped) {
        drawElectricSparks(ctx, hs.x - 2, hs.y - 2, hs.w + 4, hs.h + 4, this.time, 5);
      }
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
    if ((squad.actionFlashTimer ?? 0) > 0 && squad.lastActionText) {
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

    // v3/v4 Smart Conveyor Belt linking Prep -> Fryers (`smart_conveyor >= 1`)
    const conveyorLv = snapshot.upgrades.smart_conveyor ?? 0;
    if (conveyorLv >= 1) {
      const breakerTripped = Boolean(snapshot.circuitBreaker?.active);
      const animPhase = breakerTripped ? (snapshot.conveyorAnimPhase ?? 0) : (snapshot.conveyorAnimPhase ?? 0) + this.time * 0.4;
      const turbo = conveyorLv >= 2;
      const cx = layout.orientation === 'landscape' ? 74 : 88;
      const cy = layout.orientation === 'landscape' ? 199 : 336;
      const cw = layout.orientation === 'landscape' ? 60 : 142;
      const ch = 9;
      drawConveyorBeltSprite(ctx, cx, cy, cw, ch, animPhase, turbo);
      if (breakerTripped) {
        drawElectricSparks(ctx, cx - 2, cy - 2, cw + 4, ch + 4, this.time, 3);
        const pulse = Math.floor(this.time * 10) % 2 === 0;
        this.queueHdDraw(48, (hdCtx, metrics) => {
          drawHdBox(
            hdCtx,
            cx + cw / 2 - 24,
            cy - 2,
            48,
            13,
            metrics,
            pulse ? '#4A101D' : '#181C33',
            pulse ? PALETTE.breakerHazardYellow : PALETTE.breakerSparkCyan,
          );
          drawHdText(hdCtx, '⚡停摆!', cx + cw / 2, cy + 4.5, metrics, {
            size: 7.5,
            minCssSize: 11,
            maxLogicalHeight: 11,
            maxWidth: 44,
            color: PALETTE.breakerHazardYellow,
            outlineColor: '#0A0B14',
            outlineWidth: 2.0,
            align: 'center',
            baseline: 'middle',
          });
        });
      }
    }
  }

  /**
   * v3.0 Build 连锁触发栏 (`chainBar`) + Live Multiplier Pills + Active Tactical Badges + Smart Space Cue
   */
  private renderChainBar(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    zones: StallZoneBoxes,
    snapshot: HudSnapshot,
  ): void {
    const bar = zones.chainBar;
    const isPortrait = layout.orientation === 'portrait';
    const isUlt = (snapshot.ultActiveTimer ?? 0) > 0;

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
        const isGold = entry.level >= 3;
        const isGlowing = (entry.glowTimer ?? 0) > 0;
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
          isGlowing
            ? glowPulse
              ? '#5C3B08'
              : '#133C4D'
            : isGold
              ? PALETTE.goldCardFill
              : colors.bg,
          isGlowing
            ? glowPulse
              ? PALETTE.zxYellowLight
              : PALETTE.neonCyan
            : isGold
              ? PALETTE.goldCardBorder
              : colors.border,
          isGold || isGlowing ? PALETTE.zxYellowLight : undefined,
        );

        const stars = entry.level >= 3 ? '★★★' : entry.level === 2 ? '★★' : '★';
        const label = `${def.icon}${stars}`;
        this.queueHdText(42, label, tx + tw / 2, ty + th / 2, {
          size: isPortrait ? 8.5 : 7,
          minCssSize: 10.5,
          maxLogicalHeight: th - 2,
          maxWidth: tw - 3,
          color: isGold || isGlowing ? PALETTE.zxYellowLight : colors.accent,
          outlineColor: '#070914',
          outlineWidth: 1.8,
          align: 'center',
          baseline: 'middle',
        });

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

    // Landscape visual keyboard cue badge `Space 一键收锅/出餐` beside chainBar!
    if (!isPortrait) {
      const sc = zones.smartSpaceCue;
      const hasReadyAction =
        snapshot.fryers.some(
          (f) => f.unlocked && f.food !== null && (f.quality === 'perfect' || f.quality === 'good'),
        ) ||
        snapshot.customers.some(
          (c) => c !== null && inspectCustomerServability(c, snapshot).anyReady,
        );
      const pulse = hasReadyAction && Math.floor(this.time * 7) % 2 === 0;

      drawPixelBox(
        ctx,
        sc.x,
        sc.y,
        sc.w,
        sc.h,
        pulse ? '#3D2E0A' : '#141D38',
        pulse ? PALETTE.zxYellow : hasReadyAction ? PALETTE.neonGreen : PALETTE.steelMid,
      );
      this.queueHdText(42, 'Space 一键收锅/出餐', sc.x + sc.w / 2, sc.y + sc.h / 2, {
        size: 7,
        minCssSize: 11,
        maxLogicalHeight: sc.h - 3,
        maxWidth: sc.w - 6,
        color: hasReadyAction ? PALETTE.zxYellowLight : PALETTE.steelBright,
        outlineColor: '#070A17',
        outlineWidth: 1.8,
        align: 'center',
        baseline: 'middle',
      });
    }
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

  // --- ZONE 2: 滚油炸锅区 (v4.0 Oil Overheat Gauge + Cool-Oil Button + Lockout Veil) ---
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
    const hasRazorEdge = (snapshot.cards?.blaze_razor_edge ?? 0) === 1;
    const antiBurnActive = Boolean(snapshot.activeTacticals?.includes('anti_burn_gel'));
    const oilHeat = Math.max(0, Math.min(100, snapshot.oilHeat ?? 0));
    const oilLockTimer = Math.max(0, snapshot.oilLockTimer ?? 0);
    const oilLocked = oilLockTimer > 0;
    const oilDanger = oilHeat >= 75 || oilLocked;
    const oilWarm = oilHeat >= 45 && !oilDanger;
    const breakerTripped = Boolean(snapshot.circuitBreaker?.active);
    const rascals = getSnapshotRascals(snapshot);
    const dangerPulse = Math.floor(this.time * 10) % 2 === 0;

    // Red Digital LED Temperature Readout (thermo_basket lv 1+)
    if (thermoLv >= 1) {
      const ledW = 50;
      const ledX = zones.fryerZone.x + zones.fryerZone.w - ledW - 4;
      const ledY = zones.fryerZone.y + 1;
      ctx.fillStyle = '#140808';
      ctx.fillRect(ledX, ledY, ledW, 11);
      ctx.fillStyle = '#591616';
      ctx.fillRect(ledX, ledY, ledW, 1);
      const temp = Math.round(180 + oilHeat * 0.65) + (Math.floor(this.time * 2) % 2);
      this.queueHdText(31, `${temp}°C`, ledX + ledW / 2, ledY + 5.5, {
        size: 7.5,
        minCssSize: 11,
        maxLogicalHeight: 10,
        maxWidth: ledW - 4,
        color: oilDanger ? PALETTE.oilDangerRed : antiBurnActive ? PALETTE.neonCyan : '#FF4646',
        outlineColor: antiBurnActive ? '#072436' : '#3B0000',
        align: 'center',
        baseline: 'middle',
        mono: true,
      });
    }

    // 1. Segmented Oil Overheat Gauge (`zones.oilGaugeRect`)
    const og = zones.oilGaugeRect;
    const ogBorder = oilDanger
      ? dangerPulse
        ? PALETTE.zxYellow
        : PALETTE.oilDangerRed
      : oilWarm
        ? PALETTE.oilWarmAmber
        : '#2C7B99';
    drawPixelBox(
      ctx,
      og.x,
      og.y,
      og.w,
      og.h,
      oilDanger ? (dangerPulse ? '#380C12' : '#24090E') : '#0C1629',
      ogBorder,
      oilDanger ? PALETTE.oilDangerRed : PALETTE.oilCoolDeep,
    );

    // 10 crisp segmented heat bars across bottom half of gauge!
    const segCount = 10;
    const segGap = 2;
    const segAreaX = og.x + 4;
    const segAreaW = og.w - 8;
    const segW = Math.max(4, Math.floor((segAreaW - (segCount - 1) * segGap) / segCount));
    const segY = og.y + og.h - 7;
    const segH = 4;
    const filledSegs = oilLocked ? segCount : Math.ceil((oilHeat / 100) * segCount);
    for (let s = 0; s < segCount; s++) {
      const sx = segAreaX + s * (segW + segGap);
      if (s < filledSegs) {
        const segCol =
          s >= 8
            ? dangerPulse
              ? PALETTE.zxYellowLight
              : PALETTE.oilDangerRed
            : s >= 5
              ? PALETTE.oilWarmAmber
              : PALETTE.oilCoolCyan;
        ctx.fillStyle = segCol;
      } else {
        ctx.fillStyle = '#18243D';
      }
      ctx.fillRect(sx, segY, segW, segH);
    }

    const heatTitle = oilLocked
      ? `🔥锁锅 ${oilLockTimer.toFixed(1)}s!`
      : oilDanger
        ? isPortrait
          ? `🔥 油温过热危险! ${Math.round(oilHeat)}%`
          : `🔥过热 ${Math.round(oilHeat)}%`
        : isPortrait
          ? `🔥 油温负荷 ${Math.round(oilHeat)}%`
          : `油温 ${Math.round(oilHeat)}%`;
    this.queueHdText(31, heatTitle, og.x + og.w / 2, og.y + 7.5, {
      size: isPortrait ? 9.5 : 7.2,
      minCssSize: 11.5,
      maxLogicalHeight: 11,
      maxWidth: og.w - 6,
      color: oilDanger
        ? dangerPulse
          ? PALETTE.zxYellow
          : PALETTE.oilDangerRed
        : oilWarm
          ? PALETTE.oilWarmAmber
          : PALETTE.oilCoolCyan,
      outlineColor: '#070A17',
      outlineWidth: 2.0,
      align: 'center',
      baseline: 'middle',
    });

    // 2. Clickable Cool-Oil Button (`zones.coolOilBtn`, id: 'cool_oil')
    const cb = zones.coolOilBtn;
    const cbHover = this.hoverHitboxId === 'cool_oil';
    const cbUrgent = oilDanger || oilLocked;
    const cbHot = oilHeat >= 45 || oilLocked;

    if (cbUrgent) {
      ctx.fillStyle = rgba(dangerPulse ? PALETTE.zxYellow : PALETTE.oilCoolCyan, 0.28);
      ctx.fillRect(cb.x - 1, cb.y - 1, cb.w + 2, cb.h + 2);
    }

    const cbFill = cbUrgent
      ? dangerPulse
        ? '#126985'
        : '#0C4861'
      : cbHot
        ? '#104966'
        : cbHover
          ? '#1E3A5C'
          : '#122238';
    const cbBorder = cbHover
      ? PALETTE.zxYellowLight
      : cbUrgent
        ? dangerPulse
          ? PALETTE.zxYellow
          : PALETTE.oilCoolCyan
        : cbHot
          ? PALETTE.oilCoolCyan
          : '#3D6B8C';

    drawPixelBox(
      ctx,
      cb.x,
      cb.y,
      cb.w,
      cb.h,
      cbFill,
      cbBorder,
      cbHot ? PALETTE.zxYellowLight : PALETTE.iceMid,
    );
    drawOilCoolIcon(ctx, cb.x + 10, cb.y + cb.h / 2, cbUrgent, this.time);

    const cbLabel = isPortrait
      ? cbUrgent
        ? '换油救急[C]'
        : '换油降火[C]'
      : '换油[C]';
    this.queueHdText(31, cbLabel, cb.x + 16 + (cb.w - 18) / 2, cb.y + cb.h / 2, {
      size: isPortrait ? 10 : 7.4,
      minCssSize: 12,
      maxLogicalHeight: cb.h - 5,
      maxWidth: cb.w - 18,
      color: cbHot ? PALETTE.zxYellowLight : PALETTE.iceLight,
      outlineColor: '#061826',
      outlineWidth: 2.1,
      align: 'center',
      baseline: 'middle',
    });

    // 3. Individual Oil Vats (with >=75% glowing danger border + breaker auto-arm sparks)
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
          !breakerTripped &&
          !oilLocked &&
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
          hasRazorEdge,
          rascalHere,
          autoArmLv,
          armDipPhase,
          antiBurnActive,
          oilHeat,
          oilLocked,
          breakerTripped,
        );
      }
    }

    // 4. Black-Smoke Oil Lockout Veil & Crisp HD Alert Banner over Fryers (`oilLockTimer > 0`)
    if (oilLocked && layout.fryerRects.length > 0) {
      const first = layout.fryerRects[0];
      const last = layout.fryerRects[layout.fryerRects.length - 1];
      const lx = first.x;
      const ly = first.y;
      const lw = last.x + last.w - first.x;
      const lh = first.h;

      // Dark smoky veil + billowing pixel black-smoke clouds on Layer 1
      ctx.fillStyle = rgba(PALETTE.oilSmokeDark, 0.68);
      ctx.fillRect(lx, ly, lw, lh);
      for (let c = 0; c < 10; c++) {
        const cx = lx + 12 + ((c * 29 + Math.floor(this.time * 18)) % Math.max(16, lw - 24));
        const cy = ly + lh - 14 - ((c * 19 + Math.floor(this.time * 26)) % Math.max(14, lh - 20));
        const sz = 10 + (c % 3) * 5;
        ctx.fillStyle = rgba(c % 2 === 0 ? '#120F12' : '#2E2528', 0.65);
        ctx.fillRect(cx - Math.floor(sz / 2), cy - Math.floor(sz / 2), sz, sz);
      }
      // Pulsing danger frame around locked fryer block
      drawPixelBox(
        ctx,
        lx,
        ly,
        lw,
        lh,
        'rgba(0,0,0,0)',
        dangerPulse ? PALETTE.zxYellow : PALETTE.oilDangerRed,
      );

      // Crisp opaque HD alert banner on Layer 2 (`z = 48`) — repositioned clear of any active Fryer Rascal!
      const fryerRascal = rascals.find(
        (r) =>
          r.active &&
          r.targetStation === 'fryer' &&
          (r.phase === 'incoming' || r.phase === 'mischief'),
      );
      let bw = Math.min(lw - 6, isPortrait ? 286 : 184);
      let bh = isPortrait ? 26 : 30;
      let bx = lx + (lw - bw) / 2;
      let by = ly + (lh - bh) / 2;

      if (fryerRascal) {
        if (isPortrait) {
          if (fryerRascal.targetFryerIndex === 2) {
            bw = Math.min(224, lw - 120);
            bh = 24;
            bx = lx + 4;
            by = ly + (lh - bh) / 2;
          } else if (fryerRascal.targetFryerIndex === 0) {
            bw = Math.min(224, lw - 120);
            bh = 24;
            bx = lx + lw - bw - 4;
            by = ly + (lh - bh) / 2;
          } else {
            // Center fryer occupied: dock compact strip cleanly below Rascal feet (`y: 444..459`)!
            bw = Math.min(lw - 8, 286);
            bh = 15;
            bx = lx + (lw - bw) / 2;
            by = ly + lh - bh - 1;
          }
        } else {
          // Landscape: dock compact 2-line lockout strip cleanly at bottom of fryers (`y: 325..351`, below Rascal `y <= 321`)!
          bw = Math.min(lw - 4, 184);
          bh = 26;
          bx = lx + (lw - bw) / 2;
          by = ly + lh - bh - 2;
        }
      }

      this.queueHdDraw(48, (hdCtx, metrics) => {
        drawHdBox(
          hdCtx,
          bx,
          by,
          bw,
          bh,
          metrics,
          rgba('#2B070E', 0.96),
          dangerPulse ? PALETTE.zxYellow : PALETTE.oilDangerRed,
          PALETTE.oilDangerRed,
          1.3,
        );
        if (isPortrait) {
          drawHdText(
            hdCtx,
            `🔥黑烟锁锅 ${oilLockTimer.toFixed(1)}s · 点[C]换油!`,
            bx + bw / 2,
            by + bh / 2,
            metrics,
            {
              size: bh <= 18 ? 9.5 : 10.5,
              minCssSize: 12,
              maxLogicalHeight: bh - 4,
              maxWidth: bw - 10,
              color: dangerPulse ? PALETTE.zxYellowLight : PALETTE.zxWhite,
              outlineColor: '#120205',
              outlineWidth: 2.3,
              align: 'center',
              baseline: 'middle',
            },
          );
        } else {
          drawHdText(
            hdCtx,
            `🔥黑烟锁锅 ${oilLockTimer.toFixed(1)}s`,
            bx + bw / 2,
            by + bh * 0.32,
            metrics,
            {
              size: 8.2,
              minCssSize: 12.5,
              maxLogicalHeight: bh * 0.44,
              maxWidth: bw - 10,
              color: dangerPulse ? PALETTE.zxYellow : PALETTE.oilDangerRed,
              outlineColor: '#120205',
              outlineWidth: 2.4,
              align: 'center',
              baseline: 'middle',
            },
          );
          drawHdText(
            hdCtx,
            '点上方 🧊换油 [C] 立刻解锁!',
            bx + bw / 2,
            by + bh * 0.72,
            metrics,
            {
              size: 7.3,
              minCssSize: 11.5,
              maxLogicalHeight: bh * 0.4,
              maxWidth: bw - 10,
              color: PALETTE.oilCoolCyan,
              outlineColor: '#061521',
              outlineWidth: 2.0,
              align: 'center',
              baseline: 'middle',
            },
          );
        }
      });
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
    hasRazorEdge: boolean,
    rascalHere: boolean,
    autoArmLv: number,
    armDipPhase: number,
    antiBurnActive: boolean,
    oilHeat: number,
    oilLocked: boolean,
    breakerTripped: boolean,
  ): void {
    const isPerfect = slot.food !== null && slot.quality === 'perfect';
    const isGood = slot.food !== null && slot.quality === 'good';
    const isBurnt = slot.food !== null && slot.quality === 'burnt';
    const isOver = slot.food !== null && slot.quality === 'overcooked';
    const hasChainFlash = Boolean(slot.chainFlash && slot.chainFlash > 0);
    const oilDanger = oilHeat >= 75 || oilLocked;
    const pulse = Math.floor(this.time * 10) % 2 === 0;

    // Glowing red danger pulse halo around fryer vat when oilHeat >= 75!
    if (oilDanger) {
      ctx.fillStyle = rgba(PALETTE.oilDangerRed, pulse ? 0.34 : 0.16);
      ctx.fillRect(rect.x - 1, rect.y - 1, rect.w + 2, rect.h + 2);
    }

    const frameBorder = oilDanger
      ? pulse
        ? PALETTE.oilDangerRed
        : PALETTE.zxYellow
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
      oilDanger ? '#291016' : hasChainFlash ? '#361B0A' : PALETTE.uiPanel,
      frameBorder,
      oilDanger
        ? PALETTE.oilDangerRed
        : thermoLv >= 1 || hasChainFlash
          ? PALETTE.zxYellowLight
          : PALETTE.steelMid,
    );

    const fryerKeys = ['A', 'S', 'D'] as const;
    const fKey = fryerKeys[index] ?? String(index + 1);
    const statusText = !slot.food
      ? `空锅[${fKey}]`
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
              : '猛炸中';
    const statusCol = !slot.food
      ? PALETTE.uiMuted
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
              : PALETTE.neonCyan;

    if (!oilLocked) {
      this.queueHdText(30, statusText, rect.x + rect.w / 2, rect.y + 8, {
        size: 7.5,
        minCssSize: 12.5,
        maxLogicalHeight: 11,
        maxWidth: rect.w - 6,
        color: statusCol,
        align: 'center',
        baseline: 'middle',
      });
    }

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
      thermoLv,
      hasRazorEdge,
      antiBurnActive,
    );

    // Sizzling Stainless Oil Vat
    const vatX = rect.x + 4;
    const vatY = barY + barH + 4;
    const vatW = rect.w - 8;
    const vatH = Math.max(24, rect.h - (vatY - rect.y) - 16);

    if (powerDim || hasChainFlash || oilDanger) {
      ctx.fillStyle = rgba(
        oilDanger ? PALETTE.oilDangerRed : hasChainFlash ? PALETTE.ultGold : PALETTE.oilBright,
        oilDanger ? (pulse ? 0.32 : 0.14) : hasChainFlash ? 0.28 : 0.16,
      );
      ctx.fillRect(vatX - 2, vatY - 2, vatW + 4, vatH + 4);
    }

    const basketRim = oilDanger
      ? pulse
        ? PALETTE.oilDangerRed
        : PALETTE.zxYellow
      : thermoLv >= 1
        ? PALETTE.zxYellow
        : PALETTE.steelBright;
    drawPixelBox(ctx, vatX, vatY, vatW, vatH, PALETTE.oilDeep, basketRim, PALETTE.oilMid);

    const oilCol = oilLocked
      ? '#38251B'
      : isBurnt
        ? hasPhoenix
          ? '#7A270B'
          : '#5E2E14'
        : slot.food
          ? oilDanger
            ? '#FF8E24'
            : PALETTE.oilBright
          : PALETTE.oilMid;
    ctx.fillStyle = oilCol;
    ctx.fillRect(vatX + 2, vatY + 2, vatW - 4, vatH - 4);
    ctx.fillStyle = oilDanger ? '#A8320D' : PALETTE.oilMid;
    ctx.fillRect(vatX + 2, vatY + vatH - 7, vatW - 4, 5);

    // Animated sizzling bubbles
    const bubbleCount = oilDanger ? 9 : slot.food ? 7 : 3;
    for (let b = 0; b < bubbleCount; b++) {
      const seed = b * 17 + index * 31;
      const bx =
        vatX +
        4 +
        ((seed * 13 + Math.floor(this.time * (slot.food || oilDanger ? 18 : 6))) % Math.max(4, vatW - 10));
      const by =
        vatY +
        4 +
        ((seed * 7 + Math.floor(this.time * (slot.food || oilDanger ? 24 : 9) + b * 5)) %
          Math.max(4, vatH - 10));
      ctx.fillStyle = oilDanger && b % 3 === 0 ? PALETTE.oilDangerRed : b % 2 === 0 ? PALETTE.oilHighlight : PALETTE.zxWhite;
      ctx.fillRect(bx, by, slot.food && b % 3 === 0 ? 3 : 2, 2);
    }

    // Glowing red power LED indicator on fryer rim
    ctx.fillStyle = slot.food || oilDanger ? '#FF3838' : '#731818';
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
          sparkleTime: isPerfect || (isBurnt && hasPhoenix) ? this.time : 0,
          phoenixCrisp: isBurnt && hasPhoenix,
        },
      );
    } else {
      ctx.fillStyle = rgba(PALETTE.oilShadow, 0.35);
      for (let gx = vatX + 8; gx < vatX + vatW - 4; gx += 8) {
        ctx.fillRect(gx, vatY + 3, 1, vatH - 6);
      }
    }

    // v3/v4 Articulated Auto-Fryer Robotic Claw (crackles with sparks + ⚡停摆! when breaker tripped!)
    if (autoArmLv >= 1) {
      drawAutoFryerArmSprite(ctx, vatX + vatW / 2, vatY - 1, armDipPhase, autoArmLv >= 2);
      if (breakerTripped) {
        drawElectricSparks(ctx, vatX + vatW / 2 - 12, vatY - 4, 24, 16, this.time, index + 2);
        if (index === 0 && !oilLocked) {
          this.queueHdText(47, '⚡停摆!', vatX + vatW / 2, vatY + 8, {
            size: 7.5,
            minCssSize: 11.5,
            maxLogicalHeight: 11,
            maxWidth: vatW - 4,
            color: PALETTE.breakerHazardYellow,
            outlineColor: '#0A0B14',
            outlineWidth: 2.2,
            align: 'center',
            baseline: 'middle',
          });
        }
      }
    }

    // Bottom action prompt pill (suppress if rascal currently overlaps this fryer or oil is locked)
    if (rascalHere || oilLocked) return;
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
          ? '热炸中…'
          : autoArmLv >= 1
            ? breakerTripped
              ? '⚡臂停摆'
              : '🦾自动臂就绪'
            : '待下锅',
        rect.x + rect.w / 2,
        footerY + 6,
        {
          size: 7.2,
          minCssSize: 11.5,
          maxLogicalHeight: 10.5,
          maxWidth: rect.w - 8,
          color: breakerTripped
            ? PALETTE.breakerHazardYellow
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
    thermoLv: number,
    hasRazorEdge: boolean,
    antiBurnActive = false,
  ): void {
    ctx.fillStyle = PALETTE.uiShadow;
    ctx.fillRect(x, y, w, h);

    const bonus = thermoLv * 0.045;
    const goodStart = Math.max(0.42, 0.55 - bonus);
    const goodEnd = Math.min(0.92, 0.84 + bonus * 0.6);
    let perfStart = Math.max(goodStart + 0.03, 0.64 - bonus * 0.6);
    let perfEnd = Math.min(goodEnd - 0.02, 0.77 + bonus * 0.5);
    if (hasRazorEdge) {
      const mid = (perfStart + perfEnd) * 0.5;
      const half = (perfEnd - perfStart) * 0.5 * 0.88;
      perfStart = mid - half;
      perfEnd = mid + half;
    }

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
        canPress ? '★ 现压鸡腿堡 [B]' : '夹鸡腿堡 [B] (选中炸鸡)',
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
      this.queueHdText(30, '现烤鸡腿堡压板 (商店解锁)', br.x + br.w / 2, br.y + br.h / 2, {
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

        // High-visibility pulsing HD target badge on Layer 2 (`z = 62`), de-stacked cleanly!
        const tagW = 114;
        const tagH = 17;
        const tagX = Math.max(4, Math.min(layout.width - tagW - 4, cx - tagW / 2));
        let tagY = Math.max(44, ry - 19);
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
   * ⚡ Hardcore Event 1: Interactive Electric Breaker Panel Overlay (`id: 'repair_breaker'`).
   * Draws subtle glow on Layer 1 AND full opaque HD steel cabinet, hazard caution stripes,
   * mechanical flip lever, targeting corners, readout & 4 progress pips on Layer 2 (`z = 63..64`)
   * so ZERO underlying Layer-2 station labels (`烤肠·冰饮`, `酸梅`, `甘梅`, etc.) ever bleed through!
   */
  private drawCircuitBreakerOverlay(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    cb: CircuitBreakerState,
  ): void {
    const clicksNeeded = Math.max(1, cb.clicksNeeded || 4);
    const clicksDone = Math.max(0, Math.min(clicksNeeded, cb.clicksDone || 0));
    const hovered = this.hoverHitboxId === 'repair_breaker';
    const pulse = Math.floor(this.time * 12) % 2 === 0;
    const urgent = cb.remaining <= 2.5;
    const flash = hovered || cb.flashTimer > 0;
    const frac = Math.max(0, Math.min(1, clicksDone / clicksNeeded));

    // Layer 1 backing glow & sparks (keeps Layer 1 ambient consistency)
    drawCircuitBreakerPanelSprite(
      ctx,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      clicksDone,
      clicksNeeded,
      this.time,
      flash ? 1 : 0,
    );

    // Layer 2 (`z = 63`) FULL OPAQUE HD CABINET + HAZARD STRIPES + SWITCH LEVER
    // Completely occludes all z=20..40 station text underneath `zones.breakerOverlay`!
    this.queueHdDraw(63, (hdCtx, metrics) => {
      const sx = metrics.scaleX;
      const sy = metrics.scaleY;
      const x = Math.round((rect.x + metrics.shakeX) * sx);
      const y = Math.round((rect.y + metrics.shakeY) * sy);
      const w = Math.round(rect.w * sx);
      const h = Math.round(rect.h * sy);
      const bw = Math.max(2, Math.round(2 * metrics.scale));

      // Pulsing outer electric danger glow + dark drop shadow
      hdCtx.fillStyle = rgba(
        flash ? PALETTE.zxWhite : pulse ? PALETTE.breakerHazardYellow : PALETTE.breakerSparkCyan,
        flash ? 0.42 : 0.24,
      );
      hdCtx.fillRect(x - bw * 2, y - bw * 2, w + bw * 4, h + bw * 4);

      // 100% OPAQUE heavy steel cabinet backing (occludes every pixel of underlying text!)
      hdCtx.fillStyle = '#070A17';
      hdCtx.fillRect(x - bw, y - bw, w + bw * 2, h + bw * 2);

      const frameCol = flash
        ? PALETTE.zxWhite
        : pulse
          ? PALETTE.breakerHazardYellow
          : PALETTE.breakerDangerRed;
      hdCtx.fillStyle = frameCol;
      hdCtx.fillRect(x, y, w, h);

      hdCtx.fillStyle = PALETTE.breakerPanelBg;
      hdCtx.fillRect(x + bw, y + bw, w - bw * 2, h - bw * 2);

      // Top & bottom animated yellow-black hazard caution stripes
      const stripeH = Math.max(3, Math.round(3.5 * sy));
      const stripeW = Math.max(6, Math.round(8 * sx));
      const shift = Math.floor((this.time * 24 * sx) % (stripeW * 2));
      const innerLeft = x + bw;
      const innerRight = x + w - bw;
      for (let px = innerLeft; px < innerRight; px += stripeW) {
        const idx = Math.floor((px + shift) / stripeW);
        const segW = Math.min(stripeW, innerRight - px);
        hdCtx.fillStyle = idx % 2 === 0 ? PALETTE.breakerHazardYellow : '#151822';
        hdCtx.fillRect(px, y + bw, segW, stripeH);
        hdCtx.fillRect(px, y + h - bw - stripeH, segW, stripeH);
      }

      // Left chunky mechanical breaker switch housing & progressive flip lever
      const lx = Math.round((rect.x + 6 + metrics.shakeX) * sx);
      const ly = Math.round((rect.y + 8 + metrics.shakeY) * sy);
      const lw = Math.max(12, Math.round(18 * sx));
      const lh = Math.max(18, Math.round((rect.h - 16) * sy));
      const pad = Math.max(1, Math.round(1.5 * metrics.scale));

      hdCtx.fillStyle = '#080C18';
      hdCtx.fillRect(lx, ly, lw, lh);
      hdCtx.fillStyle = PALETTE.steelMid;
      hdCtx.fillRect(lx + pad, ly + pad, lw - pad * 2, lh - pad * 2);
      hdCtx.fillStyle = '#0B1020';
      hdCtx.fillRect(lx + pad * 3, ly + pad * 2, lw - pad * 6, lh - pad * 4);

      const knobH = Math.max(6, Math.round(8 * sy));
      const travel = Math.max(2, lh - pad * 4 - knobH);
      const knobY = Math.round(ly + pad * 2 + travel * (1 - frac));
      hdCtx.fillStyle = frac >= 0.75 ? PALETTE.neonGreen : PALETTE.breakerDangerRed;
      hdCtx.fillRect(lx + pad * 2, knobY, lw - pad * 4, knobH);
      hdCtx.fillStyle = PALETTE.zxWhite;
      hdCtx.fillRect(lx + pad * 3, knobY + pad, lw - pad * 6, Math.max(1, Math.round(1.5 * sy)));

      // Crisp animated L-shaped targeting corner brackets
      const brLen = Math.max(8, Math.round(11 * metrics.scale));
      const brThick = Math.max(2, Math.round(2 * metrics.scale));
      hdCtx.fillStyle = pulse ? PALETTE.breakerHazardYellow : PALETTE.breakerSparkCyan;
      hdCtx.fillRect(x - brThick, y - brThick, brLen, brThick);
      hdCtx.fillRect(x - brThick, y - brThick, brThick, brLen);
      hdCtx.fillRect(x + w + brThick - brLen, y - brThick, brLen, brThick);
      hdCtx.fillRect(x + w, y - brThick, brThick, brLen);
      hdCtx.fillRect(x - brThick, y + h, brLen, brThick);
      hdCtx.fillRect(x - brThick, y + h + brThick - brLen, brThick, brLen);
      hdCtx.fillRect(x + w + brThick - brLen, y + h, brLen, brThick);
      hdCtx.fillRect(x + w, y + h + brThick - brLen, brThick, brLen);
    });

    // Layer 2 (`z = 64`) crisp HD labels + 4 segmented progress pips
    const textLeft = rect.x + 28;
    const textW = rect.w - 33;
    const textCx = textLeft + textW / 2;

    this.queueHdDraw(64, (hdCtx, metrics) => {
      // Top warning + countdown row
      drawHdText(
        hdCtx,
        `⚡电路跳闸! ${Math.max(0, cb.remaining).toFixed(1)}s`,
        textCx,
        rect.y + 13,
        metrics,
        {
          size: 8.5,
          minCssSize: 12.5,
          maxLogicalHeight: 12,
          maxWidth: textW - 2,
          color: urgent && pulse ? PALETTE.breakerDangerRed : PALETTE.breakerHazardYellow,
          outlineColor: '#070914',
          outlineWidth: 2.5,
          align: 'center',
          baseline: 'middle',
        },
      );

      // Middle CTA row
      drawHdText(
        hdCtx,
        `连点抢修 (${clicksDone}/${clicksNeeded}) [V]`,
        textCx,
        rect.y + 25.5,
        metrics,
        {
          size: 8.2,
          minCssSize: 12.5,
          maxLogicalHeight: 12,
          maxWidth: textW - 2,
          color: hovered || pulse ? PALETTE.zxWhite : PALETTE.breakerSparkCyan,
          outlineColor: '#070914',
          outlineWidth: 2.4,
          align: 'center',
          baseline: 'middle',
        },
      );

      // Bottom 4 crisp segmented progress pips
      const pipGap = 4;
      const pipAreaW = textW - 6;
      const pipW = Math.max(10, Math.floor((pipAreaW - (clicksNeeded - 1) * pipGap) / clicksNeeded));
      const totalPipsW = clicksNeeded * pipW + (clicksNeeded - 1) * pipGap;
      const pipStartX = textCx - totalPipsW / 2;
      const pipY = rect.y + rect.h - 12.5;
      const pipH = 6;

      for (let p = 0; p < clicksNeeded; p++) {
        const px = Math.round((pipStartX + p * (pipW + pipGap) + metrics.shakeX) * metrics.scaleX);
        const py = Math.round((pipY + metrics.shakeY) * metrics.scaleY);
        const pw = Math.max(6, Math.round(pipW * metrics.scaleX));
        const ph = Math.max(4, Math.round(pipH * metrics.scaleY));
        const done = p < clicksDone;

        hdCtx.fillStyle = done
          ? PALETTE.neonGreen
          : p === clicksDone && pulse
            ? rgba(PALETTE.breakerHazardYellow, 0.45)
            : '#0C1224';
        hdCtx.fillRect(px, py, pw, ph);
        hdCtx.strokeStyle = done ? PALETTE.zxWhite : PALETTE.breakerHazardYellow;
        hdCtx.lineWidth = Math.max(1, metrics.dpr);
        hdCtx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);
      }
    });
  }

  /**
   * 🕵️ Hardcore Event 2: Midnight Food-Safety Inspection Audit official badge (`z = 44`).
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
    const by = tuckAboveBar ? (isPortrait ? 78 : 59) : baseRect.y;
    const bh = tuckAboveBar ? 15 : baseRect.h;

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
      ? `🚨 食安突击考 ${rem}s · 违章 ${inspection.strikes}/${maxStrikes}${inspection.fineTotal > 0 ? ` (-¥${inspection.fineTotal})` : ''}`
      : `🕵️ 食安突击考 ${rem}s · 违章 0/${maxStrikes} · 0失误奖¥95`;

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
  // 8. BOSS BATTLE HD PROGRESS BAR, PHASE-2 ENRAGE & DRAMATIC CUT-INS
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
      : rgba('#111229', 0.96);

    this.queueHdDraw(40, (ctx, metrics) => {
      // Crisp dark metallic frame (or pulsing crimson-gold enraged frame in Phase 2!)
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

      const leftW = isPortrait ? 116 : 190;
      const rightW = isPortrait ? 104 : 162;
      const gaugeX = bar.x + leftW + 4;
      const gaugeW = Math.max(58, bar.w - leftW - rightW - 10);
      const gaugeY = bar.y + 3;
      const gaugeH = bar.h - 6;

      // Left: Boss Icon & Name + pulsing 🔥二阶段狂暴! badge when Phase 2!
      const exTag = boss.empoweredTier > 0 ? ' EX' : '';
      const phase2Tag = isPhase2 ? (isPortrait ? ' 🔥狂暴!' : ' 🔥二阶段狂暴!') : '';
      drawHdText(
        ctx,
        `${icon} ${boss.name}${exTag}${phase2Tag}`,
        bar.x + 5,
        bar.y + bar.h / 2,
        metrics,
        {
          size: isPortrait ? 10 : 7.8,
          minCssSize: 12,
          maxLogicalHeight: bar.h - 4,
          maxWidth: leftW - 6,
          color: boss.defeated
            ? PALETTE.zxYellow
            : isPhase2
              ? pulse
                ? PALETTE.enrageGold
                : '#FF8AA0'
              : def.accent,
          outlineColor: isPhase2 ? '#1F0309' : '#070812',
          outlineWidth: 2.3,
          baseline: 'middle',
        },
      );

      // Center: Smooth vivid HD progress bar (blazing crimson-gold in Phase 2!)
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
        // Glossy top highlight strip
        ctx.fillStyle = rgba(isPhase2 ? PALETTE.enrageGold : PALETTE.zxWhite, 0.42);
        ctx.fillRect(px, py, fillW, Math.max(1, Math.round(ph * 0.34)));
      }

      ctx.strokeStyle = isPhase2 ? PALETTE.enrageGold : rgba(PALETTE.zxWhite, 0.35);
      ctx.lineWidth = Math.max(1, metrics.dpr);
      ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);

      const progressLabel = boss.defeated
        ? '★ BOSS 击破! ★'
        : `${formatBossProgress(Math.min(boss.target, boss.progress))} / ${boss.target}`;
      drawHdText(ctx, progressLabel, gaugeX + gaugeW / 2, bar.y + bar.h / 2, metrics, {
        size: isPortrait ? 10 : 7.8,
        minCssSize: 12,
        maxLogicalHeight: gaugeH,
        maxWidth: gaugeW - 6,
        color: boss.defeated ? '#1C0D02' : PALETTE.zxWhite,
        outlineColor: boss.defeated ? false : '#060814',
        outlineWidth: 2.2,
        align: 'center',
        baseline: 'middle',
        mono: !boss.defeated,
      });

      // Right: Boss-specific live mechanic + Phase-2 Enrage indicator
      const rx = bar.x + bar.w - rightW - 3;
      const rCx = rx + rightW / 2;

      if (boss.id === 'college_horde') {
        if (isPhase2 && (boss.phase2Timer ?? 0) > 0 && boss.dormPartyFlash <= 0) {
          drawHdText(
            ctx,
            isPortrait
              ? `🔥连单 ${Math.ceil(boss.phase2Timer)}s`
              : `🔥狂暴连单潮 ${Math.ceil(boss.phase2Timer)}s`,
            rCx,
            bar.y + bar.h / 2,
            metrics,
            {
              size: isPortrait ? 9.8 : 7.8,
              minCssSize: 12,
              maxLogicalHeight: bar.h - 4,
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
          drawHdText(ctx, '★ 宿舍团建狂欢!', rCx, bar.y + bar.h / 2, metrics, {
            size: isPortrait ? 10 : 7.8,
            minCssSize: 12,
            maxLogicalHeight: bar.h - 4,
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
            bar.y + bar.h / 2,
            metrics,
            {
              size: isPortrait ? 10 : 7.8,
              minCssSize: 12,
              maxLogicalHeight: bar.h - 4,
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
        drawHdText(ctx, gText, rCx, bar.y + bar.h / 2, metrics, {
          size: isPortrait ? 9.5 : 7.5,
          minCssSize: 11.5,
          maxLogicalHeight: gaugeH,
          maxWidth: rightW - 6,
          color: boss.grudgeAlertTimer > 0 || isPhase2 ? PALETTE.zxYellow : PALETTE.zxWhite,
          align: 'center',
          baseline: 'middle',
        });
      } else {
        // Boss 3: Rascal Frenzy (tracks BOTH simultaneous rascals in Phase 2!)
        const activeRascalCount = getSnapshotRascals(snapshot).filter(
          (r) => r.active && (r.phase === 'incoming' || r.phase === 'mischief'),
        ).length;
        const label =
          activeRascalCount >= 2
            ? '⚠ 双熊孩子夹击!!'
            : activeRascalCount === 1
              ? '⚠ 熊孩子捣蛋中!'
              : isPortrait
                ? `拦截 x${boss.mischiefCleared}`
                : `捣蛋已拦截 x${boss.mischiefCleared}`;
        drawHdText(ctx, label, rCx, bar.y + bar.h / 2, metrics, {
          size: isPortrait ? 9.5 : 7.8,
          minCssSize: 12,
          maxLogicalHeight: bar.h - 4,
          maxWidth: rightW - 4,
          color:
            activeRascalCount > 0
              ? pulse
                ? PALETTE.zxYellow
                : activeRascalCount >= 2
                  ? PALETTE.enrageCrimson
                  : PALETTE.bossRascalPink
              : PALETTE.zxYellowLight,
          align: 'center',
          baseline: 'middle',
        });
      }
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

      // Blazing crimson-obsidian cut-in band
      ctx.fillStyle = rgba('#22040B', 0.96);
      ctx.fillRect(x0, y0, w0, h0);

      // Fiery crimson diagonal slash
      ctx.fillStyle = rgba(PALETTE.enrageCrimson, pulse ? 0.42 : 0.3);
      ctx.beginPath();
      ctx.moveTo(x0 + w0 * 0.12, y0 + stripeH);
      ctx.lineTo(x0 + w0 * 0.92, y0 + stripeH);
      ctx.lineTo(x0 + w0 * 0.78, y0 + h0 - stripeH);
      ctx.lineTo(x0, y0 + h0 - stripeH);
      ctx.closePath();
      ctx.fill();

      // Animated gold/crimson hazard stripes top & bottom
      const segW = Math.max(10, Math.round(16 * metrics.scaleX));
      const shift = Math.floor((this.time * 120 * metrics.scaleX) % (segW * 2));
      for (let sx = -segW * 2 + shift; sx < w0 + segW; sx += segW) {
        const isGold = Math.floor((sx - shift) / segW) % 2 === 0;
        ctx.fillStyle = isGold ? PALETTE.enrageGold : PALETTE.enrageCrimson;
        ctx.fillRect(x0 + sx, y0, segW, stripeH);
        ctx.fillRect(x0 + sx, y0 + h0 - stripeH, segW, stripeH);
      }

      const cx = layout.width / 2 + slideOffset;
      drawHdText(ctx, `🔥 ${icon} BOSS 50% 血量 · 二阶段狂暴觉醒! 🔥`, cx, bandY + 15, metrics, {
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
    const bandH = isPortrait ? 86 : 78;

    this.queueHdDraw(75, (ctx, metrics) => {
      ctx.save();
      ctx.globalAlpha = exitAlpha;

      const x0 = Math.round((metrics.shakeX) * metrics.scaleX);
      const y0 = Math.round((bandY + metrics.shakeY) * metrics.scaleY);
      const w0 = Math.round(layout.width * metrics.scaleX);
      const h0 = Math.round(bandH * metrics.scaleY);
      const stripeH = Math.max(4, Math.round(6 * metrics.scaleY));

      // Dramatic dark obsidian-crimson arcade cut-in band
      ctx.fillStyle = rgba('#0B0614', 0.94);
      ctx.fillRect(x0, y0, w0, h0);

      // Dynamic diagonal crimson speed slash across background
      ctx.fillStyle = rgba(PALETTE.zxRed, 0.28);
      ctx.beginPath();
      ctx.moveTo(x0, y0 + stripeH);
      ctx.lineTo(x0 + w0 * 0.72, y0 + stripeH);
      ctx.lineTo(x0 + w0 * 0.56, y0 + h0 - stripeH);
      ctx.lineTo(x0, y0 + h0 - stripeH);
      ctx.closePath();
      ctx.fill();

      // Animated yellow/crimson warning chevron stripes top & bottom
      const segW = Math.max(10, Math.round(16 * metrics.scaleX));
      const shift = Math.floor((this.time * 90 * metrics.scaleX) % (segW * 2));
      for (let sx = -segW * 2 + shift; sx < w0 + segW; sx += segW) {
        const isGold = Math.floor((sx - shift) / segW) % 2 === 0;
        ctx.fillStyle = isGold ? PALETTE.zxYellow : PALETTE.zxRed;
        ctx.fillRect(x0 + sx, y0, segW, stripeH);
        ctx.fillRect(x0 + sx, y0 + h0 - stripeH, segW, stripeH);
      }

      // Boss accent inner glow lines
      ctx.fillStyle = def.color;
      ctx.fillRect(x0, y0 + stripeH, w0, Math.max(2, Math.round(1.5 * metrics.scaleY)));
      ctx.fillRect(x0, y0 + h0 - stripeH - Math.max(2, Math.round(1.5 * metrics.scaleY)), w0, Math.max(2, Math.round(1.5 * metrics.scaleY)));

      const cx = layout.width / 2 + slideOffset;
      const tag = boss.empoweredTier > 0
        ? `⚠ 无尽强化 BOSS 来袭 · 第 ${day} 夜 ⚠`
        : `⚠ BOSS 来袭 · 第 ${day} 夜 ⚠`;
      drawHdText(ctx, tag, cx, bandY + 17, metrics, {
        size: isPortrait ? 11 : 9,
        minCssSize: 13,
        maxWidth: layout.width - 24,
        color: PALETTE.zxYellow,
        outlineColor: PALETTE.zxRedDeep,
        outlineWidth: 2.8,
        align: 'center',
        baseline: 'middle',
      });

      drawHdText(ctx, `${icon} ${boss.name}`, cx - slideOffset * 0.3, bandY + 37, metrics, {
        size: isPortrait ? 19 : 17,
        minCssSize: 20,
        maxWidth: layout.width - 20,
        color: PALETTE.zxWhite,
        outlineColor: '#2B0614',
        outlineWidth: 3.8,
        align: 'center',
        baseline: 'middle',
      });

      drawHdText(ctx, boss.subtitle, cx, bandY + 54, metrics, {
        size: isPortrait ? 10.5 : 8.5,
        minCssSize: 13,
        maxWidth: layout.width - 20,
        color: def.color,
        outlineColor: '#070812',
        outlineWidth: 2.2,
        align: 'center',
        baseline: 'middle',
      });

      drawHdText(ctx, `💡 ${boss.mechanicHint}`, layout.width / 2, bandY + bandH - 14, metrics, {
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
   * Render bold, bouncy Progressive Scaling Multiplier Avalanche HD Equation Popups (`z = 88`)
   * in 2 strictly non-overlapping vertical lanes inside the customer alley!
   * e.g. Top tag `🎆 冰火雪崩!` + Main blazing gold formula `¥24 × 2.2 × 1.8 = +¥95!`
   */
  private queueMultiplierAvalanches(): void {
    const isPortrait = this.orientation === 'portrait';
    const { width } = getLogicalDimensions(this.orientation);
    const baseH = isPortrait ? 31 : 29;
    const laneSpacing = baseH + 7; // guaranteed >= 6px gap between Lane 0 and Lane 1!
    const lane0BaseY = isPortrait ? 138 : 114;

    for (const av of this.avalanches) {
      const elapsed = av.maxLife - av.life;
      const alpha = Math.min(1, Math.min(elapsed / 0.08, av.life / 0.35));

      // Punchy bouncy scale: starts ~1.30x on arrival and settles smoothly to 1.04x!
      const bounceScale =
        elapsed < 0.26
          ? 1.04 + 0.26 * Math.exp(-elapsed * 13) * Math.cos(elapsed * 20)
          : 1.04;

      // Subtle vertical float capped at 4px so Lane 0 & Lane 1 NEVER collide!
      const laneCenterY = lane0BaseY + av.lane * laneSpacing - Math.min(4, elapsed * 3.5);
      const validFactors = av.factors.filter((f) => Number.isFinite(f) && f > 1.01);
      const factorPart = validFactors.map((f) => `× ${formatFactor(f)}`).join(' ');
      const formulaText = factorPart
        ? `¥${Math.round(av.base)} ${factorPart} = +¥${Math.round(av.total)}!`
        : `¥${Math.round(av.base)} → +¥${Math.round(av.total)}!`;

      const boxW = Math.min(
        width - 24,
        Math.max(
          isPortrait ? 186 : 204,
          Math.round((formulaText.length * 7.2 + 24) * Math.min(1.08, bounceScale)),
        ),
      );
      const boxH = Math.round(baseH * Math.min(1.06, bounceScale));
      const cx = width * 0.5;
      const bx = cx - boxW / 2;
      const by = laneCenterY - boxH / 2;
      const flash = Math.floor(this.time * 14) % 2 === 0;

      this.queueHdDraw(88, (hdCtx, metrics) => {
        hdCtx.save();
        hdCtx.globalAlpha = Math.max(0, Math.min(1, alpha));

        drawHdBox(
          hdCtx,
          bx,
          by,
          boxW,
          boxH,
          metrics,
          rgba('#1A0918', 0.94),
          flash ? PALETTE.zxYellow : PALETTE.ultAmber,
          PALETTE.zxYellowLight,
          1.3,
        );

        // Top mini tag (`🎆 冰火雪崩!` / `🔥 爆油暴击!` / `⚡ 黄金时刻!`)
        drawHdText(hdCtx, av.tag, cx, by + boxH * 0.28, metrics, {
          size: (isPortrait ? 9 : 7.5) * Math.min(1.12, bounceScale),
          minCssSize: 12,
          maxLogicalHeight: boxH * 0.36,
          maxWidth: boxW - 12,
          color: PALETTE.neonCyan,
          outlineColor: '#0A0614',
          outlineWidth: 2.2,
          align: 'center',
          baseline: 'middle',
        });

        // Main blazing gold equation formula with thick dark stroke!
        drawHdText(hdCtx, formulaText, cx, by + boxH * 0.7, metrics, {
          size: (isPortrait ? 11 : 9.8) * Math.min(1.14, bounceScale),
          minCssSize: 14.5,
          maxLogicalHeight: boxH * 0.48,
          maxWidth: boxW - 12,
          color: flash ? PALETTE.zxYellowLight : PALETTE.zxYellow,
          outlineColor: '#2B0804',
          outlineWidth: 3.4,
          align: 'center',
          baseline: 'middle',
          mono: false,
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
   * 🎬 Cinematic 「超级大爆」 Bullet-Time Slow-Motion full-viewport overlay on Layer 2:
   *   1. Dark radial vignette framing all 4 edges (`rgba(5, 8, 22, 0.56)` -> transparent center)
   *   2. Expanding golden radial shockwave ring (`shockwaveProgress: 0 -> 1`)
   *   3. Flying golden pixel sparkles orbiting the burst center
   *   4. Bold centered razor-sharp HD Cinema Burst Banner with crimson-gold double border!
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

    // 1. Cinematic Dark Radial Vignette around all 4 screen edges
    if (typeof ctx.createRadialGradient === 'function') {
      const vig = ctx.createRadialGradient(cx, cy, maxRadius * 0.28, cx, cy, maxRadius * 1.02);
      vig.addColorStop(0, 'rgba(5, 8, 22, 0)');
      vig.addColorStop(0.62, rgba('#050816', 0.24 * masterAlpha));
      vig.addColorStop(1, rgba('#050816', 0.62 * masterAlpha));
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, canvasW, canvasH);
    } else {
      ctx.fillStyle = rgba('#050816', 0.28 * masterAlpha);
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

    // 4. Centered Razor-Sharp HD Cinema Burst Banner with Crimson-Gold Double Border!
    const isPortrait = layout.orientation === 'portrait';
    const bannerW = isPortrait ? 308 : 386;
    const bannerH = isPortrait ? 64 : 60;
    const popScale = 1 + 0.18 * Math.exp(-p * 8.5) * Math.cos(p * 14);
    const scaledW = bannerW * Math.min(1.12, popScale);
    const scaledH = bannerH * Math.min(1.1, popScale);
    const bx = (layout.width - scaledW) * 0.5;
    const by = layout.height * (isPortrait ? 0.36 : 0.43) - scaledH * 0.5;
    const pulse = Math.floor(this.time * 16) % 2 === 0;

    // Screen-space zero-shake metrics so the Cinema Banner stays dead-center razor-sharp!
    const cleanMetrics: HdMetrics = { ...metrics, shakeX: 0, shakeY: 0 };

    ctx.globalAlpha = masterAlpha;

    // Outer blazing gold frame
    drawHdBox(
      ctx,
      bx - 3,
      by - 3,
      scaledW + 6,
      scaledH + 6,
      cleanMetrics,
      rgba('#4A0714', 0.96),
      pulse ? PALETTE.zxWhite : accentCol,
      PALETTE.zxYellowLight,
      1.8,
    );
    // Inner obsidian-crimson arcade frame
    drawHdBox(
      ctx,
      bx,
      by,
      scaledW,
      scaledH,
      cleanMetrics,
      rgba('#1E040C', 0.97),
      PALETTE.bulletCrimson,
      accentCol,
      1.2,
    );

    // Subtle diagonal gold kinetic speed slash inside banner
    const px = Math.round(bx * cleanMetrics.scaleX);
    const py = Math.round(by * cleanMetrics.scaleY);
    const pw = Math.round(scaledW * cleanMetrics.scaleX);
    const ph = Math.round(scaledH * cleanMetrics.scaleY);
    ctx.fillStyle = rgba(accentCol, 0.14);
    ctx.beginPath();
    ctx.moveTo(px + pw * 0.14, py + 4);
    ctx.lineTo(px + pw * 0.46, py + 4);
    ctx.lineTo(px + pw * 0.34, py + ph - 4);
    ctx.lineTo(px + pw * 0.02, py + ph - 4);
    ctx.closePath();
    ctx.fill();

    const titleText = bt.bannerTitle || '⚡ 满堂爆金 · 超级大爆!';
    const subText = bt.bannerSub || '★ 超级大爆 ★';

    drawHdText(ctx, titleText, layout.width * 0.5, by + scaledH * 0.36, cleanMetrics, {
      size: isPortrait ? 15.5 : 15,
      minCssSize: 18,
      maxLogicalHeight: scaledH * 0.46,
      maxWidth: scaledW - 18,
      color: pulse ? PALETTE.zxWhite : PALETTE.bulletGold,
      outlineColor: '#36040C',
      outlineWidth: 4.0,
      align: 'center',
      baseline: 'middle',
    });

    if (subText) {
      drawHdText(ctx, subText, layout.width * 0.5, by + scaledH * 0.74, cleanMetrics, {
        size: isPortrait ? 11.5 : 10.5,
        minCssSize: 14,
        maxLogicalHeight: scaledH * 0.34,
        maxWidth: scaledW - 18,
        color: PALETTE.neonCyan,
        outlineColor: '#0A0618',
        outlineWidth: 2.8,
        align: 'center',
        baseline: 'middle',
      });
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

  private queueFloatingTexts(): void {
    const maxW = Math.min(168, getLogicalDimensions(this.orientation).width - 20);
    for (let i = 0; i < this.floatingTexts.length; i++) {
      const ft = this.floatingTexts[i];
      const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.6);
      this.queueHdText(80, ft.text, ft.x, ft.y, {
        size: ft.big ? 10.5 : 8.5,
        minCssSize: ft.big ? 14.5 : 12.5,
        maxWidth: maxW,
        color: ft.color,
        outlineColor: '#050712',
        outlineWidth: ft.big ? 2.9 : 2.3,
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
        : `第${snapshot.day}夜·Boss`
      : snapshot.mode === 'endless'
        ? `无尽D${snapshot.day}`
        : `第${snapshot.day}夜·幕${snapshot.act}`;

    const timeFrac =
      snapshot.shiftDuration > 0
        ? Math.max(0, Math.min(1, snapshot.timeRemaining / snapshot.shiftDuration))
        : 0;
    const lowTime = snapshot.timeRemaining <= 15;
    const quota = Math.max(1, snapshot.nightQuota || 1);
    const quotaMet = snapshot.shiftEarnings >= quota;
    const quotaFrac = Math.max(0, Math.min(1, snapshot.shiftEarnings / quota));
    const maxHearts = Math.max(1, Math.min(5, snapshot.maxHearts || 3));
    const hearts = Math.max(0, Math.min(maxHearts, snapshot.hearts ?? maxHearts));

    if (!isPortrait) {
      // === LANDSCAPE 640x28 SINGLE SLEEK ROW (strictly zero overlap with hudUlt..hudPause!) ===

      // 1. Night & Act Pill (x: 4..74)
      drawPixelBox(
        ctx,
        4,
        3,
        70,
        22,
        isBoss ? '#6B0D27' : PALETTE.zxRed,
        isBoss && Math.floor(this.time * 6) % 2 === 0 ? PALETTE.zxWhite : PALETTE.zxYellow,
      );
      this.queueHdText(55, dayLabel, 39, 14, {
        size: 7.5,
        minCssSize: 13,
        maxLogicalHeight: 16,
        maxWidth: 64,
        color: PALETTE.zxYellow,
        outlineColor: PALETTE.zxRedDeep,
        align: 'center',
        baseline: 'middle',
      });

      // 2. Countdown Timer (x: 77..127)
      const tx = 77;
      const tw = 50;
      drawPixelBox(ctx, tx, 3, tw, 22, PALETTE.uiPanel, lowTime ? PALETTE.zxRedLight : PALETTE.uiBorder);
      ctx.fillStyle = lowTime ? PALETTE.zxRed : PALETTE.neonCyanDim;
      ctx.fillRect(tx + 1, 4, Math.round((tw - 2) * timeFrac), 20);
      this.queueHdText(55, formatClock(snapshot.timeRemaining), tx + tw / 2, 14, {
        size: 8.5,
        minCssSize: 13,
        maxLogicalHeight: 16,
        maxWidth: tw - 6,
        color: lowTime && Math.floor(this.time * 6) % 2 === 0 ? PALETTE.zxYellow : PALETTE.zxWhite,
        align: 'center',
        baseline: 'middle',
        mono: true,
      });

      // 3. Quota Progress Mini-Bar (x: 130..208)
      const qx = 130;
      const qw = 78;
      drawPixelBox(
        ctx,
        qx,
        3,
        qw,
        22,
        PALETTE.uiPanel,
        quotaMet ? PALETTE.neonGreen : PALETTE.uiBorder,
      );
      ctx.fillStyle = quotaMet ? '#1B7A43' : '#254D6E';
      ctx.fillRect(qx + 1, 4, Math.round((qw - 2) * quotaFrac), 20);
      if (quotaMet) {
        ctx.fillStyle = rgba(PALETTE.neonGreen, 0.35);
        ctx.fillRect(qx + 1, 4, qw - 2, 3);
      }
      this.queueHdText(
        55,
        quotaMet ? `✓¥${snapshot.shiftEarnings}/${quota}` : `¥${snapshot.shiftEarnings}/¥${quota}`,
        qx + qw / 2,
        14,
        {
          size: 7.5,
          minCssSize: 12.5,
          maxLogicalHeight: 16,
          maxWidth: qw - 6,
          color: quotaMet ? PALETTE.zxWhite : PALETTE.zxYellowLight,
          align: 'center',
          baseline: 'middle',
          mono: true,
        },
      );

      // 4. Run Hearts ❤️ (x: 211..263)
      const hx = 211;
      const hw = 52;
      drawPixelBox(ctx, hx, 3, hw, 22, PALETTE.uiPanel, PALETTE.uiBorder);
      this.queueHdDraw(55, (hdCtx, metrics) => {
        const spacing = maxHearts <= 3 ? 13 : Math.floor((hw - 8) / maxHearts);
        const startX = hx + hw / 2 - ((maxHearts - 1) * spacing) / 2;
        const radius = maxHearts <= 3 ? 5.0 : 4.0;
        for (let i = 0; i < maxHearts; i++) {
          drawHdHeart(hdCtx, startX + i * spacing, 14.5, radius, metrics, i < hearts);
        }
      });

      // 5. Coins (x: 266..342)
      drawPixelBox(ctx, 266, 3, 76, 22, PALETTE.uiPanel, PALETTE.zxYellowDark);
      drawHudIcon(ctx, 'coin', 276, 14, PALETTE.zxYellow, 1);
      this.queueHdText(55, `¥${snapshot.money}`, 284, 14, {
        size: 8.8,
        minCssSize: 13.5,
        maxLogicalHeight: 16,
        maxWidth: 55,
        color: PALETTE.zxYellow,
        baseline: 'middle',
        mono: true,
      });

      // 6. Combo / Fever + Optional Active Event Chip (x: 345..447, clear of hudUlt at 450!)
      const hasCompactEvent = Boolean(snapshot.activeEvent && snapshot.activeEvent.bannerTimer <= 0);
      if (hasCompactEvent && snapshot.activeEvent) {
        this.drawComboPill(ctx, 345, 3, 53, 22, snapshot, true);
        drawPixelBox(ctx, 400, 3, 47, 22, '#361229', PALETTE.neonPink);
        this.queueHdText(
          55,
          `${snapshot.activeEvent.name.slice(0, 3)}${Math.ceil(snapshot.activeEvent.remaining)}s`,
          423.5,
          14,
          {
            size: 6.8,
            minCssSize: 11,
            maxLogicalHeight: 15,
            maxWidth: 43,
            color: PALETTE.zxYellow,
            align: 'center',
            baseline: 'middle',
          },
        );
      } else {
        this.drawComboPill(ctx, 345, 3, 102, 22, snapshot, false);
      }
    } else {
      // === PORTRAIT 360x44 CLEAN TWO-ROW HUD (left 4..206, right 5 buttons 208..357) ===

      // Row 1 (y: 3, h: 18): Night/Act + Timer + Hearts + Coins
      drawPixelBox(
        ctx,
        4,
        3,
        54,
        18,
        isBoss ? '#6B0D27' : PALETTE.zxRed,
        isBoss ? PALETTE.zxYellowLight : PALETTE.zxYellow,
      );
      this.queueHdText(55, dayLabel, 31, 12, {
        size: 9.5,
        minCssSize: 12,
        maxLogicalHeight: 14,
        maxWidth: 48,
        color: PALETTE.zxYellow,
        outlineColor: PALETTE.zxRedDeep,
        align: 'center',
        baseline: 'middle',
      });

      const tx = 60;
      const tw = 42;
      drawPixelBox(ctx, tx, 3, tw, 18, PALETTE.uiPanel, lowTime ? PALETTE.zxRedLight : PALETTE.uiBorder);
      ctx.fillStyle = lowTime ? PALETTE.zxRed : PALETTE.neonCyanDim;
      ctx.fillRect(tx + 1, 4, Math.round((tw - 2) * timeFrac), 16);
      this.queueHdText(55, formatClock(snapshot.timeRemaining), tx + tw / 2, 12, {
        size: 10.5,
        minCssSize: 12.5,
        maxLogicalHeight: 14,
        maxWidth: tw - 4,
        color: PALETTE.zxWhite,
        align: 'center',
        baseline: 'middle',
        mono: true,
      });

      const hx = 104;
      const hw = 44;
      drawPixelBox(ctx, hx, 3, hw, 18, PALETTE.uiPanel, PALETTE.uiBorder);
      this.queueHdDraw(55, (hdCtx, metrics) => {
        const spacing = maxHearts <= 3 ? 11.5 : Math.floor((hw - 6) / maxHearts);
        const startX = hx + hw / 2 - ((maxHearts - 1) * spacing) / 2;
        const radius = maxHearts <= 3 ? 4.1 : 3.3;
        for (let i = 0; i < maxHearts; i++) {
          drawHdHeart(hdCtx, startX + i * spacing, 12.5, radius, metrics, i < hearts);
        }
      });

      drawPixelBox(ctx, 150, 3, 56, 18, PALETTE.uiPanel, PALETTE.zxYellowDark);
      drawHudIcon(ctx, 'coin', 158, 12, PALETTE.zxYellow, 1);
      this.queueHdText(55, `¥${snapshot.money}`, 165, 12, {
        size: 10.5,
        minCssSize: 12.5,
        maxLogicalHeight: 14,
        maxWidth: 38,
        color: PALETTE.zxYellow,
        baseline: 'middle',
        mono: true,
      });

      // Row 2 (y: 23, h: 18): Quota Mini-Bar + Combo/Fever
      const qx = 4;
      const qw = 102;
      drawPixelBox(
        ctx,
        qx,
        23,
        qw,
        18,
        PALETTE.uiPanel,
        quotaMet ? PALETTE.neonGreen : PALETTE.uiBorder,
      );
      ctx.fillStyle = quotaMet ? '#1B7A43' : '#254D6E';
      ctx.fillRect(qx + 1, 24, Math.round((qw - 2) * quotaFrac), 16);
      this.queueHdText(
        55,
        quotaMet
          ? `✓达标 ¥${snapshot.shiftEarnings}`
          : `目标 ¥${snapshot.shiftEarnings}/${quota}`,
        qx + qw / 2,
        32,
        {
          size: 9.8,
          minCssSize: 12,
          maxLogicalHeight: 14,
          maxWidth: qw - 6,
          color: quotaMet ? PALETTE.zxWhite : PALETTE.zxYellowLight,
          align: 'center',
          baseline: 'middle',
        },
      );

      this.drawComboPill(ctx, 109, 23, 97, 18, snapshot, false);
    }

    // 5 Clean Top-Right HUD Buttons (`hud_ult`, `hud_build`, `hud_mute`, `hud_settings`, `hud_pause`)
    const usedSlots = Math.max(0, snapshot.usedCardSlots ?? Object.keys(snapshot.cards ?? {}).length);
    const maxSlots = Math.max(1, snapshot.maxCardSlots ?? 6);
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
   * Glowing 「鸡王黄金时刻 [X]」 Ultimate Charge Button (`hud_ult`)
   */
  private drawUltHudButton(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    snapshot: HudSnapshot,
    hovered: boolean,
  ): void {
    const isPortrait = this.orientation === 'portrait';
    const charge = Math.max(0, Math.min(100, snapshot.ultCharge ?? 0));
    const ultActive = (snapshot.ultActiveTimer ?? 0) > 0;
    const isReady = charge >= 100 && !ultActive;
    const pulse = Math.floor(this.time * 10) % 2 === 0;

    if (ultActive || isReady) {
      // Radiant outer glow aura
      ctx.fillStyle = rgba(pulse ? PALETTE.zxYellowLight : PALETTE.ultGold, 0.3);
      ctx.fillRect(rect.x - 1, rect.y - 1, rect.w + 2, rect.h + 2);
    }

    const bg = ultActive
      ? pulse
        ? '#8C4D06'
        : '#663404'
      : isReady
        ? pulse
          ? '#7D4A05'
          : '#5E3204'
        : hovered
          ? '#242F57'
          : '#141B36';
    const border =
      ultActive || isReady
        ? pulse
          ? PALETTE.zxWhite
          : PALETTE.zxYellow
        : hovered
          ? PALETTE.ultGold
          : '#4E5C8A';

    drawPixelBox(ctx, rect.x, rect.y, rect.w, rect.h, bg, border, ultActive || isReady ? PALETTE.zxYellowLight : undefined);

    // Animated charge fill bar inside button (`0%..100%`)
    const innerW = rect.w - 2;
    const innerH = rect.h - 2;
    if (ultActive) {
      const activeFrac = Math.max(0, Math.min(1, (snapshot.ultActiveTimer ?? 0) / 6));
      ctx.fillStyle = pulse ? PALETTE.ultGold : PALETTE.ultAmber;
      ctx.fillRect(rect.x + 1, rect.y + 1, Math.round(innerW * activeFrac), innerH);
    } else if (isReady) {
      ctx.fillStyle = pulse ? PALETTE.ultGold : PALETTE.ultAmber;
      ctx.fillRect(rect.x + 1, rect.y + 1, innerW, innerH);
      // Shimmering diagonal sweep highlight across ready Ultimate button!
      const sweepX = rect.x + 1 + Math.floor((this.time * 48) % Math.max(6, innerW));
      ctx.fillStyle = rgba(PALETTE.zxWhite, 0.55);
      ctx.fillRect(sweepX, rect.y + 1, Math.min(4, rect.x + rect.w - 1 - sweepX), innerH);
    } else if (charge > 0) {
      const fillW = Math.round(innerW * (charge / 100));
      ctx.fillStyle = '#6B4610';
      ctx.fillRect(rect.x + 1, rect.y + 1, fillW, innerH);
      ctx.fillStyle = PALETTE.ultAmber;
      ctx.fillRect(rect.x + 1, rect.y + innerH - 2, fillW, 3);
    }

    const label = ultActive
      ? `⚡${(snapshot.ultActiveTimer ?? 0).toFixed(1)}s`
      : isReady
        ? isPortrait
          ? '⚡大招'
          : '⚡大招[X]'
        : isPortrait
          ? `⚡${Math.floor(charge)}%`
          : `⚡${Math.floor(charge)}%[X]`;

    this.queueHdText(55, label, rect.x + rect.w / 2, rect.y + rect.h / 2, {
      size: isPortrait ? 10 : 7.3,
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

