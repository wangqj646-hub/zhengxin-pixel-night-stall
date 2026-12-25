/**
 * Dual-orientation responsive pixel geometry & hitbox engine for 《正新鸡排：像素深夜摊》.
 * Landscape: 640x360 logical pixels.
 * Portrait:  360x640 logical pixels.
 * Every button, slot, and zone is mathematically placed with zero overlap across all upgrade levels.
 */

import { FOODS, SEASONINGS, SEASONING_LIST } from '../config/gameData';
import type {
  HitboxRect,
  HudSnapshot,
  LayoutOrientation,
  PigeonState,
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
  hudMute: Rect;
  hudSettings: Rect;
  hudPause: Rect;
  signboard: Rect;
  helperSpot: Rect;
  comboSign: Rect;
  tutorialBar: Rect;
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
      hudBar: { x: 0, y: 0, w: 640, h: 26 },
      hudMute: { x: 550, y: 2, w: 26, h: 22 },
      hudSettings: { x: 579, y: 2, w: 26, h: 22 },
      hudPause: { x: 608, y: 2, w: 26, h: 22 },
      signboard: { x: 168, y: 28, w: 304, h: 36 },
      helperSpot: { x: 8, y: 120, w: 46, h: 62 },
      comboSign: { x: 6, y: 66, w: 86, h: 18 },
      tutorialBar: { x: 96, y: 78, w: 448, h: 15 },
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
    ? { x: 66, y: 256, w: 114, h: 21 }
    : { x: 66, y: 256, w: 114, h: 42 };
  const rawDrumstickRect: Rect = { x: 66, y: 279, w: 114, h: 21 };
  const rawNuggetsRect: Rect = { x: 66, y: 302, w: 114, h: 22 };
  const rawLockedRect: Rect = { x: 66, y: 301, w: 114, h: 23 };

  return {
    hudBar: { x: 0, y: 0, w: 360, h: 38 },
    hudMute: { x: 266, y: 5, w: 28, h: 28 },
    hudSettings: { x: 297, y: 5, w: 28, h: 28 },
    hudPause: { x: 328, y: 5, w: 28, h: 28 },
    signboard: { x: 48, y: 42, w: 264, h: 42 },
    helperSpot: { x: 4, y: 46, w: 42, h: 46 },
    comboSign: { x: 276, y: 88, w: 78, h: 15 },
    tutorialBar: { x: 6, y: 105, w: 348, h: 15 },
    prepZone: { x: 4, y: 244, w: 179, h: 86 },
    flourRect: { x: 8, y: 256, w: 54, h: 68 },
    rawCutletRect,
    rawDrumstickRect,
    rawNuggetsRect,
    rawLockedRect,
    fryerZone: { x: 4, y: 334, w: 352, h: 126 },
    platingZone: { x: 4, y: 464, w: 352, h: 172 },
    seasonRects: [
      { x: 6, y: 554, w: 84, h: 40 },
      { x: 94, y: 554, w: 84, h: 40 },
      { x: 182, y: 554, w: 84, h: 40 },
      { x: 270, y: 554, w: 84, h: 40 },
    ],
    burgerRect: { x: 6, y: 598, w: 348, h: 34 },
    sidesZone: { x: 187, y: 244, w: 169, h: 86 },
    sausageRect: { x: 190, y: 256, w: 54, h: 68 },
    plumRect: { x: 247, y: 256, w: 51, h: 68 },
    lemonRect: { x: 301, y: 256, w: 51, h: 68 },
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
    y: Math.round(234 + ny * 260),
  };
}

export function getTrashCornerRect(slot: Rect, orientation: LayoutOrientation): Rect {
  const tw = orientation === 'portrait' ? 17 : 16;
  const th = orientation === 'portrait' ? 16 : 15;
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

  const zones = getStallZones(orientation, hasDrumstickNuggets);

  const customerSlots: Rect[] =
    orientation === 'landscape'
      ? [
          { x: 60, y: 94, w: 184, h: 90 },
          { x: 250, y: 94, w: 184, h: 90 },
          { x: 440, y: 94, w: 184, h: 90 },
        ]
      : [
          { x: 5, y: 122, w: 114, h: 110 },
          { x: 123, y: 122, w: 114, h: 110 },
          { x: 241, y: 122, w: 114, h: 110 },
        ];

  const fryerRects: Rect[] =
    orientation === 'landscape'
      ? [
          { x: 135, y: 208, w: 60, h: 144 },
          { x: 199, y: 208, w: 60, h: 144 },
          { x: 263, y: 208, w: 60, h: 144 },
        ]
      : [
          { x: 6, y: 348, w: 112, h: 108 },
          { x: 124, y: 348, w: 112, h: 108 },
          { x: 242, y: 348, w: 112, h: 108 },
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

  // 1. Top HUD Buttons (always accessible during active shift)
  hitboxes.push(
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

  // 5. Plating Slots + Corner Trash Buttons (trash added AFTER select so top-most wins!)
  const platedCount = Math.min(platingRects.length, snapshot.plating.length);
  for (let i = 0; i < platedCount; i++) {
    hitboxes.push({
      id: `plated_${i}`,
      ...platingRects[i],
      action: { type: 'select_plated', index: i },
      label: `选中切配位 ${i + 1}`,
    });
    const trashRect = getTrashCornerRect(platingRects[i], orientation);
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

  // 9. Pigeon Thief — highest priority hitbox appended last & checked first in hitTest!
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

  return {
    orientation,
    width,
    height,
    hitboxes,
    customerSlots,
    fryerRects,
    platingRects,
    counterY: orientation === 'landscape' ? 186 : 236,
    stallRoofY: orientation === 'landscape' ? 76 : 98,
  };
}

function pointInRect(px: number, py: number, rect: Rect): boolean {
  return px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
}

/**
 * Hit test logical canvas coordinates against layout hitboxes.
 * Priority: `shoo_pigeon` ALWAYS wins first if present, then top-most (reverse order).
 */
export function hitTest(layout: StallLayout, px: number, py: number): HitboxRect | null {
  for (let i = layout.hitboxes.length - 1; i >= 0; i--) {
    const h = layout.hitboxes[i];
    if (h.action.type === 'shoo_pigeon' && pointInRect(px, py, h)) {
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
