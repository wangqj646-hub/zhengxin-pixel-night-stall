import './styles/main.css';
import { SoundEngine } from './audio/soundEngine';
import { GameEngine } from './engine/gameEngine';
import { loadSave } from './engine/saveSystem';
import { hitTest, type StallLayout } from './render/layout';
import { PixelRenderer } from './render/renderer';
import type {
  BuildSummary,
  DifficultyMode,
  GameMode,
  HeatLevel,
  HitboxAction,
  HudSnapshot,
  LayoutOrientation,
  MetaData,
  MetaTalentId,
  NightContractId,
  PriceBoostId,
  RandomEventId,
  RogueCardId,
  RunOverSummary,
  SaveData,
  ShiftSummary,
  SimSpeed,
  SpectacleKind,
  StarterId,
  TacticalItemId,
  UpgradeId,
} from './types/game';
import { type MetaTab, UIOverlays } from './ui/overlays';

interface ZhengxinAudioBridge {
  setCustomBgmUrl: (url: string) => Promise<boolean>;
  clearCustomBgm: () => void;
  setMuted: (muted: boolean) => void;
  isMuted: () => boolean;
  getCustomBgmLabel: () => string;
}

interface GameDebugBridge {
  getSnapshot: () => HudSnapshot;
  getSaveData: () => SaveData;
  getLayout: () => StallLayout | null;
  clickHitbox: (id: string) => boolean;
  startStoryDay: (day?: number) => void;
  startEndless: () => void;
  openShop: () => void;
  forceTriggerEvent: (id: RandomEventId) => void;
  forceFinishShift: () => ShiftSummary;
  addMoney: (amount: number) => void;
  buyUpgrade: (id: UpgradeId) => { ok: boolean; reason?: string };

  // v2 Rogue-like, Boss & Meta Debug Hooks
  startNewRun: (opts?: {
    starterId?: StarterId;
    heat?: HeatLevel;
    mode?: GameMode;
    startDay?: number;
  }) => void;
  continueActiveRun: () => void;
  proceedFromSettlement: () => void;
  continueIntoEndless: () => void;
  cashOutRun: () => RunOverSummary;
  pickDraftCard: (cardId: RogueCardId, replaceCardId?: RogueCardId) => boolean;
  rerollDraft: () => { ok: boolean; reason?: string };
  skipDraft: () => void;
  proceedFromShop: () => void;
  selectContractAndStartNight: (contractId: NightContractId) => boolean;
  openMeta: (tab?: MetaTab) => void;
  openBuild: () => void;
  addStarEmblems: (amount: number) => void;
  selectStarter: (starterId: StarterId) => boolean;
  unlockStarter: (starterId: StarterId) => { ok: boolean; reason?: string };
  buyMetaTalent: (talentId: MetaTalentId) => { ok: boolean; reason?: string };
  setHeat: (heat: HeatLevel) => void;
  flickRascal: (index?: number) => boolean;
  forceTriggerRascal: () => void;
  forceJumpToNight: (day: number, contractId?: NightContractId) => void;
  forceOpenDraft: () => void;
  forceOpenContract: (nextDay?: number) => void;
  forceClearBoss: () => void;
  forceFailRun: () => RunOverSummary;
  getBuildSummary: () => BuildSummary;
  getMetaData: () => MetaData;
  getRunOverSummary: () => RunOverSummary | null;

  // v3 Rogue Grand Market, Simplified Controls, Pigeon Squad & Golden Time Ultimate Hooks
  giveCard: (cardId: RogueCardId, level?: number) => void;
  setUltFull: () => void;
  activateUltimate: () => boolean;
  buyShopCard: (
    index: number,
    replaceCardId?: RogueCardId,
  ) => {
    ok: boolean;
    cardId?: RogueCardId;
    newLevel?: number;
    reason?: string;
  };
  buyTactical: (id: TacticalItemId) => { ok: boolean; reason?: string };
  buyPriceBoost: (id: PriceBoostId) => { ok: boolean; newLevel?: number; reason?: string };
  rerollShop: () => { ok: boolean; reason?: string };
  smartSpace: () => boolean;
  smartPrep: () => boolean;
  recruitPigeon: () => void;

  // v4/v5 6-Slot Deck, Bullet-Time, Boss Phase-2, Takeout Overflow, Wave-Queue, Spectacles & Frenzy Hooks
  getUsedCardSlots: () => number;
  canAcquireCard: (cardId: RogueCardId) => boolean;
  sellCard: (cardId: RogueCardId) => { ok: boolean; refund?: number; reason?: string };
  forceBulletTime: (title?: string, sub?: string) => void;
  forceBossPhase2: () => void;
  fillPlatingOverflow: () => void;
  closeShift: () => ShiftSummary | null;
  toggleSimSpeed: () => SimSpeed;
  getActiveSpectacleKind: () => SpectacleKind;
  triggerSpectacle: (kind?: SpectacleKind) => boolean;
  setFrenzyFull: () => void;
  finishWaveToClose: () => void;
  forceBossSeal: () => RogueCardId | null;
  setMoney: (amount: number) => void;
  setShiftEarnings: (amount: number) => void;
}

declare global {
  interface Window {
    __ZHENGXIN_AUDIO__?: ZhengxinAudioBridge;
    __GAME_DEBUG__?: GameDebugBridge;
  }
}

function bootstrap(): void {
  const stageWrap = document.getElementById('stage-wrap');
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiLayer = document.getElementById('ui-layer');

  if (!stageWrap || !canvas || !uiLayer) {
    throw new Error('Missing required DOM elements (#stage-wrap, #game-canvas, #ui-layer)');
  }

  const initialSave = loadSave();
  const engine = new GameEngine(initialSave);
  const renderer = new PixelRenderer(canvas);
  const sound = new SoundEngine();

  sound.setMuted(initialSave.muted);
  if (initialSave.customBgmUrl) {
    void sound.setCustomBgmUrl(initialSave.customBgmUrl).catch(() => false);
  }

  let resumeOnSettingsClose = false;
  let resumeOnBuildClose = false;

  const flushEffectsAndAudio = (): void => {
    const effects = engine.drainVisualEffects();
    if (effects.length > 0) {
      renderer.pushEffects(effects);
    }
    const cues = engine.drainAudioCues();
    for (const cue of cues) {
      sound.playCue(cue);
    }
  };

  const syncNow = (renderFrame = false): void => {
    flushEffectsAndAudio();
    const snapshot = engine.getSnapshot();
    if (renderFrame) {
      renderer.render(snapshot, 0);
    }
    overlays.sync(
      snapshot,
      engine.getSaveData(),
      engine.getLastSummary(),
      engine.getRunOverSummary(),
    );
  };

  const openSettingsModal = (): void => {
    const snap = engine.getSnapshot();
    if (snap.phase === 'playing') {
      resumeOnSettingsClose = true;
      engine.setPaused(true);
    } else if (!overlays.isBuildOpen()) {
      resumeOnSettingsClose = false;
    }
    overlays.openSettings();
    syncNow();
  };

  const closeSettingsModal = (): void => {
    if (!overlays.isSettingsOpen()) return;
    overlays.closeSettings(true);
    syncNow();
  };

  const openBuildModal = (): void => {
    const snap = engine.getSnapshot();
    if (snap.phase === 'playing') {
      resumeOnBuildClose = true;
      engine.setPaused(true);
    } else if (!overlays.isSettingsOpen()) {
      resumeOnBuildClose = false;
    }
    overlays.openBuild();
    syncNow();
  };

  const closeBuildModal = (): void => {
    if (!overlays.isBuildOpen()) return;
    overlays.closeBuild(true);
    syncNow();
  };

  const openMetaModal = (tab?: MetaTab): void => {
    overlays.openMeta(tab);
    syncNow();
  };

  const toggleMute = (showFeedback = false): void => {
    sound.unlock();
    const nextMuted = !sound.isMuted();
    sound.setMuted(nextMuted);
    engine.setMuted(nextMuted);
    if (!nextMuted) {
      sound.playCue({ type: 'ui_click' });
    }
    if (showFeedback) {
      overlays.showToast(nextMuted ? '🔇 已静音' : '🔊 音效已开启');
    }
    syncNow();
  };

  const overlays = new UIOverlays(uiLayer, {
    onStartNewRun: (opts) => {
      sound.unlock();
      resumeOnSettingsClose = false;
      resumeOnBuildClose = false;
      overlays.closeAllModals(false);
      engine.startNewRun(opts);
      syncNow(true);
    },
    onContinueActiveRun: () => {
      sound.unlock();
      resumeOnSettingsClose = false;
      resumeOnBuildClose = false;
      overlays.closeAllModals(false);
      engine.continueActiveRun();
      syncNow(true);
    },
    hasActiveRun: () => engine.hasActiveRun(),
    onResume: () => {
      sound.unlock();
      resumeOnSettingsClose = false;
      resumeOnBuildClose = false;
      overlays.closeAllModals(false);
      engine.setPaused(false);
      syncNow(true);
    },
    onReturnToTitle: () => {
      sound.unlock();
      resumeOnSettingsClose = false;
      resumeOnBuildClose = false;
      overlays.closeAllModals(false);
      engine.returnToTitle();
      syncNow(true);
    },
    onOpenShop: () => {
      sound.unlock();
      resumeOnSettingsClose = false;
      resumeOnBuildClose = false;
      overlays.closeAllModals(false);
      engine.openShop();
      syncNow(true);
    },
    onProceedFromSettlement: () => {
      sound.unlock();
      resumeOnSettingsClose = false;
      resumeOnBuildClose = false;
      engine.proceedFromSettlement();
      syncNow(true);
    },
    onContinueIntoEndless: () => {
      sound.unlock();
      resumeOnSettingsClose = false;
      resumeOnBuildClose = false;
      overlays.closeAllModals(false);
      engine.continueIntoEndless();
      syncNow(true);
    },
    onCashOutRun: () => {
      sound.unlock();
      resumeOnSettingsClose = false;
      resumeOnBuildClose = false;
      overlays.closeAllModals(false);
      engine.cashOutRun();
      syncNow(true);
    },
    onPickDraftCard: (cardId: RogueCardId, replaceCardId?: RogueCardId) => {
      sound.unlock();
      const ok = engine.pickDraftCard(cardId, replaceCardId);
      syncNow(true);
      return ok;
    },
    onRerollDraft: () => {
      sound.unlock();
      const res = engine.rerollDraft();
      syncNow();
      return res;
    },
    onSkipDraft: () => {
      sound.unlock();
      engine.skipDraft();
      syncNow(true);
    },
    onBuyShopCard: (index: number, replaceCardId?: RogueCardId) => {
      sound.unlock();
      const result = engine.buyShopCard(index, replaceCardId);
      syncNow();
      return result;
    },
    onSellCard: (cardId: RogueCardId) => {
      sound.unlock();
      const result = engine.sellCard(cardId);
      syncNow(true);
      return result;
    },
    onRerollShopMarket: () => {
      sound.unlock();
      const result = engine.rerollShopMarket();
      syncNow();
      return result;
    },
    onBuyTacticalItem: (id: TacticalItemId) => {
      sound.unlock();
      const result = engine.buyTacticalItem(id);
      syncNow();
      return result;
    },
    onBuyPriceBoost: (id: PriceBoostId) => {
      sound.unlock();
      const result = engine.buyPriceBoost(id);
      syncNow();
      return result;
    },
    getPriceBoostCost: (id: PriceBoostId) => engine.getPriceBoostCost(id),
    onBuyUpgrade: (id: UpgradeId) => {
      sound.unlock();
      const result = engine.buyUpgrade(id);
      syncNow();
      return result;
    },
    getUpgradeCost: (id: UpgradeId) => engine.getUpgradeCost(id),
    onProceedFromShop: () => {
      sound.unlock();
      engine.proceedFromShop();
      syncNow(true);
    },
    onSelectContractAndStartNight: (contractId: NightContractId) => {
      sound.unlock();
      resumeOnSettingsClose = false;
      resumeOnBuildClose = false;
      overlays.closeAllModals(false);
      const ok = engine.selectContractAndStartNight(contractId);
      syncNow(true);
      return ok;
    },
    onSelectStarter: (starterId: StarterId) => {
      sound.unlock();
      const ok = engine.selectStarter(starterId);
      syncNow();
      return ok;
    },
    onUnlockStarter: (starterId: StarterId) => {
      sound.unlock();
      const res = engine.unlockStarter(starterId);
      syncNow();
      return res;
    },
    onBuyMetaTalent: (talentId: MetaTalentId) => {
      sound.unlock();
      const res = engine.buyMetaTalent(talentId);
      syncNow();
      return res;
    },
    onSetHeat: (heat: HeatLevel) => {
      sound.unlock();
      engine.setHeat(heat);
      syncNow();
    },
    getBuildSummary: () => engine.getBuildSummary(),
    onToggleMute: () => {
      toggleMute(false);
    },
    onSetAutoUltimate: (enabled) => {
      engine.setAutoUltimate(enabled);
      syncNow();
    },
    onSetDifficulty: (difficulty: DifficultyMode) => {
      sound.unlock();
      engine.setDifficulty(difficulty);
      syncNow();
    },
    onApplyCustomBgmUrl: async (url: string) => {
      sound.unlock();
      const ok = await sound.setCustomBgmUrl(url);
      if (ok) {
        engine.setCustomBgmUrl(url);
      }
      syncNow();
      return ok;
    },
    onApplyCustomBgmFile: async (file: File) => {
      sound.unlock();
      const ok = await sound.setCustomBgmFile(file);
      syncNow();
      return ok;
    },
    onResetCustomBgm: () => {
      sound.unlock();
      sound.clearCustomBgm();
      engine.setCustomBgmUrl('');
      syncNow();
    },
    getCustomBgmLabel: () => sound.getCustomBgmLabel(),
    onResetSave: () => {
      sound.unlock();
      resumeOnSettingsClose = false;
      resumeOnBuildClose = false;
      overlays.closeAllModals(false);
      engine.resetAllProgress();
      sound.setMuted(false);
      sound.clearCustomBgm();
      syncNow(true);
    },
    onUiClick: () => {
      sound.unlock();
      sound.playCue({ type: 'ui_click' });
    },
    onCloseSettings: () => {
      if (resumeOnSettingsClose) {
        resumeOnSettingsClose = false;
        engine.setPaused(false);
      }
      syncNow(true);
    },
    onCloseBuild: () => {
      if (resumeOnBuildClose) {
        resumeOnBuildClose = false;
        engine.setPaused(false);
      }
      syncNow(true);
    },
    onCloseMeta: () => {
      syncNow(true);
    },
  });

  // True DPR HD Canvas sizing for dual orientations (640x360 landscape / 360x640 portrait)
  const computeOrientation = (): LayoutOrientation =>
    window.innerWidth < window.innerHeight ? 'portrait' : 'landscape';

  const resizeCanvas = (): void => {
    const orientation = computeOrientation();
    renderer.setOrientation(orientation);
    const { width: lw, height: lh } = renderer.getLogicalSize();
    const wrapRect = stageWrap.getBoundingClientRect();
    const vw = Math.max(1, wrapRect.width || window.innerWidth);
    const vh = Math.max(1, wrapRect.height || window.innerHeight);
    const scale = Math.min(vw / lw, vh / lh);
    const cssW = Math.max(1, Math.floor(lw * scale));
    const cssH = Math.max(1, Math.floor(lh * scale));
    const dpr = Math.min(window.devicePixelRatio || 1, 3);

    renderer.setDisplaySize(cssW, cssH, dpr);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    renderer.render(engine.getSnapshot(), 0);
  };

  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', resizeCanvas);

  // Unlock Web Audio & iOS playback session across all reliable mobile/desktop gesture events
  // (iOS Safari & mobile Chrome require touchend / pointerup / click / keydown; pointerdown alone is often ignored)
  const unlockOnGesture = (): void => {
    sound.unlock();
  };
  const unlockEvents = ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'click', 'keydown'] as const;
  for (const evt of unlockEvents) {
    window.addEventListener(evt, unlockOnGesture, { capture: true, passive: true });
  }

  const handleVisibilityChange = (): void => {
    sound.handleVisibilityChange(document.hidden);
  };
  const handlePageShow = (): void => {
    sound.handleVisibilityChange(false);
  };
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('pageshow', handlePageShow);

  // Always map CSS pointer coordinates cleanly back into logical pixel coordinates (lw x lh)
  const toLogicalCoords = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const { width: lw, height: lh } = renderer.getLogicalSize();
    return {
      x: ((clientX - rect.left) / rect.width) * lw,
      y: ((clientY - rect.top) / rect.height) * lh,
    };
  };

  const dispatchHitboxAction = (action: HitboxAction): boolean => {
    sound.unlock();
    switch (action.type) {
      case 'toggle_mute':
        toggleMute(true);
        return true;
      case 'toggle_pause':
        engine.togglePause();
        syncNow(true);
        return true;
      case 'open_settings':
        sound.playCue({ type: 'ui_click' });
        openSettingsModal();
        return true;
      case 'open_build':
        sound.playCue({ type: 'ui_click' });
        openBuildModal();
        return true;
      case 'activate_ult':
        if (engine.getSnapshot().autoUltimate) {
          overlays.showToast('大招已托管，满能量自动释放。可在设置切换为手动。');
          return true;
        }
        break;
      case 'close_shift': {
        const summary = engine.closeShift();
        syncNow(true);
        return Boolean(summary);
      }
      case 'toggle_speed': {
        engine.toggleSimSpeed();
        syncNow(true);
        return true;
      }
    }
    const handled = engine.handleAction(action);
    flushEffectsAndAudio();
    return handled;
  };

  canvas.addEventListener('pointerdown', (e: PointerEvent) => {
    sound.unlock();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (overlays.hasBlockingModal()) return;
    if (engine.getSnapshot().phase !== 'playing') return;

    const pt = toLogicalCoords(e.clientX, e.clientY);
    const layout = renderer.getLastLayout();
    if (!pt || !layout) return;

    const hit = hitTest(layout, pt.x, pt.y);
    if (hit) {
      dispatchHitboxAction(hit.action);
    }
  });

  canvas.addEventListener('pointermove', (e: PointerEvent) => {
    if (overlays.hasBlockingModal() || engine.getSnapshot().phase !== 'playing') {
      renderer.setHoverHitboxId(null);
      return;
    }
    const pt = toLogicalCoords(e.clientX, e.clientY);
    const layout = renderer.getLastLayout();
    if (!pt || !layout) {
      renderer.setHoverHitboxId(null);
      return;
    }
    const hit = hitTest(layout, pt.x, pt.y);
    renderer.setHoverHitboxId(hit ? hit.id : null);
  });

  canvas.addEventListener('pointerleave', () => {
    renderer.setHoverHitboxId(null);
  });

  canvas.addEventListener('contextmenu', (e: MouseEvent) => {
    e.preventDefault();
    if (overlays.hasBlockingModal() || engine.getSnapshot().phase !== 'playing') return;
    const pt = toLogicalCoords(e.clientX, e.clientY);
    const layout = renderer.getLastLayout();
    if (!pt || !layout) return;

    const hit = hitTest(layout, pt.x, pt.y);
    if (!hit) return;

    if (hit.action.type === 'select_plated') {
      dispatchHitboxAction({ type: 'trash_plated', index: hit.action.index });
    } else if (hit.action.type === 'trash_plated') {
      dispatchHitboxAction(hit.action);
    }
  });

  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const target = e.target as HTMLElement | null;
    const isTypingField =
      target !== null &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable);

    if (isTypingField) {
      if (e.key === 'Escape' && overlays.isSettingsOpen()) {
        e.preventDefault();
        closeSettingsModal();
      }
      return;
    }

    sound.unlock();
    const code = e.code;

    if (code === 'KeyM') {
      e.preventDefault();
      toggleMute(true);
      return;
    }

    if (code === 'Tab' || code === 'KeyI') {
      const phase = engine.getSnapshot().phase;
      if (overlays.isBuildOpen()) {
        e.preventDefault();
        sound.playCue({ type: 'ui_click' });
        closeBuildModal();
        return;
      }
      if (
        !overlays.isSettingsOpen() &&
        !overlays.isMetaOpen() &&
        (phase === 'playing' ||
          phase === 'paused' ||
          phase === 'draft' ||
          phase === 'shop' ||
          phase === 'contract')
      ) {
        e.preventDefault();
        sound.playCue({ type: 'ui_click' });
        openBuildModal();
        return;
      }
    }

    if (code === 'Escape' || code === 'KeyP') {
      if (overlays.isSettingsOpen()) {
        e.preventDefault();
        sound.playCue({ type: 'ui_click' });
        closeSettingsModal();
        return;
      }
      if (overlays.isBuildOpen()) {
        e.preventDefault();
        sound.playCue({ type: 'ui_click' });
        closeBuildModal();
        return;
      }
      if (overlays.isMetaOpen() && code === 'Escape') {
        e.preventDefault();
        sound.playCue({ type: 'ui_click' });
        overlays.closeMeta(true);
        return;
      }
      const phase = engine.getSnapshot().phase;
      if (phase === 'playing' || phase === 'paused') {
        e.preventDefault();
        dispatchHitboxAction({ type: 'toggle_pause' });
      }
      return;
    }

    if (overlays.hasBlockingModal()) return;

    const snapshot = engine.getSnapshot();
    if (snapshot.phase !== 'playing') return;

    switch (code) {
      case 'KeyQ':
        dispatchHitboxAction({ type: 'smart_prep' });
        break;
      case 'KeyW':
        dispatchHitboxAction({ type: 'prep_fried', food: 'drumstick' });
        break;
      case 'KeyE':
        dispatchHitboxAction({ type: 'prep_fried', food: 'nuggets' });
        break;
      case 'KeyF':
        dispatchHitboxAction({ type: 'refill_flour' });
        break;
      case 'KeyA':
        dispatchHitboxAction({ type: 'pull_fryer', index: 0 });
        break;
      case 'KeyS':
        dispatchHitboxAction({ type: 'pull_fryer', index: 1 });
        break;
      case 'KeyD':
        dispatchHitboxAction({ type: 'pull_fryer', index: 2 });
        break;
      case 'KeyJ':
        dispatchHitboxAction({ type: 'season', seasoning: 'salt_pepper' });
        break;
      case 'KeyK':
        dispatchHitboxAction({ type: 'season', seasoning: 'cumin' });
        break;
      case 'KeyL':
        dispatchHitboxAction({ type: 'season', seasoning: 'devil_chili' });
        break;
      case 'KeyU':
        dispatchHitboxAction({ type: 'season', seasoning: 'plum_powder' });
        break;
      case 'KeyB':
        dispatchHitboxAction({ type: 'make_burger' });
        break;
      case 'KeyR':
        dispatchHitboxAction({ type: 'grab_sausage' });
        break;
      case 'KeyT':
        dispatchHitboxAction({ type: 'pour_drink', kind: 'plum_juice' });
        break;
      case 'KeyY':
        dispatchHitboxAction({ type: 'pour_drink', kind: 'lemon_tea' });
        break;
      case 'KeyX':
        dispatchHitboxAction({ type: 'activate_ult' });
        break;
      case 'KeyZ':
        dispatchHitboxAction({ type: 'toggle_speed' });
        break;
      case 'Enter':
      case 'NumpadEnter':
        if (snapshot.shiftReadyToClose) {
          e.preventDefault();
          dispatchHitboxAction({ type: 'close_shift' });
        }
        break;
      case 'Digit1':
        dispatchHitboxAction({ type: 'serve_customer', slotIndex: 0 });
        break;
      case 'Digit2':
        dispatchHitboxAction({ type: 'serve_customer', slotIndex: 1 });
        break;
      case 'Digit3':
        dispatchHitboxAction({ type: 'serve_customer', slotIndex: 2 });
        break;
      case 'Space':
        e.preventDefault();
        dispatchHitboxAction({ type: 'smart_space' });
        break;
    }
  });

  // Expose debug & audio helpers on window for E2E verification and custom BGM integration
  window.__ZHENGXIN_AUDIO__ = {
    setCustomBgmUrl: async (url: string) => {
      sound.unlock();
      const ok = await sound.setCustomBgmUrl(url);
      if (ok) {
        engine.setCustomBgmUrl(url);
      }
      syncNow();
      return ok;
    },
    clearCustomBgm: () => {
      sound.clearCustomBgm();
      engine.setCustomBgmUrl('');
      syncNow();
    },
    setMuted: (muted: boolean) => {
      sound.setMuted(muted);
      engine.setMuted(muted);
      syncNow();
    },
    isMuted: () => sound.isMuted(),
    getCustomBgmLabel: () => sound.getCustomBgmLabel(),
  };

  window.__GAME_DEBUG__ = {
    getSnapshot: () => engine.getSnapshot(),
    getSaveData: () => engine.getSaveData(),
    getLayout: () => renderer.getLastLayout(),
    clickHitbox: (id: string) => {
      const layout: StallLayout | null = renderer.getLastLayout();
      if (!layout) return false;
      const hit = layout.hitboxes.find((h) => h.id === id);
      if (!hit) return false;
      const handled = dispatchHitboxAction(hit.action);
      syncNow(true);
      return handled;
    },
    startStoryDay: (day?: number) => {
      resumeOnSettingsClose = false;
      resumeOnBuildClose = false;
      overlays.closeAllModals(false);
      engine.startShift({ day, mode: 'story' });
      syncNow(true);
    },
    startEndless: () => {
      resumeOnSettingsClose = false;
      resumeOnBuildClose = false;
      overlays.closeAllModals(false);
      engine.startShift({ day: 1, mode: 'endless' });
      syncNow(true);
    },
    openShop: () => {
      resumeOnSettingsClose = false;
      resumeOnBuildClose = false;
      overlays.closeAllModals(false);
      engine.openShop();
      syncNow(true);
    },
    forceTriggerEvent: (id: RandomEventId) => {
      engine.forceTriggerEvent(id);
      syncNow(true);
    },
    forceFinishShift: () => {
      const summary = engine.forceFinishShift();
      syncNow(true);
      return summary;
    },
    addMoney: (amount: number) => {
      engine.addDebugMoney(amount);
      syncNow();
    },
    buyUpgrade: (id: UpgradeId) => {
      const result = engine.buyUpgrade(id);
      syncNow(true);
      return result;
    },

    // v2 Rogue-like, Boss & Meta Debug Hooks
    startNewRun: (opts) => {
      resumeOnSettingsClose = false;
      resumeOnBuildClose = false;
      overlays.closeAllModals(false);
      engine.startNewRun(opts);
      syncNow(true);
    },
    continueActiveRun: () => {
      resumeOnSettingsClose = false;
      resumeOnBuildClose = false;
      overlays.closeAllModals(false);
      engine.continueActiveRun();
      syncNow(true);
    },
    proceedFromSettlement: () => {
      engine.proceedFromSettlement();
      syncNow(true);
    },
    continueIntoEndless: () => {
      overlays.closeAllModals(false);
      engine.continueIntoEndless();
      syncNow(true);
    },
    cashOutRun: () => {
      overlays.closeAllModals(false);
      const summary = engine.cashOutRun();
      syncNow(true);
      return summary;
    },
    pickDraftCard: (cardId: RogueCardId, replaceCardId?: RogueCardId) => {
      const ok = engine.pickDraftCard(cardId, replaceCardId);
      syncNow(true);
      return ok;
    },
    rerollDraft: () => {
      const res = engine.rerollDraft();
      syncNow(true);
      return res;
    },
    skipDraft: () => {
      engine.skipDraft();
      syncNow(true);
    },
    proceedFromShop: () => {
      engine.proceedFromShop();
      syncNow(true);
    },
    selectContractAndStartNight: (contractId: NightContractId) => {
      overlays.closeAllModals(false);
      const ok = engine.selectContractAndStartNight(contractId);
      syncNow(true);
      return ok;
    },
    openMeta: (tab?: MetaTab) => {
      openMetaModal(tab);
    },
    openBuild: () => {
      openBuildModal();
    },
    addStarEmblems: (amount: number) => {
      engine.addStarEmblems(amount);
      syncNow();
    },
    selectStarter: (starterId: StarterId) => {
      const ok = engine.selectStarter(starterId);
      syncNow();
      return ok;
    },
    unlockStarter: (starterId: StarterId) => {
      const res = engine.unlockStarter(starterId);
      syncNow();
      return res;
    },
    buyMetaTalent: (talentId: MetaTalentId) => {
      const res = engine.buyMetaTalent(talentId);
      syncNow();
      return res;
    },
    setHeat: (heat: HeatLevel) => {
      engine.setHeat(heat);
      syncNow();
    },
    flickRascal: (index?: number) => {
      const ok = engine.flickRascal(index);
      syncNow(true);
      return ok;
    },
    forceTriggerRascal: () => {
      engine.forceTriggerRascal();
      syncNow(true);
    },
    forceJumpToNight: (day: number, contractId?: NightContractId) => {
      resumeOnSettingsClose = false;
      resumeOnBuildClose = false;
      overlays.closeAllModals(false);
      engine.forceJumpToNight(day, contractId);
      syncNow(true);
    },
    forceOpenDraft: () => {
      overlays.closeAllModals(false);
      engine.forceOpenDraft();
      syncNow(true);
    },
    forceOpenContract: (nextDay?: number) => {
      overlays.closeAllModals(false);
      engine.forceOpenContract(nextDay);
      syncNow(true);
    },
    forceClearBoss: () => {
      engine.forceClearBoss();
      syncNow(true);
    },
    forceFailRun: () => {
      overlays.closeAllModals(false);
      const summary = engine.forceFailRun();
      syncNow(true);
      return summary;
    },
    getBuildSummary: () => engine.getBuildSummary(),
    getMetaData: () => engine.getMetaData(),
    getRunOverSummary: () => engine.getRunOverSummary(),

    // v3 Rogue Grand Market, Simplified Controls, Pigeon Squad & Golden Time Ultimate Hooks
    giveCard: (cardId: RogueCardId, level?: number) => {
      engine.giveDebugCard(cardId, level);
      syncNow(true);
    },
    setUltFull: () => {
      engine.setDebugUltFull();
      syncNow(true);
    },
    activateUltimate: () => {
      const ok = engine.activateUltimate();
      syncNow(true);
      return ok;
    },
    buyShopCard: (index: number, replaceCardId?: RogueCardId) => {
      const res = engine.buyShopCard(index, replaceCardId);
      syncNow(true);
      return res;
    },
    buyTactical: (id: TacticalItemId) => {
      const res = engine.buyTacticalItem(id);
      syncNow(true);
      return res;
    },
    buyPriceBoost: (id: PriceBoostId) => {
      const res = engine.buyPriceBoost(id);
      syncNow(true);
      return res;
    },
    rerollShop: () => {
      const res = engine.rerollShopMarket();
      syncNow(true);
      return res;
    },
    smartSpace: () => {
      const ok = engine.smartSpaceAction();
      syncNow(true);
      return ok;
    },
    smartPrep: () => {
      const ok = engine.smartPrepFried();
      syncNow(true);
      return ok;
    },
    recruitPigeon: () => {
      engine.forceRecruitPigeon();
      syncNow(true);
    },

    // v4/v5 6-Slot Deck, Bullet-Time, Boss Phase-2, Takeout Overflow, Wave-Queue, Spectacles & Frenzy Hooks
    getUsedCardSlots: () => engine.getUsedCardSlots(),
    canAcquireCard: (cardId: RogueCardId) => engine.canAcquireCard(cardId),
    sellCard: (cardId: RogueCardId) => {
      const res = engine.sellCard(cardId);
      syncNow(true);
      return res;
    },
    forceBulletTime: (title?: string, sub?: string) => {
      engine.forceTriggerBulletTime(title, sub);
      syncNow(true);
    },
    forceBossPhase2: () => {
      engine.forceTriggerBossPhase2();
      syncNow(true);
    },
    fillPlatingOverflow: () => {
      engine.forceFillPlatingOverflow();
      syncNow(true);
    },
    closeShift: () => {
      const r = engine.closeShift();
      syncNow(true);
      return r;
    },
    toggleSimSpeed: () => {
      const s = engine.toggleSimSpeed();
      syncNow(true);
      return s;
    },
    getActiveSpectacleKind: () => engine.getActiveSpectacleKind(),
    triggerSpectacle: (kind?: SpectacleKind) => {
      const ok = engine.forceTriggerSpectacle(kind);
      syncNow(true);
      return ok;
    },
    setFrenzyFull: () => {
      engine.setDebugFrenzyFull();
      syncNow(true);
    },
    finishWaveToClose: () => {
      engine.forceFinishWaveToClose();
      syncNow(true);
    },
    forceBossSeal: () => {
      const sealed = engine.forceBossSeal();
      syncNow(true);
      return sealed;
    },
    setMoney: (amount: number) => {
      engine.setDebugMoney(amount);
      syncNow(true);
    },
    setShiftEarnings: (amount: number) => {
      engine.setDebugShiftEarnings(amount);
      syncNow(true);
    },
  };

  // Main animation loop
  let lastTime = performance.now();
  let rafId = 0;

  const frame = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;

    engine.update(dt);
    flushEffectsAndAudio();

    const snapshot = engine.getSnapshot();
    const isPlaying = snapshot.phase === 'playing' && !overlays.hasBlockingModal();
    const isRush =
      snapshot.activeEvent?.id === 'delivery_rush' ||
      snapshot.activeEvent?.id === 'vlogger_spotlight' ||
      (isPlaying && !snapshot.shiftReadyToClose && snapshot.queueRemaining <= 4 && snapshot.queueTotal > 0);
    const isBossActive = isPlaying && Boolean(snapshot.boss && !snapshot.boss.defeated);

    sound.setBgmState({
      playing: isPlaying,
      fever: isPlaying && snapshot.feverTimer > 0,
      rush: isPlaying && isRush,
      boss: isBossActive,
      ultActive: isPlaying && snapshot.ultActiveTimer > 0,
      bulletTime: isPlaying && snapshot.bulletTime.active,
      spectacle: isPlaying && Boolean(snapshot.spectacle?.active),
      overclock: isPlaying && snapshot.overclockTimer > 0,
      rainIntensity: snapshot.rainIntensity,
      activeFryers: isPlaying ? engine.getActiveFryingCount() : 0,
    });

    renderer.render(snapshot, dt);
    overlays.sync(
      snapshot,
      engine.getSaveData(),
      engine.getLastSummary(),
      engine.getRunOverSummary(),
    );

    rafId = window.requestAnimationFrame(frame);
  };

  // Initial synchronous render & overlay mount
  syncNow(true);
  rafId = window.requestAnimationFrame(frame);

  window.addEventListener('beforeunload', () => {
    window.cancelAnimationFrame(rafId);
    for (const evt of unlockEvents) {
      window.removeEventListener(evt, unlockOnGesture, true);
    }
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('pageshow', handlePageShow);
    overlays.dispose();
    sound.dispose();
  });
}

bootstrap();
