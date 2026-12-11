import {
  WEAPON_SPECS,
  cloneLevel,
  dirToAngle,
  getFloorHeightAt,
  getSupportSurfaceAt,
  isWallTile,
  tileKey,
} from './levels';
import {
  castRay,
  getTileAt,
  hasLineOfSight,
  isTileSolidForMovement,
  moveWithCollision,
  wallFaceKey,
} from './raycast';
import {
  DoorRuntime,
  EnemyEntity,
  EnemyHitboxes,
  GameState,
  HitZone,
  HitboxCylinder,
  HudSnapshot,
  InputState,
  LevelData,
  Particle,
  PickupEntity,
  PlayerState,
  SoundEvent,
  TileType,
  WallDecal,
  WallDecalKind,
  WeaponId,
} from './types';

const PARTICLE_POOL_SIZE = 96;
const MAX_DECALS_PER_FACE = 6;
const MAX_TOTAL_WALL_DECALS = 120;
const MAX_CONCURRENT_ATTACKERS = 3;
const PLAYER_MOVE_SPEED = 3.65;
const PLAYER_CROUCH_SPEED = 2.15;
const PLAYER_TURN_SPEED = 2.45;
const PLAYER_PITCH_SPEED = 1.95;
const MAX_PITCH_RAD = 1.15;
const PLAYER_GRAVITY = 13.8;
const PLAYER_JUMP_VEL = 4.65;
const PLAYER_STEP_HEIGHT = 0.44;
const PLAYER_STAND_EYE = 0.68;
const PLAYER_CROUCH_EYE = 0.38;
const PLAYER_STAND_HEIGHT = 0.88;
const PLAYER_CROUCH_HEIGHT = 0.54;
const DOOR_SPEED = 1.65;
const DOOR_HOLD_SECONDS = 4.2;

function createParticlePool(): Particle[] {
  const pool: Particle[] = [];
  for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
    pool.push({
      active: false,
      x: 0,
      y: 0,
      z: 0.5,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0.3,
      size: 0.08,
      color: '#f59e0b',
    });
  }
  return pool;
}

function spawnParticles(
  state: GameState,
  x: number,
  y: number,
  z: number,
  count: number,
  color: string,
  spread = 1.6,
  size = 0.09
): void {
  let spawned = 0;
  for (let i = 0; i < state.particles.length && spawned < count; i++) {
    const p = state.particles[i];
    if (!p.active) {
      const ang = (spawned / Math.max(1, count)) * Math.PI * 2 + (i % 5) * 0.25;
      const spd = (0.35 + ((i * 37) % 100) / 140) * spread;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(ang) * spd;
      p.vy = Math.sin(ang) * spd;
      p.vz = 0.4 + ((i * 19) % 100) / 160;
      p.life = 0.22 + ((i * 13) % 100) / 360;
      p.maxLife = p.life;
      p.size = size;
      p.color = color;
      spawned++;
    }
  }
}

export function pushSound(state: GameState, event: SoundEvent): void {
  if (state.soundQueue.length < 16) {
    state.soundQueue.push(event);
  }
}

function detectSecretStyle(level: LevelData, x: number, y: number): TileType {
  const counts = new Map<TileType, number>();
  const neighbors = [
    getTileAt(level, x - 1, y),
    getTileAt(level, x + 1, y),
    getTileAt(level, x, y - 1),
    getTileAt(level, x, y + 1),
  ];
  for (const nt of neighbors) {
    if (
      nt === TileType.StoneWall ||
      nt === TileType.BlueBunker ||
      nt === TileType.WoodPanel ||
      nt === TileType.BannerStone
    ) {
      counts.set(nt, (counts.get(nt) ?? 0) + 1);
    }
  }
  let best: TileType =
    level.theme === 'bunker' ? TileType.BlueBunker : TileType.StoneWall;
  let bestCount = 0;
  for (const [t, c] of counts.entries()) {
    if (c > bestCount) {
      best = t;
      bestCount = c;
    }
  }
  return best;
}

function buildDoors(level: LevelData): Map<string, DoorRuntime> {
  const doors = new Map<string, DoorRuntime>();
  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < level.width; x++) {
      const tile = level.grid[y][x];
      if (tile === TileType.Door || tile === TileType.SecretWall) {
        const upWall = isWallTile(getTileAt(level, x, y - 1));
        const downWall = isWallTile(getTileAt(level, x, y + 1));
        const leftWall = isWallTile(getTileAt(level, x - 1, y));
        const rightWall = isWallTile(getTileAt(level, x + 1, y));
        // If walls are above and below, corridor runs horizontally -> panel is E-W divider ('ew')
        const orientation: 'ns' | 'ew' =
          upWall && downWall && !(leftWall && rightWall) ? 'ew' : 'ns';

        if (tile === TileType.SecretWall) {
          // Slide laterally into a neighboring solid wall pocket so the concealed block vanishes cleanly
          let slideDx = 0;
          let slideDy = 0;
          if (orientation === 'ns') {
            slideDx = rightWall ? 1 : leftWall ? -1 : 1;
          } else {
            slideDy = downWall ? 1 : upWall ? -1 : 1;
          }
          doors.set(tileKey(x, y), {
            tx: x,
            ty: y,
            openAmount: 0,
            state: 'closed',
            openTimer: 0,
            orientation,
            isSecret: true,
            secretStyle: detectSecretStyle(level, x, y),
            slideDx,
            slideDy,
            discovered: false,
          });
        } else {
          doors.set(tileKey(x, y), {
            tx: x,
            ty: y,
            openAmount: 0,
            state: 'closed',
            openTimer: 0,
            orientation,
          });
        }
      }
    }
  }
  return doors;
}

function rotateAngleToward(
  current: number,
  target: number,
  maxDelta: number
): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) <= maxDelta) return target;
  return current + Math.sign(diff) * maxDelta;
}

function buildEnemies(level: LevelData): EnemyEntity[] {
  return level.enemies.map((e, idx) => {
    const isBoss = e.kind === 'boss';
    const isEnforcer = e.kind === 'enforcer';
    const isZombie = e.kind === 'zombie';
    const maxHp = isBoss ? 950 : isEnforcer ? 145 : isZombie ? 75 : 65;
    const initialAngle = isBoss
      ? Math.PI
      : ((idx * 2 + (isZombie ? 1 : 0)) % 8) * (Math.PI / 4);
    const startZ =
      e.z !== undefined
        ? e.z
        : getFloorHeightAt(level, Math.floor(e.x), Math.floor(e.y));
    return {
      id: e.id,
      kind: e.kind,
      x: e.x,
      y: e.y,
      z: startZ,
      vz: 0,
      angle: initialAngle,
      hp: maxHp,
      maxHp,
      speed: isBoss ? 1.8 : isZombie ? 2.85 : isEnforcer ? 1.95 : 1.55,
      state: 'idle',
      stateTimer: 0,
      animTime: idx * 0.37,
      hitFlashTimer: 0,
      attackCooldown: isBoss ? 0.9 : isZombie ? 0.25 : isEnforcer ? 0.72 : 0.6,
      burstRemaining: 0,
      alerted: false,
      hasAttackToken: false,
      strafeDir: idx % 2 === 0 ? 1 : -1,
      strafeTimer: 1.2 + (idx % 3) * 0.4,
      lastSeenX: e.x,
      lastSeenY: e.y,
      memoryTimer: 0,
      bossPhase: isBoss ? 1 : 0,
      reinforcementsSpawned: false,
      radius: isBoss ? 0.44 : isEnforcer ? 0.34 : 0.28,
      height: isBoss ? 1.38 : isEnforcer ? 1.02 : 0.94,
      scoreValue: isBoss ? 2500 : isEnforcer ? 350 : isZombie ? 200 : 150,
    };
  });
}

function buildPickups(level: LevelData): PickupEntity[] {
  return level.pickups.map((p) => ({
    id: p.id,
    kind: p.kind,
    x: p.x,
    y: p.y,
    z:
      p.z !== undefined
        ? p.z
        : getFloorHeightAt(level, Math.floor(p.x), Math.floor(p.y)),
    collected: false,
  }));
}

export function createInitialPlayer(
  level: LevelData,
  carryOver?: Partial<Pick<PlayerState, 'hp' | 'weapons' | 'activeWeapon'>>
): PlayerState {
  const defaultWeapons: PlayerState['weapons'] = {
    mg: { id: 'mg', mag: WEAPON_SPECS.mg.magSize, reserve: 108 },
    pistol: { id: 'pistol', mag: WEAPON_SPECS.pistol.magSize, reserve: 32 },
    shotgun: { id: 'shotgun', mag: WEAPON_SPECS.shotgun.magSize, reserve: 18 },
    rocket: { id: 'rocket', mag: WEAPON_SPECS.rocket.magSize, reserve: 0 },
  };
  const spawnZ =
    level.playerSpawn.z !== undefined
      ? level.playerSpawn.z
      : getFloorHeightAt(
          level,
          Math.floor(level.playerSpawn.x),
          Math.floor(level.playerSpawn.y)
        );

  return {
    x: level.playerSpawn.x,
    y: level.playerSpawn.y,
    z: spawnZ,
    vz: 0,
    grounded: true,
    crouching: false,
    eyeOffset: PLAYER_STAND_EYE,
    angle: dirToAngle(level.playerSpawn.dir),
    pitch: 0,
    hp: carryOver?.hp ? Math.min(100, Math.max(50, carryOver.hp)) : 100,
    maxHp: 100,
    radius: 0.26,
    activeWeapon: carryOver?.activeWeapon ?? 'mg',
    weapons: carryOver?.weapons
      ? {
          mg: { ...carryOver.weapons.mg },
          pistol: { ...carryOver.weapons.pistol },
          shotgun: carryOver.weapons.shotgun
            ? { ...carryOver.weapons.shotgun }
            : { ...defaultWeapons.shotgun },
          rocket: carryOver.weapons.rocket
            ? { ...carryOver.weapons.rocket }
            : { ...defaultWeapons.rocket },
        }
      : defaultWeapons,
    weaponPhase: 'idle',
    weaponTimer: 0,
    weaponDuration: 0,
    reloadStageTriggered: 0,
    bobPhase: 0,
    bobAmount: 0,
    recoilOffset: 0,
    muzzleFlashTimer: 0,
    damageFlashTimer: 0,
    healFlashTimer: 0,
    hitMarkerTimer: 0,
    lastHitZone: null,
    headshotBannerTimer: 0,
    fireBufferTimer: 0,
  };
}

export function createGameState(
  level: LevelData,
  levelIndex: number,
  options?: {
    phase?: GameState['phase'];
    carryPlayer?: Partial<Pick<PlayerState, 'hp' | 'weapons' | 'activeWeapon'>>;
    carryScore?: number;
  }
): GameState {
  const cloned = cloneLevel(level);
  const player = createInitialPlayer(cloned, options?.carryPlayer);
  const doors = buildDoors(cloned);
  let totalSecrets = 0;
  for (const d of doors.values()) {
    if (d.isSecret) totalSecrets++;
  }
  const state: GameState = {
    phase: options?.phase ?? 'playing',
    endReason: null,
    levelIndex,
    level: cloned,
    player,
    doors,
    enemies: buildEnemies(cloned),
    pickups: buildPickups(cloned),
    particles: createParticlePool(),
    projectiles: [],
    explosions: [],
    wallDecals: new Map<string, WallDecal[]>(),
    exitActivated: false,
    exitTransitionTimer: 0,
    hitstopTimer: 0,
    trauma: 0,
    elapsedSeconds: 0,
    score: options?.carryScore ?? 0,
    kills: 0,
    headshots: 0,
    shotsFired: 0,
    shotsHit: 0,
    damageTaken: 0,
    interactPrompt: null,
    statusMessage: null,
    statusMessageTimer: 0,
    soundQueue: [],
    explored: new Uint8Array(cloned.width * cloned.height),
    secretsFound: 0,
    totalSecrets,
    frozenStats: null,
  };
  markExploredAroundPlayer(state);
  return state;
}

function markExploredAroundPlayer(state: GameState): void {
  const px = Math.floor(state.player.x);
  const py = Math.floor(state.player.y);
  const r = 4;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const tx = px + dx;
      const ty = py + dy;
      if (tx >= 0 && ty >= 0 && tx < state.level.width && ty < state.level.height) {
        state.explored[ty * state.level.width + tx] = 1;
      }
    }
  }
}

let wallDecalSeq = 1;

function addWallDecal(state: GameState, decal: WallDecal): void {
  const key = wallFaceKey(decal.mapX, decal.mapY, decal.face);
  let bucket = state.wallDecals.get(key);
  if (!bucket) {
    bucket = [];
    state.wallDecals.set(key, bucket);
  }
  if (bucket.length >= MAX_DECALS_PER_FACE) {
    bucket.shift();
  }
  bucket.push(decal);

  // Enforce global decal budget by trimming the oldest entry if needed
  let total = 0;
  for (const list of state.wallDecals.values()) {
    total += list.length;
  }
  if (total > MAX_TOTAL_WALL_DECALS) {
    for (const [k, list] of state.wallDecals.entries()) {
      if (list.length > 0) {
        list.shift();
        if (list.length === 0) state.wallDecals.delete(k);
        break;
      }
    }
  }
}

/**
 * Projects arterial blood splatters along raycast trajectories onto nearby solid wall faces.
 * Skips sliding door panels so splatters never float in open doorways.
 */
export function spawnWallBloodSplatters(
  state: GameState,
  originX: number,
  originY: number,
  dirX: number,
  dirY: number,
  kind: WallDecalKind,
  count: number,
  spreadRad: number,
  maxDist: number,
  originZ?: number
): number {
  const mag = Math.hypot(dirX, dirY);
  const baseAngle = mag > 1e-4 ? Math.atan2(dirY / mag, dirX / mag) : 0;
  const baseWorldZ =
    originZ !== undefined
      ? originZ
      : getFloorHeightAt(state.level, Math.floor(originX), Math.floor(originY)) + 0.55;
  let placed = 0;

  const tryCastAngle = (angle: number, distLimit: number): boolean => {
    const rdx = Math.cos(angle);
    const rdy = Math.sin(angle);
    const hit = castRay(state.level, state.doors, originX, originY, rdx, rdy, 18);
    if (!hit.hit || hit.isDoorFace || hit.perpWallDist > distLimit) {
      return false;
    }

    const distFactor = Math.max(0.45, 1 - hit.perpWallDist / (distLimit * 1.15));
    const baseSize = kind === 'bite_blood' ? 0.46 : 0.4;
    const size = Math.min(
      0.6,
      Math.max(0.24, baseSize * distFactor + (Math.random() - 0.5) * 0.08)
    );
    const vBase = kind === 'bite_blood' ? 0.62 : 0.67;
    const v = Math.min(0.84, Math.max(0.48, vBase + (Math.random() - 0.5) * 0.16));
    const u = Math.min(0.92, Math.max(0.08, hit.texU));
    const worldZ = baseWorldZ + (Math.random() - 0.5) * 0.24;

    addWallDecal(state, {
      id: `decal-${wallDecalSeq++}`,
      mapX: hit.mapX,
      mapY: hit.mapY,
      face: hit.face,
      u,
      v,
      worldZ,
      size,
      variant: Math.floor(Math.random() * 4),
      kind,
      age: 0,
      dripLength: 0.06 + Math.random() * 0.11,
    });
    placed++;
    return true;
  };

  // Primary directional spray cone behind the impact axis
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
    const jitter = (Math.random() - 0.5) * (spreadRad * 0.45);
    tryCastAngle(baseAngle + t * spreadRad + jitter, maxDist);
  }

  // Oblique arterial spray onto nearby corridor side walls so splatters appear immediately beside the action
  const sideAngles = [
    baseAngle + Math.PI * (0.36 + Math.random() * 0.16),
    baseAngle - Math.PI * (0.36 + Math.random() * 0.16),
  ];
  for (const sa of sideAngles) {
    tryCastAngle(sa, Math.min(3.8, maxDist * 0.85));
  }

  // Fallback sweep if still nothing hit (e.g. wide open chamber)
  if (placed === 0) {
    const fallbackOffsets = [
      Math.PI * 0.72,
      -Math.PI * 0.72,
      Math.PI,
    ];
    for (const off of fallbackOffsets) {
      if (tryCastAngle(baseAngle + off, maxDist * 1.1) && placed >= Math.min(2, count)) {
        break;
      }
    }
  }

  return placed;
}

function updateWallDecals(state: GameState, dt: number): void {
  for (const list of state.wallDecals.values()) {
    for (let i = 0; i < list.length; i++) {
      if (list[i].age < 12) {
        list[i].age = Math.min(12, list[i].age + dt);
      }
    }
  }
}

export function createEmptyInput(): InputState {
  return {
    forward: false,
    backward: false,
    strafeLeft: false,
    strafeRight: false,
    turnLeft: false,
    turnRight: false,
    lookUp: false,
    lookDown: false,
    jumpJustPressed: false,
    crouchHeld: false,
    fireHeld: false,
    fireJustPressed: false,
    reloadJustPressed: false,
    interactJustPressed: false,
    weaponSwitch: null,
    mouseDeltaX: 0,
    mouseDeltaY: 0,
  };
}

export function switchWeapon(state: GameState, target: WeaponId): boolean {
  const p = state.player;
  if (p.activeWeapon === target) return false;
  p.activeWeapon = target;
  p.weaponPhase = 'idle';
  p.weaponTimer = 0;
  p.weaponDuration = 0;
  p.reloadStageTriggered = 0;
  p.recoilOffset = 0.25;
  state.statusMessage = `Equipped ${WEAPON_SPECS[target].name}`;
  state.statusMessageTimer = 1.2;
  return true;
}

export function startReload(state: GameState): boolean {
  const p = state.player;
  const spec = WEAPON_SPECS[p.activeWeapon];
  const rt = p.weapons[p.activeWeapon];

  if (p.weaponPhase === 'reloading') return false;
  if (rt.mag >= spec.magSize) return false;
  if (rt.reserve <= 0) {
    pushSound(state, { type: 'empty_click' });
    state.statusMessage = 'No reserve ammo';
    state.statusMessageTimer = 1.1;
    return false;
  }

  p.weaponPhase = 'reloading';
  p.weaponTimer = spec.reloadDuration;
  p.weaponDuration = spec.reloadDuration;
  p.reloadStageTriggered = 0;
  pushSound(state, { type: 'reload_start' });
  return true;
}

export function finishReload(state: GameState): void {
  const p = state.player;
  const spec = WEAPON_SPECS[p.activeWeapon];
  const rt = p.weapons[p.activeWeapon];
  const needed = spec.magSize - rt.mag;
  const transfer = Math.min(needed, rt.reserve);
  rt.mag += transfer;
  rt.reserve -= transfer;
  p.weaponPhase = 'idle';
  p.weaponTimer = 0;
  p.weaponDuration = 0;
  p.reloadStageTriggered = 0;
}

function alertNearbySquad(
  state: GameState,
  originX: number,
  originY: number,
  targetX: number,
  targetY: number,
  radius: number
): void {
  for (const ally of state.enemies) {
    if (ally.state === 'dead' || ally.state === 'dying') continue;
    const d = Math.hypot(ally.x - originX, ally.y - originY);
    if (d <= radius) {
      ally.lastSeenX = targetX;
      ally.lastSeenY = targetY;
      ally.memoryTimer = Math.max(ally.memoryTimer, 7.5);
      if (ally.state === 'idle') {
        ally.alerted = true;
        ally.state = 'chase';
      }
    }
  }
}

function spawnBossReinforcements(state: GameState, boss: EnemyEntity): void {
  if (boss.reinforcementsSpawned) return;
  boss.reinforcementsSpawned = true;

  // Candidate flanking offsets around the boss sanctum
  const candidates: Array<[number, number]> = [
    [boss.x - 2, boss.y - 2],
    [boss.x - 2, boss.y + 2],
    [boss.x + 2, boss.y - 2],
    [boss.x + 2, boss.y + 2],
    [boss.x, boss.y - 3],
    [boss.x, boss.y + 3],
    [boss.x - 3, boss.y],
  ];

  let spawned = 0;
  for (const [cx, cy] of candidates) {
    if (spawned >= 2) break;
    const tx = Math.floor(cx);
    const ty = Math.floor(cy);
    if (getTileAt(state.level, tx, ty) !== TileType.Empty) continue;
    const sx = tx + 0.5;
    const sy = ty + 0.5;
    if (Math.hypot(sx - state.player.x, sy - state.player.y) < 2.4) continue;
    if (Math.hypot(sx - boss.x, sy - boss.y) < 1.1) continue;

    const sz = getFloorHeightAt(state.level, tx, ty);
    state.enemies.push({
      id: `boss-reinf-${boss.id}-${spawned}`,
      kind: 'enforcer',
      x: sx,
      y: sy,
      z: sz,
      vz: 0,
      angle: Math.atan2(state.player.y - sy, state.player.x - sx),
      hp: 130,
      maxHp: 130,
      speed: 2.0,
      state: 'chase',
      stateTimer: 0,
      animTime: spawned * 0.4,
      hitFlashTimer: 0.14,
      attackCooldown: 0.85,
      burstRemaining: 0,
      alerted: true,
      hasAttackToken: false,
      strafeDir: spawned % 2 === 0 ? 1 : -1,
      strafeTimer: 1.4,
      lastSeenX: state.player.x,
      lastSeenY: state.player.y,
      memoryTimer: 8.5,
      bossPhase: 0,
      reinforcementsSpawned: false,
      radius: 0.34,
      height: 1.02,
      scoreValue: 350,
    });
    spawnParticles(state, sx, sy, sz + 0.55, 14, '#f59e0b', 2.4, 0.09);
    spawned++;
  }
}

export interface EnemyHitboxHit {
  hitDist: number;
  hitZ: number;
  zone: HitZone;
  multiplier: number;
}

/**
 * Returns the 3 stacked 3D cylindrical hitboxes (head, body, legs) aligned to each enemy sprite's
 * rendered proportions so headshots reward precise aim with dramatically higher critical damage.
 */
export function getEnemyHitboxes(enemy: EnemyEntity): EnemyHitboxes {
  const h = enemy.height;
  const r = enemy.radius;
  const isBoss = enemy.kind === 'boss';
  return {
    head: {
      zone: 'head',
      zMin: enemy.z + h * 0.7,
      zMax: enemy.z + h * 1.06,
      radius: isBoss ? r * 0.62 : r * 0.76,
      damageMultiplier: isBoss ? 1.85 : 2.5,
    },
    body: {
      zone: 'body',
      zMin: enemy.z + h * 0.34,
      zMax: enemy.z + h * 0.7,
      radius: isBoss ? r + 0.22 : r + 0.14,
      damageMultiplier: 1.0,
    },
    legs: {
      zone: 'legs',
      zMin: enemy.z - 0.04,
      zMax: enemy.z + h * 0.34,
      radius: isBoss ? r + 0.12 : r + 0.07,
      damageMultiplier: 0.75,
    },
  };
}

function intersectRayWithCylinder(
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  tanPitch: number,
  maxDist: number,
  cx: number,
  cy: number,
  cyl: HitboxCylinder
): { hitDist: number; hitZ: number } | null {
  const dx = cx - originX;
  const dy = cy - originY;
  const forwardDot = dx * dirX + dy * dirY;
  if (forwardDot + cyl.radius < 0.05) return null;

  const perpDist = Math.abs(dx * -dirY + dy * dirX);
  if (perpDist > cyl.radius) return null;

  const halfChord = Math.sqrt(Math.max(0, cyl.radius * cyl.radius - perpDist * perpDist));
  const tH0 = Math.max(0.05, forwardDot - halfChord);
  const tH1 = forwardDot + halfChord;
  if (tH1 < 0.05 || tH0 > maxDist) return null;

  if (Math.abs(tanPitch) < 1e-6) {
    if (originZ >= cyl.zMin && originZ <= cyl.zMax) {
      return { hitDist: tH0, hitZ: originZ };
    }
    return null;
  }

  const tZa = (cyl.zMin - originZ) / tanPitch;
  const tZb = (cyl.zMax - originZ) / tanPitch;
  const tV0 = Math.min(tZa, tZb);
  const tV1 = Math.max(tZa, tZb);

  const tEnter = Math.max(tH0, tV0);
  const tExit = Math.min(tH1, tV1);
  if (tEnter > tExit || tEnter > maxDist || tExit < 0.05) return null;

  const hitDist = Math.max(0.05, tEnter);
  const hitZ = originZ + hitDist * tanPitch;
  return { hitDist, hitZ };
}

/**
 * Casts a 3D weapon ray against an enemy's head, body, and leg hitboxes, returning the earliest
 * intersected zone (including top-cap headshots when firing downward from a 2nd floor or stairs!).
 */
export function intersectRayWithEnemyHitboxes(
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  tanPitch: number,
  maxDist: number,
  enemy: EnemyEntity,
  playerPitch = 0
): EnemyHitboxHit | null {
  const boxes = getEnemyHitboxes(enemy);
  const zones: HitboxCylinder[] = [boxes.head, boxes.body, boxes.legs];
  let best: EnemyHitboxHit | null = null;

  for (let i = 0; i < zones.length; i++) {
    const cyl = zones[i];
    const hit = intersectRayWithCylinder(
      originX,
      originY,
      originZ,
      dirX,
      dirY,
      tanPitch,
      maxDist,
      enemy.x,
      enemy.y,
      cyl
    );
    if (!hit) continue;
    if (
      !best ||
      hit.hitDist < best.hitDist - 1e-4 ||
      (Math.abs(hit.hitDist - best.hitDist) <= 1e-4 &&
        cyl.damageMultiplier > best.multiplier)
    ) {
      best = {
        hitDist: hit.hitDist,
        hitZ: hit.hitZ,
        zone: cyl.zone,
        multiplier: cyl.damageMultiplier,
      };
    }
  }

  if (best) return best;

  // Classic keyboard-only horizontal aim accessibility across gentle single-step height offsets
  // (never grants free headshots — resolves strictly as a body hit)
  if (Math.abs(playerPitch) < 0.04) {
    const dx = enemy.x - originX;
    const dy = enemy.y - originY;
    const forwardDot = dx * dirX + dy * dirY;
    const perpDist = Math.abs(dx * -dirY + dy * dirX);
    if (forwardDot > 0 && perpDist <= boxes.body.radius) {
      const halfChord = Math.sqrt(
        Math.max(0, boxes.body.radius * boxes.body.radius - perpDist * perpDist)
      );
      const hitDist = Math.max(0.05, forwardDot - halfChord);
      const rayZ = originZ + hitDist * tanPitch;
      if (
        hitDist <= maxDist &&
        rayZ >= enemy.z - 0.35 &&
        rayZ <= enemy.z + enemy.height + 0.35
      ) {
        return {
          hitDist,
          hitZ: Math.max(boxes.body.zMin, Math.min(boxes.body.zMax, rayZ)),
          zone: 'body',
          multiplier: boxes.body.damageMultiplier,
        };
      }
    }
  }

  return null;
}

export function damageEnemy(
  state: GameState,
  enemy: EnemyEntity,
  amount: number,
  fromPlayerX: number,
  fromPlayerY: number,
  hitZone: HitZone = 'body',
  impactZ?: number
): void {
  if (enemy.state === 'dying' || enemy.state === 'dead') return;
  const isBoss = enemy.kind === 'boss';
  const isHeadshot = hitZone === 'head';
  enemy.hp = Math.max(0, enemy.hp - amount);
  enemy.hitFlashTimer = isBoss ? 0.11 : isHeadshot ? 0.12 : 0.085;
  enemy.alerted = true;
  enemy.lastSeenX = fromPlayerX;
  enemy.lastSeenY = fromPlayerY;
  enemy.memoryTimer = 8.0;

  if (isHeadshot) {
    state.headshots += 1;
    state.player.headshotBannerTimer = 0.65;
    pushSound(state, { type: 'headshot', volume: 1.0 });
  }

  // Squad awareness: taking fire alerts nearby guards to converge
  alertNearbySquad(state, enemy.x, enemy.y, fromPlayerX, fromPlayerY, isBoss ? 9.5 : 5.5);

  // Slight knockback away from shot (boss armor heavily resists knockback; headshots stagger harder)
  const dx = enemy.x - fromPlayerX;
  const dy = enemy.y - fromPlayerY;
  const d = Math.hypot(dx, dy) || 1;
  const knockAmt =
    (isBoss ? 0.025 : enemy.kind === 'zombie' ? 0.16 : 0.13) *
    (isHeadshot ? 1.3 : 1.0);
  const knock = moveWithCollision(
    state.level,
    state.doors,
    enemy.x,
    enemy.y,
    (dx / d) * knockAmt,
    (dy / d) * knockAmt,
    enemy.radius,
    enemy.z,
    PLAYER_STEP_HEIGHT,
    enemy.height * 0.8
  );
  enemy.x = knock.x;
  enemy.y = knock.y;

  const sparkZ =
    impactZ !== undefined
      ? impactZ
      : isHeadshot
        ? enemy.z + enemy.height * 0.86
        : hitZone === 'legs'
          ? enemy.z + enemy.height * 0.22
          : enemy.z + (isBoss ? 0.68 : 0.55);

  spawnParticles(
    state,
    enemy.x,
    enemy.y,
    sparkZ,
    isHeadshot ? 16 : isBoss ? 12 : enemy.kind === 'zombie' ? 12 : 8,
    isHeadshot
      ? '#fde047'
      : isBoss
        ? '#fbbf24'
        : enemy.kind === 'zombie'
          ? '#b91c1c'
          : '#ef4444',
    isHeadshot ? 2.8 : enemy.kind === 'zombie' ? 2.4 : 1.9,
    isHeadshot ? 0.095 : 0.08
  );
  if (isHeadshot) {
    spawnParticles(
      state,
      enemy.x,
      enemy.y,
      sparkZ,
      10,
      isBoss ? '#f97316' : '#dc2626',
      2.5,
      0.085
    );
  }

  // Project blood splatters onto walls behind/beside the Zombie whenever it takes damage
  if (enemy.kind === 'zombie') {
    const isFatal = enemy.hp <= 0;
    spawnWallBloodSplatters(
      state,
      enemy.x,
      enemy.y,
      dx / d,
      dy / d,
      'zombie_blood',
      isFatal ? 4 : isHeadshot ? 3 : 2,
      isFatal ? 0.8 : isHeadshot ? 0.65 : 0.52,
      isFatal ? 5.2 : 4.6,
      sparkZ
    );
  }

  if (enemy.hp <= 0) {
    enemy.state = 'dying';
    enemy.stateTimer = isBoss ? 0.85 : 0.45;
    enemy.hasAttackToken = false;
    state.kills += 1;
    state.score += enemy.scoreValue + (isHeadshot ? 50 : 0);
    state.hitstopTimer = isBoss ? 0.09 : isHeadshot ? 0.065 : 0.045;
    state.trauma = Math.min(1, state.trauma + (isBoss ? 0.75 : isHeadshot ? 0.36 : 0.28));
    if (isHeadshot && !isBoss) {
      state.statusMessage = 'HEADSHOT KILL! (+50)';
      state.statusMessageTimer = 1.4;
    }
    spawnParticles(
      state,
      enemy.x,
      enemy.y,
      sparkZ,
      isBoss ? 34 : isHeadshot ? 22 : 16,
      isBoss ? '#f97316' : '#dc2626',
      isBoss ? 3.5 : 2.6,
      isBoss ? 0.12 : 0.1
    );
    pushSound(state, {
      type: isBoss
        ? 'boss_die'
        : enemy.kind === 'zombie'
          ? 'zombie_die'
          : 'enemy_die',
    });

    if (isBoss) {
      state.statusMessage = isHeadshot
        ? 'IRON OVERLORD HEADSHOT DEFEAT! (+50)'
        : 'IRON OVERLORD DEFEATED!';
      state.statusMessageTimer = 3.2;
      state.pickups.push(
        {
          id: `drop-${enemy.id}-gold`,
          kind: 'treasure',
          x: enemy.x,
          y: enemy.y,
          z: enemy.z,
          collected: false,
        },
        {
          id: `drop-${enemy.id}-ammo`,
          kind: 'ammo',
          x: enemy.x + 0.3,
          y: enemy.y,
          z: enemy.z,
          collected: false,
        }
      );
    } else if (enemy.kind === 'enforcer') {
      state.pickups.push({
        id: `drop-${enemy.id}`,
        kind: 'ammo',
        x: enemy.x,
        y: enemy.y,
        z: enemy.z,
        collected: false,
      });
    }
  } else {
    if (isHeadshot) {
      state.hitstopTimer = Math.max(state.hitstopTimer, 0.025);
    }
    if (isBoss) {
      const hpRatio = enemy.hp / enemy.maxHp;
      let phaseChanged = false;
      if (hpRatio <= 0.3 && enemy.bossPhase < 3) {
        enemy.bossPhase = 3;
        enemy.speed = 2.55;
        phaseChanged = true;
        state.statusMessage = 'IRON OVERLORD: CRITICAL ENRAGE!';
        state.statusMessageTimer = 2.6;
        state.trauma = Math.min(1, state.trauma + 0.45);
        spawnParticles(state, enemy.x, enemy.y, 0.65, 24, '#ef4444', 3.0, 0.11);
        pushSound(state, { type: 'boss_alert', volume: 1.0 });
      } else if (hpRatio <= 0.65 && enemy.bossPhase < 2) {
        enemy.bossPhase = 2;
        enemy.speed = 2.15;
        phaseChanged = true;
        state.statusMessage = 'IRON OVERLORD: OVERDRIVE + REINFORCEMENTS!';
        state.statusMessageTimer = 2.8;
        state.trauma = Math.min(1, state.trauma + 0.35);
        spawnParticles(state, enemy.x, enemy.y, 0.65, 20, '#f59e0b', 2.8, 0.1);
        pushSound(state, { type: 'boss_alert', volume: 0.98 });
        spawnBossReinforcements(state, enemy);
      }

      if (phaseChanged && enemy.state !== 'attack') {
        enemy.state = 'hurt';
        enemy.stateTimer = 0.16;
      } else if (enemy.state === 'idle') {
        enemy.state = 'chase';
        pushSound(state, { type: 'boss_alert', volume: 0.95 });
      }
    } else {
      // Guards & Enforcers flip lateral evade direction when struck so they dodge follow-up fire
      enemy.strafeDir = -enemy.strafeDir;
      enemy.strafeTimer = 0.75;
      // Headshots briefly stagger even mid-attack Enforcers; normal hits follow archetype poise
      const canStagger = isHeadshot || enemy.kind === 'guard' || enemy.state !== 'attack';
      if (canStagger) {
        enemy.state = 'hurt';
        enemy.stateTimer =
          enemy.kind === 'zombie' ? 0.11 : enemy.kind === 'enforcer' ? 0.13 : 0.17;
      }
    }
    pushSound(state, { type: 'enemy_hit' });
  }
}

export function fireActiveWeapon(state: GameState): boolean {
  const p = state.player;
  const spec = WEAPON_SPECS[p.activeWeapon];
  const rt = p.weapons[p.activeWeapon];

  if (p.weaponPhase !== 'idle') return false;

  if (rt.mag <= 0) {
    if (rt.reserve > 0) {
      return startReload(state);
    }
    pushSound(state, { type: 'empty_click' });
    state.statusMessage = 'Out of ammo — find ammo crates';
    state.statusMessageTimer = 1.2;
    return false;
  }

  rt.mag -= 1;
  p.weaponPhase = 'firing';
  p.weaponDuration = spec.fireDuration;
  p.weaponTimer = spec.fireDuration;
  p.recoilOffset = Math.min(1.6, p.recoilOffset + spec.recoilKick);
  p.muzzleFlashTimer =
    p.activeWeapon === 'rocket'
      ? 0.16
      : p.activeWeapon === 'shotgun'
        ? 0.115
        : 0.085;
  state.trauma = Math.min(
    1,
    state.trauma +
      (p.activeWeapon === 'rocket'
        ? 0.34
        : p.activeWeapon === 'shotgun'
          ? 0.28
          : p.activeWeapon === 'mg'
            ? 0.13
            : 0.16)
  );
  state.shotsFired += 1;

  pushSound(state, {
    type:
      p.activeWeapon === 'rocket'
        ? 'rocket_fire'
        : p.activeWeapon === 'shotgun'
          ? 'shotgun_fire'
          : p.activeWeapon === 'mg'
            ? 'mg_fire'
            : 'pistol_fire',
  });

  // Alert nearby enemies who see OR hear gunfire nearby
  const hearRadius =
    p.activeWeapon === 'rocket' ? 11.5 : p.activeWeapon === 'shotgun' ? 9.2 : 6.8;
  for (const enemy of state.enemies) {
    if (enemy.state === 'idle') {
      const d = Math.hypot(enemy.x - p.x, enemy.y - p.y);
      const sees =
        d < 11.5 && hasLineOfSight(state.level, state.doors, p.x, p.y, enemy.x, enemy.y);
      const hears = d < hearRadius;
      if (sees || hears) {
        enemy.alerted = true;
        enemy.state = 'chase';
        enemy.lastSeenX = p.x;
        enemy.lastSeenY = p.y;
        enemy.memoryTimer = 8.0;
        pushSound(state, {
          type:
            enemy.kind === 'boss'
              ? 'boss_alert'
              : enemy.kind === 'zombie'
                ? 'zombie_alert'
                : 'enemy_alert',
          volume: enemy.kind === 'boss' ? 0.95 : enemy.kind === 'zombie' ? 0.82 : 0.72,
        });
      }
    }
  }

  // Rocket Launcher fires a true 3D high-explosive projectile along yaw + pitch
  const eyeZ = p.z + p.eyeOffset;
  const cosPitch = Math.cos(p.pitch);
  const sinPitch = Math.sin(p.pitch);

  if (p.activeWeapon === 'rocket') {
    const dirX = Math.cos(p.angle) * cosPitch;
    const dirY = Math.sin(p.angle) * cosPitch;
    const dirZ = sinPitch;
    const speed = 11.5;
    const spawnDist = 0.38;
    const sx = p.x + dirX * spawnDist;
    const sy = p.y + dirY * spawnDist;
    const sz = eyeZ - 0.1 + dirZ * spawnDist;
    state.projectiles.push({
      id: `rocket-${state.shotsFired}-${Math.round(state.elapsedSeconds * 1000)}`,
      x: sx,
      y: sy,
      z: sz,
      vx: dirX * speed,
      vy: dirY * speed,
      vz: dirZ * speed,
      life: 2.8,
      maxLife: 2.8,
      directDamage: spec.damage,
      splashDamage: 115,
      splashRadius: 2.6,
      trailTimer: 0.06,
    });
    return true;
  }

  // Hitscan pellets (1 for MG/Pistol, 7 buckshot pellets fanning across cone for Shotgun)
  const pelletCount = spec.pellets ?? 1;
  const spreadSign = state.shotsFired % 2 === 0 ? 1 : -1;
  const zoneRank: Record<HitZone, number> = { head: 3, body: 2, legs: 1 };
  const enemyHits = new Map<
    EnemyEntity,
    { damage: number; bestZone: HitZone; impactZ: number }
  >();

  for (let pi = 0; pi < pelletCount; pi++) {
    let pelletAngle: number;
    let pelletPitch = p.pitch;
    if (pelletCount === 1) {
      pelletAngle = p.angle + spreadSign * spec.spreadRad * 0.35;
    } else {
      const frac = pelletCount > 1 ? (pi / (pelletCount - 1)) * 2 - 1 : 0; // -1..+1
      const microJitter = ((pi * 37 + state.shotsFired * 13) % 7 - 3) * 0.004;
      pelletAngle = p.angle + frac * spec.spreadRad + microJitter;
      pelletPitch = p.pitch + (((pi % 3) - 1) * spec.spreadRad * 0.35);
    }

    const dirX = Math.cos(pelletAngle);
    const dirY = Math.sin(pelletAngle);
    const tanPitch = Math.tan(Math.max(-1.25, Math.min(1.25, pelletPitch)));
    const wallHit = castRay(state.level, state.doors, p.x, p.y, dirX, dirY, 36);
    const maxDist = Math.min(spec.range, wallHit.hit ? wallHit.perpWallDist : spec.range);

    let bestEnemy: EnemyEntity | null = null;
    let bestHit: EnemyHitboxHit | null = null;

    for (const enemy of state.enemies) {
      if (enemy.state === 'dying' || enemy.state === 'dead') continue;
      const limit = bestHit ? bestHit.hitDist : maxDist;
      const hit = intersectRayWithEnemyHitboxes(
        p.x,
        p.y,
        eyeZ,
        dirX,
        dirY,
        tanPitch,
        limit,
        enemy,
        pelletPitch
      );
      if (hit && (!bestHit || hit.hitDist < bestHit.hitDist)) {
        bestEnemy = enemy;
        bestHit = hit;
      }
    }

    if (bestEnemy && bestHit) {
      const bestDist = bestHit.hitDist;
      const falloff =
        p.activeWeapon === 'shotgun'
          ? bestDist > 4.2
            ? Math.max(0.45, 1 - (bestDist - 4.2) * 0.085)
            : 1.08
          : bestDist > 8.5
            ? Math.max(0.68, 1 - (bestDist - 8.5) * 0.04)
            : 1;
      const armorFactor =
        bestEnemy.kind === 'boss'
          ? p.activeWeapon === 'mg'
            ? 0.88
            : p.activeWeapon === 'shotgun'
              ? 0.95
              : 1.0
          : 1;
      const pelletDmg = Math.max(
        1,
        Math.round(spec.damage * falloff * armorFactor * bestHit.multiplier)
      );
      const prev = enemyHits.get(bestEnemy);
      if (!prev) {
        enemyHits.set(bestEnemy, {
          damage: pelletDmg,
          bestZone: bestHit.zone,
          impactZ: bestHit.hitZ,
        });
      } else {
        prev.damage += pelletDmg;
        if (zoneRank[bestHit.zone] > zoneRank[prev.bestZone]) {
          prev.bestZone = bestHit.zone;
          prev.impactZ = bestHit.hitZ;
        }
      }
    } else if (wallHit.hit && wallHit.perpWallDist <= spec.range) {
      const hitX = p.x + dirX * (wallHit.perpWallDist - 0.05);
      const hitY = p.y + dirY * (wallHit.perpWallDist - 0.05);
      const hitZ = Math.max(
        getFloorHeightAt(state.level, Math.floor(hitX), Math.floor(hitY)) + 0.08,
        eyeZ + wallHit.perpWallDist * tanPitch
      );
      spawnParticles(
        state,
        hitX,
        hitY,
        hitZ,
        pelletCount > 1 ? 3 : 5,
        '#fbbf24',
        1.25,
        0.055
      );
    }
  }

  if (enemyHits.size > 0) {
    state.shotsHit += 1;
    let topZone: HitZone = 'legs';
    for (const [enemy, info] of enemyHits.entries()) {
      if (zoneRank[info.bestZone] > zoneRank[topZone]) {
        topZone = info.bestZone;
      }
      damageEnemy(state, enemy, info.damage, p.x, p.y, info.bestZone, info.impactZ);
    }
    p.lastHitZone = topZone;
    p.hitMarkerTimer = topZone === 'head' ? 0.22 : 0.13;
  }

  return true;
}

export interface InteractTarget {
  kind: 'door' | 'exit';
  tx: number;
  ty: number;
  label: string;
}

export function findInteractTarget(state: GameState): InteractTarget | null {
  const p = state.player;
  const dirX = Math.cos(p.angle);
  const dirY = Math.sin(p.angle);

  // Sample points in front of player from 0.55 to 1.45 tiles ahead
  for (const dist of [0.65, 1.0, 1.35]) {
    const tx = Math.floor(p.x + dirX * dist);
    const ty = Math.floor(p.y + dirY * dist);
    const tile = getTileAt(state.level, tx, ty);
    if (tile === TileType.Door) {
      const d = state.doors.get(tileKey(tx, ty));
      const isOpen = d && (d.state === 'open' || d.state === 'opening');
      return {
        kind: 'door',
        tx,
        ty,
        label: isOpen ? '[E] Close Door' : '[E] Open Door',
      };
    }
    if (tile === TileType.ExitSwitch) {
      return {
        kind: 'exit',
        tx,
        ty,
        label: '[E] Activate Elevator Exit',
      };
    }
  }
  return null;
}

export function triggerInteraction(
  state: GameState,
  totalLevels: number
): boolean {
  const target = findInteractTarget(state);
  if (target) {
    if (target.kind === 'door') {
      const door = state.doors.get(tileKey(target.tx, target.ty));
      if (!door) return false;
      if (door.state === 'closed' || door.state === 'closing') {
        door.state = 'opening';
        door.openTimer = DOOR_HOLD_SECONDS;
        pushSound(state, { type: 'door_open' });
      } else {
        // Do not close if player is standing inside the doorway tile
        const ptx = Math.floor(state.player.x);
        const pty = Math.floor(state.player.y);
        if (ptx === door.tx && pty === door.ty) return false;
        door.state = 'closing';
        pushSound(state, { type: 'door_close' });
      }
      return true;
    }

    if (target.kind === 'exit' && !state.exitActivated) {
      state.exitActivated = true;
      state.exitTransitionTimer = 0.55;
      state.score += 500;
      state.statusMessage =
        state.levelIndex + 1 < totalLevels
          ? 'Elevator Activated — Proceeding to Next Floor'
          : 'Citadel Cleared!';
      state.statusMessageTimer = 2.0;
      pushSound(state, { type: 'exit_activate' });
      return true;
    }
  }

  // Wolfenstein-style concealed Secret Push-Wall check: pressing [E] while facing a SecretWall slides it open!
  const p = state.player;
  const dirX = Math.cos(p.angle);
  const dirY = Math.sin(p.angle);
  for (const dist of [0.65, 1.0, 1.35]) {
    const tx = Math.floor(p.x + dirX * dist);
    const ty = Math.floor(p.y + dirY * dist);
    const tile = getTileAt(state.level, tx, ty);
    if (tile === TileType.SecretWall) {
      const secret = state.doors.get(tileKey(tx, ty));
      if (secret && secret.state === 'closed') {
        secret.state = 'opening';
        if (!secret.discovered) {
          secret.discovered = true;
          state.secretsFound += 1;
          state.score += 250;
          state.statusMessage = `Secret Passage Discovered! (+250) [${state.secretsFound}/${state.totalSecrets}]`;
          state.statusMessageTimer = 2.6;
        }
        state.trauma = Math.min(1, state.trauma + 0.28);
        const floorZ = getFloorHeightAt(state.level, tx, ty);
        spawnParticles(state, tx + 0.5, ty + 0.5, floorZ + 0.65, 16, '#cbd5e1', 1.8, 0.11);
        pushSound(state, { type: 'secret_open', volume: 0.95 });
        return true;
      }
      break;
    }
    if (isWallTile(tile)) break;
  }

  return false;
}

function updateDoors(state: GameState, dt: number): void {
  const ptx = Math.floor(state.player.x);
  const pty = Math.floor(state.player.y);

  for (const door of state.doors.values()) {
    if (door.isSecret) {
      // Secret push-walls grind open steadily and remain permanently open once discovered
      if (door.state === 'opening') {
        door.openAmount = Math.min(1, door.openAmount + 1.15 * dt);
        if (door.openAmount >= 1) {
          door.state = 'open';
        }
      }
      continue;
    }

    if (door.state === 'opening') {
      door.openAmount = Math.min(1, door.openAmount + DOOR_SPEED * dt);
      if (door.openAmount >= 1) {
        door.state = 'open';
        door.openTimer = DOOR_HOLD_SECONDS;
      }
    } else if (door.state === 'open') {
      // Keep open while player or any living enemy occupies the doorway tile
      let occupied = ptx === door.tx && pty === door.ty;
      if (!occupied) {
        for (const e of state.enemies) {
          if (
            e.state !== 'dead' &&
            Math.floor(e.x) === door.tx &&
            Math.floor(e.y) === door.ty
          ) {
            occupied = true;
            break;
          }
        }
      }
      if (!occupied) {
        door.openTimer -= dt;
        if (door.openTimer <= 0) {
          door.state = 'closing';
          pushSound(state, { type: 'door_close', volume: 0.55 });
        }
      }
    } else if (door.state === 'closing') {
      // Re-open if player steps into doorway while closing
      if (ptx === door.tx && pty === door.ty) {
        door.state = 'opening';
        continue;
      }
      door.openAmount = Math.max(0, door.openAmount - DOOR_SPEED * dt);
      if (door.openAmount <= 0) {
        door.state = 'closed';
      }
    }
  }
}

function updatePickups(state: GameState): void {
  const p = state.player;
  for (const item of state.pickups) {
    if (item.collected) continue;
    const dist = Math.hypot(item.x - p.x, item.y - p.y);
    if (dist > 0.62 || Math.abs(item.z - p.z) > 0.72) continue;

    if (item.kind === 'medkit') {
      if (p.hp >= p.maxHp) continue;
      p.hp = Math.min(p.maxHp, p.hp + 25);
      p.healFlashTimer = 0.22;
      item.collected = true;
      state.statusMessage = '+25 Health';
      state.statusMessageTimer = 1.4;
      pushSound(state, { type: 'pickup' });
    } else if (item.kind === 'ammo') {
      p.weapons.mg.reserve = Math.min(252, p.weapons.mg.reserve + 36);
      p.weapons.pistol.reserve = Math.min(96, p.weapons.pistol.reserve + 12);
      p.weapons.shotgun.reserve = Math.min(48, p.weapons.shotgun.reserve + 8);
      p.weapons.rocket.reserve = Math.min(12, p.weapons.rocket.reserve + 2);
      item.collected = true;
      state.statusMessage = '+36 MG · +12 Pistol · +8 Shells · +2 Rockets';
      state.statusMessageTimer = 1.6;
      pushSound(state, { type: 'pickup' });
    } else if (item.kind === 'treasure') {
      state.score += 250;
      item.collected = true;
      state.statusMessage = '+250 Gold Chalice';
      state.statusMessageTimer = 1.4;
      pushSound(state, { type: 'pickup' });
    }
  }
}

// Fast bounded grid BFS to navigate smoothly around pillars, corridors, and doorways
function findNextPathStep(
  level: LevelData,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number
): { x: number; y: number } | null {
  const sx = Math.floor(fromX);
  const sy = Math.floor(fromY);
  const gx = Math.floor(toX);
  const gy = Math.floor(toY);
  if (sx === gx && sy === gy) return { x: toX, y: toY };

  const w = level.width;
  const h = level.height;
  const startIdx = sy * w + sx;
  const goalIdx = gy * w + gx;
  const visited = new Uint8Array(w * h);
  const firstStep = new Int32Array(w * h).fill(-1);
  const queue: number[] = [startIdx];
  visited[startIdx] = 1;

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  let head = 0;
  let expanded = 0;
  while (head < queue.length && expanded < 180) {
    const cur = queue[head++];
    expanded++;
    const cx = cur % w;
    const cy = Math.floor(cur / w);

    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const nIdx = ny * w + nx;
      if (visited[nIdx]) continue;
      const tile = level.grid[ny][nx];
      if (tile !== TileType.Empty && tile !== TileType.Door) continue;
      // Respect steep upper-floor cliffs so enemies route cleanly up staircases
      const curFloor = getFloorHeightAt(level, cx, cy);
      const nextFloor = getFloorHeightAt(level, nx, ny);
      if (nextFloor - curFloor > PLAYER_STEP_HEIGHT) continue;

      visited[nIdx] = 1;
      const stepIdx = cur === startIdx ? nIdx : firstStep[cur];
      firstStep[nIdx] = stepIdx;

      if (nIdx === goalIdx) {
        return { x: (stepIdx % w) + 0.5, y: Math.floor(stepIdx / w) + 0.5 };
      }
      queue.push(nIdx);
    }
  }
  return null;
}

function updateEnemies(state: GameState, dt: number): void {
  const p = state.player;
  let activeTokenCount = 0;
  for (const e of state.enemies) {
    if (e.hasAttackToken) activeTokenCount++;
  }

  for (const enemy of state.enemies) {
    enemy.animTime += dt;
    if (enemy.hitFlashTimer > 0) {
      enemy.hitFlashTimer = Math.max(0, enemy.hitFlashTimer - dt);
    }

    if (enemy.state === 'dead') continue;

    if (enemy.state === 'dying') {
      enemy.stateTimer -= dt;
      if (enemy.stateTimer <= 0) {
        enemy.state = 'dead';
      }
      continue;
    }

    if (enemy.state === 'hurt') {
      enemy.stateTimer -= dt;
      if (enemy.stateTimer <= 0) {
        enemy.state = 'chase';
      }
      continue;
    }

    const dx = p.x - enemy.x;
    const dy = p.y - enemy.y;
    const dist = Math.hypot(dx, dy) || 0.001;
    const isBoss = enemy.kind === 'boss';
    const isZombie = enemy.kind === 'zombie';
    const sightRange = isBoss ? 15.5 : isZombie ? 13.5 : 12.0;
    const canSee =
      dist < sightRange &&
      hasLineOfSight(state.level, state.doors, enemy.x, enemy.y, p.x, p.y);

    if (canSee) {
      enemy.lastSeenX = p.x;
      enemy.lastSeenY = p.y;
      enemy.memoryTimer = isBoss ? 10.0 : isZombie ? 9.0 : 6.5;
    } else if (enemy.memoryTimer > 0) {
      enemy.memoryTimer = Math.max(0, enemy.memoryTimer - dt);
    }

    if (enemy.state === 'idle') {
      if (canSee) {
        enemy.alerted = true;
        enemy.state = 'chase';
        alertNearbySquad(state, enemy.x, enemy.y, p.x, p.y, isBoss ? 9.5 : 5.5);
        pushSound(state, {
          type: isBoss ? 'boss_alert' : isZombie ? 'zombie_alert' : 'enemy_alert',
          volume: isBoss ? 0.98 : isZombie ? 0.85 : 0.75,
        });
      }
      continue;
    }

    enemy.attackCooldown = Math.max(0, enemy.attackCooldown - dt);
    enemy.strafeTimer = Math.max(0, enemy.strafeTimer - dt);
    if (enemy.strafeTimer <= 0) {
      enemy.strafeDir = -enemy.strafeDir;
      enemy.strafeTimer = isBoss
        ? enemy.bossPhase >= 3
          ? 0.9
          : 1.4
        : 1.35 + (enemy.id.length % 3) * 0.35;
    }

    if (enemy.state === 'windup') {
      enemy.stateTimer -= dt;
      enemy.angle = rotateAngleToward(
        enemy.angle,
        Math.atan2(dy, dx),
        (isBoss ? 4.4 : 6.8) * dt
      );
      if (isZombie) {
        // Zombie lunges forward during its short bite windup; aborts if player sprints out of reach
        if (!canSee || dist > 2.2) {
          enemy.state = 'chase';
          continue;
        }
        if (dist > 0.74) {
          const dirX = dx / dist;
          const dirY = dy / dist;
          const lunge = moveWithCollision(
            state.level,
            state.doors,
            enemy.x,
            enemy.y,
            dirX * enemy.speed * 0.58 * dt,
            dirY * enemy.speed * 0.58 * dt,
            enemy.radius,
            enemy.z,
            PLAYER_STEP_HEIGHT,
            enemy.height * 0.8
          );
          enemy.x = lunge.x;
          enemy.y = lunge.y;
        }
      } else if (isBoss && enemy.bossPhase >= 2 && canSee) {
        // Boss keeps slight aggressive strafe pressure while spinning up chainguns in Phase 2/3
        const dirX = dx / dist;
        const dirY = dy / dist;
        const creep = moveWithCollision(
          state.level,
          state.doors,
          enemy.x,
          enemy.y,
          -dirY * enemy.strafeDir * 0.9 * dt,
          dirX * enemy.strafeDir * 0.9 * dt,
          enemy.radius,
          enemy.z,
          PLAYER_STEP_HEIGHT,
          enemy.height * 0.8
        );
        enemy.x = creep.x;
        enemy.y = creep.y;
      }
      if (enemy.stateTimer <= 0) {
        enemy.state = 'attack';
        if (isZombie) {
          // Single melee bite snap (no ranged shots or projectiles)
          enemy.burstRemaining = 1;
        } else if (isBoss) {
          enemy.burstRemaining =
            enemy.bossPhase >= 3 ? 10 : enemy.bossPhase === 2 ? 8 : 6;
        } else if (enemy.kind === 'enforcer') {
          enemy.burstRemaining = 4;
        } else {
          // Guards fire double-taps at close/medium range
          enemy.burstRemaining = dist < 4.8 ? 2 : 1;
        }
        enemy.stateTimer = 0.02;
      }
      continue;
    }

    if (enemy.state === 'attack') {
      enemy.stateTimer -= dt;
      enemy.angle = rotateAngleToward(
        enemy.angle,
        Math.atan2(dy, dx),
        (isBoss ? 4.4 : 7.0) * dt
      );
      if (enemy.stateTimer <= 0 && enemy.burstRemaining > 0) {
        enemy.burstRemaining -= 1;

        if (isZombie) {
          // Pure melee bite — zero projectiles, only deals damage inside 3D bite reach
          pushSound(state, { type: 'zombie_bite', volume: 0.92 });
          if (canSee && dist <= 1.52 && Math.abs(p.z - enemy.z) <= 0.85) {
            spawnWallBloodSplatters(
              state,
              p.x,
              p.y,
              dx / dist,
              dy / dist,
              'bite_blood',
              3,
              1.35,
              4.6,
              p.z + 0.54
            );
            spawnParticles(
              state,
              (p.x + enemy.x) * 0.5,
              (p.y + enemy.y) * 0.5,
              (p.z + enemy.z) * 0.5 + 0.52,
              10,
              '#dc2626',
              2.5,
              0.085
            );
            if (damagePlayer(state, 15)) {
              return;
            }
          }
          enemy.state = 'chase';
          enemy.attackCooldown = 0.68;
          continue;
        }

        pushSound(state, {
          type: isBoss ? 'boss_fire' : 'enemy_fire',
          volume: isBoss ? 0.95 : 0.8,
        });

        // Check LOS and hit damage scaled by distance and Boss phase
        if (canSee) {
          const hitDistFactor = Math.max(0.32, 1 - dist / 15.5);
          const dmg = isBoss
            ? Math.round((enemy.bossPhase >= 3 ? 12 : enemy.bossPhase === 2 ? 11 : 10) * hitDistFactor) +
              (enemy.bossPhase >= 2 ? 6 : 5)
            : enemy.kind === 'enforcer'
              ? Math.round(7.5 * hitDistFactor) + 3
              : Math.round(8.5 * hitDistFactor) + 4;

          if (damagePlayer(state, dmg)) {
            return;
          }
        } else if (!isBoss && enemy.burstRemaining > 1) {
          // Smart soldiers abort wasted bursts if player ducked completely behind solid cover
          enemy.burstRemaining = 0;
        }

        if (enemy.burstRemaining > 0) {
          enemy.stateTimer = isBoss
            ? enemy.bossPhase >= 3
              ? 0.092
              : enemy.bossPhase === 2
                ? 0.105
                : 0.115
            : enemy.kind === 'enforcer'
              ? 0.125
              : 0.17;
        } else {
          enemy.state = 'chase';
          enemy.attackCooldown = isBoss
            ? enemy.bossPhase >= 3
              ? 0.82
              : enemy.bossPhase === 2
                ? 1.02
                : 1.32
            : enemy.kind === 'enforcer'
              ? 1.35
              : 1.25;
          if (enemy.hasAttackToken) {
            enemy.hasAttackToken = false;
            activeTokenCount = Math.max(0, activeTokenCount - 1);
          }
          enemy.strafeDir = -enemy.strafeDir;
        }
      }
      continue;
    }

    // CHASE state: Smart corner pathing + distinct tactical policies
    const preferredRange = isBoss
      ? 11.0
      : isZombie
        ? 1.25
        : enemy.kind === 'enforcer'
          ? 7.2
          : 8.0;
    if (
      canSee &&
      dist <= preferredRange &&
      enemy.attackCooldown <= 0 &&
      (isBoss || isZombie || enemy.hasAttackToken || activeTokenCount < MAX_CONCURRENT_ATTACKERS)
    ) {
      if (!enemy.hasAttackToken && !isBoss && !isZombie) {
        enemy.hasAttackToken = true;
        activeTokenCount++;
      }
      enemy.state = 'windup';
      enemy.stateTimer = isZombie
        ? 0.22
        : isBoss
          ? enemy.bossPhase >= 3
            ? 0.36
            : enemy.bossPhase === 2
              ? 0.45
              : 0.56
          : enemy.kind === 'enforcer'
            ? 0.5
            : 0.38;
      continue;
    }

    let moveX = 0;
    let moveY = 0;
    let lookDirX = dx / dist;
    let lookDirY = dy / dist;

    if (!canSee && enemy.memoryTimer > 0) {
      // Navigate intelligently around corners & sanctum pillars toward player's last known position
      const waypoint = findNextPathStep(
        state.level,
        enemy.x,
        enemy.y,
        enemy.lastSeenX,
        enemy.lastSeenY
      );
      if (waypoint) {
        const wx = waypoint.x - enemy.x;
        const wy = waypoint.y - enemy.y;
        const wd = Math.hypot(wx, wy) || 0.001;
        lookDirX = wx / wd;
        lookDirY = wy / wd;
        moveX = lookDirX * enemy.speed;
        moveY = lookDirY * enemy.speed;
      }
    } else if (canSee) {
      const dirX = dx / dist;
      const dirY = dy / dist;

      if (isZombie) {
        // Fast relentless feral sprint straight into melee biting distance
        if (dist > 0.72) {
          moveX = dirX * enemy.speed;
          moveY = dirY * enemy.speed;
        }
        if (dist > 1.6) {
          const weave = Math.sin(enemy.animTime * 6.5) * enemy.speed * 0.2;
          moveX += -dirY * weave;
          moveY += dirX * weave;
        }
      } else if (enemy.kind === 'guard') {
        if (dist > 4.2) {
          moveX = dirX * enemy.speed;
          moveY = dirY * enemy.speed;
        } else if (dist < 2.5) {
          moveX = -dirX * enemy.speed * 0.72;
          moveY = -dirY * enemy.speed * 0.72;
        }
        // Smart lateral juking to make guards harder to spray down cleanly
        moveX += -dirY * enemy.strafeDir * enemy.speed * 0.65;
        moveY += dirX * enemy.strafeDir * enemy.speed * 0.65;
      } else if (isBoss) {
        const targetDist = enemy.bossPhase >= 3 ? 2.2 : 2.9;
        if (dist > targetDist) {
          moveX = dirX * enemy.speed;
          moveY = dirY * enemy.speed;
        }
        const flankFactor = enemy.bossPhase >= 3 ? 0.58 : 0.44;
        moveX += -dirY * enemy.strafeDir * enemy.speed * flankFactor;
        moveY += dirX * enemy.strafeDir * enemy.speed * flankFactor;
      } else {
        // Heavy Enforcer advances on an angled flank to flush player from doorways
        if (dist > 2.2) {
          moveX = dirX * enemy.speed;
          moveY = dirY * enemy.speed;
        }
        moveX += -dirY * enemy.strafeDir * enemy.speed * 0.42;
        moveY += dirX * enemy.strafeDir * enemy.speed * 0.42;
      }
    }

    // Push slightly apart from other living enemies
    for (const other of state.enemies) {
      if (other === enemy || other.state === 'dead' || other.state === 'dying') continue;
      const ox = enemy.x - other.x;
      const oy = enemy.y - other.y;
      const od = Math.hypot(ox, oy);
      if (od > 0.001 && od < 0.76) {
        const push = (0.76 - od) * 2.1;
        moveX += (ox / od) * push;
        moveY += (oy / od) * push;
      }
    }

    // Open closed normal doors (never concealed secret walls) if an alerted enemy navigates right up to one
    const aheadX = Math.floor(enemy.x + lookDirX * 0.78);
    const aheadY = Math.floor(enemy.y + lookDirY * 0.78);
    const aheadDoor = state.doors.get(tileKey(aheadX, aheadY));
    if (aheadDoor && !aheadDoor.isSecret && aheadDoor.state === 'closed') {
      aheadDoor.state = 'opening';
      aheadDoor.openTimer = DOOR_HOLD_SECONDS;
      pushSound(state, { type: 'door_open', volume: 0.45 });
    }

    const moved = moveWithCollision(
      state.level,
      state.doors,
      enemy.x,
      enemy.y,
      moveX * dt,
      moveY * dt,
      enemy.radius,
      enemy.z,
      PLAYER_STEP_HEIGHT,
      enemy.height * 0.8
    );
    enemy.x = moved.x;
    enemy.y = moved.y;

    // 3D Enemy vertical gravity & smooth stair climbing
    const eSurf = getSupportSurfaceAt(state.level, enemy.x, enemy.y, enemy.z, PLAYER_STEP_HEIGHT);
    if (enemy.z > eSurf.floorZ + 0.01) {
      enemy.vz -= PLAYER_GRAVITY * dt;
      enemy.z += enemy.vz * dt;
      if (enemy.z <= eSurf.floorZ) {
        enemy.z = eSurf.floorZ;
        enemy.vz = 0;
      }
    } else {
      enemy.z = eSurf.floorZ;
      enemy.vz = 0;
    }

    const moveLen = Math.hypot(moveX, moveY);
    const targetHeading =
      moveLen > 0.18 ? Math.atan2(moveY, moveX) : Math.atan2(dy, dx);
    enemy.angle = rotateAngleToward(
      enemy.angle,
      targetHeading,
      (isBoss ? 3.8 : 6.0) * dt
    );
  }
}

function updateParticles(state: GameState, dt: number): void {
  for (const p of state.particles) {
    if (!p.active) continue;
    p.life -= dt;
    if (p.life <= 0) {
      p.active = false;
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    p.vz -= 3.2 * dt;
    const floorZ = getFloorHeightAt(state.level, Math.floor(p.x), Math.floor(p.y));
    if (p.z < floorZ + 0.05) {
      p.z = floorZ + 0.05;
      p.vz = 0;
      p.vx *= 0.7;
      p.vy *= 0.7;
    }
  }
}

function detonateRocket(
  state: GameState,
  x: number,
  y: number,
  z: number,
  directTarget: EnemyEntity | null,
  directDamage: number,
  splashDamage: number,
  splashRadius: number,
  directZone: HitZone = 'body'
): void {
  state.explosions.push({
    id: `exp-${Math.round(state.elapsedSeconds * 1000)}-${state.explosions.length}`,
    x,
    y,
    z,
    age: 0,
    duration: 0.4,
  });

  state.trauma = Math.min(1, state.trauma + 0.52);
  pushSound(state, { type: 'rocket_explode', volume: 1.0 });

  spawnParticles(state, x, y, z, 22, '#f97316', 3.4, 0.12);
  spawnParticles(state, x, y, z + 0.08, 12, '#fef08a', 2.4, 0.09);

  let anyHit = false;
  let scoredHeadshot = false;
  for (const enemy of state.enemies) {
    if (enemy.state === 'dying' || enemy.state === 'dead') continue;
    const dist = Math.hypot(
      enemy.x - x,
      enemy.y - y,
      (enemy.z + enemy.height * 0.5) - z
    );
    let totalDmg = 0;
    const zone: HitZone = enemy === directTarget ? directZone : 'body';
    if (enemy === directTarget) {
      const mult = directZone === 'head' ? 1.35 : 1.0;
      totalDmg += Math.round(directDamage * mult);
      if (directZone === 'head') scoredHeadshot = true;
    }
    if (dist <= splashRadius) {
      const clearBlast =
        dist < 0.9 || hasLineOfSight(state.level, state.doors, x, y, enemy.x, enemy.y);
      if (clearBlast) {
        const falloff = Math.max(0.28, 1 - (dist / splashRadius) * 0.72);
        totalDmg += Math.round(splashDamage * falloff);
      }
    }
    if (totalDmg > 0) {
      anyHit = true;
      damageEnemy(state, enemy, totalDmg, x, y, zone, z);
    }
  }

  if (anyHit) {
    state.shotsHit += 1;
    state.player.lastHitZone = scoredHeadshot ? 'head' : 'body';
    state.player.hitMarkerTimer = scoredHeadshot ? 0.24 : 0.16;
  }

  const playerDist = Math.hypot(
    state.player.x - x,
    state.player.y - y,
    state.player.z + 0.45 - z
  );
  if (playerDist < 1.75) {
    const selfDmg = Math.min(22, Math.max(6, Math.round((1 - playerDist / 1.75) * 24)));
    damagePlayer(state, selfDmg);
  }
}

function updateProjectilesAndExplosions(state: GameState, dt: number): void {
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const proj = state.projectiles[i];
    proj.life -= dt;
    if (proj.life <= 0) {
      detonateRocket(
        state,
        proj.x,
        proj.y,
        proj.z,
        null,
        proj.directDamage,
        proj.splashDamage,
        proj.splashRadius
      );
      state.projectiles.splice(i, 1);
      continue;
    }

    proj.trailTimer -= dt;
    if (proj.trailTimer <= 0) {
      proj.trailTimer = 0.03;
      const distFromPlayer = Math.hypot(proj.x - state.player.x, proj.y - state.player.y);
      if (distFromPlayer > 0.9) {
        spawnParticles(state, proj.x, proj.y, proj.z, 2, '#fb923c', 0.38, 0.036);
      }
    }

    const subSteps = 3;
    const stepDt = dt / subSteps;
    let detonated = false;

    for (let s = 0; s < subSteps; s++) {
      const nx = proj.x + proj.vx * stepDt;
      const ny = proj.y + proj.vy * stepDt;
      const nz = proj.z + proj.vz * stepDt;

      // Check 3D enemy hitboxes (head, body, legs)
      let hitEnemy: EnemyEntity | null = null;
      let hitZone: HitZone = 'body';
      for (const enemy of state.enemies) {
        if (enemy.state === 'dying' || enemy.state === 'dead') continue;
        const boxes = getEnemyHitboxes(enemy);
        const horizDist = Math.hypot(enemy.x - nx, enemy.y - ny);
        if (
          horizDist <= boxes.head.radius + 0.12 &&
          nz >= boxes.head.zMin &&
          nz <= boxes.head.zMax + 0.12
        ) {
          hitEnemy = enemy;
          hitZone = 'head';
          break;
        }
        if (
          horizDist <= boxes.body.radius + 0.12 &&
          nz >= boxes.body.zMin &&
          nz <= boxes.body.zMax
        ) {
          hitEnemy = enemy;
          hitZone = 'body';
          break;
        }
        if (
          horizDist <= boxes.legs.radius + 0.12 &&
          nz >= boxes.legs.zMin - 0.12 &&
          nz <= boxes.legs.zMax
        ) {
          hitEnemy = enemy;
          hitZone = 'legs';
          break;
        }
      }

      if (hitEnemy) {
        detonateRocket(
          state,
          nx,
          ny,
          nz,
          hitEnemy,
          proj.directDamage,
          proj.splashDamage,
          proj.splashRadius,
          hitZone
        );
        state.projectiles.splice(i, 1);
        detonated = true;
        break;
      }

      // Check solid wall, closed door, floor, ceiling, or bridge impact in 3D
      const tx = Math.floor(nx);
      const ty = Math.floor(ny);
      const surf = getSupportSurfaceAt(state.level, nx, ny, nz, 0.08);
      const hitFloorOrCeil = nz <= surf.floorZ + 0.04 || nz >= surf.ceilZ - 0.04;
      if (isTileSolidForMovement(state.level, state.doors, tx, ty) || hitFloorOrCeil) {
        detonateRocket(
          state,
          proj.x,
          proj.y,
          Math.max(surf.floorZ + 0.12, Math.min(surf.ceilZ - 0.12, proj.z)),
          null,
          proj.directDamage,
          proj.splashDamage,
          proj.splashRadius
        );
        state.projectiles.splice(i, 1);
        detonated = true;
        break;
      }

      proj.x = nx;
      proj.y = ny;
      proj.z = nz;
    }

    if (detonated) continue;
  }

  for (let i = state.explosions.length - 1; i >= 0; i--) {
    const exp = state.explosions[i];
    exp.age += dt;
    if (exp.age >= exp.duration) {
      state.explosions.splice(i, 1);
    }
  }
}

export function buildRunStats(state: GameState) {
  return {
    score: state.score,
    kills: state.kills,
    headshots: state.headshots,
    totalEnemies: state.enemies.length,
    shotsFired: state.shotsFired,
    shotsHit: state.shotsHit,
    elapsedSeconds: state.elapsedSeconds,
    levelIndex: state.levelIndex,
    levelName: state.level.name,
    damageTaken: state.damageTaken,
  };
}

export function damagePlayer(state: GameState, amount: number): boolean {
  if (state.phase !== 'playing' || amount <= 0) return false;
  const p = state.player;
  if (p.hp <= 0) return false;

  p.hp = Math.max(0, p.hp - amount);
  state.damageTaken += amount;

  if (p.hp <= 0) {
    p.damageFlashTimer = 0.45;
    state.trauma = 1;
    pushSound(state, { type: 'player_death' });
    freezeRunAndEnd(state, 'defeat');
    return true;
  }

  p.damageFlashTimer = 0.24;
  state.trauma = Math.min(1, state.trauma + 0.24);
  pushSound(state, { type: 'player_hurt' });
  return false;
}

export function freezeRunAndEnd(
  state: GameState,
  reason: 'victory' | 'defeat'
): void {
  state.frozenStats = buildRunStats(state);
  state.endReason = reason;
  state.phase = 'gameover';
  pushSound(state, { type: reason === 'victory' ? 'victory' : 'defeat' });
}

export function stepGame(
  state: GameState,
  input: InputState,
  rawDt: number,
  totalLevels: number
): void {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);

  if (state.phase !== 'playing') return;

  // Real-dt visual timers tick even during brief hitstop
  state.trauma = Math.max(0, state.trauma - dt * 1.9);
  state.player.muzzleFlashTimer = Math.max(0, state.player.muzzleFlashTimer - dt);
  state.player.damageFlashTimer = Math.max(0, state.player.damageFlashTimer - dt);
  state.player.healFlashTimer = Math.max(0, state.player.healFlashTimer - dt);
  state.player.hitMarkerTimer = Math.max(0, state.player.hitMarkerTimer - dt);
  if (state.player.hitMarkerTimer <= 0) {
    state.player.lastHitZone = null;
  }
  state.player.headshotBannerTimer = Math.max(0, state.player.headshotBannerTimer - dt);
  state.player.recoilOffset = Math.max(0, state.player.recoilOffset - dt * 4.8);

  if (state.statusMessageTimer > 0) {
    state.statusMessageTimer = Math.max(0, state.statusMessageTimer - dt);
    if (state.statusMessageTimer <= 0) {
      state.statusMessage = null;
    }
  }

  if (state.hitstopTimer > 0) {
    state.hitstopTimer = Math.max(0, state.hitstopTimer - dt);
    return;
  }

  state.elapsedSeconds += dt;

  // Handle exit transition countdown
  if (state.exitActivated) {
    state.exitTransitionTimer -= dt;
    if (state.exitTransitionTimer <= 0) {
      if (state.levelIndex + 1 < totalLevels) {
        state.frozenStats = buildRunStats(state);
        state.phase = 'level_clear';
        pushSound(state, { type: 'victory' });
      } else {
        freezeRunAndEnd(state, 'victory');
      }
      return;
    }
  }

  const p = state.player;

  // Weapon switching
  if (input.weaponSwitch) {
    switchWeapon(state, input.weaponSwitch);
  }

  // Yaw & Pitch Look (keyboard + mouse)
  let turn = 0;
  if (input.turnLeft) turn -= 1;
  if (input.turnRight) turn += 1;
  p.angle += turn * PLAYER_TURN_SPEED * dt + input.mouseDeltaX * 0.0036;

  let pitchKey = 0;
  if (input.lookUp) pitchKey += 1;
  if (input.lookDown) pitchKey -= 1;
  p.pitch = Math.max(
    -MAX_PITCH_RAD,
    Math.min(
      MAX_PITCH_RAD,
      p.pitch + pitchKey * PLAYER_PITCH_SPEED * dt - (input.mouseDeltaY ?? 0) * 0.0032
    )
  );

  // Crouch toggle / smooth eye height transition
  const currentSurf = getSupportSurfaceAt(state.level, p.x, p.y, p.z, PLAYER_STEP_HEIGHT);
  const canStand = currentSurf.ceilZ - p.z >= PLAYER_STAND_HEIGHT;
  p.crouching = Boolean(input.crouchHeld) || !canStand;
  const targetEye = p.crouching ? PLAYER_CROUCH_EYE : PLAYER_STAND_EYE;
  p.eyeOffset += (targetEye - p.eyeOffset) * Math.min(1, dt * 14);
  const playerHeight = p.crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_STAND_HEIGHT;

  // Jump impulse when grounded
  if (input.jumpJustPressed && p.grounded) {
    p.vz = PLAYER_JUMP_VEL;
    p.grounded = false;
  }

  // Horizontal movement with 3D step-up & cliff collision
  const forwardX = Math.cos(p.angle);
  const forwardY = Math.sin(p.angle);
  const rightX = -forwardY;
  const rightY = forwardX;

  let moveX = 0;
  let moveY = 0;
  if (input.forward) {
    moveX += forwardX;
    moveY += forwardY;
  }
  if (input.backward) {
    moveX -= forwardX;
    moveY -= forwardY;
  }
  if (input.strafeRight) {
    moveX += rightX;
    moveY += rightY;
  }
  if (input.strafeLeft) {
    moveX -= rightX;
    moveY -= rightY;
  }

  const moveSpeed = p.crouching ? PLAYER_CROUCH_SPEED : PLAYER_MOVE_SPEED;
  const moveMag = Math.hypot(moveX, moveY);
  if (moveMag > 0.001) {
    moveX = (moveX / moveMag) * moveSpeed * dt;
    moveY = (moveY / moveMag) * moveSpeed * dt;
    const prevX = p.x;
    const prevY = p.y;
    const nextPos = moveWithCollision(
      state.level,
      state.doors,
      p.x,
      p.y,
      moveX,
      moveY,
      p.radius,
      p.z,
      PLAYER_STEP_HEIGHT,
      playerHeight
    );
    p.x = nextPos.x;
    p.y = nextPos.y;
    const traveled = Math.hypot(p.x - prevX, p.y - prevY);
    if (p.grounded) {
      p.bobPhase += traveled * 4.6;
      p.bobAmount = Math.min(1, p.bobAmount + dt * 7);
    } else {
      p.bobAmount = Math.max(0, p.bobAmount - dt * 5);
    }
    markExploredAroundPlayer(state);
  } else {
    p.bobAmount = Math.max(0, p.bobAmount - dt * 6);
  }

  // Vertical gravity, smooth stair climbing, landing, and ceiling clearance
  const surf = getSupportSurfaceAt(state.level, p.x, p.y, p.z, PLAYER_STEP_HEIGHT);
  if (!p.grounded || p.vz > 0 || p.z > surf.floorZ + 0.02) {
    p.vz -= PLAYER_GRAVITY * dt;
    p.z += p.vz * dt;
    p.grounded = false;

    // Ceiling / overhead-bridge head clearance clamp
    const maxHeadZ = surf.ceilZ - playerHeight;
    if (p.z > maxHeadZ) {
      p.z = maxHeadZ;
      if (p.vz > 0) p.vz = 0;
    }

    if (p.z <= surf.floorZ) {
      p.z = surf.floorZ;
      p.vz = 0;
      p.grounded = true;
    }
  } else {
    // Smoothly step up stairs without jarring snaps
    const diff = surf.floorZ - p.z;
    if (Math.abs(diff) <= 0.015) {
      p.z = surf.floorZ;
    } else {
      p.z += diff * Math.min(1, dt * 18);
    }
    p.vz = 0;
    p.grounded = true;
  }

  // Weapon timers & multi-stage reload cues
  if (p.weaponPhase === 'firing') {
    p.weaponTimer -= dt;
    if (p.weaponTimer <= 0) {
      p.weaponPhase = 'idle';
      p.weaponTimer = 0;
    }
  } else if (p.weaponPhase === 'reloading') {
    p.weaponTimer -= dt;
    const progress =
      p.weaponDuration > 0 ? 1 - Math.max(0, p.weaponTimer) / p.weaponDuration : 1;

    if (p.activeWeapon === 'shotgun') {
      if (progress >= 0.34 && p.reloadStageTriggered < 1) {
        p.reloadStageTriggered = 1;
        pushSound(state, { type: 'shotgun_shell_in' });
      }
      if (progress >= 0.6 && p.reloadStageTriggered < 2) {
        p.reloadStageTriggered = 2;
        pushSound(state, { type: 'shotgun_shell_in', volume: 0.96 });
      }
      if (progress >= 0.8 && p.reloadStageTriggered < 3) {
        p.reloadStageTriggered = 3;
        pushSound(state, { type: 'shotgun_pump' });
      }
    } else {
      if (progress >= 0.45 && p.reloadStageTriggered < 1) {
        p.reloadStageTriggered = 1;
        pushSound(state, { type: 'reload_mag_in' });
      }
      if (progress >= 0.78 && p.reloadStageTriggered < 2) {
        p.reloadStageTriggered = 2;
        pushSound(state, { type: 'reload_rack' });
      }
    }

    if (p.weaponTimer <= 0) {
      finishReload(state);
    }
  }

  // Input buffer for snappy semi-auto firing
  if (input.fireJustPressed) {
    p.fireBufferTimer = 0.12;
  } else if (p.fireBufferTimer > 0) {
    p.fireBufferTimer = Math.max(0, p.fireBufferTimer - dt);
  }

  // Manual reload
  if (input.reloadJustPressed) {
    startReload(state);
  }

  // Firing
  const spec = WEAPON_SPECS[p.activeWeapon];
  const wantsFire = spec.automatic
    ? input.fireHeld || p.fireBufferTimer > 0
    : p.fireBufferTimer > 0;
  if (wantsFire && p.weaponPhase === 'idle') {
    if (fireActiveWeapon(state)) {
      p.fireBufferTimer = 0;
    } else {
      p.fireBufferTimer = 0;
    }
  }

  // Doors, interact prompt & interaction
  const target = findInteractTarget(state);
  state.interactPrompt = target ? target.label : null;
  if (input.interactJustPressed) {
    triggerInteraction(state, totalLevels);
  }

  updateDoors(state, dt);
  updatePickups(state);
  updateProjectilesAndExplosions(state, dt);
  updateEnemies(state, dt);
  updateParticles(state, dt);
  updateWallDecals(state, dt);
}

export function extractHudSnapshot(
  state: GameState,
  totalLevels: number
): HudSnapshot {
  const p = state.player;
  const reloadProgress =
    p.weaponPhase === 'reloading' && p.weaponDuration > 0
      ? Math.min(1, Math.max(0, 1 - p.weaponTimer / p.weaponDuration))
      : 0;

  const activeBoss = state.enemies.find(
    (e) => e.kind === 'boss' && e.state !== 'dead'
  );

  return {
    phase: state.phase,
    endReason: state.endReason,
    hp: Math.round(p.hp),
    maxHp: p.maxHp,
    elevation: Math.round(p.z * 100) / 100,
    score: Math.round(state.score),
    kills: state.kills,
    headshots: state.headshots,
    totalEnemies: state.enemies.length,
    levelIndex: state.levelIndex,
    totalLevels,
    levelName: state.level.name,
    activeWeapon: p.activeWeapon,
    weaponPhase: p.weaponPhase,
    reloadProgress,
    mgMag: p.weapons.mg.mag,
    mgReserve: p.weapons.mg.reserve,
    pistolMag: p.weapons.pistol.mag,
    pistolReserve: p.weapons.pistol.reserve,
    shotgunMag: p.weapons.shotgun.mag,
    shotgunReserve: p.weapons.shotgun.reserve,
    rocketMag: p.weapons.rocket.mag,
    rocketReserve: p.weapons.rocket.reserve,
    interactPrompt: state.interactPrompt,
    statusMessage: state.statusMessage,
    damageFlash: p.damageFlashTimer,
    lastHitZone: p.lastHitZone,
    headshotBanner: p.headshotBannerTimer,
    bossName: activeBoss ? 'IRON OVERLORD' : null,
    bossHp: activeBoss ? Math.round(activeBoss.hp) : 0,
    bossMaxHp: activeBoss ? activeBoss.maxHp : 0,
    bossPhase: activeBoss ? activeBoss.bossPhase : 0,
    frozenStats: state.frozenStats,
  };
}
