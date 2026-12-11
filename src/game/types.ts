export enum TileType {
  Empty = 0,
  StoneWall = 1,
  BlueBunker = 2,
  WoodPanel = 3,
  BannerStone = 4,
  Door = 5,
  ExitSwitch = 6,
  SecretWall = 7,
}

export type EnemyKind = 'guard' | 'enforcer' | 'zombie' | 'boss';

export type HitZone = 'head' | 'body' | 'legs';

export interface HitboxCylinder {
  zone: HitZone;
  zMin: number;
  zMax: number;
  radius: number;
  damageMultiplier: number;
}

export interface EnemyHitboxes {
  head: HitboxCylinder;
  body: HitboxCylinder;
  legs: HitboxCylinder;
}

export type EnemyDirectionIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type EnemyAIState =
  | 'idle'
  | 'chase'
  | 'windup'
  | 'attack'
  | 'hurt'
  | 'dying'
  | 'dead';

export type WeaponId = 'mg' | 'pistol' | 'shotgun' | 'rocket';

export type WeaponAnimPhase = 'idle' | 'firing' | 'reloading';

export type PickupKind = 'medkit' | 'ammo' | 'treasure';

export type CardinalDir = 'E' | 'S' | 'W' | 'N';

export interface LevelEnemyPlacement {
  id: string;
  kind: EnemyKind;
  x: number; // grid tile center (e.g. 5.5)
  y: number;
  z?: number; // optional explicit starting floor height (e.g. standing on an elevated bridge)
}

export interface LevelPickupPlacement {
  id: string;
  kind: PickupKind;
  x: number;
  y: number;
  z?: number;
}

/**
 * True 3D overhead catwalk / bridge slab that actors can walk BOTH underneath and on top of.
 */
export interface LevelBridge {
  id: string;
  x1: number; // inclusive grid tile min X
  y1: number; // inclusive grid tile min Y
  x2: number; // exclusive grid tile max X (e.g. x1 + width)
  y2: number; // exclusive grid tile max Y
  topZ: number; // walkable deck surface elevation in world units
  thickness: number; // structural deck thickness below topZ
  railingSides?: Array<'N' | 'S' | 'E' | 'W'>;
}

export interface LevelData {
  id: string;
  name: string;
  theme: 'stone' | 'bunker';
  width: number;
  height: number;
  grid: TileType[][];
  /** Per-tile walkable floor elevation in world units (0 = ground, steps in 0.25 increments) */
  floorHeights?: number[][];
  /** Per-tile ceiling elevation in world units (default ~1.55, vaulted halls up to 3.2) */
  ceilingHeights?: number[][];
  /** Optional 3D overhead bridges/catwalks allowing true room-over-room navigation */
  bridges?: LevelBridge[];
  playerSpawn: {
    x: number;
    y: number;
    z?: number;
    dir: CardinalDir;
  };
  enemies: LevelEnemyPlacement[];
  pickups: LevelPickupPlacement[];
  nextLevelId?: string | null;
}

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  shortName: string;
  role: string;
  keyHint: string;
  damage: number;
  pellets?: number; // pellets per shot (1 for rifle/pistol, 7 for shotgun)
  fireRate: number; // shots per second
  fireDuration: number; // seconds per shot animation cycle
  reloadDuration: number; // seconds for full multi-frame reload animation
  magSize: number;
  automatic: boolean;
  spreadRad: number;
  recoilKick: number;
  range: number;
}

export interface WeaponRuntimeState {
  id: WeaponId;
  mag: number;
  reserve: number;
}

export interface DoorRuntime {
  tx: number;
  ty: number;
  openAmount: number; // 0 = closed, 1 = fully slid open
  state: 'closed' | 'opening' | 'open' | 'closing';
  openTimer: number;
  orientation: 'ns' | 'ew'; // 'ns' = wall on left/right, slides horizontally across corridor
  isSecret?: boolean; // true for Wolfenstein-style concealed push-walls
  secretStyle?: TileType; // surrounding wall texture that this secret wall mimics
  slideDx?: number; // unit grid direction to slide when pushed open
  slideDy?: number;
  discovered?: boolean;
}

export interface EnemyEntity {
  id: string;
  kind: EnemyKind;
  x: number;
  y: number;
  z: number; // foot elevation in world units
  vz: number; // vertical velocity
  angle: number; // world facing angle in radians (0 = +X East, PI/2 = +Y South)
  hp: number;
  maxHp: number;
  speed: number;
  state: EnemyAIState;
  stateTimer: number;
  animTime: number;
  hitFlashTimer: number;
  attackCooldown: number;
  burstRemaining: number;
  alerted: boolean;
  hasAttackToken: boolean;
  strafeDir: number;
  strafeTimer: number;
  lastSeenX: number;
  lastSeenY: number;
  memoryTimer: number;
  bossPhase: number;
  reinforcementsSpawned: boolean;
  radius: number;
  height: number; // physical vertical cylinder height for 3D shooting & collision
  scoreValue: number;
}

export interface PickupEntity {
  id: string;
  kind: PickupKind;
  x: number;
  y: number;
  z: number;
  collected: boolean;
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

export interface ProjectileEntity {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  directDamage: number;
  splashDamage: number;
  splashRadius: number;
  trailTimer: number;
}

export interface ExplosionEntity {
  id: string;
  x: number;
  y: number;
  z: number;
  age: number;
  duration: number;
}

export type WallDecalKind = 'zombie_blood' | 'bite_blood';

export interface WallDecal {
  id: string;
  mapX: number;
  mapY: number;
  face: 0 | 1 | 2 | 3; // 0=West, 1=East, 2=North, 3=South face of wall tile
  u: number; // 0..1 horizontal center along wall face
  v: number; // 0..1 vertical center along wall height (0=top, 1=bottom)
  worldZ?: number; // exact 3D elevation center in world units
  size: number; // fraction of wall tile width/height
  variant: number; // 0..3 splatter pattern index
  kind: WallDecalKind;
  age: number; // seconds elapsed since spawn (drives slow gravity drip)
  dripLength: number; // max downward drip elongation (fraction of wall height)
}

export type GamePhase =
  | 'title'
  | 'playing'
  | 'paused'
  | 'level_clear'
  | 'gameover'
  | 'editor';

export type EndReason = 'victory' | 'defeat' | null;

export interface SoundEvent {
  type:
    | 'mg_fire'
    | 'pistol_fire'
    | 'shotgun_fire'
    | 'shotgun_shell_in'
    | 'shotgun_pump'
    | 'rocket_fire'
    | 'rocket_explode'
    | 'reload_start'
    | 'reload_mag_in'
    | 'reload_rack'
    | 'empty_click'
    | 'door_open'
    | 'door_close'
    | 'secret_open'
    | 'exit_activate'
    | 'enemy_alert'
    | 'enemy_fire'
    | 'enemy_hit'
    | 'headshot'
    | 'enemy_die'
    | 'zombie_alert'
    | 'zombie_bite'
    | 'zombie_die'
    | 'boss_alert'
    | 'boss_fire'
    | 'boss_die'
    | 'player_hurt'
    | 'player_death'
    | 'pickup'
    | 'victory'
    | 'defeat';
  volume?: number;
}

export interface PlayerState {
  x: number;
  y: number;
  z: number; // foot elevation in world units
  vz: number; // vertical velocity in world units/sec
  grounded: boolean;
  crouching: boolean;
  eyeOffset: number; // smoothly interpolated eye height above feet (0.64 standing, 0.38 crouched)
  angle: number; // horizontal yaw radians, 0 = +X (East)
  pitch: number; // vertical look pitch radians (-1.15 looking down .. +1.15 looking up)
  hp: number;
  maxHp: number;
  radius: number;
  activeWeapon: WeaponId;
  weapons: Record<WeaponId, WeaponRuntimeState>;
  weaponPhase: WeaponAnimPhase;
  weaponTimer: number;
  weaponDuration: number;
  reloadStageTriggered: number; // tracks audio cues at 0, 1, 2
  bobPhase: number;
  bobAmount: number;
  recoilOffset: number;
  muzzleFlashTimer: number;
  damageFlashTimer: number;
  healFlashTimer: number;
  hitMarkerTimer: number;
  lastHitZone: HitZone | null;
  headshotBannerTimer: number;
  fireBufferTimer: number;
}

export interface RunStats {
  score: number;
  kills: number;
  headshots: number;
  totalEnemies: number;
  shotsFired: number;
  shotsHit: number;
  elapsedSeconds: number;
  levelIndex: number;
  levelName: string;
  damageTaken: number;
}

export interface GameState {
  phase: GamePhase;
  endReason: EndReason;
  levelIndex: number;
  level: LevelData;
  player: PlayerState;
  doors: Map<string, DoorRuntime>;
  enemies: EnemyEntity[];
  pickups: PickupEntity[];
  particles: Particle[];
  projectiles: ProjectileEntity[];
  explosions: ExplosionEntity[];
  wallDecals: Map<string, WallDecal[]>;
  exitActivated: boolean;
  exitTransitionTimer: number;
  hitstopTimer: number;
  trauma: number;
  elapsedSeconds: number;
  score: number;
  kills: number;
  headshots: number;
  shotsFired: number;
  shotsHit: number;
  damageTaken: number;
  interactPrompt: string | null;
  statusMessage: string | null;
  statusMessageTimer: number;
  soundQueue: SoundEvent[];
  explored: Uint8Array;
  secretsFound: number;
  totalSecrets: number;
  frozenStats: RunStats | null;
}

export interface InputState {
  forward: boolean;
  backward: boolean;
  strafeLeft: boolean;
  strafeRight: boolean;
  turnLeft: boolean;
  turnRight: boolean;
  lookUp?: boolean;
  lookDown?: boolean;
  jumpJustPressed?: boolean;
  crouchHeld?: boolean;
  fireHeld: boolean;
  fireJustPressed: boolean;
  reloadJustPressed: boolean;
  interactJustPressed: boolean;
  weaponSwitch: WeaponId | null;
  mouseDeltaX: number;
  mouseDeltaY?: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  endReason: EndReason;
  hp: number;
  maxHp: number;
  elevation: number; // current player foot height in meters/units for HUD altitude indicator
  score: number;
  kills: number;
  headshots: number;
  totalEnemies: number;
  levelIndex: number;
  totalLevels: number;
  levelName: string;
  activeWeapon: WeaponId;
  weaponPhase: WeaponAnimPhase;
  reloadProgress: number; // 0..1
  mgMag: number;
  mgReserve: number;
  pistolMag: number;
  pistolReserve: number;
  shotgunMag: number;
  shotgunReserve: number;
  rocketMag: number;
  rocketReserve: number;
  interactPrompt: string | null;
  statusMessage: string | null;
  damageFlash: number;
  lastHitZone: HitZone | null;
  headshotBanner: number;
  bossName: string | null;
  bossHp: number;
  bossMaxHp: number;
  bossPhase: number;
  frozenStats: RunStats | null;
}
