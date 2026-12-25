/**
 * Core shared types for 《正新鸡排：像素深夜摊》.
 * All simulation, rendering, audio, and UI modules consume these contracts.
 */

export type FriedFoodKind = 'cutlet' | 'drumstick' | 'nuggets';

export type FoodKind =
  | FriedFoodKind
  | 'burger'
  | 'sausage'
  | 'plum_juice'
  | 'lemon_tea';

export type SeasoningKind = 'salt_pepper' | 'cumin' | 'devil_chili' | 'plum_powder';

export type GameMode = 'story' | 'endless';

export type DifficultyMode = 'normal' | 'hard';

export type GamePhase =
  | 'title'
  | 'playing'
  | 'paused'
  | 'settlement'
  | 'shop';

export type LayoutOrientation = 'landscape' | 'portrait';

export type FryerQuality = 'raw' | 'good' | 'perfect' | 'overcooked' | 'burnt';

export interface FryerSlot {
  id: number;
  unlocked: boolean;
  food: FriedFoodKind | null;
  /** 0..1+ progress through cooking curve. 0.55..0.84 is golden crisp; 0.64..0.77 is perfect! */
  progress: number;
  /** Seconds spent frying */
  elapsed: number;
  /** Total reference time to reach 1.0 (burnt) */
  duration: number;
  quality: FryerQuality;
  /** Visual bounce timer when food drops in */
  dropAnim: number;
}

export interface PlatedItem {
  id: number;
  food: FriedFoodKind | 'burger';
  quality: 'good' | 'perfect' | 'overcooked';
  seasoning: SeasoningKind | null;
  /** Brief animation timer 0..1 */
  popAnim: number;
  /** True if highlighted as needed by a waiting customer */
  matched?: boolean;
}

export interface DrinkSlot {
  kind: 'plum_juice' | 'lemon_tea';
  unlocked: boolean;
  /** 0 = empty, 0..1 = pouring, 1 = ready */
  fillProgress: number;
  pouring: boolean;
  readyCount: number;
  maxReady: number;
}

export interface SausageRollerState {
  unlocked: boolean;
  /** Number of sizzling ready sausages on the roller (0..maxCount) */
  readyCount: number;
  maxCount: number;
  /** Progress 0..1 toward next hot sausage */
  cookProgress: number;
}

export interface OrderRequirement {
  food: FoodKind;
  /** Required seasoning for fried items (null for burger/sausage/drinks) */
  seasoning: SeasoningKind | null;
  /** Special demand (e.g. picky vlogger demands perfect crisp!) */
  requirePerfect?: boolean;
  fulfilled: boolean;
}

export type CustomerArchetypeId =
  | 'coder'
  | 'rider'
  | 'vlogger'
  | 'jogger'
  | 'student'
  | 'tipsy'
  | 'superfan'
  | 'critic';

export type CustomerMood = 'happy' | 'waiting' | 'impatient' | 'ecstatic' | 'angry';

export interface CustomerEntity {
  id: number;
  slotIndex: number; // 0, 1, 2
  archetype: CustomerArchetypeId;
  name: string;
  title: string;
  orderName: string;
  isHiddenCombo: boolean;
  isRainCustomer: boolean;
  items: OrderRequirement[];
  patience: number;
  maxPatience: number;
  mood: CustomerMood;
  dialogue: string;
  baseReward: number;
  tipMultiplier: number;
  reputationReward: number;
  /** 0..1 walk-in / leave transition */
  enterAnim: number;
  leaveAnim: number;
  leaving: boolean;
  satisfied: boolean;
  /** Brief flash when item matches */
  pulseTimer: number;
}

export type RandomEventId =
  | 'pigeon_thief'
  | 'night_rain'
  | 'delivery_rush'
  | 'vlogger_spotlight'
  | 'power_flicker'
  | 'patrol_uncle';

export interface ActiveEventState {
  id: RandomEventId;
  name: string;
  subtitle: string;
  remaining: number;
  duration: number;
  /** Banner pop timer */
  bannerTimer: number;
}

export interface PigeonState {
  active: boolean;
  /** 0 = swooping in, 1 = pecking counter eyeing cutlet, 2 = shooed away, 3 = escaped with food */
  phase: 'swooping' | 'stealing' | 'shooed' | 'escaped';
  timer: number;
  maxStealTime: number;
  /** Normalized position in counter space */
  xNorm: number;
  yNorm: number;
  targetPlatedId: number | null;
}

export type UpgradeId =
  | 'dual_fryer'
  | 'thermo_basket'
  | 'auto_seasoner'
  | 'helper_king'
  | 'neon_sign'
  | 'unlock_drumstick_nuggets'
  | 'unlock_burger'
  | 'unlock_sausage'
  | 'unlock_drinks'
  | 'unlock_combos';

export interface UpgradeDefinition {
  id: UpgradeId;
  name: string;
  category: 'equipment' | 'menu';
  icon: string;
  maxLevel: number;
  costs: number[];
  shortEffect: string;
  descriptions: string[];
  visualChange: string;
  unlockDay?: number;
}

export interface FoodDefinition {
  kind: FoodKind;
  name: string;
  shortName: string;
  category: 'fried' | 'burger' | 'side' | 'drink';
  price: number;
  /** Seconds to go from 0 -> 1.0 burnt (only for fried items) */
  fryDuration: number;
  needsSeasoning: boolean;
  unlockUpgrade?: UpgradeId;
  hotkey: string;
}

export interface SeasoningDefinition {
  kind: SeasoningKind;
  name: string;
  shortName: string;
  color: string;
  accent: string;
  hotkey: string;
  bonusTip: number;
}

export interface HiddenComboDefinition {
  id: string;
  name: string;
  items: Array<{ food: FoodKind; seasoning: SeasoningKind | null }>;
  bonusMultiplier: number;
  requiredUpgrades: UpgradeId[];
}

export interface CustomerArchetypeDef {
  id: CustomerArchetypeId;
  name: string;
  title: string;
  patienceSec: number;
  tipMultiplier: number;
  reputationReward: number;
  requirePerfect?: boolean;
  minDay: number;
  weight: number;
  greetings: string[];
  happyLines: string[];
  angryLines: string[];
}

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  icon: string;
}

export type AudioCue =
  | { type: 'flour_puff' }
  | { type: 'oil_drop' }
  | { type: 'crisp_pull'; perfect: boolean; overcooked?: boolean }
  | { type: 'burnt_trash' }
  | { type: 'season_shake'; seasoning: SeasoningKind }
  | { type: 'burger_snap' }
  | { type: 'sausage_grab' }
  | { type: 'drink_pour' }
  | { type: 'drink_ready' }
  | { type: 'serve_coin'; combo: number; isPerfectOrder: boolean }
  | { type: 'customer_angry' }
  | { type: 'pigeon_coo' }
  | { type: 'pigeon_shoo' }
  | { type: 'event_alert'; eventId: RandomEventId }
  | { type: 'fever_start' }
  | { type: 'upgrade_buy' }
  | { type: 'night_end'; rank: ShiftRank }
  | { type: 'ui_click' }
  | { type: 'error_buzz' };

export type VisualEffectEvent =
  | { type: 'flour_puff'; xNorm: number; yNorm: number }
  | { type: 'oil_splash'; fryerIndex: number }
  | { type: 'crisp_burst'; fryerIndex: number; perfect: boolean }
  | { type: 'season_dust'; platingIndex: number; color: string }
  | { type: 'burger_pop'; platingIndex: number }
  | { type: 'serve_arc'; customerSlot: number; reward: number; combo: number; perfect: boolean }
  | { type: 'floating_text'; xNorm: number; yNorm: number; text: string; color: string; big?: boolean }
  | { type: 'feathers'; xNorm: number; yNorm: number }
  | { type: 'burnt_smoke'; fryerIndex: number }
  | { type: 'helper_action'; text: string };

export type ShiftRank = 'S' | 'A' | 'B' | 'C';

export interface ShiftSummary {
  day: number;
  mode: GameMode;
  difficulty: DifficultyMode;
  grossIncome: number;
  tipIncome: number;
  eventBonus: number;
  wastePenalty: number;
  netProfit: number;
  customersServed: number;
  customersLost: number;
  perfectPulls: number;
  maxCombo: number;
  reputationDelta: number;
  rank: ShiftRank;
  diaryLine: string;
  newAchievements: string[];
  storyCompleted: boolean;
}

export interface SaveData {
  version: number;
  money: number;
  reputation: number;
  day: number;
  highestDay: number;
  endlessBestScore: number;
  endlessBestCombo: number;
  totalServed: number;
  totalPerfects: number;
  totalPigeonsShooed: number;
  upgrades: Record<UpgradeId, number>;
  achievements: string[];
  muted: boolean;
  difficulty: DifficultyMode;
  customBgmUrl: string;
}

export interface HudSnapshot {
  phase: GamePhase;
  mode: GameMode;
  difficulty: DifficultyMode;
  day: number;
  timeRemaining: number;
  shiftDuration: number;
  money: number;
  shiftEarnings: number;
  reputation: number;
  combo: number;
  maxCombo: number;
  feverTimer: number;
  rainIntensity: number;
  powerDim: number;
  flourStock: number;
  maxFlourStock: number;
  activeEvent: ActiveEventState | null;
  fryers: FryerSlot[];
  plating: PlatedItem[];
  selectedPlatingIndex: number;
  sausages: SausageRollerState;
  drinks: Record<'plum_juice' | 'lemon_tea', DrinkSlot>;
  customers: Array<CustomerEntity | null>;
  pigeon: PigeonState;
  helperAnimTimer: number;
  helperSpeech: string;
  upgrades: Record<UpgradeId, number>;
  hitstopTimer: number;
  shakeTimer: number;
  shakeIntensity: number;
  serveCount: number;
  lostCount: number;
  perfectCount: number;
  rushWaveCounter: number;
  tutorialHint: string;
}

export type HitboxAction =
  | { type: 'prep_fried'; food: FriedFoodKind }
  | { type: 'refill_flour' }
  | { type: 'pull_fryer'; index: number }
  | { type: 'select_plated'; index: number }
  | { type: 'trash_plated'; index: number }
  | { type: 'season'; seasoning: SeasoningKind }
  | { type: 'make_burger' }
  | { type: 'grab_sausage' }
  | { type: 'pour_drink'; kind: 'plum_juice' | 'lemon_tea' }
  | { type: 'serve_customer'; slotIndex: number }
  | { type: 'shoo_pigeon' }
  | { type: 'toggle_mute' }
  | { type: 'toggle_pause' }
  | { type: 'open_settings' };

export interface HitboxRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  action: HitboxAction;
  label?: string;
}
