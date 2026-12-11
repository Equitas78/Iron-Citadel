import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { LevelEditor } from './components/LevelEditor';
import { StatusModals } from './components/StatusModals';
import { TitleOverlay } from './components/TitleOverlay';
import { TouchControls, TouchHoldAction } from './components/TouchControls';
import { MusicMood, soundEngine } from './game/audio';
import { loadStoredLevels, saveStoredLevels } from './game/levels';
import {
  detectCurrentPhoneDevice,
  exitAppFullscreen,
  isCurrentlyFullscreen,
  requestAppFullscreen,
} from './game/mobileDetect';
import {
  computeEdgeTurnPixels,
  createMouseLookTracker,
  handleMouseLeaveViewport,
  processMouseMove2D,
  resetMouseLookTracker,
} from './game/mouseControl';
import { ThreeWorldRenderer } from './game/renderer3d';
import {
  createEmptyInput,
  createGameState,
  extractHudSnapshot,
  startReload,
  stepGame,
  switchWeapon,
} from './game/simulation';
import { GameState, HudSnapshot, LevelData, WeaponId } from './game/types';

function shouldAutostart(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('autostart') === '1';
}

const MUSIC_PREF_KEY = 'iron_citadel_music_enabled';

function loadMusicPref(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return true;
  try {
    const raw = window.localStorage.getItem(MUSIC_PREF_KEY);
    return raw === '0' ? false : true;
  } catch {
    return true;
  }
}

export default function App() {
  const [levels, setLevels] = useState<LevelData[]>(() => loadStoredLevels());
  const [editorIndex, setEditorIndex] = useState<number>(0);
  const [muted, setMuted] = useState<boolean>(false);
  const [musicEnabled, setMusicEnabled] = useState<boolean>(() => {
    const initial = loadMusicPref();
    soundEngine.setMusicEnabled(initial);
    return initial;
  });
  const [isPhone, setIsPhone] = useState<boolean>(() => detectCurrentPhoneDevice());
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => isCurrentlyFullscreen());

  const levelsRef = useRef<LevelData[]>(levels);
  levelsRef.current = levels;
  const isPhoneRef = useRef<boolean>(isPhone);
  isPhoneRef.current = isPhone;
  const sawTouchRef = useRef<boolean>(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const webglMountRef = useRef<HTMLDivElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<ThreeWorldRenderer | null>(null);

  const initialAutostart = shouldAutostart();
  const gameRef = useRef<GameState>(
    createGameState(levels[0], 0, {
      phase: initialAutostart ? 'playing' : 'title',
    })
  );

  const [hud, setHud] = useState<HudSnapshot>(() =>
    extractHudSnapshot(gameRef.current, levels.length)
  );

  // Unified input state held in ref so 60Hz loop never triggers React re-renders
  const keysRef = useRef<Set<string>>(new Set());
  const mouseDownRef = useRef<boolean>(false);
  const mouseDeltaXRef = useRef<number>(0);
  const mouseDeltaYRef = useRef<number>(0);
  const mouseTrackerRef = useRef(createMouseLookTracker());
  const wasPointerLockedRef = useRef<boolean>(false);
  const intentionalUnlockRef = useRef<boolean>(false);
  const touchHoldRef = useRef<Record<TouchHoldAction, boolean>>({
    forward: false,
    backward: false,
    strafeLeft: false,
    strafeRight: false,
    turnLeft: false,
    turnRight: false,
    fire: false,
  });
  const touchLookRef = useRef<{
    pointerId: number | null;
    lastX: number;
    lastY: number;
  }>({
    pointerId: null,
    lastX: 0,
    lastY: 0,
  });
  const pendingEdgesRef = useRef({
    fireJustPressed: false,
    reloadJustPressed: false,
    interactJustPressed: false,
    jumpJustPressed: false,
    weaponSwitch: null as WeaponId | null,
  });

  const clearInputs = useCallback(() => {
    keysRef.current.clear();
    mouseDownRef.current = false;
    mouseDeltaXRef.current = 0;
    mouseDeltaYRef.current = 0;
    resetMouseLookTracker(mouseTrackerRef.current);
    touchHoldRef.current = {
      forward: false,
      backward: false,
      strafeLeft: false,
      strafeRight: false,
      turnLeft: false,
      turnRight: false,
      fire: false,
    };
    touchLookRef.current = { pointerId: null, lastX: 0, lastY: 0 };
    pendingEdgesRef.current = {
      fireJustPressed: false,
      reloadJustPressed: false,
      interactJustPressed: false,
      jumpJustPressed: false,
      weaponSwitch: null,
    };
  }, []);

  const syncBodyState = useCallback((phase: GameState['phase']) => {
    const mapped =
      phase === 'level_clear'
        ? 'gameover'
        : phase === 'editor'
          ? 'editor'
          : phase;
    document.body.dataset.state = mapped;
  }, []);

  const syncHudImmediate = useCallback(() => {
    const snap = extractHudSnapshot(gameRef.current, levelsRef.current.length);
    syncBodyState(snap.phase);
    setHud(snap);
  }, [syncBodyState]);

  const blurActiveElement = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  };

  const requestPointerLockSafe = useCallback(() => {
    if (isPhoneRef.current) return;
    const viewport = viewportRef.current;
    if (!viewport?.requestPointerLock) return;
    if (document.pointerLockElement === viewport) return;
    try {
      const res = viewport.requestPointerLock() as unknown as Promise<void> | undefined;
      if (res && typeof res.catch === 'function') {
        res.catch(() => {});
      }
    } catch {
      // Sandboxed iframes may disallow Pointer Lock; hidden cursor + edge turning handles fallback
    }
  }, []);

  const exitPointerLockSafe = useCallback(() => {
    if (document.pointerLockElement && document.exitPointerLock) {
      intentionalUnlockRef.current = true;
      document.exitPointerLock();
    }
  }, []);

  const startLevel = useCallback(
    (
      index: number,
      carryOver?: {
        hp: number;
        weapons: GameState['player']['weapons'];
        activeWeapon: WeaponId;
        score: number;
      }
    ) => {
      const list = levelsRef.current;
      const safeIndex = Math.min(Math.max(0, index), list.length - 1);
      clearInputs();
      blurActiveElement();
      gameRef.current = createGameState(list[safeIndex], safeIndex, {
        phase: 'playing',
        carryPlayer: carryOver
          ? {
              hp: carryOver.hp,
              weapons: carryOver.weapons,
              activeWeapon: carryOver.activeWeapon,
            }
          : undefined,
        carryScore: carryOver?.score ?? 0,
      });
      syncHudImmediate();
      viewportRef.current?.focus();
      requestPointerLockSafe();
    },
    [clearInputs, requestPointerLockSafe, syncHudImmediate]
  );

  const handlePlayCampaign = useCallback(() => {
    soundEngine.syncMusicMood('action', true);
    startLevel(0);
  }, [startLevel]);

  const handleToggleFullscreen = useCallback(async () => {
    if (isCurrentlyFullscreen()) {
      await exitAppFullscreen();
    } else {
      await requestAppFullscreen(containerRef.current);
    }
    setIsFullscreen(isCurrentlyFullscreen());
  }, []);

  const handlePlayFullscreen = useCallback(() => {
    soundEngine.syncMusicMood('action', true);
    // Request fullscreen synchronously inside the tap gesture, then start immediately
    void requestAppFullscreen(containerRef.current).finally(() => {
      setIsFullscreen(isCurrentlyFullscreen());
    });
    startLevel(0);
  }, [startLevel]);

  const handleTouchHoldChange = useCallback(
    (action: TouchHoldAction, pressed: boolean) => {
      touchHoldRef.current[action] = pressed;
    },
    []
  );

  const handleTouchFireTap = useCallback(() => {
    if (gameRef.current.phase !== 'playing') return;
    pendingEdgesRef.current.fireJustPressed = true;
  }, []);

  const handleTouchInteract = useCallback(() => {
    if (gameRef.current.phase !== 'playing') return;
    pendingEdgesRef.current.interactJustPressed = true;
  }, []);

  const handleTouchSwapWeapon = useCallback(() => {
    if (gameRef.current.phase !== 'playing') return;
    const order: WeaponId[] = ['mg', 'pistol', 'shotgun', 'rocket'];
    const curIdx = order.indexOf(gameRef.current.player.activeWeapon);
    pendingEdgesRef.current.weaponSwitch = order[(curIdx + 1) % order.length];
  }, []);

  const handleTouchJump = useCallback(() => {
    if (gameRef.current.phase !== 'playing') return;
    pendingEdgesRef.current.jumpJustPressed = true;
  }, []);

  const handleNextFloor = useCallback(() => {
    const cur = gameRef.current;
    const nextIdx = cur.levelIndex + 1;
    if (nextIdx < levelsRef.current.length) {
      startLevel(nextIdx, {
        hp: cur.player.hp,
        weapons: cur.player.weapons,
        activeWeapon: cur.player.activeWeapon,
        score: cur.score,
      });
    } else {
      startLevel(0);
    }
  }, [startLevel]);

  const handleRestartFloor = useCallback(() => {
    startLevel(gameRef.current.levelIndex);
  }, [startLevel]);

  const handlePauseToggle = useCallback(() => {
    const g = gameRef.current;
    if (g.phase === 'playing') {
      g.phase = 'paused';
      clearInputs();
      exitPointerLockSafe();
      syncHudImmediate();
    } else if (g.phase === 'paused') {
      g.phase = 'playing';
      clearInputs();
      blurActiveElement();
      syncHudImmediate();
      viewportRef.current?.focus();
      requestPointerLockSafe();
    }
  }, [clearInputs, exitPointerLockSafe, requestPointerLockSafe, syncHudImmediate]);

  const handleOpenEditor = useCallback(() => {
    clearInputs();
    exitPointerLockSafe();
    setEditorIndex(gameRef.current.levelIndex);
    gameRef.current.phase = 'editor';
    syncHudImmediate();
  }, [clearInputs, exitPointerLockSafe, syncHudImmediate]);

  const handleBackToTitle = useCallback(() => {
    clearInputs();
    exitPointerLockSafe();
    gameRef.current = createGameState(levelsRef.current[0], 0, {
      phase: 'title',
    });
    syncHudImmediate();
  }, [clearInputs, exitPointerLockSafe, syncHudImmediate]);

  const handleUpdateLevels = useCallback((next: LevelData[]) => {
    setLevels(next);
    saveStoredLevels(next);
  }, []);

  const handleToggleMute = useCallback(() => {
    const nextMuted = soundEngine.toggleMute();
    setMuted(nextMuted);
    if (gameRef.current.phase === 'playing') {
      gameRef.current.statusMessage = nextMuted ? 'All Audio Muted [M]' : 'Audio Unmuted [M]';
      gameRef.current.statusMessageTimer = 1.4;
      syncHudImmediate();
    }
  }, [syncHudImmediate]);

  const handleToggleMusic = useCallback(() => {
    const nextEnabled = soundEngine.toggleMusic();
    setMusicEnabled(nextEnabled);
    try {
      window.localStorage.setItem(MUSIC_PREF_KEY, nextEnabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    if (gameRef.current.phase === 'playing') {
      gameRef.current.statusMessage = nextEnabled ? 'Music On [N]' : 'Music Muted [N]';
      gameRef.current.statusMessageTimer = 1.4;
      syncHudImmediate();
    }
  }, [syncHudImmediate]);

  const handleSelectWeapon = useCallback((id: WeaponId) => {
    if (gameRef.current.phase !== 'playing') return;
    switchWeapon(gameRef.current, id);
    syncHudImmediate();
  }, [syncHudImmediate]);

  const handleReloadAction = useCallback(() => {
    if (gameRef.current.phase !== 'playing') return;
    startReload(gameRef.current);
    syncHudImmediate();
  }, [syncHudImmediate]);

  // Keep body data-state accurate on mount
  useEffect(() => {
    syncBodyState(gameRef.current.phase);
  }, [syncBodyState]);

  // Sync Commodore 64 SID soundtrack mood to gameplay, boss fights, pause, and game-over
  useEffect(() => {
    let mood: MusicMood = 'off';
    if (hud.phase === 'playing') {
      mood = hud.bossMaxHp > 0 && hud.bossHp > 0 ? 'boss' : 'action';
    } else if (hud.phase === 'title') {
      mood = 'title';
    } else if (hud.phase === 'paused' || hud.phase === 'editor') {
      mood = 'paused';
    }
    soundEngine.syncMusicMood(mood, false);
  }, [hud.phase, hud.bossHp, hud.bossMaxHp]);

  // Unlock Web Audio C64 soundtrack cleanly on first browser gesture & stop on unmount
  useEffect(() => {
    const unlockMusic = () => {
      const g = gameRef.current;
      let mood: MusicMood = 'off';
      if (g.phase === 'playing') {
        const liveBoss = g.enemies.some((e) => e.kind === 'boss' && e.state !== 'dead');
        mood = liveBoss ? 'boss' : 'action';
      } else if (g.phase === 'title') {
        mood = 'title';
      } else if (g.phase === 'paused' || g.phase === 'editor') {
        mood = 'paused';
      }
      soundEngine.syncMusicMood(mood, true);
    };
    window.addEventListener('pointerdown', unlockMusic, { once: true, passive: true });
    window.addEventListener('keydown', unlockMusic, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlockMusic);
      window.removeEventListener('keydown', unlockMusic);
      soundEngine.stopMusic();
    };
  }, []);

  // Automatically identify phones / touch devices & track browser Fullscreen state
  useEffect(() => {
    const syncDevice = () => {
      const mobileOverride = new URLSearchParams(window.location.search).get('mobile');
      if (mobileOverride === '0') {
        setIsPhone(false);
        return;
      }
      setIsPhone(sawTouchRef.current || detectCurrentPhoneDevice());
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        const mobileOverride = new URLSearchParams(window.location.search).get('mobile');
        if (mobileOverride !== '0') {
          sawTouchRef.current = true;
          setIsPhone(true);
        }
      }
    };
    const syncFs = () => {
      setIsFullscreen(isCurrentlyFullscreen());
    };

    window.addEventListener('resize', syncDevice);
    window.addEventListener('orientationchange', syncDevice);
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    return () => {
      window.removeEventListener('resize', syncDevice);
      window.removeEventListener('orientationchange', syncDevice);
      window.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs);
    };
  }, []);

  // Unified keyboard, mouse, pointer-lock, and window-blur listeners
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Do not hijack typing inside Level Editor text inputs
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      const code = e.code;
      const g = gameRef.current;

      if (code === 'KeyM') {
        handleToggleMute();
        return;
      }

      if (code === 'KeyN') {
        handleToggleMusic();
        return;
      }

      if (g.phase === 'title') {
        if (code === 'Enter' || code === 'Space') {
          e.preventDefault();
          handlePlayCampaign();
        }
        return;
      }

      if (g.phase === 'editor') return;

      if (code === 'KeyP' || code === 'Escape') {
        if (g.phase === 'playing' || g.phase === 'paused') {
          e.preventDefault();
          handlePauseToggle();
        }
        return;
      }

      if (g.phase !== 'playing') return;

      if (
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'PageUp' ||
        code === 'PageDown' ||
        code === 'Space'
      ) {
        e.preventDefault();
      }

      if (!keysRef.current.has(code)) {
        if (code === 'Space') {
          pendingEdgesRef.current.jumpJustPressed = true;
        }
        if (code === 'ControlLeft' || code === 'ControlRight') {
          pendingEdgesRef.current.fireJustPressed = true;
        }
        if (code === 'KeyR') {
          pendingEdgesRef.current.reloadJustPressed = true;
        }
        if (code === 'KeyE' || code === 'KeyF') {
          pendingEdgesRef.current.interactJustPressed = true;
        }
        if (code === 'Digit1') {
          pendingEdgesRef.current.weaponSwitch = 'mg';
        }
        if (code === 'Digit2') {
          pendingEdgesRef.current.weaponSwitch = 'pistol';
        }
        if (code === 'Digit3') {
          pendingEdgesRef.current.weaponSwitch = 'shotgun';
        }
        if (code === 'Digit4') {
          pendingEdgesRef.current.weaponSwitch = 'rocket';
        }
      }

      keysRef.current.add(code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (gameRef.current.phase !== 'playing') return;
      if (isPhoneRef.current) return;
      const viewport = viewportRef.current;
      if (!viewport) return;
      const isLocked = document.pointerLockElement === viewport;
      const rect = viewport.getBoundingClientRect();
      const delta = processMouseMove2D(mouseTrackerRef.current, {
        isPointerLocked: isLocked,
        movementX: e.movementX,
        movementY: e.movementY,
        clientX: e.clientX,
        clientY: e.clientY,
        rectLeft: rect.left,
        rectWidth: rect.width,
      });
      mouseDeltaXRef.current += delta.dx;
      mouseDeltaYRef.current += delta.dy;
    };

    const onWindowMouseDown = (e: MouseEvent) => {
      if (gameRef.current.phase !== 'playing') return;
      if (isPhoneRef.current) return;
      if (e.button !== 0) return;
      // Ensure clicks always fire when pointer lock is engaged (even if target differs)
      if (document.pointerLockElement === viewportRef.current) {
        mouseDownRef.current = true;
        pendingEdgesRef.current.fireJustPressed = true;
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) {
        mouseDownRef.current = false;
      }
    };

    const onMouseLeaveDocument = (e: MouseEvent) => {
      if (gameRef.current.phase !== 'playing' || isPhoneRef.current) {
        resetMouseLookTracker(mouseTrackerRef.current);
        return;
      }
      const viewport = viewportRef.current;
      if (!viewport) return;
      const rect = viewport.getBoundingClientRect();
      handleMouseLeaveViewport(mouseTrackerRef.current, {
        isPointerLocked: document.pointerLockElement === viewport,
        clientX: e.clientX,
        clientY: e.clientY,
        rectLeft: rect.left,
        rectTop: rect.top,
        rectWidth: rect.width,
        rectHeight: rect.height,
      });
    };

    const onPointerLockChange = () => {
      const lockedNow = document.pointerLockElement === viewportRef.current;
      resetMouseLookTracker(mouseTrackerRef.current);
      if (lockedNow) {
        wasPointerLockedRef.current = true;
        intentionalUnlockRef.current = false;
      } else if (wasPointerLockedRef.current) {
        wasPointerLockedRef.current = false;
        if (intentionalUnlockRef.current) {
          intentionalUnlockRef.current = false;
        } else if (gameRef.current.phase === 'playing') {
          // Browser intercepted Escape to exit Pointer Lock: pause mission and restore mouse cursor
          gameRef.current.phase = 'paused';
          clearInputs();
          syncHudImmediate();
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (gameRef.current.phase !== 'playing') return;
      if (Math.abs(e.deltaY) < 4) return;
      const order: WeaponId[] = ['mg', 'pistol', 'shotgun', 'rocket'];
      const curIdx = order.indexOf(gameRef.current.player.activeWeapon);
      const step = e.deltaY > 0 ? 1 : order.length - 1;
      pendingEdgesRef.current.weaponSwitch = order[(curIdx + step) % order.length];
    };

    const onBlurOrHide = () => {
      clearInputs();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mousedown', onWindowMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('wheel', onWheel, { passive: true });
    document.addEventListener('mouseleave', onMouseLeaveDocument);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    window.addEventListener('blur', onBlurOrHide);
    document.addEventListener('visibilitychange', onBlurOrHide);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mousedown', onWindowMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('wheel', onWheel);
      document.removeEventListener('mouseleave', onMouseLeaveDocument);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      window.removeEventListener('blur', onBlurOrHide);
      document.removeEventListener('visibilitychange', onBlurOrHide);
    };
  }, [clearInputs, handlePauseToggle, handlePlayCampaign, handleToggleMusic, handleToggleMute, syncHudImmediate]);

  // Isolated Full 3D Three.js WebGL Simulation & Render Loop (mounted once)
  useEffect(() => {
    const renderer = new ThreeWorldRenderer();
    rendererRef.current = renderer;

    if (webglMountRef.current) {
      renderer.mount(webglMountRef.current);
    }

    let disposed = false;
    let editorSleepTimer = 0;
    let lastTime = performance.now();
    let titleTime = 0;
    let lastHudSync = 0;
    let lastMinimapSync = 0;
    let prevHudKey = '';

    const resizeViewports = () => {
      const w = Math.max(360, Math.floor(window.innerWidth));
      const h = Math.max(220, Math.floor(window.innerHeight));
      renderer.resize(w, h);
      const overlay = overlayCanvasRef.current;
      if (overlay) {
        const targetW = Math.min(w, 1280);
        const targetH = Math.round((targetW * h) / w);
        if (overlay.width !== targetW || overlay.height !== targetH) {
          overlay.width = targetW;
          overlay.height = targetH;
        }
      }
    };

    resizeViewports();
    window.addEventListener('resize', resizeViewports);
    window.addEventListener('orientationchange', resizeViewports);
    document.addEventListener('fullscreenchange', resizeViewports);
    document.addEventListener('webkitfullscreenchange', resizeViewports);

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);

      const g = gameRef.current;
      const overlay = overlayCanvasRef.current;
      const overlayCtx = overlay ? overlay.getContext('2d') : null;

      if (g.phase === 'editor') {
        editorSleepTimer = window.setTimeout(tick, 100);
        return;
      }

      if (g.phase === 'title') {
        titleTime += dt;
        const camX = g.level.playerSpawn.x + 0.65 + Math.sin(titleTime * 0.28) * 0.45;
        const camY = g.level.playerSpawn.y + Math.cos(titleTime * 0.22) * 0.4;
        const camAngle = -0.12 + Math.sin(titleTime * 0.24) * 0.32;
        const camPitch = 0.05 + Math.sin(titleTime * 0.35) * 0.06;
        renderer.renderWorld(g, {
          x: camX,
          y: camY,
          angle: camAngle,
          pitch: camPitch,
          hideWeapon: true,
        });
        if (overlay && overlayCtx) {
          renderer.renderHudOverlay(overlayCtx, overlay.width, overlay.height, g, true);
        }
        renderer.afterDraw(tick);
        return;
      }

      if (g.phase === 'playing') {
        const keys = keysRef.current;
        const touch = touchHoldRef.current;
        const input = createEmptyInput();
        input.forward = keys.has('KeyW') || keys.has('ArrowUp') || touch.forward;
        input.backward = keys.has('KeyS') || keys.has('ArrowDown') || touch.backward;
        input.strafeLeft = keys.has('KeyA') || touch.strafeLeft;
        input.strafeRight = keys.has('KeyD') || touch.strafeRight;
        input.turnLeft = keys.has('ArrowLeft') || keys.has('KeyQ') || touch.turnLeft;
        input.turnRight = keys.has('ArrowRight') || touch.turnRight;
        input.lookUp = keys.has('PageUp');
        input.lookDown = keys.has('PageDown');
        input.crouchHeld = keys.has('KeyC') || keys.has('ShiftLeft');
        input.jumpJustPressed = pendingEdgesRef.current.jumpJustPressed;
        input.fireHeld =
          mouseDownRef.current ||
          touch.fire ||
          keys.has('ControlLeft') ||
          keys.has('ControlRight');

        input.fireJustPressed = pendingEdgesRef.current.fireJustPressed;
        input.reloadJustPressed = pendingEdgesRef.current.reloadJustPressed;
        input.interactJustPressed = pendingEdgesRef.current.interactJustPressed;
        input.weaponSwitch = pendingEdgesRef.current.weaponSwitch;

        const isLocked = document.pointerLockElement === viewportRef.current;
        const edgeTurnPx = isPhoneRef.current
          ? 0
          : computeEdgeTurnPixels(mouseTrackerRef.current, isLocked, dt);
        input.mouseDeltaX = mouseDeltaXRef.current + edgeTurnPx;
        input.mouseDeltaY = mouseDeltaYRef.current;

        // Clear single-frame edge triggers
        pendingEdgesRef.current.fireJustPressed = false;
        pendingEdgesRef.current.reloadJustPressed = false;
        pendingEdgesRef.current.interactJustPressed = false;
        pendingEdgesRef.current.jumpJustPressed = false;
        pendingEdgesRef.current.weaponSwitch = null;
        mouseDeltaXRef.current = 0;
        mouseDeltaYRef.current = 0;

        stepGame(g, input, dt, levelsRef.current.length);
        if (viewportRef.current) {
          viewportRef.current.dataset.angle = g.player.angle.toFixed(3);
          viewportRef.current.dataset.pitch = g.player.pitch.toFixed(3);
          viewportRef.current.dataset.z = g.player.z.toFixed(2);
        }
        soundEngine.playEvents(g.soundQueue);

        if (g.phase !== 'playing') {
          exitPointerLockSafe();
        }
      }

      renderer.renderWorld(g);
      if (overlay && overlayCtx) {
        renderer.renderHudOverlay(overlayCtx, overlay.width, overlay.height, g, false);
      }

      // Update corner minimap canvas at ~8Hz without React re-renders
      if (minimapRef.current && g.phase === 'playing' && now - lastMinimapSync >= 120) {
        lastMinimapSync = now;
        const mCtx = minimapRef.current.getContext('2d');
        if (mCtx) {
          renderer.renderMinimap(mCtx, minimapRef.current.width, g);
        }
      }

      // Sync React HUD only on discrete state changes or ~7Hz during reload progress
      const p = g.player;
      const reloadBucket =
        p.weaponPhase === 'reloading'
          ? Math.round((1 - p.weaponTimer / Math.max(0.01, p.weaponDuration)) * 8)
          : 0;
      const elevBucket = Math.round(p.z * 10);
      const liveBoss = g.enemies.find((e) => e.kind === 'boss' && e.state !== 'dead');
      const liveBossHp = liveBoss ? Math.round(liveBoss.hp) : 0;
      const liveBossPhase = liveBoss ? liveBoss.bossPhase : 0;
      const hudKey = `${g.phase}|${g.endReason}|${Math.round(p.hp)}|${elevBucket}|${g.score}|${g.kills}|${g.enemies.length}|${liveBossHp}|${liveBossPhase}|${p.activeWeapon}|${p.weaponPhase}|${reloadBucket}|${p.weapons.mg.mag}/${p.weapons.mg.reserve}|${p.weapons.pistol.mag}/${p.weapons.pistol.reserve}|${p.weapons.shotgun.mag}/${p.weapons.shotgun.reserve}|${p.weapons.rocket.mag}/${p.weapons.rocket.reserve}|${g.interactPrompt ?? ''}|${g.statusMessage ?? ''}|${p.damageFlashTimer > 0 ? 1 : 0}`;

      if (hudKey !== prevHudKey && (now - lastHudSync >= 120 || g.phase !== 'playing')) {
        prevHudKey = hudKey;
        lastHudSync = now;
        const snap = extractHudSnapshot(g, levelsRef.current.length);
        syncBodyState(snap.phase);
        setHud(snap);
      }

      renderer.afterDraw(tick);
    };

    tick();
    return () => {
      disposed = true;
      window.clearTimeout(editorSleepTimer);
      window.removeEventListener('resize', resizeViewports);
      window.removeEventListener('orientationchange', resizeViewports);
      document.removeEventListener('fullscreenchange', resizeViewports);
      document.removeEventListener('webkitfullscreenchange', resizeViewports);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [exitPointerLockSafe, syncBodyState]);

  const handleViewportMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (gameRef.current.phase !== 'playing') return;
    if (isPhoneRef.current) return;
    if (e.button !== 0) return;
    e.preventDefault();
    blurActiveElement();
    viewportRef.current?.focus();

    // If pointer lock is already active, onWindowMouseDown handles firing to avoid double-trigger
    if (document.pointerLockElement !== viewportRef.current) {
      mouseDownRef.current = true;
      pendingEdgesRef.current.fireJustPressed = true;
      requestPointerLockSafe();
    }
  };

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch') return;
    if (gameRef.current.phase !== 'playing') return;
    if (touchLookRef.current.pointerId !== null) return;
    touchLookRef.current = {
      pointerId: e.pointerId,
      lastX: e.clientX,
      lastY: e.clientY,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic event capture errors
    }
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch') return;
    if (touchLookRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - touchLookRef.current.lastX;
    const dy = e.clientY - touchLookRef.current.lastY;
    touchLookRef.current.lastX = e.clientX;
    touchLookRef.current.lastY = e.clientY;
    mouseDeltaXRef.current += dx * 1.45;
    mouseDeltaYRef.current += dy * 1.15;
  };

  const handleViewportPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (touchLookRef.current.pointerId === e.pointerId) {
      touchLookRef.current.pointerId = null;
    }
  };

  const nextLevelName =
    hud.levelIndex + 1 < levels.length
      ? levels[hud.levelIndex + 1].name
      : null;

  const hideMouseCursor = hud.phase === 'playing' && !isPhone;

  return (
    <div
      ref={containerRef}
      data-phone={isPhone ? 'true' : 'false'}
      data-cursor-hidden={hideMouseCursor ? 'true' : 'false'}
      className={`relative w-screen h-[100dvh] overflow-hidden bg-[#0e1116] touch-none ${
        hideMouseCursor ? 'cursor-none [&_*]:!cursor-none' : ''
      }`}
    >
      {/* Isolated Full 3D Three.js WebGL Viewport + Crisp 2D Weapon Overlay */}
      <div
        ref={viewportRef}
        data-testid="game-canvas"
        tabIndex={0}
        onMouseDown={handleViewportMouseDown}
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handleViewportPointerMove}
        onPointerUp={handleViewportPointerEnd}
        onPointerCancel={handleViewportPointerEnd}
        onLostPointerCapture={handleViewportPointerEnd}
        onContextMenu={(e) => e.preventDefault()}
        className={`relative w-full h-full outline-none touch-none ${
          hideMouseCursor ? 'cursor-none' : 'cursor-default'
        }`}
      >
        <div ref={webglMountRef} className="absolute inset-0 w-full h-full" />
        <canvas
          ref={overlayCanvasRef}
          className="absolute inset-0 w-full h-full pointer-events-none"
        />
      </div>

      {hud.phase === 'title' && (
        <TitleOverlay
          levels={levels}
          isPhone={isPhone}
          isFullscreen={isFullscreen}
          musicEnabled={musicEnabled}
          muted={muted}
          onPlayCampaign={handlePlayCampaign}
          onPlayFullscreen={handlePlayFullscreen}
          onToggleFullscreen={handleToggleFullscreen}
          onToggleMusic={handleToggleMusic}
          onOpenEditor={handleOpenEditor}
        />
      )}

      {hud.phase === 'playing' && (
        <GameHud
          hud={hud}
          muted={muted}
          musicEnabled={musicEnabled}
          isPhone={isPhone}
          isFullscreen={isFullscreen}
          minimapRef={minimapRef}
          onSelectWeapon={handleSelectWeapon}
          onReload={handleReloadAction}
          onToggleMute={handleToggleMute}
          onToggleMusic={handleToggleMusic}
          onToggleFullscreen={handleToggleFullscreen}
          onPause={handlePauseToggle}
          onRestart={handleRestartFloor}
          onOpenEditor={handleOpenEditor}
        />
      )}

      {hud.phase === 'playing' && isPhone && (
        <TouchControls
          hud={hud}
          onHoldChange={handleTouchHoldChange}
          onFireTap={handleTouchFireTap}
          onJumpTap={handleTouchJump}
          onInteract={handleTouchInteract}
          onReload={handleReloadAction}
          onSwapWeapon={handleTouchSwapWeapon}
        />
      )}

      <StatusModals
        phase={hud.phase}
        endReason={hud.endReason}
        stats={hud.frozenStats}
        nextLevelName={nextLevelName}
        musicEnabled={musicEnabled}
        muted={muted}
        onToggleMusic={handleToggleMusic}
        onResume={handlePauseToggle}
        onRestartFloor={handleRestartFloor}
        onNextFloor={handleNextFloor}
        onPlayAgain={handlePlayCampaign}
        onOpenEditor={handleOpenEditor}
        onBackToTitle={handleBackToTitle}
      />

      {hud.phase === 'editor' && (
        <LevelEditor
          levels={levels}
          selectedIndex={editorIndex}
          musicEnabled={musicEnabled}
          muted={muted}
          onToggleMusic={handleToggleMusic}
          onSelectLevel={setEditorIndex}
          onUpdateLevels={handleUpdateLevels}
          onPlayLevel={(idx) => startLevel(idx)}
          onClose={handleBackToTitle}
        />
      )}
    </div>
  );
}
