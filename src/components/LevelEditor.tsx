import React, { useMemo, useRef, useState } from 'react';
import {
  DEFAULT_CEIL_HEIGHT,
  MAX_LEVEL_SIZE,
  MIN_LEVEL_SIZE,
  clearStoredLevels,
  cloneLevel,
  createBlankLevel,
  createTwoFloorLevel,
  ensureLevelHeights,
  getCeilingHeightAt,
  getFloorHeightAt,
  resizeLevel,
  validateLevel,
} from '../game/levels';
import { CardinalDir, LevelData, TileType } from '../game/types';

export type EditorTool =
  | 'floor'
  | 'stone'
  | 'bunker'
  | 'wood'
  | 'banner'
  | 'floor_up'
  | 'floor_down'
  | 'ceil_up'
  | 'ceil_down'
  | 'bridge'
  | 'door'
  | 'secret'
  | 'exit'
  | 'spawn'
  | 'guard'
  | 'enforcer'
  | 'zombie'
  | 'boss'
  | 'medkit'
  | 'ammo'
  | 'treasure';

interface ToolDef {
  id: EditorTool;
  label: string;
  short: string;
  color: string;
  group: 'Structure' | 'Elevation 3D' | 'Interactive' | 'Actors' | 'Pickups';
}

const TOOLS: ToolDef[] = [
  { id: 'stone', label: 'Stone Wall', short: 'S', color: '#6b7280', group: 'Structure' },
  { id: 'bunker', label: 'Blue Bunker', short: 'B', color: '#3b648f', group: 'Structure' },
  { id: 'wood', label: 'Oak Panel', short: 'W', color: '#8b5a34', group: 'Structure' },
  { id: 'banner', label: 'Banner Stone', short: 'R', color: '#991b1b', group: 'Structure' },
  { id: 'floor', label: 'Floor / Erase', short: '·', color: '#1e2430', group: 'Structure' },
  { id: 'floor_up', label: 'Raise Floor (+0.25)', short: 'F+', color: '#0e7490', group: 'Elevation 3D' },
  { id: 'floor_down', label: 'Lower Floor (-0.25)', short: 'F-', color: '#155e75', group: 'Elevation 3D' },
  { id: 'ceil_up', label: 'Raise Ceiling (+0.5)', short: 'C+', color: '#4338ca', group: 'Elevation 3D' },
  { id: 'ceil_down', label: 'Lower Ceiling (-0.5)', short: 'C-', color: '#312e81', group: 'Elevation 3D' },
  { id: 'bridge', label: 'Overhead Catwalk', short: 'BR', color: '#0284c7', group: 'Elevation 3D' },
  { id: 'door', label: 'Sliding Door', short: 'D', color: '#d97706', group: 'Interactive' },
  { id: 'secret', label: 'Secret Wall ([E])', short: '?', color: '#7c3aed', group: 'Interactive' },
  { id: 'exit', label: 'Exit Switch', short: 'X', color: '#16a34a', group: 'Interactive' },
  { id: 'spawn', label: 'Player Spawn', short: 'P', color: '#0284c7', group: 'Actors' },
  { id: 'guard', label: 'Patrol Guard', short: 'G', color: '#a16207', group: 'Actors' },
  { id: 'enforcer', label: 'Heavy Enforcer', short: 'E', color: '#be123c', group: 'Actors' },
  { id: 'zombie', label: 'Zombie (Fast Melee)', short: 'Z', color: '#4d7c0f', group: 'Actors' },
  { id: 'boss', label: 'Iron Overlord (Boss)', short: 'O', color: '#7e22ce', group: 'Actors' },
  { id: 'medkit', label: 'Medkit (+25)', short: '+', color: '#dc2626', group: 'Pickups' },
  { id: 'ammo', label: 'Ammo Crate', short: 'A', color: '#65a30d', group: 'Pickups' },
  { id: 'treasure', label: 'Gold Chalice', short: '$', color: '#eab308', group: 'Pickups' },
];

interface LevelEditorProps {
  levels: LevelData[];
  selectedIndex: number;
  musicEnabled?: boolean;
  muted?: boolean;
  onToggleMusic?: () => void;
  onSelectLevel: (idx: number) => void;
  onUpdateLevels: (next: LevelData[]) => void;
  onPlayLevel: (idx: number) => void;
  onClose: () => void;
}

export function applyEditorTool(
  level: LevelData,
  tx: number,
  ty: number,
  tool: EditorTool
): LevelData {
  // Keep outer perimeter sealed with walls unless painting a wall or exit switch on perimeter
  const isPerimeter =
    tx === 0 || ty === 0 || tx === level.width - 1 || ty === level.height - 1;
  if (
    isPerimeter &&
    tool !== 'stone' &&
    tool !== 'bunker' &&
    tool !== 'wood' &&
    tool !== 'banner' &&
    tool !== 'exit'
  ) {
    return level;
  }

  const next = ensureLevelHeights(cloneLevel(level));
  const cx = tx + 0.5;
  const cy = ty + 0.5;

  const removeEntitiesAt = (x: number, y: number) => {
    next.enemies = next.enemies.filter(
      (e) => Math.floor(e.x) !== x || Math.floor(e.y) !== y
    );
    next.pickups = next.pickups.filter(
      (p) => Math.floor(p.x) !== x || Math.floor(p.y) !== y
    );
  };

  switch (tool) {
    case 'floor':
      next.grid[ty][tx] = TileType.Empty;
      next.floorHeights![ty][tx] = 0;
      next.ceilingHeights![ty][tx] = DEFAULT_CEIL_HEIGHT;
      next.bridges = (next.bridges ?? []).filter(
        (b) => !(tx >= b.x1 && tx < b.x2 && ty >= b.y1 && ty < b.y2)
      );
      removeEntitiesAt(tx, ty);
      break;
    case 'floor_up': {
      next.grid[ty][tx] = TileType.Empty;
      const raised = Math.min(2.5, Math.round((getFloorHeightAt(next, tx, ty) + 0.25) * 100) / 100);
      next.floorHeights![ty][tx] = raised;
      next.ceilingHeights![ty][tx] = Math.max(
        getCeilingHeightAt(next, tx, ty),
        raised + 1.65
      );
      break;
    }
    case 'floor_down': {
      next.grid[ty][tx] = TileType.Empty;
      const lowered = Math.max(-1.0, Math.round((getFloorHeightAt(next, tx, ty) - 0.25) * 100) / 100);
      next.floorHeights![ty][tx] = lowered;
      break;
    }
    case 'ceil_up': {
      const fz = getFloorHeightAt(next, tx, ty);
      const curC = getCeilingHeightAt(next, tx, ty);
      next.ceilingHeights![ty][tx] = Math.min(4.5, Math.max(fz + 1.25, Math.round((curC + 0.5) * 100) / 100));
      break;
    }
    case 'ceil_down': {
      const fz = getFloorHeightAt(next, tx, ty);
      const curC = getCeilingHeightAt(next, tx, ty);
      next.ceilingHeights![ty][tx] = Math.max(fz + 1.25, Math.round((curC - 0.5) * 100) / 100);
      break;
    }
    case 'bridge': {
      next.grid[ty][tx] = TileType.Empty;
      const bridges = next.bridges ?? [];
      const existingIdx = bridges.findIndex(
        (b) => tx >= b.x1 && tx < b.x2 && ty >= b.y1 && ty < b.y2
      );
      if (existingIdx >= 0) {
        bridges.splice(existingIdx, 1);
      } else {
        const fz = getFloorHeightAt(next, tx, ty);
        const topZ = Math.round((fz + 1.5) * 100) / 100;
        bridges.push({
          id: `br-${tx}-${ty}-${Date.now()}`,
          x1: tx,
          y1: ty,
          x2: tx + 1,
          y2: ty + 1,
          topZ,
          thickness: 0.16,
          railingSides: ['N', 'S'],
        });
        next.ceilingHeights![ty][tx] = Math.max(
          getCeilingHeightAt(next, tx, ty),
          topZ + 1.85
        );
      }
      next.bridges = bridges;
      break;
    }
    case 'stone':
      next.grid[ty][tx] = TileType.StoneWall;
      removeEntitiesAt(tx, ty);
      break;
    case 'bunker':
      next.grid[ty][tx] = TileType.BlueBunker;
      removeEntitiesAt(tx, ty);
      break;
    case 'wood':
      next.grid[ty][tx] = TileType.WoodPanel;
      removeEntitiesAt(tx, ty);
      break;
    case 'banner':
      next.grid[ty][tx] = TileType.BannerStone;
      removeEntitiesAt(tx, ty);
      break;
    case 'door':
      next.grid[ty][tx] = TileType.Door;
      removeEntitiesAt(tx, ty);
      break;
    case 'secret':
      next.grid[ty][tx] = TileType.SecretWall;
      removeEntitiesAt(tx, ty);
      break;
    case 'exit':
      next.grid[ty][tx] = TileType.ExitSwitch;
      removeEntitiesAt(tx, ty);
      break;
    case 'spawn':
      next.grid[ty][tx] = TileType.Empty;
      removeEntitiesAt(tx, ty);
      next.playerSpawn = { x: cx, y: cy, dir: next.playerSpawn.dir };
      break;
    case 'guard':
    case 'enforcer':
    case 'zombie':
    case 'boss':
      next.grid[ty][tx] = TileType.Empty;
      removeEntitiesAt(tx, ty);
      next.enemies.push({
        id: `${next.id}-${tool}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        kind: tool,
        x: cx,
        y: cy,
      });
      break;
    case 'medkit':
    case 'ammo':
    case 'treasure':
      next.grid[ty][tx] = TileType.Empty;
      removeEntitiesAt(tx, ty);
      next.pickups.push({
        id: `${next.id}-${tool}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        kind: tool,
        x: cx,
        y: cy,
      });
      break;
  }

  return next;
}

export const LevelEditor: React.FC<LevelEditorProps> = ({
  levels,
  selectedIndex,
  musicEnabled = true,
  muted = false,
  onToggleMusic,
  onSelectLevel,
  onUpdateLevels,
  onPlayLevel,
  onClose,
}) => {
  const musicActive = musicEnabled && !muted;
  const [activeTool, setActiveTool] = useState<EditorTool>('stone');
  const [isPainting, setIsPainting] = useState(false);
  const [paintButton, setPaintButton] = useState<number>(0);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const safeIdx = Math.min(Math.max(0, selectedIndex), levels.length - 1);
  const level = levels[safeIdx];
  const validation = useMemo(() => validateLevel(level), [level]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 2400);
  };

  const updateCurrentLevel = (updated: LevelData) => {
    const next = levels.map((lv, i) => (i === safeIdx ? updated : lv));
    onUpdateLevels(next);
  };

  const paintCell = (tx: number, ty: number, button: number) => {
    const toolToUse: EditorTool = button === 2 ? 'floor' : activeTool;
    const updated = applyEditorTool(level, tx, ty, toolToUse);
    if (updated !== level) {
      updateCurrentLevel(updated);
    }
  };

  const handleResizeLevel = (nextW: number, nextH: number) => {
    if (!Number.isFinite(nextW) || !Number.isFinite(nextH)) return;
    const clampedW = Math.max(
      MIN_LEVEL_SIZE,
      Math.min(MAX_LEVEL_SIZE, Math.round(nextW))
    );
    const clampedH = Math.max(
      MIN_LEVEL_SIZE,
      Math.min(MAX_LEVEL_SIZE, Math.round(nextH))
    );
    if (clampedW === level.width && clampedH === level.height) return;
    const resized = resizeLevel(level, clampedW, clampedH);
    updateCurrentLevel(resized);
    showNotice(`Map resized to ${clampedW}×${clampedH}`);
  };

  const handleAddLevel = () => {
    const created = createBlankLevel(levels.length + 1, 16, 16, 'stone');
    const next = [...levels, created];
    onUpdateLevels(next);
    onSelectLevel(next.length - 1);
    showNotice(`Created ${created.name}`);
  };

  const handleAddTwoFloorLevel = () => {
    const created = createTwoFloorLevel(levels.length + 1, 'stone');
    const next = [...levels, created];
    onUpdateLevels(next);
    onSelectLevel(next.length - 1);
    showNotice(`Created ${created.name} (2-Story)`);
  };

  const handleDuplicateLevel = () => {
    const copy = cloneLevel(level);
    copy.id = `custom-${Date.now()}`;
    copy.name = `${level.name} Copy`;
    const next = [...levels, copy];
    onUpdateLevels(next);
    onSelectLevel(next.length - 1);
    showNotice(`Duplicated to ${copy.name}`);
  };

  const handleDeleteLevel = () => {
    if (levels.length <= 1) {
      showNotice('Cannot delete the only remaining floor.');
      return;
    }
    const next = levels.filter((_, i) => i !== safeIdx);
    onUpdateLevels(next);
    onSelectLevel(Math.max(0, safeIdx - 1));
    showNotice('Floor deleted.');
  };

  const handleResetDefaults = () => {
    const defaults = clearStoredLevels();
    onUpdateLevels(defaults);
    onSelectLevel(0);
    showNotice('Restored all 6 default campaign floors.');
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(levels, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'iron-citadel-levels.json';
    a.click();
    URL.revokeObjectURL(url);
    showNotice('Exported campaign JSON.');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (Array.isArray(parsed) && parsed.length > 0 && parsed[0].grid) {
          onUpdateLevels(parsed as LevelData[]);
          onSelectLevel(0);
          showNotice(`Imported ${parsed.length} floors.`);
        } else {
          showNotice('Invalid level file format.');
        }
      } catch {
        showNotice('Could not parse JSON file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const spawnArrow: Record<CardinalDir, string> = {
    N: '↑',
    E: '→',
    S: '↓',
    W: '←',
  };

  const groups: ToolDef['group'][] = [
    'Structure',
    'Elevation 3D',
    'Interactive',
    'Actors',
    'Pickups',
  ];

  return (
    <div
      className="fixed inset-0 z-40 bg-[#0d1117] text-stone-100 flex flex-col"
      onMouseUp={() => setIsPainting(false)}
      onMouseLeave={() => setIsPainting(false)}
    >
      {/* Top Editor Command Strip */}
      <div className="h-14 px-5 bg-[#131923] border-b border-[#2a3444] flex items-center justify-between gap-6 shrink-0">
        <div className="flex items-center gap-4 min-w-0">
          <h1 className="font-display text-xl font-extrabold tracking-wider uppercase text-amber-400 whitespace-nowrap shrink-0">
            Level Builder 3D
          </h1>
          <span className="text-stone-600" aria-hidden="true">/</span>
          <div className="flex items-center gap-3 text-xs text-stone-400 font-mono-tabular truncate">
            <span data-testid="editor-grid-size">{level.width}×{level.height} Grid</span>
            <span aria-hidden="true">·</span>
            <span data-testid="editor-door-count">{validation.doorCount} Doors</span>
            <span aria-hidden="true">·</span>
            <span data-testid="editor-secret-count">{validation.secretCount} Secrets</span>
            <span aria-hidden="true">·</span>
            <span>{(level.bridges ?? []).length} Bridges</span>
            <span aria-hidden="true">·</span>
            <span data-testid="editor-exit-count">{validation.exitCount} Exits</span>
            <span aria-hidden="true">·</span>
            <span data-testid="editor-enemy-count">
              {validation.guardCount} Guards · {validation.enforcerCount} Enforcers ·{' '}
              {validation.zombieCount} Zombies
              {validation.bossCount > 0 ? ` · ${validation.bossCount} Boss` : ''}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {notice && (
            <span className="text-xs text-amber-300 font-medium mr-2 whitespace-nowrap">
              {notice}
            </span>
          )}
          {onToggleMusic && (
            <button
              type="button"
              data-testid="editor-music-toggle"
              onClick={onToggleMusic}
              className={`px-3 py-2 border font-display text-xs font-bold tracking-wider uppercase cursor-pointer whitespace-nowrap shrink-0 ${
                musicActive
                  ? 'bg-[#1c2432] hover:bg-[#263144] border-amber-500/70 text-amber-300'
                  : 'bg-[#141922] hover:bg-[#1e2634] border-stone-600 text-stone-400'
              }`}
            >
              {musicActive ? 'Music: On' : 'Music: Muted'}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-[#1c2432] hover:bg-[#263144] border border-stone-600 text-stone-200 font-display text-sm font-bold tracking-wider uppercase cursor-pointer whitespace-nowrap shrink-0"
          >
            Back to Title
          </button>
          <button
            type="button"
            data-testid="editor-play-btn"
            disabled={!validation.valid}
            onClick={() => onPlayLevel(safeIdx)}
            className="px-5 py-2 bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-stone-950 font-display text-sm font-extrabold tracking-wider uppercase border-2 border-amber-300 cursor-pointer whitespace-nowrap shrink-0"
          >
            Play This Level
          </button>
        </div>
      </div>

      {/* Main 3-Column Editor Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* LEFT SIDEBAR: Floors & Level Properties */}
        <aside className="w-64 bg-[#11161f] border-r border-[#273140] p-4 flex flex-col gap-5 overflow-y-auto shrink-0">
          <div>
            <div className="flex items-center justify-between gap-1 mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                Campaign Floors
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="editor-add-2floor-btn"
                  onClick={handleAddTwoFloorLevel}
                  title="Create a ready-to-play Two-Floor map with stairs & 2F balconies"
                  className="px-1.5 py-1 text-[11px] font-bold bg-amber-600/20 hover:bg-amber-600 hover:text-stone-950 border border-amber-500/70 text-amber-300 cursor-pointer whitespace-nowrap"
                >
                  + 2-Floor
                </button>
                <button
                  type="button"
                  onClick={handleAddLevel}
                  className="px-1.5 py-1 text-[11px] font-bold bg-[#1f2937] hover:bg-amber-600 hover:text-stone-950 border border-stone-600 text-stone-200 cursor-pointer whitespace-nowrap"
                >
                  + Flat
                </button>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              {levels.map((lv, idx) => (
                <button
                  key={lv.id}
                  type="button"
                  onClick={() => onSelectLevel(idx)}
                  className={`w-full text-left px-3 py-2 text-xs font-medium border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                    idx === safeIdx
                      ? 'bg-[#202b3c] border-amber-500 text-stone-100'
                      : 'bg-[#151c27] border-[#252f3e] text-stone-400 hover:text-stone-200'
                  }`}
                >
                  <span className="truncate">{lv.name}</span>
                  <span className="font-mono-tabular text-[10px] text-stone-500 shrink-0">
                    #{idx + 1}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-[#242e3d] pt-4 flex flex-col gap-3">
            <div>
              <label
                htmlFor="level-name-input"
                className="block text-xs font-medium text-stone-400 mb-1"
              >
                Floor Name
              </label>
              <input
                id="level-name-input"
                type="text"
                value={level.name}
                onChange={(e) => {
                  const updated = cloneLevel(level);
                  updated.name = e.target.value;
                  updateCurrentLevel(updated);
                }}
                className="w-full px-2.5 py-1.5 bg-[#0b0e14] border border-[#334155] text-sm text-stone-100 focus:outline-none focus:border-amber-500"
              />
            </div>

            {/* Map Size (Width x Height) Resizer */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-stone-400">
                  Map Size ({MIN_LEVEL_SIZE}–{MAX_LEVEL_SIZE})
                </span>
                <span className="font-mono-tabular text-[11px] text-amber-300 font-bold">
                  {level.width}×{level.height}
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-1">
                  <span className="w-11 text-[11px] font-medium text-stone-400 shrink-0">
                    Width
                  </span>
                  <button
                    type="button"
                    data-testid="editor-width-dec"
                    disabled={level.width <= MIN_LEVEL_SIZE}
                    onClick={() => handleResizeLevel(level.width - 2, level.height)}
                    className="px-2 py-1 text-xs font-mono-tabular font-bold bg-[#18202c] hover:bg-[#232f42] disabled:opacity-35 border border-[#2d384a] text-stone-200 cursor-pointer"
                  >
                    -2
                  </button>
                  <input
                    type="number"
                    data-testid="editor-width-input"
                    aria-label="Level Width"
                    min={MIN_LEVEL_SIZE}
                    max={MAX_LEVEL_SIZE}
                    value={level.width}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      if (!Number.isNaN(val)) {
                        handleResizeLevel(val, level.height);
                      }
                    }}
                    className="w-full min-w-0 px-1.5 py-1 bg-[#0b0e14] border border-[#334155] text-center font-mono-tabular text-xs text-stone-100 focus:outline-none focus:border-amber-500"
                  />
                  <button
                    type="button"
                    data-testid="editor-width-inc"
                    disabled={level.width >= MAX_LEVEL_SIZE}
                    onClick={() => handleResizeLevel(level.width + 2, level.height)}
                    className="px-2 py-1 text-xs font-mono-tabular font-bold bg-[#18202c] hover:bg-amber-600 hover:text-stone-950 disabled:opacity-35 border border-[#2d384a] text-amber-300 cursor-pointer"
                  >
                    +2
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <span className="w-11 text-[11px] font-medium text-stone-400 shrink-0">
                    Height
                  </span>
                  <button
                    type="button"
                    data-testid="editor-height-dec"
                    disabled={level.height <= MIN_LEVEL_SIZE}
                    onClick={() => handleResizeLevel(level.width, level.height - 2)}
                    className="px-2 py-1 text-xs font-mono-tabular font-bold bg-[#18202c] hover:bg-[#232f42] disabled:opacity-35 border border-[#2d384a] text-stone-200 cursor-pointer"
                  >
                    -2
                  </button>
                  <input
                    type="number"
                    data-testid="editor-height-input"
                    aria-label="Level Height"
                    min={MIN_LEVEL_SIZE}
                    max={MAX_LEVEL_SIZE}
                    value={level.height}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      if (!Number.isNaN(val)) {
                        handleResizeLevel(level.width, val);
                      }
                    }}
                    className="w-full min-w-0 px-1.5 py-1 bg-[#0b0e14] border border-[#334155] text-center font-mono-tabular text-xs text-stone-100 focus:outline-none focus:border-amber-500"
                  />
                  <button
                    type="button"
                    data-testid="editor-height-inc"
                    disabled={level.height >= MAX_LEVEL_SIZE}
                    onClick={() => handleResizeLevel(level.width, level.height + 2)}
                    className="px-2 py-1 text-xs font-mono-tabular font-bold bg-[#18202c] hover:bg-amber-600 hover:text-stone-950 disabled:opacity-35 border border-[#2d384a] text-amber-300 cursor-pointer"
                  >
                    +2
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1 mt-0.5">
                  {(
                    [
                      [16, 16],
                      [24, 20],
                      [32, 24],
                      [40, 32],
                    ] as const
                  ).map(([pw, ph]) => {
                    const active = level.width === pw && level.height === ph;
                    return (
                      <button
                        key={`${pw}x${ph}`}
                        type="button"
                        data-testid={`editor-size-preset-${pw}x${ph}`}
                        onClick={() => handleResizeLevel(pw, ph)}
                        className={`py-1 text-[10px] font-mono-tabular font-bold border cursor-pointer ${
                          active
                            ? 'bg-amber-600/25 border-amber-500 text-amber-300'
                            : 'bg-[#141a24] border-[#2a3444] text-stone-400 hover:text-stone-200 hover:border-stone-500'
                        }`}
                      >
                        {pw}×{ph}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-stone-400 mb-1">
                Atmosphere Theme
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(['stone', 'bunker'] as const).map((theme) => (
                  <button
                    key={theme}
                    type="button"
                    onClick={() => {
                      const updated = cloneLevel(level);
                      updated.theme = theme;
                      updateCurrentLevel(updated);
                    }}
                    className={`py-1.5 text-xs font-semibold border cursor-pointer capitalize ${
                      level.theme === theme
                        ? 'bg-[#253246] border-amber-500 text-amber-300'
                        : 'bg-[#141a24] border-[#2a3444] text-stone-400'
                    }`}
                  >
                    {theme === 'stone' ? 'Stone Hall' : 'Bunker Steel'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-stone-400 mb-1">
                Spawn Facing Direction
              </span>
              <div className="grid grid-cols-4 gap-1">
                {(['N', 'E', 'S', 'W'] as CardinalDir[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      const updated = cloneLevel(level);
                      updated.playerSpawn.dir = d;
                      updateCurrentLevel(updated);
                    }}
                    className={`py-1.5 text-xs font-mono-tabular font-bold border cursor-pointer ${
                      level.playerSpawn.dir === d
                        ? 'bg-sky-700 border-sky-400 text-white'
                        : 'bg-[#141a24] border-[#2a3444] text-stone-400'
                    }`}
                  >
                    {d} {spawnArrow[d]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="border-t border-[#242e3d] pt-4 flex flex-col gap-2">
            <button
              type="button"
              onClick={handleDuplicateLevel}
              className="w-full py-1.5 text-xs font-medium bg-[#18202c] hover:bg-[#232f42] border border-[#2d384a] text-stone-200 cursor-pointer"
            >
              Duplicate Floor
            </button>
            <button
              type="button"
              onClick={handleDeleteLevel}
              className="w-full py-1.5 text-xs font-medium bg-[#18202c] hover:bg-red-950/60 border border-[#2d384a] text-red-300 cursor-pointer"
            >
              Delete Floor
            </button>
            <div className="grid grid-cols-2 gap-1.5 mt-1">
              <button
                type="button"
                onClick={handleExportJson}
                className="py-1.5 text-xs font-medium bg-[#18202c] hover:bg-[#232f42] border border-[#2d384a] text-stone-300 cursor-pointer"
              >
                Export JSON
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="py-1.5 text-xs font-medium bg-[#18202c] hover:bg-[#232f42] border border-[#2d384a] text-stone-300 cursor-pointer"
              >
                Import JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                onChange={handleImportJson}
                className="hidden"
              />
            </div>
            <button
              type="button"
              onClick={handleResetDefaults}
              className="w-full py-1.5 mt-1 text-xs font-medium text-stone-400 hover:text-stone-200 border border-[#242e3d] cursor-pointer"
            >
              Reset Default Floors
            </button>
          </div>
        </aside>

        {/* CENTER: Interactive 2D Tile Map Grid */}
        <main className="flex-1 min-w-0 flex overflow-auto p-6 bg-[#0b0e14]">
          <div className="m-auto flex flex-col items-center">
            <div className="mb-3 flex items-center gap-4 text-xs text-stone-400 whitespace-nowrap">
              <span>Left-click &amp; drag to paint</span>
              <span aria-hidden="true">·</span>
              <span>Right-click to erase to floor</span>
              <span aria-hidden="true">·</span>
              <span>Secret Walls (?) blend into adjacent walls &amp; open with [E]</span>
            </div>

            <div
              data-testid="editor-grid"
              onContextMenu={(e) => e.preventDefault()}
              className="grid border-2 border-[#3b4657] bg-[#080a0f] shadow-2xl"
              style={{
                gridTemplateColumns: `repeat(${level.width}, ${
                  Math.max(level.width, level.height) >= 30
                    ? '19px'
                    : Math.max(level.width, level.height) >= 22
                      ? '23px'
                      : 'minmax(26px, 32px)'
                })`,
                gridTemplateRows: `repeat(${level.height}, ${
                  Math.max(level.width, level.height) >= 30
                    ? '19px'
                    : Math.max(level.width, level.height) >= 22
                      ? '23px'
                      : 'minmax(26px, 32px)'
                })`,
              }}
            >
            {level.grid.map((row, ty) =>
              row.map((tile, tx) => {
                const isSpawn =
                  Math.floor(level.playerSpawn.x) === tx &&
                  Math.floor(level.playerSpawn.y) === ty;
                const enemy = level.enemies.find(
                  (e) => Math.floor(e.x) === tx && Math.floor(e.y) === ty
                );
                const pickup = level.pickups.find(
                  (p) => Math.floor(p.x) === tx && Math.floor(p.y) === ty
                );
                const floorH = getFloorHeightAt(level, tx, ty);
                const ceilH = getCeilingHeightAt(level, tx, ty);
                const hasBridge = (level.bridges ?? []).some(
                  (b) => tx >= b.x1 && tx < b.x2 && ty >= b.y1 && ty < b.y2
                );

                let bg = '#151a23';
                let label = '';
                let textClass = 'text-stone-100';

                if (tile === TileType.Empty) {
                  if (floorH >= 1.45) {
                    bg = '#2c4d5e';
                  } else if (floorH >= 0.7) {
                    bg = '#244154';
                  } else if (floorH >= 0.45) {
                    bg = '#1e3545';
                  } else if (floorH >= 0.2) {
                    bg = '#1a2a38';
                  } else if (floorH <= -0.2) {
                    bg = '#0f131d';
                  }
                } else if (tile === TileType.StoneWall) {
                  bg = '#596270';
                } else if (tile === TileType.BlueBunker) {
                  bg = '#2d4f73';
                } else if (tile === TileType.WoodPanel) {
                  bg = '#784c2b';
                } else if (tile === TileType.BannerStone) {
                  bg = '#8f2424';
                  label = '⚑';
                } else if (tile === TileType.Door) {
                  bg = '#b45309';
                  label = 'D';
                } else if (tile === TileType.SecretWall) {
                  bg = '#6d28d9';
                  label = '?';
                  textClass = 'text-amber-200 font-extrabold';
                } else if (tile === TileType.ExitSwitch) {
                  bg = '#15803d';
                  label = 'EXIT';
                  textClass = 'text-[9px] text-emerald-100';
                }

                if (isSpawn) {
                  bg = '#0369a1';
                  label = `P${spawnArrow[level.playerSpawn.dir]}`;
                } else if (enemy) {
                  bg =
                    enemy.kind === 'boss'
                      ? '#7e22ce'
                      : enemy.kind === 'enforcer'
                        ? '#9f1239'
                        : enemy.kind === 'zombie'
                          ? '#4d7c0f'
                          : '#854d0e';
                  label =
                    enemy.kind === 'boss'
                      ? 'BOSS'
                      : enemy.kind === 'enforcer'
                        ? 'E'
                        : enemy.kind === 'zombie'
                          ? 'Z'
                          : 'G';
                  if (enemy.kind === 'boss') {
                    textClass = 'text-[9px] text-amber-200 font-extrabold';
                  } else if (enemy.kind === 'zombie') {
                    textClass = 'text-lime-100 font-extrabold';
                  }
                } else if (pickup) {
                  bg = '#1e293b';
                  label =
                    pickup.kind === 'medkit'
                      ? '+'
                      : pickup.kind === 'ammo'
                        ? 'A'
                        : '$';
                  textClass =
                    pickup.kind === 'medkit'
                      ? 'text-red-400 font-extrabold'
                      : pickup.kind === 'ammo'
                        ? 'text-lime-400 font-bold'
                        : 'text-amber-300 font-bold';
                } else if (tile === TileType.Empty && hasBridge) {
                  label = '2F';
                  textClass = 'text-[9px] text-amber-300 font-extrabold';
                } else if (tile === TileType.Empty && Math.abs(floorH) >= 0.05) {
                  label = floorH >= 1.45 ? '2F' : `${floorH > 0 ? '+' : ''}${floorH.toFixed(1)}`;
                  textClass =
                    floorH >= 1.45
                      ? 'text-[9px] text-amber-200 font-extrabold'
                      : 'text-[9px] text-cyan-200/85 font-semibold';
                }

                const highCeil = tile === TileType.Empty && ceilH > DEFAULT_CEIL_HEIGHT + 0.4;

                return (
                  <button
                    key={`${tx}-${ty}`}
                    type="button"
                    aria-label={`Tile ${tx},${ty}`}
                    title={`(${tx},${ty}) Floor ${floorH.toFixed(2)}m · Ceil ${ceilH.toFixed(2)}m${tile === TileType.SecretWall ? ' · Secret Push-Wall ([E] to open)' : ''}${hasBridge ? ' · Overhead Bridge' : ''}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setIsPainting(true);
                      setPaintButton(e.button);
                      paintCell(tx, ty, e.button);
                    }}
                    onMouseEnter={() => {
                      if (
                        isPainting &&
                        activeTool !== 'floor_up' &&
                        activeTool !== 'floor_down' &&
                        activeTool !== 'ceil_up' &&
                        activeTool !== 'ceil_down' &&
                        activeTool !== 'bridge'
                      ) {
                        paintCell(tx, ty, paintButton);
                      }
                    }}
                    className={`relative w-full h-full border flex items-center justify-center font-mono-tabular ${
                      Math.max(level.width, level.height) >= 30 ? 'text-[10px]' : 'text-xs'
                    } font-bold leading-none hover:brightness-125 cursor-crosshair ${
                      tile === TileType.SecretWall
                        ? 'border-violet-300/90 border-dashed'
                        : hasBridge
                          ? 'border-sky-400/90'
                          : highCeil
                            ? 'border-indigo-400/35'
                            : 'border-[#0f131b]/70'
                    } ${textClass}`}
                    style={{ backgroundColor: bg }}
                  >
                    {label}
                  </button>
                );
              })
            )}
            </div>

            {/* Validation Feedback Line */}
            <div className="mt-4 text-xs font-medium min-h-[20px]">
              {validation.errors.length > 0 ? (
                <span className="text-red-400">{validation.errors[0]}</span>
              ) : validation.warnings.length > 0 ? (
                <span className="text-amber-400">{validation.warnings[0]}</span>
              ) : (
                <span className="text-emerald-400">
                  Level valid — Exit links to{' '}
                  {safeIdx + 1 < levels.length
                    ? levels[safeIdx + 1].name
                    : 'Campaign Victory'}
                </span>
              )}
            </div>
          </div>
        </main>

        {/* RIGHT SIDEBAR: Brush Palette */}
        <aside className="w-64 bg-[#11161f] border-l border-[#273140] p-4 flex flex-col gap-5 overflow-y-auto shrink-0">
          {groups.map((grp) => (
            <div key={grp}>
              <div className="text-xs font-bold uppercase tracking-wider text-stone-400 mb-2">
                {grp}
              </div>
              <div className="flex flex-col gap-1.5">
                {TOOLS.filter((t) => t.group === grp).map((tool) => {
                  const selected = activeTool === tool.id;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => setActiveTool(tool.id)}
                      aria-pressed={selected}
                      className={`w-full px-3 py-2 border text-left flex items-center gap-3 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#202b3c] border-amber-500 text-stone-100'
                          : 'bg-[#151c27] border-[#252f3e] text-stone-300 hover:border-stone-500'
                      }`}
                    >
                      <span
                        className="w-6 h-6 shrink-0 border border-black/50 flex items-center justify-center font-mono-tabular text-xs font-bold text-white"
                        style={{ backgroundColor: tool.color }}
                      >
                        {tool.short}
                      </span>
                      <span className="text-xs font-medium truncate">
                        {tool.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </aside>
      </div>
    </div>
  );
};
