import { getSupportSurfaceAt, isWallTile, tileKey } from './levels';
import { DoorRuntime, LevelData, TileType } from './types';

export interface RayHit {
  hit: boolean;
  perpWallDist: number;
  mapX: number;
  mapY: number;
  tile: TileType;
  side: 0 | 1; // 0 = vertical (X side), 1 = horizontal (Y side)
  face: 0 | 1 | 2 | 3; // 0=West, 1=East, 2=North, 3=South face of tile
  texU: number; // 0..1 texture horizontal coordinate
  isDoorFace: boolean;
  isDoorJamb: boolean;
}

export function wallFaceKey(
  mapX: number,
  mapY: number,
  face: 0 | 1 | 2 | 3
): string {
  return `${mapX},${mapY},${face}`;
}

export function getTileAt(level: LevelData, tx: number, ty: number): TileType {
  if (tx < 0 || ty < 0 || tx >= level.width || ty >= level.height) {
    return TileType.StoneWall;
  }
  return level.grid[ty][tx];
}

/**
 * Returns true if the tile blocks actor movement (solid walls or doors not yet sufficiently open).
 */
export function isTileSolidForMovement(
  level: LevelData,
  doors: Map<string, DoorRuntime>,
  tx: number,
  ty: number
): boolean {
  const t = getTileAt(level, tx, ty);
  if (isWallTile(t)) return true;
  if (t === TileType.Door || t === TileType.SecretWall) {
    const d = doors.get(tileKey(tx, ty));
    if (!d) return true;
    return d.openAmount < 0.72;
  }
  return false;
}

/**
 * Pure DDA raycaster supporting recessed sliding doors (offset by 0.5 inside tile)
 * and door-frame side jambs. Used for 3D line-of-sight, hitscan, and decal projection.
 */
export function castRay(
  level: LevelData,
  doors: Map<string, DoorRuntime>,
  originX: number,
  originY: number,
  rayDirX: number,
  rayDirY: number,
  maxSteps = 48
): RayHit {
  let mapX = Math.floor(originX);
  let mapY = Math.floor(originY);

  const deltaDistX = rayDirX === 0 ? 1e30 : Math.abs(1 / rayDirX);
  const deltaDistY = rayDirY === 0 ? 1e30 : Math.abs(1 / rayDirY);

  let stepX = 0;
  let stepY = 0;
  let sideDistX = 0;
  let sideDistY = 0;

  if (rayDirX < 0) {
    stepX = -1;
    sideDistX = (originX - mapX) * deltaDistX;
  } else {
    stepX = 1;
    sideDistX = (mapX + 1.0 - originX) * deltaDistX;
  }

  if (rayDirY < 0) {
    stepY = -1;
    sideDistY = (originY - mapY) * deltaDistY;
  } else {
    stepY = 1;
    sideDistY = (mapY + 1.0 - originY) * deltaDistY;
  }

  let side: 0 | 1 = 0;

  for (let i = 0; i < maxSteps; i++) {
    if (sideDistX < sideDistY) {
      sideDistX += deltaDistX;
      mapX += stepX;
      side = 0;
    } else {
      sideDistY += deltaDistY;
      mapY += stepY;
      side = 1;
    }

    const tile = getTileAt(level, mapX, mapY);
    if (tile === TileType.Empty) continue;

    if (tile === TileType.SecretWall) {
      const secret = doors.get(tileKey(mapX, mapY));
      if (secret && secret.openAmount >= 0.72) {
        continue; // Secret passage slid open -> rays pass through
      }
      // Otherwise behaves like a completely solid masonry wall block!
      let perpWallDist =
        side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY;
      perpWallDist = Math.max(0.05, perpWallDist);
      let wallX =
        side === 0
          ? originY + perpWallDist * rayDirY
          : originX + perpWallDist * rayDirX;
      wallX -= Math.floor(wallX);
      const face: 0 | 1 | 2 | 3 =
        side === 0 ? (stepX > 0 ? 0 : 1) : stepY > 0 ? 2 : 3;
      return {
        hit: true,
        perpWallDist,
        mapX,
        mapY,
        tile: secret?.secretStyle ?? TileType.StoneWall,
        side,
        face,
        texU: Math.min(0.999, Math.max(0, wallX)),
        isDoorFace: false,
        isDoorJamb: false,
      };
    }

    if (tile === TileType.Door) {
      const door = doors.get(tileKey(mapX, mapY));
      const openAmount = door ? door.openAmount : 0;
      const orientation = door ? door.orientation : 'ns';

      if (orientation === 'ew') {
        if (Math.abs(rayDirX) > 1e-6) {
          const midDist = (mapX + 0.5 - originX) / rayDirX;
          if (midDist > 0) {
            const hitY = originY + midDist * rayDirY;
            if (hitY >= mapY && hitY <= mapY + 1) {
              const localU = hitY - mapY;
              if (localU >= openAmount) {
                return {
                  hit: true,
                  perpWallDist: Math.max(0.05, midDist),
                  mapX,
                  mapY,
                  tile: TileType.Door,
                  side: 0,
                  face: rayDirX > 0 ? 0 : 1,
                  texU: Math.min(0.999, Math.max(0, localU - openAmount)),
                  isDoorFace: true,
                  isDoorJamb: false,
                };
              }
            }
          }
        }
      } else {
        if (Math.abs(rayDirY) > 1e-6) {
          const midDist = (mapY + 0.5 - originY) / rayDirY;
          if (midDist > 0) {
            const hitX = originX + midDist * rayDirX;
            if (hitX >= mapX && hitX <= mapX + 1) {
              const localU = hitX - mapX;
              if (localU >= openAmount) {
                return {
                  hit: true,
                  perpWallDist: Math.max(0.05, midDist),
                  mapX,
                  mapY,
                  tile: TileType.Door,
                  side: 1,
                  face: rayDirY > 0 ? 2 : 3,
                  texU: Math.min(0.999, Math.max(0, localU - openAmount)),
                  isDoorFace: true,
                  isDoorJamb: false,
                };
              }
            }
          }
        }
      }
      continue;
    }

    let perpWallDist =
      side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY;
    perpWallDist = Math.max(0.05, perpWallDist);

    let wallX =
      side === 0
        ? originY + perpWallDist * rayDirY
        : originX + perpWallDist * rayDirX;
    wallX -= Math.floor(wallX);

    const prevX = side === 0 ? mapX - stepX : mapX;
    const prevY = side === 1 ? mapY - stepY : mapY;
    const isDoorJamb = getTileAt(level, prevX, prevY) === TileType.Door;

    const face: 0 | 1 | 2 | 3 =
      side === 0 ? (stepX > 0 ? 0 : 1) : stepY > 0 ? 2 : 3;

    return {
      hit: true,
      perpWallDist,
      mapX,
      mapY,
      tile,
      side,
      face,
      texU: Math.min(0.999, Math.max(0, wallX)),
      isDoorFace: false,
      isDoorJamb,
    };
  }

  return {
    hit: false,
    perpWallDist: 32,
    mapX,
    mapY,
    tile: TileType.StoneWall,
    side: 0,
    face: 0,
    texU: 0,
    isDoorFace: false,
    isDoorJamb: false,
  };
}

/**
 * Checks whether point B is visible from point A without wall or closed-door occlusion.
 */
export function hasLineOfSight(
  level: LevelData,
  doors: Map<string, DoorRuntime>,
  ax: number,
  ay: number,
  bx: number,
  by: number
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.05) return true;
  const hit = castRay(level, doors, ax, ay, dx / dist, dy / dist, 40);
  return !hit.hit || hit.perpWallDist >= dist - 0.12;
}

/**
 * Resolves axis-separated 3D circle collision against grid walls, closed doors,
 * steep floor cliffs (> maxStepUp), and low ceiling clearances.
 */
export function moveWithCollision(
  level: LevelData,
  doors: Map<string, DoorRuntime>,
  x: number,
  y: number,
  dx: number,
  dy: number,
  radius: number,
  currentZ?: number,
  maxStepUp = 0.42,
  actorHeight = 0.85
): { x: number; y: number } {
  let nx = x + dx;
  let ny = y;

  const collides = (cx: number, cy: number): boolean => {
    const minX = Math.floor(cx - radius);
    const maxX = Math.floor(cx + radius);
    const minY = Math.floor(cy - radius);
    const maxY = Math.floor(cy + radius);
    for (let ty = minY; ty <= maxY; ty++) {
      for (let tx = minX; tx <= maxX; tx++) {
        if (isTileSolidForMovement(level, doors, tx, ty)) {
          return true;
        }
        if (currentZ !== undefined) {
          // Sample support surface at the closest corner point inside this tile
          const sampleX = Math.max(tx + 0.02, Math.min(tx + 0.98, cx));
          const sampleY = Math.max(ty + 0.02, Math.min(ty + 0.98, cy));
          const surf = getSupportSurfaceAt(level, sampleX, sampleY, currentZ, maxStepUp);
          // Block walking into cliffs taller than maxStepUp
          if (surf.floorZ > currentZ + maxStepUp) {
            return true;
          }
          // Block walking under ceilings/bridges too low to fit
          const effectiveFloor = Math.max(currentZ, surf.floorZ);
          if (surf.ceilZ - effectiveFloor < actorHeight) {
            return true;
          }
        }
      }
    }
    return false;
  };

  if (collides(nx, ny)) {
    nx = x;
  }

  ny = y + dy;
  if (collides(nx, ny)) {
    ny = y;
  }

  return { x: nx, y: ny };
}
