import { isWallTile } from './levels';
import { getTileAt, hasLineOfSight } from './raycast';
import { GameState, LevelData, TileType } from './types';

export interface StaticLamp {
  tx: number;
  ty: number;
  x: number;
  y: number;
  r: number;
  g: number;
  b: number;
  radius: number;
}

export interface DynamicLight {
  x: number;
  y: number;
  r: number;
  g: number;
  b: number;
  radius: number;
  invRadiusSq: number;
}

export interface LevelLightmap {
  levelId: string;
  width: number;
  height: number;
  subDiv: number; // 4 samples per tile
  gridW: number;
  gridH: number;
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  lamps: StaticLamp[];
  /** Quick O(1) lookup: 1 if tile (tx, ty) has an overhead ceiling lamp fixture */
  lampTiles: Uint8Array;
}

const EMPTY_DOORS = new Map();

/**
 * Deterministically places rhythmic overhead corridor lamps on open floor tiles
 * and precomputes a wall-occluded 4x4 sub-tile RGB lightmap for O(1) smooth illumination.
 */
export function buildLevelLightmap(level: LevelData): LevelLightmap {
  const subDiv = 4;
  const gridW = level.width * subDiv;
  const gridH = level.height * subDiv;
  const r = new Float32Array(gridW * gridH);
  const g = new Float32Array(gridW * gridH);
  const b = new Float32Array(gridW * gridH);
  const lampTiles = new Uint8Array(level.width * level.height);
  const lamps: StaticLamp[] = [];

  const isBunker = level.theme === 'bunker';
  // Warm fortress torch-amber vs cool tactical bunker steel-white
  const lampR = isBunker ? 0.52 : 0.72;
  const lampG = isBunker ? 0.62 : 0.56;
  const lampB = isBunker ? 0.76 : 0.34;
  const lampRadius = isBunker ? 6.0 : 5.8;

  // Base ambient light so dark corners stay atmospheric but always clearly readable
  const ambR = isBunker ? 0.56 : 0.58;
  const ambG = isBunker ? 0.62 : 0.56;
  const ambB = isBunker ? 0.70 : 0.52;

  // 1. Place ceiling lamps cleanly on open tiles spaced ~3 tiles apart, plus near player spawn & exit
  const tryAddLamp = (tx: number, ty: number, minDist = 2.6) => {
    if (tx <= 0 || ty <= 0 || tx >= level.width - 1 || ty >= level.height - 1) return;
    if (level.grid[ty][tx] !== TileType.Empty) return;
    const cx = tx + 0.5;
    const cy = ty + 0.5;
    for (const existing of lamps) {
      if (Math.hypot(existing.x - cx, existing.y - cy) < minDist) return;
    }
    lampTiles[ty * level.width + tx] = 1;
    lamps.push({
      tx,
      ty,
      x: cx,
      y: cy,
      r: lampR,
      g: lampG,
      b: lampB,
      radius: lampRadius,
    });
  };

  // Guarantee a welcoming overhead lamp visible right down the spawn foyer ceiling
  tryAddLamp(Math.floor(level.playerSpawn.x) + 2, Math.floor(level.playerSpawn.y), 0.1);
  tryAddLamp(Math.floor(level.playerSpawn.x) + 1, Math.floor(level.playerSpawn.y), 2.0);

  for (let ty = 1; ty < level.height - 1; ty++) {
    for (let tx = 1; tx < level.width - 1; tx++) {
      if (level.grid[ty][tx] !== TileType.Empty) continue;
      if ((tx + ty) % 3 === 0 || (tx % 4 === 2 && ty % 4 === 2)) {
        tryAddLamp(tx, ty, 2.85);
      }
    }
  }

  // Ensure any isolated open pocket still gets a light source
  for (let ty = 1; ty < level.height - 1; ty++) {
    for (let tx = 1; tx < level.width - 1; tx++) {
      if (level.grid[ty][tx] === TileType.Empty) {
        tryAddLamp(tx, ty, 3.8);
      }
    }
  }

  // 2. Precompute shadow-accurate lightmap at 4x4 sub-tile resolution
  // Wall cells sample slightly outward so wall faces never sample pure black interior!
  for (let gy = 0; gy < gridH; gy++) {
    const wy = (gy + 0.5) / subDiv;
    const ty = Math.floor(wy);
    for (let gx = 0; gx < gridW; gx++) {
      const wx = (gx + 0.5) / subDiv;
      const tx = Math.floor(wx);
      const idx = gy * gridW + gx;

      // Subtle ambient occlusion near surrounding solid wall tiles
      let wallNeighbors = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (ox === 0 && oy === 0) continue;
          if (isWallTile(getTileAt(level, tx + ox, ty + oy))) {
            wallNeighbors++;
          }
        }
      }
      const ao = 1 - Math.min(0.24, wallNeighbors * 0.032);

      let lr = ambR * ao;
      let lg = ambG * ao;
      let lb = ambB * ao;

      // Skip LOS occlusion check inside solid wall cores (edges sample nearby air)
      const tileHere = getTileAt(level, tx, ty);
      if (!isWallTile(tileHere)) {
        for (let i = 0; i < lamps.length; i++) {
          const lp = lamps[i];
          const dx = wx - lp.x;
          const dy = wy - lp.y;
          const distSq = dx * dx + dy * dy;
          if (distSq >= lp.radius * lp.radius) continue;

          // True line-of-sight shadow check so corridor lamps never bleed through walls
          if (
            distSq > 0.36 &&
            !hasLineOfSight(level, EMPTY_DOORS, lp.x, lp.y, wx, wy)
          ) {
            continue;
          }

          const dist = Math.sqrt(distSq);
          const t = 1 - dist / lp.radius;
          const falloff = t * t;
          lr += lp.r * falloff;
          lg += lp.g * falloff;
          lb += lp.b * falloff;
        }
      }

      r[idx] = Math.min(1.45, lr);
      g[idx] = Math.min(1.45, lg);
      b[idx] = Math.min(1.45, lb);
    }
  }

  return {
    levelId: `${level.id}:${level.name}:${level.width}x${level.height}`,
    width: level.width,
    height: level.height,
    subDiv,
    gridW,
    gridH,
    r,
    g,
    b,
    lamps,
    lampTiles,
  };
}

/**
 * Fast O(1) bilinear lookup into the precomputed static corridor lightmap.
 */
export function sampleLightmap(
  lm: LevelLightmap,
  wx: number,
  wy: number,
  out: [number, number, number]
): void {
  const gx = wx * lm.subDiv - 0.5;
  const gy = wy * lm.subDiv - 0.5;
  const x0 = Math.max(0, Math.min(lm.gridW - 2, Math.floor(gx)));
  const y0 = Math.max(0, Math.min(lm.gridH - 2, Math.floor(gy)));
  const fx = Math.max(0, Math.min(1, gx - x0));
  const fy = Math.max(0, Math.min(1, gy - y0));

  const i00 = y0 * lm.gridW + x0;
  const i10 = i00 + 1;
  const i01 = i00 + lm.gridW;
  const i11 = i01 + 1;

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  out[0] = lm.r[i00] * w00 + lm.r[i10] * w10 + lm.r[i01] * w01 + lm.r[i11] * w11;
  out[1] = lm.g[i00] * w00 + lm.g[i10] * w10 + lm.g[i01] * w01 + lm.g[i11] * w11;
  out[2] = lm.b[i00] * w00 + lm.b[i10] * w10 + lm.b[i01] * w01 + lm.b[i11] * w11;
}

/**
 * Collects live real-time colored point lights for the current frame:
 * player muzzle flash, flying rockets, explosions, and Iron Overlord reactor glow.
 */
export function collectDynamicLights(
  state: GameState,
  camX: number,
  camY: number,
  camAngle: number,
  isTitleCamera: boolean,
  out: DynamicLight[]
): void {
  out.length = 0;

  // 1. Player weapon muzzle flash burst
  if (!isTitleCamera && state.player.muzzleFlashTimer > 0) {
    const strength = Math.min(1, state.player.muzzleFlashTimer / 0.09);
    const radius = state.player.activeWeapon === 'rocket' ? 6.2 : 5.2;
    out.push({
      x: camX + Math.cos(camAngle) * 0.45,
      y: camY + Math.sin(camAngle) * 0.45,
      r: 0.95 * strength,
      g: 0.68 * strength,
      b: 0.28 * strength,
      radius,
      invRadiusSq: 1 / (radius * radius),
    });
  }

  // 2. Flying 3D rockets casting live orange trails along corridor walls & floors
  for (let i = 0; i < state.projectiles.length; i++) {
    const p = state.projectiles[i];
    const radius = 4.6;
    out.push({
      x: p.x,
      y: p.y,
      r: 1.05,
      g: 0.56,
      b: 0.16,
      radius,
      invRadiusSq: 1 / (radius * radius),
    });
  }

  // 3. Billowing rocket explosions blasting warm crimson-gold light across rooms
  for (let i = 0; i < state.explosions.length; i++) {
    const ex = state.explosions[i];
    const life = Math.max(0, 1 - ex.age / Math.max(0.01, ex.duration));
    const radius = 6.8;
    out.push({
      x: ex.x,
      y: ex.y,
      r: 1.55 * life,
      g: 0.78 * life,
      b: 0.22 * life,
      radius,
      invRadiusSq: 1 / (radius * radius),
    });
  }

  // 4. Iron Overlord Boss Phase 2/3 pulsing plasma core glow
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (e.kind !== 'boss' || e.state === 'dead' || e.state === 'dying') continue;
    if (e.bossPhase >= 2) {
      const pulse = 0.75 + Math.sin(state.elapsedSeconds * (e.bossPhase === 3 ? 10 : 5)) * 0.25;
      const radius = e.bossPhase === 3 ? 5.6 : 4.4;
      out.push({
        x: e.x,
        y: e.y,
        r: (e.bossPhase === 3 ? 0.95 : 0.72) * pulse,
        g: (e.bossPhase === 3 ? 0.28 : 0.42) * pulse,
        b: 0.12 * pulse,
        radius,
        invRadiusSq: 1 / (radius * radius),
      });
    }
  }
}
