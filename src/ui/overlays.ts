import {
  ACHIEVEMENTS,
  FOODS,
  HIDDEN_COMBOS,
  SEASONINGS,
  UPGRADES,
  getDayConfig,
} from '../config/gameData';
import type {
  DifficultyMode,
  HudSnapshot,
  SaveData,
  ShiftRank,
  ShiftSummary,
  UpgradeId,
} from '../types/game';

export type ShopTab = 'equipment' | 'menu' | 'codex';

export interface OverlayCallbacks {
  onStartStory: () => void;
  onStartEndless: () => void;
  onResume: () => void;
  onReturnToTitle: () => void;
  onOpenShop: () => void;
  onNextNight: () => void;
  onBuyUpgrade: (id: UpgradeId) => { ok: boolean; reason?: string };
  getUpgradeCost: (id: UpgradeId) => number | null;
  onToggleMute: () => void;
  onSetDifficulty: (difficulty: DifficultyMode) => void;
  onApplyCustomBgmUrl: (url: string) => Promise<boolean>;
  onApplyCustomBgmFile: (file: File) => Promise<boolean>;
  onResetCustomBgm: () => void;
  getCustomBgmLabel: () => string;
  onResetSave: () => void;
  onUiClick: () => void;
  onCloseSettings?: () => void;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getChickenKingEmblemSvg(): string {
  return `
    <svg
      width="56"
      height="56"
      viewBox="0 0 20 20"
      shape-rendering="crispEdges"
      aria-hidden="true"
      style="flex-shrink:0;filter:drop-shadow(0 3px 0 #070a18)"
    >
      <circle cx="10" cy="10" r="9.5" fill="#DC161E" />
      <circle cx="10" cy="10" r="8" fill="#FFE41E" />
      <!-- 5-pointed crimson crown with ball tips -->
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
      <!-- White rooster head facing left -->
      <rect x="7" y="8" width="7" height="6" fill="#FFFDF6" />
      <rect x="6" y="9" width="1" height="4" fill="#FFFDF6" />
      <rect x="8" y="14" width="6" height="2" fill="#FFFDF6" />
      <rect x="13" y="9" width="2" height="5" fill="#EDE3CC" />
      <!-- Golden pointed beak with crimson outline -->
      <rect x="4" y="10" width="2" height="2" fill="#FFAA2B" />
      <rect x="3" y="11" width="1" height="1" fill="#DC161E" />
      <rect x="4" y="12" width="2" height="1" fill="#DC161E" />
      <!-- Red eye patch, eye & pupil -->
      <rect x="7" y="9" width="3" height="2" fill="#DC161E" />
      <rect x="8" y="9" width="2" height="2" fill="#FFFDF6" />
      <rect x="8" y="10" width="1" height="1" fill="#0B1026" />
      <!-- Dangling crimson wattle -->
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
  private shopTab: ShopTab = 'equipment';
  private confirmResetPending = false;
  private lastRenderKey = '';

  private lastSnapshot: HudSnapshot | null = null;
  private lastSave: SaveData | null = null;
  private lastSummary: ShiftSummary | null = null;

  private toastEl: HTMLDivElement | null = null;
  private toastTimer: number | null = null;

  constructor(root: HTMLElement, callbacks: OverlayCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
  }

  public isSettingsOpen(): boolean {
    return this.settingsOpen;
  }

  public openSettings(): void {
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

  public sync(snapshot: HudSnapshot, save: SaveData, summary: ShiftSummary | null): void {
    this.lastSnapshot = snapshot;
    this.lastSave = save;
    this.lastSummary = summary;

    const key = this.computeRenderKey(snapshot, save, summary);
    if (key === this.lastRenderKey) {
      return;
    }
    this.lastRenderKey = key;
    this.render(snapshot, save, summary);
  }

  public forceRender(): void {
    this.lastRenderKey = '';
    if (this.lastSnapshot && this.lastSave) {
      this.sync(this.lastSnapshot, this.lastSave, this.lastSummary);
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
  ): string {
    if (this.settingsOpen) {
      return [
        'settings',
        save.muted ? '1' : '0',
        save.difficulty,
        save.customBgmUrl,
        this.callbacks.getCustomBgmLabel(),
        this.confirmResetPending ? '1' : '0',
      ].join('|');
    }

    switch (snapshot.phase) {
      case 'playing':
        return 'playing';
      case 'title':
        return [
          'title',
          save.day,
          save.money,
          save.reputation,
          save.totalServed,
          save.difficulty,
          save.endlessBestScore,
        ].join('|');
      case 'paused':
        return [
          'paused',
          snapshot.day,
          snapshot.mode,
          snapshot.difficulty,
          snapshot.shiftEarnings,
          snapshot.serveCount,
          snapshot.maxCombo,
        ].join('|');
      case 'settlement':
        return [
          'settlement',
          summary?.day ?? 0,
          summary?.mode ?? '',
          summary?.netProfit ?? 0,
          summary?.rank ?? '',
          summary?.customersServed ?? 0,
          summary?.newAchievements.join(',') ?? '',
          save.money,
          save.reputation,
        ].join('|');
      case 'shop': {
        const upgSig = UPGRADES.map((u) => save.upgrades[u.id] ?? 0).join(',');
        return [
          'shop',
          this.shopTab,
          save.day,
          save.money,
          save.reputation,
          upgSig,
          save.achievements.length,
        ].join('|');
      }
    }
  }

  private render(snapshot: HudSnapshot, save: SaveData, summary: ShiftSummary | null): void {
    if (this.settingsOpen) {
      this.renderSettingsModal(save);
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
      case 'shop':
        this.renderShopModal(save);
        return;
    }
  }

  private renderTitleScreen(save: SaveData): void {
    const isFresh = save.day <= 1 && save.totalServed === 0 && save.money <= 0;
    const storyBtnText = isFresh ? '🔥 开始第 1 夜' : `🔥 开始营业 · 第 ${save.day} 夜`;
    const showShopBtn = save.day > 1 || save.money >= 75;
    const isHard = save.difficulty === 'hard';

    const statusLine = isFresh
      ? '暖湿雨夜，热油滋滋！裹粉下锅、卡点金脆、连击出餐，经营街角最具烟火气的深夜炸鸡摊！'
      : `已营业至第 ${save.day} 夜 · 现有资金 ¥${save.money} · 口碑 ★${save.reputation}${
          save.endlessBestScore > 0 ? ` · 无尽纪录 ¥${save.endlessBestScore}` : ''
        }`;

    this.root.innerHTML = `
      <div class="px-backdrop title-backdrop" data-testid="overlay-title">
        <section class="px-panel" role="dialog" aria-label="正新鸡排：像素深夜摊 主标题">
          <div class="px-panel-body">
            <div class="title-hero">
              ${getChickenKingEmblemSvg()}
              <div class="title-badge-row">
                <span class="px-tag">暖湿雨夜霓虹</span>
                <span class="px-tag gold">复古16-bit音效</span>
                <span class="px-tag hot">就爱这块</span>
              </div>
              <h1 class="title-main-h1">正新鸡排：像素深夜摊</h1>
              <p class="title-sub">${escapeHtml(statusLine)}</p>
            </div>

            <div>
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                <span class="px-tag gold">⚡ 3秒上手</span>
                <button
                  type="button"
                  id="btn-difficulty-toggle"
                  data-testid="btn-difficulty-toggle"
                  class="px-btn sm ${isHard ? 'primary' : 'secondary'}"
                  style="min-height:30px;padding:4px 10px;font-size:12px;"
                >
                  难度：${isHard ? '地狱宵夜街 🔥' : '标准模式'}
                </button>
              </div>
              <div class="guide-grid" aria-label="3秒上手指南">
                <div class="guide-step">
                  <div class="guide-step-num">① 裹粉下锅</div>
                  <div class="guide-step-desc">点生料自动裹粉入油</div>
                </div>
                <div class="guide-step">
                  <div class="guide-step-num">② 卡点金脆</div>
                  <div class="guide-step-desc">进度进金区咔嚓起锅</div>
                </div>
                <div class="guide-step">
                  <div class="guide-step-num">③ 撒料配餐</div>
                  <div class="guide-step-desc">椒盐/孜然/魔鬼辣/汉堡烤肠冰饮</div>
                </div>
                <div class="guide-step">
                  <div class="guide-step-num">④ 装袋连击</div>
                  <div class="guide-step-desc">点顾客出餐，连击小费翻倍！</div>
                </div>
              </div>
            </div>

            <div class="title-actions">
              <button
                type="button"
                id="btn-start-story"
                data-testid="btn-start-story"
                class="px-btn primary lg full-span"
              >
                ${escapeHtml(storyBtnText)}
              </button>
              <button
                type="button"
                id="btn-start-endless"
                data-testid="btn-start-endless"
                class="px-btn secondary"
              >
                ⚡ 无尽修罗夜
              </button>
              ${
                showShopBtn
                  ? `
                <button
                  type="button"
                  id="btn-open-shop-title"
                  data-testid="btn-open-shop-title"
                  class="px-btn"
                >
                  🏮 夜摊翻新铺 (¥${save.money})
                </button>
              `
                  : ''
              }
              <button
                type="button"
                id="btn-open-settings-title"
                data-testid="btn-open-settings-title"
                class="px-btn secondary ${showShopBtn ? 'full-span' : ''}"
              >
                ⚙ 音效与设置
              </button>
            </div>

            <p class="disclaimer-note">
              ※ 非官方、非商业粉丝向独立小游戏技术实验；纯本地运行，零外部 API 依赖。
            </p>
          </div>
        </section>
      </div>
    `;

    this.bindClick('btn-start-story', () => {
      this.callbacks.onUiClick();
      this.callbacks.onStartStory();
    });
    this.bindClick('btn-start-endless', () => {
      this.callbacks.onUiClick();
      this.callbacks.onStartEndless();
    });
    this.bindClick('btn-open-shop-title', () => {
      this.callbacks.onUiClick();
      this.callbacks.onOpenShop();
    });
    this.bindClick('btn-open-settings-title', () => {
      this.callbacks.onUiClick();
      this.openSettings();
    });
    this.bindClick('btn-difficulty-toggle', () => {
      this.callbacks.onUiClick();
      const nextDiff: DifficultyMode = isHard ? 'normal' : 'hard';
      this.callbacks.onSetDifficulty(nextDiff);
      this.showToast(
        nextDiff === 'hard'
          ? '🔥 已切换至「地狱宵夜街」模式！'
          : '🌙 已切换至「标准模式」',
      );
    });
  }

  private renderPauseModal(snapshot: HudSnapshot): void {
    const modeLabel = snapshot.mode === 'endless' ? '无尽修罗夜' : `第 ${snapshot.day} 夜`;
    const diffLabel = snapshot.difficulty === 'hard' ? ' · 地狱' : '';

    this.root.innerHTML = `
      <div class="px-backdrop" data-testid="overlay-pause">
        <section class="px-panel" role="dialog" aria-label="暂停营业">
          <header class="px-panel-header">
            <h2 class="px-panel-title">⏸ 营业暂停</h2>
            <span class="px-tag gold">${escapeHtml(modeLabel + diffLabel)}</span>
          </header>
          <div class="px-panel-body">
            <div class="stat-grid">
              <div class="stat-box">
                <span class="stat-label">本晚已收</span>
                <span class="stat-val good">¥${snapshot.shiftEarnings}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">已接待 / 连击</span>
                <span class="stat-val">${snapshot.serveCount} 位 · x${snapshot.maxCombo}</span>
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
                id="btn-pause-settings"
                data-testid="btn-pause-settings"
                class="px-btn secondary"
              >
                ⚙ 音效与设置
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
              Q/W/E 下锅 · A/S/D 起锅 · J/K/L/U 撒料 · B 汉堡 · R 烤肠 · T/Y 冰饮 · 1/2/3 出餐 · F 补粉 · Space 赶鸽子 · M 静音 · P/Esc 暂停
            </div>
          </div>
        </section>
      </div>
    `;

    this.bindClick('btn-resume', () => {
      this.callbacks.onUiClick();
      this.callbacks.onResume();
    });
    this.bindClick('btn-pause-settings', () => {
      this.callbacks.onUiClick();
      this.openSettings();
    });
    this.bindClick('btn-pause-title', () => {
      this.callbacks.onUiClick();
      this.callbacks.onReturnToTitle();
    });
  }

  private renderSettlementModal(summary: ShiftSummary, save: SaveData): void {
    const dayCfg = getDayConfig(
      summary.day,
      summary.mode === 'endless',
      summary.difficulty === 'hard',
    );
    const unlockedBadges = summary.newAchievements
      .map((id) => ACHIEVEMENTS.find((a) => a.id === id))
      .filter((a): a is (typeof ACHIEVEMENTS)[number] => Boolean(a));

    const repSign = summary.reputationDelta >= 0 ? '+' : '';
    const netSign = summary.netProfit >= 0 ? '+' : '';

    this.root.innerHTML = `
      <div class="px-backdrop" data-testid="overlay-settlement">
        <section class="px-panel" role="dialog" aria-label="打烊结算">
          <header class="px-panel-header">
            <h2 class="px-panel-title">🌙 打烊结算</h2>
            <span class="px-tag gold">${
              summary.mode === 'endless' ? `无尽第 ${summary.day} 夜` : `第 ${summary.day} 夜`
            }</span>
          </header>

          <div class="px-panel-body">
            <div style="display:flex;align-items:center;gap:14px;">
              <div
                class="rank-stamp"
                data-testid="settlement-rank"
                style="${getRankStyle(summary.rank)}"
              >
                ${summary.rank}
              </div>
              <div style="flex:1;min-width:0;">
                <div style="font-size:15px;font-weight:900;color:var(--zx-yellow);margin-bottom:4px;">
                  ${escapeHtml(dayCfg.title)}
                </div>
                <div style="font-size:12px;color:var(--text-muted);">
                  ${
                    summary.storyCompleted
                      ? '<span style="color:var(--zx-green);font-weight:900;">👑 恭喜通关 7 夜剧情！你已是深夜街角鸡王！</span>'
                      : '收摊清点完毕，今晚的油烟味全是钞票香！'
                  }
                </div>
              </div>
            </div>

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
                <span class="stat-label">炸焦损耗</span>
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
                <span class="stat-label">总资金</span>
                <span class="stat-val" data-testid="settlement-total-money">¥${save.money}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">口碑变化</span>
                <span class="stat-val ${summary.reputationDelta >= 0 ? 'good' : 'bad'}">
                  ${repSign}${summary.reputationDelta} (★${save.reputation})
                </span>
              </div>
              <div class="stat-box">
                <span class="stat-label">接待 / 流失</span>
                <span class="stat-val">${summary.customersServed} / ${summary.customersLost}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">完美金脆</span>
                <span class="stat-val good">${summary.perfectPulls} 次</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">最高连击</span>
                <span class="stat-val">x${summary.maxCombo}</span>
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
            <button
              type="button"
              id="btn-goto-shop"
              data-testid="btn-goto-shop"
              class="px-btn"
            >
              🏮 进翻新铺升级设备
            </button>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button
                type="button"
                id="btn-settlement-title"
                data-testid="btn-settlement-title"
                class="px-btn secondary sm"
              >
                返回主标题
              </button>
              <button
                type="button"
                id="btn-next-night"
                data-testid="btn-next-night"
                class="px-btn primary"
              >
                🔥 直接开下一晚
              </button>
            </div>
          </footer>
        </section>
      </div>
    `;

    this.bindClick('btn-goto-shop', () => {
      this.callbacks.onUiClick();
      this.callbacks.onOpenShop();
    });
    this.bindClick('btn-next-night', () => {
      this.callbacks.onUiClick();
      this.callbacks.onNextNight();
    });
    this.bindClick('btn-settlement-title', () => {
      this.callbacks.onUiClick();
      this.callbacks.onReturnToTitle();
    });
  }

  private renderShopModal(save: SaveData): void {
    const bodyHtml =
      this.shopTab === 'codex'
        ? this.buildCodexHtml(save)
        : this.buildUpgradeGridHtml(save, this.shopTab);

    this.root.innerHTML = `
      <div class="px-backdrop" data-testid="overlay-shop">
        <section class="px-panel wide" role="dialog" aria-label="夜摊翻新铺">
          <header class="px-panel-header">
            <h2 class="px-panel-title">🏮 夜摊翻新铺</h2>
            <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
              <span class="px-tag gold" data-testid="shop-money">¥${save.money}</span>
              <span class="px-tag">口碑 ★${save.reputation}</span>
              <span class="px-tag hot">第 ${save.day} 夜</span>
            </div>
          </header>

          <div class="px-panel-body">
            <div class="px-tabs" role="tablist" aria-label="翻新铺分类">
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
                id="tab-codex"
                data-testid="tab-codex"
                role="tab"
                aria-selected="${this.shopTab === 'codex'}"
                class="px-tab ${this.shopTab === 'codex' ? 'active' : ''}"
              >
                📖 图鉴成就 (${save.achievements.length}/${ACHIEVEMENTS.length})
              </button>
            </div>

            ${bodyHtml}
          </div>

          <footer class="px-panel-footer">
            <button
              type="button"
              id="btn-shop-title"
              data-testid="btn-shop-title"
              class="px-btn secondary"
            >
              返回标题
            </button>
            <button
              type="button"
              id="btn-shop-start-night"
              data-testid="btn-shop-start-night"
              class="px-btn primary"
            >
              🔥 开始下一晚营业 · 第 ${save.day} 夜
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
    this.bindClick('tab-codex', () => {
      this.callbacks.onUiClick();
      this.shopTab = 'codex';
      this.forceRender();
    });

    this.bindClick('btn-shop-title', () => {
      this.callbacks.onUiClick();
      this.callbacks.onReturnToTitle();
    });
    this.bindClick('btn-shop-start-night', () => {
      this.callbacks.onUiClick();
      this.callbacks.onNextNight();
    });

    if (this.shopTab !== 'codex') {
      const items = UPGRADES.filter((u) => u.category === this.shopTab);
      for (const upg of items) {
        this.bindClick(`btn-buy-${upg.id}`, () => {
          const result = this.callbacks.onBuyUpgrade(upg.id);
          if (result.ok) {
            this.showToast(`🎉 已升级「${upg.name}」！摊位焕然一新！`);
            this.forceRender();
          } else {
            this.showToast(result.reason ?? '资金不足，多炸两锅再来吧！');
          }
        });
      }
    }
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

  private buildCodexHtml(save: SaveData): string {
    const unlockedSet = new Set(save.achievements);
    const achCards = ACHIEVEMENTS.map((ach) => {
      const unlocked = unlockedSet.has(ach.id);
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
            <span class="shop-card-lv">${active ? `+${bonusPct}% 已激活` : '待解锁菜单'}</span>
          </div>
          <p class="shop-card-desc">搭配：${escapeHtml(recipeText)}</p>
          <p class="shop-card-meta">老饕隐藏大单触发后享受 +${bonusPct}% 额外溢价</p>
        </article>
      `;
    }).join('');

    return `
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div>
          <div style="font-size:13px;font-weight:900;color:var(--zx-yellow);margin-bottom:8px;">
            🏆 深夜摊成就勋章 (${save.achievements.length} / ${ACHIEVEMENTS.length})
          </div>
          <div class="shop-grid">${achCards}</div>
        </div>
        <div>
          <div style="font-size:13px;font-weight:900;color:var(--zx-yellow);margin-bottom:8px;">
            ⭐ 深夜隐藏套餐图鉴
          </div>
          <div class="shop-grid">${comboCards}</div>
        </div>
      </div>
    `;
  }

  private renderSettingsModal(save: SaveData): void {
    const bgmLabel = this.callbacks.getCustomBgmLabel();
    const isHard = save.difficulty === 'hard';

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

            <div class="setting-row" style="flex-wrap:wrap;">
              <span>营业难度</span>
              <div style="display:flex;gap:6px;">
                <button
                  type="button"
                  id="btn-diff-normal"
                  data-testid="btn-diff-normal"
                  class="px-btn sm ${!isHard ? 'primary' : 'secondary'}"
                >
                  标准模式
                </button>
                <button
                  type="button"
                  id="btn-diff-hard"
                  data-testid="btn-diff-hard"
                  class="px-btn sm ${isHard ? 'primary' : 'secondary'}"
                >
                  地狱宵夜街
                </button>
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
                  清空所有资金、升级与成就并回到第 1 夜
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
            <span style="font-size:11px;color:var(--text-muted);">所有设置自动保存在本地浏览器</span>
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
    this.bindClick('btn-diff-normal', () => {
      this.callbacks.onUiClick();
      this.callbacks.onSetDifficulty('normal');
      this.showToast('🌙 已切换至「标准模式」');
      this.forceRender();
    });
    this.bindClick('btn-diff-hard', () => {
      this.callbacks.onUiClick();
      this.callbacks.onSetDifficulty('hard');
      this.showToast('🔥 已切换至「地狱宵夜街」模式！');
      this.forceRender();
    });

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
