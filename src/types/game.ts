/**
 * Core shared types for 《正新鸡排：像素深夜摊》 v5.0
 * Balatro × Raccoon Coin Pusher Edition:
 * Wave-Queue Mode + Manual Close Shift + 4 Full-Screen Pixel Spectacle Ultimates
 * + Order-of-Magnitude Progression (百→千→万→十万→百万→亿) + Rule-Rewriting Bosses
 * + Physics Coin Waterfall + Evolving On-Fire Revenue Bar + Positive Frenzy Overclock.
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

/** Heat ladder 0..3 for Meta replayability */
export type HeatLevel = 0 | 1 | 2 | 3;

export type SimSpeed = 1 | 1.5;

export type GamePhase =
  | 'title'
  | 'playing'
  | 'paused'
  | 'settlement'
  | 'draft'
  | 'shop'
  | 'contract'
  | 'run_over';

export type LayoutOrientation = 'landscape' | 'portrait';

export type FryerQuality = 'raw' | 'good' | 'perfect' | 'overcooked' | 'burnt';

export interface FryWindow {
  goodStart: number;
  perfectStart: number;
  perfectEnd: number;
  goodEnd: number;
  burnAt: number;
}

export interface FryerSlot {
  id: number;
  unlocked: boolean;
  food: FriedFoodKind | null;
  progress: number;
  elapsed: number;
  duration: number;
  quality: FryerQuality;
  dropAnim: number;
  chainFlash?: number;
}

export interface PlatedItem {
  id: number;
  food: FriedFoodKind | 'burger';
  quality: 'good' | 'perfect' | 'overcooked';
  seasoning: SeasoningKind | null;
  phoenixCrisp?: boolean;
  bonusFree?: boolean;
  popAnim: number;
  matched?: boolean;
}

export interface DrinkSlot {
  kind: 'plum_juice' | 'lemon_tea';
  unlocked: boolean;
  fillProgress: number;
  pouring: boolean;
  readyCount: number;
  maxReady: number;
}

export interface SausageRollerState {
  unlocked: boolean;
  readyCount: number;
  maxCount: number;
  cookProgress: number;
}

export interface OrderRequirement {
  food: FoodKind;
  seasoning: SeasoningKind | null;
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
  | 'critic'
  | 'boss_student'
  | 'boss_overtime'
  | 'boss_rascal';

export type CustomerMood = 'happy' | 'waiting' | 'impatient' | 'ecstatic' | 'angry';

export interface CustomerEntity {
  id: number;
  slotIndex: number;
  archetype: CustomerArchetypeId;
  name: string;
  title: string;
  orderName: string;
  isHiddenCombo: boolean;
  isRainCustomer: boolean;
  isBossUnit?: boolean;
  hookedStacks?: number;
  aromaFlashTimer?: number;
  swapTimer?: number;
  swapFlashTimer?: number;
  grudgeFlashTimer?: number;
  healFlashTimer?: number;
  items: OrderRequirement[];
  patience: number;
  maxPatience: number;
  mood: CustomerMood;
  dialogue: string;
  baseReward: number;
  tipMultiplier: number;
  reputationReward: number;
  enterAnim: number;
  leaveAnim: number;
  leaving: boolean;
  satisfied: boolean;
  pulseTimer: number;
}

export type RandomEventId =
  | 'pigeon_thief'
  | 'night_rain'
  | 'delivery_rush'
  | 'vlogger_spotlight'
  | 'power_flicker'
  | 'patrol_uncle'
  | 'inspection_audit';

export interface ActiveEventState {
  id: RandomEventId;
  name: string;
  subtitle: string;
  remaining: number;
  duration: number;
  bannerTimer: number;
}

/** 🕵️ Optional high-stakes bonus inspection event (never locks automation!) */
export interface InspectionAuditState {
  active: boolean;
  remaining: number;
  duration: number;
  strikes: number;
  maxStrikes: number;
  fineTotal: number;
}

/** 🎬 Cinematic Bullet-Time Slow-Motion State (0.45s real-time with 6s cooldown) */
export interface BulletTimeState {
  active: boolean;
  timer: number;
  duration: number;
  timeScale: number;
  zoom: number;
  shockwaveProgress: number;
  bannerTitle: string;
  bannerSub: string;
  color: string;
  cooldown: number;
}

/**
 * 🎆 Four Signature Full-Screen Pixel Spectacle Ultimates (2.8–3.4s Full-Stage Takeover!)
 * 1. golden_oil_tower    - 🔥 爆油流《黄金油龙 · 冲天爆塔》
 * 2. chili_street_takeover - 🌶️ 香气传染流《魔鬼辣浪 · 整街沦陷》
 * 3. hundred_pigeon_raid - 🕊️ 鸽王宠物流《百鸽朝凤 · 狂掠金街》
 * 4. aurora_chip_nuke    - 🧋 冰火套餐流《冰火极光 · 芯片核爆》
 */
export type SpectacleKind =
  | 'golden_oil_tower'
  | 'chili_street_takeover'
  | 'hundred_pigeon_raid'
  | 'aurora_chip_nuke';

export interface SpectacleDefinition {
  kind: SpectacleKind;
  archetype: RogueArchetype;
  name: string;
  shortName: string;
  icon: string;
  duration: number;
  accentColor: string;
  secondaryColor: string;
  tagline: string;
}

export interface SpectacleState {
  active: boolean;
  kind: SpectacleKind;
  title: string;
  tagline: string;
  /** Elapsed time 0..duration (runs in real-time, never cut off by wave end!) */
  elapsed: number;
  duration: number;
  /** Discrete step progress (e.g. tower layer 0..9, contagion stage 0..8, pigeon waves 0..6, chip slam index 0..6) */
  step: number;
  maxSteps: number;
  /** Live escalating spectacle multiplier (×2 -> ×5 -> ×12 -> ×30 / ×50!) */
  currentMult: number;
  /** Accumulated payout awarded across this spectacle */
  accumulatedPayout: number;
  /** Coin particles in the final burst, based on active cards at launch. */
  climaxCoins: number;
  /** Climax explosion fired flag (around 80% progress) */
  climaxFired: boolean;
  /** Chip IDs flying into center line for aurora_chip_nuke (or featured deck cards) */
  featuredCards: Array<{ id: RogueCardId; level: number; multContribution: number }>;
  /** City skyline red infection ratio 0..1 for chili_street_takeover */
  streetRedness: number;
}

export interface PigeonState {
  active: boolean;
  phase: 'swooping' | 'stealing' | 'shooed' | 'escaped';
  timer: number;
  maxStealTime: number;
  xNorm: number;
  yNorm: number;
  targetPlatedId: number | null;
}

export interface PigeonSquadState {
  workers: number;
  kingEvolved: boolean;
  kingTier: number;
  working: boolean;
  workProgress: number;
  lastActionText: string;
  actionFlashTimer: number;
}

export interface RascalMischiefState {
  active: boolean;
  phase: 'incoming' | 'mischief' | 'flicked' | 'struck';
  targetStation: 'flour' | 'fryer';
  targetFryerIndex: number;
  timer: number;
  maxTime: number;
  xNorm: number;
  yNorm: number;
  taunt: string;
}

export type BossId = 'college_horde' | 'overtime_workers' | 'rascal_frenzy';

export interface BossDefinition {
  id: BossId;
  night: number;
  act: 1 | 2 | 3;
  name: string;
  subtitle: string;
  tagline: string;
  /** Crisp Rule-Rewrite rule banner displayed during Boss night & Contract preview */
  ruleTitle: string;
  ruleDesc: string;
  mechanicHint: string;
  phase2Title: string;
  phase2Hint: string;
  baseTarget: number;
  unlocksCardId: RogueCardId;
  color: string;
  accent: string;
}

export interface BossState {
  id: BossId;
  name: string;
  subtitle: string;
  ruleTitle: string;
  ruleDesc: string;
  mechanicHint: string;
  empoweredTier: number;
  /** Boss revenue progress vs target (= shiftEarnings vs nightQuota!) */
  progress: number;
  target: number;
  phase: 1 | 2;
  phase2Title: string;
  phase2Hint: string;
  phase2BannerTimer: number;
  phase2Timer: number;
  defeated: boolean;
  introTimer: number;
  dormChain: number;
  dormPartyFlash: number;
  grudge: number;
  grudgeAlertTimer: number;
  mischiefCleared: number;
  flavorSwaps: number;
  /** Boss 3 Rule Rewrite: seals 1 random card every 4 served orders! */
  sealedCardId: RogueCardId | null;
  sealedServesRemaining: number;
  servesUntilNextSeal: number;
}

export type RogueArchetype = 'blaze' | 'spice' | 'side' | 'curse' | 'flex';

export type CardRarity = 'common' | 'rare' | 'legendary' | 'cursed';

export type RogueCardId =
  | 'blaze_overclock'
  | 'blaze_razor_edge'
  | 'blaze_chain_explosion'
  | 'blaze_flash_fry'
  | 'blaze_phoenix_oil'
  | 'spice_devil_fever'
  | 'spice_plum_soothe'
  | 'spice_contagion'
  | 'spice_double_dust'
  | 'spice_king_formula'
  | 'side_sausage_tycoon'
  | 'side_iced_combo'
  | 'side_pigeon_bounty'
  | 'side_king_turbo'
  | 'side_burger_empire'
  | 'side_chaos_tamer'
  | 'curse_glass_patience'
  | 'curse_inferno_vat'
  | 'curse_spicy_tyrant'
  | 'curse_greed_bell'
  | 'flex_combo_surge'
  | 'flex_rain_gold'
  | 'flex_express_bag'
  | 'flex_midas_tray';

export interface RogueCardDef {
  id: RogueCardId;
  name: string;
  archetype: RogueArchetype;
  chainRole: 'core' | 'trigger' | 'multiplier' | 'cursed';
  rarity: CardRarity;
  icon: string;
  shortTag: string;
  desc: string;
  levelDescs: [string, string, string];
  shopPrice: number;
  riskNote?: string;
  maxStacks: number;
  bossUnlock?: BossId;
}

export interface DraftState {
  options: RogueCardId[];
  rerollCount: number;
  freeRerollsLeft: number;
  rerollCost: number;
  pickedCardId: RogueCardId | null;
}

export type TacticalItemId =
  | 'anti_burn_gel'
  | 'temp_delivery_pass'
  | 'double_wealth_charm'
  | 'emergency_soda';

export interface TacticalItemDef {
  id: TacticalItemId;
  name: string;
  icon: string;
  cost: number;
  shortEffect: string;
  desc: string;
}

export type PriceBoostId =
  | 'cutlet_price'
  | 'fry_sides_price'
  | 'burger_price'
  | 'sides_drinks_price'
  | 'spice_crit_price';

export interface PriceBoostDef {
  id: PriceBoostId;
  name: string;
  icon: string;
  baseCost: number;
  costStep: number;
  costGrowth: number;
  effectPerLevel: string;
  desc: string;
}

export interface ShopCardOffer {
  cardId: RogueCardId;
  price: number;
  sold: boolean;
}

export interface ShopMarketState {
  cardOffers: ShopCardOffer[];
  rerollCount: number;
  rerollCost: number;
  boughtTacticals: TacticalItemId[];
}

export type NightContractId =
  | 'calm_lantern'
  | 'storm_flicker'
  | 'chili_fiesta'
  | 'pigeon_revenge'
  | 'rider_blitz'
  | 'vlogger_night'
  | 'inferno_rush'
  | 'king_parade'
  | 'boss_standard'
  | 'boss_overdrive';

export interface NightContractDef {
  id: NightContractId;
  name: string;
  icon: string;
  isBossContract?: boolean;
  riskLabel: string;
  rewardLabel: string;
  tipBonus: number;
  rareChanceBonus: number;
  flatClearBonus: number;
  starEmblemBonus: number;
  extraFreeReroll?: number;
  healHeartOnClear?: boolean;
}

export interface ContractOfferState {
  nextDay: number;
  isBossNight: boolean;
  bossId: BossId | null;
  options: [NightContractId, NightContractId];
}

export type StarterId =
  | 'classic_flame'
  | 'devil_recipe'
  | 'lucky_bell'
  | 'midnight_gambler';

export interface StarterDef {
  id: StarterId;
  name: string;
  title: string;
  icon: string;
  archetypeHint: string;
  desc: string;
  perks: string[];
  unlockCost: number;
}

export type MetaTalentId =
  | 'free_reroll'
  | 'starting_cash'
  | 'rarity_luck'
  | 'extra_heart'
  | 'emblem_boost';

export interface MetaTalentDef {
  id: MetaTalentId;
  name: string;
  icon: string;
  maxLevel: number;
  costs: number[];
  descPerLevel: string[];
}

export interface HeatDefinition {
  level: HeatLevel;
  name: string;
  badge: string;
  desc: string;
  patienceMult: number;
  quotaMult: number;
  bossTargetMult: number;
  heatRateMult: number;
  spawnSpeedMult: number;
  emblemBonusMult: number;
}

export type UpgradeId =
  | 'dual_fryer'
  | 'thermo_basket'
  | 'auto_seasoner'
  | 'helper_king'
  | 'neon_sign'
  | 'auto_fryer_arm'
  | 'smart_conveyor'
  | 'unlock_drumstick_nuggets'
  | 'unlock_burger'
  | 'unlock_sausage'
  | 'unlock_drinks'
  | 'unlock_combos';

export interface UpgradeDefinition {
  id: UpgradeId;
  name: string;
  category: 'equipment' | 'menu' | 'automation';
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
  | { type: 'crit_burst' }
  | { type: 'chain_trigger'; step: number }
  | { type: 'oil_chain_pop'; chainCount: number }
  | { type: 'overclock_ignite' }
  | { type: 'spectacle_start'; kind: SpectacleKind }
  | { type: 'spectacle_tick'; step: number; kind: SpectacleKind }
  | { type: 'spectacle_climax'; kind: SpectacleKind }
  | { type: 'coin_vacuum_ping'; step: number }
  | { type: 'revenue_fire_up'; tier: 1 | 2 | 3 }
  | { type: 'card_seal' }
  | { type: 'wave_clear' }
  | { type: 'inspection_start' }
  | { type: 'inspection_pass' }
  | { type: 'inspection_fail' }
  | { type: 'boss_phase2' }
  | { type: 'bullet_time_boom' }
  | { type: 'takeout_fly' }
  | { type: 'card_sell' }
  | { type: 'aroma_wave' }
  | { type: 'pigeon_recruit'; evolvedKing?: boolean }
  | { type: 'firework_avalanche'; intensity: number }
  | { type: 'ult_ready' }
  | { type: 'ult_activate' }
  | { type: 'card_starup'; level: number }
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
  | { type: 'rascal_swap' }
  | { type: 'rascal_flick' }
  | { type: 'grudge_zap' }
  | { type: 'heal_chime' }
  | { type: 'boss_intro'; bossId: BossId }
  | { type: 'boss_progress' }
  | { type: 'boss_clear' }
  | { type: 'draft_pick'; rarity: CardRarity }
  | { type: 'draft_reroll' }
  | { type: 'event_alert'; eventId: RandomEventId }
  | { type: 'fever_start' }
  | { type: 'upgrade_buy' }
  | { type: 'night_end'; rank: ShiftRank }
  | { type: 'ui_click' }
  | { type: 'error_buzz' };

export type VisualEffectEvent =
  | { type: 'flour_puff'; xNorm: number; yNorm: number }
  | { type: 'oil_splash'; fryerIndex: number }
  | { type: 'oil_chain_arc'; fromFryer: number; toFryer: number; mult: number }
  | { type: 'overclock_burst' }
  | { type: 'takeout_overflow'; platingIndex: number; payout: number; foodName: string }
  | { type: 'crisp_burst'; fryerIndex: number; perfect: boolean }
  | { type: 'season_dust'; platingIndex: number; color: string }
  | { type: 'aroma_wave'; fromSlot: number; toSlot: number; color: string; flavorLabel: string }
  | { type: 'burger_pop'; platingIndex: number }
  | { type: 'serve_arc'; customerSlot: number; reward: number; combo: number; perfect: boolean }
  | {
      type: 'chain_link';
      cardId: RogueCardId;
      targetKind: 'fryer' | 'customer' | 'counter' | 'pigeon';
      targetIndex: number;
      color: string;
      label?: string;
    }
  | {
      type: 'multiplier_avalanche';
      xNorm: number;
      yNorm: number;
      base: number;
      factors: number[];
      total: number;
      tag: string;
    }
  | { type: 'coin_waterfall'; xNorm: number; yNorm: number; count: number; valuePerCoin?: number }
  | { type: 'firework_burst'; xNorm: number; yNorm: number; color: string }
  | { type: 'ult_burst' }
  | { type: 'card_sealed_fx'; cardId: RogueCardId }
  | { type: 'floating_text'; xNorm: number; yNorm: number; text: string; color: string; big?: boolean }
  | { type: 'feathers'; xNorm: number; yNorm: number }
  | { type: 'burnt_smoke'; fryerIndex: number }
  | { type: 'helper_action'; text: string }
  | { type: 'coin_shower'; xNorm: number; yNorm: number; count: number }
  | { type: 'grudge_pulse'; customerSlot: number }
  | { type: 'heal_wave'; xNorm: number; yNorm: number }
  | { type: 'rascal_bonk'; xNorm: number; yNorm: number };

export type ShiftRank = 'S' | 'A' | 'B' | 'C';

export interface ShiftSummary {
  day: number;
  act: 1 | 2 | 3 | 4;
  mode: GameMode;
  difficulty: DifficultyMode;
  heat: HeatLevel;
  grossIncome: number;
  tipIncome: number;
  eventBonus: number;
  contractBonus: number;
  wastePenalty: number;
  netProfit: number;
  supplyAward: number;
  nightQuota: number;
  quotaMet: boolean;
  revenueRatio: number; // e.g. 2.4 = 240%
  heartsRemaining: number;
  maxHearts: number;
  heartDelta: number;
  customersServed: number;
  customersLost: number;
  perfectPulls: number;
  maxCombo: number;
  chainTriggers: number;
  spectaclesFired: number;
  takeoutClears: number;
  reputationDelta: number;
  rank: ShiftRank;
  diaryLine: string;
  newAchievements: string[];
  bossId: BossId | null;
  bossDefeated: boolean;
  unlockedLegendaryCard: RogueCardId | null;
  storyCompleted: boolean;
  runFailed: boolean;
}

export interface RunOverSummary {
  victory: boolean;
  canContinueEndless: boolean;
  starterId: StarterId;
  heat: HeatLevel;
  nightsCleared: number;
  reachedDay: number;
  bossesDefeated: BossId[];
  maxCombo: number;
  totalServed: number;
  totalMoneyEarned: number;
  emblemsFromNights: number;
  emblemsFromBosses: number;
  emblemsFromCombo: number;
  emblemsFromContractsAndHeat: number;
  totalEmblemsEarned: number;
  newStarEmblemBalance: number;
  newlyUnlockedLegendaries: RogueCardId[];
  cardsCollected: Array<{ id: RogueCardId; stacks: number }>;
}

export interface ActiveRunSave {
  active: boolean;
  mode: GameMode;
  starterId: StarterId;
  heat: HeatLevel;
  day: number;
  money: number;
  reputation: number;
  hearts: number;
  maxHearts: number;
  upgrades: Record<UpgradeId, number>;
  cards: Partial<Record<RogueCardId, number>>;
  priceBoosts: Record<PriceBoostId, number>;
  activeTacticals: TacticalItemId[];
  pigeonWorkers: number;
  pigeonKingTier: number;
  activeContract: NightContractId | null;
  bossesDefeated: BossId[];
  runMaxCombo: number;
  runTotalServed: number;
  runTotalEarned: number;
  runContractEmblems: number;
  pendingStep: 'playing' | 'draft' | 'shop' | 'contract';
  draftState: DraftState | null;
  shopMarket: ShopMarketState | null;
  contractOffer: ContractOfferState | null;
}

export interface MetaData {
  starEmblems: number;
  totalEmblemsEarned: number;
  unlockedStarters: StarterId[];
  selectedStarter: StarterId;
  unlockedLegendaries: RogueCardId[];
  defeatedBossesEver: BossId[];
  talents: Record<MetaTalentId, number>;
  selectedHeat: HeatLevel;
  highestHeatCleared: number;
  runsCompleted: number;
  runsPlayed: number;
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
  autoUltimate: boolean;
  difficulty: DifficultyMode;
  customBgmUrl: string;
  meta: MetaData;
  activeRun: ActiveRunSave | null;
}

export interface BuildSummary {
  starterId: StarterId;
  heat: HeatLevel;
  activeContract: NightContractId | null;
  cards: Array<{ id: RogueCardId; stacks: number; sealed?: boolean }>;
  usedCardSlots: number;
  maxCardSlots: number;
  totalCards: number;
  archetypeCounts: Record<RogueArchetype, number>;
  dominantArchetype: RogueArchetype | null;
  activeSpectacleKind: SpectacleKind;
  upgrades: Record<UpgradeId, number>;
  priceBoosts: Record<PriceBoostId, number>;
  activeTacticals: TacticalItemId[];
  pigeonWorkers: number;
  pigeonKingTier: number;
}

export interface ChainRuntimeState {
  oilChainMult: number;
  oilChainTimer: number;
  smokeStacks: number;
  freshStacks: number;
  totalHookedOnField: number;
  chainTriggerCount: number;
  barCards: Array<{
    id: RogueCardId;
    level: number;
    glowTimer: number;
    sealed?: boolean;
  }>;
}

export interface HudSnapshot {
  phase: GamePhase;
  mode: GameMode;
  difficulty: DifficultyMode;
  heat: HeatLevel;
  starterId: StarterId;
  day: number;
  act: 1 | 2 | 3 | 4;
  dayTitle: string;
  /** Wave-Queue Mode (NO stopwatch!) */
  queueRemaining: number; // customers not yet spawned
  queueActive: number; // customers currently at stall
  queueTotal: number; // total customers this night
  shiftReadyToClose: boolean; // true once wave cleared & spectacles finished -> manual close button!
  simSpeed: SimSpeed; // 1 or 1.5
  /** Elapsed shift seconds (purely informational / animation clock) */
  shiftElapsed: number;
  money: number; // 进货金, carried between nights
  runRevenue: number; // total sales including the live shift
  shiftEarnings: number;
  nightQuota: number;
  /** Top Revenue Bar fire tier: 0 (<100%), 1 (100% Gold), 2 (200% Blue Flame), 3 (500% Purple-Gold Lightning!) */
  revenueFireTier: 0 | 1 | 2 | 3;
  hearts: number;
  maxHearts: number;
  reputation: number;
  combo: number;
  maxCombo: number;
  feverTimer: number;
  ultCharge: number;
  autoUltimate: boolean;
  ultActiveTimer: number;
  /** Active Spectacle Ultimate corresponding to player's dominant archetype */
  activeSpectacleKind: SpectacleKind;
  spectacle: SpectacleState | null;
  /** 🔥 Positive Frenzy Overclock Gauge (0..100 -> auto-ignites 8s 超频爆金态! Zero punishment!) */
  frenzyHeat: number;
  overclockTimer: number;
  inspection: InspectionAuditState;
  bulletTime: BulletTimeState;
  usedCardSlots: number;
  maxCardSlots: number;
  takeoutCount: number;
  chain: ChainRuntimeState;
  pigeonSquad: PigeonSquadState;
  activeTacticals: TacticalItemId[];
  priceBoosts: Record<PriceBoostId, number>;
  shopMarket: ShopMarketState | null;
  autoArmAnimTimer: number;
  autoArmTargetFryer: number;
  conveyorAnimPhase: number;
  rainIntensity: number;
  powerDim: number;
  flourStock: number;
  maxFlourStock: number;
  activeEvent: ActiveEventState | null;
  activeContract: NightContractId | null;
  boss: BossState | null;
  rascal: RascalMischiefState;
  rascals: [RascalMischiefState, RascalMischiefState];
  draft: DraftState | null;
  contractOffer: ContractOfferState | null;
  cards: Partial<Record<RogueCardId, number>>;
  totalCardCount: number;
  starEmblems: number;
  fryWindow: FryWindow;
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
  | { type: 'smart_prep' }
  | { type: 'smart_space' }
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
  | { type: 'flick_rascal'; index?: number }
  | { type: 'activate_ult' }
  | { type: 'close_shift' }
  | { type: 'toggle_speed' }
  | { type: 'toggle_mute' }
  | { type: 'toggle_pause' }
  | { type: 'open_settings' }
  | { type: 'open_build' };

export interface HitboxRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  action: HitboxAction;
  label?: string;
}
