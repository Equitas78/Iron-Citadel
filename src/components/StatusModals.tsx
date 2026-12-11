import React from 'react';
import { EndReason, GamePhase, RunStats } from '../game/types';

interface StatusModalsProps {
  phase: GamePhase;
  endReason: EndReason;
  stats: RunStats | null;
  nextLevelName: string | null;
  musicEnabled: boolean;
  muted: boolean;
  onToggleMusic: () => void;
  onResume: () => void;
  onRestartFloor: () => void;
  onNextFloor: () => void;
  onPlayAgain: () => void;
  onOpenEditor: () => void;
  onBackToTitle: () => void;
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export const StatusModals: React.FC<StatusModalsProps> = ({
  phase,
  endReason,
  stats,
  nextLevelName,
  musicEnabled,
  muted,
  onToggleMusic,
  onResume,
  onRestartFloor,
  onNextFloor,
  onPlayAgain,
  onOpenEditor,
  onBackToTitle,
}) => {
  if (phase !== 'paused' && phase !== 'level_clear' && phase !== 'gameover') {
    return null;
  }
  const musicActive = musicEnabled && !muted;

  const accuracy =
    stats && stats.shotsFired > 0
      ? Math.round((stats.shotsHit / stats.shotsFired) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-6"
      style={{ backgroundColor: 'rgba(8, 10, 14, 0.82)' }}
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md bg-[#141a23] border-2 border-[#475569] shadow-[0_8px_0_#07090d] p-7">
        {phase === 'paused' && (
          <>
            <h2 className="font-display text-3xl font-extrabold tracking-wider text-stone-100 uppercase mb-1">
              Mission Paused
            </h2>
            <p className="text-sm text-stone-400 mb-6">
              Press P or Escape to return to combat.
            </p>
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={onResume}
                className="w-full py-3 bg-amber-600 hover:bg-amber-500 text-stone-950 font-display text-lg font-extrabold tracking-wider uppercase border-2 border-amber-300 cursor-pointer"
              >
                Resume Mission
              </button>
              <button
                type="button"
                data-testid="pause-music-toggle"
                onClick={onToggleMusic}
                className={`w-full py-2.5 font-display text-base font-bold tracking-wider uppercase border cursor-pointer flex items-center justify-center gap-2 ${
                  musicActive
                    ? 'bg-[#1f2937] hover:bg-[#2a374a] text-amber-300 border-amber-500/70'
                    : 'bg-[#161c26] hover:bg-[#202938] text-stone-400 border-stone-600'
                }`}
              >
                {musicActive ? 'Mute Music [N]' : 'Unmute Music [N]'}
              </button>
              <button
                type="button"
                onClick={onRestartFloor}
                className="w-full py-2.5 bg-[#1f2937] hover:bg-[#2a374a] text-stone-100 font-display text-base font-bold tracking-wider uppercase border border-stone-600 cursor-pointer"
              >
                Restart Floor
              </button>
              <button
                type="button"
                onClick={onOpenEditor}
                className="w-full py-2.5 bg-[#1f2937] hover:bg-[#2a374a] text-stone-100 font-display text-base font-bold tracking-wider uppercase border border-stone-600 cursor-pointer"
              >
                Open Level Editor
              </button>
              <button
                type="button"
                onClick={onBackToTitle}
                className="w-full py-2.5 bg-transparent hover:bg-[#1b222d] text-stone-300 font-display text-base font-bold tracking-wider uppercase border border-stone-700 cursor-pointer"
              >
                Title Screen
              </button>
            </div>
          </>
        )}

        {phase === 'level_clear' && stats && (
          <>
            <div className="text-xs font-mono-tabular text-emerald-400 uppercase tracking-wider mb-1">
              Elevator Reached
            </div>
            <h2 className="font-display text-3xl font-extrabold tracking-wider text-stone-100 uppercase mb-2">
              {stats.levelName} Cleared
            </h2>
            <p className="text-sm text-stone-300 mb-5">
              Next destination: <strong className="text-amber-300">{nextLevelName ?? 'Next Floor'}</strong>
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-6">
              <div className="bg-[#0e1218] border border-[#2d3748] p-3">
                <div className="text-[10px] text-stone-400 uppercase tracking-wider">Score</div>
                <div className="font-mono-tabular text-lg font-bold text-amber-400">{stats.score}</div>
              </div>
              <div className="bg-[#0e1218] border border-[#2d3748] p-3">
                <div className="text-[10px] text-stone-400 uppercase tracking-wider">Hostiles</div>
                <div className="font-mono-tabular text-lg font-bold text-stone-100">
                  {stats.kills}/{stats.totalEnemies}
                </div>
              </div>
              <div className="bg-[#0e1218] border border-[#2d3748] p-3">
                <div className="text-[10px] text-stone-400 uppercase tracking-wider">Headshots</div>
                <div className="font-mono-tabular text-lg font-bold text-red-400">
                  {stats.headshots}
                </div>
              </div>
              <div className="bg-[#0e1218] border border-[#2d3748] p-3">
                <div className="text-[10px] text-stone-400 uppercase tracking-wider">Time</div>
                <div className="font-mono-tabular text-lg font-bold text-stone-100">
                  {formatTime(stats.elapsedSeconds)}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <button
                type="button"
                data-start="true"
                onClick={onNextFloor}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-stone-950 font-display text-lg font-extrabold tracking-wider uppercase border-2 border-emerald-300 cursor-pointer"
              >
                Proceed to {nextLevelName ?? 'Next Floor'}
              </button>
              <button
                type="button"
                onClick={onOpenEditor}
                className="w-full py-2.5 bg-[#1f2937] hover:bg-[#2a374a] text-stone-100 font-display text-base font-bold tracking-wider uppercase border border-stone-600 cursor-pointer"
              >
                Open Level Editor
              </button>
            </div>
          </>
        )}

        {phase === 'gameover' && stats && (
          <>
            <div
              className={`text-xs font-mono-tabular uppercase tracking-wider mb-1 ${
                endReason === 'victory' ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {endReason === 'victory' ? 'Citadel Escaped' : 'Agent Down'}
            </div>
            <h2 className="font-display text-3xl font-extrabold tracking-wider text-stone-100 uppercase mb-2">
              {endReason === 'victory' ? 'Mission Accomplished' : 'Mission Failed'}
            </h2>
            <p className="text-sm text-stone-400 mb-5">
              {endReason === 'victory'
                ? 'You cleared every floor and escaped the Iron Citadel.'
                : `Fallen on ${stats.levelName}. Regroup and breach again.`}
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-6">
              <div className="bg-[#0e1218] border border-[#2d3748] p-3">
                <div className="text-[10px] text-stone-400 uppercase tracking-wider">Score</div>
                <div className="font-mono-tabular text-lg font-bold text-amber-400">{stats.score}</div>
              </div>
              <div className="bg-[#0e1218] border border-[#2d3748] p-3">
                <div className="text-[10px] text-stone-400 uppercase tracking-wider">Headshots</div>
                <div className="font-mono-tabular text-lg font-bold text-red-400">
                  {stats.headshots}
                </div>
              </div>
              <div className="bg-[#0e1218] border border-[#2d3748] p-3">
                <div className="text-[10px] text-stone-400 uppercase tracking-wider">Accuracy</div>
                <div className="font-mono-tabular text-lg font-bold text-stone-100">{accuracy}%</div>
              </div>
              <div className="bg-[#0e1218] border border-[#2d3748] p-3">
                <div className="text-[10px] text-stone-400 uppercase tracking-wider">Time</div>
                <div className="font-mono-tabular text-lg font-bold text-stone-100">
                  {formatTime(stats.elapsedSeconds)}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <button
                type="button"
                data-start="true"
                onClick={endReason === 'victory' ? onPlayAgain : onRestartFloor}
                className="w-full py-3 bg-amber-600 hover:bg-amber-500 text-stone-950 font-display text-lg font-extrabold tracking-wider uppercase border-2 border-amber-300 cursor-pointer"
              >
                {endReason === 'victory' ? 'Play Again' : 'Try Again'}
              </button>
              <button
                type="button"
                onClick={onOpenEditor}
                className="w-full py-2.5 bg-[#1f2937] hover:bg-[#2a374a] text-stone-100 font-display text-base font-bold tracking-wider uppercase border border-stone-600 cursor-pointer"
              >
                Build Custom Level
              </button>
              <button
                type="button"
                onClick={onBackToTitle}
                className="w-full py-2.5 bg-transparent hover:bg-[#1b222d] text-stone-300 font-display text-base font-bold tracking-wider uppercase border border-stone-700 cursor-pointer"
              >
                Title Screen
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
