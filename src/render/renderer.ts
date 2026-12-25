/**
 * High-craft 2D Canvas Pixel Art Renderer for 《正新鸡排：像素深夜摊》.
 * Supports dual native pixel grids (640x360 landscape / 360x640 portrait),
 * warm-humid rainy neon atmosphere, stall upgrade progression, sizzling fryers,
 * dynamic lighting, and juicy arcade particle effects.
 */

import { FOODS, SEASONINGS, SEASONING_LIST } from '../config/gameData';
import type {
  CustomerEntity,
  FoodKind,
  FryerSlot,
  HudSnapshot,
  LayoutOrientation,
  PlatedItem,
  SeasoningKind,
  VisualEffectEvent,
} from '../types/game';
import {
  computeLayout,
  getLogicalDimensions,
  getPigeonCenter,
  getStallZones,
  getTrashCornerRect,
  type Rect,
  type StallLayout,
  type StallZoneBoxes,
} from './layout';
import {
  drawPixelBox,
  drawPixelText,
  lerpColor,
  PALETTE,
  rgba,
} from './palette';
import {
  drawChickenKingMascot,
  drawCustomerSprite,
  drawDeliveryBag,
  drawFlourBowl,
  drawFoodSprite,
  drawHudIcon,
  drawPigeonSprite,
  drawSwingingLantern,
  drawZhengxinLogo,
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
  kind: 'dot' | 'star' | 'smoke' | 'feather' | 'coin' | 'ring';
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

function canItemSatisfyReq(
  item: PlatedItem,
  food: FoodKind,
  seasoning: SeasoningKind | null,
  requirePerfect?: boolean,
): boolean {
  if (item.food !== food) return false;
  if (requirePerfect && item.quality !== 'perfect') return false;
  if (food === 'burger') return true;
  return item.seasoning === seasoning;
}

function inspectCustomerServability(
  customer: CustomerEntity,
  snapshot: HudSnapshot,
): { anyReady: boolean; allReady: boolean } {
  if (customer.leaving || customer.satisfied) {
    return { anyReady: false, allReady: false };
  }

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
        if (canItemSatisfyReq(snapshot.plating[i], req.food, req.seasoning, req.requirePerfect)) {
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
        if (!req.requirePerfect || sel.quality === 'perfect') {
          needed.add(req.seasoning);
        }
      }
    }
  }
  return needed;
}

function doesPlatedMatchAnyCustomer(item: PlatedItem, snapshot: HudSnapshot): boolean {
  if (item.matched) return true;
  for (const c of snapshot.customers) {
    if (!c || c.leaving || c.satisfied) continue;
    for (const req of c.items) {
      if (req.fulfilled) continue;
      if (canItemSatisfyReq(item, req.food, req.seasoning, req.requirePerfect)) {
        return true;
      }
    }
  }
  return false;
}

export class PixelRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private orientation: LayoutOrientation = 'landscape';
  private lastLayout: StallLayout | null = null;
  private hoverHitboxId: string | null = null;
  private time = 0;
  private ambientTimer = 0;

  private readonly pendingEffects: VisualEffectEvent[] = [];
  private readonly particles: PixelParticle[] = [];
  private readonly floatingTexts: FloatingTextItem[] = [];
  private readonly serveArcs: ServeArcItem[] = [];
  private readonly raindrops: RainDrop[] = [];
  private readonly buildings: CityBuilding[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Unable to acquire 2D canvas context');
    }
    this.ctx = context;
    this.syncCanvasSize();
    this.initRain();
    this.initSkyline();
  }

  private syncCanvasSize(): void {
    const { width, height } = getLogicalDimensions(this.orientation);
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    this.ctx.imageSmoothingEnabled = false;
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
      this.syncCanvasSize();
    }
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
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;

    const layout = computeLayout(this.orientation, snapshot);
    this.lastLayout = layout;
    const hasDrumstickNuggets = (snapshot.upgrades.unlock_drumstick_nuggets ?? 0) >= 1;
    const zones = getStallZones(this.orientation, hasDrumstickNuggets);

    // Flush queued effect events now that we have current layout coordinates
    this.consumeEffects(layout, zones, snapshot);
    this.updateParticles(safeDt, layout, zones, snapshot);

    const { width, height } = layout;

    // Base fill so screen shake never shows unrendered edges
    ctx.fillStyle = PALETTE.skyTop;
    ctx.fillRect(0, 0, width, height);

    // Integer screen shake offset
    let shakeX = 0;
    let shakeY = 0;
    if (snapshot.shakeTimer > 0 && snapshot.shakeIntensity > 0) {
      const mag = Math.min(6, Math.max(1, Math.round(snapshot.shakeIntensity)));
      shakeX = Math.round((Math.random() * 2 - 1) * mag);
      shakeY = Math.round((Math.random() * 2 - 1) * mag);
    }

    ctx.save();
    if (shakeX !== 0 || shakeY !== 0) {
      ctx.translate(shakeX, shakeY);
    }

    const isTitle = snapshot.phase === 'title';

    // 1. Rainy Night Sky, Distant Pixel City & Street Neon
    this.drawNightSkyAndCity(ctx, layout, snapshot);

    // 2. Back-layer Rain Streaks
    this.drawRainLayer(ctx, layout, snapshot.rainIntensity, 0);

    // 3. Power Flicker Dimming on Alley Backdrop
    if (snapshot.powerDim > 0) {
      const flickerPulse = 0.85 + 0.15 * Math.sin(this.time * 28);
      ctx.fillStyle = rgba('#040712', Math.min(0.82, snapshot.powerDim * 0.78 * flickerPulse));
      ctx.fillRect(0, 0, width, layout.counterY);
    }

    // 4. Stall Backframe, Signboard, Awning & Tungsten Lighting
    this.drawStallStructureAndSign(ctx, layout, zones, snapshot, isTitle);

    // 5. Title Showcase OR Active Gameplay Window + Counter
    if (isTitle) {
      this.drawTitleShowcase(ctx, layout, zones, snapshot);
    } else {
      // Customer Window
      this.drawCustomers(ctx, layout, snapshot);

      // Stainless Steel Counter & All 4 Gameplay Zones
      this.drawCounterWorkspace(ctx, layout, zones, snapshot);

      // Helper Mascot speech bubble (on top of counter border if active)
      if ((snapshot.upgrades.helper_king ?? 0) >= 1 && snapshot.helperAnimTimer > 0 && snapshot.helperSpeech) {
        this.drawHelperSpeech(ctx, zones.helperSpot, snapshot.helperSpeech, layout.width);
      }

      // Pigeon Thief (high-priority foreground threat!)
      if (snapshot.pigeon.active) {
        this.drawPigeon(ctx, layout, snapshot);
      }

      // Hover feedback crisp pixel border
      if (this.hoverHitboxId) {
        const hovered = layout.hitboxes.find((h) => h.id === this.hoverHitboxId);
        if (hovered && hovered.action.type !== 'shoo_pigeon') {
          ctx.fillStyle = rgba(PALETTE.zxYellowLight, 0.12);
          ctx.fillRect(hovered.x + 1, hovered.y + 1, hovered.w - 2, hovered.h - 2);
          drawPixelBox(
            ctx,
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
    this.drawRainLayer(ctx, layout, snapshot.rainIntensity, 1);

    // 7. Particles, Flying Delivery Bags & Floating Pop Texts
    this.drawServeArcs(ctx);
    this.drawParticles(ctx);
    this.drawFloatingTexts(ctx);

    // 8. Tutorial Ribbon & Random Event Alert Banner (playing/paused only)
    if (!isTitle) {
      const hasEventBanner = Boolean(snapshot.activeEvent && snapshot.activeEvent.bannerTimer > 0);
      if (snapshot.tutorialHint && !hasEventBanner) {
        this.drawTutorialRibbon(ctx, zones.tutorialBar, snapshot.tutorialHint);
      }
      if (hasEventBanner) {
        this.drawEventBanner(ctx, layout, snapshot);
      }
      // Top HUD Bar
      this.drawTopHud(ctx, layout, zones, snapshot);
    }

    // 9. Fever Mode Animated Neon Border & Hitstop Flash
    if (snapshot.feverTimer > 0) {
      this.drawFeverBorder(ctx, width, height);
    }
    if (snapshot.hitstopTimer > 0) {
      ctx.fillStyle = rgba(PALETTE.zxYellowLight, 0.14);
      ctx.fillRect(0, 0, width, height);
    }

    ctx.restore();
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
          const x = Math.max(24, Math.min(layout.width - 24, ev.xNorm * layout.width));
          const y = Math.max(36, Math.min(layout.height - 24, ev.yNorm * layout.height));
          this.floatingTexts.push({
            x,
            y,
            vy: ev.big ? -28 : -22,
            text: ev.text,
            color: ev.color,
            big: Boolean(ev.big),
            life: ev.big ? 1.15 : 0.9,
            maxLife: ev.big ? 1.15 : 0.9,
          });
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
          if (ev.text) {
            this.floatingTexts.push({
              x: Math.max(40, hx + 16),
              y: Math.max(44, hy - 6),
              vy: -18,
              text: ev.text,
              color: PALETTE.zxYellow,
              big: false,
              life: 1.0,
              maxLife: 1.0,
            });
          }
          break;
        }
      }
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

    // Continuous ambient fryer steam, drink cold mist, & fever sparkles
    this.ambientTimer += dt;
    if (this.ambientTimer >= 0.14) {
      this.ambientTimer = 0;

      // Active fryer rising steam wisps
      for (let i = 0; i < snapshot.fryers.length; i++) {
        const f = snapshot.fryers[i];
        const rect = layout.fryerRects[i];
        if (!f || !f.unlocked || !rect) continue;
        if (f.food && Math.random() < 0.75) {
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

      // Fever floating golden stars
      if (snapshot.feverTimer > 0 && Math.random() < 0.85) {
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
        // Burst into spinning golden coins on arrival!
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
          this.floatingTexts.push({
            x: arc.endX,
            y: arc.endY - 8,
            vy: -26,
            text: `+¥${arc.reward}${arc.perfect ? ' ★' : ''}`,
            color: arc.perfect ? PALETTE.zxYellow : PALETTE.neonGreen,
            big: arc.perfect || arc.combo >= 3,
            life: 1.0,
            maxLife: 1.0,
          });
        }
        this.serveArcs.splice(i, 1);
      }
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

    // Cap particle budget cleanly
    if (this.particles.length > 260) {
      this.particles.splice(0, this.particles.length - 260);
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
        // 1px retro checkerboard dither seam between sky bands
        ctx.fillStyle = bands[b].color;
        const seamY = bands[b].y - 1;
        for (let dx = 0; dx < width; dx += 4) {
          ctx.fillRect(dx, seamY, 2, 1);
        }
      }
    }

    // Distant warm horizon street haze
    ctx.fillStyle = rgba(PALETTE.neonPink, 0.08);
    ctx.fillRect(0, counterY - 26, width, 26);

    // City building silhouettes (layer 0 far, layer 1 near)
    const flickerOff =
      snapshot.powerDim > 0 && Math.sin(this.time * 22) > 0.15;

    for (let layer = 0; layer <= 1; layer++) {
      for (const bldg of this.buildings) {
        if (bldg.layer !== layer) continue;
        const bx = Math.floor(bldg.xFrac * width);
        const bw = Math.max(22, Math.floor(bldg.wFrac * width));
        const bh = Math.floor(bldg.h * (layout.orientation === 'portrait' ? 1.15 : 1));
        const by = counterY - bh;

        ctx.fillStyle = layer === 0 ? PALETTE.bldgFar : PALETTE.bldgMid;
        ctx.fillRect(bx, by, bw, bh);
        // Subtle rooftop rim highlight
        ctx.fillStyle = layer === 0 ? PALETTE.bldgMid : PALETTE.bldgEdge;
        ctx.fillRect(bx, by, bw, 1);

        // Blinking rooftop antenna beacon
        if (bldg.hasBeacon) {
          ctx.fillStyle = PALETTE.bldgEdge;
          ctx.fillRect(bx + Math.floor(bw * 0.5), by - 8, 1, 8);
          if (Math.floor(this.time * 2 + bx) % 2 === 0 && !flickerOff) {
            ctx.fillStyle = PALETTE.zxRedLight;
            ctx.fillRect(bx + Math.floor(bw * 0.5) - 1, by - 9, 3, 2);
          }
        }

        // Lit apartment pixel windows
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

    // Distant vertical street neon signs (夜市 / 24H / 宵夜)
    if (!flickerOff) {
      const neonPulse = 0.72 + 0.28 * Math.sin(this.time * 4.5);
      if (layout.orientation === 'landscape') {
        this.drawVerticalNeonSign(ctx, 18, 31, '夜市', PALETTE.neonCyan, neonPulse);
        this.drawVerticalNeonSign(ctx, 118, 29, '24H', PALETTE.neonPink, neonPulse);
        this.drawVerticalNeonSign(ctx, 502, 31, '宵夜', PALETTE.neonPink, neonPulse);
        this.drawVerticalNeonSign(ctx, 608, 31, '夜市', PALETTE.neonCyan, neonPulse);
      } else {
        this.drawVerticalNeonSign(ctx, 4, 43, '夜市', PALETTE.neonCyan, neonPulse);
        this.drawVerticalNeonSign(ctx, 341, 43, '宵夜', PALETTE.neonPink, neonPulse);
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
      const rx = Math.floor(((i * 47 + Math.sin(this.time * 2.3 + i) * 7) % width + width) % width);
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
  ): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const chars = Array.from(label);
    const step = chars.length >= 3 ? 9 : 10;
    const h = chars.length * step + 5;
    const w = 15;

    // Outer neon halo
    ctx.fillStyle = rgba(color, 0.16 * pulse);
    ctx.fillRect(ix - 3, iy - 3, w + 6, h + 6);

    // Signboard box
    drawPixelBox(ctx, ix, iy, w, h, PALETTE.uiBg, color);

    for (let i = 0; i < chars.length; i++) {
      drawPixelText(ctx, chars[i], ix + Math.floor(w / 2), iy + 3 + i * step, {
        size: 8,
        color: i % 2 === 0 ? PALETTE.zxWhite : color,
        align: 'center',
        shadow: PALETTE.uiShadow,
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
      // Only draw raindrops above counter (so gameplay buttons stay razor-sharp!)
      if (r.y > layout.counterY + 12) continue;

      const x0 = Math.floor(r.x);
      const y0 = Math.floor(r.y);
      // Slanted crisp pixel rain streak (2px steps down, 1px left)
      for (let step = 0; step < r.len; step += 2) {
        ctx.fillRect(x0 - Math.floor(step * 0.35), y0 + step, 1, 2);
      }
    }

    // Animated rain splashes bouncing off the top edge of the red-yellow stall awning!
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
      ctx.fillRect(archX - 3, sb.y - 6, archW + 6, sb.h + 10);
      drawPixelBox(ctx, archX, sb.y - 3, archW, sb.h + 4, PALETTE.zxRedDeep, PALETTE.zxYellow);
      // Animated chasing golden marquee bulbs around the landmark arch!
      const step = 10;
      const phase = Math.floor(this.time * 8);
      for (let bx = archX + 4, idx = 0; bx < archX + archW - 4; bx += step, idx++) {
        const lit = (idx + phase) % 2 === 0;
        ctx.fillStyle = lit ? PALETTE.zxYellowLight : PALETTE.zxRedLight;
        ctx.fillRect(bx, sb.y - 2, 2, 2);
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
    const logoScale = 1;
    const logoCx = sb.x + 20;
    const logoCy = sb.y + Math.floor(sb.h / 2);
    drawZhengxinLogo(ctx, logoCx, logoCy, logoScale, false, neonLv >= 1 ? glowPulse : 0);

    // Signboard Brand Typography (evolves with neon_sign level!)
    const textCenterX = sb.x + 34 + Math.floor((sb.w - 38) / 2);
    const titleSize = layout.orientation === 'landscape' ? 13 : 12;
    drawPixelText(ctx, '正新鸡排', textCenterX, sb.y + 4, {
      size: titleSize,
      color: PALETTE.zxYellow,
      shadow: PALETTE.zxRedDeep,
      align: 'center',
      outline: true,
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
    drawPixelText(ctx, slogan, textCenterX, sb.y + 21, {
      size: 8,
      color: sloganColor,
      shadow: PALETTE.zxRedDeep,
      align: 'center',
    });

    // Red-Yellow Striped Scalloped Stall Awning
    const awningTop = stallRoofY - 12;
    const awningH = 14;
    const stripeW = 16;
    for (let ax = 0, idx = 0; ax < width; ax += stripeW, idx++) {
      const isRed = idx % 2 === 0;
      ctx.fillStyle = isRed ? PALETTE.zxRed : PALETTE.zxYellow;
      ctx.fillRect(ax, awningTop, stripeW, awningH - 3);
      // Darker underside fold & scalloped edge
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

    // Warm string wire when neon_sign >= 1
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

      // Soft warm tungsten triangular light cone down onto customers & counter
      ctx.fillStyle = rgba(bulbColor, coneStrength);
      ctx.beginPath();
      ctx.moveTo(bx - 3, bulbY + 2);
      ctx.lineTo(bx + 3, bulbY + 2);
      ctx.lineTo(bx + 38, counterY);
      ctx.lineTo(bx - 38, counterY);
      ctx.closePath();
      ctx.fill();

      // Bulb cord + glowing filament pixel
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

    // Hidden Combos Chalkboard Mini-Sign (when unlock_combos >= 1)
    const hidePortraitComboForBanner =
      layout.orientation === 'portrait' &&
      (Boolean(snapshot.tutorialHint) ||
        Boolean(snapshot.activeEvent && snapshot.activeEvent.bannerTimer > 0));
    if ((snapshot.upgrades.unlock_combos ?? 0) >= 1 && !isTitle && !hidePortraitComboForBanner) {
      const cs = zones.comboSign;
      drawPixelBox(ctx, cs.x, cs.y, cs.w, cs.h, '#1C2421', PALETTE.woodLight, PALETTE.woodMid);
      drawPixelText(ctx, '★深夜隐藏套餐', cs.x + cs.w / 2, cs.y + 4, {
        size: 8,
        color: PALETTE.zxYellow,
        align: 'center',
      });
    }

    // 正新鸡王 IP Helper Mascot (when helper_king >= 1)
    if (!isTitle && (snapshot.upgrades.helper_king ?? 0) >= 1) {
      const hs = zones.helperSpot;
      const mScale = layout.orientation === 'landscape' ? 2 : 1;
      const mx = hs.x + Math.floor((hs.w - 22 * mScale) / 2);
      const my = hs.y + Math.floor((hs.h - 27 * mScale) / 2);
      drawChickenKingMascot(
        ctx,
        mx,
        my,
        mScale,
        this.time,
        fever,
        snapshot.helperAnimTimer,
        snapshot.upgrades.helper_king,
      );
    } else if (!isTitle && layout.orientation === 'landscape') {
      // Cozy decorative left stall pillar lantern & mini red menu strip when helper not yet unlocked
      drawPixelBox(ctx, 11, 102, 40, 74, PALETTE.zxRedDeep, PALETTE.zxYellowDark);
      drawPixelText(ctx, '现', 31, 108, { size: 10, color: PALETTE.zxYellow, align: 'center' });
      drawPixelText(ctx, '点', 31, 123, { size: 10, color: PALETTE.zxYellow, align: 'center' });
      drawPixelText(ctx, '现', 31, 138, { size: 10, color: PALETTE.zxYellow, align: 'center' });
      drawPixelText(ctx, '炸', 31, 153, { size: 10, color: PALETTE.zxYellow, align: 'center' });
    }
  }

  private drawHelperSpeech(
    ctx: CanvasRenderingContext2D,
    spot: Rect,
    text: string,
    canvasW: number,
  ): void {
    const bw = Math.min(130, Math.max(66, text.length * 9 + 14));
    const isPortrait = this.orientation === 'portrait';
    const bx = isPortrait
      ? Math.min(canvasW - bw - 6, spot.x + spot.w + 4)
      : Math.min(canvasW - bw - 6, Math.max(6, spot.x + 2));
    const by = isPortrait ? Math.max(40, spot.y + 4) : Math.max(29, spot.y - 16);
    drawPixelBox(ctx, bx, by, bw, 16, PALETTE.zxWhite, PALETTE.zxRed);
    drawPixelText(ctx, text, bx + bw / 2, by + 4, {
      size: 8,
      color: PALETTE.zxRedDark,
      shadow: false,
      align: 'center',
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

    // Warm glowing interior stall counter
    ctx.fillStyle = PALETTE.steelDeep;
    ctx.fillRect(0, counterY, width, height - counterY);
    ctx.fillStyle = PALETTE.steelMid;
    ctx.fillRect(0, counterY, width, 6);
    ctx.fillStyle = PALETTE.steelBright;
    ctx.fillRect(0, counterY, width, 2);

    // Authentic stainless fryer vats sizzling on the title stall counter!
    const vatY = counterY + 18;
    const vatCount = layout.orientation === 'landscape' ? 3 : 2;
    const vatW = 64;
    const vatGap = 14;
    const startX = Math.floor(width * 0.5 - ((vatCount * vatW + (vatCount - 1) * vatGap) / 2));

    for (let i = 0; i < vatCount; i++) {
      const vx = startX + i * (vatW + vatGap);
      drawPixelBox(ctx, vx, vatY, vatW, 44, PALETTE.oilMid, PALETTE.steelBright, PALETTE.oilBright);
      ctx.fillStyle = PALETTE.oilBright;
      ctx.fillRect(vx + 4, vatY + 4, vatW - 8, 34);
      // Bubbling oil rings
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

    // Waving heroic 正新鸡王 Mascot standing prominently beside the stall!
    const mascotScale = layout.orientation === 'landscape' ? 3 : 2;
    const mascotX =
      layout.orientation === 'landscape'
        ? Math.floor(width * 0.14)
        : Math.floor(width * 0.08);
    const mascotY = counterY - 24 * mascotScale;
    drawChickenKingMascot(
      ctx,
      mascotX,
      mascotY,
      mascotScale,
      this.time,
      snapshot.feverTimer > 0,
      1, // cheerful animated waving on title!
      2,
    );

    // Second mascot charm on right or stacked crispy cutlet plate + cold drinks!
    const plateX =
      layout.orientation === 'landscape'
        ? Math.floor(width * 0.82)
        : Math.floor(width * 0.78);
    const plateY = counterY - 12;
    drawDeliveryBag(ctx, plateX - 24, plateY - 4, 2);
    drawFoodSprite(ctx, 'cutlet', plateX + 8, plateY, {
      quality: 'perfect',
      seasoning: 'devil_chili',
      scale: 2,
      sparkleTime: this.time,
    });
    drawFoodSprite(ctx, 'plum_juice', plateX + 34, plateY - 6, { scale: 2 });

    // Lower wet neon street foreground with rippling red/yellow/cyan reflections
    const streetY = counterY + 78;
    ctx.fillStyle = PALETTE.asphalt;
    ctx.fillRect(0, streetY, width, height - streetY);
    for (let r = 0; r < 24; r++) {
      const rx = Math.floor(((r * 53 + Math.sin(this.time * 2 + r) * 14) % width + width) % width);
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
  // 5. CUSTOMER SERVICE WINDOW (3 Distinct Pixel Characters + Crisp Bubbles)
  // ==========================================================================

  private drawCustomers(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    snapshot: HudSnapshot,
  ): void {
    const isPortrait = layout.orientation === 'portrait';

    for (let i = 0; i < layout.customerSlots.length; i++) {
      const slot = layout.customerSlots[i];
      const c = snapshot.customers[i];

      if (!c) {
        // Subtle open service window rail when empty
        ctx.fillStyle = rgba(PALETTE.steelDeep, 0.28);
        ctx.fillRect(slot.x + 2, slot.y + slot.h - 4, slot.w - 4, 4);
        continue;
      }

      // Smooth walk-in / leave slide offset
      const enterOffset = Math.round((1 - Math.max(0, Math.min(1, c.enterAnim))) * 18);
      const leaveOffset = c.leaving ? Math.round(Math.max(0, Math.min(1, c.leaveAnim)) * 22) : 0;
      const slideY = enterOffset + leaveOffset;

      const { anyReady, allReady } = inspectCustomerServability(c, snapshot);
      const isHovered = this.hoverHitboxId === `customer_${i}`;
      const patienceRatio = c.maxPatience > 0 ? Math.max(0, Math.min(1, c.patience / c.maxPatience)) : 0;
      const urgentBlink = patienceRatio < 0.26 && Math.floor(this.time * 8) % 2 === 0;

      // Highlight aura when ready to serve!
      if (anyReady) {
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
  ): void {
    // Left portrait column (w=52)
    const charX = slot.x + 4;
    const charY = slot.y + 18 + slideY;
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

    // Character name tag pill beneath chin
    drawPixelBox(ctx, slot.x + 1, slot.y + 74, 50, 13, PALETTE.uiBg, PALETTE.uiBorder);
    drawPixelText(ctx, c.name.slice(0, 6), slot.x + 26, slot.y + 77, {
      size: 8,
      color: c.isHiddenCombo ? PALETTE.zxYellow : PALETTE.uiText,
      align: 'center',
    });

    // Right Order Speech Bubble (128x84)
    const bx = slot.x + 54;
    const by = slot.y + 3;
    const bw = slot.w - 56;
    const bh = slot.h - 6;

    const borderCol = allReady
      ? PALETTE.zxYellow
      : anyReady
        ? PALETTE.neonGreen
        : urgentBlink
          ? PALETTE.patienceRed
          : isHovered
            ? PALETTE.uiBorderBright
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
    ctx.fillRect(bx - 3, by + 26, 3, 6);
    ctx.fillStyle = rgba(PALETTE.uiPanel, 0.95);
    ctx.fillRect(bx - 2, by + 27, 3, 4);

    // Header row inside bubble: title / combo / ★必金脆
    const requiresPerfect = c.items.some((it) => it.requirePerfect);
    if (c.isHiddenCombo) {
      drawPixelText(ctx, `★${c.orderName.slice(0, 6)}`, bx + 5, by + 3, {
        size: 8,
        color: PALETTE.zxYellow,
      });
    } else {
      drawPixelText(ctx, c.title.slice(0, 6), bx + 5, by + 3, {
        size: 8,
        color: PALETTE.uiMuted,
      });
    }
    if (requiresPerfect) {
      drawPixelBox(ctx, bx + bw - 43, by + 2, 40, 11, PALETTE.zxRed, PALETTE.zxYellow);
      drawPixelText(ctx, '★必金脆', bx + bw - 23, by + 4, {
        size: 7,
        color: PALETTE.zxYellow,
        align: 'center',
      });
    }

    // Order Items (up to 3 rows, clean 17px row height)
    const itemsStartY = by + 16;
    for (let idx = 0; idx < Math.min(3, c.items.length); idx++) {
      const req = c.items[idx];
      const ry = itemsStartY + idx * 17;
      const foodDef = FOODS[req.food];

      if (req.fulfilled) {
        ctx.fillStyle = rgba(PALETTE.neonGreen, 0.16);
        ctx.fillRect(bx + 3, ry, bw - 6, 15);
      }

      // Mini food pixel sprite
      drawFoodSprite(ctx, req.food, bx + 13, ry + 7, {
        quality: req.requirePerfect ? 'perfect' : 'good',
        seasoning: req.seasoning,
        scale: 1,
      });

      // Food short name
      drawPixelText(ctx, foodDef.shortName, bx + 25, ry + 3, {
        size: 8,
        color: req.fulfilled ? PALETTE.neonGreen : PALETTE.uiText,
      });

      // Seasoning colored pill tag
      if (req.seasoning) {
        const sDef = SEASONINGS[req.seasoning];
        const tagX = bx + 64;
        const tagW = 38;
        drawPixelBox(ctx, tagX, ry + 1, tagW, 13, sDef.accent, sDef.color);
        drawPixelText(ctx, sDef.shortName, tagX + tagW / 2, ry + 3, {
          size: 8,
          color: PALETTE.zxWhite,
          align: 'center',
        });
      }

      // Fulfilled green checkmark
      if (req.fulfilled) {
        drawPixelText(ctx, '✓', bx + bw - 10, ry + 3, {
          size: 10,
          color: PALETTE.neonGreen,
          align: 'center',
        });
      }
    }

    // Bottom Patience Bar + "点击出餐!" glowing CTA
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
  ): void {
    const borderCol = allReady
      ? PALETTE.zxYellow
      : anyReady
        ? PALETTE.neonGreen
        : urgentBlink
          ? PALETTE.patienceRed
          : isHovered
            ? PALETTE.uiBorderBright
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
      slot.x + 5,
      slot.y + 4 + Math.min(8, slideY),
      c.mood,
      this.time,
      c.isRainCustomer,
      c.pulseTimer,
      1,
    );

    const requiresPerfect = c.items.some((it) => it.requirePerfect);
    drawPixelText(ctx, c.name.slice(0, 6), slot.x + 32, slot.y + 5, {
      size: 9,
      color: c.isHiddenCombo ? PALETTE.zxYellow : PALETTE.uiText,
    });
    if (requiresPerfect) {
      drawPixelBox(ctx, slot.x + 32, slot.y + 18, 42, 12, PALETTE.zxRed, PALETTE.zxYellow);
      drawPixelText(ctx, '★必金脆', slot.x + 53, slot.y + 20, {
        size: 8,
        color: PALETTE.zxYellow,
        align: 'center',
      });
    } else if (c.isHiddenCombo) {
      drawPixelText(ctx, '★隐藏套', slot.x + 32, slot.y + 19, {
        size: 8,
        color: PALETTE.zxYellow,
      });
    } else {
      drawPixelText(ctx, c.title.slice(0, 5), slot.x + 32, slot.y + 19, {
        size: 8,
        color: PALETTE.uiMuted,
      });
    }

    // Divider line
    ctx.fillStyle = PALETTE.uiBorder;
    ctx.fillRect(slot.x + 3, slot.y + 35, slot.w - 6, 1);

    // Order Items (up to 3 rows, 17px each)
    const startY = slot.y + 38;
    for (let idx = 0; idx < Math.min(3, c.items.length); idx++) {
      const req = c.items[idx];
      const ry = startY + idx * 17;
      const foodDef = FOODS[req.food];

      if (req.fulfilled) {
        ctx.fillStyle = rgba(PALETTE.neonGreen, 0.16);
        ctx.fillRect(slot.x + 3, ry, slot.w - 6, 16);
      }

      drawFoodSprite(ctx, req.food, slot.x + 13, ry + 8, {
        quality: req.requirePerfect ? 'perfect' : 'good',
        seasoning: req.seasoning,
        scale: 1,
      });

      drawPixelText(ctx, foodDef.shortName.slice(0, 3), slot.x + 25, ry + 4, {
        size: 8,
        color: req.fulfilled ? PALETTE.neonGreen : PALETTE.uiText,
      });

      if (req.seasoning) {
        const sDef = SEASONINGS[req.seasoning];
        const tagX = slot.x + 56;
        const tagW = 38;
        drawPixelBox(ctx, tagX, ry + 1, tagW, 14, sDef.accent, sDef.color);
        drawPixelText(ctx, sDef.shortName, tagX + tagW / 2, ry + 3, {
          size: 8,
          color: PALETTE.zxWhite,
          align: 'center',
        });
      }

      if (req.fulfilled) {
        drawPixelText(ctx, '✓', slot.x + slot.w - 9, ry + 3, {
          size: 10,
          color: PALETTE.neonGreen,
          align: 'center',
        });
      }
    }

    // Bottom Patience & Serve Footer
    this.drawPatienceAndServeFooter(
      ctx,
      slot.x + 4,
      slot.y + slot.h - 14,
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
      drawPixelText(ctx, allReady ? '★ 点击出餐!' : '✓ 点出餐!', x + w / 2, y, {
        size: 8,
        color: '#0D1326',
        shadow: false,
        align: 'center',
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

    // Stainless steel counter tabletop & front lip
    ctx.fillStyle = PALETTE.steelDeep;
    ctx.fillRect(0, counterY, width, height - counterY);
    ctx.fillStyle = PALETTE.steelDark;
    ctx.fillRect(0, counterY + 7, width, height - counterY - 7);

    // Gleaming brushed metal top rim
    ctx.fillStyle = PALETTE.steelBright;
    ctx.fillRect(0, counterY, width, 2);
    ctx.fillStyle = PALETTE.steelLight;
    ctx.fillRect(0, counterY + 2, width, 3);
    ctx.fillStyle = PALETTE.steelMid;
    ctx.fillRect(0, counterY + 5, width, 2);

    // Warm tungsten reflections shimmering gently along counter top rim
    ctx.fillStyle = rgba(PALETTE.bulbGlow, 0.26);
    ctx.fillRect(28, counterY, width - 56, 2);

    // Zone Container Panels
    this.drawZoneFrame(ctx, zones.prepZone, '备料裹粉');
    this.drawZoneFrame(ctx, zones.fryerZone, '滚油炸锅');
    this.drawZoneFrame(ctx, zones.platingZone, '切配撒料台');
    this.drawZoneFrame(ctx, zones.sidesZone, '烤肠·冰饮');

    // Render each zone's interactive equipment
    this.drawPrepZone(ctx, zones, snapshot);
    this.drawFryerZone(ctx, layout, zones, snapshot);
    this.drawPlatingZone(ctx, layout, zones, snapshot);
    this.drawSidesZone(ctx, zones, snapshot);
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
    // Compact brushed title tab
    ctx.fillStyle = PALETTE.steelDeep;
    ctx.fillRect(rect.x + 2, rect.y + 1, rect.w - 4, 11);
    drawPixelText(ctx, title, rect.x + 6, rect.y + 3, {
      size: 8,
      color: PALETTE.steelBright,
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
      drawFlourBowl(ctx, fr.x + fr.w / 2, fr.y + 28, ratio, lowPulse);
      drawPixelText(ctx, `裹粉`, fr.x + fr.w / 2, fr.y + 46, {
        size: 8,
        color: PALETTE.uiMuted,
        align: 'center',
      });
      drawPixelText(
        ctx,
        lowFlour ? '点补粉!' : `${snapshot.flourStock}/${snapshot.maxFlourStock}`,
        fr.x + fr.w / 2,
        fr.y + 60,
        {
          size: 9,
          color: lowFlour ? PALETTE.zxYellow : PALETTE.zxWhite,
          align: 'center',
        },
      );
    } else {
      drawFlourBowl(ctx, fr.x + 22, fr.y + 20, ratio, lowPulse);
      drawPixelText(
        ctx,
        `裹粉 ${snapshot.flourStock}/${snapshot.maxFlourStock}`,
        fr.x + 42,
        fr.y + 7,
        {
          size: 9,
          color: lowFlour ? PALETTE.zxYellow : PALETTE.uiText,
        },
      );
      drawPixelText(ctx, lowFlour ? '★点此补粉!' : '点补满[F]', fr.x + 42, fr.y + 21, {
        size: 8,
        color: lowFlour ? PALETTE.zxRedLight : PALETTE.uiMuted,
      });
    }

    // Raw Fried Prep Trays
    const hasFreeFryer = snapshot.fryers.some((f) => f.unlocked && f.food === null);
    const hasFlour = snapshot.flourStock > 0;

    this.drawRawFoodButton(
      ctx,
      zones.rawCutletRect,
      'cutlet',
      hasFlour,
      hasFreeFryer,
      isPortrait && hasExtraFried,
    );
    if (hasExtraFried) {
      this.drawRawFoodButton(
        ctx,
        zones.rawDrumstickRect,
        'drumstick',
        hasFlour,
        hasFreeFryer,
        isPortrait,
      );
      this.drawRawFoodButton(
        ctx,
        zones.rawNuggetsRect,
        'nuggets',
        hasFlour,
        hasFreeFryer,
        isPortrait,
      );
    } else {
      const lr = zones.rawLockedRect;
      drawPixelBox(ctx, lr.x, lr.y, lr.w, lr.h, '#0E1429', '#273459');
      drawPixelText(ctx, '鸡腿/鸡块', lr.x + lr.w / 2, lr.y + (isPortrait ? 5 : 10), {
        size: 8,
        color: '#5A6C99',
        align: 'center',
      });
      drawPixelText(ctx, '商店解锁', lr.x + lr.w / 2, lr.y + (isPortrait ? 16 : 23), {
        size: 8,
        color: '#465680',
        align: 'center',
      });
    }
  }

  private drawRawFoodButton(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    food: 'cutlet' | 'drumstick' | 'nuggets',
    hasFlour: boolean,
    hasFreeFryer: boolean,
    compact: boolean,
  ): void {
    const def = FOODS[food];
    const canDrop = hasFlour && hasFreeFryer;
    const statusLabel = canDrop
      ? `下锅 [${def.hotkey}]`
      : !hasFlour
        ? '缺粉!先补粉'
        : '油锅已满';
    const statusColor = canDrop
      ? PALETTE.zxYellow
      : !hasFlour
        ? PALETTE.zxRedLight
        : '#7E8FB8';

    drawPixelBox(
      ctx,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      canDrop ? PALETTE.uiCard : '#11172B',
      canDrop ? PALETTE.zxYellowDark : !hasFlour ? '#6E2630' : '#2B3759',
      canDrop ? PALETTE.uiCardHover : undefined,
    );

    const iconX = rect.x + 17;
    const iconY = rect.y + Math.floor(rect.h / 2);
    drawFoodSprite(ctx, food, iconX, iconY, {
      quality: 'raw',
      scale: 1,
    });

    if (compact) {
      drawPixelText(ctx, def.shortName, rect.x + 32, rect.y + 4, {
        size: 8,
        color: canDrop ? PALETTE.uiText : PALETTE.uiMuted,
      });
      drawPixelText(ctx, statusLabel, rect.x + 32, rect.y + 15, {
        size: 7,
        color: statusColor,
      });
    } else {
      drawPixelText(ctx, def.shortName, rect.x + 34, rect.y + Math.floor(rect.h / 2) - 9, {
        size: 9,
        color: canDrop ? PALETTE.uiText : PALETTE.uiMuted,
      });
      drawPixelText(
        ctx,
        statusLabel,
        rect.x + 34,
        rect.y + Math.floor(rect.h / 2) + 3,
        {
          size: 8,
          color: statusColor,
        },
      );
    }
  }

  // --- ZONE 2: 滚油炸锅区 ---
  private drawFryerZone(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    zones: StallZoneBoxes,
    snapshot: HudSnapshot,
  ): void {
    const thermoLv = snapshot.upgrades.thermo_basket ?? 0;

    // Red Digital LED Temperature Readout (thermo_basket lv 1+)
    if (thermoLv >= 1) {
      const ledW = 50;
      const ledX = zones.fryerZone.x + zones.fryerZone.w - ledW - 4;
      const ledY = zones.fryerZone.y + 1;
      ctx.fillStyle = '#140808';
      ctx.fillRect(ledX, ledY, ledW, 11);
      ctx.fillStyle = '#591616';
      ctx.fillRect(ledX, ledY, ledW, 1);
      const temp = 180 + (Math.floor(this.time * 2) % 2);
      drawPixelText(ctx, `${temp}°C`, ledX + ledW / 2, ledY + 2, {
        size: 8,
        color: '#FF3838',
        shadow: '#4A0000',
        align: 'center',
      });
    }

    for (let i = 0; i < layout.fryerRects.length; i++) {
      const rect = layout.fryerRects[i];
      const slot = snapshot.fryers[i];
      if (!slot || !slot.unlocked) {
        this.drawLockedFryerSlot(ctx, rect, i);
      } else {
        this.drawActiveFryerSlot(ctx, rect, slot, i, thermoLv, snapshot.powerDim > 0);
      }
    }
  }

  private drawLockedFryerSlot(ctx: CanvasRenderingContext2D, rect: Rect, index: number): void {
    drawPixelBox(ctx, rect.x, rect.y, rect.w, rect.h, '#12182C', '#2A3657');
    // Subtle dashed inner outline
    ctx.fillStyle = '#2B3A61';
    for (let dx = rect.x + 6; dx < rect.x + rect.w - 6; dx += 6) {
      ctx.fillRect(dx, rect.y + 8, 3, 1);
      ctx.fillRect(dx, rect.y + rect.h - 9, 3, 1);
    }
    drawPixelText(ctx, `${index + 1}号锅`, rect.x + rect.w / 2, rect.y + Math.floor(rect.h * 0.36), {
      size: 9,
      color: '#5A6C99',
      align: 'center',
    });
    drawPixelText(ctx, '商店解锁', rect.x + rect.w / 2, rect.y + Math.floor(rect.h * 0.54), {
      size: 8,
      color: '#465680',
      align: 'center',
    });
  }

  private drawActiveFryerSlot(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    slot: FryerSlot,
    index: number,
    thermoLv: number,
    powerDim: boolean,
  ): void {
    const isPerfect = slot.food !== null && slot.quality === 'perfect';
    const isGood = slot.food !== null && slot.quality === 'good';
    const isBurnt = slot.food !== null && slot.quality === 'burnt';
    const isOver = slot.food !== null && slot.quality === 'overcooked';
    const pulse = Math.floor(this.time * 10) % 2 === 0;

    const frameBorder = isPerfect
      ? pulse
        ? PALETTE.zxWhite
        : PALETTE.zxYellow
      : isBurnt
        ? pulse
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
      PALETTE.uiPanel,
      frameBorder,
      thermoLv >= 1 ? PALETTE.zxYellowLight : PALETTE.steelMid,
    );

    // Top status header
    const fryerKeys = ['A', 'S', 'D'] as const;
    const fKey = fryerKeys[index] ?? String(index + 1);
    const statusText = !slot.food
      ? `空锅[${fKey}]`
      : isPerfect
        ? '★金脆!'
        : isGood
          ? '可起锅'
          : isBurnt
            ? '糊了!'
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
            ? PALETTE.zxRedLight
            : isOver
              ? PALETTE.patienceAmber
              : PALETTE.neonCyan;

    drawPixelText(ctx, statusText, rect.x + rect.w / 2, rect.y + 4, {
      size: 8,
      color: statusCol,
      align: 'center',
    });

    // Golden Crisp Timing Bar (crystal-clear sweet spot zone + moving indicator!)
    const barX = rect.x + 4;
    const barY = rect.y + 16;
    const barW = rect.w - 8;
    const barH = 11;
    this.drawCrispTimingBar(ctx, barX, barY, barW, barH, slot, thermoLv);

    // Sizzling Stainless Oil Vat
    const vatX = rect.x + 4;
    const vatY = barY + barH + 5;
    const vatW = rect.w - 8;
    const vatH = rect.h - (vatY - rect.y) - 18;

    // Warm oil glow aura under power dim!
    if (powerDim) {
      ctx.fillStyle = rgba(PALETTE.oilBright, 0.16);
      ctx.fillRect(vatX - 2, vatY - 2, vatW + 4, vatH + 4);
    }

    // Wire basket handle & gleaming gold rim when thermo_basket >= 1
    const basketRim = thermoLv >= 1 ? PALETTE.zxYellow : PALETTE.steelBright;
    drawPixelBox(ctx, vatX, vatY, vatW, vatH, PALETTE.oilDeep, basketRim, PALETTE.oilMid);

    // Bubbling golden oil surface
    const oilCol = isBurnt ? '#5E2E14' : slot.food ? PALETTE.oilBright : PALETTE.oilMid;
    ctx.fillStyle = oilCol;
    ctx.fillRect(vatX + 2, vatY + 2, vatW - 4, vatH - 4);
    ctx.fillStyle = PALETTE.oilMid;
    ctx.fillRect(vatX + 2, vatY + vatH - 8, vatW - 4, 6);

    // Animated sizzling bubbles
    const bubbleCount = slot.food ? 7 : 3;
    for (let b = 0; b < bubbleCount; b++) {
      const seed = b * 17 + index * 31;
      const bx = vatX + 4 + ((seed * 13 + Math.floor(this.time * (slot.food ? 16 : 6))) % Math.max(4, vatW - 10));
      const by = vatY + 4 + ((seed * 7 + Math.floor(this.time * (slot.food ? 22 : 9) + b * 5)) % Math.max(4, vatH - 10));
      ctx.fillStyle = b % 2 === 0 ? PALETTE.oilHighlight : PALETTE.zxWhite;
      ctx.fillRect(bx, by, slot.food && b % 3 === 0 ? 3 : 2, 2);
    }

    // Glowing red power LED indicator on fryer rim
    ctx.fillStyle = slot.food ? '#FF3838' : '#731818';
    ctx.fillRect(vatX + vatW - 5, vatY + 2, 3, 2);

    // Frying Food Pixel Sprite inside oil vat!
    if (slot.food) {
      const bounce = slot.dropAnim > 0 ? Math.round(Math.sin(slot.dropAnim * Math.PI * 3) * 4) : 0;
      const sizzleJitter = Math.round(Math.sin(this.time * 24 + index) * 1);
      const foodScale = vatW >= 78 ? 2 : 1;
      drawFoodSprite(
        ctx,
        slot.food,
        vatX + vatW / 2 + sizzleJitter,
        vatY + vatH / 2 + bounce,
        {
          quality: slot.quality,
          scale: foodScale,
          sparkleTime: isPerfect ? this.time : 0,
        },
      );
    } else {
      // Subtle wire mesh grid lines when vat is empty
      ctx.fillStyle = rgba(PALETTE.oilShadow, 0.35);
      for (let gx = vatX + 8; gx < vatX + vatW - 4; gx += 8) {
        ctx.fillRect(gx, vatY + 3, 1, vatH - 6);
      }
    }

    // Bottom action prompt pill
    const footerY = rect.y + rect.h - 15;
    if (isPerfect) {
      ctx.fillStyle = pulse ? PALETTE.zxYellow : PALETTE.neonGold;
      ctx.fillRect(rect.x + 3, footerY, rect.w - 6, 12);
      drawPixelText(ctx, `★起锅[${fKey}]`, rect.x + rect.w / 2, footerY + 2, {
        size: 8,
        color: '#1A0D02',
        shadow: false,
        align: 'center',
      });
    } else if (isBurnt) {
      ctx.fillStyle = pulse ? PALETTE.zxRed : PALETTE.zxRedDark;
      ctx.fillRect(rect.x + 3, footerY, rect.w - 6, 12);
      drawPixelText(ctx, `丢弃[${fKey}]`, rect.x + rect.w / 2, footerY + 2, {
        size: 8,
        color: PALETTE.zxWhite,
        align: 'center',
      });
    } else if (isGood || isOver) {
      ctx.fillStyle = isGood ? '#1F5C36' : '#6B3314';
      ctx.fillRect(rect.x + 3, footerY, rect.w - 6, 12);
      drawPixelText(ctx, `起锅[${fKey}]`, rect.x + rect.w / 2, footerY + 2, {
        size: 8,
        color: PALETTE.zxWhite,
        align: 'center',
      });
    } else {
      drawPixelText(ctx, slot.food ? '热炸中…' : '待下锅', rect.x + rect.w / 2, footerY + 2, {
        size: 8,
        color: PALETTE.uiMuted,
        align: 'center',
      });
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
  ): void {
    // Background track
    ctx.fillStyle = PALETTE.uiShadow;
    ctx.fillRect(x, y, w, h);

    // Sweet-spot intervals reflect thermo_basket upgrade widening
    const bonus = thermoLv * 0.045;
    const goodStart = Math.max(0.42, 0.55 - bonus);
    const goodEnd = Math.min(0.92, 0.84 + bonus * 0.6);
    const perfStart = Math.max(goodStart + 0.03, 0.64 - bonus * 0.6);
    const perfEnd = Math.min(goodEnd - 0.02, 0.77 + bonus * 0.5);

    const innerW = w - 2;
    const ix = x + 1;
    const iy = y + 2;
    const ih = h - 4;

    // Raw pale zone
    ctx.fillStyle = '#2A385C';
    ctx.fillRect(ix, iy, innerW, ih);

    // Good crisp zone (warm amber)
    const gx1 = Math.floor(innerW * goodStart);
    const gx2 = Math.floor(innerW * goodEnd);
    ctx.fillStyle = '#C97B14';
    ctx.fillRect(ix + gx1, iy, Math.max(2, gx2 - gx1), ih);

    // Perfect golden sweet spot (radiant gold!)
    const px1 = Math.floor(innerW * perfStart);
    const px2 = Math.floor(innerW * perfEnd);
    ctx.fillStyle = PALETTE.zxYellow;
    ctx.fillRect(ix + px1, iy - 1, Math.max(2, px2 - px1), ih + 2);

    // Burn danger zone at right end
    const bx1 = Math.floor(innerW * 0.92);
    ctx.fillStyle = PALETTE.zxRed;
    ctx.fillRect(ix + bx1, iy, Math.max(2, innerW - bx1), ih);

    // Moving cooking progress needle!
    if (slot.food) {
      const clamped = Math.max(0, Math.min(1, slot.progress));
      const nx = ix + Math.floor(clamped * (innerW - 2));
      ctx.fillStyle = PALETTE.zxWhite;
      ctx.fillRect(nx, y, 2, h);
      // Small bright arrow cap above needle when in golden/perfect zone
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
    const isPortrait = layout.orientation === 'portrait';

    // Sleek overhead stainless shaker rail when auto_seasoner >= 1!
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
      drawPixelText(
        ctx,
        autoLv >= 2 ? '✦旋风自动撒粉' : '✦增香撒料架',
        zones.platingZone.x + zones.platingZone.w - 6,
        zones.platingZone.y + 3,
        {
          size: 7,
          color: autoLv >= 2 ? PALETTE.neonCyan : PALETTE.zxYellow,
          align: 'right',
        },
      );
    }

    // 4 Plating Slots
    for (let i = 0; i < layout.platingRects.length; i++) {
      const rect = layout.platingRects[i];
      const item = snapshot.plating[i] ?? null;
      const isSelected = item !== null && snapshot.selectedPlatingIndex === i;
      const isMatched = item !== null && doesPlatedMatchAnyCustomer(item, snapshot);

      const borderCol = isSelected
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
        item ? (isSelected ? '#243463' : PALETTE.uiCard) : '#10162B',
        borderCol,
        isSelected ? PALETTE.zxYellowLight : undefined,
      );

      if (!item) {
        drawPixelText(ctx, `空位 ${i + 1}`, rect.x + rect.w / 2, rect.y + rect.h / 2 - 4, {
          size: 8,
          color: '#3F4F78',
          align: 'center',
        });
        continue;
      }

      const popOffset = item.popAnim > 0 ? -Math.round(Math.sin(item.popAnim * Math.PI) * 4) : 0;

      if (isPortrait) {
        // Portrait 84x68 spacious vertical card
        drawFoodSprite(ctx, item.food, rect.x + rect.w / 2, rect.y + 28 + popOffset, {
          quality: item.quality,
          seasoning: item.seasoning,
          scale: 2,
          sparkleTime: item.quality === 'perfect' ? this.time : 0,
        });

        // Quality badge top-left
        const qLabel = item.quality === 'perfect' ? '★金脆' : item.quality === 'good' ? '酥脆' : '微焦';
        const qColor =
          item.quality === 'perfect'
            ? PALETTE.zxYellow
            : item.quality === 'good'
              ? PALETTE.neonGreen
              : PALETTE.patienceAmber;
        drawPixelText(ctx, qLabel, rect.x + 4, rect.y + 4, { size: 7, color: qColor });

        // Seasoning / burger chip at bottom
        if (item.food === 'burger') {
          drawPixelText(ctx, '鸡腿堡', rect.x + rect.w / 2, rect.y + rect.h - 14, {
            size: 8,
            color: PALETTE.bunLight,
            align: 'center',
          });
        } else if (item.seasoning) {
          const sDef = SEASONINGS[item.seasoning];
          drawPixelBox(ctx, rect.x + 8, rect.y + rect.h - 16, rect.w - 16, 13, sDef.accent, sDef.color);
          drawPixelText(ctx, sDef.shortName, rect.x + rect.w / 2, rect.y + rect.h - 14, {
            size: 8,
            color: PALETTE.zxWhite,
            align: 'center',
          });
        } else {
          drawPixelText(ctx, '待撒料', rect.x + rect.w / 2, rect.y + rect.h - 14, {
            size: 8,
            color: PALETTE.uiMuted,
            align: 'center',
          });
        }
      } else {
        // Landscape 88x38 crisp horizontal card
        drawFoodSprite(ctx, item.food, rect.x + 17, rect.y + 19 + popOffset, {
          quality: item.quality,
          seasoning: item.seasoning,
          scale: 1,
          sparkleTime: item.quality === 'perfect' ? this.time : 0,
        });

        const qLabel =
          item.quality === 'perfect' ? '★金脆' : item.quality === 'good' ? '酥脆' : '微焦';
        const qColor =
          item.quality === 'perfect'
            ? PALETTE.zxYellow
            : item.quality === 'good'
              ? PALETTE.neonGreen
              : PALETTE.patienceAmber;
        drawPixelText(ctx, qLabel, rect.x + 31, rect.y + 5, { size: 8, color: qColor });

        if (item.food === 'burger') {
          drawPixelText(ctx, '鸡腿堡', rect.x + 31, rect.y + 22, {
            size: 8,
            color: PALETTE.bunLight,
          });
        } else if (item.seasoning) {
          const sDef = SEASONINGS[item.seasoning];
          drawPixelBox(ctx, rect.x + 31, rect.y + 22, 42, 13, sDef.accent, sDef.color);
          drawPixelText(ctx, sDef.shortName, rect.x + 52, rect.y + 24, {
            size: 8,
            color: PALETTE.zxWhite,
            align: 'center',
          });
        } else {
          drawPixelText(ctx, '待撒粉', rect.x + 31, rect.y + 22, {
            size: 8,
            color: PALETTE.uiMuted,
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

      // Colored spice cap stripe at top
      ctx.fillStyle = def.color;
      ctx.fillRect(sr.x + 3, sr.y + 2, sr.w - 6, 3);

      drawPixelText(ctx, def.shortName, sr.x + sr.w / 2, sr.y + (isPortrait ? 10 : 7), {
        size: isPortrait ? 10 : 8,
        color: PALETTE.zxWhite,
        align: 'center',
      });
      drawPixelText(ctx, `[${def.hotkey}]`, sr.x + sr.w / 2, sr.y + (isPortrait ? 25 : 17), {
        size: 8,
        color: highlight ? PALETTE.zxYellowLight : PALETTE.zxCream,
        align: 'center',
      });
    }

    // Burger Press Station Button
    const br = zones.burgerRect;
    if (hasBurger) {
      const sel = snapshot.plating[snapshot.selectedPlatingIndex];
      const canPress =
        sel !== undefined && (sel.food === 'cutlet' || sel.food === 'drumstick');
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
      drawPixelText(
        ctx,
        canPress ? '★ 现压鸡腿堡 [B]' : '夹鸡腿堡 [B] (需选中炸鸡)',
        br.x + 36 + (br.w - 40) / 2,
        br.y + br.h / 2 - 4,
        {
          size: isPortrait ? 9 : 8,
          color: canPress ? PALETTE.zxYellow : PALETTE.uiMuted,
          align: 'center',
        },
      );
    } else {
      drawPixelBox(ctx, br.x, br.y, br.w, br.h, '#0E1429', '#253257');
      drawPixelText(ctx, '现烤鸡腿堡压板 (商店解锁)', br.x + br.w / 2, br.y + br.h / 2 - 4, {
        size: 8,
        color: '#50618A',
        align: 'center',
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

      // Warm glass box interior + rotating chrome rollers
      ctx.fillStyle = rgba(PALETTE.neonGold, 0.14);
      ctx.fillRect(sr.x + 3, sr.y + 12, sr.w - 6, sr.h - 24);
      const rollerShift = Math.floor(this.time * 12) % 4;
      ctx.fillStyle = PALETTE.steelMid;
      ctx.fillRect(sr.x + 4, sr.y + sr.h - 19, sr.w - 8, 2);
      ctx.fillStyle = PALETTE.steelBright;
      ctx.fillRect(sr.x + 4 + rollerShift, sr.y + sr.h - 19, 6, 1);

      // Title + hotkey + ready count
      drawPixelText(ctx, isPortrait ? '烤肠' : '烤肠 [R]', sr.x + 5, sr.y + 3, {
        size: 8,
        color: PALETTE.zxCream,
      });
      drawPixelText(ctx, `x${ready}`, sr.x + sr.w - 5, sr.y + 3, {
        size: 9,
        color: ready > 0 ? PALETTE.zxYellow : PALETTE.uiMuted,
        align: 'right',
      });

      // Render sizzling sausages visually!
      const drawCount = Math.min(isPortrait ? 2 : 3, ready);
      for (let sIdx = 0; sIdx < drawCount; sIdx++) {
        const sx = sr.x + Math.floor(((sIdx + 0.5) / Math.max(1, drawCount)) * (sr.w - 10) + 5);
        const sy = sr.y + Math.floor(sr.h * 0.52) + Math.round(Math.sin(this.time * 6 + sIdx) * 1);
        drawFoodSprite(ctx, 'sausage', sx, sy, { scale: 1 });
      }
      if (ready === 0) {
        drawPixelText(ctx, '烤制中', sr.x + sr.w / 2, sr.y + Math.floor(sr.h * 0.45), {
          size: 8,
          color: '#B87A6A',
          align: 'center',
        });
      }

      // Cook progress bar along bottom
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
      drawPixelText(ctx, '烤肠滚轮', sr.x + sr.w / 2, sr.y + Math.floor(sr.h * 0.34), {
        size: 8,
        color: '#50618A',
        align: 'center',
      });
      drawPixelText(ctx, '商店解锁', sr.x + sr.w / 2, sr.y + Math.floor(sr.h * 0.56), {
        size: 8,
        color: '#3F4E73',
        align: 'center',
      });
    }

    // Dual Frosted Cold Drink Tanks (`plum_juice` & `lemon_tea`)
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
      drawPixelText(ctx, isPlum ? '酸梅' : '柠茶', rect.x + rect.w / 2, rect.y + Math.floor(rect.h * 0.36), {
        size: 8,
        color: '#50618A',
        align: 'center',
      });
      drawPixelText(ctx, '解锁', rect.x + rect.w / 2, rect.y + Math.floor(rect.h * 0.56), {
        size: 8,
        color: '#3F4E73',
        align: 'center',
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

    // Tank label at top
    drawPixelText(ctx, isPlum ? '酸梅' : '柠茶', rect.x + rect.w / 2, rect.y + 3, {
      size: 8,
      color: PALETTE.zxWhite,
      align: 'center',
    });

    // Frosted glass liquid body
    const tankX = rect.x + 4;
    const tankY = rect.y + 14;
    const tankW = rect.w - 8;
    const tankH = rect.h - (isPortrait ? 31 : 34);

    ctx.fillStyle = liquidDark;
    ctx.fillRect(tankX, tankY, tankW, tankH);
    ctx.fillStyle = liquidMid;
    ctx.fillRect(tankX + 1, tankY + 3, tankW - 2, tankH - 5);
    ctx.fillStyle = liquidTop;
    ctx.fillRect(tankX + 1, tankY + 2, tankW - 2, 3);

    // Floating bobbing ice cubes!
    for (let ic = 0; ic < 3; ic++) {
      const ix = tankX + 4 + ic * Math.floor((tankW - 10) / 2);
      const iy = tankY + 5 + Math.round(Math.sin(this.time * 3.5 + ic * 2.1) * 2);
      ctx.fillStyle = PALETTE.iceLight;
      ctx.fillRect(ix, iy, 5, 4);
      ctx.fillStyle = PALETTE.iceMid;
      ctx.fillRect(ix + 1, iy + 2, 4, 2);
    }

    // Mini frosted drink icon overlay
    drawFoodSprite(ctx, kind, rect.x + rect.w / 2, tankY + Math.floor(tankH * 0.62), { scale: 1 });

    // Pouring fill gauge OR ready badge
    const footY = rect.y + rect.h - 16;
    if (slot.pouring) {
      ctx.fillStyle = PALETTE.uiShadow;
      ctx.fillRect(rect.x + 4, footY + 2, rect.w - 8, 6);
      ctx.fillStyle = PALETTE.neonCyan;
      ctx.fillRect(
        rect.x + 4,
        footY + 2,
        Math.round((rect.w - 8) * Math.max(0, Math.min(1, slot.fillProgress))),
        6,
      );
      drawPixelText(ctx, '打饮…', rect.x + rect.w / 2, footY + 9, {
        size: 7,
        color: PALETTE.neonCyan,
        align: 'center',
      });
    } else {
      drawPixelText(
        ctx,
        slot.readyCount > 0 ? `x${slot.readyCount} [${def.hotkey}]` : `点打[${def.hotkey}]`,
        rect.x + rect.w / 2,
        footY + 4,
        {
          size: 8,
          color: slot.readyCount > 0 ? PALETTE.zxYellow : PALETTE.iceLight,
          align: 'center',
        },
      );
    }
  }

  // ==========================================================================
  // 7. PIGEON THIEF TARGET OVERLAY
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

      // High-visibility pulsing target frame matching hitbox
      const rx = center.x - 28;
      const ry = center.y - 24;
      const rw = 56;
      const rh = 48;

      ctx.fillStyle = rgba(PALETTE.zxRed, 0.22 + pulse * 0.14);
      ctx.fillRect(rx, ry, rw, rh);

      // Corner targeting brackets
      ctx.fillStyle = ringCol;
      ctx.fillRect(rx, ry, 10, 2);
      ctx.fillRect(rx, ry, 2, 10);
      ctx.fillRect(rx + rw - 10, ry, 10, 2);
      ctx.fillRect(rx + rw - 2, ry, 2, 10);
      ctx.fillRect(rx, ry + rh - 2, 10, 2);
      ctx.fillRect(rx, ry + rh - 10, 2, 10);
      ctx.fillRect(rx + rw - 10, ry + rh - 2, 10, 2);
      ctx.fillRect(rx + rw - 2, ry + rh - 10, 2, 10);

      // Danger steal progress bar under pigeon
      if (p.phase === 'stealing' && p.maxStealTime > 0) {
        const frac = Math.max(0, Math.min(1, p.timer / p.maxStealTime));
        ctx.fillStyle = PALETTE.uiShadow;
        ctx.fillRect(rx + 4, ry + rh - 6, rw - 8, 4);
        ctx.fillStyle = PALETTE.zxRedLight;
        ctx.fillRect(rx + 4, ry + rh - 6, Math.round((rw - 8) * frac), 4);
      }

      // Bold clickable CTA tag
      const tagW = 86;
      const tagX = Math.max(4, Math.min(layout.width - tagW - 4, center.x - tagW / 2));
      const tagY = Math.max(38, ry - 16);
      drawPixelBox(ctx, tagX, tagY, tagW, 14, PALETTE.zxRed, PALETTE.zxYellow);
      drawPixelText(ctx, '点我轰走! +¥15', tagX + tagW / 2, tagY + 3, {
        size: 8,
        color: PALETTE.zxYellow,
        align: 'center',
      });
    }

    drawPigeonSprite(ctx, center.x, center.y, p.phase, this.time, 2);
  }

  // ==========================================================================
  // 8. PARTICLES, SERVE ARCS, FLOATING TEXT, BANNERS & TOP HUD
  // ==========================================================================

  private drawServeArcs(ctx: CanvasRenderingContext2D): void {
    for (const arc of this.serveArcs) {
      const t = Math.max(0, Math.min(1, arc.progress));
      const x = arc.startX + (arc.endX - arc.startX) * t;
      const linearY = arc.startY + (arc.endY - arc.startY) * t;
      const lift = Math.sin(t * Math.PI) * 52;
      drawDeliveryBag(ctx, x, linearY - lift, 1);
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      const ix = Math.floor(p.x);
      const iy = Math.floor(p.y);

      if (p.kind === 'ring') {
        const radius = Math.floor(6 + (1 - alpha) * 20);
        ctx.strokeStyle = rgba(p.color, alpha);
        ctx.lineWidth = 1;
        ctx.strokeRect(ix - radius, iy - radius, radius * 2, radius * 2);
        continue;
      }

      if (p.kind === 'star') {
        ctx.fillStyle = rgba(p.color, alpha);
        ctx.fillRect(ix - p.size, iy, p.size * 2 + 1, 1);
        ctx.fillRect(ix, iy - p.size, 1, p.size * 2 + 1);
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

  private drawFloatingTexts(ctx: CanvasRenderingContext2D): void {
    for (const ft of this.floatingTexts) {
      const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.6);
      ctx.save();
      ctx.globalAlpha = alpha;
      drawPixelText(ctx, ft.text, ft.x, ft.y, {
        size: ft.big ? 12 : 9,
        color: ft.color,
        shadow: PALETTE.uiShadow,
        align: 'center',
        outline: true,
      });
      ctx.restore();
    }
  }

  private drawTutorialRibbon(ctx: CanvasRenderingContext2D, bar: Rect, hint: string): void {
    drawPixelBox(
      ctx,
      bar.x,
      bar.y,
      bar.w,
      bar.h,
      rgba('#141A33', 0.92),
      PALETTE.zxYellow,
    );
    drawPixelText(ctx, `💡 ${hint}`, bar.x + bar.w / 2, bar.y + 3, {
      size: 8,
      color: PALETTE.zxYellowLight,
      align: 'center',
    });
  }

  private drawEventBanner(
    ctx: CanvasRenderingContext2D,
    layout: StallLayout,
    snapshot: HudSnapshot,
  ): void {
    const ev = snapshot.activeEvent;
    if (!ev) return;

    const bw = layout.orientation === 'landscape' ? 320 : 288;
    const bh = 30;
    const bx = Math.floor((layout.width - bw) / 2);
    const by = layout.orientation === 'landscape' ? 78 : 96;
    const pulse = Math.floor(this.time * 8) % 2 === 0;

    drawPixelBox(
      ctx,
      bx,
      by,
      bw,
      bh,
      rgba('#260D1E', 0.94),
      pulse ? PALETTE.zxYellow : PALETTE.neonPink,
      PALETTE.zxRedLight,
    );
    drawPixelText(ctx, `⚡ 突发事件 · ${ev.name} ⚡`, bx + bw / 2, by + 4, {
      size: 10,
      color: PALETTE.zxYellow,
      align: 'center',
      outline: true,
    });
    drawPixelText(ctx, ev.subtitle, bx + bw / 2, by + 17, {
      size: 8,
      color: PALETTE.zxWhite,
      align: 'center',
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

    // Dark translucent pixel HUD strip
    ctx.fillStyle = rgba(PALETTE.uiBg, 0.93);
    ctx.fillRect(bar.x, bar.y, bar.w, bar.h);
    ctx.fillStyle = PALETTE.uiBorder;
    ctx.fillRect(bar.x, bar.y + bar.h - 1, bar.w, 1);

    const dayLabel =
      snapshot.mode === 'endless' ? `无尽D${snapshot.day}` : `第${snapshot.day}夜`;
    const timeFrac =
      snapshot.shiftDuration > 0
        ? Math.max(0, Math.min(1, snapshot.timeRemaining / snapshot.shiftDuration))
        : 0;
    const lowTime = snapshot.timeRemaining <= 15;

    if (!isPortrait) {
      // LANDSCAPE 640x26 single sleek row
      drawPixelBox(ctx, 5, 3, 46, 20, PALETTE.zxRed, PALETTE.zxYellow);
      drawPixelText(ctx, dayLabel, 28, 8, { size: 9, color: PALETTE.zxYellow, align: 'center' });

      // Countdown Timer Bar + Clock
      const tx = 56;
      const tw = 84;
      ctx.fillStyle = PALETTE.uiPanel;
      ctx.fillRect(tx, 5, tw, 16);
      ctx.fillStyle = lowTime ? PALETTE.zxRed : PALETTE.neonCyanDim;
      ctx.fillRect(tx + 1, 6, Math.round((tw - 2) * timeFrac), 14);
      drawPixelText(ctx, formatClock(snapshot.timeRemaining), tx + tw / 2, 8, {
        size: 10,
        color: lowTime && Math.floor(this.time * 6) % 2 === 0 ? PALETTE.zxYellow : PALETTE.zxWhite,
        align: 'center',
      });

      // Reputation ★
      drawHudIcon(ctx, 'star', 153, 13, PALETTE.zxYellow, 1);
      drawPixelText(ctx, `${snapshot.reputation}`, 161, 8, {
        size: 10,
        color: PALETTE.zxYellowLight,
      });

      // Center Coin Counter (¥)
      drawPixelBox(ctx, 204, 3, 102, 20, PALETTE.uiPanel, PALETTE.zxYellowDark);
      drawHudIcon(ctx, 'coin', 216, 13, PALETTE.zxYellow, 1);
      drawPixelText(ctx, `¥${snapshot.money}`, 225, 8, {
        size: 11,
        color: PALETTE.zxYellow,
      });
      if (snapshot.shiftEarnings > 0) {
        drawPixelText(ctx, `+${snapshot.shiftEarnings}`, 301, 9, {
          size: 8,
          color: PALETTE.neonGreen,
          align: 'right',
        });
      }

      // Combo / Fever Badge
      this.drawComboPill(ctx, 314, 3, 138, 20, snapshot);

      // Active event compact timer chip (when event active & banner faded)
      if (snapshot.activeEvent && snapshot.activeEvent.bannerTimer <= 0) {
        drawPixelBox(ctx, 458, 3, 86, 20, '#361229', PALETTE.neonPink);
        drawPixelText(
          ctx,
          `${snapshot.activeEvent.name.slice(0, 4)} ${Math.ceil(snapshot.activeEvent.remaining)}s`,
          501,
          8,
          { size: 8, color: PALETTE.zxYellow, align: 'center' },
        );
      }
    } else {
      // PORTRAIT 360x38 clean two-row HUD
      drawPixelBox(ctx, 5, 3, 44, 15, PALETTE.zxRed, PALETTE.zxYellow);
      drawPixelText(ctx, dayLabel, 27, 6, { size: 8, color: PALETTE.zxYellow, align: 'center' });

      // Timer
      const tx = 53;
      const tw = 90;
      ctx.fillStyle = PALETTE.uiPanel;
      ctx.fillRect(tx, 3, tw, 15);
      ctx.fillStyle = lowTime ? PALETTE.zxRed : PALETTE.neonCyanDim;
      ctx.fillRect(tx + 1, 4, Math.round((tw - 2) * timeFrac), 13);
      drawPixelText(ctx, formatClock(snapshot.timeRemaining), tx + tw / 2, 6, {
        size: 9,
        color: PALETTE.zxWhite,
        align: 'center',
      });

      // Coins
      drawPixelBox(ctx, 148, 3, 112, 15, PALETTE.uiPanel, PALETTE.zxYellowDark);
      drawHudIcon(ctx, 'coin', 158, 10, PALETTE.zxYellow, 1);
      drawPixelText(ctx, `¥${snapshot.money}`, 166, 6, { size: 9, color: PALETTE.zxYellow });
      if (snapshot.shiftEarnings > 0) {
        drawPixelText(ctx, `+${snapshot.shiftEarnings}`, 256, 6, {
          size: 8,
          color: PALETTE.neonGreen,
          align: 'right',
        });
      }

      // Row 2: Reputation + Combo/Fever
      drawHudIcon(ctx, 'star', 13, 28, PALETTE.zxYellow, 1);
      drawPixelText(ctx, `口碑 ${snapshot.reputation}`, 21, 24, {
        size: 8,
        color: PALETTE.zxYellowLight,
      });
      this.drawComboPill(ctx, 84, 20, 176, 15, snapshot);
    }

    // 3 Crisp Right-side Pixel Icon Buttons
    this.drawHudButton(ctx, zones.hudMute, 'sound', this.hoverHitboxId === 'hud_mute');
    this.drawHudButton(ctx, zones.hudSettings, 'settings', this.hoverHitboxId === 'hud_settings');
    this.drawHudButton(
      ctx,
      zones.hudPause,
      snapshot.phase === 'paused' ? 'play' : 'pause',
      this.hoverHitboxId === 'hud_pause',
    );
  }

  private drawComboPill(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    snapshot: HudSnapshot,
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
      drawHudIcon(ctx, 'flame', x + 12, y + h / 2, PALETTE.zxYellow, 1);
      drawPixelText(
        ctx,
        `FEVER x${Math.max(1, snapshot.combo)} ${Math.ceil(snapshot.feverTimer)}s`,
        x + 22,
        y + Math.floor((h - 9) / 2),
        { size: 9, color: PALETTE.zxYellow },
      );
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
      if (isHot) {
        drawHudIcon(ctx, 'flame', x + 12, y + h / 2, PALETTE.zxRedLight, 1);
      }
      drawPixelText(
        ctx,
        `x${snapshot.combo} 连击${isHot ? '!' : ''}`,
        x + (isHot ? 22 : w / 2),
        y + Math.floor((h - 9) / 2),
        {
          size: 9,
          color: isHot ? PALETTE.zxYellow : PALETTE.uiText,
          align: isHot ? 'left' : 'center',
        },
      );
      return;
    }

    drawPixelBox(ctx, x, y, w, h, '#10172E', '#253359');
    drawPixelText(ctx, `已出餐 ${snapshot.serveCount} 单`, x + w / 2, y + Math.floor((h - 8) / 2), {
      size: 8,
      color: PALETTE.uiMuted,
      align: 'center',
    });
  }

  private drawHudButton(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    icon: 'sound' | 'settings' | 'pause' | 'play',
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
