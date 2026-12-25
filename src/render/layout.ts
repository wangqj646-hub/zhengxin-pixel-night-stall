/**
 * Dual-orientation responsive pixel geometry & hitbox engine for 《正新鸡排：像素深夜摊》 v2.0.
 * Landscape: 640x360 logical pixels.
 * Portrait:  360x640 logical pixels.
 * Every button, slot, and zone is mathematically placed with zero overlap across all upgrade
 * levels and Boss battle states, while preserving enlarged mobile touch targets.
 */

import { FOODS, SEASONINGS, SEASONING_LIST } from '../config/gameData';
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
  counterY: number;
  stallRoofY: number;
}

export interface StallZoneBoxes {
  hudBar: Rect;
  hudBuild: Rect;
  hudMute: Rect;
  hudSettings: Rect;
  hudPause: Rect;
  signboard: Rect;
  helperSpot: Rect;
  comboSign: Rect;
  tutorialBar: Rect;
  bossBar: Rect;
  prepZone: Rect;
  flourRect: Rect;
  rawCutletRect: Rect;
  rawDrumstickRect: Rect;
  rawNuggetsRect: Rect;
  rawLockedRect: Rect;
  fryerZone: Rect;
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
      ? { x: 10, y: 250, w: 112, h: 32 }
      : { x: 10, y: 252, w: 112, h: 56 };
    const rawDrumstickRect: Rect = { x: 10, y: 285, w: 112, h: 32 };
    const rawNuggetsRect: Rect = { x: 10, y: 320, w: 112, h: 32 };
    const rawLockedRect: Rect = { x: 10, y: 312, w: 112, h: 40 };

    return {
      hudBar: { x: 0, y: 0, w: 640, h: 28 },
      hudBuild: { x: 511, y: 2, w: 44, h: 24 },
      hudMute: { x: 558, y: 2, w: 24, h: 24 },
      hudSettings: { x: 585, y: 2, w: 24, h: 24 },
      hudPause: { x: 612, y: 2, w: 24, h: 24 },
      signboard: { x: 168, y: 30, w: 304, h: 33 },
      helperSpot: { x: 8, y: 120, w: 46, h: 62 },
      comboSign: { x: 6, y: 66, w: 86, h: 18 },
      tutorialBar: { x: 96, y: 78, w: 448, h: 15 },
      bossBar: { x: 60, y: 77, w: 564, h: 19 },
      prepZone: { x: 6, y: 194, w: 120, h: 162 },
      flourRect: { x: 10, y: 208, w: 112, h: 38 },
      rawCutletRect,
      rawDrumstickRect,
      rawNuggetsRect,
      rawLockedRect,
      fryerZone: { x: 132, y: 194, w: 194, h: 162 },
      platingZone: { x: 332, y: 194, w: 184, h: 162 },
      seasonRects: [
        { x: 335, y: 293, w: 43, h: 28 },
        { x: 380, y: 293, w: 43, h: 28 },
        { x: 425, y: 293, w: 43, h: 28 },
        { x: 470, y: 293, w: 43, h: 28 },
      ],
      burgerRect: { x: 335, y: 324, w: 178, h: 28 },
      sidesZone: { x: 522, y: 194, w: 112, h: 162 },
      sausageRect: { x: 525, y: 208, w: 106, h: 56 },
      plumRect: { x: 525, y: 268, w: 51, h: 84 },
      lemonRect: { x: 580, y: 268, w: 51, h: 84 },
    };
  }

  // Portrait: 360x640
  const rawCutletRect: Rect = hasDrumstickNuggets
    ? { x: 66, y: 245, w: 114, h: 26 }
    : { x: 66, y: 245, w: 114, h: 50 };
  const rawDrumstickRect: Rect = { x: 66, y: 273, w: 114, h: 26 };
  const rawNuggetsRect: Rect = { x: 66, y: 301, w: 114, h: 26 };
  const rawLockedRect: Rect = { x: 66, y: 299, w: 114, h: 28 };

  return {
    hudBar: { x: 0, y: 0, w: 360, h: 42 },
    hudBuild: { x: 237, y: 7, w: 36, h: 28 },
    hudMute: { x: 276, y: 7, w: 25, h: 28 },
    hudSettings: { x: 304, y: 7, w: 25, h: 28 },
    hudPause: { x: 332, y: 7, w: 25, h: 28 },
    signboard: { x: 65, y: 44, w: 230, h: 34 },
    helperSpot: { x: 25, y: 47, w: 26, h: 30 },
    comboSign: { x: 136, y: 95, w: 88, h: 15 },
    tutorialBar: { x: 6, y: 95, w: 348, h: 16 },
    bossBar: { x: 6, y: 95, w: 348, h: 19 },
    prepZone: { x: 4, y: 232, w: 179, h: 100 },
    flourRect: { x: 8, y: 245, w: 54, h: 82 },
    rawCutletRect,
    rawDrumstickRect,
    rawNuggetsRect,
    rawLockedRect,
    fryerZone: { x: 4, y: 336, w: 352, h: 124 },
    platingZone: { x: 4, y: 464, w: 352, h: 172 },
    seasonRects: [
      { x: 6, y: 554, w: 84, h: 40 },
      { x: 94, y: 554, w: 84, h: 40 },
      { x: 182, y: 554, w: 84, h: 40 },
      { x: 270, y: 554, w: 84, h: 40 },
    ],
    burgerRect: { x: 6, y: 598, w: 348, h: 34 },
    sidesZone: { x: 187, y: 232, w: 169, h: 100 },
    sausageRect: { x: 190, y: 245, w: 54, h: 82 },
    plumRect: { x: 247, y: 245, w: 51, h: 82 },
    lemonRect: { x: 301, y: 245, w: 51, h: 82 },
  };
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

  let cx = Math.round(targetRect.x + targetRect.w * 0.5);
  let cy = Math.round(targetRect.y + targetRect.h * 0.5);

  if (rascal.phase === 'incoming') {
    const incomingOffset = Math.max(0, Math.min(18, Math.round((1 - Math.min(1, rascal.timer * 2.5)) * 18)));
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

  // Shift customer top cleanly below the dedicated Boss Bar when a Boss battle is active
  const customerSlots: Rect[] =
    orientation === 'landscape'
      ? hasBoss
        ? [
            { x: 60, y: 98, w: 184, h: 86 },
            { x: 250, y: 98, w: 184, h: 86 },
            { x: 440, y: 98, w: 184, h: 86 },
          ]
        : [
            { x: 60, y: 94, w: 184, h: 90 },
            { x: 250, y: 94, w: 184, h: 90 },
            { x: 440, y: 94, w: 184, h: 90 },
          ]
      : hasBoss
        ? [
            { x: 5, y: 116, w: 114, h: 106 },
            { x: 123, y: 116, w: 114, h: 106 },
            { x: 241, y: 116, w: 114, h: 106 },
          ]
        : [
            { x: 5, y: 113, w: 114, h: 109 },
            { x: 123, y: 113, w: 114, h: 109 },
            { x: 241, y: 113, w: 114, h: 109 },
          ];

  const fryerRects: Rect[] =
    orientation === 'landscape'
      ? [
          { x: 135, y: 208, w: 60, h: 144 },
          { x: 199, y: 208, w: 60, h: 144 },
          { x: 263, y: 208, w: 60, h: 144 },
        ]
      : [
          { x: 6, y: 350, w: 112, h: 106 },
          { x: 124, y: 350, w: 112, h: 106 },
          { x: 242, y: 350, w: 112, h: 106 },
        ];

  const platingRects: Rect[] =
    orientation === 'landscape'
      ? [
          { x: 334, y: 208, w: 88, h: 38 },
          { x: 426, y: 208, w: 88, h: 38 },
          { x: 334, y: 250, w: 88, h: 38 },
          { x: 426, y: 250, w: 88, h: 38 },
        ]
      : [
          { x: 6, y: 478, w: 84, h: 68 },
          { x: 94, y: 478, w: 84, h: 68 },
          { x: 182, y: 478, w: 84, h: 68 },
          { x: 270, y: 478, w: 84, h: 68 },
        ];

  const hitboxes: HitboxRect[] = [];

  // 1. 4 Clean Top-Right HUD Buttons (always accessible during active shift)
  hitboxes.push(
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

  // 2. Customer Serve Slots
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

  // 3. Prep & Flour Station
  hitboxes.push({
    id: 'refill_flour',
    ...zones.flourRect,
    action: { type: 'refill_flour' },
    label: '补满裹粉',
  });
  hitboxes.push({
    id: 'prep_cutlet',
    ...zones.rawCutletRect,
    action: { type: 'prep_fried', food: 'cutlet' },
    label: FOODS.cutlet.shortName,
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

  // 4. Fryers (unlocked slots)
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
      y: Math.max(38, Math.min(height - ph - 4, Math.floor(pCenter.y - ph / 2))),
      w: pw,
      h: ph,
      action: { type: 'shoo_pigeon' },
      label: '轰走肥鸽子',
    });
  }

  // 10. Boss 3 Rascal Mischief Kid — highest-priority interactive threat
  if (
    snapshot.rascal?.active &&
    (snapshot.rascal.phase === 'incoming' || snapshot.rascal.phase === 'mischief')
  ) {
    const rCenter = getRascalCenter(orientation, snapshot.rascal, zones, fryerRects);
    const rw = 64;
    const rh = 54;
    hitboxes.push({
      id: 'flick_rascal',
      x: Math.max(4, Math.min(width - rw - 4, Math.floor(rCenter.x - rw / 2))),
      y: Math.max(38, Math.min(height - rh - 4, Math.floor(rCenter.y - rh / 2))),
      w: rw,
      h: rh,
      action: { type: 'flick_rascal' },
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
    counterY: orientation === 'landscape' ? 186 : 224,
    stallRoofY: orientation === 'landscape' ? 75 : 92,
  };
}

function pointInRect(px: number, py: number, rect: Rect): boolean {
  return px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
}

/**
 * Hit test logical canvas coordinates against layout hitboxes.
 * Priority:
 *   1) `flick_rascal` and `shoo_pigeon` ALWAYS win first if present.
 *   2) `trash_plated_*` wins over `select_plated`.
 *   3) Top-most (reverse order) for all remaining hitboxes.
 */
export function hitTest(layout: StallLayout, px: number, py: number): HitboxRect | null {
  for (let i = layout.hitboxes.length - 1; i >= 0; i--) {
    const h = layout.hitboxes[i];
    if (
      (h.action.type === 'flick_rascal' || h.action.type === 'shoo_pigeon') &&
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
