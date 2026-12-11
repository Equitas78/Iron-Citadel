import {
  CardinalDir,
  LevelBridge,
  LevelData,
  LevelEnemyPlacement,
  LevelPickupPlacement,
  TileType,
  WeaponId,
  WeaponSpec,
} from './types';

export const DEFAULT_CEIL_HEIGHT = 1.65;
export const MIN_LEVEL_SIZE = 10;
export const MAX_LEVEL_SIZE = 40;

export const WEAPON_SPECS: Record<WeaponId, WeaponSpec> = {
  mg: {
    id: 'mg',
    name: 'MG-42 Machine Gun',
    shortName: 'MG-42',
    role: 'Heavy Auto · Belt-Fed',
    keyHint: '1',
    damage: 20,
    fireRate: 10.5,
    fireDuration: 0.095,
    reloadDuration: 1.75,
    magSize: 36,
    automatic: true,
    spreadRad: 0.036,
    recoilKick: 0.72,
    range: 24,
  },
  pistol: {
    id: 'pistol',
    name: 'Luger P08',
    shortName: 'Pistol',
    role: 'Accurate · Semi-Auto',
    keyHint: '2',
    damage: 28,
    fireRate: 3.4,
    fireDuration: 0.24,
    reloadDuration: 1.25,
    magSize: 8,
    automatic: false,
    spreadRad: 0.015,
    recoilKick: 1.0,
    range: 26,
  },
  shotgun: {
    id: 'shotgun',
    name: 'M1897 Shotgun',
    shortName: 'Shotgun',
    role: '7-Pellet · Pump-Action',
    keyHint: '3',
    damage: 14,
    pellets: 7,
    fireRate: 1.72,
    fireDuration: 0.58,
    reloadDuration: 1.6,
    magSize: 6,
    automatic: false,
    spreadRad: 0.11,
    recoilKick: 1.35,
    range: 18,
  },
  rocket: {
    id: 'rocket',
    name: 'Rocket Launcher',
    shortName: 'Rocket',
    role: '6-Shot · Splash Blast',
    keyHint: '4',
    damage: 165,
    fireRate: 1.25,
    fireDuration: 0.72,
    reloadDuration: 1.55,
    magSize: 6,
    automatic: false,
    spreadRad: 0.004,
    recoilKick: 1.6,
    range: 28,
  },
};

export function dirToAngle(dir: CardinalDir): number {
  switch (dir) {
    case 'E':
      return 0;
    case 'S':
      return Math.PI / 2;
    case 'W':
      return Math.PI;
    case 'N':
      return -Math.PI / 2;
  }
}

export function tileKey(tx: number, ty: number): string {
  return `${tx},${ty}`;
}

export function isWallTile(t: TileType): boolean {
  return (
    t === TileType.StoneWall ||
    t === TileType.BlueBunker ||
    t === TileType.WoodPanel ||
    t === TileType.BannerStone ||
    t === TileType.ExitSwitch
  );
}

export function getFloorHeightAt(level: LevelData, tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= level.width || ty >= level.height) return 0;
  return level.floorHeights?.[ty]?.[tx] ?? 0;
}

export function getCeilingHeightAt(level: LevelData, tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= level.width || ty >= level.height) {
    return DEFAULT_CEIL_HEIGHT;
  }
  const baseFloor = getFloorHeightAt(level, tx, ty);
  const raw = level.ceilingHeights?.[ty]?.[tx];
  if (raw === undefined) {
    return Math.max(DEFAULT_CEIL_HEIGHT, baseFloor + 1.5);
  }
  return Math.max(baseFloor + 1.15, raw);
}

export interface SupportSurface {
  floorZ: number;
  ceilZ: number;
  onBridge: boolean;
}

/**
 * Resolves the exact walkable floor surface and overhead ceiling clearance at world (x, y)
 * for an actor whose feet are currently at `currentZ`.
 * Supports true 3D room-over-room overhead bridges (standing underneath OR on top).
 */
export function getSupportSurfaceAt(
  level: LevelData,
  x: number,
  y: number,
  currentZ: number,
  maxStepUp = 0.44
): SupportSurface {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  let floorZ = getFloorHeightAt(level, tx, ty);
  let ceilZ = getCeilingHeightAt(level, tx, ty);
  let onBridge = false;

  const bridges = level.bridges;
  if (bridges && bridges.length > 0) {
    for (let i = 0; i < bridges.length; i++) {
      const b = bridges[i];
      if (x >= b.x1 && x <= b.x2 && y >= b.y1 && y <= b.y2) {
        const bottomZ = b.topZ - b.thickness;
        if (currentZ >= b.topZ - maxStepUp) {
          // Actor is high enough to stand/step onto the bridge deck
          if (b.topZ > floorZ) {
            floorZ = b.topZ;
            onBridge = true;
          }
        } else {
          // Actor is underneath the bridge -> bridge underside caps headroom
          if (bottomZ < ceilZ) {
            ceilZ = bottomZ;
          }
        }
      }
    }
  }

  return { floorZ, ceilZ, onBridge };
}

export function createEmptyHeightGrids(
  width: number,
  height: number,
  defaultCeil = DEFAULT_CEIL_HEIGHT
): { floorHeights: number[][]; ceilingHeights: number[][] } {
  const floorHeights: number[][] = [];
  const ceilingHeights: number[][] = [];
  for (let y = 0; y < height; y++) {
    floorHeights.push(new Array<number>(width).fill(0));
    ceilingHeights.push(new Array<number>(width).fill(defaultCeil));
  }
  return { floorHeights, ceilingHeights };
}

function setFloorRect(
  floors: number[][],
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  z: number
): void {
  for (let y = y1; y <= y2; y++) {
    if (!floors[y]) continue;
    for (let x = x1; x <= x2; x++) {
      if (x >= 0 && x < floors[y].length) {
        floors[y][x] = z;
      }
    }
  }
}

function setCeilRect(
  ceils: number[][],
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  z: number
): void {
  for (let y = y1; y <= y2; y++) {
    if (!ceils[y]) continue;
    for (let x = x1; x <= x2; x++) {
      if (x >= 0 && x < ceils[y].length) {
        ceils[y][x] = z;
      }
    }
  }
}

/**
 * Ensures any LevelData (including imported/legacy maps) has full floorHeights,
 * ceilingHeights, and bridges arrays populated safely.
 */
export function ensureLevelHeights(level: LevelData): LevelData {
  const w = level.width;
  const h = level.height;
  const floorHeights: number[][] = [];
  const ceilingHeights: number[][] = [];
  for (let y = 0; y < h; y++) {
    const fRow: number[] = [];
    const cRow: number[] = [];
    for (let x = 0; x < w; x++) {
      const f = level.floorHeights?.[y]?.[x] ?? 0;
      const c = level.ceilingHeights?.[y]?.[x] ?? Math.max(DEFAULT_CEIL_HEIGHT, f + 1.55);
      fRow.push(f);
      cRow.push(Math.max(f + 1.2, c));
    }
    floorHeights.push(fRow);
    ceilingHeights.push(cRow);
  }
  return {
    ...level,
    floorHeights,
    ceilingHeights,
    bridges: level.bridges ? level.bridges.map((b) => ({ ...b })) : [],
  };
}

/**
 * Parse a compact ASCII map into a LevelData grid, enemies, pickups, and player spawn.
 */
function parseAsciiLevel(
  id: string,
  name: string,
  theme: 'stone' | 'bunker',
  rows: string[],
  spawnDir: CardinalDir,
  nextLevelId: string | null,
  sculpt?: (
    floors: number[][],
    ceils: number[][],
    bridges: LevelBridge[]
  ) => void
): LevelData {
  const height = rows.length;
  const width = rows[0].length;
  const grid: TileType[][] = [];
  const enemies: LevelEnemyPlacement[] = [];
  const pickups: LevelPickupPlacement[] = [];
  let playerSpawn = { x: 2.5, y: 2.5, dir: spawnDir };
  let enemyIdx = 1;
  let pickupIdx = 1;

  for (let y = 0; y < height; y++) {
    const row: TileType[] = [];
    for (let x = 0; x < width; x++) {
      const ch = rows[y][x] ?? '#';
      switch (ch) {
        case '#':
          row.push(TileType.StoneWall);
          break;
        case 'B':
          row.push(TileType.BlueBunker);
          break;
        case 'W':
          row.push(TileType.WoodPanel);
          break;
        case 'R':
          row.push(TileType.BannerStone);
          break;
        case 'D':
          row.push(TileType.Door);
          break;
        case 'S':
          row.push(TileType.SecretWall);
          break;
        case 'X':
          row.push(TileType.ExitSwitch);
          break;
        case 'P':
          row.push(TileType.Empty);
          playerSpawn = { x: x + 0.5, y: y + 0.5, dir: spawnDir };
          break;
        case 'G':
          row.push(TileType.Empty);
          enemies.push({
            id: `${id}-guard-${enemyIdx++}`,
            kind: 'guard',
            x: x + 0.5,
            y: y + 0.5,
          });
          break;
        case 'E':
          row.push(TileType.Empty);
          enemies.push({
            id: `${id}-enforcer-${enemyIdx++}`,
            kind: 'enforcer',
            x: x + 0.5,
            y: y + 0.5,
          });
          break;
        case 'Z':
          row.push(TileType.Empty);
          enemies.push({
            id: `${id}-zombie-${enemyIdx++}`,
            kind: 'zombie',
            x: x + 0.5,
            y: y + 0.5,
          });
          break;
        case 'O':
          row.push(TileType.Empty);
          enemies.push({
            id: `${id}-boss-${enemyIdx++}`,
            kind: 'boss',
            x: x + 0.5,
            y: y + 0.5,
          });
          break;
        case 'H':
          row.push(TileType.Empty);
          pickups.push({
            id: `${id}-hp-${pickupIdx++}`,
            kind: 'medkit',
            x: x + 0.5,
            y: y + 0.5,
          });
          break;
        case 'A':
          row.push(TileType.Empty);
          pickups.push({
            id: `${id}-ammo-${pickupIdx++}`,
            kind: 'ammo',
            x: x + 0.5,
            y: y + 0.5,
          });
          break;
        case 'T':
          row.push(TileType.Empty);
          pickups.push({
            id: `${id}-gold-${pickupIdx++}`,
            kind: 'treasure',
            x: x + 0.5,
            y: y + 0.5,
          });
          break;
        default:
          row.push(TileType.Empty);
          break;
      }
    }
    grid.push(row);
  }

  const { floorHeights, ceilingHeights } = createEmptyHeightGrids(
    width,
    height,
    DEFAULT_CEIL_HEIGHT
  );
  const bridges: LevelBridge[] = [];
  if (sculpt) {
    sculpt(floorHeights, ceilingHeights, bridges);
  }

  // Ensure ceiling always leaves comfortable headroom above every elevated tile
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      ceilingHeights[y][x] = Math.max(ceilingHeights[y][x], floorHeights[y][x] + 1.45);
    }
  }

  return {
    id,
    name,
    theme,
    width,
    height,
    grid,
    floorHeights,
    ceilingHeights,
    bridges,
    playerSpawn,
    enemies,
    pickups,
    nextLevelId,
  };
}

/**
 * Level 1: Detention Block (Two-Story Fortress)
 * - Ground Floor (1F, 0.0m): Detention Foyer, West Armory, & Double-Height Central Courtyard
 * - Grand 6-Step North Staircase (0.0 -> 0.25 -> 0.50 -> 0.75 -> 1.00 -> 1.25 -> 1.50m) climbing to 2F
 * - Second Floor (2F, +1.50m): East Wing & Twin Room-Over-Room Courtyard Overlook Balconies (walk under OR above!)
 * - Grand 6-Step South Exit Staircase climbing up to the 2nd-Floor Exit Elevator (+1.50m)
 */
export const DEFAULT_LEVEL_1: LevelData = parseAsciiLevel(
  'level-1',
  'Floor 1: Detention Block',
  'stone',
  [
    '####R#######R###',
    '#....#...A....T#',
    '#P...D..Z..G...#',
    '#....#......#..#',
    '#..A.#..##..#..#',
    '###D####R####D##',
    '#..H..#.....#..#',
    '#.....D..G..DZ.#',
    '#..T..#.....#..#',
    '###S###..#..#..#',
    '#.....#..#..#..#',
    '#..G..D..A..D..#',
    '#.....#.....#..#',
    '####D####D###R##',
    '#...H....E....X#',
    '#############R##',
  ],
  'E',
  'level-2',
  (floors, ceils, bridges) => {
    // 1F Spawn Foyer (0.0m) with raised perimeter plinths
    setCeilRect(ceils, 1, 1, 4, 4, 2.4);
    setFloorRect(floors, 1, 1, 4, 1, 0.25);
    setFloorRect(floors, 1, 4, 2, 4, 0.25);

    // Grand 6-Step North Staircase rising from 1F (0.0m) to 2F (+1.50m)
    setCeilRect(ceils, 6, 1, 14, 4, 3.65);
    setFloorRect(floors, 6, 1, 6, 4, 0.0);
    setFloorRect(floors, 7, 1, 7, 4, 0.25);
    setFloorRect(floors, 8, 1, 8, 3, 0.5);
    setFloorRect(floors, 9, 1, 9, 3, 0.75);
    setFloorRect(floors, 10, 1, 10, 4, 1.0);
    setFloorRect(floors, 11, 1, 11, 4, 1.25);
    setFloorRect(floors, 12, 1, 14, 4, 1.5);

    // 2F East Wing (+1.50m) with upper doors opening onto courtyard overlook balconies
    setCeilRect(ceils, 12, 5, 14, 12, 3.65);
    setFloorRect(floors, 13, 5, 13, 5, 1.5);
    setFloorRect(floors, 13, 6, 14, 12, 1.5);
    setFloorRect(floors, 12, 7, 12, 7, 1.5);
    setFloorRect(floors, 12, 11, 12, 11, 1.5);

    // Double-Height Central Courtyard (1F = 0.0m under 3.65m roof + TWO 2F overhead overlook balconies!)
    setCeilRect(ceils, 7, 6, 11, 12, 3.65);
    setFloorRect(floors, 7, 6, 11, 12, 0.0);

    // Room-Over-Room 2nd Floor Balconies (topZ = 1.50m, underside = 1.34m > 0.88m standing height)
    bridges.push(
      {
        id: 'l1-2f-balcony-north',
        x1: 8,
        y1: 7,
        x2: 12,
        y2: 8,
        topZ: 1.5,
        thickness: 0.16,
        railingSides: ['N', 'S', 'W'],
      },
      {
        id: 'l1-2f-balcony-south',
        x1: 8,
        y1: 11,
        x2: 12,
        y2: 12,
        topZ: 1.5,
        thickness: 0.16,
        railingSides: ['N', 'S', 'W'],
      }
    );

    // 1F West Armory & Barracks (0.0m)
    setCeilRect(ceils, 1, 6, 5, 12, 2.35);

    // Grand 6-Step South Exit Staircase climbing from 1F (0.0m) up to 2F Exit Landing (+1.50m)
    setCeilRect(ceils, 1, 14, 14, 14, 3.65);
    setFloorRect(floors, 8, 14, 8, 14, 0.25);
    setFloorRect(floors, 9, 13, 9, 13, 0.25); // Smooth step at Courtyard South Door
    setFloorRect(floors, 9, 14, 9, 14, 0.5);
    setFloorRect(floors, 10, 14, 10, 14, 0.75);
    setFloorRect(floors, 11, 14, 11, 14, 1.0);
    setFloorRect(floors, 12, 14, 12, 14, 1.25);
    setFloorRect(floors, 13, 14, 14, 14, 1.5);
  }
);

/**
 * Level 2: Command Bunker (Two-Story Steel Complex)
 * - 1F (0.0m): Spawn Bunker, West Barracks, & Double-Height Central Command Bay
 * - Grand 6-Step North & South Staircases + West Bay Spiral Return Stairs
 * - 2F (+1.50m): East Command Wing, L-Shaped Overhead Steel Skybridge, & 2F Exit Bay
 */
export const DEFAULT_LEVEL_2: LevelData = parseAsciiLevel(
  'level-2',
  'Floor 2: Command Bunker',
  'bunker',
  [
    'BBBBBBBBBBBBBBBBBB',
    'B....B..T..A..B..B',
    'BP...D..Z.G...D..B',
    'B....B........B..B',
    'B..A.BBBDBBBBBB..B',
    'BBDBBB........B..B',
    'B....B..WWWW..B..B',
    'B.G..D..W..W..D.EB',
    'B....B..WDWW..B..B',
    'B.H..B..G..A..B..B',
    'BBBSBB..BBBB..B..B',
    'B..T....B..B..D..B',
    'B..E.Z..D..H..B..B',
    'B.......B..B..B..B',
    'BBBBBDBBB..BBBBDBB',
    'B...A....E......XB',
    'B..H............RB',
    'BBBBBBBBBBBBBBBBBB',
  ],
  'E',
  'level-3',
  (floors, ceils, bridges) => {
    setCeilRect(ceils, 1, 1, 4, 4, 2.35);
    setFloorRect(floors, 1, 1, 4, 1, 0.25);

    // Grand 6-Step North Bunker Staircase (0.0m -> +1.50m)
    setCeilRect(ceils, 6, 1, 16, 3, 3.7);
    setFloorRect(floors, 6, 1, 6, 3, 0.0);
    setFloorRect(floors, 7, 1, 7, 3, 0.25);
    setFloorRect(floors, 8, 1, 8, 3, 0.5);
    setFloorRect(floors, 8, 4, 8, 4, 0.25); // Mid-stair doorway descending to Central Bay
    setFloorRect(floors, 9, 1, 9, 3, 0.75);
    setFloorRect(floors, 10, 1, 10, 3, 1.0);
    setFloorRect(floors, 11, 1, 11, 3, 1.25);
    setFloorRect(floors, 12, 1, 13, 3, 1.5);

    // 2F East Command Wing (+1.50m) spanning top to bottom into the 2F Exit Bay
    setCeilRect(ceils, 14, 1, 16, 16, 3.7);
    setFloorRect(floors, 14, 2, 14, 2, 1.5);
    setFloorRect(floors, 15, 1, 16, 13, 1.5);
    setFloorRect(floors, 14, 7, 14, 7, 1.5);
    setFloorRect(floors, 14, 11, 14, 11, 1.5);
    setFloorRect(floors, 15, 14, 15, 14, 1.5);

    // Central Double-Height Bunker Bay (1F = 0.0m, Ceiling = 3.75m)
    setCeilRect(ceils, 6, 5, 13, 13, 3.75);
    setFloorRect(floors, 9, 7, 10, 7, 0.25); // Oak Command Core interior dais

    // West Bay Return Staircase connecting 1F (0.0m) up to the 2F Skybridge (+1.50m)
    setFloorRect(floors, 6, 6, 6, 6, 0.25);
    setFloorRect(floors, 5, 7, 5, 7, 0.25); // West Barracks door connects smoothly
    setFloorRect(floors, 6, 7, 6, 7, 0.5);
    setFloorRect(floors, 6, 8, 6, 8, 0.75);
    setFloorRect(floors, 6, 9, 6, 9, 1.0);
    setFloorRect(floors, 7, 9, 7, 9, 1.25);

    // South-East Service Staircase connecting Central Bay (1F) up to Upper Door (14, 11) (2F)
    setFloorRect(floors, 12, 10, 13, 10, 0.25);
    setFloorRect(floors, 12, 11, 12, 11, 0.5);
    setFloorRect(floors, 12, 12, 12, 12, 0.75);
    setFloorRect(floors, 13, 12, 13, 12, 1.0);
    setFloorRect(floors, 13, 11, 13, 11, 1.25);

    // L-Shaped 2nd Floor Overhead Steel Skybridge (+1.50m, walk under on 1F OR across on 2F!)
    bridges.push(
      {
        id: 'l2-2f-skybridge-east',
        x1: 12,
        y1: 7,
        x2: 14,
        y2: 10,
        topZ: 1.5,
        thickness: 0.16,
        railingSides: ['N', 'W'],
      },
      {
        id: 'l2-2f-skybridge-south',
        x1: 8,
        y1: 9,
        x2: 12,
        y2: 10,
        topZ: 1.5,
        thickness: 0.16,
        railingSides: ['N', 'S'],
      }
    );

    // Grand 6-Step South Exit Staircase climbing from 1F (0.0m) up to 2F Exit Bay (+1.50m)
    setCeilRect(ceils, 1, 15, 16, 16, 3.7);
    setFloorRect(floors, 10, 15, 10, 16, 0.25);
    setFloorRect(floors, 11, 15, 11, 16, 0.5);
    setFloorRect(floors, 12, 15, 12, 16, 0.75);
    setFloorRect(floors, 13, 15, 13, 16, 1.0);
    setFloorRect(floors, 14, 15, 14, 16, 1.25);
    setFloorRect(floors, 15, 15, 16, 16, 1.5);
  }
);

/**
 * Level 3: Officer Quarters (Two-Story Grand Manor)
 * - 1F (0.0m): Spawn Foyer, Grand Ballroom, & Treasure Vault Wing
 * - Grand 6-Step North Oak Staircase, South-East Vault Stairs, & South Exit Staircase
 * - 2F (+1.50m): East Officer Suite, 2F Ballroom Mezzanine Balcony, & 2F Exit Suite
 */
export const DEFAULT_LEVEL_3: LevelData = parseAsciiLevel(
  'level-3',
  'Floor 3: Officer Quarters',
  'stone',
  [
    'WWWWWRWWWWWWWRWWWW',
    'W....W..T..A.W..TW',
    'WP...D..Z.G..D...W',
    'W....W.......W.G.W',
    'W..A.WWWWDWWWW...W',
    'WWWDWW.......WWWDW',
    'W..H.W.R...R.W...W',
    'W....D...E...D.A.W',
    'W..G.W.R...R.W...W',
    'W....WWWWDWWWW.G.W',
    'WWWDWW.......W...W',
    'W....W..#D#..WWWDW',
    'W.A..D..#T#..D...W',
    'W..E.W..#S#..W.H.W',
    'W....W...Z...W...W',
    'WWWWDWWWWDWWWWWDWW',
    'W..H...G....E...XW',
    'WWWWWRWWWWWWWRWWWW',
  ],
  'E',
  'level-4',
  (floors, ceils, bridges) => {
    setCeilRect(ceils, 1, 1, 4, 4, 2.35);
    setFloorRect(floors, 1, 1, 4, 1, 0.25);

    // Grand 6-Step North Oak Staircase (0.0m -> +1.50m)
    setCeilRect(ceils, 6, 1, 16, 3, 3.7);
    setFloorRect(floors, 6, 1, 6, 3, 0.0);
    setFloorRect(floors, 7, 1, 7, 3, 0.25);
    setFloorRect(floors, 8, 1, 8, 3, 0.5);
    setFloorRect(floors, 9, 1, 9, 3, 0.75);
    setFloorRect(floors, 9, 4, 9, 4, 0.5); // Grand staircase landing descending into Ballroom
    setFloorRect(floors, 9, 5, 9, 5, 0.25);
    setFloorRect(floors, 10, 1, 10, 3, 1.0);
    setFloorRect(floors, 11, 1, 11, 3, 1.25);
    setFloorRect(floors, 12, 1, 12, 3, 1.5);

    // 2F East Officer Wing (+1.50m)
    setCeilRect(ceils, 13, 1, 16, 16, 3.7);
    setFloorRect(floors, 13, 2, 13, 2, 1.5);
    setFloorRect(floors, 14, 1, 16, 14, 1.5);
    setFloorRect(floors, 16, 5, 16, 5, 1.5);
    setFloorRect(floors, 13, 7, 13, 7, 1.5);
    setFloorRect(floors, 16, 11, 16, 11, 1.5);
    setFloorRect(floors, 13, 12, 13, 12, 1.5);
    setFloorRect(floors, 15, 15, 15, 15, 1.5);

    // Double-Height Central Ballroom (1F = 0.0m, Ceiling = 3.75m) + 2F Mezzanine Overlook Balcony
    setCeilRect(ceils, 6, 5, 12, 8, 3.75);
    bridges.push({
      id: 'l3-2f-ballroom-mezzanine',
      x1: 9,
      y1: 6,
      x2: 13,
      y2: 9,
      topZ: 1.5,
      thickness: 0.16,
      railingSides: ['N', 'S', 'W'],
    });

    // South Vault Wing: smooth dual staircases connecting 1F Vault Hall up to 2F East Wing Door (13, 12)
    setCeilRect(ceils, 6, 10, 12, 14, 3.7);
    setFloorRect(floors, 9, 12, 9, 12, 0.25); // Raised treasure shrine
    setFloorRect(floors, 12, 12, 12, 12, 1.25);
    // North branch down to (9, 10)
    setFloorRect(floors, 12, 11, 12, 11, 1.0);
    setFloorRect(floors, 12, 10, 12, 10, 0.75);
    setFloorRect(floors, 11, 10, 11, 10, 0.5);
    setFloorRect(floors, 10, 10, 10, 10, 0.25);
    // South branch down to (9, 14)
    setFloorRect(floors, 12, 13, 12, 13, 1.0);
    setFloorRect(floors, 12, 14, 12, 14, 0.75);
    setFloorRect(floors, 11, 14, 11, 14, 0.5);
    setFloorRect(floors, 10, 14, 10, 14, 0.25);

    // Grand 6-Step South Exit Staircase climbing from 1F (0.0m) up to 2F Exit Suite (+1.50m)
    setCeilRect(ceils, 1, 16, 16, 16, 3.7);
    setFloorRect(floors, 10, 16, 10, 16, 0.25);
    setFloorRect(floors, 11, 16, 11, 16, 0.5);
    setFloorRect(floors, 12, 16, 12, 16, 0.75);
    setFloorRect(floors, 13, 16, 13, 16, 1.0);
    setFloorRect(floors, 14, 16, 14, 16, 1.25);
    setFloorRect(floors, 15, 16, 16, 16, 1.5);
  }
);

/**
 * Level 4: Reactor Vault (Two-Story Industrial Core)
 * - 1F (0.0m): Lower Reactor Core & Coolant Floor
 * - Grand 6-Step North Staircase leading straight onto the 2F Reactor Inspection Skybridge (+1.50m)!
 * - West Reactor Return Stairs + South-East Cooling Stairs + South Exit Staircase
 * - 2F (+1.50m): East Control Deck, L-Shaped Overhead Reactor Catwalks, & 2F Exit Vault
 */
export const DEFAULT_LEVEL_4: LevelData = parseAsciiLevel(
  'level-4',
  'Floor 4: Reactor Vault',
  'bunker',
  [
    'BBBBBBBBBBBBBBBBBB',
    'B....B..A....B..TB',
    'BP...D..Z.G..D...B',
    'B....B.......B.E.B',
    'B..A.BBBBBDBBB...B',
    'BBDBBB.......BBBDB',
    'B....B.#R#R#.B...B',
    'B.G..D.#.A.#.D.G.B',
    'B....B.D.E.D.B...B',
    'B.H..B.#.H.#.B...B',
    'BBDBBB.#R#R#.BBBDB',
    'B....B.......B...B',
    'B.E..D...G...D.A.B',
    'B....B..Z.Z..B...B',
    'B..T.BBBBDBBBB.G.B',
    'BBBBDB.......BBDBB',
    'B..A....E...E...XB',
    'BBBBBBBBBBBBBBBBBB',
  ],
  'E',
  'level-5',
  (floors, ceils, bridges) => {
    setCeilRect(ceils, 1, 1, 4, 4, 2.35);

    // Grand 6-Step North Reactor Staircase (0.0m -> +1.50m)
    setCeilRect(ceils, 6, 1, 16, 3, 3.75);
    setFloorRect(floors, 6, 1, 6, 3, 0.0);
    setFloorRect(floors, 7, 1, 7, 3, 0.25);
    setFloorRect(floors, 8, 1, 8, 3, 0.5);
    setFloorRect(floors, 9, 1, 9, 3, 0.75);
    setFloorRect(floors, 10, 1, 10, 3, 1.0);
    setFloorRect(floors, 10, 4, 10, 4, 1.25); // Upper Reactor Doorway stepping straight onto 2F Catwalk!
    setFloorRect(floors, 11, 1, 11, 3, 1.25);
    setFloorRect(floors, 12, 1, 12, 3, 1.5);

    // 2F East Control Wing (+1.50m)
    setCeilRect(ceils, 13, 1, 16, 16, 3.75);
    setFloorRect(floors, 13, 2, 13, 2, 1.5);
    setFloorRect(floors, 14, 1, 16, 14, 1.5);
    setFloorRect(floors, 16, 5, 16, 5, 1.5);
    setFloorRect(floors, 13, 7, 13, 7, 1.5);
    setFloorRect(floors, 16, 10, 16, 10, 1.5);
    setFloorRect(floors, 13, 12, 13, 12, 1.5);
    setFloorRect(floors, 15, 15, 15, 15, 1.5);

    // Double-Height Reactor Hall (1F = 0.0m, Ceiling = 3.80m)
    setCeilRect(ceils, 6, 5, 12, 13, 3.8);
    setFloorRect(floors, 8, 7, 10, 9, 0.25); // Armored Reactor Core Dais (0.25m)

    // West Reactor Return Staircase connecting 1F (0.0m) up to 2F North Catwalk (+1.50m)
    setFloorRect(floors, 6, 5, 6, 5, 1.25);
    setFloorRect(floors, 6, 6, 6, 6, 1.0);
    setFloorRect(floors, 6, 7, 6, 7, 0.75);
    setFloorRect(floors, 5, 7, 5, 7, 0.5);
    setFloorRect(floors, 4, 7, 4, 7, 0.25);
    setFloorRect(floors, 6, 8, 6, 8, 0.5);
    setFloorRect(floors, 6, 9, 6, 9, 0.25);

    // South-East Cooling Hall Staircase connecting 1F up to 2F Door (13, 12)
    setFloorRect(floors, 12, 12, 12, 12, 1.25);
    setFloorRect(floors, 12, 11, 12, 11, 1.0);
    setFloorRect(floors, 11, 11, 11, 11, 0.75);
    setFloorRect(floors, 10, 11, 10, 11, 0.5);
    setFloorRect(floors, 9, 11, 9, 11, 0.25);
    setFloorRect(floors, 12, 13, 12, 13, 1.0);
    setFloorRect(floors, 11, 13, 11, 13, 0.75);
    setFloorRect(floors, 10, 13, 10, 13, 0.5);
    setFloorRect(floors, 9, 13, 9, 13, 0.25);

    // L-Shaped 2nd Floor Overhead Reactor Catwalk Bridges (+1.50m)
    bridges.push(
      {
        id: 'l4-2f-reactor-catwalk-north',
        x1: 7,
        y1: 5,
        x2: 13,
        y2: 6,
        topZ: 1.5,
        thickness: 0.16,
        railingSides: ['N', 'S'],
      },
      {
        id: 'l4-2f-reactor-balcony-east',
        x1: 12,
        y1: 6,
        x2: 13,
        y2: 9,
        topZ: 1.5,
        thickness: 0.16,
        railingSides: ['W', 'S'],
      }
    );

    // Grand 6-Step South Exit Staircase climbing from 1F (0.0m) up to 2F Exit Vault (+1.50m)
    setCeilRect(ceils, 1, 15, 16, 16, 3.75);
    setFloorRect(floors, 10, 15, 10, 16, 0.25);
    setFloorRect(floors, 11, 15, 11, 16, 0.5);
    setFloorRect(floors, 12, 15, 12, 16, 0.75);
    setFloorRect(floors, 13, 16, 13, 16, 1.0);
    setFloorRect(floors, 14, 16, 14, 16, 1.25);
    setFloorRect(floors, 15, 16, 16, 16, 1.5);
  }
);

/**
 * Level 5: Citadel Keep (Two-Story Grand Fortress)
 * - 1F (0.0m): Oak War Room, Bunker Vault, & Double-Height Keep Atrium
 * - Grand North Keep Staircase, West Atrium Stairs, South-East Keep Stairs, & South Exit Staircase
 * - 2F (+1.50m): East Keep Battlements, Overhead Keep Skybridge, & 2F Finale Gallery
 */
export const DEFAULT_LEVEL_5: LevelData = parseAsciiLevel(
  'level-5',
  'Floor 5: Citadel Keep',
  'stone',
  [
    '###R#####RR#####R###',
    '#....#..A..T..#....#',
    '#P...D..Z.G...D..G.#',
    '#....#........#....#',
    '#.A..####D#####....#',
    '##D###........###D##',
    '#..H.#.WWDWWW.#..A.#',
    '#.G..D.W.TE.W.D..E.#',
    '#....#.W....W.#....#',
    '#....#.W.G..W.#.H..#',
    '##D###.WWWDWW.###D##',
    '#....#..Z..Z..#....#',
    '#.E..D.BBDBBB.D..G.#',
    '#....#.B....B.#....#',
    '#.T..#.B.HA.B.#.A..#',
    '####D##BBDBBB##D####',
    '#..H....E..E..G...X#',
    '###R#####RR#####R###',
  ],
  'E',
  'level-6',
  (floors, ceils, bridges) => {
    setCeilRect(ceils, 1, 1, 4, 4, 2.4);
    setFloorRect(floors, 1, 1, 4, 1, 0.25);

    // Grand North Keep Staircase (0.0m -> +1.50m)
    setCeilRect(ceils, 6, 1, 18, 3, 3.8);
    setFloorRect(floors, 6, 1, 6, 3, 0.0);
    setFloorRect(floors, 7, 1, 8, 3, 0.25);
    setFloorRect(floors, 9, 1, 9, 3, 0.5);
    setFloorRect(floors, 9, 4, 9, 4, 0.25); // Smooth descent into Keep Atrium under the 2F Skybridge
    setFloorRect(floors, 10, 1, 10, 3, 0.75);
    setFloorRect(floors, 11, 1, 11, 3, 1.0);
    setFloorRect(floors, 12, 1, 12, 3, 1.25);
    setFloorRect(floors, 13, 1, 13, 3, 1.5);

    // 2F East Keep Battlements (+1.50m)
    setCeilRect(ceils, 14, 1, 18, 16, 3.8);
    setFloorRect(floors, 14, 2, 14, 2, 1.5);
    setFloorRect(floors, 15, 1, 18, 14, 1.5);
    setFloorRect(floors, 17, 5, 17, 5, 1.5);
    setFloorRect(floors, 14, 7, 14, 7, 1.5);
    setFloorRect(floors, 17, 10, 17, 10, 1.5);
    setFloorRect(floors, 14, 12, 14, 12, 1.5);
    setFloorRect(floors, 15, 15, 15, 15, 1.5);

    // Double-Height Grand Central Keep Atrium (1F = 0.0m, Ceiling = 3.85m)
    setCeilRect(ceils, 6, 5, 13, 15, 3.85);
    setFloorRect(floors, 8, 7, 11, 9, 0.25); // Elevated Oak War Room (1F dais)

    // West Atrium Grand Staircase connecting 1F (0.0m) up to 2F Skybridge (+1.50m)
    setFloorRect(floors, 6, 5, 6, 5, 1.25);
    setFloorRect(floors, 6, 6, 6, 6, 1.0);
    setFloorRect(floors, 6, 7, 6, 7, 0.75);
    setFloorRect(floors, 5, 7, 5, 7, 0.5);
    setFloorRect(floors, 4, 7, 4, 7, 0.25);
    setFloorRect(floors, 6, 8, 6, 8, 0.5);
    setFloorRect(floors, 6, 9, 6, 9, 0.25);

    // South-East Atrium Staircase connecting 1F up to Upper Door (14, 12) (+1.50m)
    setFloorRect(floors, 13, 12, 13, 12, 1.25);
    setFloorRect(floors, 13, 11, 13, 11, 1.0);
    setFloorRect(floors, 12, 11, 12, 11, 0.75);
    setFloorRect(floors, 11, 11, 11, 11, 0.5);
    setFloorRect(floors, 10, 11, 10, 11, 0.25);

    // L-Shaped 2nd Floor Keep Atrium Skybridge & Balcony (+1.50m)
    bridges.push(
      {
        id: 'l5-2f-keep-skybridge',
        x1: 7,
        y1: 5,
        x2: 13,
        y2: 6,
        topZ: 1.5,
        thickness: 0.16,
        railingSides: ['N', 'S'],
      },
      {
        id: 'l5-2f-keep-balcony-east',
        x1: 13,
        y1: 5,
        x2: 14,
        y2: 9,
        topZ: 1.5,
        thickness: 0.16,
        railingSides: ['W', 'S'],
      }
    );

    // Grand 6-Step South Exit Staircase climbing from 1F (0.0m) up to 2F Finale Gallery (+1.50m)
    setCeilRect(ceils, 1, 16, 18, 16, 3.8);
    setFloorRect(floors, 10, 16, 10, 16, 0.25);
    setFloorRect(floors, 11, 16, 11, 16, 0.5);
    setFloorRect(floors, 12, 16, 12, 16, 0.75);
    setFloorRect(floors, 13, 16, 13, 16, 1.0);
    setFloorRect(floors, 14, 16, 14, 16, 1.25);
    setFloorRect(floors, 15, 16, 18, 16, 1.5);
  }
);

/**
 * Level 6: Overlord Sanctum (Two-Story Boss Cathedral)
 * - 1F (0.0m..0.50m): Iron Overlord Throne Arena under a soaring 4.0m Cathedral Ceiling
 * - Three Grand 6-Step Staircases (North Gallery, West Arena, & South Gallery) climbing to 2F!
 * - 2F (+1.50m): Full East Sanctum, Boss Overlook Mezzanine, Overhead Battle Skybridge, & 2F Escape Elevator!
 */
export const DEFAULT_LEVEL_6: LevelData = parseAsciiLevel(
  'level-6',
  'Floor 6: Overlord Sanctum',
  'bunker',
  [
    'BBBRBBBBBRRBBBBBRBBB',
    'B....B..A..H..B..T.B',
    'BP...D..Z.G...D..E.B',
    'B..A.B........B....B',
    'BBDBBBBBBDBBBBBBDBBB',
    'B..H.B........B..A.B',
    'B....D..R..R..D....B',
    'B....B........B....B',
    'B.A..D....O...D...XB',
    'B....B........B....B',
    'B....D..R..R..D....B',
    'B..H.B........B..H.B',
    'BBDBBBBBBDBBBBBBDBBB',
    'B..A.B........B....B',
    'B....D..Z.G...D..E.B',
    'B..T.B..A..H..B..T.B',
    'B....B........B....B',
    'BBBRBBBBBRRBBBBBRBBB',
  ],
  'E',
  null,
  (floors, ceils, bridges) => {
    setCeilRect(ceils, 1, 1, 4, 3, 2.4);

    // Towering Double-Story Boss Arena Cathedral Ceiling (4.0m)
    setCeilRect(ceils, 6, 1, 18, 16, 3.95);
    setCeilRect(ceils, 6, 5, 13, 11, 4.0);

    // Grand North Gallery Staircase (0.0m -> +1.50m)
    setFloorRect(floors, 6, 1, 6, 3, 0.0);
    setFloorRect(floors, 7, 1, 8, 3, 0.25);
    setFloorRect(floors, 9, 1, 9, 3, 0.5);
    setFloorRect(floors, 9, 4, 9, 4, 0.25); // North Arena entry walking underneath 2F Battle Bridge
    setFloorRect(floors, 10, 1, 10, 3, 0.75);
    setFloorRect(floors, 11, 1, 11, 3, 1.0);
    setFloorRect(floors, 12, 1, 12, 3, 1.25);
    setFloorRect(floors, 13, 1, 13, 3, 1.5);

    // Grand South Gallery Staircase (0.0m -> +1.50m)
    setFloorRect(floors, 6, 13, 6, 16, 0.0);
    setFloorRect(floors, 7, 13, 8, 16, 0.25);
    setFloorRect(floors, 9, 13, 9, 16, 0.5);
    setFloorRect(floors, 9, 12, 9, 12, 0.25); // South Arena entry
    setFloorRect(floors, 10, 13, 10, 16, 0.75);
    setFloorRect(floors, 11, 13, 11, 16, 1.0);
    setFloorRect(floors, 12, 13, 12, 16, 1.25);
    setFloorRect(floors, 13, 13, 13, 16, 1.5);

    // 2F East Sanctum & Escape Elevator (+1.50m)
    setFloorRect(floors, 14, 2, 14, 2, 1.5);
    setFloorRect(floors, 14, 6, 14, 6, 1.5);
    setFloorRect(floors, 14, 8, 14, 8, 1.5);
    setFloorRect(floors, 14, 10, 14, 10, 1.5);
    setFloorRect(floors, 14, 14, 14, 14, 1.5);
    setFloorRect(floors, 15, 1, 18, 16, 1.5);
    setFloorRect(floors, 16, 4, 16, 4, 1.5);
    setFloorRect(floors, 16, 12, 16, 12, 1.5);

    // Stepped Iron Overlord Throne Dais on 1F Center (+0.25m -> +0.50m)
    setFloorRect(floors, 8, 7, 12, 9, 0.25);
    setFloorRect(floors, 9, 7, 11, 9, 0.5);

    // West Arena Grand Staircase climbing straight from 1F Arena up to the 2F Overlord Battle Bridge!
    setFloorRect(floors, 6, 5, 6, 5, 1.25);
    setFloorRect(floors, 6, 6, 6, 6, 1.0);
    setFloorRect(floors, 5, 6, 5, 6, 0.75);
    setFloorRect(floors, 4, 6, 4, 6, 0.5);
    setFloorRect(floors, 3, 6, 3, 6, 0.25);
    setFloorRect(floors, 6, 7, 6, 7, 0.75);
    setFloorRect(floors, 6, 8, 6, 8, 0.5);
    setFloorRect(floors, 5, 8, 5, 8, 0.25);
    setFloorRect(floors, 6, 9, 6, 9, 0.25);

    // 2nd Floor Boss Overlook Balcony & Overhead Steel Battle Bridge (+1.50m)
    bridges.push(
      {
        id: 'l6-2f-overlord-bridge',
        x1: 7,
        y1: 5,
        x2: 13,
        y2: 6,
        topZ: 1.5,
        thickness: 0.16,
        railingSides: ['N', 'S'],
      },
      {
        id: 'l6-2f-east-overlook',
        x1: 13,
        y1: 5,
        x2: 14,
        y2: 12,
        topZ: 1.5,
        thickness: 0.16,
        railingSides: ['W'],
      }
    );
  }
);

export function getDefaultLevels(): LevelData[] {
  return [
    cloneLevel(DEFAULT_LEVEL_1),
    cloneLevel(DEFAULT_LEVEL_2),
    cloneLevel(DEFAULT_LEVEL_3),
    cloneLevel(DEFAULT_LEVEL_4),
    cloneLevel(DEFAULT_LEVEL_5),
    cloneLevel(DEFAULT_LEVEL_6),
  ];
}

export function cloneLevel(level: LevelData): LevelData {
  const ensured = ensureLevelHeights(level);
  return {
    ...ensured,
    grid: ensured.grid.map((row) => [...row]),
    floorHeights: ensured.floorHeights!.map((row) => [...row]),
    ceilingHeights: ensured.ceilingHeights!.map((row) => [...row]),
    bridges: ensured.bridges!.map((b) => ({
      ...b,
      railingSides: b.railingSides ? [...b.railingSides] : undefined,
    })),
    playerSpawn: { ...ensured.playerSpawn },
    enemies: ensured.enemies.map((e) => ({ ...e })),
    pickups: ensured.pickups.map((p) => ({ ...p })),
  };
}

/**
 * Resizes a level cleanly to any width & height between MIN_LEVEL_SIZE (10) and MAX_LEVEL_SIZE (40).
 * - Expanding automatically opens the previous right/bottom outer border wall so new wings connect
 *   directly to the existing map, while sealing the new outer perimeter.
 * - Shrinking trims out-of-bounds tiles/bridges/entities and keeps playerSpawn on a valid interior floor.
 */
export function resizeLevel(
  level: LevelData,
  nextWidth: number,
  nextHeight: number
): LevelData {
  const targetW = Math.max(
    MIN_LEVEL_SIZE,
    Math.min(MAX_LEVEL_SIZE, Math.round(nextWidth))
  );
  const targetH = Math.max(
    MIN_LEVEL_SIZE,
    Math.min(MAX_LEVEL_SIZE, Math.round(nextHeight))
  );

  const src = ensureLevelHeights(level);
  if (targetW === src.width && targetH === src.height) {
    return cloneLevel(src);
  }

  const wallTile =
    src.theme === 'bunker' ? TileType.BlueBunker : TileType.StoneWall;

  // Estimate dominant ceiling height so expanded wings match the map's architecture (e.g. 2-floor 3.7m)
  let dominantCeil = DEFAULT_CEIL_HEIGHT;
  for (let y = 1; y < src.height - 1; y++) {
    for (let x = 1; x < src.width - 1; x++) {
      const c = src.ceilingHeights![y][x];
      if (c > dominantCeil) dominantCeil = c;
    }
  }
  if (dominantCeil < 2.2) dominantCeil = 2.2;

  const grid: TileType[][] = [];
  const floorHeights: number[][] = [];
  const ceilingHeights: number[][] = [];

  for (let y = 0; y < targetH; y++) {
    const row: TileType[] = [];
    const fRow: number[] = [];
    const cRow: number[] = [];
    for (let x = 0; x < targetW; x++) {
      const isNewBorder =
        x === 0 || y === 0 || x === targetW - 1 || y === targetH - 1;
      if (x < src.width && y < src.height) {
        const oldTile = src.grid[y][x];
        const wasOldEastBorder =
          targetW > src.width && x === src.width - 1 && y > 0 && y < targetH - 1;
        const wasOldSouthBorder =
          targetH > src.height && y === src.height - 1 && x > 0 && x < targetW - 1;

        const isStandardPerimeterWall =
          oldTile === TileType.StoneWall ||
          oldTile === TileType.BlueBunker ||
          oldTile === TileType.WoodPanel ||
          oldTile === TileType.BannerStone;

        if (isNewBorder) {
          // Keep ExitSwitch / BannerStone if on a retained border edge, else seal with wallTile
          row.push(isWallTile(oldTile) ? oldTile : wallTile);
        } else if ((wasOldEastBorder || wasOldSouthBorder) && isStandardPerimeterWall) {
          // Open the old seam wall so newly expanded space is immediately connected
          row.push(TileType.Empty);
        } else {
          row.push(oldTile);
        }
        fRow.push(src.floorHeights![y][x]);
        cRow.push(src.ceilingHeights![y][x]);
      } else {
        row.push(isNewBorder ? wallTile : TileType.Empty);
        fRow.push(0);
        cRow.push(dominantCeil);
      }
    }
    grid.push(row);
    floorHeights.push(fRow);
    ceilingHeights.push(cRow);
  }

  // Filter & clip overhead bridges so they stay strictly inside the new playable interior
  const bridges: LevelBridge[] = [];
  for (const br of src.bridges ?? []) {
    const x1 = Math.max(1, Math.min(targetW - 2, br.x1));
    const y1 = Math.max(1, Math.min(targetH - 2, br.y1));
    const x2 = Math.max(1, Math.min(targetW - 1, br.x2));
    const y2 = Math.max(1, Math.min(targetH - 1, br.y2));
    if (x2 - x1 >= 1 && y2 - y1 >= 1) {
      bridges.push({
        ...br,
        x1,
        y1,
        x2,
        y2,
        railingSides: br.railingSides ? [...br.railingSides] : undefined,
      });
    }
  }

  const isInsideOpen = (wx: number, wy: number): boolean => {
    const tx = Math.floor(wx);
    const ty = Math.floor(wy);
    return (
      tx >= 1 &&
      ty >= 1 &&
      tx < targetW - 1 &&
      ty < targetH - 1 &&
      grid[ty][tx] === TileType.Empty
    );
  };

  const enemies = src.enemies
    .filter((e) => isInsideOpen(e.x, e.y))
    .map((e) => ({ ...e }));

  const pickups = src.pickups
    .filter((p) => isInsideOpen(p.x, p.y))
    .map((p) => ({ ...p }));

  // Keep player spawn valid on an interior empty floor tile
  let spawnX = Math.max(1.5, Math.min(targetW - 1.5, src.playerSpawn.x));
  let spawnY = Math.max(1.5, Math.min(targetH - 1.5, src.playerSpawn.y));
  const stx = Math.floor(spawnX);
  const sty = Math.floor(spawnY);
  if (grid[sty][stx] !== TileType.Empty) {
    let found = false;
    for (let r = 1; r <= Math.max(targetW, targetH) && !found; r++) {
      for (let dy = -r; dy <= r && !found; dy++) {
        for (let dx = -r; dx <= r && !found; dx++) {
          const nx = stx + dx;
          const ny = sty + dy;
          if (
            nx >= 1 &&
            ny >= 1 &&
            nx < targetW - 1 &&
            ny < targetH - 1 &&
            grid[ny][nx] === TileType.Empty
          ) {
            spawnX = nx + 0.5;
            spawnY = ny + 0.5;
            found = true;
          }
        }
      }
    }
    if (!found) {
      grid[sty][stx] = TileType.Empty;
      spawnX = stx + 0.5;
      spawnY = sty + 0.5;
    }
  }

  return {
    ...src,
    width: targetW,
    height: targetH,
    grid,
    floorHeights,
    ceilingHeights,
    bridges,
    playerSpawn: {
      ...src.playerSpawn,
      x: spawnX,
      y: spawnY,
    },
    enemies,
    pickups,
  };
}

export function createBlankLevel(
  index: number,
  width = 16,
  height = 16,
  theme: 'stone' | 'bunker' = 'stone'
): LevelData {
  const wallTile = theme === 'bunker' ? TileType.BlueBunker : TileType.StoneWall;
  const grid: TileType[][] = [];
  for (let y = 0; y < height; y++) {
    const row: TileType[] = [];
    for (let x = 0; x < width; x++) {
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        row.push(wallTile);
      } else {
        row.push(TileType.Empty);
      }
    }
    grid.push(row);
  }

  const { floorHeights, ceilingHeights } = createEmptyHeightGrids(
    width,
    height,
    2.2
  );

  // Place a dividing wall with a door, a stepped platform on the east side, a guard, and an exit switch
  const midX = Math.floor(width / 2);
  for (let y = 1; y < height - 1; y++) {
    grid[y][midX] = wallTile;
  }
  const doorY = Math.floor(height / 2);
  grid[doorY][midX] = TileType.Door;
  grid[doorY][width - 2] = TileType.ExitSwitch;

  // Give custom sectors a welcoming 3D stepped dais on the east side
  setFloorRect(floorHeights, midX + 2, doorY - 2, width - 3, doorY + 2, 0.25);
  setFloorRect(floorHeights, midX + 4, doorY - 1, width - 3, doorY + 1, 0.5);

  return {
    id: `custom-${Date.now()}-${index}`,
    name: `Floor ${index}: Custom Sector`,
    theme,
    width,
    height,
    grid,
    floorHeights,
    ceilingHeights,
    bridges: [],
    playerSpawn: { x: 2.5, y: doorY + 0.5, dir: 'E' },
    enemies: [
      {
        id: `custom-guard-1`,
        kind: 'guard',
        x: midX + 3.5,
        y: doorY + 0.5,
      },
    ],
    pickups: [
      {
        id: `custom-ammo-1`,
        kind: 'ammo',
        x: 3.5,
        y: doorY - 1.5,
      },
    ],
    nextLevelId: null,
  };
}

/**
 * Creates a ready-to-play 16x16 Two-Story Fortress template with a Ground Floor (1F, 0.0m),
 * a central 6-step Grand Staircase, a full Second Floor (2F, +1.50m) with room-over-room
 * overlook balconies, and a 2nd-floor Exit Switch.
 */
export function createTwoFloorLevel(
  index: number,
  theme: 'stone' | 'bunker' = 'stone'
): LevelData {
  const width = 16;
  const height = 16;
  const wallTile = theme === 'bunker' ? TileType.BlueBunker : TileType.StoneWall;
  const trimTile = theme === 'bunker' ? TileType.BannerStone : TileType.WoodPanel;
  const grid: TileType[][] = [];

  for (let y = 0; y < height; y++) {
    const row: TileType[] = [];
    for (let x = 0; x < width; x++) {
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        row.push(wallTile);
      } else {
        row.push(TileType.Empty);
      }
    }
    grid.push(row);
  }

  // Architectural columns framing the central staircase & 2F gallery
  grid[5][4] = trimTile;
  grid[10][4] = trimTile;
  grid[5][10] = wallTile;
  grid[6][10] = wallTile;
  grid[9][10] = wallTile;
  grid[10][10] = wallTile;
  // Hidden North-West secret treasure alcove behind a Secret Push-Wall
  grid[1][3] = wallTile;
  grid[2][3] = TileType.SecretWall;
  grid[3][1] = wallTile;
  grid[3][2] = wallTile;
  grid[3][3] = wallTile;
  // Upper-floor dividing wall with 2F doors flanking the staircase landing
  for (let y = 1; y < height - 1; y++) {
    if (y === 3 || y === 7 || y === 8 || y === 12) continue;
    grid[y][10] = wallTile;
  }
  grid[3][10] = TileType.Door;
  grid[12][10] = TileType.Door;
  grid[7][14] = TileType.ExitSwitch;

  const { floorHeights, ceilingHeights } = createEmptyHeightGrids(
    width,
    height,
    3.7
  );

  // Central 6-Step Grand Staircase (y = 7..8, x = 4..9 -> climbs from 0.0m to 1.50m!)
  setFloorRect(floorHeights, 4, 7, 4, 8, 0.25);
  setFloorRect(floorHeights, 5, 7, 5, 8, 0.5);
  setFloorRect(floorHeights, 6, 7, 6, 8, 0.75);
  setFloorRect(floorHeights, 7, 7, 7, 8, 1.0);
  setFloorRect(floorHeights, 8, 7, 8, 8, 1.25);
  setFloorRect(floorHeights, 9, 7, 9, 8, 1.5);

  // Full Second Floor East Gallery (+1.50m) including upper doors & Exit Switch
  setFloorRect(floorHeights, 10, 1, 14, 14, 1.5);

  const bridges: LevelBridge[] = [
    {
      id: `custom-2f-balcony-north-${index}`,
      x1: 6,
      y1: 2,
      x2: 10,
      y2: 4,
      topZ: 1.5,
      thickness: 0.16,
      railingSides: ['N', 'S', 'W'],
    },
    {
      id: `custom-2f-balcony-south-${index}`,
      x1: 6,
      y1: 11,
      x2: 10,
      y2: 13,
      topZ: 1.5,
      thickness: 0.16,
      railingSides: ['N', 'S', 'W'],
    },
  ];

  return {
    id: `custom-2f-${Date.now()}-${index}`,
    name: `Floor ${index}: Two-Story Citadel`,
    theme,
    width,
    height,
    grid,
    floorHeights,
    ceilingHeights,
    bridges,
    playerSpawn: { x: 2.5, y: 7.5, dir: 'E' },
    enemies: [
      { id: `c2f-guard-1`, kind: 'guard', x: 4.5, y: 3.5 },
      { id: `c2f-zombie-1`, kind: 'zombie', x: 7.5, y: 8.5 },
      { id: `c2f-enforcer-1`, kind: 'enforcer', x: 12.5, y: 7.5 },
      { id: `c2f-guard-2`, kind: 'guard', x: 12.5, y: 3.5 },
    ],
    pickups: [
      { id: `c2f-ammo-1`, kind: 'ammo', x: 2.5, y: 12.5 },
      { id: `c2f-medkit-1`, kind: 'medkit', x: 12.5, y: 12.5 },
      { id: `c2f-gold-1`, kind: 'treasure', x: 7.5, y: 3.0 },
      { id: `c2f-secret-gold-1`, kind: 'treasure', x: 1.5, y: 1.5 },
      { id: `c2f-secret-hp-1`, kind: 'medkit', x: 2.5, y: 1.5 },
    ],
    nextLevelId: null,
  };
}

export interface LevelValidationResult {
  valid: boolean;
  warnings: string[];
  errors: string[];
  doorCount: number;
  secretCount: number;
  exitCount: number;
  guardCount: number;
  enforcerCount: number;
  zombieCount: number;
  bossCount: number;
}

export function validateLevel(level: LevelData): LevelValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  let doorCount = 0;
  let secretCount = 0;
  let exitCount = 0;

  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < level.width; x++) {
      const t = level.grid[y]?.[x];
      if (t === TileType.Door) doorCount++;
      if (t === TileType.SecretWall) secretCount++;
      if (t === TileType.ExitSwitch) exitCount++;
    }
  }

  const sx = Math.floor(level.playerSpawn.x);
  const sy = Math.floor(level.playerSpawn.y);
  if (
    sx < 0 ||
    sy < 0 ||
    sx >= level.width ||
    sy >= level.height ||
    level.grid[sy][sx] !== TileType.Empty
  ) {
    errors.push('Player spawn must sit on an empty floor tile.');
  }

  if (exitCount === 0) {
    warnings.push('No Exit Switch placed (level cannot be exited).');
  }

  const guardCount = level.enemies.filter((e) => e.kind === 'guard').length;
  const enforcerCount = level.enemies.filter((e) => e.kind === 'enforcer').length;
  const zombieCount = level.enemies.filter((e) => e.kind === 'zombie').length;
  const bossCount = level.enemies.filter((e) => e.kind === 'boss').length;

  return {
    valid: errors.length === 0,
    warnings,
    errors,
    doorCount,
    secretCount,
    exitCount,
    guardCount,
    enforcerCount,
    zombieCount,
    bossCount,
  };
}

const LEGACY_STORAGE_KEYS = [
  'iron_citadel_3d_levels_v6',
  'iron_citadel_3d_levels_v5',
  'iron_citadel_3d_levels_v4',
  'iron_citadel_3d_levels_v3',
  'iron_citadel_3d_levels_v2',
  'iron_citadel_3d_levels_v1',
];
const STORAGE_KEY = 'iron_citadel_3d_levels_v7';

export function loadStoredLevels(): LevelData[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return getDefaultLevels();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return (parsed as LevelData[]).map((lv) => ensureLevelHeights(lv));
      }
    }
    // Preserve user-built custom floors from earlier versions while upgrading to Two-Floor campaign maps
    for (const legacyKey of LEGACY_STORAGE_KEYS) {
      const legacyRaw = window.localStorage.getItem(legacyKey);
      if (legacyRaw) {
        const legacyParsed = JSON.parse(legacyRaw);
        if (Array.isArray(legacyParsed)) {
          const customFloors = (legacyParsed as LevelData[])
            .filter((lv) => lv && typeof lv.id === 'string' && lv.id.startsWith('custom-'))
            .map((lv) => ensureLevelHeights(lv));
          if (customFloors.length > 0) {
            const merged = [...getDefaultLevels(), ...customFloors];
            saveStoredLevels(merged);
            return merged;
          }
        }
      }
    }
    return getDefaultLevels();
  } catch {
    return getDefaultLevels();
  }
}

export function saveStoredLevels(levels: LevelData[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(levels));
  } catch {
    // Ignore quota errors
  }
}

export function clearStoredLevels(): LevelData[] {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      for (const legacyKey of LEGACY_STORAGE_KEYS) {
        window.localStorage.removeItem(legacyKey);
      }
    } catch {
      // ignore
    }
  }
  return getDefaultLevels();
}
