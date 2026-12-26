import {
  ACHIEVEMENTS,
  BOSS_DEFINITIONS,
  COINS_PER_CARD_LEVEL,
  FOODS,
  HEAT_LEVELS,
  HIDDEN_COMBOS,
  MAX_CLIMAX_COINS,
  MAX_CORE_CARD_SLOTS,
  META_TALENTS,
  NIGHT_CONTRACTS,
  PRICE_BOOSTS,
  ROGUE_CARD_MAP,
  SEASONINGS,
  SPECTACLE_DEFINITIONS,
  STARTERS,
  STARTER_MAP,
  SUPPLY_BONUS,
  TACTICAL_ITEMS,
  TACTICAL_MAP,
  UPGRADES,
  UPGRADE_MAP,
  getBaseSupply,
  getCardSellRefund,
  getClimaxCoinCount,
  getDayConfig,
} from '../config/gameData';
import { formatCNDelta, formatCNMoney, formatCNNumber, formatMult } from '../config/format';
import type {
  BossId,
  BossState,
  BuildSummary,
  CardRarity,
  DifficultyMode,
  GameMode,
  GamePhase,
  HeatLevel,
  HudSnapshot,
  MetaTalentId,
  NightContractId,
  PriceBoostId,
  RogueArchetype,
  RogueCardDef,
  RogueCardId,
  RunOverSummary,
  SaveData,
  ShiftRank,
  ShiftSummary,
  StarterId,
  TacticalItemId,
  UpgradeDefinition,
  UpgradeId,
} from '../types/game';

export type ShopTab = 'cards' | 'tacticals' | 'prices' | 'upgrades' | 'build';
export type MetaTab = 'starters' | 'talents' | 'codex';

export interface OverlayCallbacks {
  // Run lifecycle
  onStartNewRun: (opts?: { starterId?: StarterId; heat?: HeatLevel; mode?: GameMode }) => void;
  onContinueActiveRun: () => void;
  hasActiveRun: () => boolean;
  onResume: () => void;
  onReturnToTitle: () => void;
  onOpenShop: () => void;
  onProceedFromSettlement: () => void;
  onContinueIntoEndless: () => void;
  onCashOutRun: () => void;

  // Draft 3-pick
  onPickDraftCard: (cardId: RogueCardId, replaceCardId?: RogueCardId) => boolean;
  onRerollDraft: () => { ok: boolean; reason?: string };
  onSkipDraft: () => void;

  // Shop (Rogue Grand Market) & 6-Slot Balatro Deck Management
  onBuyShopCard: (
    index: number,
    replaceCardId?: RogueCardId,
  ) => {
    ok: boolean;
    cardId?: RogueCardId;
    newLevel?: number;
    reason?: string;
  };
  onSellCard: (cardId: RogueCardId) => { ok: boolean; refund?: number; reason?: string };
  onRerollShopMarket: () => { ok: boolean; reason?: string };
  onBuyTacticalItem: (id: TacticalItemId) => { ok: boolean; reason?: string };
  onBuyPriceBoost: (id: PriceBoostId) => { ok: boolean; newLevel?: number; reason?: string };
  getPriceBoostCost: (id: PriceBoostId) => number;
  onBuyUpgrade: (id: UpgradeId) => { ok: boolean; reason?: string };
  getUpgradeCost: (id: UpgradeId) => number | null;
  onProceedFromShop: () => void;

  // Contract 2-pick
  onSelectContractAndStartNight: (contractId: NightContractId) => boolean;

  // Meta & Build
  onSelectStarter: (starterId: StarterId) => boolean;
  onUnlockStarter: (starterId: StarterId) => { ok: boolean; reason?: string };
  onBuyMetaTalent: (talentId: MetaTalentId) => { ok: boolean; reason?: string };
  onSetHeat: (heat: HeatLevel) => void;
  getBuildSummary: () => BuildSummary;

  // Audio & Settings
  onToggleMute: () => void;
  onSetAutoUltimate: (enabled: boolean) => void;
  onSetDifficulty: (difficulty: DifficultyMode) => void;
  onApplyCustomBgmUrl: (url: string) => Promise<boolean>;
  onApplyCustomBgmFile: (file: File) => Promise<boolean>;
  onResetCustomBgm: () => void;
  getCustomBgmLabel: () => string;
  onResetSave: () => void;
  onUiClick: () => void;
  onCloseSettings?: () => void;
  onCloseBuild?: () => void;
  onCloseMeta?: () => void;
}

function supplyPrice(amount: number): string {
  return `${formatCNNumber(amount)} 金`;
}

const RARITY_LABELS: Record<CardRarity, string> = {
  common: '普通',
  rare: '稀有',
  legendary: '传奇',
  cursed: '诅咒遗物',
};

const CHAIN_ROLE_INFO: Record<RogueCardDef['chainRole'], { label: string; cls: string }> = {
  core: { label: '核心件', cls: 'role-core' },
  trigger: { label: '触发器', cls: 'role-trigger' },
  multiplier: { label: '乘区雪崩', cls: 'role-multiplier' },
  cursed: { label: '诅咒遗物', cls: 'role-cursed' },
};

const ARCHETYPE_INFO: Record<RogueArchetype, { icon: string; name: string }> = {
  blaze: { icon: '🔥', name: '爆油连环流' },
  spice: { icon: '🌶️', name: '香气蔓延流' },
  side: { icon: '🕊️', name: '鸽王冰火流' },
  curse: { icon: '💀', name: '高危诅咒流' },
  flex: { icon: '🌟', name: '通用乘区流' },
};

const AUTOMATION_GOD_GEAR_ORDER: UpgradeId[] = ['auto_fryer_arm', 'smart_conveyor', 'helper_king'];

const ACT_LABELS: Record<1 | 2 | 3 | 4, string> = {
  1: '第一幕 · 烟火初起',
  2: '第二幕 · 霓虹深巷',
  3: '第三幕 · 宵夜修罗',
  4: '无尽修罗夜',
};

const BOSS_ORDER: BossId[] = ['college_horde', 'overtime_workers', 'rascal_frenzy'];

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatHearts(current: number, max: number): string {
  const safeMax = Math.max(1, max);
  const safeCur = Math.max(0, Math.min(safeMax, current));
  return `${'❤️'.repeat(safeCur)}${'🖤'.repeat(safeMax - safeCur)}`;
}

function getCardLevelDesc(card: RogueCardDef, level: number): string {
  const idx = Math.max(0, Math.min(card.levelDescs.length - 1, level - 1));
  return card.levelDescs[idx] ?? card.desc;
}

function renderStarBadgeHtml(level: number): string {
  if (level >= 3) {
    return '<span class="star-badge star-3">★★★ 金卡</span>';
  }
  if (level === 2) {
    return '<span class="star-badge star-2">★★ Lv.2</span>';
  }
  return '<span class="star-badge star-1">★ Lv.1</span>';
}

function renderStarCompact(level: number): string {
  if (level >= 3) return '★★★';
  if (level === 2) return '★★';
  return '★';
}

function getEquippedCardList(
  cards: Partial<Record<RogueCardId, number>> | undefined,
): Array<{ id: RogueCardId; stacks: number }> {
  if (!cards) return [];
  return (Object.entries(cards) as Array<[RogueCardId, number | undefined]>)
    .filter((entry): entry is [RogueCardId, number] => Boolean(entry[1] && entry[1] > 0 && ROGUE_CARD_MAP[entry[0]]))
    .map(([id, stacks]) => ({ id, stacks }));
}

function getDeckSlotStats(
  source: Pick<HudSnapshot, 'usedCardSlots' | 'maxCardSlots' | 'cards'> | Pick<BuildSummary, 'usedCardSlots' | 'maxCardSlots' | 'cards'>,
): { used: number; max: number; isFull: boolean } {
  const fallbackUsed = Array.isArray(source.cards)
    ? source.cards.length
    : getEquippedCardList(source.cards).length;
  const used = typeof source.usedCardSlots === 'number' ? source.usedCardSlots : fallbackUsed;
  const max =
    typeof source.maxCardSlots === 'number' && source.maxCardSlots > 0
      ? source.maxCardSlots
      : MAX_CORE_CARD_SLOTS;
  return { used, max, isFull: used >= max };
}

function renderSlotHeaderBadgeHtml(used: number, max: number, testId: string): string {
  const isFull = used >= max;
  const stateCls = isFull ? 'slot-full' : used >= max - 1 ? 'slot-near' : '';
  return `<span class="px-tag slot-badge ${stateCls}" data-testid="${testId}">🃏 卡槽 ${used} / ${max}${isFull ? ' 已满' : ''}</span>`;
}

function canSellInPhase(phase: GamePhase | undefined): boolean {
  return (
    phase === 'draft' ||
    phase === 'shop' ||
    phase === 'paused' ||
    phase === 'playing' ||
    phase === 'contract'
  );
}

function formatPriceBoostCumulative(id: PriceBoostId, level: number): string {
  if (level <= 0) {
    return id === 'spice_crit_price'
      ? '尚未增幅 · 每级全局倍率连乘 ×1.22（破限冲百万核心！）'
      : '尚未提价 · 无限叠加无上限';
  }
  switch (id) {
    case 'cutlet_price':
      return `已累计：招牌大鸡排基础底价 ${formatCNDelta(level * 12)}`;
    case 'fry_sides_price':
      return `已累计：炸鸡腿 / 香酥鸡块底价 ${formatCNDelta(level * 10)}`;
    case 'burger_price':
      return `已累计：招牌鸡腿堡底价 ${formatCNDelta(level * 16)}`;
    case 'sides_drinks_price':
      return `已累计：烤肠 / 冰饮底价 ${formatCNDelta(level * 8)}`;
    case 'spice_crit_price': {
      const mult = Math.pow(1.22, level);
      return `已累计：全局最终倍率 ${formatMult(mult)}（×1.22^${level} 核爆连乘！）`;
    }
  }
}

function formatPriceBoostCompact(id: PriceBoostId, level: number): string {
  switch (id) {
    case 'cutlet_price':
      return formatCNDelta(level * 12);
    case 'fry_sides_price':
      return formatCNDelta(level * 10);
    case 'burger_price':
      return formatCNDelta(level * 16);
    case 'sides_drinks_price':
      return formatCNDelta(level * 8);
    case 'spice_crit_price':
      return formatMult(Math.pow(1.22, level));
  }
}

function renderSpectaclePreviewBadgeHtml(build: BuildSummary, compact = false): string {
  const spec = SPECTACLE_DEFINITIONS[build.activeSpectacleKind];
  const levels = build.cards.reduce((sum, card) => sum + (card.sealed ? 0 : card.stacks), 0);
  const coins = getClimaxCoinCount(levels);
  const coinHint = coins === MAX_CLIMAX_COINS ? '已满级' : `核心卡每升一级 +${COINS_PER_CARD_LEVEL} 枚`;
  const coinPreview = `收尾金币雨 ${coins} 枚 · ${coinHint}`;
  const styleAttr = `--spec-accent:${spec.accentColor};--spec-secondary:${spec.secondaryColor};`;
  if (compact) {
    return `
      <div
        class="spectacle-preview-badge compact"
        data-testid="spectacle-preview-badge"
        style="${styleAttr}"
      >
        <span class="spectacle-preview-kicker">🎆 当前绑定奇观：</span>
        <span class="spectacle-preview-name">${escapeHtml(spec.icon)} ${escapeHtml(spec.name)}</span>
        <span class="spectacle-preview-tagline-inline">${coinPreview}</span>
      </div>
    `;
  }
  return `
    <div
      class="spectacle-preview-badge"
      data-testid="spectacle-preview-badge"
      style="${styleAttr}"
    >
      <div class="spectacle-preview-icon" aria-hidden="true">${escapeHtml(spec.icon)}</div>
      <div class="spectacle-preview-body">
        <div class="spectacle-preview-head">
          <span class="spectacle-preview-kicker">🎆 当前绑定全屏奇观大招</span>
          <span class="px-tag gold">${escapeHtml(spec.shortName)}</span>
        </div>
        <div class="spectacle-preview-name">${escapeHtml(spec.icon)} ${escapeHtml(spec.name)}</div>
        <div class="spectacle-preview-tagline">${coinPreview}</div>
      </div>
    </div>
  `;
}

function renderFireTierBadgeHtml(ratio: number): string {
  const safeRatio = Number.isFinite(ratio) ? Math.max(0, ratio) : 0;
  const pct = Math.round(safeRatio * 100);
  if (safeRatio >= 5.0) {
    return `<span class="px-tag fire-tier-3" data-testid="settlement-fire-tier">⚡ 紫金雷电 ${pct}%</span>`;
  }
  if (safeRatio >= 2.0) {
    return `<span class="px-tag fire-tier-2" data-testid="settlement-fire-tier">🔥 蓝焰暴涨 ${pct}%</span>`;
  }
  if (safeRatio >= 1.0) {
    return `<span class="px-tag fire-tier-1" data-testid="settlement-fire-tier">✨ 金边达标 ${pct}%</span>`;
  }
  return `<span class="px-tag" data-testid="settlement-fire-tier">📊 营收达成 ${pct}%</span>`;
}

function getChickenKingEmblemSvg(): string {
  return `
    <svg
      width="50"
      height="50"
      viewBox="0 0 20 20"
      shape-rendering="crispEdges"
      aria-hidden="true"
      style="flex-shrink:0;filter:drop-shadow(0 3px 0 #070a18)"
    >
      <circle cx="10" cy="10" r="9.5" fill="#DC161E" />
      <circle cx="10" cy="10" r="8" fill="#FFE41E" />
      <rect x="4" y="3" width="1" height="1" fill="#DC161E" />
      <rect x="7" y="2" width="1" height="1" fill="#DC161E" />
      <rect x="9.5" y="1.5" width="1.2" height="1.2" fill="#DC161E" />
      <rect x="12" y="2" width="1" height="1" fill="#DC161E" />
      <rect x="15" y="3" width="1" height="1" fill="#DC161E" />
      <rect x="5" y="4" width="1" height="2" fill="#DC161E" />
      <rect x="7" y="3" width="1" height="3" fill="#DC161E" />
      <rect x="9" y="3" width="2" height="3" fill="#DC161E" />
      <rect x="12" y="3" width="1" height="3" fill="#DC161E" />
      <rect x="14" y="4" width="1" height="2" fill="#DC161E" />
      <rect x="5" y="6" width="10" height="2" fill="#DC161E" />
      <rect x="6" y="7" width="8" height="1" fill="#FFAA2B" />
      <rect x="7" y="8" width="7" height="6" fill="#FFFDF6" />
      <rect x="6" y="9" width="1" height="4" fill="#FFFDF6" />
      <rect x="8" y="14" width="6" height="2" fill="#FFFDF6" />
      <rect x="13" y="9" width="2" height="5" fill="#EDE3CC" />
      <rect x="4" y="10" width="2" height="2" fill="#FFAA2B" />
      <rect x="3" y="11" width="1" height="1" fill="#DC161E" />
      <rect x="4" y="12" width="2" height="1" fill="#DC161E" />
      <rect x="7" y="9" width="3" height="2" fill="#DC161E" />
      <rect x="8" y="9" width="2" height="2" fill="#FFFDF6" />
      <rect x="8" y="10" width="1" height="1" fill="#0B1026" />
      <rect x="6" y="13" width="2" height="2" fill="#DC161E" />
      <rect x="7" y="15" width="1" height="1" fill="#940C13" />
    </svg>
  `.trim();
}

function getRankStyle(rank: ShiftRank): string {
  switch (rank) {
    case 'S':
      return 'background:#dc161e;color:#ffe41e;border-color:#ffe41e;';
    case 'A':
      return 'background:#d96b00;color:#fff8e7;border-color:#ffe41e;';
    case 'B':
      return 'background:#2366a8;color:#fff8e7;border-color:#38e2f2;';
    case 'C':
      return 'background:#3b4668;color:#d7e0f5;border-color:#9eb0d6;';
  }
}

export class UIOverlays {
  private readonly root: HTMLElement;
  private readonly callbacks: OverlayCallbacks;

  private settingsOpen = false;
  private metaOpen = false;
  private buildOpen = false;
  private shopTab: ShopTab = 'cards';
  private metaTab: MetaTab = 'starters';
  private confirmResetPending = false;
  private lastPhase: GamePhase | null = null;
  private lastRenderKey = '';

  private lastSnapshot: HudSnapshot | null = null;
  private lastSave: SaveData | null = null;
  private lastSummary: ShiftSummary | null = null;
  private lastRunOver: RunOverSummary | null = null;

  private toastEl: HTMLDivElement | null = null;
  private toastTimer: number | null = null;

  constructor(root: HTMLElement, callbacks: OverlayCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
  }

  public hasBlockingModal(): boolean {
    return this.settingsOpen || this.metaOpen || this.buildOpen;
  }

  public isSettingsOpen(): boolean {
    return this.settingsOpen;
  }

  public isMetaOpen(): boolean {
    return this.metaOpen;
  }

  public isBuildOpen(): boolean {
    return this.buildOpen;
  }

  public openSettings(): void {
    this.metaOpen = false;
    this.buildOpen = false;
    if (this.settingsOpen) return;
    this.settingsOpen = true;
    this.confirmResetPending = false;
    this.forceRender();
  }

  public closeSettings(notifyCallback = true): void {
    if (!this.settingsOpen) return;
    this.settingsOpen = false;
    this.confirmResetPending = false;
    this.forceRender();
    if (notifyCallback) {
      this.callbacks.onCloseSettings?.();
    }
  }

  public openMeta(tab?: MetaTab): void {
    this.settingsOpen = false;
    this.buildOpen = false;
    if (tab) {
      this.metaTab = tab;
    }
    this.metaOpen = true;
    this.forceRender();
  }

  public closeMeta(notifyCallback = true): void {
    if (!this.metaOpen) return;
    this.metaOpen = false;
    this.forceRender();
    if (notifyCallback) {
      this.callbacks.onCloseMeta?.();
    }
  }

  public openBuild(): void {
    this.settingsOpen = false;
    this.metaOpen = false;
    if (this.buildOpen) return;
    this.buildOpen = true;
    this.forceRender();
  }

  public closeBuild(notifyCallback = true): void {
    if (!this.buildOpen) return;
    this.buildOpen = false;
    this.forceRender();
    if (notifyCallback) {
      this.callbacks.onCloseBuild?.();
    }
  }

  public closeAllModals(notifyCallbacks = false): void {
    const hadSettings = this.settingsOpen;
    const hadBuild = this.buildOpen;
    const hadMeta = this.metaOpen;
    this.settingsOpen = false;
    this.buildOpen = false;
    this.metaOpen = false;
    this.confirmResetPending = false;
    if (hadSettings || hadBuild || hadMeta) {
      this.forceRender();
      if (notifyCallbacks) {
        if (hadSettings) this.callbacks.onCloseSettings?.();
        if (hadBuild) this.callbacks.onCloseBuild?.();
        if (hadMeta) this.callbacks.onCloseMeta?.();
      }
    }
  }

  public showToast(message: string, durationMs = 2200): void {
    if (!this.toastEl) {
      const el = document.createElement('div');
      el.className = 'px-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
      this.toastEl = el;
    }
    this.toastEl.textContent = message;
    this.toastEl.style.display = 'block';
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      if (this.toastEl) {
        this.toastEl.style.display = 'none';
      }
      this.toastTimer = null;
    }, durationMs);
  }

  public sync(
    snapshot: HudSnapshot,
    save: SaveData,
    summary: ShiftSummary | null,
    runOver: RunOverSummary | null = null,
  ): void {
    if (
      snapshot.phase === 'shop' &&
      this.lastPhase !== 'shop' &&
      this.lastPhase !== 'contract'
    ) {
      this.shopTab = 'cards';
    }
    this.lastPhase = snapshot.phase;

    this.lastSnapshot = snapshot;
    this.lastSave = save;
    this.lastSummary = summary;
    this.lastRunOver = runOver;

    const key = this.computeRenderKey(snapshot, save, summary, runOver);
    if (key === this.lastRenderKey) {
      return;
    }
    this.lastRenderKey = key;
    this.render(snapshot, save, summary, runOver);
  }

  public forceRender(): void {
    this.lastRenderKey = '';
    if (this.lastSnapshot && this.lastSave) {
      this.sync(this.lastSnapshot, this.lastSave, this.lastSummary, this.lastRunOver);
    }
  }

  public dispose(): void {
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.toastEl) {
      this.toastEl.remove();
      this.toastEl = null;
    }
    this.root.innerHTML = '';
  }

  private computeRenderKey(
    snapshot: HudSnapshot,
    save: SaveData,
    summary: ShiftSummary | null,
    runOver: RunOverSummary | null,
  ): string {
    if (this.settingsOpen) {
      return [
        'settings',
        save.muted ? '1' : '0',
        save.autoUltimate,
        save.meta.selectedHeat,
        save.difficulty,
        save.customBgmUrl,
        this.callbacks.getCustomBgmLabel(),
        this.confirmResetPending ? '1' : '0',
      ].join('|');
    }

    if (this.metaOpen) {
      const m = save.meta;
      const talentSig = META_TALENTS.map((t) => m.talents[t.id] ?? 0).join(',');
      return [
        'meta',
        this.metaTab,
        m.starEmblems,
        m.totalEmblemsEarned,
        m.selectedStarter,
        m.unlockedStarters.join(','),
        m.unlockedLegendaries.join(','),
        m.defeatedBossesEver.join(','),
        m.runsCompleted,
        m.highestHeatCleared,
        talentSig,
        save.achievements.length,
      ].join('|');
    }

    if (this.buildOpen) {
      const build = this.callbacks.getBuildSummary();
      const cardsSig = build.cards.map((c) => `${c.id}:${c.stacks}:${c.sealed ? 1 : 0}`).join(',');
      const upgSig = UPGRADES.map((u) => build.upgrades[u.id] ?? 0).join(',');
      const priceSig = PRICE_BOOSTS.map((p) => build.priceBoosts?.[p.id] ?? 0).join(',');
      const tactSig = (build.activeTacticals ?? []).join(',');
      return [
        'build',
        snapshot.phase,
        snapshot.money,
        build.usedCardSlots,
        build.maxCardSlots,
        build.starterId,
        build.heat,
        build.activeContract ?? '',
        build.dominantArchetype ?? '',
        build.activeSpectacleKind,
        snapshot.boss?.id ?? '',
        snapshot.boss?.sealedCardId ?? '',
        snapshot.boss?.sealedServesRemaining ?? 0,
        snapshot.boss?.progress ?? 0,
        build.pigeonWorkers ?? 0,
        build.pigeonKingTier ?? 0,
        tactSig,
        priceSig,
        cardsSig,
        upgSig,
      ].join('|');
    }

    switch (snapshot.phase) {
      case 'playing':
        return 'playing';
      case 'title': {
        const m = save.meta;
        const hasRun = this.callbacks.hasActiveRun();
        return [
          'title',
          save.autoUltimate,
          hasRun ? '1' : '0',
          save.activeRun?.day ?? 0,
          save.activeRun?.pendingStep ?? '',
          m.starEmblems,
          m.selectedStarter,
          m.unlockedStarters.join(','),
          m.selectedHeat,
          m.runsCompleted,
          m.defeatedBossesEver.length,
          m.highestHeatCleared,
        ].join('|');
      }
      case 'paused':
        return [
          'paused',
          snapshot.autoUltimate,
          snapshot.day,
          snapshot.mode,
          snapshot.heat,
          snapshot.shiftEarnings,
          snapshot.nightQuota,
          snapshot.queueRemaining,
          snapshot.queueTotal,
          snapshot.shiftReadyToClose ? '1' : '0',
          snapshot.simSpeed,
          snapshot.activeSpectacleKind,
          snapshot.hearts,
          snapshot.maxHearts,
          snapshot.serveCount,
          snapshot.maxCombo,
          snapshot.totalCardCount,
          snapshot.usedCardSlots,
          snapshot.maxCardSlots,
        ].join('|');
      case 'settlement':
        return [
          'settlement',
          summary?.day ?? 0,
          summary?.act ?? 1,
          summary?.mode ?? '',
          summary?.netProfit ?? 0,
          summary?.nightQuota ?? 0,
          summary?.revenueRatio ?? 0,
          summary?.rank ?? '',
          summary?.quotaMet ? '1' : '0',
          summary?.heartsRemaining ?? 0,
          summary?.heartDelta ?? 0,
          summary?.takeoutClears ?? 0,
          summary?.spectaclesFired ?? 0,
          summary?.chainTriggers ?? 0,
          summary?.bossId ?? '',
          summary?.bossDefeated ? '1' : '0',
          summary?.unlockedLegendaryCard ?? '',
          summary?.storyCompleted ? '1' : '0',
          summary?.runFailed ? '1' : '0',
          summary?.newAchievements.join(',') ?? '',
          save.money,
          save.reputation,
        ].join('|');
      case 'draft': {
        const cardSig = Object.entries(snapshot.cards)
          .map(([k, v]) => `${k}:${v}`)
          .join(',');
        return [
          'draft',
          snapshot.day,
          snapshot.money,
          snapshot.activeSpectacleKind,
          snapshot.usedCardSlots,
          snapshot.maxCardSlots,
          snapshot.totalCardCount,
          snapshot.draft?.options.join(',') ?? '',
          snapshot.draft?.freeRerollsLeft ?? 0,
          snapshot.draft?.rerollCost ?? 0,
          snapshot.draft?.rerollCount ?? 0,
          cardSig,
        ].join('|');
      }
      case 'shop': {
        const upgSig = UPGRADES.map((u) => snapshot.upgrades[u.id] ?? save.upgrades[u.id] ?? 0).join(
          ',',
        );
        const cardSig = Object.entries(snapshot.cards)
          .map(([k, v]) => `${k}:${v}`)
          .join(',');
        const marketOffersSig = (snapshot.shopMarket?.cardOffers ?? [])
          .map((o) => `${o.cardId}:${o.price}:${o.sold ? 1 : 0}`)
          .join(',');
        const marketBoughtSig = (snapshot.shopMarket?.boughtTacticals ?? []).join(',');
        const activeTactSig = (snapshot.activeTacticals ?? []).join(',');
        const priceSig = PRICE_BOOSTS.map((p) => snapshot.priceBoosts?.[p.id] ?? 0).join(',');
        const pigeonSig = snapshot.pigeonSquad
          ? `${snapshot.pigeonSquad.workers}:${snapshot.pigeonSquad.kingEvolved ? 1 : 0}:${snapshot.pigeonSquad.kingTier}`
          : '0:0:0';
        return [
          'shop',
          this.shopTab,
          snapshot.day,
          snapshot.money,
          save.money,
          snapshot.activeSpectacleKind,
          snapshot.usedCardSlots,
          snapshot.maxCardSlots,
          snapshot.hearts,
          snapshot.maxHearts,
          save.reputation,
          snapshot.ultCharge,
          snapshot.shopMarket?.rerollCount ?? 0,
          snapshot.shopMarket?.rerollCost ?? 0,
          marketOffersSig,
          marketBoughtSig,
          activeTactSig,
          priceSig,
          pigeonSig,
          upgSig,
          cardSig,
        ].join('|');
      }
      case 'contract':
        return [
          'contract',
          snapshot.money,
          snapshot.activeSpectacleKind,
          snapshot.usedCardSlots,
          snapshot.maxCardSlots,
          snapshot.totalCardCount,
          snapshot.hearts,
          snapshot.maxHearts,
          snapshot.contractOffer?.nextDay ?? 0,
          snapshot.contractOffer?.isBossNight ? '1' : '0',
          snapshot.contractOffer?.bossId ?? '',
          snapshot.contractOffer?.options.join(',') ?? '',
        ].join('|');
      case 'run_over':
        return [
          'run_over',
          runOver?.victory ? '1' : '0',
          runOver?.canContinueEndless ? '1' : '0',
          runOver?.nightsCleared ?? 0,
          runOver?.reachedDay ?? 0,
          runOver?.totalMoneyEarned ?? 0,
          runOver?.totalEmblemsEarned ?? 0,
          save.meta.starEmblems,
          runOver?.newlyUnlockedLegendaries.join(',') ?? '',
          runOver?.cardsCollected.length ?? 0,
        ].join('|');
    }
  }

  private render(
    snapshot: HudSnapshot,
    save: SaveData,
    summary: ShiftSummary | null,
    runOver: RunOverSummary | null,
  ): void {
    if (this.settingsOpen) {
      this.renderSettingsModal(save);
      return;
    }
    if (this.metaOpen) {
      this.renderMetaHallModal(save);
      return;
    }
    if (this.buildOpen) {
      this.renderBuildModal(snapshot);
      return;
    }

    switch (snapshot.phase) {
      case 'playing':
        this.root.innerHTML = '';
        return;
      case 'title':
        this.renderTitleScreen(save);
        return;
      case 'paused':
        this.renderPauseModal(snapshot);
        return;
      case 'settlement':
        if (summary) {
          this.renderSettlementModal(summary, save);
        } else {
          this.root.innerHTML = '';
        }
        return;
      case 'draft':
        this.renderDraftModal(snapshot);
        return;
      case 'shop':
        this.renderShopModal(snapshot, save);
        return;
      case 'contract':
        this.renderContractModal(snapshot);
        return;
      case 'run_over':
        this.renderRunOverModal(runOver, save);
        return;
    }
  }

  private renderTitleScreen(save: SaveData): void {
    const meta = save.meta;
    const hasRun = this.callbacks.hasActiveRun() && Boolean(save.activeRun?.active);
    const activeRunDay = save.activeRun?.day ?? 1;
    const selectedHeatDef = HEAT_LEVELS[meta.selectedHeat] ?? HEAT_LEVELS[0];

    const statusLine =
      meta.runsCompleted > 0 || meta.defeatedBossesEver.length > 0
        ? `累计封神 ${meta.runsCompleted} 次 · 击破 Boss ${meta.defeatedBossesEver.length}/3 · 最高热度 热度 ${meta.highestHeatCleared}`
        : `点「一键出餐」或按空格下锅，等按钮亮起「金脆起锅」再点。连击攒能量，${save.autoUltimate ? '满格自动放大招！' : '满格后点顶部大招或按 X！'}`;

    const starterChipsHtml = STARTERS.map((starter) => {
      const unlocked = meta.unlockedStarters.includes(starter.id);
      const selected = unlocked && meta.selectedStarter === starter.id;
      return `
        <button
          type="button"
          id="title-starter-${starter.id}"
          data-testid="title-starter-${starter.id}"
          class="starter-chip ${selected ? 'selected' : ''} ${unlocked ? '' : 'locked'}"
          aria-pressed="${selected}"
        >
          <div class="starter-chip-top">
            <span class="starter-chip-name">${escapeHtml(starter.icon)} ${escapeHtml(starter.name)}</span>
            ${selected ? '<span>✓</span>' : unlocked ? '' : '<span>🔒</span>'}
          </div>
          <div class="starter-chip-sub">
            ${unlocked ? escapeHtml(starter.title) : `🔒 需${starter.unlockCost}星徽`}
          </div>
        </button>
      `;
    }).join('');

    const heatBtnsHtml = HEAT_LEVELS.map((h) => {
      const active = meta.selectedHeat === h.level;
      return `
        <button
          type="button"
          id="btn-heat-${h.level}"
          data-testid="btn-heat-${h.level}"
          class="heat-btn ${active ? 'active' : ''}"
          aria-pressed="${active}"
        >
          ${h.level === 0 ? '🌙' : '🔥'} 热度 ${h.level}
        </button>
      `;
    }).join('');

    this.root.innerHTML = `
      <div class="px-backdrop title-backdrop" data-testid="overlay-title">
        <section class="px-panel wide" role="dialog" aria-label="正新鸡排：像素深夜摊 主标题">
          <div class="px-panel-body">
            <div class="title-hero">
              ${getChickenKingEmblemSvg()}
              <div class="title-badge-row">
                <span class="px-tag hot">12夜奇观破限肉鸽</span>
                <span class="px-tag gold">不限时客潮 · 1x/1.5x倍速</span>
                <span class="px-tag violet">四大全屏奇观 · 规则Boss</span>
                <span class="px-tag emblem" data-testid="title-star-emblems">⭐ ${meta.starEmblems} 鸡王星徽</span>
              </div>
              <h1 class="title-main-h1">正新鸡排：像素深夜摊</h1>
              <p class="title-sub">${escapeHtml(statusLine)}</p>
            </div>

            <div class="title-section-block">
              <div class="title-section-head">
                <span>🎭 开局身份选择</span>
                <span class="title-section-hint">${escapeHtml(STARTER_MAP[meta.selectedStarter]?.archetypeHint ?? '')}</span>
              </div>
              <div class="starter-picker-row" role="group" aria-label="开局身份">
                ${starterChipsHtml}
              </div>
            </div>

            <div class="title-section-block">
              <div class="title-section-head">
                <span>🔥 热度阶梯（挑战与星徽加成）</span>
                <span class="title-section-hint">${escapeHtml(selectedHeatDef.badge)} · 星徽 ×${selectedHeatDef.emblemBonusMult.toFixed(2)}</span>
              </div>
              <div class="heat-ladder-row" role="group" aria-label="热度阶梯">
                ${heatBtnsHtml}
              </div>
              <div class="heat-desc-line">${escapeHtml(selectedHeatDef.name)}：${escapeHtml(selectedHeatDef.desc)}</div>
            </div>

            <div class="guide-grid" aria-label="核心爽玩指南">
              <div class="guide-step">
                <div class="guide-step-num">🌊 不限时客潮波次</div>
                <div class="guide-step-desc">演完大招再点 🏮 打烊结算 [Enter]，支持 1x / 1.5x 倍速</div>
              </div>
              <div class="guide-step">
                <div class="guide-step-num">🔥 狂热→超频爆金</div>
                <div class="guide-step-desc">越炸越爽无惩罚，满槽自动免糊 + 充能飙升</div>
              </div>
              <div class="guide-step">
                <div class="guide-step-num">🎆 四大奇观 · ${save.autoUltimate ? '满格自动释放' : '手动释放 [X]'}</div>
                <div class="guide-step-desc">冲天爆塔 / 魔鬼辣浪 / 百鸽掠金 / 芯片核爆</div>
              </div>
              <div class="guide-step">
                <div class="guide-step-num">一键出餐 · 空格</div>
                <div class="guide-step-desc">下锅、起锅、撒料、赶鸽子都能点</div>
              </div>
              <div class="guide-step">
                <div class="guide-step-num">💰 打烊领进货金</div>
                <div class="guide-step-desc">营收用来达标，进货金买卡、升级设备</div>
              </div>
              <div class="guide-step">
                <div class="guide-step-num">Tab 查Build卖卡</div>
                <div class="guide-step-desc">随时查看绑定奇观与出售旧卡精炼流派</div>
              </div>
            </div>
          </div>

          <footer class="px-panel-footer" style="flex-direction:column;align-items:stretch;gap:7px;">
            <div class="title-actions">
              ${
                hasRun
                  ? `
                <button
                  type="button"
                  id="btn-continue-run"
                  data-testid="btn-continue-run"
                  class="px-btn primary lg full-span"
                >
                  ▶ 继续本局 · 第 ${activeRunDay} 夜
                </button>
                <button
                  type="button"
                  id="btn-start-story"
                  data-testid="btn-start-story"
                  class="px-btn"
                >
                  🔥 开启新局 · 12夜肉鸽
                </button>
              `
                  : `
                <button
                  type="button"
                  id="btn-start-story"
                  data-testid="btn-start-story"
                  class="px-btn primary lg full-span"
                >
                  🔥 开始 12 夜肉鸽开摊
                </button>
              `
              }
              <button
                type="button"
                id="btn-open-meta"
                data-testid="btn-open-meta"
                class="px-btn"
              >
                <span>👑 摊主传承大厅 ·</span>
                <span class="meta-emblem-pill">★ ${meta.starEmblems}</span>
              </button>
              <button
                type="button"
                id="btn-open-settings-title"
                data-testid="btn-open-settings-title"
                class="px-btn secondary ${hasRun ? 'full-span' : ''}"
              >
                ⚙️ 音效与设置
              </button>
            </div>
            <p class="disclaimer-note">
              ※ 非官方、非商业粉丝向独立小游戏技术实验；纯本地运行，零外部 API 依赖。
            </p>
          </footer>
        </section>
      </div>
    `;

    for (const starter of STARTERS) {
      const unlocked = meta.unlockedStarters.includes(starter.id);
      this.bindClick(`title-starter-${starter.id}`, () => {
        this.callbacks.onUiClick();
        if (unlocked) {
          this.callbacks.onSelectStarter(starter.id);
          this.showToast(`🎭 已选择开局身份：「${starter.name}」`);
        } else {
          this.openMeta('starters');
        }
      });
    }

    for (const h of HEAT_LEVELS) {
      this.bindClick(`btn-heat-${h.level}`, () => {
        this.callbacks.onUiClick();
        this.callbacks.onSetHeat(h.level);
        this.showToast(`🔥 已切换至 ${h.name}`);
      });
    }

    this.bindClick('btn-continue-run', () => {
      this.callbacks.onUiClick();
      this.callbacks.onContinueActiveRun();
    });
    this.bindClick('btn-start-story', () => {
      this.callbacks.onUiClick();
      this.callbacks.onStartNewRun({
        starterId: meta.selectedStarter,
        heat: meta.selectedHeat,
        mode: 'story',
      });
    });
    this.bindClick('btn-open-meta', () => {
      this.callbacks.onUiClick();
      this.openMeta('starters');
    });
    this.bindClick('btn-open-settings-title', () => {
      this.callbacks.onUiClick();
      this.openSettings();
    });
  }

  private renderMetaHallModal(save: SaveData): void {
    const meta = save.meta;
    const totalTalentLv = META_TALENTS.reduce((acc, t) => acc + (meta.talents[t.id] ?? 0), 0);
    const maxTalentLv = META_TALENTS.reduce((acc, t) => acc + t.maxLevel, 0);

    let tabBody = '';
    if (this.metaTab === 'starters') {
      tabBody = this.buildMetaStartersHtml(save);
    } else if (this.metaTab === 'talents') {
      tabBody = this.buildMetaTalentsHtml(save);
    } else {
      tabBody = this.buildMetaCodexHtml(save);
    }

    this.root.innerHTML = `
      <div class="px-backdrop" data-testid="overlay-meta">
        <section class="px-panel xl" role="dialog" aria-label="摊主传承大厅">
          <header class="px-panel-header">
            <h2 class="px-panel-title">👑 摊主传承大厅</h2>
            <div class="px-header-right">
              <span class="px-tag emblem" data-testid="meta-star-emblems">⭐ ${meta.starEmblems} 鸡王星徽</span>
              <button
                type="button"
                id="btn-close-meta"
                data-testid="btn-close-meta"
                class="px-btn secondary sm"
              >
                ✕ 返回
              </button>
            </div>
          </header>

          <div class="px-panel-body">
            <div class="meta-stats-bar">
              <div class="meta-stat-pill">
                <span class="meta-stat-k">12夜封神通关</span>
                <span class="meta-stat-v">${meta.runsCompleted} 次</span>
              </div>
              <div class="meta-stat-pill">
                <span class="meta-stat-k">已击败群像 Boss</span>
                <span class="meta-stat-v">${meta.defeatedBossesEver.length} / 3</span>
              </div>
              <div class="meta-stat-pill">
                <span class="meta-stat-k">最高通关热度</span>
                <span class="meta-stat-v">热度 ${meta.highestHeatCleared}</span>
              </div>
              <div class="meta-stat-pill">
                <span class="meta-stat-k">累计获得星徽</span>
                <span class="meta-stat-v">⭐ ${meta.totalEmblemsEarned}</span>
              </div>
            </div>

            <div class="px-tabs" role="tablist" aria-label="传承大厅分页">
              <button
                type="button"
                id="tab-meta-starters"
                data-testid="tab-meta-starters"
                role="tab"
                aria-selected="${this.metaTab === 'starters'}"
                class="px-tab ${this.metaTab === 'starters' ? 'active' : ''}"
              >
                🎭 开局身份 (${meta.unlockedStarters.length}/${STARTERS.length})
              </button>
              <button
                type="button"
                id="tab-meta-talents"
                data-testid="tab-meta-talents"
                role="tab"
                aria-selected="${this.metaTab === 'talents'}"
                class="px-tab ${this.metaTab === 'talents' ? 'active' : ''}"
              >
                ✨ 摊主传承 (${totalTalentLv}/${maxTalentLv})
              </button>
              <button
                type="button"
                id="tab-meta-codex"
                data-testid="tab-meta-codex"
                role="tab"
                aria-selected="${this.metaTab === 'codex'}"
                class="px-tab ${this.metaTab === 'codex' ? 'active' : ''}"
              >
                🏆 Boss传奇卡池 & 图鉴 (${meta.unlockedLegendaries.length}/3)
              </button>
            </div>

            ${tabBody}
          </div>

          <footer class="px-panel-footer">
            <span style="font-size:11px;color:var(--text-muted);">
              每局通关或结业皆可收获「鸡王星徽」，永久解锁身份、传承与 Boss 传奇卡！
            </span>
            <button
              type="button"
              id="btn-meta-done"
              data-testid="btn-meta-done"
              class="px-btn primary sm"
            >
              返回
            </button>
          </footer>
        </section>
      </div>
    `;

    this.bindClick('btn-close-meta', () => {
      this.callbacks.onUiClick();
      this.closeMeta(true);
    });
    this.bindClick('btn-meta-done', () => {
      this.callbacks.onUiClick();
      this.closeMeta(true);
    });
    this.bindClick('tab-meta-starters', () => {
      this.callbacks.onUiClick();
      this.metaTab = 'starters';
      this.forceRender();
    });
    this.bindClick('tab-meta-talents', () => {
      this.callbacks.onUiClick();
      this.metaTab = 'talents';
      this.forceRender();
    });
    this.bindClick('tab-meta-codex', () => {
      this.callbacks.onUiClick();
      this.metaTab = 'codex';
      this.forceRender();
    });

    if (this.metaTab === 'starters') {
      for (const starter of STARTERS) {
        const unlocked = meta.unlockedStarters.includes(starter.id);
        if (unlocked) {
          this.bindClick(`btn-select-starter-${starter.id}`, () => {
            this.callbacks.onUiClick();
            const ok = this.callbacks.onSelectStarter(starter.id);
            if (ok) {
              this.showToast(`🎭 已切换出战身份：「${starter.name}」`);
              this.forceRender();
            }
          });
        } else {
          this.bindClick(`btn-unlock-starter-${starter.id}`, () => {
            const res = this.callbacks.onUnlockStarter(starter.id);
            if (res.ok) {
              this.showToast(`🎉 解锁并装备新身份「${starter.name}」！`);
              this.forceRender();
            } else {
              this.showToast(res.reason ?? '鸡王星徽不足！');
            }
          });
        }
      }
    } else if (this.metaTab === 'talents') {
      for (const talent of META_TALENTS) {
        this.bindClick(`btn-buy-talent-${talent.id}`, () => {
          const res = this.callbacks.onBuyMetaTalent(talent.id);
          if (res.ok) {
            this.showToast(`✨ 传承「${talent.name}」升级成功！`);
            this.forceRender();
          } else {
            this.showToast(res.reason ?? '鸡王星徽不足！');
          }
        });
      }
    }
  }

  private buildMetaStartersHtml(save: SaveData): string {
    const meta = save.meta;
    const cards = STARTERS.map((s) => {
      const unlocked = meta.unlockedStarters.includes(s.id);
      const selected = unlocked && meta.selectedStarter === s.id;
      const canAfford = meta.starEmblems >= s.unlockCost;
      const perksHtml = s.perks.map((p) => `<li>${escapeHtml(p)}</li>`).join('');

      const actionBtn = unlocked
        ? `
          <button
            type="button"
            id="btn-select-starter-${s.id}"
            data-testid="btn-select-starter-${s.id}"
            class="px-btn sm ${selected ? 'success' : 'primary'}"
            ${selected ? 'disabled' : ''}
          >
            ${selected ? '✓ 当前出战' : '选择出战'}
          </button>
        `
        : `
          <button
            type="button"
            id="btn-unlock-starter-${s.id}"
            data-testid="btn-unlock-starter-${s.id}"
            class="px-btn sm ${canAfford ? '' : 'secondary'}"
            ${canAfford ? '' : 'disabled'}
          >
            🔓 解锁 (⭐ ${s.unlockCost})
          </button>
        `;

      return `
        <article class="starter-card ${selected ? 'active-starter' : ''} ${unlocked ? '' : 'locked-starter'}">
          <div style="display:flex;flex-direction:column;gap:6px;">
            <div class="shop-card-top">
              <div class="shop-card-name">${escapeHtml(s.icon)} ${escapeHtml(s.name)}</div>
              <span class="px-tag ${selected ? 'gold' : unlocked ? 'green' : ''}">
                ${selected ? '出战中' : unlocked ? escapeHtml(s.title) : `🔒 ⭐${s.unlockCost}`}
              </span>
            </div>
            <p class="shop-card-desc">${escapeHtml(s.desc)}</p>
            <ul class="starter-perks">${perksHtml}</ul>
          </div>
          ${actionBtn}
        </article>
      `;
    }).join('');

    return `<div class="starter-grid">${cards}</div>`;
  }

  private buildMetaTalentsHtml(save: SaveData): string {
    const meta = save.meta;
    const cards = META_TALENTS.map((t) => {
      const lv = meta.talents[t.id] ?? 0;
      const maxed = lv >= t.maxLevel;
      const nextCost = maxed ? null : t.costs[lv];
      const canAfford = nextCost !== null && meta.starEmblems >= nextCost;
      const currentDesc = lv > 0 ? t.descPerLevel[lv - 1] : '尚未激活';
      const nextDesc = !maxed ? t.descPerLevel[lv] : '已达最高传承等级';
      const pips = Array.from({ length: t.maxLevel }, (_, idx) =>
        `<span class="talent-pip ${idx < lv ? 'filled' : ''}"></span>`,
      ).join('');

      return `
        <article class="shop-card ${maxed ? 'maxed' : ''}">
          <div style="display:flex;flex-direction:column;gap:6px;">
            <div class="shop-card-top">
              <div class="shop-card-name">${escapeHtml(t.icon)} ${escapeHtml(t.name)}</div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="talent-pips" aria-hidden="true">${pips}</span>
                <span class="shop-card-lv">Lv.${lv}/${t.maxLevel}</span>
              </div>
            </div>
            <p class="shop-card-desc">
              <strong style="color:var(--zx-cyan);">当前：</strong>${escapeHtml(currentDesc)}
            </p>
            <p class="shop-card-meta">
              ${maxed ? '✓ 永久生效中' : `下一级：${escapeHtml(nextDesc)}`}
            </p>
          </div>
          <button
            type="button"
            id="btn-buy-talent-${t.id}"
            data-testid="btn-buy-talent-${t.id}"
            class="px-btn sm ${maxed ? 'success' : canAfford ? 'primary' : 'secondary'}"
            ${maxed || !canAfford ? 'disabled' : ''}
          >
            ${maxed || nextCost === null ? '✓ 已满级' : `升级 (⭐ ${nextCost})`}
          </button>
        </article>
      `;
    }).join('');

    return `<div class="talent-grid">${cards}</div>`;
  }

  private buildMetaCodexHtml(save: SaveData): string {
    const meta = save.meta;
    const bossCardsHtml = BOSS_ORDER.map((bossId) => {
      const boss = BOSS_DEFINITIONS[bossId];
      const card = ROGUE_CARD_MAP[boss.unlocksCardId];
      const unlocked = meta.unlockedLegendaries.includes(boss.unlocksCardId);

      return `
        <article class="shop-card ${unlocked ? 'card-legendary' : ''}" style="${unlocked ? '' : 'opacity:0.82;'}">
          <div style="display:flex;flex-direction:column;gap:6px;">
            <div class="shop-card-top">
              <div class="shop-card-name">第 ${boss.night} 夜 · ${escapeHtml(boss.name)}</div>
              <span class="px-tag ${unlocked ? 'gold' : ''}">
                ${unlocked ? '已解锁入池 ✓' : `击败第${boss.night}夜Boss解锁 🔒`}
              </span>
            </div>
            <div class="boss-rule-box compact">
              <div class="boss-rule-title">${escapeHtml(boss.ruleTitle)}</div>
              <div class="boss-rule-desc">${escapeHtml(boss.ruleDesc)} · 基础目标 ${escapeHtml(formatCNMoney(boss.baseTarget))}</div>
            </div>
            <div style="background:rgba(7,10,24,0.58);border:1px solid ${unlocked ? '#ffe41e' : '#2d3e72'};padding:7px 8px;">
              <div style="font-size:12px;font-weight:900;color:${unlocked ? '#ffe41e' : '#9eb0d6'};margin-bottom:3px;">
                ${escapeHtml(card.icon)} 传奇卡：【${escapeHtml(card.name)}】
              </div>
              <div style="font-size:11px;color:var(--zx-cream);line-height:1.4;">
                ${escapeHtml(card.desc)}
              </div>
            </div>
          </div>
        </article>
      `;
    }).join('');

    const unlockedAchSet = new Set(save.achievements);
    const achCards = ACHIEVEMENTS.map((ach) => {
      const unlocked = unlockedAchSet.has(ach.id);
      return `
        <article class="shop-card ${unlocked ? 'maxed' : ''}" style="${unlocked ? '' : 'opacity:0.68;'}">
          <div class="shop-card-top">
            <div class="shop-card-name">${escapeHtml(ach.icon)} ${escapeHtml(ach.name)}</div>
            <span class="shop-card-lv">${unlocked ? '✓ 已解锁' : '未解锁'}</span>
          </div>
          <p class="shop-card-desc">${escapeHtml(ach.desc)}</p>
        </article>
      `;
    }).join('');

    const comboCards = HIDDEN_COMBOS.map((combo) => {
      const active = combo.requiredUpgrades.every((req) => (save.upgrades[req] ?? 0) > 0);
      const recipeText = combo.items
        .map((it) => {
          const foodName = FOODS[it.food].shortName;
          const seasonName = it.seasoning ? `(${SEASONINGS[it.seasoning].shortName})` : '';
          return `${foodName}${seasonName}`;
        })
        .join(' + ');
      const bonusPct = Math.round((combo.bonusMultiplier - 1) * 100);

      return `
        <article class="shop-card ${active ? 'maxed' : ''}">
          <div class="shop-card-top">
            <div class="shop-card-name">⭐ ${escapeHtml(combo.name)}</div>
            <span class="shop-card-lv">+${bonusPct}% 溢价</span>
          </div>
          <p class="shop-card-desc">搭配：${escapeHtml(recipeText)}</p>
          <p class="shop-card-meta">老饕隐藏大单触发后享受 +${bonusPct}% 额外赏金</p>
        </article>
      `;
    }).join('');

    return `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div>
          <div class="section-subhead">
            <span>🔥 Boss 传奇卡池 (${meta.unlockedLegendaries.length} / 3)</span>
            <span style="font-size:11px;color:var(--text-muted);">击败对应 Boss 后永久解锁进肉鸽 3 选 1 卡池</span>
          </div>
          <div class="shop-grid">${bossCardsHtml}</div>
        </div>
        <div>
          <div class="section-subhead">
            <span>🏆 深夜摊成就勋章 (${save.achievements.length} / ${ACHIEVEMENTS.length})</span>
          </div>
          <div class="shop-grid">${achCards}</div>
        </div>
        <div>
          <div class="section-subhead">
            <span>⭐ 深夜隐藏套餐图鉴 (4 套)</span>
          </div>
          <div class="shop-grid">${comboCards}</div>
        </div>
      </div>
    `;
  }

  private renderSettlementModal(summary: ShiftSummary, save: SaveData): void {
    const dayCfg = getDayConfig(
      summary.day,
      summary.mode === 'endless',
      summary.difficulty === 'hard',
      summary.heat,
    );
    const unlockedBadges = summary.newAchievements
      .map((id) => ACHIEVEMENTS.find((a) => a.id === id))
      .filter((a): a is (typeof ACHIEVEMENTS)[number] => Boolean(a));

    const repSign = summary.reputationDelta >= 0 ? '+' : '';
    const bossDef = summary.bossId ? BOSS_DEFINITIONS[summary.bossId] : null;
    const unlockedLegend = summary.unlockedLegendaryCard
      ? ROGUE_CARD_MAP[summary.unlockedLegendaryCard]
      : null;

    const quotaText = formatCNMoney(summary.nightQuota);
    const netProfitText = formatCNMoney(summary.netProfit);
    const fireTierBadgeHtml = renderFireTierBadgeHtml(summary.revenueRatio);

    const quotaBadgeHtml = bossDef
      ? summary.bossDefeated
        ? `<span class="px-tag green" data-testid="settlement-quota-status">👑 Boss 击破！(目标 ${escapeHtml(quotaText)})</span>`
        : `<span class="px-tag hot" data-testid="settlement-quota-status">💔 Boss 未击破 -1❤️ (目标 ${escapeHtml(quotaText)})</span>`
      : summary.quotaMet
        ? `<span class="px-tag green" data-testid="settlement-quota-status">✅ 营业达标 (目标 ${escapeHtml(quotaText)})${summary.heartDelta > 0 ? ' · +1❤️' : ''}</span>`
        : `<span class="px-tag hot" data-testid="settlement-quota-status">💔 未达标 -1❤️ (目标 ${escapeHtml(quotaText)})</span>`;

    const proceedLabel = summary.storyCompleted
      ? '🏆 查看封神星徽结算'
      : summary.runFailed
        ? '🏆 查看本局星徽结算'
        : '🎴 进入深夜肉鸽 3 选 1';

    const showCashOutBtn = !summary.runFailed && !summary.storyCompleted;

    this.root.innerHTML = `
      <div class="px-backdrop" data-testid="overlay-settlement">
        <section class="px-panel wide" role="dialog" aria-label="打烊结算">
          <header class="px-panel-header">
            <h2 class="px-panel-title">🌙 第 ${summary.day} 夜 · 打烊结算</h2>
            <div class="px-header-right">
              <span class="px-tag gold">${escapeHtml(ACT_LABELS[summary.act])}</span>
              ${summary.heat > 0 ? `<span class="px-tag hot">热度 ${summary.heat}</span>` : ''}
            </div>
          </header>

          <div class="px-panel-body">
            <div class="settlement-hero-row">
              <div
                class="rank-stamp"
                data-testid="settlement-rank"
                style="${getRankStyle(summary.rank)}"
              >
                ${summary.rank}
              </div>
              <div style="flex:1;min-width:0;">
                <div style="font-size:15px;font-weight:900;color:var(--zx-yellow);">
                  ${escapeHtml(dayCfg.title)}
                </div>
                <div class="settlement-status-row">
                  ${quotaBadgeHtml}
                  ${fireTierBadgeHtml}
                  <span class="px-tag" data-testid="settlement-hearts">
                    招牌护盾：${formatHearts(summary.heartsRemaining, summary.maxHearts)} (${summary.heartsRemaining}/${summary.maxHearts})
                  </span>
                </div>
              </div>
            </div>

            ${
              bossDef && summary.bossDefeated
                ? `
              <div class="boss-callout" data-testid="settlement-boss-victory">
                <div class="boss-callout-title">🎉 群像 Boss 击破：${escapeHtml(bossDef.name)}！</div>
                <div>${
                  summary.storyCompleted
                    ? '👑 你已横扫 12 夜三幕终局，正式加冕街角「正新深夜鸡王」！'
                    : '全街沸腾欢呼，街角招牌名声大噪！'
                }</div>
                ${
                  unlockedLegend
                    ? `
                  <div style="background:rgba(12,17,36,0.78);border:2px solid var(--zx-yellow);padding:7px 9px;margin-top:2px;">
                    <strong style="color:var(--zx-yellow);">🌟 永久解锁传奇卡入池：${escapeHtml(unlockedLegend.icon)} 【${escapeHtml(unlockedLegend.name)}】</strong><br />
                    <span style="font-size:11px;color:var(--zx-cream);">${escapeHtml(unlockedLegend.desc)}</span>
                  </div>
                `
                    : ''
                }
              </div>
            `
                : ''
            }

            <div class="stat-grid">
              <div class="stat-box">
                <span class="stat-label">本晚净收益 / 目标</span>
                <span class="stat-val ${summary.netProfit >= summary.nightQuota ? 'good' : summary.netProfit >= 0 ? '' : 'bad'}" data-testid="settlement-net-profit">
                  ${escapeHtml(netProfitText)} / ${escapeHtml(quotaText)}
                </span>
              </div>
              <div class="stat-box">
                <span class="stat-label">本夜进货金 / 余额</span>
                <span class="stat-val" data-testid="settlement-total-money">+${formatCNNumber(summary.supplyAward)} / ${formatCNNumber(save.money)}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">营业收入</span>
                <span class="stat-val">${escapeHtml(formatCNMoney(summary.grossIncome))}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">连击与好评小费</span>
                <span class="stat-val good">${escapeHtml(formatCNDelta(summary.tipIncome))}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">街头事件赏金</span>
                <span class="stat-val good">${escapeHtml(formatCNDelta(summary.eventBonus))}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">街区契约奖励</span>
                <span class="stat-val good">${escapeHtml(formatCNDelta(summary.contractBonus))}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">炸焦与违约损耗</span>
                <span class="stat-val ${summary.wastePenalty > 0 ? 'bad' : ''}">
                  ${escapeHtml(summary.wastePenalty > 0 ? formatCNDelta(-summary.wastePenalty) : formatCNMoney(0))}
                </span>
              </div>
              <div class="stat-box" data-testid="settlement-spectacles-fired">
                <span class="stat-label">🎆 奇观大招</span>
                <span class="stat-val good">奇观大招 ×${summary.spectaclesFired ?? 0}</span>
              </div>
              <div class="stat-box" data-testid="settlement-chain-triggers">
                <span class="stat-label">⚡ 流派连锁</span>
                <span class="stat-val good">连锁触发 ×${summary.chainTriggers ?? 0}</span>
              </div>
              <div class="stat-box" data-testid="settlement-takeout-clears">
                <span class="stat-label">🛵 顺风清仓</span>
                <span class="stat-val good">顺风清仓 ×${summary.takeoutClears ?? 0}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">完美金脆 / 最高连击</span>
                <span class="stat-val good">${summary.perfectPulls} 次 · ×${summary.maxCombo}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">接待 / 流失 · 口碑</span>
                <span class="stat-val">${summary.customersServed} / ${summary.customersLost} · ${repSign}${summary.reputationDelta} (★${save.reputation})</span>
              </div>
            </div>

            <div class="diary-box">
              基础进货金 ${getBaseSupply(summary.day)} · 达标 +${SUPPLY_BONUS.quota} · 5 连击 +${SUPPLY_BONUS.combo} · 每颗契约星徽 +${SUPPLY_BONUS.star}
            </div>
            <div class="diary-box">
              <strong style="color:var(--zx-amber);">📔 深夜摊主日记：</strong>
              ${escapeHtml(summary.diaryLine)}
            </div>

            ${
              unlockedBadges.length > 0
                ? `
              <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                <span style="font-size:12px;font-weight:800;color:var(--zx-yellow);">🏆 新解锁成就：</span>
                ${unlockedBadges
                  .map(
                    (a) =>
                      `<span class="px-tag gold">${escapeHtml(a.icon)} ${escapeHtml(a.name)}</span>`,
                  )
                  .join('')}
              </div>
            `
                : ''
            }
          </div>

          <footer class="px-panel-footer">
            ${
              showCashOutBtn
                ? `
              <button
                type="button"
                id="btn-settlement-cashout"
                data-testid="btn-settlement-cashout"
                class="px-btn secondary sm"
              >
                🏁 提前结业领星徽
              </button>
            `
                : `<span style="font-size:11px;color:var(--text-muted);">${
                    summary.runFailed ? '招牌护盾已耗尽，前往结算本局星徽收益' : '恭喜完成 12 夜终局挑战！'
                  }</span>`
            }
            <button
              type="button"
              id="btn-settlement-proceed"
              data-testid="btn-settlement-proceed"
              class="px-btn primary"
            >
              ${escapeHtml(proceedLabel)}
            </button>
          </footer>
        </section>
      </div>
    `;

    this.bindClick('btn-settlement-proceed', () => {
      this.callbacks.onUiClick();
      this.callbacks.onProceedFromSettlement();
    });
    this.bindClick('btn-settlement-cashout', () => {
      this.callbacks.onUiClick();
      this.callbacks.onCashOutRun();
    });
  }

  private buildDeckSlotStripHtml(
    equippedCards: Array<{ id: RogueCardId; stacks: number }>,
    usedSlots: number,
    maxSlots: number,
  ): string {
    const isFull = usedSlots >= maxSlots;
    const emptyCount = Math.max(0, maxSlots - equippedCards.length);

    const cardChipsHtml = equippedCards
      .map(({ id, stacks }) => {
        const card = ROGUE_CARD_MAP[id];
        const refund = getCardSellRefund(id, stacks);
        const refundMoney = supplyPrice(refund);
        const refundDelta = '+' + refundMoney;
        return `
          <button
            type="button"
            id="btn-sell-card-${id}"
            data-testid="btn-sell-card-${id}"
            class="deck-slot-chip card-${card.rarity} ${stacks >= 3 ? 'is-gold' : ''}"
            title="点击出售「${escapeHtml(card.name)}」返还 ${escapeHtml(refundMoney)} 并腾出 1 个卡槽"
          >
            <div class="deck-slot-chip-top">
              <span class="deck-slot-chip-name">${escapeHtml(card.icon)} ${escapeHtml(card.name)}</span>
              <span class="deck-slot-chip-star">${renderStarCompact(stacks)}</span>
            </div>
            <span class="deck-slot-sell-pill">出售 ${escapeHtml(refundDelta)}</span>
          </button>
        `;
      })
      .join('');

    const emptySlotsHtml = Array.from({ length: emptyCount }, () =>
      '<div class="deck-slot-empty" aria-hidden="true">空卡槽</div>',
    ).join('');

    const hintText = isFull
      ? '卡槽已满。选同名卡可升星，想换流派就点旧卡出售。'
      : '点已装备的卡可以出售，按各级基础价的 60% 返还进货金。';

    return `
      <div
        class="deck-slot-tray ${isFull ? 'is-full-warning' : ''}"
        data-testid="deck-slot-tray"
      >
        <div class="deck-slot-tray-head">
          <span class="deck-slot-tray-title">🃏 已装备 ${usedSlots}/${maxSlots} 槽（点卡出售）</span>
          <span class="px-tag slot-badge ${isFull ? 'slot-full' : ''}">已装备 ${usedSlots}/${maxSlots} 槽</span>
        </div>
        <div class="deck-slot-tray-hint">${escapeHtml(hintText)}</div>
        <div class="deck-slot-grid">
          ${cardChipsHtml}
          ${emptySlotsHtml}
        </div>
      </div>
    `;
  }

  private bindDeckSellButtons(cards: Array<{ id: RogueCardId; stacks: number }>): void {
    for (const { id, stacks } of cards) {
      this.bindClick(`btn-sell-card-${id}`, () => {
        const card = ROGUE_CARD_MAP[id];
        const expectedRefund = getCardSellRefund(id, stacks);
        const res = this.callbacks.onSellCard(id);
        if (res.ok) {
          const refund = res.refund ?? expectedRefund;
          this.showToast(`💰 出售「${card.name}」返还 ${supplyPrice(refund)}，腾出 1 个卡槽！`);
          this.forceRender();
        } else {
          this.showToast(res.reason ?? '当前无法出售该卡片！');
        }
      });
    }
  }

  private renderDraftModal(snapshot: HudSnapshot): void {
    const draft = snapshot.draft;
    const options = draft?.options ?? [];
    const freeLeft = draft?.freeRerollsLeft ?? 0;
    const rerollCost = draft?.rerollCost ?? 30;
    const canReroll = freeLeft > 0 || snapshot.money >= rerollCost;
    const { used: usedSlots, max: maxSlots, isFull: isDeckFull } = getDeckSlotStats(snapshot);
    const equippedCards = getEquippedCardList(snapshot.cards);
    const buildSummary = this.callbacks.getBuildSummary();
    const spectacleBadgeHtml = renderSpectaclePreviewBadgeHtml(buildSummary, true);

    const cardsHtml =
      options.length > 0
        ? options
            .map((cardId, idx) => {
              const card = ROGUE_CARD_MAP[cardId];
              const owned = snapshot.cards[cardId] ?? 0;
              const nextLv = Math.min(card.maxStacks, owned + 1);
              const isStarUp = owned === 1 && nextLv === 2;
              const isGoldEvo = owned >= 2 && nextLv >= 3;
              const canUpgradeOwned = owned > 0 && owned < card.maxStacks;
              const isSlotBlocked = isDeckFull && owned === 0;
              const role = CHAIN_ROLE_INFO[card.chainRole];
              const evoClass = isSlotBlocked
                ? 'is-slot-blocked'
                : isGoldEvo
                  ? 'is-gold-evo'
                  : isStarUp
                    ? 'is-star-up'
                    : '';
              const nextDesc = getCardLevelDesc(card, nextLv);

              const starProgHtml = isGoldEvo
                ? '<span class="star-prog-badge gold-evo">★ 金卡质变 Lv.2 → Lv.3!</span>'
                : isStarUp
                  ? '<span class="star-prog-badge star-up">⬆ 升星 Lv.1 → Lv.2</span>'
                  : '<span class="star-prog-badge new-card">✦ 新卡 Lv.1</span>';

              const freeSlotBadgeHtml =
                isDeckFull && canUpgradeOwned
                  ? '<span class="slot-free-upgrade-badge" data-testid="draft-free-upgrade-badge">★ 升星不占槽位!</span>'
                  : '';

              const ctaLabel = isSlotBlocked
                ? `🔒 已装备 ${usedSlots}/${maxSlots} 槽 · 先卖旧卡腾位`
                : isGoldEvo
                  ? '★ 升满 Lv.3 金卡质变 →'
                  : isStarUp
                    ? '⬆ 升星至 ★★ Lv.2 →'
                    : '点击收入构筑 →';

              return `
                <button
                  type="button"
                  id="btn-pick-card-${idx}"
                  data-testid="btn-pick-card-${idx}"
                  class="draft-card card-${card.rarity} ${evoClass}"
                  ${isSlotBlocked ? 'disabled' : ''}
                >
                  <div style="display:flex;flex-direction:column;gap:8px;">
                    <div class="draft-card-head">
                      <span class="rarity-badge ${card.rarity}">${escapeHtml(RARITY_LABELS[card.rarity])}</span>
                      <span class="chain-role-badge ${role.cls}">${escapeHtml(role.label)}</span>
                    </div>
                    <div class="draft-star-row">
                      ${starProgHtml}
                      ${freeSlotBadgeHtml}
                    </div>
                    <div class="draft-card-hero">
                      <div class="draft-card-icon" aria-hidden="true">${escapeHtml(card.icon)}</div>
                      <div style="min-width:0;flex:1;">
                        <div class="draft-card-title">${escapeHtml(card.name)}</div>
                        <div class="draft-card-tag">${escapeHtml(card.shortTag)}</div>
                      </div>
                    </div>
                    <p class="draft-card-desc">${escapeHtml(nextDesc)}</p>
                    ${
                      card.riskNote
                        ? `<div class="risk-box">⚠️ ${escapeHtml(card.riskNote)}</div>`
                        : ''
                    }
                  </div>
                  <div class="draft-card-cta ${isSlotBlocked ? 'slot-blocked' : ''}">
                    ${escapeHtml(ctaLabel)}
                  </div>
                </button>
              `;
            })
            .join('')
        : `
          <div class="diary-box" style="grid-column:1/-1;text-align:center;">
            🎉 本局已集齐并升满卡池中全部流派金卡！可直接跳过领取 20 进货金！
          </div>
        `;

    const deckStripHtml = isDeckFull
      ? this.buildDeckSlotStripHtml(equippedCards, usedSlots, maxSlots)
      : '';

    this.root.innerHTML = `
      <div class="px-backdrop" data-testid="overlay-draft">
        <section class="px-panel xl" role="dialog" aria-label="深夜肉鸽强化 3选1">
          <header class="px-panel-header">
            <h2 class="px-panel-title">🎴 深夜肉鸽强化 · 3 选 1</h2>
            <div class="px-header-right">
              <span class="px-tag gold" data-testid="draft-money">进货金 ${formatCNNumber(snapshot.money)}</span>
              ${renderSlotHeaderBadgeHtml(usedSlots, maxSlots, 'draft-card-slots')}
              <button
                type="button"
                id="btn-draft-view-build"
                data-testid="btn-draft-view-build"
                class="px-btn secondary sm"
              >
                🃏 查看当前 Build
              </button>
            </div>
          </header>

          <div class="px-panel-body">
            ${spectacleBadgeHtml}
            <p style="font-size:12px;color:var(--zx-cream);">
              挑选 1 张流派强化收入构筑（上限 <strong style="color:var(--zx-cyan);">${maxSlots} 个核心卡槽</strong>，已装备 ${usedSlots}/${maxSlots} 槽）！重复拿取同一张卡升星至 <strong style="color:var(--zx-yellow);">★★★ Lv.3 金卡质变</strong> 不占额外槽位！
            </p>
            ${deckStripHtml}
            <div class="draft-grid">
              ${cardsHtml}
            </div>
          </div>

          <footer class="px-panel-footer">
            <button
              type="button"
              id="btn-draft-reroll"
              data-testid="btn-draft-reroll"
              class="px-btn ${freeLeft > 0 ? '' : 'secondary'} sm"
              ${canReroll ? '' : 'disabled'}
            >
              ${freeLeft > 0 ? `🔄 免费刷新 (剩余 ${freeLeft})` : `🔄 刷新选卡 (${escapeHtml(supplyPrice(rerollCost))})`}
            </button>
            <button
              type="button"
              id="btn-draft-skip"
              data-testid="btn-draft-skip"
              class="px-btn secondary sm"
            >
              跳过拿 20 进货金
            </button>
          </footer>
        </section>
      </div>
    `;

    if (isDeckFull) {
      this.bindDeckSellButtons(equippedCards);
    }

    options.forEach((cardId, idx) => {
      this.bindClick(`btn-pick-card-${idx}`, () => {
        const card = ROGUE_CARD_MAP[cardId];
        const prevLv = snapshot.cards[cardId] ?? 0;
        const nextLv = Math.min(card.maxStacks, prevLv + 1);
        const ok = this.callbacks.onPickDraftCard(cardId);
        if (ok) {
          if (nextLv >= 3) {
            this.showToast(`🌟 金卡质变！「${card.name}」晋升 ★★★ Lv.3！进入深夜肉鸽大市场`);
          } else if (nextLv === 2) {
            this.showToast(`⭐ 升星成功！「${card.name}」晋升 ★★ Lv.2！进入深夜肉鸽大市场`);
          } else {
            this.showToast(`🎴 已获得「${card.name}」！进入深夜肉鸽大市场`);
          }
        } else {
          this.showToast(`⚠️ 卡槽已满 (${usedSlots}/${maxSlots})！请先出售一张旧卡腾位！`);
        }
      });
    });

    this.bindClick('btn-draft-view-build', () => {
      this.callbacks.onUiClick();
      this.openBuild();
    });

    this.bindClick('btn-draft-reroll', () => {
      const res = this.callbacks.onRerollDraft();
      if (res.ok) {
        this.showToast('🔄 已刷新 3 张新流派卡！');
        this.forceRender();
      } else {
        this.showToast(res.reason ?? '进货金不足，无法刷新！');
      }
    });

    this.bindClick('btn-draft-skip', () => {
      this.callbacks.onUiClick();
      this.callbacks.onSkipDraft();
      this.showToast(`💰 跳过选卡，获得 20 进货金！`);
    });
  }

  private renderShopModal(snapshot: HudSnapshot, save: SaveData): void {
    const liveMoney = snapshot.money;
    const { used: usedSlots, max: maxSlots } = getDeckSlotStats(snapshot);
    const equippedCards = getEquippedCardList(snapshot.cards);
    const activeTacticals = snapshot.activeTacticals ?? [];
    const boughtTacticals = snapshot.shopMarket?.boughtTacticals ?? [];
    const preparedCount = new Set([...activeTacticals, ...boughtTacticals]).size;
    const totalPriceLv = PRICE_BOOSTS.reduce(
      (sum, p) => sum + (snapshot.priceBoosts?.[p.id] ?? 0),
      0,
    );

    const buildSummary = this.callbacks.getBuildSummary();

    let bodyHtml = '';
    switch (this.shopTab) {
      case 'cards':
        bodyHtml = this.buildShopCardsHtml(snapshot, liveMoney, buildSummary);
        break;
      case 'tacticals':
        bodyHtml = this.buildShopTacticalsHtml(snapshot, liveMoney);
        break;
      case 'prices':
        bodyHtml = this.buildShopPricesHtml(snapshot, liveMoney);
        break;
      case 'upgrades':
        bodyHtml = this.buildShopUpgradesHtml(snapshot, save, liveMoney);
        break;
      case 'build':
        bodyHtml = this.buildInspectorHtml(buildSummary, true, snapshot.boss);
        break;
    }

    this.root.innerHTML = `
      <div class="px-backdrop" data-testid="overlay-shop">
        <section class="px-panel xl" role="dialog" aria-label="深夜肉鸽大市场">
          <header class="px-panel-header">
            <h2 class="px-panel-title">🏪 深夜肉鸽大市场</h2>
            <div class="px-header-right">
              <span class="px-tag gold" data-testid="shop-money">进货金 ${formatCNNumber(liveMoney)}</span>
              ${renderSlotHeaderBadgeHtml(usedSlots, maxSlots, 'shop-card-slots')}
              <span class="px-tag hot" data-testid="shop-hearts">${formatHearts(snapshot.hearts, snapshot.maxHearts)}</span>
              <span class="px-tag" data-testid="shop-day">第 ${snapshot.day} 夜休整 · ★${save.reputation}</span>
            </div>
          </header>

          <div class="px-panel-body">
            <div class="px-tabs shop-tabs" role="tablist" aria-label="肉鸽大市场分页">
              <button
                type="button"
                id="tab-shop-cards"
                data-testid="tab-shop-cards"
                role="tab"
                aria-selected="${this.shopTab === 'cards'}"
                class="px-tab ${this.shopTab === 'cards' ? 'active' : ''}"
              >
                🎴 强化卡货架
              </button>
              <button
                type="button"
                id="tab-shop-tacticals"
                data-testid="tab-shop-tacticals"
                role="tab"
                aria-selected="${this.shopTab === 'tacticals'}"
                class="px-tab ${this.shopTab === 'tacticals' ? 'active' : ''}"
              >
                🎒 战术道具${preparedCount > 0 ? ` (${preparedCount})` : ''}
              </button>
              <button
                type="button"
                id="tab-shop-prices"
                data-testid="tab-shop-prices"
                role="tab"
                aria-selected="${this.shopTab === 'prices'}"
                class="px-tab ${this.shopTab === 'prices' ? 'active' : ''}"
              >
                📈 提价 & 核爆${totalPriceLv > 0 ? ` (+${totalPriceLv})` : ''}
              </button>
              <button
                type="button"
                id="tab-shop-upgrades"
                data-testid="tab-shop-upgrades"
                role="tab"
                aria-selected="${this.shopTab === 'upgrades'}"
                class="px-tab ${this.shopTab === 'upgrades' ? 'active' : ''}"
              >
                ⚡ 神装与菜单
              </button>
              <button
                type="button"
                id="tab-shop-build"
                data-testid="tab-shop-build"
                role="tab"
                aria-selected="${this.shopTab === 'build'}"
                class="px-tab ${this.shopTab === 'build' ? 'active' : ''}"
              >
                🃏 当前 Build (${usedSlots}/${maxSlots})
              </button>
            </div>

            ${bodyHtml}
          </div>

          <footer class="px-panel-footer">
            <button
              type="button"
              id="btn-shop-title"
              data-testid="btn-shop-title"
              class="px-btn secondary sm"
            >
              返回主标题（自动存局）
            </button>
            <button
              type="button"
              id="btn-shop-to-contract"
              data-testid="btn-shop-to-contract"
              class="px-btn primary"
            >
              📜 选择次夜街区契约 →
            </button>
          </footer>
        </section>
      </div>
    `;

    this.bindClick('tab-shop-cards', () => {
      this.callbacks.onUiClick();
      this.shopTab = 'cards';
      this.forceRender();
    });
    this.bindClick('tab-shop-tacticals', () => {
      this.callbacks.onUiClick();
      this.shopTab = 'tacticals';
      this.forceRender();
    });
    this.bindClick('tab-shop-prices', () => {
      this.callbacks.onUiClick();
      this.shopTab = 'prices';
      this.forceRender();
    });
    this.bindClick('tab-shop-upgrades', () => {
      this.callbacks.onUiClick();
      this.shopTab = 'upgrades';
      this.forceRender();
    });
    this.bindClick('tab-shop-build', () => {
      this.callbacks.onUiClick();
      this.shopTab = 'build';
      this.forceRender();
    });

    this.bindClick('btn-shop-title', () => {
      this.callbacks.onUiClick();
      this.callbacks.onReturnToTitle();
    });
    this.bindClick('btn-shop-to-contract', () => {
      this.callbacks.onUiClick();
      this.callbacks.onProceedFromShop();
    });

    if (this.shopTab === 'cards') {
      if (equippedCards.length > 0) {
        this.bindDeckSellButtons(equippedCards);
      }

      this.bindClick('btn-shop-reroll', () => {
        const res = this.callbacks.onRerollShopMarket();
        if (res.ok) {
          this.showToast('🔄 已刷新肉鸽大市场货架，4 张新强化卡上架！');
          this.forceRender();
        } else {
          this.showToast(res.reason ?? '进货金不足，无法刷新货架！');
        }
      });

      const offers = snapshot.shopMarket?.cardOffers ?? [];
      offers.forEach((offer, idx) => {
        this.bindClick(`btn-shop-card-${idx}`, () => {
          const card = ROGUE_CARD_MAP[offer.cardId];
          const res = this.callbacks.onBuyShopCard(idx);
          if (res.ok) {
            const newLv = res.newLevel ?? 1;
            if (newLv >= 3) {
              this.showToast(`🌟 金卡质变！「${card.name}」升满 ★★★ Lv.3！`);
            } else if (newLv === 2) {
              this.showToast(`⭐ 升星成功！「${card.name}」晋升 ★★ Lv.2！`);
            } else {
              this.showToast(`🎴 已购入「${card.name}」Lv.1！`);
            }
            this.forceRender();
          } else {
            this.showToast(res.reason ?? '进货金不足或卡槽已满！');
          }
        });
      });
    } else if (this.shopTab === 'tacticals') {
      for (const item of TACTICAL_ITEMS) {
        this.bindClick(`btn-buy-tactical-${item.id}`, () => {
          const res = this.callbacks.onBuyTacticalItem(item.id);
          if (res.ok) {
            this.showToast(`🎒 已购入战术道具「${item.name}」！`);
            this.forceRender();
          } else {
            this.showToast(res.reason ?? '进货金不足或本夜已备妥！');
          }
        });
      }
    } else if (this.shopTab === 'prices') {
      for (const boost of PRICE_BOOSTS) {
        this.bindClick(`btn-buy-price-${boost.id}`, () => {
          const res = this.callbacks.onBuyPriceBoost(boost.id);
          if (res.ok) {
            const nextLv = res.newLevel ?? (snapshot.priceBoosts?.[boost.id] ?? 0) + 1;
            this.showToast(
              boost.id === 'spice_crit_price'
                ? `💎 「${boost.name}」Lv.${nextLv}（全局 ${formatMult(Math.pow(1.22, nextLv))}）核爆破限！`
                : `📈 「${boost.name}」升至 Lv.${nextLv}！全单暴利再攀新高！`,
            );
            this.forceRender();
          } else {
            this.showToast(res.reason ?? '进货金不足，无法提价！');
          }
        });
      }
    } else if (this.shopTab === 'upgrades') {
      for (const upg of UPGRADES) {
        this.bindClick(`btn-buy-${upg.id}`, () => {
          const result = this.callbacks.onBuyUpgrade(upg.id);
          if (result.ok) {
            this.showToast(
              upg.category === 'automation'
                ? `⚡ 自动化神装「${upg.name}」安装完毕！彻底解放双手！`
                : `🎉 已升级「${upg.name}」！摊位火力升级！`,
            );
            this.forceRender();
          } else {
            this.showToast(result.reason ?? '进货金不足，打烊后再来吧！');
          }
        });
      }
    } else if (this.shopTab === 'build') {
      this.bindDeckSellButtons(buildSummary.cards);
    }
  }

  private buildShopCardsHtml(
    snapshot: HudSnapshot,
    liveMoney: number,
    buildSummary: BuildSummary,
  ): string {
    const market = snapshot.shopMarket;
    const offers = market?.cardOffers ?? [];
    const rerollCost = market?.rerollCost ?? 45;
    const canReroll = Boolean(market) && liveMoney >= rerollCost;
    const { used: usedSlots, max: maxSlots, isFull: isDeckFull } = getDeckSlotStats(snapshot);
    const equippedCards = getEquippedCardList(snapshot.cards);

    const spectacleBadgeHtml = renderSpectaclePreviewBadgeHtml(buildSummary, true);

    const deckStripHtml =
      usedSlots > 0
        ? this.buildDeckSlotStripHtml(equippedCards, usedSlots, maxSlots)
        : '';

    const shelfHtml =
      offers.length > 0
        ? offers
            .map((offer, idx) => {
              const card = ROGUE_CARD_MAP[offer.cardId];
              const owned = snapshot.cards[offer.cardId] ?? 0;
              const isMaxedOwned = owned >= card.maxStacks;
              const nextLv = Math.min(card.maxStacks, owned + 1);
              const isStarUp = !offer.sold && owned === 1 && nextLv === 2;
              const isGoldEvo = !offer.sold && owned >= 2 && nextLv >= 3 && !isMaxedOwned;
              const canUpgradeOwned = !offer.sold && owned > 0 && !isMaxedOwned;
              const isSlotBlocked = !offer.sold && !isMaxedOwned && isDeckFull && owned === 0;
              const role = CHAIN_ROLE_INFO[card.chainRole];
              const canAfford =
                !offer.sold && !isMaxedOwned && !isSlotBlocked && liveMoney >= offer.price;
              const displayDesc = getCardLevelDesc(card, offer.sold ? Math.max(1, owned) : nextLv);
              const priceLabel = supplyPrice(offer.price);

              const cardStateClass = offer.sold
                ? 'is-sold'
                : isSlotBlocked
                  ? 'is-slot-blocked'
                  : isGoldEvo
                    ? 'is-gold-evo'
                    : isStarUp
                      ? 'is-star-up'
                      : '';

              const starProgHtml = offer.sold
                ? '<span class="star-prog-badge sold">✓ 已售罄</span>'
                : isMaxedOwned
                  ? '<span class="star-prog-badge gold-max">★★★ 已升满金卡</span>'
                  : isGoldEvo
                    ? '<span class="star-prog-badge gold-evo">★升满 Lv.3 金卡质变!</span>'
                    : isStarUp
                      ? '<span class="star-prog-badge star-up">⬆ 升星 Lv.1 → Lv.2</span>'
                      : '<span class="star-prog-badge new-card">新卡 Lv.1</span>';

              const freeSlotBadgeHtml =
                isDeckFull && canUpgradeOwned
                  ? '<span class="slot-free-upgrade-badge" data-testid="shop-free-upgrade-badge">★ 升星不占槽位!</span>'
                  : '';

              const btnClass =
                offer.sold || isMaxedOwned
                  ? 'px-btn success sm'
                  : isSlotBlocked
                    ? 'px-btn slot-blocked-btn sm'
                    : isGoldEvo && canAfford
                      ? 'px-btn gold-evo-btn sm'
                      : isStarUp && canAfford
                        ? 'px-btn sm'
                        : canAfford
                          ? 'px-btn primary sm'
                          : 'px-btn secondary sm';

              const btnText = offer.sold
                ? '已售罄'
                : isMaxedOwned
                  ? '★★★ 已满星'
                  : isSlotBlocked
                    ? `🔒 已装备 ${usedSlots}/${maxSlots} 槽 · 先卖旧卡腾位`
                    : isGoldEvo
                      ? `★ 升星 ${priceLabel}`
                      : isStarUp
                        ? `⬆ 升星 ${priceLabel}`
                        : `购买 ${priceLabel}`;

              return `
                <article class="market-card card-${card.rarity} ${cardStateClass}">
                  <div style="display:flex;flex-direction:column;gap:7px;">
                    <div class="market-card-badges">
                      <div class="market-card-top-left">
                        <span class="rarity-badge ${card.rarity}">${escapeHtml(RARITY_LABELS[card.rarity])}</span>
                        <span class="chain-role-badge ${role.cls}">${escapeHtml(role.label)}</span>
                      </div>
                      ${starProgHtml}
                    </div>
                    ${freeSlotBadgeHtml ? `<div class="draft-star-row">${freeSlotBadgeHtml}</div>` : ''}
                    <div class="draft-card-hero">
                      <div class="draft-card-icon" aria-hidden="true">${escapeHtml(card.icon)}</div>
                      <div style="min-width:0;flex:1;">
                        <div class="draft-card-title">${escapeHtml(card.name)}</div>
                        <div class="draft-card-tag">${escapeHtml(card.shortTag)}</div>
                      </div>
                    </div>
                    <p class="draft-card-desc">${escapeHtml(displayDesc)}</p>
                    ${
                      card.riskNote
                        ? `<div class="risk-box">⚠️ ${escapeHtml(card.riskNote)}</div>`
                        : ''
                    }
                  </div>
                  <button
                    type="button"
                    id="btn-shop-card-${idx}"
                    data-testid="btn-shop-card-${idx}"
                    class="${btnClass}"
                    ${offer.sold || isMaxedOwned || isSlotBlocked || !canAfford ? 'disabled' : ''}
                  >
                    ${escapeHtml(btnText)}
                  </button>
                </article>
              `;
            })
            .join('')
        : `
          <div class="diary-box" style="grid-column:1/-1;text-align:center;">
            🎴 当前货架已售罄或卡池已满星！点击右上角刷新货架或前往「提价 & 核爆」无限堆叠乘区！
          </div>
        `;

    return `
      <div style="display:flex;flex-direction:column;gap:10px;">
        ${spectacleBadgeHtml}
        <div class="market-shelf-header">
          <div>
            <div class="market-shelf-title">🎴 深夜肉鸽强化卡货架（每夜精选 4 张）</div>
            <div class="market-shelf-sub">
              核心上限 ${maxSlots} 卡槽（已装备 ${usedSlots}/${maxSlots} 槽）· 买重自动升星至 <strong style="color:var(--zx-yellow);">★★★ 金卡质变</strong>（不占新槽）！
            </div>
          </div>
          <button
            type="button"
            id="btn-shop-reroll"
            data-testid="btn-shop-reroll"
            class="px-btn ${canReroll ? '' : 'secondary'} sm"
            ${canReroll ? '' : 'disabled'}
          >
            🔄 刷新货架 (${escapeHtml(supplyPrice(rerollCost))})
          </button>
        </div>
        ${deckStripHtml}
        <div class="market-card-grid">
          ${shelfHtml}
        </div>
      </div>
    `;
  }

  private buildShopTacticalsHtml(snapshot: HudSnapshot, liveMoney: number): string {
    const boughtSet = new Set(snapshot.shopMarket?.boughtTacticals ?? []);
    const activeSet = new Set(snapshot.activeTacticals ?? []);

    const cardsHtml = TACTICAL_ITEMS.map((item) => {
      const isPrepared = boughtSet.has(item.id) || activeSet.has(item.id);
      const canAfford = !isPrepared && liveMoney >= item.cost;
      const isFullHearts = snapshot.hearts >= snapshot.maxHearts;
      const extraNote =
        item.id === 'emergency_soda'
          ? isFullHearts
            ? `当前已满心 (${snapshot.hearts}/${snapshot.maxHearts})：购买将转为次夜 +50% 奇观大招初始充能！`
            : `当前护盾：${formatHearts(snapshot.hearts, snapshot.maxHearts)} (${snapshot.hearts}/${snapshot.maxHearts})，购买立回 +1 ❤️`
          : '单夜消耗品：下一夜开摊自动生效';

      return `
        <article class="shop-card tactical-card ${isPrepared ? 'prepared' : ''}">
          <div style="display:flex;flex-direction:column;gap:6px;">
            <div class="shop-card-top">
              <div class="shop-card-name">${escapeHtml(item.icon)} ${escapeHtml(item.name)}</div>
              <span class="px-tag ${isPrepared ? 'green' : 'gold'}">
                ${isPrepared ? '✓ 本夜已备妥' : escapeHtml(item.shortEffect)}
              </span>
            </div>
            <p class="shop-card-desc">${escapeHtml(item.desc)}</p>
            <p class="shop-card-meta">${escapeHtml(extraNote)}</p>
          </div>
          <button
            type="button"
            id="btn-buy-tactical-${item.id}"
            data-testid="btn-buy-tactical-${item.id}"
            class="px-btn sm ${isPrepared ? 'success' : canAfford ? 'primary' : 'secondary'}"
            ${isPrepared || !canAfford ? 'disabled' : ''}
          >
            ${isPrepared ? '本夜已备妥 ✓' : `购买 ${escapeHtml(supplyPrice(item.cost))}`}
          </button>
        </article>
      `;
    }).join('');

    return `
      <div style="display:flex;flex-direction:column;gap:9px;">
        <div class="market-shelf-header">
          <div>
            <div class="market-shelf-title">🎒 单夜战术补给道具（应对 Boss 夜与高危契约神器）</div>
            <div class="market-shelf-sub">每款道具单夜限备 1 份，立即在下一夜或当下生效！</div>
          </div>
        </div>
        <div class="shop-grid">${cardsHtml}</div>
      </div>
    `;
  }

  private buildShopPricesHtml(snapshot: HudSnapshot, liveMoney: number): string {
    const cardsHtml = PRICE_BOOSTS.map((boost) => {
      const lv = snapshot.priceBoosts?.[boost.id] ?? 0;
      const cost = this.callbacks.getPriceBoostCost(boost.id);
      const canAfford = liveMoney >= cost;
      const isCritCore = boost.id === 'spice_crit_price';
      const nextMultText = isCritCore ? ` → 下级 ${formatMult(Math.pow(1.22, lv + 1))}` : '';

      return `
        <article class="shop-card price-boost-card ${isCritCore ? 'price-boost-featured' : ''}">
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${
              isCritCore
                ? '<span class="god-gear-badge price-nuke-badge">💎 核爆乘区增幅 · 每级 ×1.22 连乘破限！</span>'
                : ''
            }
            <div class="shop-card-top">
              <div class="shop-card-name">${escapeHtml(boost.icon)} ${escapeHtml(boost.name)}</div>
              <span class="shop-card-lv">Lv.${lv} · ∞</span>
            </div>
            <span class="price-cumulative-pill">${escapeHtml(formatPriceBoostCumulative(boost.id, lv))}</span>
            <p class="shop-card-desc">
              <strong style="color:var(--zx-cyan);">每级效果：</strong>${escapeHtml(boost.effectPerLevel)}${escapeHtml(nextMultText)}
            </p>
            <p class="shop-card-meta">${escapeHtml(boost.desc)}</p>
          </div>
          <button
            type="button"
            id="btn-buy-price-${boost.id}"
            data-testid="btn-buy-price-${boost.id}"
            class="px-btn sm ${canAfford ? (isCritCore ? 'gold-evo-btn' : 'primary') : 'secondary'}"
            ${canAfford ? '' : 'disabled'}
          >
            ${isCritCore ? '💎 核爆增幅' : '📈 提价'} ${escapeHtml(supplyPrice(cost))}
          </button>
        </article>
      `;
    }).join('');

    return `
      <div style="display:flex;flex-direction:column;gap:9px;">
        <div class="market-shelf-header">
          <div>
            <div class="market-shelf-title">📈 金牌单品提价 & 核爆乘区增幅（无限成长无上限）</div>
            <div class="market-shelf-sub">
              用进货金抬高底价，配合 <strong style="color:var(--zx-yellow);">💎 全流派核爆增幅 (×1.22 连乘)</strong>，一发冲击十万与百万破限！
            </div>
          </div>
        </div>
        <div class="shop-grid">${cardsHtml}</div>
      </div>
    `;
  }

  private buildShopUpgradesHtml(
    snapshot: HudSnapshot,
    save: SaveData,
    liveMoney: number,
  ): string {
    const automationItems: UpgradeDefinition[] = AUTOMATION_GOD_GEAR_ORDER.map(
      (id) => UPGRADE_MAP[id],
    ).filter((u): u is UpgradeDefinition => Boolean(u));
    const equipmentItems = UPGRADES.filter((u) => u.category === 'equipment');
    const menuItems = UPGRADES.filter((u) => u.category === 'menu');

    const renderUpgradeCard = (upg: UpgradeDefinition, isGodGear: boolean): string => {
      const level = snapshot.upgrades[upg.id] ?? save.upgrades[upg.id] ?? 0;
      const isMaxed = level >= upg.maxLevel;
      const cost = this.callbacks.getUpgradeCost(upg.id);
      const canAfford = cost !== null && liveMoney >= cost;
      const desc = upg.descriptions[Math.min(level, upg.descriptions.length - 1)];

      const btnClass = isMaxed
        ? 'px-btn success sm'
        : canAfford
          ? isGodGear
            ? 'px-btn gold-evo-btn sm'
            : 'px-btn primary sm'
          : 'px-btn secondary sm';
      const btnText = isMaxed || cost === null ? '✓ 已满级' : `升级 ${supplyPrice(cost)}`;

      return `
        <article class="shop-card ${isGodGear ? 'god-gear' : ''} ${isMaxed ? 'maxed' : ''}">
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${isGodGear ? '<span class="god-gear-badge">⚡ 自动化解放双手!</span>' : ''}
            <div class="shop-card-top">
              <div class="shop-card-name">${escapeHtml(upg.icon)} ${escapeHtml(upg.name)}</div>
              <span class="shop-card-lv">Lv.${level} / ${upg.maxLevel}</span>
            </div>
            <p class="shop-card-desc">${escapeHtml(desc)}</p>
            <p class="shop-card-meta">视觉变化：${escapeHtml(upg.visualChange)}</p>
          </div>
          <button
            type="button"
            id="btn-buy-${upg.id}"
            data-testid="btn-buy-${upg.id}"
            class="${btnClass}"
            ${isMaxed || !canAfford ? 'disabled' : ''}
          >
            ${escapeHtml(btnText)}
          </button>
        </article>
      `;
    };

    return `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div>
          <div class="section-subhead">
            <span>⚡ 后期自动化神装（自动起锅 · 自动补炸 · 自动飞袋）</span>
            <span class="px-tag god-gear-tag">自动化解放双手!</span>
          </div>
          <div class="shop-grid">
            ${automationItems.map((u) => renderUpgradeCard(u, true)).join('')}
          </div>
        </div>

        <div>
          <div class="section-subhead">
            <span>🔧 经典摊位设备</span>
          </div>
          <div class="shop-grid">
            ${equipmentItems.map((u) => renderUpgradeCard(u, false)).join('')}
          </div>
        </div>

        <div>
          <div class="section-subhead">
            <span>🍗 新品菜单拓展（自动顺手打包，零额外按键）</span>
          </div>
          <div class="shop-grid">
            ${menuItems.map((u) => renderUpgradeCard(u, false)).join('')}
          </div>
        </div>
      </div>
    `;
  }

  private renderContractModal(snapshot: HudSnapshot): void {
    const offer = snapshot.contractOffer;
    if (!offer) {
      this.root.innerHTML = '';
      return;
    }

    const { used: usedSlots, max: maxSlots } = getDeckSlotStats(snapshot);
    const nextDayCfg = getDayConfig(
      offer.nextDay,
      snapshot.mode === 'endless',
      snapshot.difficulty === 'hard',
      snapshot.heat,
    );
    const bossDef = offer.isBossNight && offer.bossId ? BOSS_DEFINITIONS[offer.bossId] : null;
    const bossQuotaText = formatCNMoney(nextDayCfg.nightQuota);
    const overdriveQuotaText = formatCNMoney(Math.round(nextDayCfg.nightQuota * 1.25));

    const bossBannerHtml = bossDef
      ? `
        <div class="contract-boss-banner" data-testid="contract-boss-warning">
          <div class="contract-boss-title">
            ⚠️ 下夜 Boss 预警 · 第 ${offer.nextDay} 夜：${escapeHtml(bossDef.name)}
          </div>
          <div class="contract-boss-tagline">${escapeHtml(bossDef.subtitle)} — ${escapeHtml(bossDef.tagline)}</div>
          <div class="boss-rule-box" data-testid="contract-boss-rule-box">
            <div class="boss-rule-head">
              <span class="boss-rule-title">${escapeHtml(bossDef.ruleTitle)}</span>
              <span class="px-tag hot boss-rule-target">🎯 目标 ${escapeHtml(bossQuotaText)} · ${nextDayCfg.waveCount} 人客潮</span>
            </div>
            <div class="boss-rule-desc">${escapeHtml(bossDef.ruleDesc)}</div>
          </div>
          <div class="contract-boss-hint">
            <strong style="color:var(--zx-yellow);">💡 破局提示：</strong>${escapeHtml(bossDef.mechanicHint)}
          </div>
          <div class="contract-boss-phase2" data-testid="contract-boss-phase2">
            <strong style="color:#ff94a8;">🔥 营收破半（50%）触发二阶段狂暴!</strong>
            <span class="contract-boss-phase2-title">${escapeHtml(bossDef.phase2Title)}</span>
            <span>${escapeHtml(bossDef.phase2Hint)}</span>
          </div>
        </div>
      `
      : `
        <div class="contract-night-strip" data-testid="contract-night-preview">
          <span>🎯 第 ${offer.nextDay} 夜目标：<strong style="color:var(--zx-yellow);">${escapeHtml(bossQuotaText)}</strong></span>
          <span>🌊 不限时客潮：<strong>${nextDayCfg.waveCount} 人</strong>（演完奇观大招再手动打烊）</span>
        </div>
      `;

    const contractCardsHtml = offer.options
      .map((contractId, idx) => {
        const c = NIGHT_CONTRACTS[contractId];
        const isOverdrive = contractId === 'boss_overdrive';
        const chips: string[] = [];
        if (isOverdrive) {
          chips.push(`<span class="px-tag hot">目标 ${escapeHtml(overdriveQuotaText)}</span>`);
        }
        if (c.flatClearBonus > 0) {
          chips.push(`<span class="px-tag gold">营收 ${escapeHtml(formatCNDelta(c.flatClearBonus))}</span>`);
        }
        if (c.starEmblemBonus > 0) {
          chips.push(`<span class="px-tag emblem">+⭐${c.starEmblemBonus} · 进货金 +${c.starEmblemBonus * SUPPLY_BONUS.star}</span>`);
        }
        if (c.rareChanceBonus > 0) {
          chips.push(`<span class="px-tag violet">稀有卡 +${Math.round(c.rareChanceBonus * 100)}%</span>`);
        }
        if (c.healHeartOnClear) chips.push(`<span class="px-tag green">过夜回 1 ❤️</span>`);
        if (c.extraFreeReroll) chips.push(`<span class="px-tag">次夜 +${c.extraFreeReroll} 免费刷卡</span>`);

        return `
          <article class="contract-card ${isOverdrive ? 'boss-overdrive' : ''}">
            <div style="display:flex;flex-direction:column;gap:8px;">
              <div class="contract-card-head">
                <div class="contract-card-name">${escapeHtml(c.icon)} ${escapeHtml(c.name)}</div>
                ${isOverdrive ? '<span class="px-tag hot">高危高爆</span>' : ''}
              </div>
              <div class="contract-chips">${chips.join('')}</div>
              <div class="contract-risk-box">
                <span class="contract-box-label">🔴 挑战词条</span>
                ${escapeHtml(c.riskLabel)}
              </div>
              <div class="contract-reward-box">
                <span class="contract-box-label">🟢 额外赏金与加成</span>
                ${escapeHtml(c.rewardLabel)}
              </div>
            </div>
            <button
              type="button"
              id="btn-pick-contract-${idx}"
              data-testid="btn-pick-contract-${idx}"
              class="px-btn ${isOverdrive ? 'primary' : ''}"
            >
              🔥 接受契约 · 开第 ${offer.nextDay} 夜
            </button>
          </article>
        `;
      })
      .join('');

    this.root.innerHTML = `
      <div class="px-backdrop" data-testid="overlay-contract">
        <section class="px-panel xl" role="dialog" aria-label="次夜街区契约 2选1">
          <header class="px-panel-header">
            <h2 class="px-panel-title">📜 第 ${offer.nextDay} 夜街区契约 · 2 选 1</h2>
            <div class="px-header-right">
              <span class="px-tag gold">进货金 ${formatCNNumber(snapshot.money)}</span>
              ${renderSlotHeaderBadgeHtml(usedSlots, maxSlots, 'contract-card-slots')}
              <span class="px-tag hot">${formatHearts(snapshot.hearts, snapshot.maxHearts)}</span>
            </div>
          </header>

          <div class="px-panel-body">
            ${bossBannerHtml}
            <div class="contract-grid">
              ${contractCardsHtml}
            </div>
          </div>

          <footer class="px-panel-footer">
            <button
              type="button"
              id="btn-contract-back-shop"
              data-testid="btn-contract-back-shop"
              class="px-btn secondary sm"
            >
              ← 返回肉鸽大市场
            </button>
            <button
              type="button"
              id="btn-contract-view-build"
              data-testid="btn-contract-view-build"
              class="px-btn secondary sm"
            >
              🃏 查看/管理 Build (${usedSlots}/${maxSlots})
            </button>
          </footer>
        </section>
      </div>
    `;

    offer.options.forEach((contractId, idx) => {
      this.bindClick(`btn-pick-contract-${idx}`, () => {
        this.callbacks.onUiClick();
        const c = NIGHT_CONTRACTS[contractId];
        const ok = this.callbacks.onSelectContractAndStartNight(contractId);
        if (ok) {
          this.showToast(`📜 已签下「${c.name}」！第 ${offer.nextDay} 夜开摊！`);
        }
      });
    });

    this.bindClick('btn-contract-back-shop', () => {
      this.callbacks.onUiClick();
      this.callbacks.onOpenShop();
    });
    this.bindClick('btn-contract-view-build', () => {
      this.callbacks.onUiClick();
      this.openBuild();
    });
  }

  private renderBuildModal(snapshot: HudSnapshot): void {
    const build = this.callbacks.getBuildSummary();
    const { used: usedSlots, max: maxSlots } = getDeckSlotStats(build);
    const allowSell = canSellInPhase(snapshot.phase);

    this.root.innerHTML = `
      <div class="px-backdrop" data-testid="overlay-build">
        <section class="px-panel xl" role="dialog" aria-label="当前流派 Build 面板">
          <header class="px-panel-header">
            <h2 class="px-panel-title">🃏 当前流派 Build 面板</h2>
            <div class="px-header-right">
              <span class="px-tag gold" data-testid="build-money">进货金 ${formatCNNumber(snapshot.money)}</span>
              ${renderSlotHeaderBadgeHtml(usedSlots, maxSlots, 'build-card-slots')}
              <button
                type="button"
                id="btn-close-build"
                data-testid="btn-close-build"
                class="px-btn secondary sm"
              >
                ✕ 关闭
              </button>
            </div>
          </header>

          <div class="px-panel-body">
            ${this.buildInspectorHtml(build, allowSell, snapshot.boss)}
          </div>

          <footer class="px-panel-footer">
            <span style="font-size:11px;color:var(--text-muted);">
              快捷键 Tab / I 可随时开关 Build 面板 · 核心上限 ${maxSlots} 卡槽，可出售卡片换进货金
            </span>
            <button
              type="button"
              id="btn-build-done"
              data-testid="btn-build-done"
              class="px-btn primary sm"
            >
              关闭并返回
            </button>
          </footer>
        </section>
      </div>
    `;

    this.bindClick('btn-close-build', () => {
      this.callbacks.onUiClick();
      this.closeBuild(true);
    });
    this.bindClick('btn-build-done', () => {
      this.callbacks.onUiClick();
      this.closeBuild(true);
    });

    if (allowSell) {
      this.bindDeckSellButtons(build.cards);
    }
  }

  private buildInspectorHtml(
    build: BuildSummary,
    allowSell = false,
    boss: BossState | null = null,
  ): string {
    const starter = STARTER_MAP[build.starterId];
    const heatDef = HEAT_LEVELS[build.heat] ?? HEAT_LEVELS[0];
    const contract = build.activeContract ? NIGHT_CONTRACTS[build.activeContract] : null;
    const domInfo = build.dominantArchetype ? ARCHETYPE_INFO[build.dominantArchetype] : null;
    const { used: usedSlots, max: maxSlots, isFull: isDeckFull } = getDeckSlotStats(build);

    const spectacleCardHtml = renderSpectaclePreviewBadgeHtml(build);

    const activeBossRuleHtml =
      boss && !boss.defeated
        ? `
          <div class="boss-rule-box" data-testid="build-boss-rule-box">
            <div class="boss-rule-head">
              <span class="boss-rule-title">⚠️ 当前 Boss 规则 · ${escapeHtml(boss.name)}</span>
              <span class="px-tag hot boss-rule-target">
                营收 ${escapeHtml(formatCNMoney(boss.progress))} / ${escapeHtml(formatCNMoney(boss.target))}
              </span>
            </div>
            <div class="boss-rule-subtitle">${escapeHtml(boss.ruleTitle)}</div>
            <div class="boss-rule-desc">${escapeHtml(boss.ruleDesc)}</div>
            ${
              boss.sealedCardId && ROGUE_CARD_MAP[boss.sealedCardId]
                ? `
                  <div class="card-sealed-note">
                    📜 熊孩子封条生效中：【${escapeHtml(ROGUE_CARD_MAP[boss.sealedCardId].name)}】禁用中（再出 ${boss.sealedServesRemaining} 单自动解封）
                  </div>
                `
                : ''
            }
          </div>
        `
        : '';

    const pigeonWorkers = build.pigeonWorkers ?? 0;
    const pigeonKingTier = build.pigeonKingTier ?? 0;
    const kingEvolved = pigeonKingTier > 0 || pigeonWorkers >= 3;
    const pigeonStatusHtml = kingEvolved
      ? `
        <div class="build-status-card king-evolved">
          <div class="build-status-title">
            <span>👑 金冠鸽王 · 已合体进化！</span>
            <span class="px-tag gold">皇冠阶 Tier ${Math.max(1, pigeonKingTier)}</span>
          </div>
          <div class="build-status-desc">
            3 只打工鸽已合体晋升金冠鸽王！定时叼来烤肠/鸡块、主动飞袋送餐并狂洒皇冠金币瀑布！
          </div>
        </div>
      `
      : `
        <div class="build-status-card">
          <div class="build-status-title">
            <span>🕊️ 打工鸽编队</span>
            <span class="px-tag">${pigeonWorkers} / 3 只</span>
          </div>
          <div class="build-status-desc">
            ${
              pigeonWorkers > 0
                ? `已有 ${pigeonWorkers} 只打工鸽在棚顶盘旋打工，再收编 ${3 - pigeonWorkers} 只即可合体进化「👑 金冠鸽王」！`
                : '持有「鸽子收编令」并按 Space / 点击肥鸽即可收编盘旋打工！'
            }
          </div>
        </div>
      `;

    const activeTacticals = build.activeTacticals ?? [];
    const tacticalStatusHtml = `
      <div class="build-status-card">
        <div class="build-status-title">
          <span>🎒 本夜生效战术道具</span>
          <span class="px-tag ${activeTacticals.length > 0 ? 'green' : ''}">${activeTacticals.length} 项</span>
        </div>
        ${
          activeTacticals.length > 0
            ? `<div class="build-upgrade-strip">${activeTacticals
                .map((id) => {
                  const t = TACTICAL_MAP[id];
                  return `<span class="px-tag green">${escapeHtml(t.icon)} ${escapeHtml(t.name)} · ${escapeHtml(t.shortEffect)}</span>`;
                })
                .join('')}</div>`
            : '<div class="build-status-desc" style="color:var(--text-muted);">暂未装备单夜战术道具，可在肉鸽大市场「战术道具」页备货。</div>'
        }
      </div>
    `;

    const cardsHtml =
      build.cards.length > 0
        ? `
          <div class="build-card-grid">
            ${build.cards
              .map(({ id, stacks, sealed }) => {
                const card = ROGUE_CARD_MAP[id];
                const role = CHAIN_ROLE_INFO[card.chainRole];
                const activeDesc = getCardLevelDesc(card, stacks);
                const isGold = stacks >= 3;
                const isSealed = Boolean(sealed || (boss && !boss.defeated && boss.sealedCardId === id));
                const refund = getCardSellRefund(id, stacks);
                return `
                  <article class="build-card-item card-${card.rarity} ${isGold ? 'is-gold-card' : ''} ${isSealed ? 'is-sealed-card' : ''}">
                    <div class="shop-card-top">
                      <div class="shop-card-name">${escapeHtml(card.icon)} ${escapeHtml(card.name)}</div>
                      <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;justify-content:flex-end;">
                        ${isSealed ? `<span class="card-sealed-tag" data-testid="card-sealed-tag-${id}">封 · 禁用中</span>` : ''}
                        ${renderStarBadgeHtml(stacks)}
                        <span class="chain-role-badge ${role.cls}">${escapeHtml(role.label)}</span>
                      </div>
                    </div>
                    ${
                      isSealed
                        ? `<div class="card-sealed-note">📜 熊孩子红色封条贴卡中：本卡暂不生效${boss?.sealedCardId === id && boss.sealedServesRemaining > 0 ? `（再出 ${boss.sealedServesRemaining} 单自动解封）` : ''}</div>`
                        : ''
                    }
                    <p class="shop-card-desc">${escapeHtml(activeDesc)}</p>
                    ${card.riskNote ? `<div class="risk-box">⚠️ ${escapeHtml(card.riskNote)}</div>` : ''}
                    ${
                      allowSell
                        ? `
                          <div class="build-card-footer">
                            <span class="build-card-refund-hint">返还基础价的 60%</span>
                            <button
                              type="button"
                              id="btn-sell-card-${id}"
                              data-testid="btn-sell-card-${id}"
                              class="px-btn sell-card-btn sm"
                            >
                              💰 出售 ${escapeHtml(supplyPrice(refund))}
                            </button>
                          </div>
                        `
                        : ''
                    }
                  </article>
                `;
              })
              .join('')}
          </div>
        `
        : `
          <div class="diary-box" style="text-align:center;">
            暂未收入肉鸽流派卡 —— 每夜打烊 3 选 1 或在肉鸽大市场淘卡，重复拿取可升至 ★★★ 金卡质变！
          </div>
        `;

    const ownedPriceBoosts = PRICE_BOOSTS.filter((p) => (build.priceBoosts?.[p.id] ?? 0) > 0);
    const priceBoostsHtml =
      ownedPriceBoosts.length > 0
        ? `
          <div class="build-upgrade-strip">
            ${ownedPriceBoosts
              .map((p) => {
                const lv = build.priceBoosts[p.id] ?? 0;
                return `<span class="px-tag gold">${escapeHtml(p.icon)} ${escapeHtml(p.name)} Lv.${lv} (${escapeHtml(formatPriceBoostCompact(p.id, lv))})</span>`;
              })
              .join('')}
          </div>
        `
        : `<span style="font-size:12px;color:var(--text-muted);">尚未在肉鸽大市场购买金牌提价与核爆增幅</span>`;

    const ownedUpgrades = UPGRADES.filter((u) => (build.upgrades[u.id] ?? 0) > 0);
    const upgradesHtml =
      ownedUpgrades.length > 0
        ? `
          <div class="build-upgrade-strip">
            ${ownedUpgrades
              .map((u) => {
                const lv = build.upgrades[u.id] ?? 0;
                const upgDef = UPGRADE_MAP[u.id];
                const isGodGear = upgDef.category === 'automation';
                return `<span class="px-tag ${isGodGear ? 'god-gear-tag' : 'gold'}">${escapeHtml(upgDef.icon)} ${escapeHtml(upgDef.name)} Lv.${lv}</span>`;
              })
              .join('')}
          </div>
        `
        : `<span style="font-size:12px;color:var(--text-muted);">尚未购置摊位神装、设备或拓展菜单</span>`;

    return `
      <div style="display:flex;flex-direction:column;gap:12px;">
        ${spectacleCardHtml}
        ${activeBossRuleHtml}
        <div class="build-meta-strip">
          <div class="build-meta-cell">
            <span class="build-meta-label">开局身份</span>
            <span class="build-meta-value">${escapeHtml(starter.icon)} ${escapeHtml(starter.name)}</span>
          </div>
          <div class="build-meta-cell">
            <span class="build-meta-label">当前热度</span>
            <span class="build-meta-value">${escapeHtml(heatDef.badge)}</span>
          </div>
          <div class="build-meta-cell">
            <span class="build-meta-label">当夜契约</span>
            <span class="build-meta-value">${contract ? `${escapeHtml(contract.icon)} ${escapeHtml(contract.name)}` : '常规无契约'}</span>
          </div>
          <div class="build-meta-cell">
            <span class="build-meta-label">主导流派</span>
            <span class="build-meta-value">${domInfo ? `${domInfo.icon} ${domInfo.name}` : '自由混搭'}</span>
          </div>
        </div>

        <div class="build-status-grid">
          ${pigeonStatusHtml}
          ${tacticalStatusHtml}
        </div>

        <div>
          <div class="section-subhead">
            <span>🎴 已装备 ${usedSlots}/${maxSlots} 槽（点卡出售）</span>
            <span class="px-tag slot-badge ${isDeckFull ? 'slot-full' : ''}">已装备 ${usedSlots}/${maxSlots} 槽 · 共 ${build.totalCards} 星</span>
          </div>
          ${cardsHtml}
        </div>

        <div>
          <div class="section-subhead">
            <span>📈 金牌提价与核爆乘区 (${ownedPriceBoosts.length} 项)</span>
          </div>
          ${priceBoostsHtml}
        </div>

        <div>
          <div class="section-subhead">
            <span>⚡ 已安装自动化神装、设备与菜单 (${ownedUpgrades.length} 项)</span>
          </div>
          ${upgradesHtml}
        </div>
      </div>
    `;
  }

  private renderRunOverModal(runOver: RunOverSummary | null, save: SaveData): void {
    const meta = save.meta;
    if (!runOver) {
      this.root.innerHTML = '';
      return;
    }

    const starter = STARTER_MAP[runOver.starterId];
    const heatDef = HEAT_LEVELS[runOver.heat] ?? HEAT_LEVELS[0];

    const newLegendsHtml =
      runOver.newlyUnlockedLegendaries.length > 0
        ? `
          <div class="boss-callout">
            <div class="boss-callout-title">🌟 本局新解锁 Boss 传奇卡入池</div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;">
              ${runOver.newlyUnlockedLegendaries
                .map((id) => {
                  const c = ROGUE_CARD_MAP[id];
                  return `<span class="px-tag gold">${escapeHtml(c.icon)} ${escapeHtml(c.name)}</span>`;
                })
                .join('')}
            </div>
          </div>
        `
        : '';

    const recapCardsHtml =
      runOver.cardsCollected.length > 0
        ? `
          <div>
            <div class="section-subhead"><span>🎴 本局最终 Build 构筑 (${runOver.cardsCollected.length} 种)</span></div>
            <div class="build-upgrade-strip">
              ${runOver.cardsCollected
                .map(({ id, stacks }) => {
                  const c = ROGUE_CARD_MAP[id];
                  const cls =
                    stacks >= 3
                      ? 'emblem'
                      : c.rarity === 'legendary'
                        ? 'hot'
                        : c.rarity === 'rare'
                          ? 'gold'
                          : c.rarity === 'cursed'
                            ? 'violet'
                            : '';
                  const starTxt = stacks >= 3 ? ' ★★★金卡' : stacks === 2 ? ' ★★' : '';
                  return `<span class="px-tag ${cls}">${escapeHtml(c.icon)} ${escapeHtml(c.name)}${starTxt}</span>`;
                })
                .join('')}
            </div>
          </div>
        `
        : '';

    this.root.innerHTML = `
      <div class="px-backdrop" data-testid="overlay-run-over">
        <section class="px-panel wide" role="dialog" aria-label="整局星徽结算">
          <header class="px-panel-header">
            <h2 class="px-panel-title">
              ${runOver.victory ? '👑 第 12 夜封神通关！' : '🌙 本局营业结业'}
            </h2>
            <div class="px-header-right">
              <span class="px-tag gold">${escapeHtml(starter.icon)} ${escapeHtml(starter.name)}</span>
              <span class="px-tag hot">${escapeHtml(heatDef.badge)}</span>
            </div>
          </header>

          <div class="px-panel-body">
            <div class="stat-grid">
              <div class="stat-box">
                <span class="stat-label">存活通宵夜数</span>
                <span class="stat-val good">${runOver.nightsCleared} 夜 (抵达第 ${runOver.reachedDay} 夜)</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">击破群像 Boss</span>
                <span class="stat-val">${runOver.bossesDefeated.length} 个</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">本局最高连击</span>
                <span class="stat-val good">×${runOver.maxCombo}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">累计接待 / 营收</span>
                <span class="stat-val" data-testid="runover-total-earned">${runOver.totalServed} 位 · ${escapeHtml(formatCNMoney(runOver.totalMoneyEarned))}</span>
              </div>
            </div>

            <div class="emblem-ledger" data-testid="runover-emblem-ledger">
              <div class="section-subhead" style="margin-bottom:2px;">
                <span>⭐ 鸡王星徽结算清单</span>
                <span class="px-tag emblem" data-testid="runover-emblem-balance">
                  当前余额：⭐ ${meta.starEmblems}
                </span>
              </div>
              <div class="emblem-ledger-row">
                <span>存活夜数赏金 (${runOver.nightsCleared} 夜)</span>
                <strong style="color:var(--zx-yellow);">+⭐ ${runOver.emblemsFromNights}</strong>
              </div>
              <div class="emblem-ledger-row">
                <span>击败群像 Boss (${runOver.bossesDefeated.length} 个)</span>
                <strong style="color:var(--zx-yellow);">+⭐ ${runOver.emblemsFromBosses}</strong>
              </div>
              <div class="emblem-ledger-row">
                <span>最高连击嘉奖 (×${runOver.maxCombo})</span>
                <strong style="color:var(--zx-yellow);">+⭐ ${runOver.emblemsFromCombo}</strong>
              </div>
              <div class="emblem-ledger-row">
                <span>契约、热度与传承倍率加成</span>
                <strong style="color:var(--zx-green);">+⭐ ${runOver.emblemsFromContractsAndHeat}</strong>
              </div>
              <div class="emblem-ledger-total">
                <span>本局总计获得鸡王星徽</span>
                <span data-testid="runover-emblems-earned">⭐ +${runOver.totalEmblemsEarned}</span>
              </div>
            </div>

            ${newLegendsHtml}
            ${recapCardsHtml}
          </div>

          <footer class="px-panel-footer" style="flex-direction:column;align-items:stretch;gap:8px;">
            <div class="title-actions">
              ${
                runOver.canContinueEndless
                  ? `
                <button
                  type="button"
                  id="btn-continue-endless"
                  data-testid="btn-continue-endless"
                  class="px-btn primary lg full-span"
                >
                  🔥 携带当前 Build 闯荡无尽修罗夜 (第 13 夜+)
                </button>
              `
                  : ''
              }
              <button
                type="button"
                id="btn-runover-meta"
                data-testid="btn-runover-meta"
                class="px-btn ${runOver.canContinueEndless ? '' : 'primary'}"
              >
                <span>👑 摊主传承大厅 ·</span>
                <span class="meta-emblem-pill">★ ${meta.starEmblems}</span>
              </button>
              <button
                type="button"
                id="btn-runover-title"
                data-testid="btn-runover-title"
                class="px-btn secondary"
              >
                返回主标题
              </button>
            </div>
          </footer>
        </section>
      </div>
    `;

    this.bindClick('btn-continue-endless', () => {
      this.callbacks.onUiClick();
      this.callbacks.onContinueIntoEndless();
    });
    this.bindClick('btn-runover-meta', () => {
      this.callbacks.onUiClick();
      this.openMeta('starters');
    });
    this.bindClick('btn-runover-title', () => {
      this.callbacks.onUiClick();
      this.callbacks.onReturnToTitle();
    });
  }

  private renderPauseModal(snapshot: HudSnapshot): void {
    const modeLabel = snapshot.mode === 'endless' ? `无尽第 ${snapshot.day} 夜` : `第 ${snapshot.day} 夜`;
    const heatLabel = snapshot.heat > 0 ? ` · 热度 ${snapshot.heat}` : '';
    const { used: usedSlots, max: maxSlots } = getDeckSlotStats(snapshot);
    const activeSpec =
      SPECTACLE_DEFINITIONS[snapshot.activeSpectacleKind] ?? SPECTACLE_DEFINITIONS.golden_oil_tower;
    const waveStatusText = snapshot.shiftReadyToClose
      ? '🏮 客潮清场 · 待打烊'
      : `排队余 ${snapshot.queueRemaining} / 共 ${snapshot.queueTotal} 人`;

    this.root.innerHTML = `
      <div class="px-backdrop" data-testid="overlay-pause">
        <section class="px-panel" role="dialog" aria-label="暂停营业">
          <header class="px-panel-header">
            <h2 class="px-panel-title">⏸ 营业暂停</h2>
            <span class="px-tag gold">${escapeHtml(modeLabel + heatLabel)} · ${snapshot.simSpeed}x 速</span>
          </header>
          <div class="px-panel-body">
            <div class="stat-grid">
              <div class="stat-box">
                <span class="stat-label">本晚已收 / 目标</span>
                <span class="stat-val good">${escapeHtml(formatCNMoney(snapshot.shiftEarnings))} / ${escapeHtml(formatCNMoney(snapshot.nightQuota))}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">客潮波次进度</span>
                <span class="stat-val">${escapeHtml(waveStatusText)}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">招牌护盾 · 最高连击</span>
                <span class="stat-val">${formatHearts(snapshot.hearts, snapshot.maxHearts)} · ×${snapshot.maxCombo}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">核心卡槽 · 绑定奇观</span>
                <span class="stat-val">${usedSlots}/${maxSlots} · ${escapeHtml(activeSpec.icon)} ${escapeHtml(activeSpec.shortName)}</span>
              </div>
            </div>

            <div class="title-actions">
              <button
                type="button"
                id="btn-resume"
                data-testid="btn-resume"
                class="px-btn primary lg full-span"
              >
                ▶ 继续营业
              </button>
              <button
                type="button"
                id="btn-pause-build"
                data-testid="btn-pause-build"
                class="px-btn"
              >
                🃏 查看/管理 Build (${usedSlots}/${maxSlots})
              </button>
              <button
                type="button"
                id="btn-pause-settings"
                data-testid="btn-pause-settings"
                class="px-btn secondary"
              >
                ⚙ 音效与设置
              </button>
              <button
                type="button"
                id="btn-pause-cashout"
                data-testid="btn-pause-cashout"
                class="px-btn secondary"
              >
                🏁 提前结业领星徽
              </button>
              <button
                type="button"
                id="btn-pause-title"
                data-testid="btn-pause-title"
                class="px-btn danger"
              >
                🏠 返回主标题
              </button>
            </div>

            <div class="diary-box" aria-label="键盘快捷键速查">
              <strong style="color:var(--zx-yellow);">⌨ 核心爽玩快捷键（不限时波次 · 狂热超频无惩罚）：</strong><br />
              <strong style="color:var(--zx-cyan);">Q</strong> 智能按需下锅 ·
              <strong style="color:var(--zx-yellow);">Space</strong> 或点「一键出餐」下锅、起锅、撒料、护摊·
              <strong style="color:var(--zx-amber);">${snapshot.autoUltimate ? '满格自动释放' : '按 X 或点大招'}</strong>（${escapeHtml(activeSpec.icon)} ${escapeHtml(activeSpec.shortName)}）·
              <strong style="color:#ffd952;">Enter</strong> 清场打烊结算 ·
              <strong style="color:#66e8ff;">Z</strong> 切换 1x/1.5x 倍速 ·
              <strong style="color:var(--zx-green);">Tab / I</strong> 查看/卖卡 Build<br />
              <span style="color:var(--text-muted);font-size:11px;">
                进阶直操：W/E 鸡腿鸡块 · A/S/D 起锅 · J/K/L/U 撒料 · B 汉堡 · R 烤肠 · T/Y 冰饮 · 1/2/3 出餐 · F 补粉 · M 静音 · P/Esc 暂停
              </span>
            </div>
          </div>
        </section>
      </div>
    `;

    this.bindClick('btn-resume', () => {
      this.callbacks.onUiClick();
      this.callbacks.onResume();
    });
    this.bindClick('btn-pause-build', () => {
      this.callbacks.onUiClick();
      this.openBuild();
    });
    this.bindClick('btn-pause-settings', () => {
      this.callbacks.onUiClick();
      this.openSettings();
    });
    this.bindClick('btn-pause-cashout', () => {
      this.callbacks.onUiClick();
      this.callbacks.onCashOutRun();
    });
    this.bindClick('btn-pause-title', () => {
      this.callbacks.onUiClick();
      this.callbacks.onReturnToTitle();
    });
  }

  private renderSettingsModal(save: SaveData): void {
    const bgmLabel = this.callbacks.getCustomBgmLabel();
    const selectedHeat = save.meta.selectedHeat;

    const heatBtns = HEAT_LEVELS.map((h) => {
      const active = selectedHeat === h.level;
      return `
        <button
          type="button"
          id="btn-settings-heat-${h.level}"
          data-testid="btn-settings-heat-${h.level}"
          class="px-btn sm ${active ? 'primary' : 'secondary'}"
        >
          热度 ${h.level}
        </button>
      `;
    }).join('');

    this.root.innerHTML = `
      <div class="px-backdrop" data-testid="overlay-settings">
        <section class="px-panel" role="dialog" aria-label="音效与设置">
          <header class="px-panel-header">
            <h2 class="px-panel-title">⚙ 音效与设置</h2>
            <button
              type="button"
              id="btn-close-settings"
              data-testid="btn-close-settings"
              class="px-btn secondary sm"
              style="min-height:32px;padding:4px 10px;"
            >
              ✕ 关闭
            </button>
          </header>

          <div class="px-panel-body">
            <div class="setting-row">
              <span>🎆 奇观大招</span>
              <button
                type="button"
                id="btn-toggle-auto-ult"
                data-testid="btn-toggle-auto-ult"
                aria-pressed="${save.autoUltimate}"
                class="px-btn sm ${save.autoUltimate ? 'success' : 'secondary'}"
              >
                ${save.autoUltimate ? '满格自动释放' : '手动 · 点击或按 X'}
              </button>
            </div>
            <div class="setting-row">
              <span>声音与 16-bit 音效</span>
              <button
                type="button"
                id="btn-toggle-mute-modal"
                data-testid="btn-toggle-mute-modal"
                class="px-btn sm ${save.muted ? 'secondary' : 'success'}"
              >
                ${save.muted ? '🔇 已静音' : '🔊 音效已开启'}
              </button>
            </div>

            <div class="setting-row" style="flex-direction:column;align-items:stretch;gap:7px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <span>🔥 新局默认热度阶梯</span>
                <span class="px-tag gold">${escapeHtml((HEAT_LEVELS[selectedHeat] ?? HEAT_LEVELS[0]).badge)}</span>
              </div>
              <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;">
                ${heatBtns}
              </div>
            </div>

            <div
              class="setting-row"
              style="flex-direction:column;align-items:stretch;gap:8px;"
            >
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <strong style="color:var(--zx-yellow);">🎵 自定义 / 外部 BGM 替换</strong>
                <span class="px-tag gold" data-testid="bgm-active-label">${escapeHtml(bgmLabel)}</span>
              </div>

              <label style="font-size:12px;color:var(--text-muted);display:flex;flex-direction:column;gap:4px;">
                选择本地音频文件 (MP3 / WAV / OGG，即刻替换)：
                <input
                  id="input-bgm-file"
                  data-testid="input-bgm-file"
                  type="file"
                  accept="audio/*"
                  class="px-input"
                />
              </label>

              <label style="font-size:12px;color:var(--text-muted);display:flex;flex-direction:column;gap:4px;">
                或输入外部音频链接 (URL)：
                <input
                  id="input-bgm-url"
                  data-testid="input-bgm-url"
                  type="url"
                  class="px-input"
                  placeholder="https://example.com/night-market.mp3"
                  value="${escapeHtml(save.customBgmUrl)}"
                />
              </label>

              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button
                  type="button"
                  id="btn-apply-bgm-url"
                  data-testid="btn-apply-bgm-url"
                  class="px-btn sm"
                >
                  应用外部 BGM
                </button>
                <button
                  type="button"
                  id="btn-reset-bgm"
                  data-testid="btn-reset-bgm"
                  class="px-btn secondary sm"
                >
                  恢复 16-bit 原创 BGM
                </button>
              </div>
            </div>

            <div class="setting-row" style="border-color:#6d2232;flex-wrap:wrap;">
              <div>
                <div style="color:#ff9aa6;font-weight:800;">危险操作 · 本地存档</div>
                <div style="font-size:11px;color:var(--text-muted);">
                  清空当前进度、星徽传承、传奇卡池与成就
                </div>
              </div>
              <button
                type="button"
                id="btn-reset-save"
                data-testid="btn-reset-save"
                class="px-btn danger sm"
              >
                ${this.confirmResetPending ? '⚠ 再次点击确认清空' : '重置本地存档'}
              </button>
            </div>
          </div>

          <footer class="px-panel-footer">
            <span style="font-size:11px;color:var(--text-muted);">所有设置与进度自动保存在本地浏览器</span>
            <button
              type="button"
              id="btn-settings-done"
              data-testid="btn-settings-done"
              class="px-btn primary sm"
            >
              完成并返回
            </button>
          </footer>
        </section>
      </div>
    `;

    this.bindClick('btn-close-settings', () => {
      this.callbacks.onUiClick();
      this.closeSettings(true);
    });
    this.bindClick('btn-settings-done', () => {
      this.callbacks.onUiClick();
      this.closeSettings(true);
    });
    this.bindClick('btn-toggle-auto-ult', () => {
      this.callbacks.onUiClick();
      this.callbacks.onSetAutoUltimate(!save.autoUltimate);
      this.forceRender();
    });
    this.bindClick('btn-toggle-mute-modal', () => {
      this.callbacks.onToggleMute();
      this.forceRender();
    });

    for (const h of HEAT_LEVELS) {
      this.bindClick(`btn-settings-heat-${h.level}`, () => {
        this.callbacks.onUiClick();
        this.callbacks.onSetHeat(h.level);
        this.showToast(`🔥 已设置默认热度：${h.name}`);
        this.forceRender();
      });
    }

    const fileInput = this.root.querySelector<HTMLInputElement>('#input-bgm-file');
    fileInput?.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      const ok = await this.callbacks.onApplyCustomBgmFile(file);
      this.showToast(
        ok ? `🎵 已切换本地 BGM：${file.name}` : '⚠ 音频加载失败，已保留 16-bit 原创 BGM',
      );
      this.forceRender();
    });

    this.bindClick('btn-apply-bgm-url', async () => {
      this.callbacks.onUiClick();
      const urlInput = this.root.querySelector<HTMLInputElement>('#input-bgm-url');
      const url = urlInput?.value.trim() ?? '';
      if (!url) {
        this.showToast('请先输入有效的音频 URL');
        return;
      }
      const ok = await this.callbacks.onApplyCustomBgmUrl(url);
      this.showToast(
        ok ? '🎵 外部 BGM 已应用！' : '⚠ 外部 BGM 无法加载，已回退 16-bit 原创 BGM',
      );
      this.forceRender();
    });

    this.bindClick('btn-reset-bgm', () => {
      this.callbacks.onUiClick();
      this.callbacks.onResetCustomBgm();
      this.showToast('🎹 已恢复 16-bit 原创深夜集市 BGM');
      this.forceRender();
    });

    this.bindClick('btn-reset-save', () => {
      this.callbacks.onUiClick();
      if (!this.confirmResetPending) {
        this.confirmResetPending = true;
        this.forceRender();
        return;
      }
      this.confirmResetPending = false;
      this.callbacks.onResetSave();
      this.closeSettings(false);
      this.showToast('🗑 本地存档已重置，欢迎重新开张！');
    });
  }

  private bindClick(id: string, handler: () => void | Promise<void>): void {
    const el = this.root.querySelector<HTMLElement>(`#${id}`);
    if (!el) return;
    el.addEventListener('click', () => {
      void handler();
    });
  }
}
