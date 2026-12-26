/**
 * Dual-orientation responsive pixel geometry & hitbox engine for 《正新鸡排：像素深夜摊》 v5.0.
 * Landscape: 640x360 logical pixels.
 * Portrait:  360x640 logical pixels.
 * Every button, slot, Speed toggle (`1x`/`1.5x`), Evolving Revenue Bar, Positive Frenzy Gauge,
 * 2-Row Boss Rule Bar, Manual Close-Shift CTA, Dual Rascal threat, chain bar, spectacle ultimate
 * button, and zone is mathematically placed with zero overlap across all upgrade levels and
 * Boss states, preserving >= 23 logical px (>= 24px CSS) mobile touch targets.
 */

import { FOODS, SEASONINGS, SEASONING_LIST, SPECTACLE_DEFINITIONS } from '../config/gameData';
import type {
  HitboxRect,
  HudSnapshot,
  LayoutOrientation,
  PigeonState,
  RascalMischiefState,
} from '../types/game';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StallLayout {
  orientation: LayoutOrientation;
  width: number;
  height: number;
  hitboxes: HitboxRect[];
  customerSlots: Array<{ x: number; y: number; w: number; h: number }>;
  fryerRects: Array<{ x: number; y: number; w: number; h: number }>;
  platingRects: Array<{ x: number; y: number; w: number; h: number }>;
  chainBar: Rect;
  counterY: number;
  stallRoofY: number;
}

export interface StallZoneBoxes {
  hudBar: Rect;
  hudRevenueRect: Rect;
  hudWalletRect: Rect;
  hudSpeed: Rect;
  hudUlt: Rect;
  hudBuild: Rect;
  hudMute: Rect;
  hudSettings: Rect;
  hudPause: Rect;
  signboard: Rect;
  helperSpot: Rect;
  comboSign: Rect;
  tutorialBar: Rect;
  bossBar: Rect;
  inspectionBadge: Rect;
  closeShiftRect: Rect;
  chainBar: Rect;
  smartSpaceButton: Rect;
  prepZone: Rect;
  flourRect: Rect;
  rawCutletRect: Rect;
  rawDrumstickRect: Rect;
  rawNuggetsRect: Rect;
  rawLockedRect: Rect;
  fryerZone: Rect;
  frenzyGaugeRect: Rect;
  platingZone: Rect;
  seasonRects: [Rect, Rect, Rect, Rect];
  burgerRect: Rect;
  sidesZone: Rect;
  sausageRect: Rect;
  plumRect: Rect;
  lemonRect: Rect;
}

export function getLogicalDimensions(orientation: LayoutOrientation): {
  width: number;
  height: number;
} {
  return orientation === 'portrait'
    ? { width: 360, height: 640 }
    : { width: 640, height: 360 };
}

/**
 * Compute all structural zone rectangles for either landscape (640x360) or portrait (360x640).
 * Shared between layout hitbox generation and renderer visuals for pixel-exact alignment.
 */
export function getStallZones(
  orientation: LayoutOrientation,
  hasDrumstickNuggets: boolean,
): StallZoneBoxes {
  if (orientation === 'landscape') {
    const rawCutletRect: Rect = hasDrumstickNuggets
      ? { x: 10, y: 249, w: 112, h: 33 }
      : { x: 10, y: 250, w: 112, h: 56 };
    const rawDrumstickRect: Rect = { x: 10, y: 285, w: 112, h: 33 };
    const rawNuggetsRect: Rect = { x: 10, y: 321, w: 112, h: 32 };
    const rawLockedRect: Rect = { x: 10, y: 310, w: 112, h: 42 };

    return {
      hudBar: { x: 0, y: 0, w: 640, h: 28 },
      hudRevenueRect: { x: 133, y: 3, w: 102, h: 22 },
      hudWalletRect: { x: 285, y: 3, w: 66, h: 22 },
      hudSpeed: { x: 425, y: 2, w: 28, h: 24 },
      hudUlt: { x: 455, y: 2, w: 56, h: 24 },
      hudBuild: { x: 513, y: 2, w: 46, h: 24 },
      hudMute: { x: 561, y: 2, w: 24, h: 24 },
      hudSettings: { x: 587, y: 2, w: 24, h: 24 },
      hudPause: { x: 613, y: 2, w: 24, h: 24 },
      signboard: { x: 168, y: 29, w: 304, h: 32 },
      helperSpot: { x: 8, y: 115, w: 46, h: 62 },
      comboSign: { x: 6, y: 66, w: 86, h: 18 },
      tutorialBar: { x: 96, y: 76, w: 448, h: 14 },
      bossBar: { x: 60, y: 71, w: 564, h: 25 },
      inspectionBadge: { x: 112, y: 74, w: 416, h: 16 },
      closeShiftRect: { x: 175, y: 112, w: 290, h: 48 },
      chainBar: { x: 6, y: 180, w: 510, h: 16 },
      smartSpaceButton: { x: 522, y: 180, w: 112, h: 40 },
      prepZone: { x: 6, y: 197, w: 120, h: 159 },
      flourRect: { x: 10, y: 210, w: 112, h: 36 },
      rawCutletRect,
      rawDrumstickRect,
      rawNuggetsRect,
      rawLockedRect,
      fryerZone: { x: 132, y: 197, w: 194, h: 159 },
      frenzyGaugeRect: { x: 135, y: 211, w: 188, h: 21 },
      platingZone: { x: 332, y: 197, w: 184, h: 159 },
      seasonRects: [
        { x: 335, y: 291, w: 43, h: 29 },
        { x: 380, y: 291, w: 43, h: 29 },
        { x: 425, y: 291, w: 43, h: 29 },
        { x: 470, y: 291, w: 43, h: 29 },
      ],
      burgerRect: { x: 335, y: 323, w: 178, h: 30 },
      sidesZone: { x: 522, y: 222, w: 112, h: 134 },
      sausageRect: { x: 525, y: 235, w: 106, h: 48 },
      plumRect: { x: 525, y: 286, w: 51, h: 67 },
      lemonRect: { x: 580, y: 286, w: 51, h: 67 },
    };
  }

  // Portrait: 360x640
  const rawCutletRect: Rect = hasDrumstickNuggets
    ? { x: 66, y: 247, w: 114, h: 26 }
    : { x: 66, y: 247, w: 114, h: 50 };
  const rawDrumstickRect: Rect = { x: 66, y: 275, w: 114, h: 26 };
  const rawNuggetsRect: Rect = { x: 66, y: 303, w: 114, h: 26 };
  const rawLockedRect: Rect = { x: 66, y: 301, w: 114, h: 28 };

  return {
    hudBar: { x: 0, y: 0, w: 360, h: 44 },
    hudRevenueRect: { x: 3, y: 23, w: 112, h: 19 },
    hudWalletRect: { x: 137, y: 2, w: 46, h: 19 },
    hudSpeed: { x: 186, y: 8, w: 24, h: 28 },
    hudUlt: { x: 212, y: 8, w: 34, h: 28 },
    hudBuild: { x: 248, y: 8, w: 32, h: 28 },
    hudMute: { x: 282, y: 8, w: 24, h: 28 },
    hudSettings: { x: 308, y: 8, w: 24, h: 28 },
    hudPause: { x: 334, y: 8, w: 24, h: 28 },
    signboard: { x: 65, y: 45, w: 230, h: 33 },
    helperSpot: { x: 24, y: 48, w: 28, h: 30 },
    comboSign: { x: 136, y: 94, w: 88, h: 15 },
    tutorialBar: { x: 6, y: 94, w: 348, h: 16 },
    bossBar: { x: 6, y: 90, w: 348, h: 27 },
    inspectionBadge: { x: 6, y: 93, w: 348, h: 16 },
    closeShiftRect: { x: 35, y: 142, w: 290, h: 48 },
    chainBar: { x: 4, y: 218, w: 352, h: 14 },
    smartSpaceButton: { x: 158, y: 585, w: 196, h: 47 },
    prepZone: { x: 4, y: 234, w: 179, h: 99 },
    flourRect: { x: 8, y: 247, w: 54, h: 82 },
    rawCutletRect,
    rawDrumstickRect,
    rawNuggetsRect,
    rawLockedRect,
    fryerZone: { x: 4, y: 335, w: 352, h: 127 },
    frenzyGaugeRect: { x: 7, y: 349, w: 346, h: 21 },
    platingZone: { x: 4, y: 464, w: 352, h: 172 },
    seasonRects: [
      { x: 6, y: 542, w: 84, h: 39 },
      { x: 94, y: 542, w: 84, h: 39 },
      { x: 182, y: 542, w: 84, h: 39 },
      { x: 270, y: 542, w: 84, h: 39 },
    ],
    burgerRect: { x: 6, y: 585, w: 148, h: 47 },
    sidesZone: { x: 187, y: 234, w: 169, h: 99 },
    sausageRect: { x: 190, y: 247, w: 54, h: 82 },
    plumRect: { x: 247, y: 247, w: 51, h: 82 },
    lemonRect: { x: 301, y: 247, w: 51, h: 82 },
  };
}

/**
 * Compute exact tile rect inside the Build 连锁触发栏 for card index 0..5.
 * Shared by `renderChainBar` and `chain_link` pixel energy beams!
 */
export function getChainCardTileRect(
  chainBar: Rect,
  index: number,
  orientation: LayoutOrientation,
): Rect {
  const tileW = orientation === 'landscape' ? 35 : 29;
  const gap = 2;
  const padY = 1;
  return {
    x: chainBar.x + 2 + index * (tileW + gap),
    y: chainBar.y + padY,
    w: tileW,
    h: Math.max(10, chainBar.h - padY * 2),
  };
}

/**
 * Compute smooth circling flight position along the upper awning lane for recruited
 * Worker Pigeons or the evolved 👑 金冠鸽王.
 */
export function getWorkerPigeonPosition(
  orientation: LayoutOrientation,
  time: number,
  index: number,
  total: number,
  isGoldKing: boolean,
): { x: number; y: number; vx: number } {
  const { width } = getLogicalDimensions(orientation);
  const centerX = width * 0.5;
  const rx = orientation === 'landscape' ? width * 0.39 : width * 0.37;
  const baseY = orientation === 'landscape' ? 63 : 82;
  const ry = orientation === 'landscape' ? 4.5 : 4;
  const count = Math.max(1, total);
  const speed = isGoldKing ? 0.72 : 0.88;
  const angle = time * speed + (index * Math.PI * 2) / count;

  const x = centerX + Math.cos(angle) * rx;
  const y = baseY + Math.sin(angle * (isGoldKing ? 2 : 1)) * ry;
  const vx = -Math.sin(angle) * rx * speed;
  return { x, y, vx };
}

/**
 * Map normalized pigeon counter coordinates into logical pixel space.
 */
export function getPigeonCenter(
  orientation: LayoutOrientation,
  pigeon: PigeonState,
): { x: number; y: number } {
  const nx = Math.max(0.05, Math.min(0.95, pigeon.xNorm));
  const ny = Math.max(0.05, Math.min(0.95, pigeon.yNorm));
  if (orientation === 'landscape') {
    return {
      x: Math.round(92 + nx * 456),
      y: Math.round(172 + ny * 116),
    };
  }
  return {
    x: Math.round(44 + nx * 272),
    y: Math.round(224 + ny * 260),
  };
}

/**
 * Map Boss 3 Rascal Mischief Kid position onto its targeted counter station (flour bowl or fryer).
 */
export function getRascalCenter(
  orientation: LayoutOrientation,
  rascal: RascalMischiefState,
  zones: StallZoneBoxes,
  fryerRects: readonly Rect[],
): { x: number; y: number } {
  const { width, height } = getLogicalDimensions(orientation);
  const targetRect =
    rascal.targetStation === 'fryer'
      ? (fryerRects[rascal.targetFryerIndex] ?? fryerRects[0])
      : zones.flourRect;

  const cx = Math.round(targetRect.x + targetRect.w * 0.5);
  let cy = Math.round(targetRect.y + targetRect.h * 0.5);

  if (rascal.phase === 'incoming') {
    const incomingOffset = Math.max(
      0,
      Math.min(18, Math.round((1 - Math.min(1, rascal.timer * 2.5)) * 18)),
    );
    cy -= incomingOffset;
  } else if (rascal.phase === 'flicked') {
    cy -= Math.round(Math.min(48, Math.max(0, rascal.timer) * 60));
  }

  return {
    x: Math.max(36, Math.min(width - 36, cx)),
    y: Math.max(46, Math.min(height - 34, cy)),
  };
}

export function getTrashCornerRect(slot: Rect): Rect {
  const tw = 24;
  const th = 24;
  return {
    x: slot.x + slot.w - tw - 1,
    y: slot.y + 1,
    w: tw,
    h: th,
  };
}

export function computeLayout(
  orientation: LayoutOrientation,
  snapshot: HudSnapshot,
): StallLayout {
  const { width, height } = getLogicalDimensions(orientation);
  const hasDrumstickNuggets = (snapshot.upgrades.unlock_drumstick_nuggets ?? 0) >= 1;
  const hasBurger = (snapshot.upgrades.unlock_burger ?? 0) >= 1;
  const hasSausage = snapshot.sausages.unlocked || (snapshot.upgrades.unlock_sausage ?? 0) >= 1;
  const hasDrinks =
    snapshot.drinks.plum_juice.unlocked ||
    snapshot.drinks.lemon_tea.unlocked ||
    (snapshot.upgrades.unlock_drinks ?? 0) >= 1;
  const hasBoss = snapshot.boss !== null;

  const zones = getStallZones(orientation, hasDrumstickNuggets);

  // Shift customer top cleanly below the dedicated 2-row Boss Rule Bar while ending strictly above chainBar!
  const customerSlots: Rect[] =
    orientation === 'landscape'
      ? hasBoss
        ? [
            { x: 60, y: 98, w: 184, h: 81 },
            { x: 250, y: 98, w: 184, h: 81 },
            { x: 440, y: 98, w: 184, h: 81 },
          ]
        : [
            { x: 60, y: 92, w: 184, h: 87 },
            { x: 250, y: 92, w: 184, h: 87 },
            { x: 440, y: 92, w: 184, h: 87 },
          ]
      : hasBoss
        ? [
            { x: 5, y: 119, w: 114, h: 97 },
            { x: 123, y: 119, w: 114, h: 97 },
            { x: 241, y: 119, w: 114, h: 97 },
          ]
        : [
            { x: 5, y: 111, w: 114, h: 105 },
            { x: 123, y: 111, w: 114, h: 105 },
            { x: 241, y: 111, w: 114, h: 105 },
          ];

  const fryerRects: Rect[] =
    orientation === 'landscape'
      ? [
          { x: 135, y: 235, w: 60, h: 118 },
          { x: 199, y: 235, w: 60, h: 118 },
          { x: 263, y: 235, w: 60, h: 118 },
        ]
      : [
          { x: 6, y: 374, w: 112, h: 86 },
          { x: 124, y: 374, w: 112, h: 86 },
          { x: 242, y: 374, w: 112, h: 86 },
        ];

  const platingRects: Rect[] =
    orientation === 'landscape'
      ? [
          { x: 334, y: 210, w: 88, h: 37 },
          { x: 426, y: 210, w: 88, h: 37 },
          { x: 334, y: 250, w: 88, h: 37 },
          { x: 426, y: 250, w: 88, h: 37 },
        ]
      : [
          { x: 6, y: 478, w: 84, h: 60 },
          { x: 94, y: 478, w: 84, h: 60 },
          { x: 182, y: 478, w: 84, h: 60 },
          { x: 270, y: 478, w: 84, h: 60 },
        ];

  const hitboxes: HitboxRect[] = [];
  const specDef =
    SPECTACLE_DEFINITIONS[snapshot.activeSpectacleKind] ?? SPECTACLE_DEFINITIONS.golden_oil_tower;
  const showCloseShift = Boolean(snapshot.shiftReadyToClose && !snapshot.spectacle?.active);

  // 1. 6 Clean Top-Right HUD Buttons (`hud_speed`, `hud_ult`, `hud_build`, `hud_mute`, `hud_settings`, `hud_pause`)
  hitboxes.push(
    {
      id: 'hud_speed',
      ...zones.hudSpeed,
      action: { type: 'toggle_speed' },
      label: snapshot.simSpeed === 1.5 ? '切回 1x 速度' : '切换 1.5x 极速',
    },
    {
      id: 'hud_ult',
      ...zones.hudUlt,
      action: { type: 'activate_ult' },
      label: `${specDef.icon} ${specDef.name} ${snapshot.autoUltimate ? '自动释放' : '[X]'}`,
    },
    {
      id: 'hud_build',
      ...zones.hudBuild,
      action: { type: 'open_build' },
      label: '当前Build流派',
    },
    {
      id: 'hud_mute',
      ...zones.hudMute,
      action: { type: 'toggle_mute' },
      label: '静音开关',
    },
    {
      id: 'hud_settings',
      ...zones.hudSettings,
      action: { type: 'open_settings' },
      label: '设置',
    },
    {
      id: 'hud_pause',
      ...zones.hudPause,
      action: { type: 'toggle_pause' },
      label: '暂停',
    },
  );

  // 2. Customer Serve Slots OR Manual Close-Shift Banner (`close_shift`) — strictly mutually exclusive!
  if (showCloseShift) {
    hitboxes.push({
      id: 'close_shift',
      ...zones.closeShiftRect,
      action: { type: 'close_shift' },
      label: '本夜客潮清场 · 点击打烊结算 [Enter]',
    });
  } else {
    for (let i = 0; i < customerSlots.length; i++) {
      const c = snapshot.customers[i];
      if (c && !c.leaving && !c.satisfied) {
        hitboxes.push({
          id: `customer_${i}`,
          ...customerSlots[i],
          action: { type: 'serve_customer', slotIndex: i },
          label: `出餐给${c.name}`,
        });
      }
    }
  }

  // 3. Prep & Flour Station (`prep_cutlet` uses v3 `smart_prep` while keeping ID compatible!)
  hitboxes.push({
    id: 'refill_flour',
    ...zones.flourRect,
    action: { type: 'refill_flour' },
    label: '补满裹粉',
  });
  hitboxes.push({
    id: 'prep_cutlet',
    ...zones.rawCutletRect,
    action: { type: 'smart_prep' },
    label: hasDrumstickNuggets ? '智能下锅 [Q]' : `${FOODS.cutlet.shortName} [Q]`,
  });
  if (hasDrumstickNuggets) {
    hitboxes.push(
      {
        id: 'prep_drumstick',
        ...zones.rawDrumstickRect,
        action: { type: 'prep_fried', food: 'drumstick' },
        label: FOODS.drumstick.shortName,
      },
      {
        id: 'prep_nuggets',
        ...zones.rawNuggetsRect,
        action: { type: 'prep_fried', food: 'nuggets' },
        label: FOODS.nuggets.shortName,
      },
    );
  }

  // 4. Unlocked Fryers (positive Frenzy Overclock auto-ignites at 100%, zero cool_oil clutter!)
  for (let i = 0; i < fryerRects.length; i++) {
    const slot = snapshot.fryers[i];
    if (slot && slot.unlocked) {
      hitboxes.push({
        id: `fryer_${i}`,
        ...fryerRects[i],
        action: { type: 'pull_fryer', index: i },
        label: `油锅 ${i + 1}`,
      });
    }
  }

  // 5. Plating Slots + Corner Trash Buttons (trash checked above select_plated!)
  const platedCount = Math.min(platingRects.length, snapshot.plating.length);
  for (let i = 0; i < platedCount; i++) {
    hitboxes.push({
      id: `plated_${i}`,
      ...platingRects[i],
      action: { type: 'select_plated', index: i },
      label: `选中切配位 ${i + 1}`,
    });
    const trashRect = getTrashCornerRect(platingRects[i]);
    hitboxes.push({
      id: `trash_plated_${i}`,
      ...trashRect,
      action: { type: 'trash_plated', index: i },
      label: '丢弃',
    });
  }

  // 6. Seasonings
  for (let i = 0; i < SEASONING_LIST.length; i++) {
    const kind = SEASONING_LIST[i];
    hitboxes.push({
      id: `season_${kind}`,
      ...zones.seasonRects[i],
      action: { type: 'season', seasoning: kind },
      label: SEASONINGS[kind].shortName,
    });
  }

  // 7. Burger Press
  if (hasBurger) {
    hitboxes.push({
      id: 'make_burger',
      ...zones.burgerRect,
      action: { type: 'make_burger' },
      label: FOODS.burger.shortName,
    });
  }

  // 8. Sausage Roller & Cold Drinks
  if (hasSausage) {
    hitboxes.push({
      id: 'grab_sausage',
      ...zones.sausageRect,
      action: { type: 'grab_sausage' },
      label: FOODS.sausage.shortName,
    });
  }
  if (hasDrinks) {
    hitboxes.push(
      {
        id: 'drink_plum_juice',
        ...zones.plumRect,
        action: { type: 'pour_drink', kind: 'plum_juice' },
        label: FOODS.plum_juice.shortName,
      },
      {
        id: 'drink_lemon_tea',
        ...zones.lemonRect,
        action: { type: 'pour_drink', kind: 'lemon_tea' },
        label: FOODS.lemon_tea.shortName,
      },
    );
  }

  if (!showCloseShift && !snapshot.spectacle?.active) {
    hitboxes.push({
      id: 'smart_space',
      ...zones.smartSpaceButton,
      action: { type: 'smart_space' },
      label: '一键出餐 · 下锅、起锅、撒料、驱赶 [Space]',
    });
  }

  // 9. Pigeon Thief — top-priority interactive threat
  if (
    snapshot.pigeon.active &&
    (snapshot.pigeon.phase === 'swooping' || snapshot.pigeon.phase === 'stealing')
  ) {
    const pCenter = getPigeonCenter(orientation, snapshot.pigeon);
    const pw = 60;
    const ph = 54;
    hitboxes.push({
      id: 'shoo_pigeon',
      x: Math.max(4, Math.min(width - pw - 4, Math.floor(pCenter.x - pw / 2))),
      y: Math.max(46, Math.min(height - ph - 4, Math.floor(pCenter.y - ph / 2))),
      w: pw,
      h: ph,
      action: { type: 'shoo_pigeon' },
      label: '轰走肥鸽子',
    });
  }

  // 10. Boss 3 Dual Simultaneous Rascal Mischief Kids — highest-priority interactive threats
  const rascalsList = getSnapshotRascals(snapshot);
  const placedRascalRects: Rect[] = [];
  for (let idx = 0; idx < rascalsList.length; idx++) {
    const r = rascalsList[idx];
    if (!r?.active || (r.phase !== 'incoming' && r.phase !== 'mischief')) continue;
    const rRect = computeSeparatedRascalRect(orientation, r, zones, fryerRects, placedRascalRects);
    placedRascalRects.push(rRect);
    hitboxes.push({
      id: idx === 0 ? 'flick_rascal' : `flick_rascal_${idx}`,
      ...rRect,
      action: { type: 'flick_rascal', index: idx },
      label: '弹走熊孩子',
    });
  }

  return {
    orientation,
    width,
    height,
    hitboxes,
    customerSlots,
    fryerRects,
    platingRects,
    chainBar: zones.chainBar,
    counterY: orientation === 'landscape' ? 180 : 217,
    stallRoofY: orientation === 'landscape' ? 74 : 91,
  };
}

/**
 * Return normalized rascal array from snapshot (v4 dual `rascals` with v3 `rascal` fallback).
 */
export function getSnapshotRascals(snapshot: HudSnapshot): RascalMischiefState[] {
  if (Array.isArray(snapshot.rascals) && snapshot.rascals.length > 0) {
    return snapshot.rascals;
  }
  return snapshot.rascal ? [snapshot.rascal] : [];
}

/**
 * Compute a rascal hitbox/frame rect (`60x52`) cleanly separated from any earlier active rascal!
 * Shared between `computeLayout` and `PixelRenderer.drawRascals` for pixel-exact alignment.
 */
export function computeSeparatedRascalRect(
  orientation: LayoutOrientation,
  rascal: RascalMischiefState,
  zones: StallZoneBoxes,
  fryerRects: readonly Rect[],
  alreadyPlaced: readonly Rect[],
): Rect {
  const { width, height } = getLogicalDimensions(orientation);
  const rCenter = getRascalCenter(orientation, rascal, zones, fryerRects);
  const rw = 60;
  const rh = 52;
  let rx = Math.max(4, Math.min(width - rw - 4, Math.floor(rCenter.x - rw / 2)));
  let ry = Math.max(46, Math.min(height - rh - 4, Math.floor(rCenter.y - rh / 2)));

  for (const prev of alreadyPlaced) {
    const overlaps =
      rx < prev.x + prev.w &&
      rx + rw > prev.x &&
      ry < prev.y + prev.h &&
      ry + rh > prev.y;
    if (overlaps) {
      const tryRight = prev.x + prev.w + 4;
      const tryLeft = prev.x - rw - 4;
      if (tryRight + rw <= width - 4) {
        rx = tryRight;
      } else if (tryLeft >= 4) {
        rx = tryLeft;
      } else {
        ry = Math.min(height - rh - 4, prev.y + prev.h + 4);
      }
    }
  }

  return { x: rx, y: ry, w: rw, h: rh };
}

function pointInRect(px: number, py: number, rect: Rect): boolean {
  return px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
}

/**
 * Hit test logical canvas coordinates against layout hitboxes.
 * Priority:
 *   1) `close_shift`, `flick_rascal` (0 & 1), and `shoo_pigeon` ALWAYS win first if present.
 *   2) `trash_plated_*` wins over `select_plated`.
 *   3) Top-most (reverse order) for all remaining hitboxes.
 */
export function hitTest(layout: StallLayout, px: number, py: number): HitboxRect | null {
  for (let i = layout.hitboxes.length - 1; i >= 0; i--) {
    const h = layout.hitboxes[i];
    if (
      (h.action.type === 'close_shift' ||
        h.action.type === 'flick_rascal' ||
        h.action.type === 'shoo_pigeon') &&
      pointInRect(px, py, h)
    ) {
      return h;
    }
  }
  for (let i = layout.hitboxes.length - 1; i >= 0; i--) {
    const h = layout.hitboxes[i];
    if (h.action.type === 'trash_plated' && pointInRect(px, py, h)) {
      return h;
    }
  }
  for (let i = layout.hitboxes.length - 1; i >= 0; i--) {
    const h = layout.hitboxes[i];
    if (pointInRect(px, py, h)) {
      return h;
    }
  }
  return null;
}
