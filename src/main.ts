import './styles/main.css';
import { SoundEngine } from './audio/soundEngine';
import { GameEngine } from './engine/gameEngine';
import { loadSave } from './engine/saveSystem';
import { hitTest, type StallLayout } from './render/layout';
import { PixelRenderer } from './render/renderer';
import type {
  DifficultyMode,
  HitboxAction,
  HudSnapshot,
  LayoutOrientation,
  RandomEventId,
  SaveData,
  ShiftSummary,
  UpgradeId,
} from './types/game';
import { UIOverlays } from './ui/overlays';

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
  let activeRunMode: 'story' | 'endless' = 'story';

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
    overlays.sync(snapshot, engine.getSaveData(), engine.getLastSummary());
  };

  const openSettingsModal = (): void => {
    const snap = engine.getSnapshot();
    if (snap.phase === 'playing') {
      resumeOnSettingsClose = true;
      engine.setPaused(true);
    } else {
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
    onStartStory: () => {
      sound.unlock();
      resumeOnSettingsClose = false;
      activeRunMode = 'story';
      engine.startShift({ mode: 'story' });
      syncNow(true);
    },
    onStartEndless: () => {
      sound.unlock();
      resumeOnSettingsClose = false;
      activeRunMode = 'endless';
      engine.startShift({ day: 1, mode: 'endless' });
      syncNow(true);
    },
    onResume: () => {
      sound.unlock();
      engine.setPaused(false);
      syncNow(true);
    },
    onReturnToTitle: () => {
      sound.unlock();
      resumeOnSettingsClose = false;
      activeRunMode = 'story';
      engine.returnToTitle();
      syncNow(true);
    },
    onOpenShop: () => {
      sound.unlock();
      resumeOnSettingsClose = false;
      engine.openShop();
      syncNow(true);
    },
    onNextNight: () => {
      sound.unlock();
      resumeOnSettingsClose = false;
      const prevSummary = engine.getLastSummary();
      if (activeRunMode === 'endless' && prevSummary?.mode === 'endless') {
        engine.startShift({ mode: 'endless', day: prevSummary.day + 1 });
      } else {
        activeRunMode = 'story';
        engine.startShift({ mode: 'story' });
      }
      syncNow(true);
    },
    onBuyUpgrade: (id: UpgradeId) => {
      sound.unlock();
      const result = engine.buyUpgrade(id);
      syncNow();
      return result;
    },
    getUpgradeCost: (id: UpgradeId) => engine.getUpgradeCost(id),
    onToggleMute: () => {
      toggleMute(false);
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
  });

  // Responsive canvas sizing for dual orientations (640x360 landscape / 360x640 portrait)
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
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    renderer.render(engine.getSnapshot(), 0);
  };

  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', resizeCanvas);

  // Unlock Web Audio on any first gesture (including overlay clicks)
  const unlockOnce = (): void => {
    sound.unlock();
  };
  window.addEventListener('pointerdown', unlockOnce, { capture: true, passive: true });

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
      default: {
        const handled = engine.handleAction(action);
        flushEffectsAndAudio();
        return handled;
      }
    }
  };

  canvas.addEventListener('pointerdown', (e: PointerEvent) => {
    sound.unlock();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (overlays.isSettingsOpen()) return;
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
    if (overlays.isSettingsOpen() || engine.getSnapshot().phase !== 'playing') {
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
    if (overlays.isSettingsOpen() || engine.getSnapshot().phase !== 'playing') return;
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

  const handleSmartSpaceAction = (snapshot: HudSnapshot): void => {
    if (
      snapshot.pigeon.active &&
      (snapshot.pigeon.phase === 'swooping' || snapshot.pigeon.phase === 'stealing')
    ) {
      dispatchHitboxAction({ type: 'shoo_pigeon' });
      return;
    }

    const priority: Array<'perfect' | 'good' | 'overcooked' | 'burnt'> = [
      'perfect',
      'good',
      'overcooked',
      'burnt',
    ];
    for (const targetQuality of priority) {
      const slot = snapshot.fryers.find(
        (f) => f.unlocked && f.food !== null && f.quality === targetQuality,
      );
      if (slot) {
        dispatchHitboxAction({ type: 'pull_fryer', index: slot.id });
        return;
      }
    }
  };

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

    if (code === 'Escape' || code === 'KeyP') {
      if (overlays.isSettingsOpen()) {
        e.preventDefault();
        sound.playCue({ type: 'ui_click' });
        closeSettingsModal();
        return;
      }
      const phase = engine.getSnapshot().phase;
      if (phase === 'playing' || phase === 'paused') {
        e.preventDefault();
        dispatchHitboxAction({ type: 'toggle_pause' });
      }
      return;
    }

    if (overlays.isSettingsOpen()) return;

    const snapshot = engine.getSnapshot();
    if (snapshot.phase !== 'playing') return;

    switch (code) {
      case 'KeyQ':
        dispatchHitboxAction({ type: 'prep_fried', food: 'cutlet' });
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
        handleSmartSpaceAction(snapshot);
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
      activeRunMode = 'story';
      overlays.closeSettings(false);
      engine.startShift({ day, mode: 'story' });
      syncNow(true);
    },
    startEndless: () => {
      resumeOnSettingsClose = false;
      activeRunMode = 'endless';
      overlays.closeSettings(false);
      engine.startShift({ day: 1, mode: 'endless' });
      syncNow(true);
    },
    openShop: () => {
      resumeOnSettingsClose = false;
      overlays.closeSettings(false);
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
    const isPlaying = snapshot.phase === 'playing' && !overlays.isSettingsOpen();
    const isRush =
      snapshot.activeEvent?.id === 'delivery_rush' ||
      snapshot.activeEvent?.id === 'vlogger_spotlight' ||
      (isPlaying && snapshot.timeRemaining <= 20);

    sound.setBgmState({
      playing: isPlaying,
      fever: isPlaying && snapshot.feverTimer > 0,
      rush: isPlaying && isRush,
      rainIntensity: snapshot.rainIntensity,
      activeFryers: isPlaying ? engine.getActiveFryingCount() : 0,
    });

    renderer.render(snapshot, dt);
    overlays.sync(snapshot, engine.getSaveData(), engine.getLastSummary());

    rafId = window.requestAnimationFrame(frame);
  };

  // Initial synchronous render & overlay mount
  syncNow(true);
  rafId = window.requestAnimationFrame(frame);

  window.addEventListener('beforeunload', () => {
    window.cancelAnimationFrame(rafId);
    overlays.dispose();
    sound.dispose();
  });
}

bootstrap();
