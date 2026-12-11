import React from 'react';
import { LevelData } from '../game/types';

interface TitleOverlayProps {
  levels: LevelData[];
  isPhone: boolean;
  isFullscreen: boolean;
  musicEnabled: boolean;
  muted: boolean;
  onPlayCampaign: () => void;
  onPlayFullscreen: () => void;
  onToggleFullscreen: () => void;
  onToggleMusic: () => void;
  onOpenEditor: () => void;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  levels,
  isPhone,
  isFullscreen,
  musicEnabled,
  muted,
  onPlayCampaign,
  onPlayFullscreen,
  onToggleFullscreen,
  onToggleMusic,
  onOpenEditor,
}) => {
  const musicActive = musicEnabled && !muted;
  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between p-5 sm:p-8 md:p-14 pointer-events-none"
      style={{
        background:
          'linear-gradient(90deg, rgba(10, 12, 16, 0.92) 0%, rgba(10, 12, 16, 0.72) 48%, rgba(10, 12, 16, 0.14) 100%)',
        paddingTop: 'max(1.25rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))',
      }}
    >
      {/* Top quiet campaign readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs tracking-wider text-stone-400 uppercase font-mono-tabular">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <span>{levels.length} Playable Floors</span>
          <span aria-hidden="true">·</span>
          <span>4 Weapons</span>
          <span aria-hidden="true">·</span>
          <span>Full 3D</span>
          <span aria-hidden="true">·</span>
          <span>Boss Finale</span>
          {isPhone && (
            <>
              <span aria-hidden="true">·</span>
              <span data-testid="phone-mode-indicator" className="text-amber-400 font-bold">
                Phone Touch Mode
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={onToggleMusic}
            data-testid="title-music-toggle"
            aria-label={musicActive ? 'Mute Music' : 'Unmute Music'}
            aria-pressed={!musicActive}
            className={`px-2.5 py-1 border font-display text-xs font-bold tracking-wider uppercase cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              musicActive
                ? 'bg-[#18202c]/92 hover:bg-[#222e40] border-amber-500/75 text-amber-300'
                : 'bg-[#141922]/92 hover:bg-[#1e2634] border-stone-600 text-stone-400'
            }`}
          >
            {musicActive ? (
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-none stroke-current" strokeWidth="2">
                <path d="M9 18V5l12-2v13" />
                <circle cx="6" cy="18" r="3" />
                <circle cx="18" cy="16" r="3" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-none stroke-current" strokeWidth="2">
                <path d="M9 18V5l12-2v13" />
                <circle cx="6" cy="18" r="3" />
                <circle cx="18" cy="16" r="3" />
                <line x1="3" y1="3" x2="21" y2="21" />
              </svg>
            )}
            <span>{musicActive ? 'Music: On [N]' : 'Music: Muted [N]'}</span>
          </button>

          {isPhone && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              data-testid="title-fullscreen-btn"
              className="px-2.5 py-1 bg-[#18202c]/92 border border-amber-500/70 text-amber-300 font-display text-xs font-bold tracking-wider uppercase cursor-pointer"
            >
              {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            </button>
          )}
        </div>
      </div>

      {/* Left-third Title Lockup & Actions */}
      <div className="max-w-lg pointer-events-auto">
        {/* Custom Inline SVG Iron Citadel Crest & Title Lockup */}
        <div className="mb-4 sm:mb-6">
          <svg
            viewBox="0 0 420 116"
            className="w-full max-w-[300px] sm:max-w-[400px] h-auto overflow-visible"
            role="img"
            aria-label="Iron Citadel 3D"
          >
            {/* Iron fortress emblem */}
            <g transform="translate(2, 14)">
              <polygon
                points="32,2 60,14 54,68 32,84 10,68 4,14"
                fill="#1d2430"
                stroke="#d97706"
                strokeWidth="3"
              />
              <polygon
                points="32,12 50,20 46,60 32,72 18,60 14,20"
                fill="#7f1d1d"
              />
              {/* Battlement cross & turret silhouette */}
              <rect x="28" y="20" width="8" height="42" fill="#f59e0b" />
              <rect x="19" y="34" width="26" height="8" fill="#f59e0b" />
              <rect x="20" y="18" width="6" height="6" fill="#fde68a" />
              <rect x="38" y="18" width="6" height="6" fill="#fde68a" />
            </g>

            {/* Heavy riveted display lettering */}
            <text
              x="78"
              y="56"
              fill="#f5f5f4"
              stroke="#0c0f14"
              strokeWidth="5"
              paintOrder="stroke fill"
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: '54px',
                fontWeight: 800,
                letterSpacing: '0.04em',
              }}
            >
              IRON CITADEL
            </text>
            <text
              x="80"
              y="96"
              fill="#f59e0b"
              stroke="#0c0f14"
              strokeWidth="4"
              paintOrder="stroke fill"
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: '34px',
                fontWeight: 800,
                letterSpacing: '0.16em',
              }}
            >
              WOLFENSTEIN 3D
            </text>
          </svg>
        </div>

        <p className="text-stone-300 text-xs sm:text-sm md:text-base leading-relaxed mb-5 sm:mb-8 max-w-md">
          Scale multi-level fortresses, vaulted halls, and overhead catwalks
          with your MG-42, Luger P08, M1897 Shotgun, and Rocket Launcher,
          defeat the Iron Overlord boss, or build your own 3D floors.
        </p>

        {/* Primary & Secondary Actions */}
        <div className="flex flex-wrap items-center gap-3 sm:gap-4">
          <button
            type="button"
            data-start="true"
            onClick={isPhone ? onPlayFullscreen : onPlayCampaign}
            className="px-6 sm:px-7 py-3 sm:py-3.5 bg-amber-600 hover:bg-amber-500 active:bg-amber-700 text-stone-950 font-display text-lg sm:text-xl font-extrabold tracking-wider uppercase border-2 border-amber-300 shadow-[0_4px_0_#78350f] active:translate-y-0.5 transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-300 focus-visible:outline-offset-2"
          >
            {isPhone ? 'Play Fullscreen' : 'Play Campaign'}
          </button>

          <button
            type="button"
            onClick={onOpenEditor}
            className="px-5 sm:px-6 py-3 sm:py-3.5 bg-[#1b222d] hover:bg-[#252f3e] text-stone-100 font-display text-lg sm:text-xl font-bold tracking-wider uppercase border-2 border-stone-600 shadow-[0_4px_0_#0f141c] active:translate-y-0.5 transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 focus-visible:outline-offset-2"
          >
            Level Editor
          </button>
        </div>
      </div>

      {/* Flat borderless control hints */}
      <div className="text-[11px] sm:text-xs text-stone-400 tracking-wide font-mono-tabular">
        {isPhone
          ? 'Left Pad Move · Drag Screen for 3D Aim · JMP Jump · FIRE · USE Doors & Exits'
          : 'WASD Move · Mouse 3D Look & Fire · Space Jump · C Crouch · 1-4 Weapons · R Reload · E Door/Exit · N Mute Music · P Pause'}
      </div>
    </div>
  );
};
