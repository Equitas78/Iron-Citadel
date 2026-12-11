import React, { useState } from 'react';
import { WEAPON_SPECS } from '../game/levels';
import { HudSnapshot } from '../game/types';

export type TouchHoldAction =
  | 'forward'
  | 'backward'
  | 'strafeLeft'
  | 'strafeRight'
  | 'turnLeft'
  | 'turnRight'
  | 'fire';

interface TouchControlsProps {
  hud: HudSnapshot;
  onHoldChange: (action: TouchHoldAction, pressed: boolean) => void;
  onFireTap: () => void;
  onJumpTap: () => void;
  onInteract: () => void;
  onReload: () => void;
  onSwapWeapon: () => void;
}

interface HoldButtonProps {
  action: TouchHoldAction;
  label: string;
  testId: string;
  className: string;
  activeClassName: string;
  onHoldChange: (action: TouchHoldAction, pressed: boolean) => void;
  onPressStart?: () => void;
  children: React.ReactNode;
}

const HoldButton: React.FC<HoldButtonProps> = ({
  action,
  label,
  testId,
  className,
  activeClassName,
  onHoldChange,
  onPressStart,
  children,
}) => {
  const [pressed, setPressed] = useState(false);

  const start = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic event capture errors
    }
    if (!pressed) {
      setPressed(true);
      onHoldChange(action, true);
      onPressStart?.();
    }
  };

  const end = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (pressed) {
      setPressed(false);
      onHoldChange(action, false);
    }
  };

  return (
    <button
      type="button"
      tabIndex={-1}
      data-testid={testId}
      aria-label={label}
      onPointerDown={start}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onContextMenu={(e) => e.preventDefault()}
      className={`touch-none select-none flex items-center justify-center border-2 transition-transform active:scale-95 ${
        pressed ? activeClassName : className
      }`}
    >
      {children}
    </button>
  );
};

export const TouchControls: React.FC<TouchControlsProps> = ({
  hud,
  onHoldChange,
  onFireTap,
  onJumpTap,
  onInteract,
  onReload,
  onSwapWeapon,
}) => {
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
  const canInteract = Boolean(hud.interactPrompt);

  const dpadIdle =
    'bg-[#11161f]/82 border-[#475569]/90 text-stone-100 shadow-[0_3px_0_rgba(9,12,17,0.9)]';
  const dpadActive =
    'bg-amber-600/90 border-amber-300 text-stone-950 shadow-[0_1px_0_#78350f]';

  return (
    <div
      data-testid="touch-controls"
      className="fixed inset-x-0 bottom-0 z-20 pointer-events-none select-none flex items-end justify-between px-3 pb-3 sm:px-5 sm:pb-4"
      style={{
        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
        paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
        paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
      }}
    >
      {/* LEFT THUMB: Movement & Turning Cluster */}
      <div className="pointer-events-auto flex flex-col items-center gap-1.5">
        <div className="grid grid-cols-3 gap-1.5">
          <HoldButton
            action="strafeLeft"
            label="Strafe Left"
            testId="touch-strafe-left"
            className="w-11 h-10 sm:w-12 sm:h-11 bg-[#11161f]/75 border-[#334155] text-stone-300 font-display text-xs font-bold tracking-wider uppercase"
            activeClassName={dpadActive + ' w-11 h-10 sm:w-12 sm:h-11 font-display text-xs font-bold'}
            onHoldChange={onHoldChange}
          >
            SL
          </HoldButton>

          <HoldButton
            action="forward"
            label="Move Forward"
            testId="touch-forward"
            className={`${dpadIdle} w-12 h-11 sm:w-14 sm:h-12`}
            activeClassName={`${dpadActive} w-12 h-11 sm:w-14 sm:h-12`}
            onHoldChange={onHoldChange}
          >
            <svg viewBox="0 0 24 24" className="w-6 h-6 fill-current" aria-hidden="true">
              <path d="M12 5l8 11H4z" />
            </svg>
          </HoldButton>

          <HoldButton
            action="strafeRight"
            label="Strafe Right"
            testId="touch-strafe-right"
            className="w-11 h-10 sm:w-12 sm:h-11 bg-[#11161f]/75 border-[#334155] text-stone-300 font-display text-xs font-bold tracking-wider uppercase"
            activeClassName={dpadActive + ' w-11 h-10 sm:w-12 sm:h-11 font-display text-xs font-bold'}
            onHoldChange={onHoldChange}
          >
            SR
          </HoldButton>

          <HoldButton
            action="turnLeft"
            label="Turn Left"
            testId="touch-turn-left"
            className={`${dpadIdle} w-11 h-12 sm:w-12 sm:h-13`}
            activeClassName={`${dpadActive} w-11 h-12 sm:w-12 sm:h-13`}
            onHoldChange={onHoldChange}
          >
            <svg viewBox="0 0 24 24" className="w-6 h-6 fill-current" aria-hidden="true">
              <path d="M5 12l11-8v16z" />
            </svg>
          </HoldButton>

          <HoldButton
            action="backward"
            label="Move Backward"
            testId="touch-backward"
            className={`${dpadIdle} w-12 h-12 sm:w-14 sm:h-13`}
            activeClassName={`${dpadActive} w-12 h-12 sm:w-14 sm:h-13`}
            onHoldChange={onHoldChange}
          >
            <svg viewBox="0 0 24 24" className="w-6 h-6 fill-current" aria-hidden="true">
              <path d="M12 19L4 8h16z" />
            </svg>
          </HoldButton>

          <HoldButton
            action="turnRight"
            label="Turn Right"
            testId="touch-turn-right"
            className={`${dpadIdle} w-11 h-12 sm:w-12 sm:h-13`}
            activeClassName={`${dpadActive} w-11 h-12 sm:w-12 sm:h-13`}
            onHoldChange={onHoldChange}
          >
            <svg viewBox="0 0 24 24" className="w-6 h-6 fill-current" aria-hidden="true">
              <path d="M19 12L8 4v16z" />
            </svg>
          </HoldButton>
        </div>
      </div>

      {/* RIGHT THUMB: Weapon Readout + Action Row + Primary FIRE Trigger */}
      <div className="pointer-events-auto flex flex-col items-end gap-1.5 sm:gap-2">
        {/* Compact live weapon & ammo readout */}
        <div className="bg-[#11161f]/88 border border-[#3b4657] px-2.5 py-1 flex items-baseline gap-2">
          <span className="font-display text-xs font-bold tracking-wider text-amber-400 uppercase">
            {activeSpec.shortName}
          </span>
          <span
            data-testid="hud-ammo"
            className="font-mono-tabular text-sm font-bold text-stone-100"
          >
            <span className={lowAmmo ? 'text-amber-400' : 'text-stone-100'}>
              {activeMag}
            </span>
            <span className="text-stone-400 text-xs">/{activeReserve}</span>
          </span>
        </div>

        <div className="flex items-end gap-1.5 sm:gap-2">
          {/* Secondary tactical buttons column */}
          <div className="flex flex-col gap-1.5">
            <div className="flex gap-1.5">
              <button
                type="button"
                tabIndex={-1}
                data-testid="touch-jump"
                aria-label="Jump"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onJumpTap();
                }}
                className="touch-none w-10 h-10 sm:w-12 sm:h-11 bg-[#11161f]/82 active:bg-sky-500 border-2 border-sky-500/70 text-sky-300 font-display text-xs font-extrabold tracking-wider uppercase shadow-[0_3px_0_#090c11] active:scale-95 transition-transform"
              >
                JMP
              </button>

              <button
                type="button"
                tabIndex={-1}
                data-testid="touch-use"
                aria-label="Open Door or Activate Exit"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onInteract();
                }}
                className={`touch-none w-10 h-10 sm:w-12 sm:h-11 border-2 font-display text-xs font-extrabold tracking-wider uppercase active:scale-95 transition-transform ${
                  canInteract
                    ? 'bg-amber-500 border-amber-200 text-stone-950 shadow-[0_3px_0_#78350f]'
                    : 'bg-[#11161f]/82 border-[#475569] text-stone-200 shadow-[0_3px_0_#090c11]'
                }`}
              >
                USE
              </button>
            </div>

            <div className="flex gap-1.5">
              <button
                type="button"
                tabIndex={-1}
                data-testid="touch-reload"
                aria-label="Reload Weapon"
                disabled={isReloading || activeMag >= activeSpec.magSize || activeReserve <= 0}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onReload();
                }}
                className="touch-none w-10 h-10 sm:w-12 sm:h-11 bg-[#11161f]/82 active:bg-amber-600/80 disabled:opacity-45 border-2 border-[#475569] text-amber-300 font-display text-xs font-bold tracking-wider uppercase shadow-[0_3px_0_#090c11]"
              >
                {isReloading ? '...' : 'RLD'}
              </button>

              <button
                type="button"
                tabIndex={-1}
                data-testid="touch-swap"
                aria-label="Switch Weapon"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSwapWeapon();
                }}
                className="touch-none w-10 h-10 sm:w-12 sm:h-11 bg-[#11161f]/82 active:bg-amber-600/80 border-2 border-[#475569] text-stone-100 font-display text-xs font-bold tracking-wider uppercase shadow-[0_3px_0_#090c11]"
              >
                GUN
              </button>
            </div>
          </div>

          {/* Primary Heavy FIRE Trigger */}
          <HoldButton
            action="fire"
            label="Fire Weapon"
            testId="touch-fire"
            className="w-20 h-20 sm:w-22 sm:h-22 bg-red-700/90 border-amber-300 text-stone-100 shadow-[0_4px_0_#450a0a] flex-col gap-0.5"
            activeClassName="w-20 h-20 sm:w-22 sm:h-22 bg-amber-500 border-white text-stone-950 shadow-[0_1px_0_#78350f] flex-col gap-0.5"
            onHoldChange={onHoldChange}
            onPressStart={onFireTap}
          >
            <svg viewBox="0 0 24 24" className="w-6 h-6 sm:w-7 sm:h-7 fill-none stroke-current" strokeWidth="2.2" aria-hidden="true">
              <circle cx="12" cy="12" r="6" />
              <line x1="12" y1="2" x2="12" y2="6" />
              <line x1="12" y1="18" x2="12" y2="22" />
              <line x1="2" y1="12" x2="6" y2="12" />
              <line x1="18" y1="12" x2="22" y2="12" />
              <circle cx="12" cy="12" r="1.5" fill="currentColor" />
            </svg>
            <span className="font-display text-sm font-extrabold tracking-widest uppercase leading-none">
              FIRE
            </span>
          </HoldButton>
        </div>
      </div>
    </div>
  );
};
