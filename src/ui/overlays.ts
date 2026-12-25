import {
  ACHIEVEMENTS,
  BOSS_DEFINITIONS,
  FOODS,
  HEAT_LEVELS,
  HIDDEN_COMBOS,
  META_TALENTS,
  NIGHT_CONTRACTS,
  ROGUE_CARD_MAP,
  SEASONINGS,
  STARTERS,
  STARTER_MAP,
  UPGRADES,
  UPGRADE_MAP,
  getDayConfig,
} from '../config/gameData';
import type {
  BossId,
  BuildSummary,
  CardRarity,
  DifficultyMode,
  GameMode,
  HeatLevel,
  HudSnapshot,
  MetaTalentId,
  NightContractId,
  RogueArchetype,
  RogueCardId,
  RunOverSummary,
  SaveData,
  ShiftRank,
  ShiftSummary,
  StarterId,
  UpgradeId,
} from '../types/game';

export type ShopTab = 'equipment' | 'menu' | 'build';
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
  onPickDraftCard: (cardId: RogueCardId) => boolean;
  onRerollDraft: () => { ok: boolean; reason?: string };
  onSkipDraft: () => void;

  // Shop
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

const RARITY_LABELS: Record<CardRarity, string> = {
  common: '普通',
  rare: '稀有',
  legendary: '传奇',
  cursed: '诅咒遗物',
};

const ARCHETYPE_INFO: Record<RogueArchetype, { icon: string; name: string }> = {
  blaze: { icon: '🔥', name: '猛火暴击流' },
  spice: { icon: '🌶️', name: '撒粉玄学流' },
  side: { icon: '👑', name: '副业帮手流' },
  curse: { icon: '💀', name: '高危诅咒流' },
  flex: { icon: '🌟', name: '通用策略流' },
};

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
  private shopTab: ShopTab = 'equipment';
  private metaTab: MetaTab = 'starters';
  private confirmResetPending = false;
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
      const cardsSig = build.cards.map((c) => `${c.id}:${c.stacks}`).join(',');
      const upgSig = UPGRADES.map((u) => build.upgrades[u.id] ?? 0).join(',');
      return [
        'build',
        build.starterId,
        build.heat,
        build.activeContract ?? '',
        build.dominantArchetype ?? '',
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
          snapshot.day,
          snapshot.mode,
          snapshot.heat,
          snapshot.shiftEarnings,
          snapshot.nightQuota,
          snapshot.hearts,
          snapshot.maxHearts,
          snapshot.serveCount,
          snapshot.maxCombo,
          snapshot.totalCardCount,
        ].join('|');
      case 'settlement':
        return [
          'settlement',
          summary?.day ?? 0,
          summary?.act ?? 1,
          summary?.mode ?? '',
          summary?.netProfit ?? 0,
          summary?.rank ?? '',
          summary?.quotaMet ? '1' : '0',
          summary?.heartsRemaining ?? 0,
          summary?.heartDelta ?? 0,
          summary?.bossId ?? '',
          summary?.bossDefeated ? '1' : '0',
          summary?.unlockedLegendaryCard ?? '',
          summary?.storyCompleted ? '1' : '0',
          summary?.runFailed ? '1' : '0',
          summary?.newAchievements.join(',') ?? '',
          save.money,
          save.reputation,
        ].join('|');
      case 'draft':
        return [
          'draft',
          snapshot.day,
          snapshot.money,
          snapshot.totalCardCount,
          snapshot.draft?.options.join(',') ?? '',
          snapshot.draft?.freeRerollsLeft ?? 0,
          snapshot.draft?.rerollCost ?? 0,
          snapshot.draft?.rerollCount ?? 0,
        ].join('|');
      case 'shop': {
        const upgSig = UPGRADES.map((u) => save.upgrades[u.id] ?? 0).join(',');
        const cardSig = Object.entries(snapshot.cards)
          .map(([k, v]) => `${k}:${v}`)
          .join(',');
        return [
          'shop',
          this.shopTab,
          snapshot.day,
          save.money,
          snapshot.hearts,
          snapshot.maxHearts,
          save.reputation,
          upgSig,
          cardSig,
        ].join('|');
      }
      case 'contract':
        return [
          'contract',
          snapshot.money,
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
      this.renderBuildModal();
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
        : '暖湿雨夜，热油滋滋！12 夜三幕深夜肉鸽构筑，卡点金脆连击出餐，迎战三大街角群像 Boss！';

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
                <span class="px-tag hot">12夜三幕肉鸽</span>
                <span class="px-tag gold">三大群像Boss</span>
                <span class="px-tag">高清像素层</span>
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

            <div class="guide-grid" aria-label="3秒上手指南">
              <div class="guide-step">
                <div class="guide-step-num">① 裹粉下锅</div>
                <div class="guide-step-desc">点生料裹粉入热油</div>
              </div>
              <div class="guide-step">
                <div class="guide-step-num">② 卡点金脆</div>
                <div class="guide-step-desc">进金黄区咔嚓起锅</div>
              </div>
              <div class="guide-step">
                <div class="guide-step-num">③ 撒料构筑</div>
                <div class="guide-step-desc">撒粉配餐叠加流派卡</div>
              </div>
              <div class="guide-step">
                <div class="guide-step-num">④ 连击破Boss</div>
                <div class="guide-step-desc">闯12夜迎战三大群像Boss</div>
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
                👑 摊主传承大厅 (⭐ ${meta.starEmblems})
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
            <p class="shop-card-meta">${escapeHtml(boss.mechanicHint)}</p>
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
    const netSign = summary.netProfit >= 0 ? '+' : '';
    const bossDef = summary.bossId ? BOSS_DEFINITIONS[summary.bossId] : null;
    const unlockedLegend = summary.unlockedLegendaryCard
      ? ROGUE_CARD_MAP[summary.unlockedLegendaryCard]
      : null;

    const quotaBadgeHtml = bossDef
      ? summary.bossDefeated
        ? `<span class="px-tag green" data-testid="settlement-quota-status">👑 Boss 击破！</span>`
        : `<span class="px-tag hot" data-testid="settlement-quota-status">💔 Boss 未击破 (-1❤️)</span>`
      : summary.quotaMet
        ? `<span class="px-tag green" data-testid="settlement-quota-status">✅ 营业达标 (目标 ¥${summary.nightQuota})${summary.heartDelta > 0 ? ' · +1❤️' : ''}</span>`
        : `<span class="px-tag hot" data-testid="settlement-quota-status">💔 未达标 -1❤️ (目标 ¥${summary.nightQuota})</span>`;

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
                <span class="stat-label">营业收入</span>
                <span class="stat-val">¥${summary.grossIncome}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">连击与好评小费</span>
                <span class="stat-val good">+¥${summary.tipIncome}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">街头事件赏金</span>
                <span class="stat-val good">+¥${summary.eventBonus}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">街区契约奖励</span>
                <span class="stat-val good">+¥${summary.contractBonus}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">炸焦与违约损耗</span>
                <span class="stat-val ${summary.wastePenalty > 0 ? 'bad' : ''}">
                  ${summary.wastePenalty > 0 ? `-¥${summary.wastePenalty}` : '¥0'}
                </span>
              </div>
              <div class="stat-box">
                <span class="stat-label">本晚净利润</span>
                <span class="stat-val ${summary.netProfit >= 0 ? 'good' : 'bad'}" data-testid="settlement-net-profit">
                  ${netSign}¥${summary.netProfit}
                </span>
              </div>
              <div class="stat-box">
                <span class="stat-label">口碑变化</span>
                <span class="stat-val ${summary.reputationDelta >= 0 ? 'good' : 'bad'}">
                  ${repSign}${summary.reputationDelta} (★${save.reputation})
                </span>
              </div>
              <div class="stat-box">
                <span class="stat-label">完美金脆 / 最高连击</span>
                <span class="stat-val good">${summary.perfectPulls} 次 · x${summary.maxCombo}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">接待 / 流失</span>
                <span class="stat-val">${summary.customersServed} / ${summary.customersLost}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">本局总资金</span>
                <span class="stat-val" data-testid="settlement-total-money">¥${save.money}</span>
              </div>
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

  private renderDraftModal(snapshot: HudSnapshot): void {
    const draft = snapshot.draft;
    const options = draft?.options ?? [];
    const freeLeft = draft?.freeRerollsLeft ?? 0;
    const rerollCost = draft?.rerollCost ?? 30;
    const canReroll = freeLeft > 0 || snapshot.money >= rerollCost;

    const cardsHtml =
      options.length > 0
        ? options
            .map((cardId, idx) => {
              const card = ROGUE_CARD_MAP[cardId];
              const owned = snapshot.cards[cardId] ?? 0;
              return `
                <button
                  type="button"
                  id="btn-pick-card-${idx}"
                  data-testid="btn-pick-card-${idx}"
                  class="draft-card card-${card.rarity}"
                >
                  <div style="display:flex;flex-direction:column;gap:8px;">
                    <div class="draft-card-head">
                      <span class="rarity-badge ${card.rarity}">${escapeHtml(RARITY_LABELS[card.rarity])}</span>
                      <span class="px-tag">${escapeHtml(card.shortTag)}</span>
                    </div>
                    <div class="draft-card-hero">
                      <div class="draft-card-icon" aria-hidden="true">${escapeHtml(card.icon)}</div>
                      <div style="min-width:0;flex:1;">
                        <div class="draft-card-title">${escapeHtml(card.name)}</div>
                        <div class="draft-card-tag">
                          ${
                            owned > 0
                              ? `已持有 ${owned}/${card.maxStacks} 层`
                              : card.maxStacks > 1
                                ? `最多叠加 ${card.maxStacks} 层`
                                : '唯一流派核心'
                          }
                        </div>
                      </div>
                    </div>
                    <p class="draft-card-desc">${escapeHtml(card.desc)}</p>
                    ${
                      card.riskNote
                        ? `<div class="risk-box">⚠️ ${escapeHtml(card.riskNote)}</div>`
                        : ''
                    }
                  </div>
                  <div class="draft-card-cta">
                    ${owned > 0 ? `点击叠加至 Lv.${owned + 1} →` : '点击收入构筑 →'}
                  </div>
                </button>
              `;
            })
            .join('')
        : `
          <div class="diary-box" style="grid-column:1/-1;text-align:center;">
            🎉 本局已集齐卡池中全部可用流派卡！可直接跳过领取 +¥20 进货金！
          </div>
        `;

    this.root.innerHTML = `
      <div class="px-backdrop" data-testid="overlay-draft">
        <section class="px-panel xl" role="dialog" aria-label="深夜肉鸽强化 3选1">
          <header class="px-panel-header">
            <h2 class="px-panel-title">🎴 深夜肉鸽强化 · 3 选 1</h2>
            <div class="px-header-right">
              <span class="px-tag gold" data-testid="draft-money">¥${snapshot.money}</span>
              <span class="px-tag">卡组 ${snapshot.totalCardCount}</span>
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
            <p style="font-size:12px;color:var(--zx-cream);">
              从以下流派强化中任选 1 张收入本局构筑！稀有与诅咒遗物可大幅改变玩法并放大爆金上限。
            </p>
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
              ${freeLeft > 0 ? `🔄 免费刷新 (剩余 ${freeLeft})` : `🔄 刷新选卡 (¥${rerollCost})`}
            </button>
            <button
              type="button"
              id="btn-draft-skip"
              data-testid="btn-draft-skip"
              class="px-btn secondary sm"
            >
              跳过拿 +¥20 进货金
            </button>
          </footer>
        </section>
      </div>
    `;

    options.forEach((cardId, idx) => {
      this.bindClick(`btn-pick-card-${idx}`, () => {
        const card = ROGUE_CARD_MAP[cardId];
        const ok = this.callbacks.onPickDraftCard(cardId);
        if (ok) {
          this.showToast(`🎴 已获得「${card.name}」！进入摊位补给铺`);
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
        this.showToast(res.reason ?? '资金不足，无法刷新！');
      }
    });

    this.bindClick('btn-draft-skip', () => {
      this.callbacks.onUiClick();
      this.callbacks.onSkipDraft();
      this.showToast('💰 跳过选卡，获得 +¥20 进货金！');
    });
  }

  private renderShopModal(snapshot: HudSnapshot, save: SaveData): void {
    const bodyHtml =
      this.shopTab === 'build'
        ? this.buildInspectorHtml(this.callbacks.getBuildSummary())
        : this.buildUpgradeGridHtml(save, this.shopTab);

    this.root.innerHTML = `
      <div class="px-backdrop" data-testid="overlay-shop">
        <section class="px-panel wide" role="dialog" aria-label="局内摊位补给铺">
          <header class="px-panel-header">
            <h2 class="px-panel-title">🏮 局内摊位补给铺</h2>
            <div class="px-header-right">
              <span class="px-tag gold" data-testid="shop-money">¥${save.money}</span>
              <span class="px-tag hot">${formatHearts(snapshot.hearts, snapshot.maxHearts)}</span>
              <span class="px-tag">口碑 ★${save.reputation}</span>
            </div>
          </header>

          <div class="px-panel-body">
            <div class="px-tabs" role="tablist" aria-label="补给铺分页">
              <button
                type="button"
                id="tab-equipment"
                data-testid="tab-equipment"
                role="tab"
                aria-selected="${this.shopTab === 'equipment'}"
                class="px-tab ${this.shopTab === 'equipment' ? 'active' : ''}"
              >
                🔧 摊位设备
              </button>
              <button
                type="button"
                id="tab-menu"
                data-testid="tab-menu"
                role="tab"
                aria-selected="${this.shopTab === 'menu'}"
                class="px-tab ${this.shopTab === 'menu' ? 'active' : ''}"
              >
                🍗 新品菜单
              </button>
              <button
                type="button"
                id="tab-build"
                data-testid="tab-build"
                role="tab"
                aria-selected="${this.shopTab === 'build'}"
                class="px-tab ${this.shopTab === 'build' ? 'active' : ''}"
              >
                🃏 当前 Build (${snapshot.totalCardCount})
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

    this.bindClick('tab-equipment', () => {
      this.callbacks.onUiClick();
      this.shopTab = 'equipment';
      this.forceRender();
    });
    this.bindClick('tab-menu', () => {
      this.callbacks.onUiClick();
      this.shopTab = 'menu';
      this.forceRender();
    });
    this.bindClick('tab-build', () => {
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

    if (this.shopTab !== 'build') {
      const items = UPGRADES.filter((u) => u.category === this.shopTab);
      for (const upg of items) {
        this.bindClick(`btn-buy-${upg.id}`, () => {
          const result = this.callbacks.onBuyUpgrade(upg.id);
          if (result.ok) {
            this.showToast(`🎉 已升级「${upg.name}」！摊位火力升级！`);
            this.forceRender();
          } else {
            this.showToast(result.reason ?? '资金不足，多炸两锅再来吧！');
          }
        });
      }
    }
  }

  private renderContractModal(snapshot: HudSnapshot): void {
    const offer = snapshot.contractOffer;
    if (!offer) {
      this.root.innerHTML = '';
      return;
    }

    const bossDef = offer.isBossNight && offer.bossId ? BOSS_DEFINITIONS[offer.bossId] : null;
    const bossBannerHtml = bossDef
      ? `
        <div class="contract-boss-banner" data-testid="contract-boss-warning">
          <div class="contract-boss-title">
            ⚠️ 下夜 Boss 预警 · 第 ${offer.nextDay} 夜：${escapeHtml(bossDef.name)}
          </div>
          <div class="contract-boss-tagline">${escapeHtml(bossDef.subtitle)} — ${escapeHtml(bossDef.tagline)}</div>
          <div class="contract-boss-hint">
            <strong style="color:var(--zx-yellow);">💡 破局提示：</strong>${escapeHtml(bossDef.mechanicHint)}
          </div>
        </div>
      `
      : '';

    const contractCardsHtml = offer.options
      .map((contractId, idx) => {
        const c = NIGHT_CONTRACTS[contractId];
        const isOverdrive = contractId === 'boss_overdrive';
        const chips: string[] = [];
        if (c.flatClearBonus > 0) chips.push(`<span class="px-tag gold">过夜 +¥${c.flatClearBonus}</span>`);
        if (c.starEmblemBonus > 0) chips.push(`<span class="px-tag emblem">+⭐${c.starEmblemBonus} 星徽</span>`);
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
              <span class="px-tag gold">¥${snapshot.money}</span>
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
              ← 返回补给铺
            </button>
            <button
              type="button"
              id="btn-contract-view-build"
              data-testid="btn-contract-view-build"
              class="px-btn secondary sm"
            >
              🃏 查看当前 Build (${snapshot.totalCardCount})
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

  private renderBuildModal(): void {
    const build = this.callbacks.getBuildSummary();

    this.root.innerHTML = `
      <div class="px-backdrop" data-testid="overlay-build">
        <section class="px-panel wide" role="dialog" aria-label="当前流派 Build 面板">
          <header class="px-panel-header">
            <h2 class="px-panel-title">🃏 当前流派 Build 面板</h2>
            <button
              type="button"
              id="btn-close-build"
              data-testid="btn-close-build"
              class="px-btn secondary sm"
            >
              ✕ 关闭
            </button>
          </header>

          <div class="px-panel-body">
            ${this.buildInspectorHtml(build)}
          </div>

          <footer class="px-panel-footer">
            <span style="font-size:11px;color:var(--text-muted);">快捷键 Tab / I 可随时开关 Build 面板</span>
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
  }

  private buildInspectorHtml(build: BuildSummary): string {
    const starter = STARTER_MAP[build.starterId];
    const heatDef = HEAT_LEVELS[build.heat] ?? HEAT_LEVELS[0];
    const contract = build.activeContract ? NIGHT_CONTRACTS[build.activeContract] : null;
    const domInfo = build.dominantArchetype ? ARCHETYPE_INFO[build.dominantArchetype] : null;

    const cardsHtml =
      build.cards.length > 0
        ? `
          <div class="build-card-grid">
            ${build.cards
              .map(({ id, stacks }) => {
                const card = ROGUE_CARD_MAP[id];
                return `
                  <article class="build-card-item card-${card.rarity}">
                    <div class="shop-card-top">
                      <div class="shop-card-name">${escapeHtml(card.icon)} ${escapeHtml(card.name)}</div>
                      <div style="display:flex;gap:4px;align-items:center;">
                        <span class="rarity-badge ${card.rarity}">${escapeHtml(RARITY_LABELS[card.rarity])}</span>
                        ${stacks > 1 ? `<span class="px-tag gold">×${stacks}</span>` : ''}
                      </div>
                    </div>
                    <p class="shop-card-desc">${escapeHtml(card.desc)}</p>
                    ${card.riskNote ? `<div class="risk-box">⚠️ ${escapeHtml(card.riskNote)}</div>` : ''}
                  </article>
                `;
              })
              .join('')}
          </div>
        `
        : `
          <div class="diary-box" style="text-align:center;">
            暂未收入肉鸽流派卡 —— 每夜打烊后可从 3 张流派卡中选择构筑你的最强套路！
          </div>
        `;

    const ownedUpgrades = UPGRADES.filter((u) => (build.upgrades[u.id] ?? 0) > 0);
    const upgradesHtml =
      ownedUpgrades.length > 0
        ? `
          <div class="build-upgrade-strip">
            ${ownedUpgrades
              .map((u) => {
                const lv = build.upgrades[u.id] ?? 0;
                const upgDef = UPGRADE_MAP[u.id];
                return `<span class="px-tag gold">${escapeHtml(upgDef.icon)} ${escapeHtml(upgDef.name)} Lv.${lv}</span>`;
              })
              .join('')}
          </div>
        `
        : `<span style="font-size:12px;color:var(--text-muted);">尚未购置摊位设备或拓展菜单</span>`;

    return `
      <div style="display:flex;flex-direction:column;gap:12px;">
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

        <div>
          <div class="section-subhead">
            <span>🎴 已收集流派卡 & 诅咒遗物 (${build.totalCards} 张)</span>
          </div>
          ${cardsHtml}
        </div>

        <div>
          <div class="section-subhead">
            <span>🔧 已安装摊位设备与菜单 (${ownedUpgrades.length} 项)</span>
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
                    c.rarity === 'legendary'
                      ? 'hot'
                      : c.rarity === 'rare'
                        ? 'gold'
                        : c.rarity === 'cursed'
                          ? 'violet'
                          : '';
                  return `<span class="px-tag ${cls}">${escapeHtml(c.icon)} ${escapeHtml(c.name)}${stacks > 1 ? ` ×${stacks}` : ''}</span>`;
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
                <span class="stat-val good">x${runOver.maxCombo}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">累计接待 / 营收</span>
                <span class="stat-val">${runOver.totalServed} 位 · ¥${runOver.totalMoneyEarned}</span>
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
                <span>最高连击嘉奖 (x${runOver.maxCombo})</span>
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
                👑 前往摊主传承大厅消费星徽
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

    this.root.innerHTML = `
      <div class="px-backdrop" data-testid="overlay-pause">
        <section class="px-panel" role="dialog" aria-label="暂停营业">
          <header class="px-panel-header">
            <h2 class="px-panel-title">⏸ 营业暂停</h2>
            <span class="px-tag gold">${escapeHtml(modeLabel + heatLabel)}</span>
          </header>
          <div class="px-panel-body">
            <div class="stat-grid">
              <div class="stat-box">
                <span class="stat-label">本晚已收 / 目标</span>
                <span class="stat-val good">¥${snapshot.shiftEarnings} / ¥${snapshot.nightQuota}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">招牌护盾</span>
                <span class="stat-val">${formatHearts(snapshot.hearts, snapshot.maxHearts)}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">已接待 / 最高连击</span>
                <span class="stat-val">${snapshot.serveCount} 位 · x${snapshot.maxCombo}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">已收集肉鸽卡</span>
                <span class="stat-val">${snapshot.totalCardCount} 张</span>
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
                🃏 查看当前 Build (${snapshot.totalCardCount})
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
              <strong style="color:var(--zx-yellow);">⌨ 快捷键速查：</strong><br />
              Q/W/E 下锅 · A/S/D 起锅 · J/K/L/U 撒料 · B 汉堡 · R 烤肠 · T/Y 冰饮 · 1/2/3 出餐 · F 补粉 · Space 弹走熊孩子/赶鸽/一键起锅 · Tab/I 查看Build · M 静音 · P/Esc 暂停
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

  private buildUpgradeGridHtml(save: SaveData, category: 'equipment' | 'menu'): string {
    const items = UPGRADES.filter((u) => u.category === category);
    const cards = items
      .map((upg) => {
        const level = save.upgrades[upg.id] ?? 0;
        const isMaxed = level >= upg.maxLevel;
        const cost = this.callbacks.getUpgradeCost(upg.id);
        const canAfford = cost !== null && save.money >= cost;
        const desc = upg.descriptions[Math.min(level, upg.descriptions.length - 1)];

        const btnClass = isMaxed
          ? 'px-btn success sm'
          : canAfford
            ? 'px-btn primary sm'
            : 'px-btn secondary sm';
        const btnText = isMaxed || cost === null ? '✓ 已满级' : `升级 ¥${cost}`;

        return `
          <article class="shop-card ${isMaxed ? 'maxed' : ''}">
            <div style="display:flex;flex-direction:column;gap:6px;">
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
      })
      .join('');

    return `<div class="shop-grid">${cards}</div>`;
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
