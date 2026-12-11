import React, { useEffect, useRef } from 'react';
import { WEAPON_SPECS } from '../game/levels';
import { HudSnapshot, WeaponId } from '../game/types';

interface GameHudProps {
  hud: HudSnapshot;
  muted: boolean;
  musicEnabled: boolean;
  isPhone: boolean;
  isFullscreen: boolean;
  minimapRef: React.RefObject<HTMLCanvasElement | null>;
  onSelectWeapon: (id: WeaponId) => void;
  onReload: () => void;
  onToggleMute: () => void;
  onToggleMusic: () => void;
  onToggleFullscreen: () => void;
  onPause: () => void;
  onRestart: () => void;
  onOpenEditor: () => void;
}

const CommanderPortrait: React.FC<{ hp: number; hurt: boolean }> = ({
  hp,
  hurt,
}) => {
  const grim = hp <= 35;
  const critical = hp <= 15;
  return (
    <svg
      viewBox="0 0 40 40"
      className="w-11 h-11 shrink-0"
      aria-hidden="true"
    >
      <rect width="40" height="40" fill="#181e27" stroke="#475569" strokeWidth="2" />
      {/* Helmet */}
      <path d="M8 16 C8 8 32 8 32 16 L34 19 L6 19 Z" fill="#3f4c3e" stroke="#0f1318" strokeWidth="1.5" />
      <rect x="11" y="11" width="16" height="3" fill="#647862" />
      {/* Face */}
      <rect x="11" y="18" width="18" height="15" rx="2" fill={hurt ? '#fca5a5' : '#e5b592'} stroke="#111827" strokeWidth="1.5" />
      {/* Eyes */}
      <rect x="14" y="21" width="3" height="3" fill="#111827" />
      <rect x="23" y="21" width="3" height="3" fill="#111827" />
      {/* Brow */}
      <path
        d={grim ? 'M13 20 L18 22 M27 20 L22 22' : 'M13 20 L18 20 M22 20 L27 20'}
        stroke="#432818"
        strokeWidth="1.5"
      />
      {/* Mouth */}
      {critical ? (
        <rect x="16" y="27" width="8" height="3" fill="#991b1b" />
      ) : grim ? (
        <path d="M15 29 Q20 26 25 29" stroke="#7f1d1d" strokeWidth="2" fill="none" />
      ) : (
        <line x1="16" y1="28" x2="24" y2="28" stroke="#5c3622" strokeWidth="2" />
      )}
      {/* Bandage when low HP */}
      {grim && <rect x="22" y="25" width="6" height="2.5" fill="#f8fafc" />}
    </svg>
  );
};

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  muted,
  musicEnabled,
  isPhone,
  isFullscreen,
  minimapRef,
  onSelectWeapon,
  onReload,
  onToggleMute,
  onToggleMusic,
  onToggleFullscreen,
  onPause,
  onRestart,
  onOpenEditor,
}) => {
  const ghostHpRef = useRef<HTMLDivElement | null>(null);
  const prevHpRef = useRef<number>(hud.hp);
  const ghostBossHpRef = useRef<HTMLDivElement | null>(null);
  const prevBossHpRef = useRef<number>(hud.bossHp);

  useEffect(() => {
    if (hud.hp < prevHpRef.current && ghostHpRef.current) {
      ghostHpRef.current.style.width = `${prevHpRef.current}%`;
      const timer = window.setTimeout(() => {
        if (ghostHpRef.current) {
          ghostHpRef.current.style.width = `${hud.hp}%`;
        }
      }, 280);
      prevHpRef.current = hud.hp;
      return () => window.clearTimeout(timer);
    }
    if (ghostHpRef.current) {
      ghostHpRef.current.style.width = `${hud.hp}%`;
    }
    prevHpRef.current = hud.hp;
  }, [hud.hp]);

  useEffect(() => {
    const pct =
      hud.bossMaxHp > 0
        ? Math.max(0, Math.min(100, (hud.bossHp / hud.bossMaxHp) * 100))
        : 0;
    const prevPct =
      hud.bossMaxHp > 0
        ? Math.max(0, Math.min(100, (prevBossHpRef.current / hud.bossMaxHp) * 100))
        : 0;
    if (hud.bossHp < prevBossHpRef.current && ghostBossHpRef.current) {
      ghostBossHpRef.current.style.width = `${prevPct}%`;
      const timer = window.setTimeout(() => {
        if (ghostBossHpRef.current) {
          ghostBossHpRef.current.style.width = `${pct}%`;
        }
      }, 320);
      prevBossHpRef.current = hud.bossHp;
      return () => window.clearTimeout(timer);
    }
    if (ghostBossHpRef.current) {
      ghostBossHpRef.current.style.width = `${pct}%`;
    }
    prevBossHpRef.current = hud.bossHp;
  }, [hud.bossHp, hud.bossMaxHp]);

  const activeSpec = WEAPON_SPECS[hud.activeWeapon];
  const activeMag =
    hud.activeWeapon === 'mg'
      ? hud.mgMag
      : hud.activeWeapon === 'shotgun'
        ? hud.shotgunMag
        : hud.activeWeapon === 'rocket'
          ? hud.rocketMag
          : hud.pistolMag;
  const activeReserve =
    hud.activeWeapon === 'mg'
      ? hud.mgReserve
      : hud.activeWeapon === 'shotgun'
        ? hud.shotgunReserve
        : hud.activeWeapon === 'rocket'
          ? hud.rocketReserve
          : hud.pistolReserve;
  const isReloading = hud.weaponPhase === 'reloading';
  const lowAmmo = activeMag <= Math.ceil(activeSpec.magSize * 0.25) && !isReloading;

  const hpStatusText =
    hud.hp > 60 ? 'HEALTHY' : hud.hp > 25 ? 'WOUNDED' : 'CRITICAL';
  const hpColor =
    hud.hp > 60 ? '#22c55e' : hud.hp > 25 ? '#f59e0b' : '#ef4444';

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none">
      {/* TOP-LEFT: Floor Readout + Live Minimap (+ compact HP bar on phones) */}
      <div
        className={`fixed flex items-start ${
          isPhone ? 'top-2.5 left-2.5 gap-2 sm:top-3 sm:left-3' : 'top-4 left-4 gap-3'
        }`}
      >
        <div className="bg-[#11161f]/90 border-2 border-[#3b4657] shadow-[0_3px_0_#090c11] p-1 shrink-0">
          <canvas
            ref={minimapRef}
            width={116}
            height={116}
            data-testid="minimap-canvas"
            className={`block pixelated ${
              isPhone
                ? 'w-[68px] h-[68px] sm:w-[88px] sm:h-[88px]'
                : 'w-[116px] h-[116px]'
            }`}
          />
        </div>

        <div
          className={`bg-[#11161f]/90 border-2 border-[#3b4657] shadow-[0_3px_0_#090c11] ${
            isPhone ? 'px-2.5 py-1.5 min-w-[136px] max-w-[164px] sm:max-w-[200px]' : 'px-3.5 py-2 min-w-[164px]'
          }`}
        >
          <div
            className={`font-display font-bold tracking-wider text-amber-400 uppercase leading-tight truncate ${
              isPhone ? 'text-xs sm:text-sm' : 'text-sm max-w-[200px]'
            }`}
          >
            {hud.levelName}
          </div>

          <div className={`flex items-baseline ${isPhone ? 'gap-3 mt-1' : 'gap-4 mt-1.5'}`}>
            <div>
              <div className="text-[9px] sm:text-[10px] tracking-wider text-stone-400 uppercase">
                Score
              </div>
              <div
                data-testid="hud-score"
                className={`font-mono-tabular font-bold text-stone-100 leading-none ${
                  isPhone ? 'text-sm sm:text-base' : 'text-lg'
                }`}
              >
                {hud.score}
              </div>
            </div>
            <div>
              <div className="text-[9px] sm:text-[10px] tracking-wider text-stone-400 uppercase">
                Hostiles
              </div>
              <div
                data-testid="hud-kills"
                className={`font-mono-tabular font-bold text-stone-100 leading-none ${
                  isPhone ? 'text-sm sm:text-base' : 'text-lg'
                }`}
              >
                {hud.kills}/{hud.totalEnemies}
              </div>
            </div>
            <div>
              <div className="text-[9px] sm:text-[10px] tracking-wider text-stone-400 uppercase">
                Story / Elev
              </div>
              <div className="flex items-center gap-1.5 leading-none">
                <span
                  data-testid="hud-story"
                  className={`px-1 py-0.5 border font-mono-tabular font-extrabold text-[10px] leading-none ${
                    hud.elevation >= 1.15
                      ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                      : 'bg-sky-500/15 border-sky-500/60 text-sky-300'
                  }`}
                >
                  {hud.elevation >= 1.15 ? '2F' : '1F'}
                </span>
                <span
                  data-testid="hud-elevation"
                  className={`font-mono-tabular font-bold text-sky-300 leading-none ${
                    isPhone ? 'text-sm sm:text-base' : 'text-lg'
                  }`}
                >
                  {hud.elevation >= 0 ? `+${hud.elevation.toFixed(1)}` : hud.elevation.toFixed(1)}m
                </span>
              </div>
            </div>
          </div>

          {isPhone && (
            <div className="mt-1.5">
              <div className="flex items-baseline justify-between mb-0.5">
                <span className="text-[9px] font-bold tracking-wider text-stone-400 uppercase">
                  HP
                </span>
                <span
                  data-testid="hud-hp"
                  className="font-mono-tabular text-xs font-bold leading-none"
                  style={{ color: hpColor }}
                >
                  {hud.hp}
                </span>
              </div>
              <div className="relative h-2 w-full bg-[#090c11] border border-[#2d3748] overflow-hidden">
                <div
                  ref={ghostHpRef}
                  className="absolute inset-y-0 left-0 bg-amber-300/70 transition-all duration-300"
                  style={{ width: `${hud.hp}%` }}
                />
                <div
                  className="absolute inset-y-0 left-0 transition-all duration-100"
                  style={{ width: `${hud.hp}%`, backgroundColor: hpColor }}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* TOP-CENTER: Boss Health Bar (only on Boss Floors) */}
      {hud.bossName && hud.bossMaxHp > 0 && hud.bossHp > 0 && (
        <div
          data-testid="boss-health-bar"
          className={`fixed left-1/2 -translate-x-1/2 bg-[#11161f]/94 border-2 shadow-[0_4px_0_#090c11] px-3 py-1.5 sm:px-3.5 sm:py-2 ${
            hud.bossPhase >= 3
              ? 'border-red-500'
              : hud.bossPhase === 2
                ? 'border-amber-500'
                : 'border-red-600/90'
          } ${
            isPhone
              ? 'top-[96px] sm:top-3 w-[260px] max-w-[84vw] sm:max-w-[38vw]'
              : 'top-4 w-[340px] max-w-[44vw]'
          }`}
        >
          <div className="flex items-baseline justify-between gap-2 mb-1">
            <span className="font-display text-xs sm:text-sm font-extrabold tracking-widest text-amber-300 uppercase">
              {hud.bossName}
              {hud.bossPhase >= 3
                ? ' · ENRAGED'
                : hud.bossPhase === 2
                  ? ' · OVERDRIVE'
                  : ''}
            </span>
            <span
              data-testid="boss-hp-value"
              className="font-mono-tabular text-xs font-bold text-red-400"
            >
              {hud.bossHp} / {hud.bossMaxHp}
            </span>
          </div>
          <div className="relative h-2.5 sm:h-3 w-full bg-[#090c11] border border-red-950 overflow-hidden">
            <div
              ref={ghostBossHpRef}
              className="absolute inset-y-0 left-0 bg-amber-300/80 transition-all duration-300"
              style={{
                width: `${Math.max(0, Math.min(100, (hud.bossHp / hud.bossMaxHp) * 100))}%`,
              }}
            />
            <div
              className="absolute inset-y-0 left-0 bg-gradient-to-r from-red-700 via-red-500 to-amber-500 transition-all duration-100"
              style={{
                width: `${Math.max(0, Math.min(100, (hud.bossHp / hud.bossMaxHp) * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* TOP-RIGHT: Compact Utility Controls */}
      <div
        className={`fixed flex items-center pointer-events-auto ${
          isPhone ? 'top-2.5 right-2.5 gap-1.5 sm:top-3 sm:right-3' : 'top-4 right-4 gap-2'
        }`}
      >
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onOpenEditor();
          }}
          aria-label="Open Level Editor"
          title="Level Editor"
          className={`${
            isPhone ? 'hidden sm:flex' : 'flex'
          } h-9 px-3 bg-[#141a24]/92 hover:bg-[#222c3c] border-2 border-[#3b4657] text-stone-200 font-display text-sm font-bold tracking-wider uppercase items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0`}
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2">
            <rect x="3" y="3" width="7" height="7" />
            <rect x="14" y="3" width="7" height="7" />
            <rect x="3" y="14" width="7" height="7" />
            <path d="M14 17.5h7M17.5 14v7" />
          </svg>
          <span>Editor</span>
        </button>

        <button
          type="button"
          tabIndex={-1}
          data-testid="fullscreen-toggle"
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleFullscreen();
          }}
          aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          className={`w-9 h-9 bg-[#141a24]/92 hover:bg-[#222c3c] border-2 flex items-center justify-center cursor-pointer ${
            isFullscreen ? 'border-amber-400 text-amber-300' : 'border-[#3b4657] text-stone-200'
          }`}
        >
          {isFullscreen ? (
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2">
              <path d="M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2">
              <path d="M3 9V3h6M21 9V3h-6M3 15v6h6M21 15v6h-6" />
            </svg>
          )}
        </button>

        <button
          type="button"
          tabIndex={-1}
          data-testid="music-toggle"
          aria-pressed={!musicEnabled || muted}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMusic();
          }}
          aria-label={musicEnabled && !muted ? 'Mute Music' : 'Unmute Music'}
          title={musicEnabled && !muted ? 'Mute Music [N]' : 'Unmute Music [N]'}
          className={`h-9 ${
            isPhone ? 'w-9 justify-center' : 'px-2.5 gap-1.5'
          } bg-[#141a24]/92 hover:bg-[#222c3c] border-2 flex items-center cursor-pointer whitespace-nowrap shrink-0 ${
            musicEnabled && !muted
              ? 'border-amber-500/80 text-amber-300'
              : 'border-[#3b4657] text-stone-400'
          }`}
        >
          {musicEnabled && !muted ? (
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current shrink-0" strokeWidth="2">
              <path d="M9 18V5l12-2v13" />
              <circle cx="6" cy="18" r="3" />
              <circle cx="18" cy="16" r="3" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current shrink-0" strokeWidth="2">
              <path d="M9 18V5l12-2v13" />
              <circle cx="6" cy="18" r="3" />
              <circle cx="18" cy="16" r="3" />
              <line x1="3" y1="3" x2="21" y2="21" />
            </svg>
          )}
          {!isPhone && (
            <span className="font-display text-xs font-bold tracking-wider uppercase">
              {musicEnabled && !muted ? 'Music' : 'Muted'}
            </span>
          )}
        </button>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          aria-label={muted ? 'Unmute Audio' : 'Mute Audio'}
          title="Mute [M]"
          className="w-9 h-9 bg-[#141a24]/92 hover:bg-[#222c3c] border-2 border-[#3b4657] text-stone-200 flex items-center justify-center cursor-pointer"
        >
          {muted ? (
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2">
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
              <path d="M23 9l-6 6M17 9l6 6" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2">
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
              <path d="M15.5 8.5a5 5 0 010 7M19 5a10 10 0 010 14" />
            </svg>
          )}
        </button>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onRestart();
          }}
          aria-label="Restart Floor"
          title="Restart Floor"
          className={`${
            isPhone ? 'hidden sm:flex' : 'flex'
          } w-9 h-9 bg-[#141a24]/92 hover:bg-[#222c3c] border-2 border-[#3b4657] text-stone-200 items-center justify-center cursor-pointer`}
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2">
            <path d="M3 12a9 9 0 109-9 9.75 9.75 0 00-6.74 2.74L3 8" />
            <path d="M3 3v5h5" />
          </svg>
        </button>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onPause();
          }}
          aria-label="Pause Game"
          title="Pause [P]"
          className="w-9 h-9 bg-[#141a24]/92 hover:bg-[#222c3c] border-2 border-[#3b4657] text-stone-200 flex items-center justify-center cursor-pointer"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current">
            <rect x="6" y="4" width="4" height="16" />
            <rect x="14" y="4" width="4" height="16" />
          </svg>
        </button>
      </div>

      {/* CENTER CROSSHAIR + RELOAD PROGRESS + INTERACT PROMPT */}
      <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center">
        <svg viewBox="0 0 36 36" className="w-9 h-9" aria-hidden="true">
          {isReloading ? (
            <>
              <circle
                cx="18"
                cy="18"
                r="12"
                fill="none"
                stroke="rgba(15,23,42,0.75)"
                strokeWidth="3.5"
              />
              <circle
                cx="18"
                cy="18"
                r="12"
                fill="none"
                stroke="#f59e0b"
                strokeWidth="3"
                strokeDasharray={`${Math.round(hud.reloadProgress * 75.4)} 76`}
                transform="rotate(-90 18 18)"
              />
              <circle cx="18" cy="18" r="2" fill="#f59e0b" />
            </>
          ) : (
            <>
              <line x1="18" y1="6" x2="18" y2="13" stroke="#0c0f14" strokeWidth="3.5" />
              <line x1="18" y1="23" x2="18" y2="30" stroke="#0c0f14" strokeWidth="3.5" />
              <line x1="6" y1="18" x2="13" y2="18" stroke="#0c0f14" strokeWidth="3.5" />
              <line x1="23" y1="18" x2="30" y2="18" stroke="#0c0f14" strokeWidth="3.5" />
              <line x1="18" y1="7" x2="18" y2="13" stroke={lowAmmo ? '#f59e0b' : '#f8fafc'} strokeWidth="1.8" />
              <line x1="18" y1="23" x2="18" y2="29" stroke={lowAmmo ? '#f59e0b' : '#f8fafc'} strokeWidth="1.8" />
              <line x1="7" y1="18" x2="13" y2="18" stroke={lowAmmo ? '#f59e0b' : '#f8fafc'} strokeWidth="1.8" />
              <line x1="23" y1="18" x2="29" y2="18" stroke={lowAmmo ? '#f59e0b' : '#f8fafc'} strokeWidth="1.8" />
              <circle cx="18" cy="18" r="1.5" fill="#ef4444" />
            </>
          )}
        </svg>

        {isReloading && (
          <div
            data-testid="reload-indicator"
            className="mt-2 px-2.5 py-0.5 bg-[#0e121a]/90 border border-amber-500/70 text-amber-300 font-mono-tabular text-xs font-bold tracking-wider uppercase"
          >
            Reloading {Math.round(hud.reloadProgress * 100)}%
          </div>
        )}

        {hud.interactPrompt && (
          <div
            data-testid="interact-prompt"
            className="mt-3 px-3 py-1 bg-[#0e121a]/92 border-2 border-amber-500 text-amber-200 font-display text-sm font-bold tracking-wider uppercase shadow-md whitespace-nowrap"
          >
            {isPhone ? hud.interactPrompt.replace('[E]', 'USE') : hud.interactPrompt}
          </div>
        )}

        {hud.statusMessage && (
          <div className="mt-2 px-3 py-0.5 bg-[#0e121a]/88 text-stone-100 text-xs font-medium tracking-wide whitespace-nowrap">
            {hud.statusMessage}
          </div>
        )}
      </div>

      {/* DESKTOP BOTTOM-LEFT: Commander Vitality Cluster (on phones, shown compactly top-left so movement pad fits) */}
      {!isPhone && (
        <div className="fixed bottom-4 left-4 bg-[#11161f]/92 border-2 border-[#3b4657] shadow-[0_4px_0_#090c11] px-3.5 py-2.5 flex items-center gap-3">
          <CommanderPortrait hp={hud.hp} hurt={hud.damageFlash > 0} />
          <div className="w-36">
            <div className="flex items-baseline justify-between mb-1">
              <span className="text-[10px] font-bold tracking-wider text-stone-400 uppercase">
                HP · {hpStatusText}
              </span>
              <span
                data-testid="hud-hp"
                className="font-mono-tabular text-2xl font-bold leading-none"
                style={{ color: hpColor }}
              >
                {hud.hp}
              </span>
            </div>
            <div className="relative h-2.5 w-full bg-[#090c11] border border-[#2d3748] overflow-hidden">
              <div
                ref={ghostHpRef}
                className="absolute inset-y-0 left-0 bg-amber-300/70 transition-all duration-300"
                style={{ width: `${hud.hp}%` }}
              />
              <div
                className="absolute inset-y-0 left-0 transition-all duration-100"
                style={{ width: `${hud.hp}%`, backgroundColor: hpColor }}
              />
            </div>
          </div>
        </div>
      )}

      {/* DESKTOP BOTTOM-RIGHT: Weapon Arsenal & Live Ammo / Reload Controls (on phones, handled by TouchControls) */}
      {!isPhone && (
        <div className="fixed bottom-4 right-4 flex flex-col items-end gap-2 pointer-events-auto">
          <div className="flex items-center gap-1.5">
            {(['mg', 'pistol', 'shotgun', 'rocket'] as WeaponId[]).map((wId) => {
              const spec = WEAPON_SPECS[wId];
              const active = hud.activeWeapon === wId;
              const mag =
                wId === 'mg'
                  ? hud.mgMag
                  : wId === 'shotgun'
                    ? hud.shotgunMag
                    : wId === 'rocket'
                      ? hud.rocketMag
                      : hud.pistolMag;
              const res =
                wId === 'mg'
                  ? hud.mgReserve
                  : wId === 'shotgun'
                    ? hud.shotgunReserve
                    : wId === 'rocket'
                      ? hud.rocketReserve
                      : hud.pistolReserve;
              return (
                <button
                  key={wId}
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSelectWeapon(wId);
                  }}
                  aria-label={`Equip ${spec.name}`}
                  aria-pressed={active}
                  className={`px-2 py-1.5 border-2 text-left transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#1e2736]/95 border-amber-500 shadow-[0_3px_0_#78350f]'
                      : 'bg-[#11161f]/88 border-[#334155] hover:border-stone-500 text-stone-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-xs font-bold tracking-wider uppercase text-stone-100">
                      [{spec.keyHint}] {spec.shortName}
                    </span>
                    <span className="font-mono-tabular text-xs font-bold text-amber-400">
                      {mag}/{res}
                    </span>
                  </div>
                  <div className="text-[10px] text-stone-400 mt-0.5">
                    {spec.role}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Ammo Big Readout + Reload Button */}
          <div className="bg-[#11161f]/92 border-2 border-[#3b4657] shadow-[0_4px_0_#090c11] px-4 py-2 flex items-center gap-4">
            <div>
              <div className="text-[10px] tracking-wider text-stone-400 uppercase">
                {activeSpec.name} Mag
              </div>
              <div
                data-testid="hud-ammo"
                className="font-mono-tabular text-2xl font-bold leading-none text-stone-100"
              >
                <span className={lowAmmo ? 'text-amber-400' : 'text-stone-100'}>
                  {activeMag}
                </span>
                <span className="text-stone-500 text-base"> / {activeReserve}</span>
              </div>
            </div>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onReload();
              }}
              disabled={isReloading || activeMag >= activeSpec.magSize || activeReserve <= 0}
              className="px-3 py-1.5 bg-[#222c3c] hover:bg-[#2d3b50] disabled:opacity-45 border border-stone-500 text-xs font-display font-bold tracking-wider uppercase text-amber-300 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isReloading ? 'Reloading' : 'Reload [R]'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
