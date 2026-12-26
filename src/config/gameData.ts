import type {
  AchievementDef,
  BossDefinition,
  BossId,
  CustomerArchetypeDef,
  CustomerArchetypeId,
  FoodDefinition,
  FoodKind,
  HeatDefinition,
  HeatLevel,
  HiddenComboDefinition,
  MetaTalentDef,
  MetaTalentId,
  NightContractDef,
  NightContractId,
  PriceBoostDef,
  PriceBoostId,
  RogueCardDef,
  RogueCardId,
  SeasoningDefinition,
  SeasoningKind,
  SpectacleDefinition,
  SpectacleKind,
  StarterDef,
  StarterId,
  TacticalItemDef,
  TacticalItemId,
  UpgradeDefinition,
  UpgradeId,
} from '../types/game';
import { MAX_SAFE_GAME_MONEY } from './format';

/** Balatro-style core Rogue-like card deck limit (upgrades Lv.1->3 do not take extra slots!) */
export const MAX_CORE_CARD_SLOTS = 6;

/**
 * Balatro-grade Order-of-Magnitude Bounded Economy Caps:
 * Supports organic scaling across 百 -> 千 -> 万 -> 十万 -> 百万 -> 亿
 * while mathematically preventing e+116 scientific notation overflow!
 */
export const ECONOMY_CAPS = {
  maxBaseDishValue: 900,
  maxCoreMult: 140.0, // Multiplicative xMult synergy of up to 6 Lv.3 Gold cards!
  maxChainMult: 48.0, // Active Oil Chain / Aroma Hooked / Ice-Fire / Pigeon Aura!
  maxBurstMult: 22.0, // Combo + Overclock Frenzy + Boss Rule x2.5/x3 + Wealth Charm!
  maxTotalMult: 40_000.0, // Enables Millions/Hundreds of Millions in Endless without e+ overflow!
  maxSingleOrderPayout: 500_000_000, // ¥5亿 single-serve hard ceiling
  maxSpectaclePayout: 2_000_000_000, // ¥20亿 single-spectacle hard ceiling
  maxFireworkBonus: 120_000_000,
  maxPigeonRainBonus: 15_000_000,
  maxGreedInterestMult: 2.5, // Lv.3 curse_greed_bell caps cleanly at ×2.5 (never self-explodes!)
  maxMoneyCap: MAX_SAFE_GAME_MONEY, // ¥9999.99亿 hard wallet cap
} as const;

export const SUPPLY_BONUS = { quota: 50, combo: 30, star: 10 } as const;
export const PIGEON_WORK_SECONDS = 8;

export function getBaseSupply(day: number): number {
  return 140 + 10 * Math.min(day, 16) ** 2;
}

// Shop progression is independent of revenue. A strong opening can fund
// a second fryer or a rare card. Saving for the whole line takes several nights.
export function getSupplyAward(
  day: number,
  quotaMet: boolean,
  maxCombo: number,
  contractStars: number,
): number {
  const clearBonus = quotaMet ? SUPPLY_BONUS.quota + contractStars * SUPPLY_BONUS.star : 0;
  return getBaseSupply(day) + clearBonus + (maxCombo >= 5 ? SUPPLY_BONUS.combo : 0);
}

export function getCardSellRefund(cardId: RogueCardId, stacks: number): number {
  const def = ROGUE_CARD_MAP[cardId];
  if (!def || stacks <= 0) return 0;
  return Math.max(30, Math.round(def.shopPrice * stacks * 0.6));
}

// This only sets the number of particles, never the actual revenue or shop balance.
export const MAX_CLIMAX_COINS = 168;
export const COINS_PER_CARD_LEVEL = 12;

export function getClimaxCoinCount(activeLevels: number): number {
  return Math.min(MAX_CLIMAX_COINS, 48 + COINS_PER_CARD_LEVEL * Math.max(0, activeLevels - 1));
}

/** Four Signature Full-Screen Pixel Spectacle Ultimates (2.8–3.4s!) */
export const SPECTACLE_DEFINITIONS: Record<SpectacleKind, SpectacleDefinition> = {
  golden_oil_tower: {
    kind: 'golden_oil_tower',
    archetype: 'blaze',
    name: '黄金油龙 · 冲天爆塔',
    shortName: '冲天爆塔',
    icon: '🐉',
    duration: 3.2,
    accentColor: '#FFE41E',
    secondaryColor: '#FF7024',
    tagline: '三锅金油冲天，螺旋堆塔倍率狂飙 ×30，塔顶轰爆金币瀑布！',
  },
  chili_street_takeover: {
    kind: 'chili_street_takeover',
    archetype: 'spice',
    name: '魔鬼辣浪 · 整街沦陷',
    shortName: '整街沦陷',
    icon: '🌶️',
    duration: 3.2,
    accentColor: '#FF3B6B',
    secondaryColor: '#C25BFF',
    tagline: '紫红辣雾席卷全街高楼，食客疯狂增殖 🌶️×8 免费辣鸡块连环轰炸！',
  },
  hundred_pigeon_raid: {
    kind: 'hundred_pigeon_raid',
    archetype: 'side',
    name: '百鸽朝凤 · 狂掠金街',
    shortName: '百鸽掠金',
    icon: '🦅',
    duration: 3.1,
    accentColor: '#FFD166',
    secondaryColor: '#FFFFFF',
    tagline: '金冠鸽王一声长鸣，数十只打工鸽高速俯冲横扫全屏精准空投爆金！',
  },
  aurora_chip_nuke: {
    kind: 'aurora_chip_nuke',
    archetype: 'flex',
    name: '冰火极光 · 芯片核爆',
    shortName: '芯片核爆',
    icon: '🌌',
    duration: 3.4,
    accentColor: '#38E2F2',
    secondaryColor: '#D678FF',
    tagline: '紫金像素极光划破夜空，已装流派芯片排成一字逐张撞击累乘 ×50！',
  },
};

export const FOODS: Record<FoodKind, FoodDefinition> = {
  cutlet: {
    kind: 'cutlet',
    name: '招牌正新大鸡排',
    shortName: '大鸡排',
    category: 'fried',
    price: 20,
    fryDuration: 5.4,
    needsSeasoning: true,
    hotkey: 'Q',
  },
  drumstick: {
    kind: 'drumstick',
    name: '鸡王黄金炸鸡腿',
    shortName: '炸鸡腿',
    category: 'fried',
    price: 18,
    fryDuration: 4.9,
    needsSeasoning: true,
    unlockUpgrade: 'unlock_drumstick_nuggets',
    hotkey: 'W',
  },
  nuggets: {
    kind: 'nuggets',
    name: '鸡王香酥鸡块',
    shortName: '香酥鸡块',
    category: 'fried',
    price: 16,
    fryDuration: 4.2,
    needsSeasoning: true,
    unlockUpgrade: 'unlock_drumstick_nuggets',
    hotkey: 'E',
  },
  burger: {
    kind: 'burger',
    name: '招牌香辣鸡腿堡',
    shortName: '鸡腿堡',
    category: 'burger',
    price: 30,
    fryDuration: 0,
    needsSeasoning: false,
    unlockUpgrade: 'unlock_burger',
    hotkey: 'B',
  },
  sausage: {
    kind: 'sausage',
    name: '正新脆皮烤肠',
    shortName: '烤肠',
    category: 'side',
    price: 10,
    fryDuration: 0,
    needsSeasoning: false,
    unlockUpgrade: 'unlock_sausage',
    hotkey: 'R',
  },
  plum_juice: {
    kind: 'plum_juice',
    name: '冰镇酸梅汤',
    shortName: '酸梅汤',
    category: 'drink',
    price: 11,
    fryDuration: 0,
    needsSeasoning: false,
    unlockUpgrade: 'unlock_drinks',
    hotkey: 'T',
  },
  lemon_tea: {
    kind: 'lemon_tea',
    name: '手打冻柠檬茶',
    shortName: '冻柠茶',
    category: 'drink',
    price: 12,
    fryDuration: 0,
    needsSeasoning: false,
    unlockUpgrade: 'unlock_drinks',
    hotkey: 'Y',
  },
};

export const SEASONINGS: Record<SeasoningKind, SeasoningDefinition> = {
  salt_pepper: {
    kind: 'salt_pepper',
    name: '经典椒盐',
    shortName: '椒盐',
    color: '#e6dcc8',
    accent: '#9c8c74',
    hotkey: 'J',
    bonusTip: 3,
  },
  cumin: {
    kind: 'cumin',
    name: '浓香孜然',
    shortName: '孜然',
    color: '#d99838',
    accent: '#8c5319',
    hotkey: 'K',
    bonusTip: 3,
  },
  devil_chili: {
    kind: 'devil_chili',
    name: '魔鬼劲辣',
    shortName: '魔鬼辣',
    color: '#ff3b30',
    accent: '#990f0a',
    hotkey: 'L',
    bonusTip: 4,
  },
  plum_powder: {
    kind: 'plum_powder',
    name: '台式甘梅',
    shortName: '甘梅',
    color: '#d6789c',
    accent: '#7d304e',
    hotkey: 'U',
    bonusTip: 4,
  },
};

export const SEASONING_LIST: SeasoningKind[] = [
  'salt_pepper',
  'cumin',
  'devil_chili',
  'plum_powder',
];

export const HIDDEN_COMBOS: HiddenComboDefinition[] = [
  {
    id: 'midnight_king_feast',
    name: '深夜肥宅王炸套',
    items: [
      { food: 'cutlet', seasoning: 'salt_pepper' },
      { food: 'sausage', seasoning: null },
      { food: 'plum_juice', seasoning: null },
    ],
    bonusMultiplier: 1.45,
    requiredUpgrades: ['unlock_sausage', 'unlock_drinks', 'unlock_combos'],
  },
  {
    id: 'devil_night_king',
    name: '魔鬼辣夜宵王套',
    items: [
      { food: 'cutlet', seasoning: 'devil_chili' },
      { food: 'sausage', seasoning: null },
      { food: 'lemon_tea', seasoning: null },
    ],
    bonusMultiplier: 1.5,
    requiredUpgrades: ['unlock_sausage', 'unlock_drinks', 'unlock_combos'],
  },
  {
    id: 'chicken_king_bucket',
    name: '鸡王暴击全家套',
    items: [
      { food: 'burger', seasoning: null },
      { food: 'drumstick', seasoning: 'cumin' },
      { food: 'plum_juice', seasoning: null },
    ],
    bonusMultiplier: 1.55,
    requiredUpgrades: [
      'unlock_burger',
      'unlock_drumstick_nuggets',
      'unlock_drinks',
      'unlock_combos',
    ],
  },
  {
    id: 'crispy_duo_combo',
    name: '金脆双响夜摊套',
    items: [
      { food: 'cutlet', seasoning: 'cumin' },
      { food: 'nuggets', seasoning: 'plum_powder' },
    ],
    bonusMultiplier: 1.4,
    requiredUpgrades: ['unlock_drumstick_nuggets', 'unlock_combos'],
  },
];

/** Stall Equipment, Menu Unlocks, AND Automation God-Gear (prices tuned to magnitude economy!) */
export const UPGRADES: UpgradeDefinition[] = [
  {
    id: 'dual_fryer',
    name: '双联/三联猛火油锅',
    category: 'equipment',
    icon: '🔥',
    maxLevel: 2,
    costs: [110, 420],
    shortEffect: '解锁第 2 / 第 3 口热油锅（冲天爆塔 & 连环爆锅必备！）',
    descriptions: [
      '加装第 2 口不锈钢热油锅，双锅连爆效率翻倍！',
      '升级三联豪华炸炉，三口油锅鞭炮连炸停不下来！',
    ],
    visualChange: '摊位新增第 2 / 第 3 口冒泡金油锅',
  },
  {
    id: 'thermo_basket',
    name: '恒温金脆控温炸篮',
    category: 'equipment',
    icon: '🌡️',
    maxLevel: 3,
    costs: [95, 320, 1100],
    shortEffect: '金脆区加宽 + 狂热升温加速 + 防炸糊',
    descriptions: [
      '装上红字数显温控表，金黄脆点范围扩大 22%，狂热升温加快 +20%！',
      '恒温油循环系统，出锅加速 14%，更容易进入超频爆金态！',
      '大师级恒温金脆篮，完美应对 Boss 2 社畜精准金脆考验！',
    ],
    visualChange: '油锅加装红字 LED 控温仪与亮金炸篮',
  },
  {
    id: 'auto_seasoner',
    name: '旋风智能撒料架',
    category: 'equipment',
    icon: '✨',
    maxLevel: 2,
    costs: [140, 480],
    shortEffect: '撒料乘区加厚 / 起锅与新客进场即时自动补撒粉',
    descriptions: [
      '升级不锈钢悬吊撒料架，撒料单价额外 +¥6！',
      '旋风智能撒粉机：刚起锅及新客进场瞬间，台面现货即时自动匹配撒粉！',
    ],
    visualChange: '切配台上方升起炫酷金属撒料轨道',
  },
  {
    id: 'helper_king',
    name: '鸡王皇冠帮手 · 飞袋站',
    category: 'automation',
    icon: '👑',
    maxLevel: 3,
    costs: [180, 560, 1800],
    shortEffect: 'Lv1补粉收编鸽子 / Lv2自动冰饮烤肠 / Lv3全自动飞袋出餐站！',
    descriptions: [
      '戴王冠披红披风的正新鸡王站台帮忙！自动补粉、收编/拍走肥鸽并拦截熊孩子！',
      '鸡王大师模式：自动补满双缸冰饮并催旺烤肠滚轮，彻底解放双手！',
      '⚡【神装质变·鸡王飞袋出餐站】餐品齐备即自动撒粉并飞袋交付顾客，连击狂飙不止！',
    ],
    visualChange: '正新鸡王披风戴墨镜站台 → Lv.3 升级发光金冠飞袋发射台！',
  },
  {
    id: 'auto_fryer_arm',
    name: '金脆自动起锅机械臂',
    category: 'automation',
    icon: '🦾',
    maxLevel: 2,
    costs: [650, 2200],
    shortEffect: '⚡后期神装：达完美金脆自动“咔嚓”起锅并全触发爆油连锁',
    descriptions: [
      '⚡【自动化神装】油锅踏入完美金脆区自动“咔嚓”捞出入盘，满台自动转顺风外卖变现！',
      '⚡【黄金机械臂】自动起锅额外附加 ×1.35 机械金脆倍率，并自动瞬清焦炭！',
    ],
    visualChange: '油锅上方加装闪烁琥珀光的像素金属机械臂！',
  },
  {
    id: 'smart_conveyor',
    name: '智能按需下锅传送带',
    category: 'automation',
    icon: '⚙️',
    maxLevel: 2,
    costs: [850, 2800],
    shortEffect: '⚡后期神装：按【顾客缺口】精准防堵自动补炸生肉',
    descriptions: [
      '⚡【智能防堵传送带】实时核算在场缺口，仅在真正缺货时每 1.4 秒自动补炸，永不塞台！',
      '⚡【赛博高速传送带】每 0.55 秒极速免粉按需补锅，全自动印钞机彻底成型！',
    ],
    visualChange: '备料区与油锅之间架起运转发光的不锈钢传送带！',
  },
  {
    id: 'neon_sign',
    name: '霓虹灯箱与雨棚翻新',
    category: 'equipment',
    icon: '🏮',
    maxLevel: 3,
    costs: [130, 450, 1500],
    shortEffect: '全局营收 ×1.2 / ×1.45 / ×1.8，食客耐心大增',
    descriptions: [
      '翻新经典红黄灯箱招牌，点亮暖黄串灯，食客耐心 +18%，全局营收 ×1.20！',
      '加装「就爱这块·正新鸡排」闪烁霓虹字与红灯笼，全局营收 ×1.45！',
      '街角地标级鸡王皇冠霓虹门头！雨夜倒影拉满，全局营收 ×1.80！',
    ],
    visualChange: '小摊从简陋推车一步步变身街角霓虹地标！',
  },
  {
    id: 'unlock_sausage',
    name: '正新烤肠滚轮机',
    category: 'menu',
    icon: '🌭',
    maxLevel: 1,
    costs: [85],
    shortEffect: '解锁热卖烤肠（出主食自动顺手打包，零额外按键！）',
    descriptions: ['保温滚轮自动烤出脆皮烤肠，给顾客出餐时自动顺手打包匹配，丝毫不增操作负担！'],
    visualChange: '右侧台面新增旋转发光的脆皮烤肠滚轮机',
  },
  {
    id: 'unlock_drinks',
    name: '冰镇酸梅汤 & 冻柠茶机',
    category: 'menu',
    icon: '🧋',
    maxLevel: 1,
    costs: [110],
    shortEffect: '解锁双缸自动补杯冰饮（出餐自动顺手打包，冰火极光必备！）',
    descriptions: ['双缸冰饮桶自动持续补满冷饮杯，出餐自动顺手装袋，还能秒治社畜怨气！'],
    visualChange: '摊位旁摆上冒寒气的透明双缸冷饮机',
  },
  {
    id: 'unlock_drumstick_nuggets',
    name: '鸡王炸鸡腿 & 香酥鸡块备料盒',
    category: 'menu',
    icon: '🍗',
    maxLevel: 1,
    costs: [150],
    shortEffect: '解锁炸鸡腿 & 香酥鸡块（按 Q 智能按需下锅，无需死记按键）',
    descriptions: ['拓展经典炸鸡全家福，按 Q 或智能下锅会自动按订单补炸鸡腿与极速鸡块！'],
    visualChange: '备料台扩展三格不锈钢冷鲜备料槽',
  },
  {
    id: 'unlock_burger',
    name: '现烤鲜汉堡压板',
    category: 'menu',
    icon: '🍔',
    maxLevel: 1,
    costs: [240],
    shortEffect: '解锁高单价鸡腿堡（出餐自动把炸鸡压成汉堡打包！）',
    descriptions: ['高溢价招牌香辣鸡腿堡！给点堡顾客出餐时可自动把台面脆鸡压成汉堡一并装袋！'],
    visualChange: '切配台旁新增热腾腾的芝麻汉堡夹台',
  },
  {
    id: 'unlock_combos',
    name: '深夜隐藏套餐招牌',
    category: 'menu',
    icon: '⭐',
    maxLevel: 1,
    costs: [320],
    shortEffect: '解锁高溢价隐藏套餐（Boss 1 套餐倍率 ×2.5 爽翻天！）',
    descriptions: ['挂出老饕专属隐藏套餐木牌，触发超额套餐赏金与极光芯片核爆！'],
    visualChange: '棚檐下挂出发光「深夜隐藏套餐」手写黑板',
  },
];

export const UPGRADE_MAP: Record<UpgradeId, UpgradeDefinition> = Object.fromEntries(
  UPGRADES.map((u) => [u.id, u]),
) as Record<UpgradeId, UpgradeDefinition>;

/**
 * 24 Multiplicative Balatro-Style Chain Cards (6-slot deck, Lv.1->2->3 Gold Evolution!)
 * Each card contributes clean bounded xMult + chain triggers enabling 百→千→万→十万→百万破限!
 */
export const ROGUE_CARDS: RogueCardDef[] = [
  // 1. 🔥 爆油连环炸流 (Spectacle: 黄金油龙 · 冲天爆塔)
  {
    id: 'blaze_overclock',
    name: '爆油溅射芯',
    archetype: 'blaze',
    chainRole: 'core',
    rarity: 'common',
    icon: '🔥',
    shortTag: '爆油连环·核心',
    shopPrice: 120,
    desc: '完美起锅向相邻油锅溅射 +45% 熟度触发「连环爆锅」，爆油乘区飙升至 ×2.0 / ×3.5 / ×6.0！',
    levelDescs: [
      'Lv.1：完美起锅向相邻油锅溅射 +45% 熟度，熟透即自动「连环爆锅」弹起并叠 ×2.0 爆油乘区！',
      'Lv.2：溅射 +60% 熟度、油炸 +22%，连环爆锅乘区跃升至 ×3.5，狂热升温大涨！',
      'Lv.3 ★金卡质变：溅射波及全场油锅，连爆乘区飙至 ×6.0 且冲天爆塔奇观塔高 +3 层！',
    ],
    maxStacks: 3,
  },
  {
    id: 'blaze_chain_explosion',
    name: '爆油乘区炉',
    archetype: 'blaze',
    chainRole: 'multiplier',
    rarity: 'rare',
    icon: '💥',
    shortTag: '爆油连环·乘区',
    shopPrice: 260,
    desc: '核心乘区 ×1.8 / ×2.8 / ×4.5，且每次连环爆锅再把爆油乘区推高至上限 ×8.0！',
    levelDescs: [
      'Lv.1：全局核心乘区 ×1.8，每次连爆递增爆油乘区（×2.0 → ×3.5 → ×5.0）！',
      'Lv.2：核心乘区 ×2.8，爆油乘区上限扩至 ×8.0，第 3 次连爆狂喷金币瀑布！',
      'Lv.3 ★金卡质变：核心乘区 ×4.5，爆油乘区持续 8 秒不因出餐清零，油锅自动鞭炮连炸！',
    ],
    maxStacks: 3,
  },
  {
    id: 'blaze_flash_fry',
    name: '急火永动锅',
    archetype: 'blaze',
    chainRole: 'trigger',
    rarity: 'common',
    icon: '⚡',
    shortTag: '爆油连环·触发',
    shopPrice: 130,
    desc: '完美起锅/连爆时免粉按需自动补锅，并给核心乘区叠加 ×1.4 / ×2.0 / ×3.2！',
    levelDescs: [
      'Lv.1：核心乘区 ×1.4；完美起锅/连爆时免粉自动给空锅补炸急需食材（冷却 2s）！',
      'Lv.2：核心乘区 ×2.0；无冷却自动补锅且自带 25% 预热熟度，一溅就爆！',
      'Lv.3 ★金卡质变：核心乘区 ×3.2；自动补锅反哺全场在炸油锅 +20% 熟度并 +12% 狂热！',
    ],
    maxStacks: 3,
  },
  {
    id: 'blaze_razor_edge',
    name: '刀尖暴击锅',
    archetype: 'blaze',
    chainRole: 'multiplier',
    rarity: 'rare',
    icon: '⚔️',
    shortTag: '爆油连环·暴击',
    shopPrice: 250,
    desc: '完美金脆直接提供 ×2.2 / ×3.4 / ×5.2 超级暴击乘区 + 额外连击 + 大招疾速充能！',
    levelDescs: [
      'Lv.1：完美金脆享受 ×2.2 独立暴击乘区与 +1 额外连击（完美区微缩 10%）。',
      'Lv.2：消除收窄代价！完美暴击跃升至 ×3.4 并额外 +2 连击！',
      'Lv.3 ★金卡质变：完美暴击飙升至 ×5.2，每次暴击瞬间充能 +16% 奇观大招！',
    ],
    riskNote: 'Lv.1 完美判定区微缩 10%（Lv.2 起消除代价）',
    maxStacks: 3,
  },
  {
    id: 'blaze_phoenix_oil',
    name: '不死老油魂',
    archetype: 'blaze',
    chainRole: 'multiplier',
    rarity: 'legendary',
    icon: '🐦‍🔥',
    shortTag: 'Boss1 传奇',
    shopPrice: 480,
    desc: '炸糊自动涅槃为「黑金脆排」并赋予 ×2.8 / ×4.2 / ×6.5 传奇乘区 + 瞬发爆油狂热！',
    levelDescs: [
      'Lv.1：全局传奇乘区 ×2.8；炸糊免扣费直接捞出黑金脆排（视同完美）并触发 6s Fever！',
      'Lv.2：全局传奇乘区 ×4.2；完美起锅立即触发爆油溅射并瞬间狂飙 +25% 狂热！',
      'Lv.3 ★金卡质变：全局传奇乘区 ×6.5；起锅引爆全场油锅同步金脆涅槃！',
    ],
    maxStacks: 3,
    bossUnlock: 'college_horde',
  },

  // 2. 🌶️ 香气传染蔓延流 (Spectacle: 魔鬼辣浪 · 整街沦陷)
  {
    id: 'spice_contagion',
    name: '飘香传染波',
    archetype: 'spice',
    chainRole: 'core',
    rarity: 'common',
    icon: '💨',
    shortTag: '香气蔓延·核心',
    shopPrice: 120,
    desc: '出「魔鬼辣」或「甘梅」发射像素香气波同化全场口味，每层「上头」大幅飙升链乘区！',
    levelDescs: [
      'Lv.1：出魔鬼辣/甘梅发射香气波同化邻座并叠 1 层「上头」(每层 +45% 链乘区)！',
      'Lv.2：香气波横扫全场食客，每层上头升至 +70% 链乘区并全员回 +6s 耐心！',
      'Lv.3 ★金卡质变：传染触发二次回声再叠 2 层（上限 10 层，最高 ×10 链乘区）并自动撒粉！',
    ],
    maxStacks: 3,
  },
  {
    id: 'spice_devil_fever',
    name: '香气自动炸块',
    archetype: 'spice',
    chainRole: 'trigger',
    rarity: 'rare',
    icon: '🌶️',
    shortTag: '香气蔓延·永动',
    shopPrice: 260,
    desc: '核心乘区 ×1.8 / ×2.8 / ×4.4；每次香气传染免费炸出完美辣鸡块，Lv.3 自动飞袋永动！',
    levelDescs: [
      'Lv.1：核心乘区 ×1.8；每次传染/出魔鬼辣免费在台面生成已撒粉香酥鸡块并充能 Fever！',
      'Lv.2：核心乘区 ×2.8；免费鸡块升为「完美金脆」，每 2 单引爆 8s Fever！',
      'Lv.3 ★金卡质变：核心乘区 ×4.4；免费鸡块自动飞袋交付被传染食客，引发连锁整街沦陷！',
    ],
    maxStacks: 3,
  },
  {
    id: 'spice_plum_soothe',
    name: '甘梅回春气场',
    archetype: 'spice',
    chainRole: 'trigger',
    rarity: 'common',
    icon: '🌸',
    shortTag: '香气蔓延·倍增',
    shopPrice: 130,
    desc: '核心乘区 ×1.45 / ×2.1 / ×3.3；出甘梅/孜然全员回耐并疯狂倍增全场「上头层数」！',
    levelDescs: [
      'Lv.1：核心乘区 ×1.45；出甘梅/孜然全场回 +8s 耐心并给在场顾客叠加 +1 层上头！',
      'Lv.2：核心乘区 ×2.1；回 +12s 耐心、清社畜 30% 怨气并叠加 +2 层上头！',
      'Lv.3 ★金卡质变：核心乘区 ×3.3；每次回春让在场所有顾客「上头层数」直接翻倍！',
    ],
    maxStacks: 3,
  },
  {
    id: 'spice_double_dust',
    name: '旋风厚撒机',
    archetype: 'spice',
    chainRole: 'trigger',
    rarity: 'common',
    icon: '🧂',
    shortTag: '香气蔓延·增幅',
    shopPrice: 135,
    desc: '撒料单品享受 ×1.5 / ×2.3 / ×3.5 乘区；Lv.2 内置自动撒粉，Lv.3 起锅自动发射香气波！',
    levelDescs: [
      'Lv.1：撒料单品享 ×1.5 独立乘区，单次撒粉覆盖台面 2 份炸鸡。',
      'Lv.2：撒料单品享 ×2.3 乘区，内置起锅与新客进场自动精准撒粉！',
      'Lv.3 ★金卡质变：撒料单品享 ×3.5 乘区，自动撒粉瞬间主动向邻座喷出香气波！',
    ],
    maxStacks: 3,
  },
  {
    id: 'spice_king_formula',
    name: '鸡王秘制五香谱',
    archetype: 'spice',
    chainRole: 'multiplier',
    rarity: 'legendary',
    icon: '📜',
    shortTag: 'Boss2 传奇',
    shopPrice: 480,
    desc: '传奇乘区 ×2.8 / ×4.4 / ×6.8；任何已撒粉炸鸡万能匹配所有顾客并必定触发全场传染！',
    levelDescs: [
      'Lv.1：传奇乘区 ×2.8；已撒粉炸鸡万能完美匹配任意口味，全员回 +5s 耐心并必发香气波！',
      'Lv.2：传奇乘区 ×4.4；每次传染直接叠加 2 层上头，全场无脑出餐爽炸！',
      'Lv.3 ★金卡质变：传奇乘区 ×6.8；上头链倍率翻倍且魔鬼辣浪奇观收益再 ×1.5！',
    ],
    maxStacks: 3,
    bossUnlock: 'overtime_workers',
  },

  // 3. 🕊️ 鸽王宠物打工流 (Spectacle: 百鸽朝凤 · 狂掠金街)
  {
    id: 'side_pigeon_bounty',
    name: '鸽子收编令',
    archetype: 'side',
    chainRole: 'core',
    rarity: 'common',
    icon: '🕊️',
    shortTag: '鸽王打工·核心',
    shopPrice: 130,
    desc: `开摊和每次下锅后，鸽群打工 ${PIGEON_WORK_SECONDS} 秒，空投烤肠或鸡块。集齐 3 只进化金冠鸽王！`,
    levelDescs: [
      `Lv.1：拍鸽收编（每只 ×1.35）。下锅后打工 ${PIGEON_WORK_SECONDS} 秒，集齐 3 只进化金冠鸽王（×3.2 + 金币雨）！`,
      `Lv.2：自带 1 只打工鸽，肥鸽翻倍。每次下锅续工 ${PIGEON_WORK_SECONDS} 秒，鸽王 ×5.0，出餐爆金币！`,
      'Lv.3 ★金卡质变：立刻进化金冠鸽王（×8.0），每 3 秒自动送出一份备齐的订单，额外爆金！',
    ],
    maxStacks: 3,
  },
  {
    id: 'side_king_turbo',
    name: '鸡王招鸽哨',
    archetype: 'side',
    chainRole: 'trigger',
    rarity: 'rare',
    icon: '👑',
    shortTag: '鸽王打工·加速',
    shopPrice: 250,
    desc: '核心乘区 ×1.8 / ×2.9 / ×4.6；召唤鸡王帮手自动收编肥鸽与拦熊孩子，加速鸽群狂掠！',
    levelDescs: [
      'Lv.1：核心乘区 ×1.8；激活实习鸡王自动补粉+收编肥鸽+拦熊孩子，打工鸽效率 +45%！',
      'Lv.2：核心乘区 ×2.9；每次收编/拦截强化鸽王阶数，金币瀑布威力飙升！',
      'Lv.3 ★金卡质变：核心乘区 ×4.6；双王合璧——连击永不中断，出餐双发金币瀑布！',
    ],
    maxStacks: 3,
  },
  {
    id: 'side_chaos_tamer',
    name: '熊孩子克星哨',
    archetype: 'side',
    chainRole: 'multiplier',
    rarity: 'legendary',
    icon: '📣',
    shortTag: 'Boss3 传奇',
    shopPrice: 480,
    desc: '传奇乘区 ×2.8 / ×4.3 / ×6.6；皇冠金光秒拦熊孩子与肥鸽并直接扩编鸽王军团 + 大招充能！',
    levelDescs: [
      'Lv.1：传奇乘区 ×2.8；秒拦熊孩子与肥鸽，直接收编 1 只打工鸽并狂喷金币瀑布！',
      'Lv.2：传奇乘区 ×4.3；每次拦截全员回满 40% 耐心并立刻充满 +20% 奇观大招！',
      'Lv.3 ★金卡质变：传奇乘区 ×6.6；免疫 Boss 3 熊孩子封条干扰，百鸽朝凤奇观收益再 ×1.5！',
    ],
    maxStacks: 3,
    bossUnlock: 'rascal_frenzy',
  },

  // 4. 🧋 冰火套餐雪崩流 (Spectacle: 冰火极光 · 芯片核爆)
  {
    id: 'side_sausage_tycoon',
    name: '爆汁烤肠联动',
    archetype: 'side',
    chainRole: 'core',
    rarity: 'common',
    icon: '🌭',
    shortTag: '冰火雪崩·烟火',
    shopPrice: 125,
    desc: '解锁/极速烤肠滚轮；出主食自动飞出烤肠叠加「烟火」乘区层数，并提供 ×1.45 / ×2.1 / ×3.2！',
    levelDescs: [
      'Lv.1：核心乘区 ×1.45；解锁/2×加速烤肠，出主食自动联动叠 +1 层「烟火」(+25% 链倍率)！',
      'Lv.2：核心乘区 ×2.1；烤肠 3× 加速，出单 65% 触发赠肠暴击 +2 层烟火！',
      'Lv.3 ★金卡质变：核心乘区 ×3.2；每满 4 层烟火自动引爆「烟火大雪崩」金币瀑布！',
    ],
    maxStacks: 3,
  },
  {
    id: 'side_iced_combo',
    name: '冰火解腻引擎',
    archetype: 'side',
    chainRole: 'core',
    rarity: 'common',
    icon: '🧋',
    shortTag: '冰火雪崩·解腻',
    shopPrice: 130,
    desc: '解锁/极速自动冰饮；叠「解腻」层数并与「烟火」触发【冰火相乘】炸出十倍链乘区！',
    levelDescs: [
      'Lv.1：核心乘区 ×1.45；解锁/极速自动补杯冰饮，出单叠 +1 层「解腻」(+28% 链倍率并清怨气)！',
      'Lv.2：核心乘区 ×2.2；同时持有烟火与解腻触发【冰火相乘】(最高 ×10 链乘区)！',
      'Lv.3 ★金卡质变：核心乘区 ×3.4；冰火层数上限扩至 10 层，触发烟花立刻 +22% 大招充能！',
    ],
    maxStacks: 3,
  },
  {
    id: 'side_burger_empire',
    name: '厚切汉堡雪崩',
    archetype: 'side',
    chainRole: 'trigger',
    rarity: 'rare',
    icon: '🍔',
    shortTag: '冰火雪崩·大单',
    shopPrice: 245,
    desc: '核心乘区 ×1.8 / ×2.8 / ×4.3；解锁一键自动压堡（鸡块也能压堡），出汉堡连叠双层烟火！',
    levelDescs: [
      'Lv.1：核心乘区 ×1.8；解锁汉堡压板（出餐自动压堡），出堡立刻叠 +2 层「烟火」！',
      'Lv.2：核心乘区 ×2.8；鸡块也能压成爆浆堡！出堡叠 +2 烟火 +1 解腻！',
      'Lv.3 ★金卡质变：核心乘区 ×4.3；每次出汉堡直接引爆全屏冰火烟花并保留 65% 层数！',
    ],
    maxStacks: 3,
  },
  {
    id: 'flex_express_bag',
    name: '套餐烟花引爆器',
    archetype: 'flex',
    chainRole: 'multiplier',
    rarity: 'rare',
    icon: '🎆',
    shortTag: '冰火雪崩·终结',
    shopPrice: 265,
    desc: '核心乘区 ×1.9 / ×3.0 / ×4.8；多件组合单/隐藏大单引爆全屏乘区烟花与芯片核爆！',
    levelDescs: [
      'Lv.1：核心乘区 ×1.9；完成 ≥2 件组合单/隐藏大单引爆「全屏乘区烟花」额外大爆金！',
      'Lv.2：核心乘区 ×3.0；每第 3 单也能引爆乘区烟花，并自动返还裹粉！',
      'Lv.3 ★金卡质变：核心乘区 ×4.8；每次烟花同步加充 +18% 大招并让芯片核爆倍率 ×1.5！',
    ],
    maxStacks: 3,
  },

  // 5. 💀 高风险诅咒遗物 & 🌟 通用乘区牌
  {
    id: 'curse_glass_patience',
    name: '急性子夜市契约',
    archetype: 'curse',
    chainRole: 'cursed',
    rarity: 'cursed',
    icon: '⏳',
    shortTag: '诅咒遗物',
    shopPrice: 220,
    desc: '强力独立乘区 ×2.1 / ×3.2 / ×4.8，连击加成翻倍！',
    levelDescs: [
      'Lv.1：核心乘区 ×2.1，连击增幅翻倍（代价：顾客耐心 -22%）。',
      'Lv.2：核心乘区 ×3.2，连击增幅 ×2.5（代价：顾客耐心 -26%）。',
      'Lv.3 ★金卡质变：核心乘区 ×4.8，每次连击回复全场 +2.5s 耐心！',
    ],
    riskNote: '诅咒：顾客耐心上限降低',
    maxStacks: 3,
  },
  {
    id: 'curse_inferno_vat',
    name: '地狱滚油炉',
    archetype: 'curse',
    chainRole: 'cursed',
    rarity: 'cursed',
    icon: '🌋',
    shortTag: '诅咒遗物',
    shopPrice: 230,
    desc: '油炸与汉堡独立乘区 ×2.2 / ×3.4 / ×5.0，油炸极速 +45%，狂热升温飞快！',
    levelDescs: [
      'Lv.1：炸物/汉堡乘区 ×2.2，油炸 +45%，狂热升温 +35%（代价：过焦变糊加快）。',
      'Lv.2：炸物/汉堡乘区 ×3.4，油炸 +60%，完美起锅触发迷你爆油！',
      'Lv.3 ★金卡质变：炸物/汉堡乘区 ×5.0，进入完美区自动锁温 1.5s 防糊！',
    ],
    riskNote: '诅咒：过焦区变糊加快，炸糊罚金翻倍',
    maxStacks: 3,
  },
  {
    id: 'curse_spicy_tyrant',
    name: '霸王猛辣令',
    archetype: 'curse',
    chainRole: 'cursed',
    rarity: 'cursed',
    icon: '👹',
    shortTag: '诅咒遗物',
    shopPrice: 210,
    desc: '核心乘区 ×1.9 / ×2.9 / ×4.3 + 高额霸王附加费，魔鬼辣大单蜂拥而至！',
    levelDescs: [
      'Lv.1：核心乘区 ×1.9 且每单额外 +¥30（代价：多件大单与魔鬼辣点单率飙升）。',
      'Lv.2：核心乘区 ×2.9，魔鬼辣订单自带 +2 层上头！',
      'Lv.3 ★金卡质变：核心乘区 ×4.3，每次出魔鬼辣自动充能 +14% 奇观大招！',
    ],
    riskNote: '诅咒：大单与魔鬼辣占比飙升',
    maxStacks: 3,
  },
  {
    id: 'curse_greed_bell',
    name: '贪婪招财铃',
    archetype: 'curse',
    chainRole: 'cursed',
    rarity: 'cursed',
    icon: '🔔',
    shortTag: '诅咒遗物',
    shopPrice: 200,
    desc: '立刻领进货金 + 稀有率飙升 + 稳健存款复利乘区（封顶 ×2.5，杜绝数值失控）！',
    levelDescs: [
      'Lv.1：立即获 进货金 +180，选卡稀有/传奇率 +25%，核心乘区 ×1.45（流失扣钱）。',
      'Lv.2：再获 进货金 +380，商店刷新费减半，核心乘区 ×1.95！',
      'Lv.3 ★金卡质变：再获 进货金 +800，按存款享稳健复利乘区（最高封顶 ×2.5，绝不溢出）！',
    ],
    riskNote: '诅咒：每流失 1 位顾客扣除本夜目标 2% 违约金',
    maxStacks: 3,
  },
  {
    id: 'flex_combo_surge',
    name: '连击滚雪球',
    archetype: 'flex',
    chainRole: 'multiplier',
    rarity: 'common',
    icon: '🎯',
    shortTag: '通用·乘区',
    shopPrice: 130,
    desc: '核心乘区 ×1.4 / ×2.0 / ×3.2，并大幅拔高连击倍率上限，高连击全员回耐！',
    levelDescs: [
      'Lv.1：核心乘区 ×1.4，每层连击额外 +10% 爆发倍率（封顶 +160%），5 连击回 +3s 耐心。',
      'Lv.2：核心乘区 ×2.0，每层连击额外 +16%（封顶 +260%），3 连击回 +4s 耐心！',
      'Lv.3 ★金卡质变：核心乘区 ×3.2，每层连击 +24%（封顶 +400%），每 5 连击爆金币瀑布！',
    ],
    maxStacks: 3,
  },
  {
    id: 'flex_rain_gold',
    name: '雨夜生财术',
    archetype: 'flex',
    chainRole: 'multiplier',
    rarity: 'common',
    icon: '🌧️',
    shortTag: '通用·乘区',
    shopPrice: 120,
    desc: '雨夜、事件与 Boss 夜期间赋予强力核心乘区 ×1.6 / ×2.4 / ×3.8，且大幅加快大招充能！',
    levelDescs: [
      'Lv.1：雨天/事件/Boss 夜享核心乘区 ×1.6，耐心衰减减慢 22%。',
      'Lv.2：核心乘区 ×2.4，耐心减慢 35%，进场自动降下发财霓虹雨！',
      'Lv.3 ★金卡质变：全程常驻招财雨，核心乘区 ×3.8 且奇观大招充能速度 +45%！',
    ],
    maxStacks: 3,
  },
  {
    id: 'flex_midas_tray',
    name: '点金备餐台',
    archetype: 'flex',
    chainRole: 'trigger',
    rarity: 'rare',
    icon: '✨',
    shortTag: '通用·印钞',
    shopPrice: 240,
    desc: '切配台备餐镀金升格为「完美金脆」，并提供 ×1.7 / ×2.6 / ×4.0 核心乘区！',
    levelDescs: [
      'Lv.1：核心乘区 ×1.7；台面 ≥2 份餐品时出餐冻结全场耐心衰减 2.5s！',
      'Lv.2：核心乘区 ×2.6；自动把台面普通炸鸡镀金升格为「完美金脆」（Boss 2 神卡）！',
      'Lv.3 ★金卡质变：核心乘区 ×4.0；顺风外卖清仓按原价 120% 结算，满台反成印钞机！',
    ],
    maxStacks: 3,
  },
];

export const ROGUE_CARD_MAP: Record<RogueCardId, RogueCardDef> = Object.fromEntries(
  ROGUE_CARDS.map((c) => [c.id, c]),
) as Record<RogueCardId, RogueCardDef>;

/** One-Night Tactical Consumables (scales gently with Act!) */
export const TACTICAL_ITEMS: TacticalItemDef[] = [
  {
    id: 'anti_burn_gel',
    name: '防焦恒温剂',
    icon: '🧊',
    cost: 95,
    shortEffect: '本夜全油锅永不炸糊 + 狂热升温 +30%',
    desc: '食品级神秘恒温膜：下一夜所有油锅达完美金脆后自动锁温永不炸糊，且狂热升温更快！',
  },
  {
    id: 'temp_delivery_pass',
    name: '临时帮工飞袋券',
    icon: '🛍️',
    cost: 150,
    shortEffect: '本夜全自动撒粉 + 飞袋出餐',
    desc: '雇佣临时闪送帮手：下一夜只要台面/烤肠/冰饮齐备即自动撒粉并飞袋交付顾客！',
  },
  {
    id: 'double_wealth_charm',
    name: '双倍招财符',
    icon: '🧧',
    cost: 220,
    shortEffect: '本夜全单与奇观收益 ×1.6',
    desc: '贴在红黄招牌上的金字招财符：下一夜全部出餐与全屏奇观大招收益再乘以 ×1.6！',
  },
  {
    id: 'emergency_soda',
    name: '急救冰汽水',
    icon: '🥤',
    cost: 180,
    shortEffect: '立即恢复 +1 颗招牌红心 ❤️',
    desc: '一口透心凉的老街冰汽水：立即恢复 1 颗已损招牌护盾心（若已满心则开局直接自带 +50% 奇观充能）！',
  },
];

export const TACTICAL_MAP: Record<TacticalItemId, TacticalItemDef> = Object.fromEntries(
  TACTICAL_ITEMS.map((t) => [t.id, t]),
) as Record<TacticalItemId, TacticalItemDef>;

/** Infinite-Scaling Signature Price & Crit Boosts (scales smoothly across 万→十万→百万!) */
export const PRICE_BOOSTS: PriceBoostDef[] = [
  {
    id: 'cutlet_price',
    name: '金牌大鸡排提价',
    icon: '🍗',
    baseCost: 90,
    costStep: 70,
    costGrowth: 1.42,
    effectPerLevel: '招牌大鸡排基础底价 +¥12',
    desc: '厚切腌料与金黄裹粉升级，大幅抬高底价，经乘区放大后收益呈几何跃升！',
  },
  {
    id: 'fry_sides_price',
    name: '炸鸡腿 & 鸡块提价',
    icon: '🍖',
    baseCost: 90,
    costStep: 70,
    costGrowth: 1.42,
    effectPerLevel: '炸鸡腿/香酥鸡块基础底价 +¥10',
    desc: '抬升鸡腿与魔鬼辣浪免费产出的小鸡块底价，香气蔓延流收益成倍暴涨！',
  },
  {
    id: 'burger_price',
    name: '现烤鸡腿堡精装',
    icon: '🍔',
    baseCost: 120,
    costStep: 85,
    costGrowth: 1.44,
    effectPerLevel: '招牌鸡腿堡基础底价 +¥16',
    desc: '换用现烤黄油芝麻胚与双倍酱汁，稳步拉升每份汉堡底价！',
  },
  {
    id: 'sides_drinks_price',
    name: '烤肠与冰饮暴利杯',
    icon: '🧋',
    baseCost: 85,
    costStep: 65,
    costGrowth: 1.4,
    effectPerLevel: '烤肠/酸梅汤/冻柠茶底价 +¥8',
    desc: '顺手自动打包的副业也能卖出高溢价，冰火极光流每单收益飙升！',
  },
  {
    id: 'spice_crit_price',
    name: '全流派核爆乘区增幅',
    icon: '💎',
    baseCost: 160,
    costStep: 120,
    costGrowth: 1.5,
    effectPerLevel: '全局最终倍率再 ×1.22（连乘破限，冲击百万必备！）',
    desc: '终局冲破十万/百万门槛的核心武器！每级赋予全局额外 ×1.22 乘区放大！',
  },
];

export const PRICE_BOOST_MAP: Record<PriceBoostId, PriceBoostDef> = Object.fromEntries(
  PRICE_BOOSTS.map((p) => [p.id, p]),
) as Record<PriceBoostId, PriceBoostDef>;

export function getPriceBoostCost(id: PriceBoostId, currentLevel: number): number {
  const def = PRICE_BOOST_MAP[id];
  return Math.round(
    (def.baseCost + currentLevel * def.costStep) * Math.pow(def.costGrowth, Math.min(20, currentLevel)),
  );
}

/** Three Rule-Rewriting Boss Nights (Day 4: ¥1,500 / Day 8: ¥2.5万 / Day 12: ¥35万!) */
export const BOSS_DEFINITIONS: Record<BossId, BossDefinition> = {
  college_horde: {
    id: 'college_horde',
    night: 4,
    act: 1,
    name: '饿疯了的大学生群',
    subtitle: '第一幕终章 · 宿舍拼单规则改写',
    tagline: '“还有 10 分钟断电锁门！单买一块太寒酸，拼大套餐才给重赏！”',
    ruleTitle: '📜 Boss 规则：散单收益 ×0.5 · 多件套餐 & 高连击 ×2.5！',
    ruleDesc: '单件散单收益减半，多件组合套餐与 3 连击以上享 ×2.5 暴击乘区！24 位学生密集涌入！',
    mechanicHint: '连续喂饱 3 批学生触发「宿舍团建狂欢」：爆金币瀑布 + 全员回耐！',
    phase2Title: '⚠️ 营收破半 · 熄灯超级团建狂潮！',
    phase2Hint: '全宿舍冲锋！拼单倍率再升温，趁势释放流派奇观大招一举冲破 ¥1,500！',
    baseTarget: 1500,
    unlocksCardId: 'blaze_phoenix_oil',
    color: '#38E2F2',
    accent: '#FFE41E',
  },
  overtime_workers: {
    id: 'overtime_workers',
    night: 8,
    act: 2,
    name: '深夜下班的社畜',
    subtitle: '第二幕终章 · 极致金脆规则改写',
    tagline: '“刚改完第 18 版方案…不是完美金脆我不掏一分钱！够脆我就给三倍打赏！”',
    ruleTitle: '📜 Boss 规则：非完美金脆收益归零(¥0) · 完美金脆触发怨气转化 ×3.0！',
    ruleDesc: '普通火候收益归零并涨怨气；端出【完美金脆】触发怨气转化 ×3.0 超级乘区！',
    mechanicHint: '搭配恒温炸篮 / 机械臂 / 点金台稳出完美金脆，一发奇观直冲 ¥2.5万！',
    phase2Title: '⚠️ 营收破半 · 深夜加班高压怨气！',
    phase2Hint: '社畜怨气涌动但打赏拉满，紧盯完美金脆与奇观大招收割全场！',
    baseTarget: 25000,
    unlocksCardId: 'spice_king_formula',
    color: '#B362FF',
    accent: '#4BE37D',
  },
  rascal_frenzy: {
    id: 'rascal_frenzy',
    night: 12,
    act: 3,
    name: '熊孩子狂潮',
    subtitle: '终局大决战 · 封条改口规则改写',
    tagline: '“嘻嘻！我给你的王牌卡贴个封条，顺便临时换个口味，看你 6 卡引擎够不够硬！”',
    ruleTitle: '📜 Boss 规则：每出 4 单随机封禁 1 张核心卡（持续 1 波）+ 顾客临时改口！',
    ruleDesc: '熊孩子每 4 单随机给你的 1 张核心流派卡贴红色封条禁用 4 单，且等待中随机换口味！',
    mechanicHint: '考验 6 卡构筑整体韧性与奇观爆发力！扛过 36 人狂潮并冲破 ¥35万 封神！',
    phase2Title: '⚠️ 营收破半 · 双倍熊孩子大乱斗！',
    phase2Hint: '两名熊孩子同步偷袭抢食，弹走即可暴涨大招充能，用全屏奇观轰碎 ¥35万 终局！',
    baseTarget: 350000,
    unlocksCardId: 'side_chaos_tamer',
    color: '#FF4E88',
    accent: '#FFE41E',
  },
};

export function getBossForDay(day: number): { bossId: BossId; empoweredTier: number } | null {
  if (day <= 0 || day % 4 !== 0) return null;
  const cycleIndex = Math.floor((day - 1) / 4);
  const order: BossId[] = ['college_horde', 'overtime_workers', 'rascal_frenzy'];
  const bossId = order[cycleIndex % 3];
  const empoweredTier = Math.floor(cycleIndex / 3);
  return { bossId, empoweredTier };
}

/** Next-Night 2-Pick Challenge Contracts */
export const NIGHT_CONTRACTS: Record<NightContractId, NightContractDef> = {
  calm_lantern: {
    id: 'calm_lantern',
    name: '暖灯稳健夜',
    icon: '🏮',
    riskLabel: '平稳客潮：无额外负面词条',
    rewardLabel: '顾客耐心 +15%，达标过夜若缺心则恢复 1 ❤️',
    tipBonus: 0,
    rareChanceBonus: 0,
    flatClearBonus: 40,
    starEmblemBonus: 0,
    healHeartOnClear: true,
  },
  storm_flicker: {
    id: 'storm_flicker',
    name: '暴雨霓虹夜',
    icon: '⛈️',
    riskLabel: '倾盆暴雨夜潮（额外 +4 名雨衣食客入队）',
    rewardLabel: '雨夜营收 ×1.45，稀有/传奇选卡概率 +30%',
    tipBonus: 0.45,
    rareChanceBonus: 0.3,
    flatClearBonus: 80,
    starEmblemBonus: 3,
  },
  chili_fiesta: {
    id: 'chili_fiesta',
    name: '嗜辣狂欢夜',
    icon: '🌶️',
    riskLabel: '75% 炸物点单要求魔鬼辣，食客更心急 (-12% 耐心)',
    rewardLabel: '魔鬼辣订单营收 ×1.35，过夜 +4 星徽',
    tipBonus: 0.25,
    rareChanceBonus: 0.15,
    flatClearBonus: 100,
    starEmblemBonus: 4,
  },
  pigeon_revenge: {
    id: 'pigeon_revenge',
    name: '鸽王复仇夜',
    icon: '🕊️',
    riskLabel: '肥鸽子小队高频空降（鸽王流极速进化金冠鸽王！）',
    rewardLabel: '拍鸽双倍赏金 + 次夜额外 1 次免费刷卡',
    tipBonus: 0.2,
    rareChanceBonus: 0.2,
    flatClearBonus: 90,
    starEmblemBonus: 3,
    extraFreeReroll: 1,
  },
  rider_blitz: {
    id: 'rider_blitz',
    name: '外卖爆单夜',
    icon: '🛵',
    riskLabel: '客流 +4，赶单骑手更常出现',
    rewardLabel: '营收 ×1.30 + 丰厚冲单补贴',
    tipBonus: 0.3,
    rareChanceBonus: 0.15,
    flatClearBonus: 160,
    starEmblemBonus: 3,
  },
  vlogger_night: {
    id: 'vlogger_night',
    name: '网红探店夜',
    icon: '🎥',
    riskLabel: '美食博主与神秘食神扎堆（苛求完美金脆）',
    rewardLabel: '完美金脆再 ×1.45，稀有/传奇卡概率 +35%',
    tipBonus: 0.35,
    rareChanceBonus: 0.35,
    flatClearBonus: 120,
    starEmblemBonus: 4,
  },
  inferno_rush: {
    id: 'inferno_rush',
    name: '超频狂炸夜',
    icon: '🔥',
    riskLabel: '油锅极速 +25% 节奏拉满（更快进超频爆金态！）',
    rewardLabel: '全单营收 ×1.35，传奇卡出现率大涨',
    tipBonus: 0.35,
    rareChanceBonus: 0.28,
    flatClearBonus: 130,
    starEmblemBonus: 4,
  },
  king_parade: {
    id: 'king_parade',
    name: '鸡王巡街夜',
    icon: '👑',
    riskLabel: '多件拼单与老饕铁粉增多（冰火极光流狂喜！）',
    rewardLabel: '多件大单再 ×1.35，过夜额外奖励 +5 鸡王星徽',
    tipBonus: 0.3,
    rareChanceBonus: 0.2,
    flatClearBonus: 140,
    starEmblemBonus: 5,
  },
  boss_standard: {
    id: 'boss_standard',
    name: '稳阵迎战 Boss',
    icon: '🛡️',
    isBossContract: true,
    riskLabel: '标准规则改写 Boss 战，按阶梯营业额迎战',
    rewardLabel: '击败 Boss 必出高稀有度选卡 + 恢复 1 ❤️',
    tipBonus: 0.1,
    rareChanceBonus: 0.25,
    flatClearBonus: 150,
    starEmblemBonus: 4,
    healHeartOnClear: true,
  },
  boss_overdrive: {
    id: 'boss_overdrive',
    name: '加码死磕 Boss',
    icon: '💀',
    isBossContract: true,
    riskLabel: 'Boss 营业目标 +25%，额外 +4 名高压客潮',
    rewardLabel: '全单营收 ×1.45、+10 鸡王星徽、传奇率翻倍！',
    tipBonus: 0.45,
    rareChanceBonus: 0.55,
    flatClearBonus: 320,
    starEmblemBonus: 10,
    extraFreeReroll: 1,
  },
};

export const NORMAL_CONTRACT_POOL: NightContractId[] = [
  'storm_flicker',
  'chili_fiesta',
  'pigeon_revenge',
  'rider_blitz',
  'vlogger_night',
  'inferno_rush',
  'king_parade',
];

export const STARTERS: StarterDef[] = [
  {
    id: 'classic_flame',
    name: '祖传猛火灶',
    title: '爆油冲天流',
    icon: '🐉',
    archetypeHint: '奇观：黄金油龙 · 冲天爆塔',
    desc: '继承老街坊黄金油温秘诀，开局自带爆油溅射核心，直冲黄金鸡排巨塔！',
    perks: ['开局自带「恒温金脆炸篮 Lv.1」', '开局自带核心卡「爆油溅射芯 Lv.1」', '初始进货金 50'],
    unlockCost: 0,
  },
  {
    id: 'devil_recipe',
    name: '魔鬼辣秘方',
    title: '香气沦陷流',
    icon: '🌶️',
    archetypeHint: '奇观：魔鬼辣浪 · 整街沦陷',
    desc: '深夜嗜辣党最爱的红油辣椒罐，紫红辣雾蔓延全街，免费鸡块连环轰炸！',
    perks: ['开局自带「飘香传染波 Lv.1」+「香气自动炸块 Lv.1」', '撒料小费强化', '初始进货金 65'],
    unlockCost: 55,
  },
  {
    id: 'lucky_bell',
    name: '鸡王招财铃',
    title: '百鸽掠金流',
    icon: '🦅',
    archetypeHint: '奇观：百鸽朝凤 · 狂掠金街',
    desc: '挂上鸡王金铃，自带烤肠自动打包与打工鸽收编令，直奔金冠鸽王编队！',
    perks: ['开局自带「正新烤肠滚轮机」+「鸽子收编令 Lv.1」', '开局自带 1 只盘旋打工鸽', '初始进货金 75'],
    unlockCost: 85,
  },
  {
    id: 'midnight_gambler',
    name: '深夜赌徒炉',
    title: '极光核爆流',
    icon: '🌌',
    archetypeHint: '奇观：冰火极光 · 芯片核爆',
    desc: '双锅起手 + 随机诅咒遗物以命搏金，快速搭出 6 卡核爆引擎冲击百万！',
    perks: ['开局自带「双联猛火油锅 Lv.1」', '开局随机获得 1 张「诅咒遗物」', '结算星徽额外 +20%'],
    unlockCost: 115,
  },
];

export const STARTER_MAP: Record<StarterId, StarterDef> = Object.fromEntries(
  STARTERS.map((s) => [s.id, s]),
) as Record<StarterId, StarterDef>;

export const META_TALENTS: MetaTalentDef[] = [
  {
    id: 'free_reroll',
    name: '灵感刷新',
    icon: '🔄',
    maxLevel: 2,
    costs: [35, 80],
    descPerLevel: ['每夜肉鸽选卡享 1 次免费刷新', '每夜肉鸽选卡享 2 次免费刷新'],
  },
  {
    id: 'starting_cash',
    name: '开摊启动金',
    icon: '💰',
    maxLevel: 3,
    costs: [30, 65, 110],
    descPerLevel: ['每局初始进货金 +45', '每局初始进货金 +100', '每局初始进货金 +180'],
  },
  {
    id: 'rarity_luck',
    name: '招牌福运',
    icon: '🍀',
    maxLevel: 3,
    costs: [40, 85, 140],
    descPerLevel: [
      '肉鸽选卡稀有/传奇出现率 +6%',
      '肉鸽选卡稀有/传奇出现率 +12%',
      '肉鸽选卡稀有/传奇出现率 +20%',
    ],
  },
  {
    id: 'extra_heart',
    name: '老字号底气',
    icon: '❤️',
    maxLevel: 2,
    costs: [50, 110],
    descPerLevel: ['每局初始招牌护盾心 +1（共 4 颗）', '每局初始招牌护盾心 +2（共 5 颗）'],
  },
  {
    id: 'emblem_boost',
    name: '星徽铭刻',
    icon: '⭐',
    maxLevel: 2,
    costs: [45, 95],
    descPerLevel: ['整局结算「鸡王星徽」+15%', '整局结算「鸡王星徽」+35%'],
  },
];

export const META_TALENT_MAP: Record<MetaTalentId, MetaTalentDef> = Object.fromEntries(
  META_TALENTS.map((t) => [t.id, t]),
) as Record<MetaTalentId, MetaTalentDef>;

export const HEAT_LEVELS: HeatDefinition[] = [
  {
    level: 0,
    name: '热度 0 · 微雨标准',
    badge: '标准',
    desc: '经典阶梯破限（¥120 → ¥35万），适合尽情搭建 6 卡引擎与观赏奇观！',
    patienceMult: 1.0,
    quotaMult: 1.0,
    bossTargetMult: 1.0,
    heatRateMult: 1.0,
    spawnSpeedMult: 1.0,
    emblemBonusMult: 1.0,
  },
  {
    level: 1,
    name: '热度 1 · 暴雨加急',
    badge: '热度 I',
    desc: '营业目标 +25%、耐心 -10%，整局鸡王星徽 +25%。',
    patienceMult: 0.9,
    quotaMult: 1.25,
    bossTargetMult: 1.25,
    heatRateMult: 1.1,
    spawnSpeedMult: 1.1,
    emblemBonusMult: 1.25,
  },
  {
    level: 2,
    name: '热度 2 · 深夜修罗',
    badge: '热度 II',
    desc: '营业目标 +55%、耐心 -18%，整局鸡王星徽 +55%。',
    patienceMult: 0.82,
    quotaMult: 1.55,
    bossTargetMult: 1.55,
    heatRateMult: 1.2,
    spawnSpeedMult: 1.18,
    emblemBonusMult: 1.55,
  },
  {
    level: 3,
    name: '热度 3 · 地狱鸡王街',
    badge: '热度 III',
    desc: '极限破限：营业目标 ×2.0、耐心 -25%，整局鸡王星徽 +90%！',
    patienceMult: 0.75,
    quotaMult: 2.0,
    bossTargetMult: 2.0,
    heatRateMult: 1.3,
    spawnSpeedMult: 1.25,
    emblemBonusMult: 1.9,
  },
];

export const CUSTOMER_ARCHETYPES: Record<CustomerArchetypeId, CustomerArchetypeDef> = {
  coder: {
    id: 'coder',
    name: '阿杰',
    title: '加班程序员',
    patienceSec: 36,
    tipMultiplier: 1.15,
    reputationReward: 3,
    minDay: 1,
    weight: 22,
    greetings: ['刚修完线上Bug，救命鸡排！', '老板来块热的，代码写不动了！', '上线前必须炫一块正新！'],
    happyLines: ['比零报错上线还爽！', '这口金脆直接满血复活！', '明天带整个后端组来！'],
    angryLines: ['太慢了，报警群又响了…', '算了，回去吃泡面吧…'],
  },
  rider: {
    id: 'rider',
    name: '飞毛腿老周',
    title: '赶单骑手',
    patienceSec: 26,
    tipMultiplier: 1.48,
    reputationReward: 4,
    minDay: 1,
    weight: 16,
    greetings: ['老板救急！超时要扣钱啦！', '秒出秒出！我顺路也买一份！', '还有3分钟，麻烦优先来一份！'],
    happyLines: ['神速！给你刷五星好评！', '老板手速比我电驴还快！', '香喷喷，准时送达稳了！'],
    angryLines: ['完蛋超时了，先撤了！', '下次再来吧老板…'],
  },
  jogger: {
    id: 'jogger',
    name: '陈叔',
    title: '夜跑大叔',
    patienceSec: 40,
    tipMultiplier: 1.1,
    reputationReward: 3,
    minDay: 1,
    weight: 18,
    greetings: ['跑完五公里，奖励自己不过分吧？', '闻着油香根本迈不动腿！', '老板多撒点料，刚消耗完热量！'],
    happyLines: ['真香！明晚继续跑过来！', '外酥里嫩，正宗街角味！', '哈哈，减肥从明天开始！'],
    angryLines: ['汗都凉透了还没好呀…', '大叔我先遛弯回家咯…'],
  },
  student: {
    id: 'student',
    name: '小棠',
    title: '晚自习学生',
    patienceSec: 42,
    tipMultiplier: 1.08,
    reputationReward: 4,
    minDay: 1,
    weight: 20,
    greetings: ['刚下晚自习，想吃脆脆的！', '老板我俩拼单，多来点粉！', '全校最香就是街角这家！'],
    happyLines: ['哇塞超级酥脆！！', '太好吃了，拍张照发朋友圈！', '明天放学还来蹲守！'],
    angryLines: ['宿管阿姨要关门啦，先跑了！', '呜呜等不及了…'],
  },
  vlogger: {
    id: 'vlogger',
    name: '酥酥探店',
    title: '挑剔美食博主',
    patienceSec: 32,
    tipMultiplier: 1.75,
    reputationReward: 8,
    requirePerfect: true,
    minDay: 2,
    weight: 12,
    greetings: ['家人们看好了！非金黄完美脆度我不拍哦！', '直播间3万人看着呢，要咔嚓响的那种！'],
    happyLines: ['绝了！这声咔嚓太上头！家人们冲！', '直接封神！流量给老板拉满！'],
    angryLines: ['火候差了点意思，避雷警告！', '等太久直播间掉粉了，拜拜！'],
  },
  tipsy: {
    id: 'tipsy',
    name: '豪哥',
    title: '微醺宵夜哥',
    patienceSec: 34,
    tipMultiplier: 1.6,
    reputationReward: 5,
    minDay: 3,
    weight: 14,
    greetings: ['嗝~老板整点狠辣解酒的！', '刚散局，不吃块大鸡排睡不着！', '钱不是问题，给我炸透咯！'],
    happyLines: ['痛快！多的不用找了！', '就爱这块正新鸡排！够劲！'],
    angryLines: ['酒都醒一半了还没炸好…', '走走走，换家烤串去…'],
  },
  superfan: {
    id: 'superfan',
    name: '鸡王铁粉',
    title: '正新老饕',
    patienceSec: 38,
    tipMultiplier: 1.85,
    reputationReward: 9,
    minDay: 5,
    weight: 11,
    greetings: ['冲着鸡王皇冠来的！来套硬菜！', '正新十级学者报道，就爱这块！'],
    happyLines: ['正新鸡王永不让人失望！👑', '这手艺能上宵夜榜第一！'],
    angryLines: ['哎呀，看来今晚手气欠佳…'],
  },
  critic: {
    id: 'critic',
    name: '黑衣食神',
    title: '深夜神秘客',
    patienceSec: 30,
    tipMultiplier: 2.15,
    reputationReward: 12,
    requirePerfect: true,
    minDay: 6,
    weight: 9,
    greetings: ['……听闻此摊油温一绝，让我见识下。', '不需多言，呈上你的巅峰脆度。'],
    happyLines: ['……令人动容的火候。此摊必火。', '堪称街角奇迹。收好赏金。'],
    angryLines: ['火候欠佳，徒有虚名。'],
  },
  boss_student: {
    id: 'boss_student',
    name: '404宿舍团',
    title: '饿疯大学生',
    patienceSec: 34,
    tipMultiplier: 1.5,
    reputationReward: 5,
    minDay: 4,
    weight: 0,
    greetings: ['熄灯倒计时！快给咱宿舍来套大拼单！', '单买不算本事，整套大套餐直接给 2.5 倍重赏！'],
    happyLines: ['耶！！宿舍团建走起！！', '香哭了！明晚还叫全班来！'],
    angryLines: ['完蛋宿管锁门了！撤退！'],
  },
  boss_overtime: {
    id: 'boss_overtime',
    name: '加班社畜',
    title: '怨气打工人',
    patienceSec: 28,
    tipMultiplier: 1.9,
    reputationReward: 7,
    minDay: 8,
    weight: 0,
    greetings: ['非完美金脆我一分不给！够脆直接 3 倍打赏！', '加班到两点，只有完美金脆能救我！'],
    happyLines: ['呜呜被治愈了…三倍打赏拿好！', '太解压了！怨气全化作金币！'],
    angryLines: ['怨气爆发！！连鸡排都针对我！！'],
  },
  boss_rascal: {
    id: 'boss_rascal',
    name: '皮猴小宝',
    title: '熊孩子团员',
    patienceSec: 32,
    tipMultiplier: 1.7,
    reputationReward: 6,
    minDay: 12,
    weight: 0,
    greetings: ['嘻嘻我要贴你卡封条还要临时换口味！', '快炸鸡块甘梅味！我妈带了巨款！'],
    happyLines: ['哇好好吃！不贴封条啦！', '真香！给老板撒满天金币！'],
    angryLines: ['哼太慢了！我再去捣乱！'],
  },
};

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_pot', name: '第一声咔嚓', desc: '首次在金黄脆点完美起锅', icon: '✨' },
  { id: 'combo_5', name: '手速起飞', desc: '单局达成 5 连击出餐', icon: '⚡' },
  { id: 'combo_10', name: '深夜出餐战神', desc: '单局达成 10 连击出餐', icon: '🔥' },
  { id: 'pigeon_guard', name: '防鸽专家', desc: '成功赶走或收编偷鸡排的肥鸽子', icon: '🕊️' },
  { id: 'pigeon_king', name: '金冠鸽王驾到', desc: '收编 3 只打工鸽合体进化「金冠鸽王」', icon: '👑' },
  { id: 'gold_card', name: '三星金卡质变', desc: '将任意流派强化卡升至 Lv.3 金卡质变', icon: '🌟' },
  { id: 'spectacle_master', name: '奇观大导演', desc: '释放任意流派全屏奇观大招', icon: '🎆' },
  { id: 'fire_500', name: '紫金雷电暴走', desc: '单夜营收突破目标 500% 触发紫金雷电营收槽', icon: '⚡' },
  { id: 'vlogger_viral', name: '街角爆红', desc: '用完美脆度征服美食博主触发爆红时刻', icon: '📱' },
  { id: 'boss1_clear', name: '宿舍救星', desc: '击败第 4 夜 Boss《饿疯了的大学生群》', icon: '🎓' },
  { id: 'boss2_clear', name: '社畜治愈师', desc: '击败第 8 夜 Boss《深夜下班的社畜》', icon: '💼' },
  { id: 'boss3_clear', name: '熊孩子镇压王', desc: '击败第 12 夜终局 Boss《熊孩子狂潮》封神！', icon: '🏆' },
  { id: 'rich_stall', name: '日进十万', desc: '单晚净利润突破 ¥10万', icon: '💰' },
  { id: 'endless_16', name: '百万夜市传说', desc: '闯过第 16 夜无尽强化 Boss', icon: '🌌' },
];

export interface DayConfig {
  day: number;
  act: 1 | 2 | 3 | 4;
  title: string;
  /** Fixed customer wave count for this night (NO hard stopwatch!) */
  waveCount: number;
  spawnIntervalMin: number;
  spawnIntervalMax: number;
  maxConcurrentCustomers: number;
  multiItemChance: number;
  /** Exact order-of-magnitude revenue target */
  nightQuota: number;
  targetEarnings: number;
  bossId: BossId | null;
}

/**
 * Exact 12-Night Order-of-Magnitude Curve:
 * Act I  (1-4):  ¥120 -> ¥260 -> ¥550 -> Boss ¥1,500
 * Act II (5-8):  ¥3,000 -> ¥6,500 -> ¥14,000 -> Boss ¥25,000
 * Act III(9-12): ¥50,000 -> ¥100,000 -> ¥180,000 -> Boss ¥350,000
 */
export const STORY_DAYS: DayConfig[] = [
  {
    day: 1,
    act: 1,
    title: '第一幕 · 微雨初开摊',
    waveCount: 12,
    spawnIntervalMin: 1.6,
    spawnIntervalMax: 2.5,
    maxConcurrentCustomers: 3,
    multiItemChance: 0.12,
    nightQuota: 120,
    targetEarnings: 240,
    bossId: null,
  },
  {
    day: 2,
    act: 1,
    title: '第一幕 · 街坊回头客',
    waveCount: 15,
    spawnIntervalMin: 1.3,
    spawnIntervalMax: 2.1,
    maxConcurrentCustomers: 3,
    multiItemChance: 0.3,
    nightQuota: 260,
    targetEarnings: 520,
    bossId: null,
  },
  {
    day: 3,
    act: 1,
    title: '第一幕 · 雨夜骑手潮',
    waveCount: 18,
    spawnIntervalMin: 1.1,
    spawnIntervalMax: 1.8,
    maxConcurrentCustomers: 3,
    multiItemChance: 0.45,
    nightQuota: 550,
    targetEarnings: 1100,
    bossId: null,
  },
  {
    day: 4,
    act: 1,
    title: 'Boss夜 · 饿疯了的大学生群',
    waveCount: 24,
    spawnIntervalMin: 0.45,
    spawnIntervalMax: 0.9,
    maxConcurrentCustomers: 3,
    multiItemChance: 0.78,
    nightQuota: 1500,
    targetEarnings: 3000,
    bossId: 'college_horde',
  },
  {
    day: 5,
    act: 2,
    title: '第二幕 · 霓虹探店热',
    waveCount: 20,
    spawnIntervalMin: 0.9,
    spawnIntervalMax: 1.5,
    maxConcurrentCustomers: 3,
    multiItemChance: 0.54,
    nightQuota: 3000,
    targetEarnings: 6000,
    bossId: null,
  },
  {
    day: 6,
    act: 2,
    title: '第二幕 · 双锅齐鸣夜',
    waveCount: 22,
    spawnIntervalMin: 0.8,
    spawnIntervalMax: 1.3,
    maxConcurrentCustomers: 3,
    multiItemChance: 0.62,
    nightQuota: 6500,
    targetEarnings: 13000,
    bossId: null,
  },
  {
    day: 7,
    act: 2,
    title: '第二幕 · 暴雨宵夜巷',
    waveCount: 24,
    spawnIntervalMin: 0.7,
    spawnIntervalMax: 1.2,
    maxConcurrentCustomers: 3,
    multiItemChance: 0.68,
    nightQuota: 14000,
    targetEarnings: 28000,
    bossId: null,
  },
  {
    day: 8,
    act: 2,
    title: 'Boss夜 · 深夜下班的社畜',
    waveCount: 30,
    spawnIntervalMin: 0.4,
    spawnIntervalMax: 0.8,
    maxConcurrentCustomers: 3,
    multiItemChance: 0.72,
    nightQuota: 25000,
    targetEarnings: 50000,
    bossId: 'overtime_workers',
  },
  {
    day: 9,
    act: 3,
    title: '第三幕 · 街角霸主战',
    waveCount: 26,
    spawnIntervalMin: 0.65,
    spawnIntervalMax: 1.1,
    maxConcurrentCustomers: 3,
    multiItemChance: 0.74,
    nightQuota: 50000,
    targetEarnings: 100000,
    bossId: null,
  },
  {
    day: 10,
    act: 3,
    title: '第三幕 · 黄金连击潮',
    waveCount: 28,
    spawnIntervalMin: 0.55,
    spawnIntervalMax: 0.95,
    maxConcurrentCustomers: 3,
    multiItemChance: 0.78,
    nightQuota: 100000,
    targetEarnings: 200000,
    bossId: null,
  },
  {
    day: 11,
    act: 3,
    title: '第三幕 · 决战前夜祭',
    waveCount: 30,
    spawnIntervalMin: 0.5,
    spawnIntervalMax: 0.85,
    maxConcurrentCustomers: 3,
    multiItemChance: 0.84,
    nightQuota: 180000,
    targetEarnings: 360000,
    bossId: null,
  },
  {
    day: 12,
    act: 3,
    title: '终局Boss · 熊孩子狂潮',
    waveCount: 36,
    spawnIntervalMin: 0.35,
    spawnIntervalMax: 0.7,
    maxConcurrentCustomers: 3,
    multiItemChance: 0.82,
    nightQuota: 350000,
    targetEarnings: 700000,
    bossId: 'rascal_frenzy',
  },
];

export function getDayConfig(
  day: number,
  endless: boolean,
  hard: boolean,
  heat: HeatLevel = 0,
): DayConfig {
  const safeDay = Math.max(1, Math.floor(day));
  const bossInfo = getBossForDay(safeDay);
  const heatDef = HEAT_LEVELS[heat] ?? HEAT_LEVELS[0];

  let base: DayConfig;
  if (endless || safeDay > STORY_DAYS.length) {
    const endlessStep = Math.max(1, safeDay - 12);
    // Smooth magnitude scaling: 75万 -> 160万 -> 340万 -> 720万 -> 1500万 -> 1亿+ (capped safely below 500亿!)
    const rawEndlessQuota = Math.min(
      50_000_000_000,
      Math.round(350_000 * Math.pow(2.12, endlessStep)),
    );
    const waveCount = Math.min(40, (bossInfo ? 34 : 28) + Math.min(6, Math.floor(endlessStep / 2)));
    base = {
      day: safeDay,
      act: 4,
      title: bossInfo
        ? `无尽Boss · ${BOSS_DEFINITIONS[bossInfo.bossId].name}${bossInfo.empoweredTier > 0 ? ' EX' : ''}`
        : `无尽修罗夜 · 第 ${safeDay} 夜`,
      waveCount,
      spawnIntervalMin: 0.35,
      spawnIntervalMax: 0.7,
      maxConcurrentCustomers: 3,
      multiItemChance: Math.min(0.92, 0.8 + endlessStep * 0.02),
      nightQuota: rawEndlessQuota,
      targetEarnings: Math.min(100_000_000_000, rawEndlessQuota * 2),
      bossId: bossInfo?.bossId ?? null,
    };
  } else {
    base = STORY_DAYS[safeDay - 1];
  }

  const speedMult = (hard ? 1.15 : 1.0) * heatDef.spawnSpeedMult;
  const quotaMult = (hard ? 1.25 : 1.0) * heatDef.quotaMult;
  const finalQuota = Math.min(100_000_000_000, Math.round(base.nightQuota * quotaMult));

  return {
    ...base,
    title: heat > 0 ? `${base.title} [热度${heat}]` : hard ? `${base.title} [地狱]` : base.title,
    spawnIntervalMin: Math.max(0.28, Number((base.spawnIntervalMin / speedMult).toFixed(2))),
    spawnIntervalMax: Math.max(0.55, Number((base.spawnIntervalMax / speedMult).toFixed(2))),
    nightQuota: finalQuota,
    targetEarnings: Math.min(200_000_000_000, finalQuota * 2),
  };
}

export function createDefaultUpgrades(): Record<UpgradeId, number> {
  return {
    dual_fryer: 0,
    thermo_basket: 0,
    auto_seasoner: 0,
    helper_king: 0,
    neon_sign: 0,
    auto_fryer_arm: 0,
    smart_conveyor: 0,
    unlock_drumstick_nuggets: 0,
    unlock_burger: 0,
    unlock_sausage: 0,
    unlock_drinks: 0,
    unlock_combos: 0,
  };
}

export function createDefaultPriceBoosts(): Record<PriceBoostId, number> {
  return {
    cutlet_price: 0,
    fry_sides_price: 0,
    burger_price: 0,
    sides_drinks_price: 0,
    spice_crit_price: 0,
  };
}

export function createDefaultMetaTalents(): Record<MetaTalentId, number> {
  return {
    free_reroll: 0,
    starting_cash: 0,
    rarity_luck: 0,
    extra_heart: 0,
    emblem_boost: 0,
  };
}
