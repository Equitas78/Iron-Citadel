import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { HdTextureSet, getHdTextureSet } from './hdTextures';
import {
  getCeilingHeightAt,
  getFloorHeightAt,
  isWallTile,
  tileKey,
} from './levels';
import { LevelLightmap, buildLevelLightmap } from './lighting';
import { getTileAt } from './raycast';
import {
  SpriteAtlas,
  getSpriteAtlas,
  selectEnemyDirection,
  selectEnemyPose,
  selectWeaponFrame,
} from './sprites';
import {
  GameState,
  LevelBridge,
  LevelData,
  TileType,
  WallDecal,
} from './types';

export interface CameraOverride3D {
  x: number;
  y: number;
  z?: number;
  angle: number;
  pitch?: number;
  hideWeapon?: boolean;
}

/**
 * Hardware vs software WebGL renderer detection using ONLY the GPU renderer string
 * (never User-Agent or platform strings).
 */
export function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    const isSoft = /swiftshader|llvmpipe|softpipe|software|mesa offscreen|angle.*basic/i.test(
      name
    );
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return isSoft;
  } catch {
    return true;
  }
}

interface GeometryBuilder {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

function createBuilder(): GeometryBuilder {
  return { positions: [], normals: [], uvs: [], indices: [] };
}

function pushQuad(
  b: GeometryBuilder,
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  p3: [number, number, number],
  n: [number, number, number],
  uv0: [number, number],
  uv1: [number, number],
  uv2: [number, number],
  uv3: [number, number]
): void {
  const base = b.positions.length / 3;
  b.positions.push(
    p0[0], p0[1], p0[2],
    p1[0], p1[1], p1[2],
    p2[0], p2[1], p2[2],
    p3[0], p3[1], p3[2]
  );
  b.normals.push(
    n[0], n[1], n[2],
    n[0], n[1], n[2],
    n[0], n[1], n[2],
    n[0], n[1], n[2]
  );
  b.uvs.push(
    uv0[0], uv0[1],
    uv1[0], uv1[1],
    uv2[0], uv2[1],
    uv3[0], uv3[1]
  );
  b.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function buildBufferGeometry(b: GeometryBuilder): THREE.BufferGeometry | null {
  if (b.indices.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uvs, 2));
  geo.setIndex(b.indices);
  geo.computeBoundingSphere();
  return geo;
}

function computeLevelFingerprint(level: LevelData): string {
  let hash = 2166136261;
  const mix = (n: number) => {
    hash ^= n & 0xffff;
    hash = Math.imul(hash, 16777619);
  };
  mix(level.width);
  mix(level.height);
  for (let y = 0; y < level.height; y++) {
    const row = level.grid[y];
    const fh = level.floorHeights?.[y];
    const ch = level.ceilingHeights?.[y];
    for (let x = 0; x < level.width; x++) {
      mix(row[x]);
      if (fh) mix(Math.round(fh[x] * 100));
      if (ch) mix(Math.round(ch[x] * 100));
    }
  }
  const bridges = level.bridges ?? [];
  mix(bridges.length);
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    mix(br.x1 * 31 + br.y1);
    mix(br.x2 * 31 + br.y2);
    mix(Math.round(br.topZ * 100));
  }
  return `${level.id}:${level.theme}:${level.width}x${level.height}:${hash >>> 0}`;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  g.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface DoorMeshEntry {
  mesh: THREE.Mesh;
  baseX: number;
  baseZ: number;
  orientation: 'ns' | 'ew';
  isSecret?: boolean;
  slideDx?: number;
  slideDy?: number;
}

interface EnemyVisualEntry {
  sprite: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  shadow: THREE.Mesh;
  bossRing?: THREE.Mesh;
}

interface PickupVisualEntry {
  sprite: THREE.Mesh;
  shadow: THREE.Mesh;
}

interface DecalVisualEntry {
  mesh: THREE.Mesh;
  baseTopY: number;
  baseSize: number;
  material: THREE.MeshStandardMaterial;
}

const MAX_PARTICLES = 240;
const WALL_TEX_HEIGHT = 1.45;
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _color = new THREE.Color();
const _projVec = new THREE.Vector3();

export class ThreeWorldRenderer {
  public readonly isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envRT: THREE.WebGLRenderTarget | null = null;

  private atlas: SpriteAtlas | null = null;
  private hdTex: HdTextureSet | null = null;
  private lightmap: LevelLightmap | null = null;
  private levelFingerprint = '';

  // Static level scene root & reusable dynamic groups
  private levelRoot = new THREE.Group();
  private dynamicRoot = new THREE.Group();

  // Cached GPU textures
  private spriteTexCache = new WeakMap<HTMLCanvasElement, THREE.CanvasTexture>();
  private worldTextures: THREE.CanvasTexture[] = [];
  private wallMaterials: Partial<Record<string, THREE.MeshStandardMaterial>> = {};
  private exitOffTex: THREE.CanvasTexture | null = null;
  private exitOnTex: THREE.CanvasTexture | null = null;
  private exitMaterial: THREE.MeshStandardMaterial | null = null;
  private exitCurrentlyActive = false;

  // Lighting rig
  private hemiLight: THREE.HemisphereLight;
  private dirLight: THREE.DirectionalLight;
  private headLight: THREE.PointLight;
  private pooledLights: THREE.PointLight[] = [];

  // Shared dynamic geometries & materials
  private unitBottomPlaneGeo: THREE.PlaneGeometry;
  private unitCenterPlaneGeo: THREE.PlaneGeometry;
  private shadowDiscGeo: THREE.CircleGeometry;
  private shadowDiscMat: THREE.MeshBasicMaterial;
  private shadowTex: THREE.CanvasTexture;
  private bossRingGeo: THREE.RingGeometry;

  // Dynamic actor visual pools
  private doorMeshes = new Map<string, DoorMeshEntry>();
  private enemyVisuals = new Map<string, EnemyVisualEntry>();
  private pickupVisuals = new Map<string, PickupVisualEntry>();
  private projectileMeshes: THREE.Mesh[] = [];
  private explosionMeshes: THREE.Mesh[] = [];
  private decalVisuals = new Map<string, DecalVisualEntry>();
  private particleInstanced: THREE.InstancedMesh;

  // Software GL pacing timers
  private pendingTimers = new Set<number>();
  private pendingRafs = new Set<number>();
  private contextLost = false;
  private disposed = false;

  // Camera shake state cached for HUD weapon alignment
  private lastShakeX = 0;

  constructor() {
    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.outline = 'none';

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x111319);
    this.scene.fog = new THREE.FogExp2(0x111319, 0.05);

    this.camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.08, 65);

    // Subtle procedural IBL environment so steel doors, catwalk bridges & stone catch real speculars
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const roomEnv = new RoomEnvironment();
      this.envRT = pmrem.fromScene(roomEnv, 0.04);
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = 0.55;
      roomEnv.dispose();
      pmrem.dispose();
    } catch {
      // Fallback safely if PMREM unavailable on minimal WebGL context
    }

    // Lighting Rig
    this.hemiLight = new THREE.HemisphereLight(0xd8cbb8, 0x262936, 0.78);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xffe6bd, 0.85);
    this.dirLight.position.set(12, 24, 10);
    this.scene.add(this.dirLight);

    this.headLight = new THREE.PointLight(0xffeed4, 0.65, 8.5, 1.5);
    this.scene.add(this.headLight);

    for (let i = 0; i < 6; i++) {
      const pl = new THREE.PointLight(0xffcc88, 0, 8.0, 1.6);
      this.scene.add(pl);
      this.pooledLights.push(pl);
    }

    this.scene.add(this.levelRoot);
    this.scene.add(this.dynamicRoot);

    // Shared geometries
    this.unitBottomPlaneGeo = new THREE.PlaneGeometry(1, 1);
    this.unitBottomPlaneGeo.translate(0, 0.5, 0);

    this.unitCenterPlaneGeo = new THREE.PlaneGeometry(1, 1);

    this.shadowTex = createContactShadowTexture();
    this.shadowDiscGeo = new THREE.CircleGeometry(1, 16);
    this.shadowDiscGeo.rotateX(-Math.PI / 2);
    this.shadowDiscMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.82,
    });

    this.bossRingGeo = new THREE.RingGeometry(0.42, 0.64, 24);
    this.bossRingGeo.rotateX(-Math.PI / 2);

    // Pooled 3D InstancedMesh for sparks, blood bursts & rocket smoke
    const particleGeo = new THREE.BoxGeometry(1, 1, 1);
    const particleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
    });
    this.particleInstanced = new THREE.InstancedMesh(
      particleGeo,
      particleMat,
      MAX_PARTICLES
    );
    this.particleInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleInstanced.frustumCulled = false;
    this.particleInstanced.count = 0;
    this.dynamicRoot.add(this.particleInstanced);

    // WebGL context loss / restore handling
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost, false);
    this.renderer.domElement.addEventListener(
      'webglcontextrestored',
      this.onContextRestored,
      false
    );
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
  };

  private onContextRestored = () => {
    this.contextLost = false;
    this.levelFingerprint = '';
  };

  public get domElement(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  public mount(container: HTMLElement): void {
    if (this.renderer.domElement.parentElement !== container) {
      container.innerHTML = '';
      container.appendChild(this.renderer.domElement);
    }
  }

  public resize(width: number, height: number): void {
    const w = Math.max(320, Math.floor(width));
    const h = Math.max(200, Math.floor(height));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Software-WebGL-safe frame pacing using WebGL2 fenceSync + 80ms pause on software renderers
   * so headless / SwiftShader environments never queue frames faster than the CPU rasterizer.
   */
  public afterDraw(cb: () => void): void {
    if (this.disposed) return;
    if (!this.isSoftwareGl) {
      const id = window.requestAnimationFrame(() => {
        this.pendingRafs.delete(id);
        if (!this.disposed) cb();
      });
      this.pendingRafs.add(id);
      return;
    }

    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = typeof gl.fenceSync === 'function'
      ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
      : null;

    if (!sync) {
      const t = window.setTimeout(() => {
        this.pendingTimers.delete(t);
        if (!this.disposed) cb();
      }, 80);
      this.pendingTimers.add(t);
      return;
    }

    gl.flush();
    const poll = () => {
      if (this.disposed) {
        gl.deleteSync(sync);
        return;
      }
      if (gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED) {
        gl.deleteSync(sync);
        const t = window.setTimeout(() => {
          this.pendingTimers.delete(t);
          if (!this.disposed) cb();
        }, 80);
        this.pendingTimers.add(t);
      } else {
        const t = window.setTimeout(() => {
          this.pendingTimers.delete(t);
          poll();
        }, 16);
        this.pendingTimers.add(t);
      }
    };
    const t = window.setTimeout(() => {
      this.pendingTimers.delete(t);
      poll();
    }, 16);
    this.pendingTimers.add(t);
  }

  private ensureAssets(): { atlas: SpriteAtlas; hd: HdTextureSet } {
    if (!this.atlas) {
      this.atlas = getSpriteAtlas();
    }
    if (!this.hdTex) {
      this.hdTex = getHdTextureSet(this.atlas.wallDecals);
      this.initWorldMaterials(this.hdTex);
    }
    return { atlas: this.atlas, hd: this.hdTex };
  }

  private makeWorldTexture(
    canvas: HTMLCanvasElement,
    repeat = true
  ): THREE.CanvasTexture {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.anisotropy = this.isSoftwareGl
      ? 1
      : Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    tex.needsUpdate = true;
    this.worldTextures.push(tex);
    return tex;
  }

  private getSpriteTexture(
    canvas: HTMLCanvasElement,
    smooth = true
  ): THREE.CanvasTexture {
    const existing = this.spriteTexCache.get(canvas);
    if (existing) return existing;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
    tex.minFilter = smooth ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter;
    tex.generateMipmaps = smooth;
    tex.needsUpdate = true;
    this.spriteTexCache.set(canvas, tex);
    return tex;
  }

  private initWorldMaterials(hd: HdTextureSet): void {
    const makeMat = (
      canvas: HTMLCanvasElement,
      roughness: number,
      metalness: number,
      repeat = true
    ): THREE.MeshStandardMaterial =>
      new THREE.MeshStandardMaterial({
        map: this.makeWorldTexture(canvas, repeat),
        roughness,
        metalness,
      });

    this.wallMaterials['stone'] = makeMat(hd.walls[TileType.StoneWall].canvas, 0.88, 0.06);
    this.wallMaterials['bunker'] = makeMat(hd.walls[TileType.BlueBunker].canvas, 0.48, 0.42);
    this.wallMaterials['wood'] = makeMat(hd.walls[TileType.WoodPanel].canvas, 0.72, 0.05);
    this.wallMaterials['banner'] = makeMat(hd.walls[TileType.BannerStone].canvas, 0.84, 0.08, false);
    this.wallMaterials['door'] = makeMat(hd.walls[TileType.Door].canvas, 0.45, 0.52, false);
    this.wallMaterials['doorJamb'] = makeMat(hd.doorJamb.canvas, 0.55, 0.45);
    this.wallMaterials['stepRiser'] = makeMat(hd.stepRiser.canvas, 0.65, 0.25);
    this.wallMaterials['bridgeDeck'] = makeMat(hd.bridgeDeck.canvas, 0.46, 0.5);

    this.wallMaterials['floorStone'] = makeMat(hd.floors.stone.canvas, 0.86, 0.06);
    this.wallMaterials['floorBunker'] = makeMat(hd.floors.bunker.canvas, 0.56, 0.28);
    this.wallMaterials['ceilStone'] = makeMat(hd.ceilings.stone.canvas, 0.9, 0.04);
    this.wallMaterials['ceilBunker'] = makeMat(hd.ceilings.bunker.canvas, 0.62, 0.22);

    this.exitOffTex = this.makeWorldTexture(hd.walls[TileType.ExitSwitch].canvas, false);
    this.exitOnTex = this.makeWorldTexture(hd.exitActive.canvas, false);
    this.exitMaterial = new THREE.MeshStandardMaterial({
      map: this.exitOffTex,
      roughness: 0.45,
      metalness: 0.4,
      emissive: new THREE.Color(0x220808),
      emissiveIntensity: 0.5,
    });
    this.wallMaterials['exit'] = this.exitMaterial;
  }

  private clearLevelScene(): void {
    const disposeObject = (obj: THREE.Object3D) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (
          obj.material instanceof THREE.Material &&
          !Object.values(this.wallMaterials).includes(
            obj.material as THREE.MeshStandardMaterial
          )
        ) {
          obj.material.dispose();
        }
      }
    };
    this.levelRoot.traverse(disposeObject);
    this.levelRoot.clear();
    this.doorMeshes.clear();

    // Also clear old decals when switching floors
    for (const entry of this.decalVisuals.values()) {
      this.dynamicRoot.remove(entry.mesh);
      entry.material.dispose();
    }
    this.decalVisuals.clear();
  }

  private buildLevelGeometry(state: GameState): void {
    this.clearLevelScene();
    const level = state.level;
    const isBunker = level.theme === 'bunker';

    // Update theme fog & lighting tone
    const fogColor = isBunker ? 0x0d1522 : 0x111319;
    (this.scene.background as THREE.Color).setHex(fogColor);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setHex(fogColor);
      this.scene.fog.density = isBunker ? 0.046 : 0.05;
    }
    this.hemiLight.color.setHex(isBunker ? 0xb8d4f0 : 0xdccbb2);
    this.hemiLight.groundColor.setHex(isBunker ? 0x1b2434 : 0x262834);
    this.dirLight.color.setHex(isBunker ? 0xd2e8ff : 0xffe4b8);

    // Precompute lamp layout for 3D ceiling fixtures & dynamic point lights
    this.lightmap = buildLevelLightmap(level);

    // Geometry buckets keyed by material name
    const buckets: Record<string, GeometryBuilder> = {};
    const getBucket = (key: string): GeometryBuilder => {
      let b = buckets[key];
      if (!b) {
        b = createBuilder();
        buckets[key] = b;
      }
      return b;
    };

    const floorKey = isBunker ? 'floorBunker' : 'floorStone';
    const ceilKey = isBunker ? 'ceilBunker' : 'ceilStone';
    const soffitKey = isBunker ? 'bunker' : 'stone';

    const tileToMatKey = (t: TileType): string => {
      switch (t) {
        case TileType.BlueBunker:
          return 'bunker';
        case TileType.WoodPanel:
          return 'wood';
        case TileType.BannerStone:
          return 'banner';
        case TileType.ExitSwitch:
          return 'exit';
        default:
          return 'stone';
      }
    };

    // Helper to emit a vertical wall panel facing a cardinal direction with world-scaled UVs
    const emitWallPanel = (
      matKey: string,
      face: 0 | 1 | 2 | 3, // 0=West(-X), 1=East(+X), 2=North(-Z), 3=South(+Z)
      wx: number,
      wz: number,
      y0: number,
      y1: number,
      frameSingle = false
    ) => {
      if (y1 <= y0 + 0.002) return;
      const b = getBucket(matKey);
      const v0 = frameSingle ? 0 : y0 / WALL_TEX_HEIGHT;
      const v1 = frameSingle ? 1 : y1 / WALL_TEX_HEIGHT;

      if (face === 2) {
        // Facing North (-Z) at z = wz
        pushQuad(
          b,
          [wx + 1, y0, wz],
          [wx, y0, wz],
          [wx, y1, wz],
          [wx + 1, y1, wz],
          [0, 0, -1],
          [1, v0],
          [0, v0],
          [0, v1],
          [1, v1]
        );
      } else if (face === 3) {
        // Facing South (+Z) at z = wz
        pushQuad(
          b,
          [wx, y0, wz],
          [wx + 1, y0, wz],
          [wx + 1, y1, wz],
          [wx, y1, wz],
          [0, 0, 1],
          [0, v0],
          [1, v0],
          [1, v1],
          [0, v1]
        );
      } else if (face === 0) {
        // Facing West (-X) at x = wx
        pushQuad(
          b,
          [wx, y0, wz],
          [wx, y0, wz + 1],
          [wx, y1, wz + 1],
          [wx, y1, wz],
          [-1, 0, 0],
          [0, v0],
          [1, v0],
          [1, v1],
          [0, v1]
        );
      } else {
        // Facing East (+X) at x = wx
        pushQuad(
          b,
          [wx, y0, wz + 1],
          [wx, y0, wz],
          [wx, y1, wz],
          [wx, y1, wz + 1],
          [1, 0, 0],
          [1, v0],
          [0, v0],
          [0, v1],
          [1, v1]
        );
      }
    };

    // 1. Walk every walkable (Empty or Door) tile and emit floor, ceiling, walls, step risers, and soffits
    for (let ty = 0; ty < level.height; ty++) {
      for (let tx = 0; tx < level.width; tx++) {
        const tile = level.grid[ty][tx];
        if (isWallTile(tile)) continue;

        const floorZ = getFloorHeightAt(level, tx, ty);
        const ceilZ = getCeilingHeightAt(level, tx, ty);

        // Floor quad facing +Y
        pushQuad(
          getBucket(floorKey),
          [tx, floorZ, ty + 1],
          [tx + 1, floorZ, ty + 1],
          [tx + 1, floorZ, ty],
          [tx, floorZ, ty],
          [0, 1, 0],
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1]
        );

        // Ceiling quad facing -Y
        pushQuad(
          getBucket(ceilKey),
          [tx, ceilZ, ty],
          [tx + 1, ceilZ, ty],
          [tx + 1, ceilZ, ty + 1],
          [tx, ceilZ, ty + 1],
          [0, -1, 0],
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1]
        );

        // Check all 4 cardinal neighbors:
        // [dx, dy, faceFacingIntoCurrentTile, planeX, planeZ]
        const neighbors: Array<[number, number, 0 | 1 | 2 | 3, number, number]> = [
          [0, -1, 3, tx, ty],     // North neighbor -> South-facing plane at z = ty
          [0, 1, 2, tx, ty + 1],  // South neighbor -> North-facing plane at z = ty + 1
          [-1, 0, 1, tx, ty],     // West neighbor  -> East-facing plane at x = tx
          [1, 0, 0, tx + 1, ty],  // East neighbor  -> West-facing plane at x = tx + 1
        ];

        for (let i = 0; i < 4; i++) {
          const [dx, dy, face, px, pz] = neighbors[i];
          const nx = tx + dx;
          const ny = ty + dy;
          const nTile = getTileAt(level, nx, ny);

          if (isWallTile(nTile)) {
            if (tile === TileType.Door) {
              // Door pocket frame jambs
              emitWallPanel('doorJamb', face, px, pz, floorZ, ceilZ, false);
            } else if (nTile === TileType.ExitSwitch || nTile === TileType.BannerStone) {
              // Frame Exit Switch or Crimson Banner cleanly on lower 1.45m, stack stone above!
              const splitY = Math.min(ceilZ, floorZ + WALL_TEX_HEIGHT);
              emitWallPanel(tileToMatKey(nTile), face, px, pz, floorZ, splitY, true);
              if (ceilZ > splitY + 0.02) {
                emitWallPanel('stone', face, px, pz, splitY, ceilZ, false);
              }
            } else {
              emitWallPanel(tileToMatKey(nTile), face, px, pz, floorZ, ceilZ, false);
            }
          } else {
            // Adjacent open/door tile: emit stair step risers and ceiling drop-down soffits!
            const nFloorZ = getFloorHeightAt(level, nx, ny);
            const nCeilZ = getCeilingHeightAt(level, nx, ny);

            if (nFloorZ > floorZ + 0.01) {
              const stepDiff = nFloorZ - floorZ;
              if (stepDiff <= 0.44) {
                // Walkable stair riser with amber safety tread stripe
                emitWallPanel('stepRiser', face, px, pz, floorZ, nFloorZ, true);
              } else {
                // Full upper-story supporting wall with crisp top cornice ledge trim
                const trimH = 0.14;
                emitWallPanel(soffitKey, face, px, pz, floorZ, nFloorZ - trimH, false);
                emitWallPanel('stepRiser', face, px, pz, nFloorZ - trimH, nFloorZ, true);
              }
            }
            if (nCeilZ < ceilZ - 0.01) {
              emitWallPanel(soffitKey, face, px, pz, nCeilZ, ceilZ, false);
            }
          }
        }
      }
    }

    // Add merged static level meshes (very low draw calls!)
    for (const [key, builder] of Object.entries(buckets)) {
      const geo = buildBufferGeometry(builder);
      const mat = this.wallMaterials[key];
      if (!geo || !mat) continue;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = !this.isSoftwareGl;
      this.levelRoot.add(mesh);
    }

    // 2. Build dynamic 3D Sliding Armored Doors & Disguised Secret Push-Walls
    const doorMat = this.wallMaterials['door']!;
    for (const [dKey, door] of state.doors.entries()) {
      const floorZ = getFloorHeightAt(level, door.tx, door.ty);
      const ceilZ = getCeilingHeightAt(level, door.tx, door.ty);
      const h = Math.max(1.2, ceilZ - floorZ);
      const baseX = door.tx + 0.5;
      const baseZ = door.ty + 0.5;

      if (door.isSecret) {
        const geo = new THREE.BoxGeometry(1.0, h, 1.0);
        // Align side-face V coordinates with emitWallPanel so masonry courses match adjacent static walls seamlessly
        const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
        const normAttr = geo.attributes.normal as THREE.BufferAttribute;
        const v0 = floorZ / WALL_TEX_HEIGHT;
        const v1 = ceilZ / WALL_TEX_HEIGHT;
        for (let i = 0; i < uvAttr.count; i++) {
          if (Math.abs(normAttr.getY(i)) < 0.5) {
            uvAttr.setY(i, uvAttr.getY(i) > 0.5 ? v1 : v0);
          }
        }
        uvAttr.needsUpdate = true;

        const secretMat =
          this.wallMaterials[tileToMatKey(door.secretStyle ?? TileType.StoneWall)] ??
          this.wallMaterials['stone']!;
        const mesh = new THREE.Mesh(geo, secretMat);
        mesh.position.set(baseX, floorZ + h * 0.5, baseZ);
        mesh.receiveShadow = !this.isSoftwareGl;
        this.levelRoot.add(mesh);
        this.doorMeshes.set(dKey, {
          mesh,
          baseX,
          baseZ,
          orientation: door.orientation,
          isSecret: true,
          slideDx: door.slideDx ?? 1,
          slideDy: door.slideDy ?? 0,
        });
      } else {
        const thick = 0.14;
        const geo =
          door.orientation === 'ns'
            ? new THREE.BoxGeometry(1.0, h, thick)
            : new THREE.BoxGeometry(thick, h, 1.0);
        const mesh = new THREE.Mesh(geo, doorMat);
        mesh.position.set(baseX, floorZ + h * 0.5, baseZ);
        this.levelRoot.add(mesh);
        this.doorMeshes.set(dKey, {
          mesh,
          baseX,
          baseZ,
          orientation: door.orientation,
        });
      }
    }

    // 3. Build Composite Multi-Part 3D Overhead Catwalk Bridges
    if (level.bridges && level.bridges.length > 0) {
      for (const br of level.bridges) {
        this.addBridgeStructure(level, br);
      }
    }

    // 4. Build Composite Multi-Part 3D Ceiling Lamp Fixtures
    if (this.lightmap && this.lightmap.lamps.length > 0) {
      this.addCeilingLampFixtures(level, isBunker);
    }

    this.exitCurrentlyActive = false;
    if (this.exitMaterial && this.exitOffTex) {
      this.exitMaterial.map = this.exitOffTex;
      this.exitMaterial.emissive.setHex(0x220808);
      this.exitMaterial.needsUpdate = true;
    }
  }

  private addBridgeStructure(level: LevelData, br: LevelBridge): void {
    const group = new THREE.Group();
    const w = Math.max(0.5, br.x2 - br.x1);
    const d = Math.max(0.5, br.y2 - br.y1);
    const cx = (br.x1 + br.x2) * 0.5;
    const cz = (br.y1 + br.y2) * 0.5;
    const thick = Math.max(0.1, br.thickness);
    const deckCenterY = br.topZ - thick * 0.5;

    // Cloned repeating texture per bridge dimensions so grating stays sharp & unstretched
    const baseDeckMat = this.wallMaterials['bridgeDeck']!;
    const deckMat = baseDeckMat.clone();
    if (baseDeckMat.map) {
      const deckTex = baseDeckMat.map.clone();
      deckTex.repeat.set(w, d);
      deckTex.needsUpdate = true;
      deckMat.map = deckTex;
    }

    const deckMesh = new THREE.Mesh(new THREE.BoxGeometry(w, thick, d), deckMat);
    deckMesh.position.set(cx, deckCenterY, cz);
    deckMesh.receiveShadow = !this.isSoftwareGl;
    deckMesh.castShadow = !this.isSoftwareGl;
    group.add(deckMesh);

    const beamMat = new THREE.MeshStandardMaterial({
      color: 0x262f3b,
      roughness: 0.42,
      metalness: 0.68,
    });
    const hazardMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.55,
      metalness: 0.25,
    });

    // Side structural I-beams along perimeter
    const beamH = thick + 0.05;
    const nBeam = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, beamH, 0.06), beamMat);
    nBeam.position.set(cx, deckCenterY, br.y1 + 0.03);
    group.add(nBeam);

    const sBeam = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, beamH, 0.06), beamMat);
    sBeam.position.set(cx, deckCenterY, br.y2 - 0.03);
    group.add(sBeam);

    const wBeam = new THREE.Mesh(new THREE.BoxGeometry(0.06, beamH, d + 0.04), beamMat);
    wBeam.position.set(br.x1 + 0.03, deckCenterY, cz);
    group.add(wBeam);

    const eBeam = new THREE.Mesh(new THREE.BoxGeometry(0.06, beamH, d + 0.04), beamMat);
    eBeam.position.set(br.x2 - 0.03, deckCenterY, cz);
    group.add(eBeam);

    // Support stanchion columns at outer corners reaching down to terrain floor below
    const corners: Array<[number, number]> = [
      [br.x1 + 0.08, br.y1 + 0.08],
      [br.x2 - 0.08, br.y1 + 0.08],
      [br.x1 + 0.08, br.y2 - 0.08],
      [br.x2 - 0.08, br.y2 - 0.08],
    ];
    for (const [px, pz] of corners) {
      const groundZ = getFloorHeightAt(level, Math.floor(px), Math.floor(pz));
      const colH = br.topZ - thick - groundZ;
      if (colH > 0.25) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.11, colH, 0.11), beamMat);
        col.position.set(px, groundZ + colH * 0.5, pz);
        group.add(col);

        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.2), beamMat);
        foot.position.set(px, groundZ + 0.025, pz);
        group.add(foot);
      }
    }

    // Industrial safety handrails along specified railing sides
    const rails = br.railingSides ?? [];
    const railH = 0.44;
    for (const side of rails) {
      const isNS = side === 'N' || side === 'S';
      const span = isNS ? w : d;
      const fixedCoord =
        side === 'N'
          ? br.y1 + 0.04
          : side === 'S'
            ? br.y2 - 0.04
            : side === 'W'
              ? br.x1 + 0.04
              : br.x2 - 0.04;

      // Top safety rail (amber-trimmed steel)
      const topBar = new THREE.Mesh(
        isNS
          ? new THREE.BoxGeometry(span, 0.04, 0.04)
          : new THREE.BoxGeometry(0.04, 0.04, span),
        hazardMat
      );
      topBar.position.set(
        isNS ? cx : fixedCoord,
        br.topZ + railH,
        isNS ? fixedCoord : cz
      );
      group.add(topBar);

      // Mid rail
      const midBar = new THREE.Mesh(
        isNS
          ? new THREE.BoxGeometry(span, 0.028, 0.028)
          : new THREE.BoxGeometry(0.028, 0.028, span),
        beamMat
      );
      midBar.position.set(
        isNS ? cx : fixedCoord,
        br.topZ + railH * 0.5,
        isNS ? fixedCoord : cz
      );
      group.add(midBar);

      // Vertical posts every ~1 tile
      const postCount = Math.max(2, Math.round(span) + 1);
      for (let pi = 0; pi < postCount; pi++) {
        const t = postCount > 1 ? pi / (postCount - 1) : 0.5;
        const along = isNS
          ? br.x1 + 0.05 + t * Math.max(0.1, w - 0.1)
          : br.y1 + 0.05 + t * Math.max(0.1, d - 0.1);
        const post = new THREE.Mesh(
          new THREE.BoxGeometry(0.036, railH, 0.036),
          beamMat
        );
        post.position.set(
          isNS ? along : fixedCoord,
          br.topZ + railH * 0.5,
          isNS ? fixedCoord : along
        );
        group.add(post);
      }
    }

    // Recessed under-deck lamp on tall 2nd-floor overhangs so walking beneath the upper floor is warmly lit
    if (br.topZ - thick >= 1.15) {
      const underCanopy = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.18, 0.04, 8),
        beamMat
      );
      underCanopy.position.set(cx, br.topZ - thick - 0.02, cz);
      group.add(underCanopy);

      const underBulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 8, 6),
        new THREE.MeshStandardMaterial({
          color: level.theme === 'bunker' ? 0xe0f2fe : 0xffedd5,
          emissive: new THREE.Color(level.theme === 'bunker' ? 0x93c5fd : 0xfbbf24),
          emissiveIntensity: 1.5,
          roughness: 0.25,
        })
      );
      underBulb.scale.set(1, 0.5, 1);
      underBulb.position.set(cx, br.topZ - thick - 0.05, cz);
      group.add(underBulb);
    }

    this.levelRoot.add(group);
  }

  private addCeilingLampFixtures(level: LevelData, isBunker: boolean): void {
    const lamps = this.lightmap!.lamps;
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0x1e242e,
      roughness: 0.45,
      metalness: 0.72,
    });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: isBunker ? 0xe0f2fe : 0xffedd5,
      emissive: new THREE.Color(isBunker ? 0x93c5fd : 0xfbbf24),
      emissiveIntensity: 1.65,
      roughness: 0.25,
      metalness: 0.0,
    });

    const canopyGeo = new THREE.CylinderGeometry(0.14, 0.22, 0.06, 8);
    const bulbGeo = new THREE.SphereGeometry(0.11, 8, 6);

    for (let i = 0; i < lamps.length; i++) {
      const lp = lamps[i];
      const ceilZ = getCeilingHeightAt(level, lp.tx, lp.ty);
      const canopy = new THREE.Mesh(canopyGeo, canopyMat);
      canopy.position.set(lp.x, ceilZ - 0.03, lp.y);
      this.levelRoot.add(canopy);

      const bulb = new THREE.Mesh(bulbGeo, bulbMat);
      bulb.scale.set(1, 0.55, 1);
      bulb.position.set(lp.x, ceilZ - 0.075, lp.y);
      this.levelRoot.add(bulb);
    }
  }

  private syncDoors(state: GameState): void {
    for (const [dKey, door] of state.doors.entries()) {
      const entry = this.doorMeshes.get(dKey);
      if (!entry) continue;
      if (entry.isSecret) {
        const sdx = entry.slideDx ?? 1;
        const sdy = entry.slideDy ?? 0;
        const slide = door.openAmount * 1.005;
        entry.mesh.position.x = entry.baseX + sdx * slide;
        entry.mesh.position.z = entry.baseZ + sdy * slide;
        // Inset slightly perpendicular to slide axis while moving to eliminate any z-fighting
        if (door.openAmount > 0.002) {
          entry.mesh.scale.set(
            sdx !== 0 ? 1 : 0.996,
            0.998,
            sdy !== 0 ? 1 : 0.996
          );
        } else {
          entry.mesh.scale.set(1, 1, 1);
        }
        entry.mesh.visible = door.openAmount < 0.99;
      } else {
        const slide = door.openAmount * 0.94;
        if (entry.orientation === 'ns') {
          entry.mesh.position.x = entry.baseX + slide;
          entry.mesh.position.z = entry.baseZ;
        } else {
          entry.mesh.position.x = entry.baseX;
          entry.mesh.position.z = entry.baseZ + slide;
        }
      }
    }
  }

  private syncDynamicLights(
    state: GameState,
    camX: number,
    camY: number,
    camZ: number,
    camAngle: number,
    isTitle: boolean
  ): void {
    const isBunker = state.level.theme === 'bunker';
    const lampHex = isBunker ? 0xaad6ff : 0xffc675;

    // Gentle headlamp fill right by camera
    this.headLight.color.setHex(isBunker ? 0xdbeafe : 0xffecd2);
    this.headLight.position.set(camX, camZ + 0.1, camY);

    // Assign slots 0..3 to the 4 closest overhead corridor lamps
    const lamps = this.lightmap?.lamps ?? [];
    const ranked = lamps
      .map((lp) => {
        const dx = lp.x - camX;
        const dy = lp.y - camY;
        return { lp, dSq: dx * dx + dy * dy };
      })
      .sort((a, b) => a.dSq - b.dSq);

    for (let i = 0; i < 4; i++) {
      const pl = this.pooledLights[i];
      const item = ranked[i];
      if (item && item.dSq < 110) {
        const ceilZ = getCeilingHeightAt(state.level, item.lp.tx, item.lp.ty);
        pl.color.setHex(lampHex);
        pl.intensity = isBunker ? 2.4 : 2.6;
        pl.distance = 8.5;
        pl.position.set(item.lp.x, ceilZ - 0.18, item.lp.y);
      } else {
        pl.intensity = 0;
      }
    }

    // Slot 4: Muzzle flash OR active rocket
    const pl4 = this.pooledLights[4];
    if (!isTitle && state.player.muzzleFlashTimer > 0) {
      const s = Math.min(1, state.player.muzzleFlashTimer / 0.09);
      pl4.color.setHex(0xffb44c);
      pl4.intensity = (state.player.activeWeapon === 'rocket' ? 5.2 : 3.8) * s;
      pl4.distance = 8.0;
      pl4.position.set(
        camX + Math.cos(camAngle) * 0.5,
        camZ - 0.05,
        camY + Math.sin(camAngle) * 0.5
      );
    } else if (state.projectiles.length > 0) {
      const p = state.projectiles[0];
      pl4.color.setHex(0xff8428);
      pl4.intensity = 4.2;
      pl4.distance = 7.0;
      pl4.position.set(p.x, p.z, p.y);
    } else if (ranked[4] && ranked[4].dSq < 120) {
      const item = ranked[4];
      const ceilZ = getCeilingHeightAt(state.level, item.lp.tx, item.lp.ty);
      pl4.color.setHex(lampHex);
      pl4.intensity = 2.0;
      pl4.distance = 8.0;
      pl4.position.set(item.lp.x, ceilZ - 0.18, item.lp.y);
    } else {
      pl4.intensity = 0;
    }

    // Slot 5: Explosion blast OR Boss reactor glow OR 6th corridor lamp
    const pl5 = this.pooledLights[5];
    if (state.explosions.length > 0) {
      const ex = state.explosions[0];
      const life = Math.max(0, 1 - ex.age / Math.max(0.01, ex.duration));
      pl5.color.setHex(0xff7824);
      pl5.intensity = 7.5 * life;
      pl5.distance = 10.5;
      pl5.position.set(ex.x, ex.z + 0.2, ex.y);
    } else {
      const boss = state.enemies.find(
        (e) => e.kind === 'boss' && e.state !== 'dead' && e.state !== 'dying' && e.bossPhase >= 2
      );
      if (boss) {
        const pulse =
          0.75 + Math.sin(state.elapsedSeconds * (boss.bossPhase === 3 ? 10 : 5)) * 0.25;
        pl5.color.setHex(boss.bossPhase === 3 ? 0xff3b28 : 0xff8c24);
        pl5.intensity = (boss.bossPhase === 3 ? 4.4 : 3.0) * pulse;
        pl5.distance = 7.5;
        pl5.position.set(boss.x, boss.z + 0.85, boss.y);
      } else if (ranked[5] && ranked[5].dSq < 120) {
        const item = ranked[5];
        const ceilZ = getCeilingHeightAt(state.level, item.lp.tx, item.lp.ty);
        pl5.color.setHex(lampHex);
        pl5.intensity = 1.9;
        pl5.distance = 8.0;
        pl5.position.set(item.lp.x, ceilZ - 0.18, item.lp.y);
      } else {
        pl5.intensity = 0;
      }
    }
  }

  private syncActors(
    state: GameState,
    atlas: SpriteAtlas,
    camX: number,
    camY: number
  ): void {
    // 1. Enemies (8-direction 45-degree sprites with cylindrical billboarding + contact shadows)
    const activeEnemyIds = new Set<string>();
    for (const enemy of state.enemies) {
      activeEnemyIds.add(enemy.id);
      let entry = this.enemyVisuals.get(enemy.id);
      if (!entry) {
        const mat = new THREE.MeshBasicMaterial({
          transparent: true,
          alphaTest: 0.48,
          side: THREE.DoubleSide,
        });
        const sprite = new THREE.Mesh(this.unitBottomPlaneGeo, mat);
        const shadow = new THREE.Mesh(this.shadowDiscGeo, this.shadowDiscMat);
        this.dynamicRoot.add(sprite);
        this.dynamicRoot.add(shadow);

        let bossRing: THREE.Mesh | undefined;
        if (enemy.kind === 'boss') {
          const ringMat = new THREE.MeshBasicMaterial({
            color: 0xf97316,
            transparent: true,
            opacity: 0.0,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          bossRing = new THREE.Mesh(this.bossRingGeo, ringMat);
          this.dynamicRoot.add(bossRing);
        }

        entry = { sprite, material: mat, shadow, bossRing };
        this.enemyVisuals.set(enemy.id, entry);
      }

      const pose = selectEnemyPose(
        enemy.state,
        enemy.stateTimer,
        enemy.animTime,
        enemy.kind === 'zombie'
      );
      const dir = selectEnemyDirection(enemy.x, enemy.y, enemy.angle, camX, camY);
      const canvas = atlas.getEnemySprite(
        enemy.kind,
        pose,
        dir,
        enemy.hitFlashTimer > 0
      );
      const tex = this.getSpriteTexture(canvas, true);
      if (entry.material.map !== tex) {
        entry.material.map = tex;
        entry.material.needsUpdate = true;
      }

      const spriteSize =
        enemy.kind === 'boss'
          ? 1.42
          : enemy.kind === 'enforcer'
            ? 1.02
            : enemy.kind === 'zombie'
              ? 0.92
              : 0.94;

      entry.sprite.scale.set(spriteSize, spriteSize, 1);
      entry.sprite.position.set(enemy.x, enemy.z, enemy.y);
      // Cylindrical Y-axis billboarding faces camera horizontally even when looking steeply up/down
      entry.sprite.rotation.set(0, Math.atan2(camX - enemy.x, camY - enemy.y), 0);

      const shadowR = enemy.kind === 'boss' ? 0.56 : 0.34;
      entry.shadow.visible = enemy.state !== 'dead';
      entry.shadow.scale.set(shadowR, 1, shadowR);
      entry.shadow.position.set(enemy.x, enemy.z + 0.012, enemy.y);

      if (entry.bossRing) {
        const showAura =
          enemy.state !== 'dead' && enemy.state !== 'dying' && enemy.bossPhase >= 2;
        entry.bossRing.visible = showAura;
        if (showAura) {
          const pulse =
            0.35 +
            Math.sin(state.elapsedSeconds * (enemy.bossPhase === 3 ? 11 : 6)) * 0.2;
          const rMat = entry.bossRing.material as THREE.MeshBasicMaterial;
          rMat.color.setHex(enemy.bossPhase >= 3 ? 0xef4444 : 0xf59e0b);
          rMat.opacity = pulse;
          const ringScale = 1.0 + Math.sin(state.elapsedSeconds * 5) * 0.08;
          entry.bossRing.scale.set(ringScale, 1, ringScale);
          entry.bossRing.position.set(enemy.x, enemy.z + 0.02, enemy.y);
        }
      }
    }

    for (const [id, entry] of this.enemyVisuals.entries()) {
      if (!activeEnemyIds.has(id)) {
        this.dynamicRoot.remove(entry.sprite);
        this.dynamicRoot.remove(entry.shadow);
        if (entry.bossRing) {
          this.dynamicRoot.remove(entry.bossRing);
          (entry.bossRing.material as THREE.Material).dispose();
        }
        entry.material.dispose();
        this.enemyVisuals.delete(id);
      }
    }

    // 2. Pickups (gently bobbing billboards + contact shadows)
    const activePickupIds = new Set<string>();
    for (const item of state.pickups) {
      if (item.collected) continue;
      activePickupIds.add(item.id);
      let entry = this.pickupVisuals.get(item.id);
      if (!entry) {
        const tex = this.getSpriteTexture(atlas.pickups[item.kind], false);
        const mat = new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          alphaTest: 0.45,
          side: THREE.DoubleSide,
        });
        const sprite = new THREE.Mesh(this.unitBottomPlaneGeo, mat);
        const shadow = new THREE.Mesh(this.shadowDiscGeo, this.shadowDiscMat);
        this.dynamicRoot.add(sprite);
        this.dynamicRoot.add(shadow);
        entry = { sprite, shadow };
        this.pickupVisuals.set(item.id, entry);
      }

      const bob = Math.sin(state.elapsedSeconds * 3.0 + item.x * 1.7 + item.y) * 0.035;
      entry.sprite.scale.set(0.46, 0.46, 1);
      entry.sprite.position.set(item.x, item.z + 0.04 + bob, item.y);
      entry.sprite.rotation.set(0, Math.atan2(camX - item.x, camY - item.y), 0);

      entry.shadow.scale.set(0.24, 1, 0.24);
      entry.shadow.position.set(item.x, item.z + 0.012, item.y);
    }

    for (const [id, entry] of this.pickupVisuals.entries()) {
      if (!activePickupIds.has(id)) {
        this.dynamicRoot.remove(entry.sprite);
        this.dynamicRoot.remove(entry.shadow);
        (entry.sprite.material as THREE.Material).dispose();
        this.pickupVisuals.delete(id);
      }
    }

    // 3. Flying 3D Rockets
    while (this.projectileMeshes.length < state.projectiles.length) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.getSpriteTexture(atlas.rocketMissile, false),
        transparent: true,
        alphaTest: 0.35,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.unitCenterPlaneGeo, mat);
      this.dynamicRoot.add(mesh);
      this.projectileMeshes.push(mesh);
    }
    for (let i = 0; i < this.projectileMeshes.length; i++) {
      const mesh = this.projectileMeshes[i];
      const proj = state.projectiles[i];
      if (!proj) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.scale.set(0.36, 0.36, 1);
      mesh.position.set(proj.x, proj.z, proj.y);
      mesh.quaternion.copy(this.camera.quaternion);
    }

    // 4. 3-Stage Billowing 3D Rocket Explosions
    while (this.explosionMeshes.length < state.explosions.length) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.getSpriteTexture(atlas.rocketExplosion[0], false),
        transparent: true,
        alphaTest: 0.2,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.unitCenterPlaneGeo, mat);
      this.dynamicRoot.add(mesh);
      this.explosionMeshes.push(mesh);
    }
    for (let i = 0; i < this.explosionMeshes.length; i++) {
      const mesh = this.explosionMeshes[i];
      const exp = state.explosions[i];
      if (!exp) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      const prog = Math.min(0.999, Math.max(0, exp.age / Math.max(0.01, exp.duration)));
      const frameIdx = prog < 0.3 ? 0 : prog < 0.65 ? 1 : 2;
      const mat = mesh.material as THREE.MeshBasicMaterial;
      const tex = this.getSpriteTexture(atlas.rocketExplosion[frameIdx], false);
      if (mat.map !== tex) {
        mat.map = tex;
        mat.needsUpdate = true;
      }
      const sz = 0.95 + prog * 0.65;
      mesh.scale.set(sz, sz, 1);
      mesh.position.set(exp.x, exp.z, exp.y);
      mesh.quaternion.copy(this.camera.quaternion);
    }

    // 5. Pooled 3D Particles via InstancedMesh
    let pCount = 0;
    for (let i = 0; i < state.particles.length && pCount < MAX_PARTICLES; i++) {
      const pt = state.particles[i];
      if (!pt.active) continue;
      const lifeRatio = Math.max(0.15, Math.min(1, pt.life / Math.max(0.01, pt.maxLife)));
      const s = pt.size * 1.15 * lifeRatio;
      _pos.set(pt.x, pt.z, pt.y);
      _scale.set(s, s, s);
      _quat.copy(this.camera.quaternion);
      _mat4.compose(_pos, _quat, _scale);
      this.particleInstanced.setMatrixAt(pCount, _mat4);
      _color.set(pt.color);
      this.particleInstanced.setColorAt(pCount, _color);
      pCount++;
    }
    this.particleInstanced.count = pCount;
    this.particleInstanced.instanceMatrix.needsUpdate = true;
    if (this.particleInstanced.instanceColor) {
      this.particleInstanced.instanceColor.needsUpdate = true;
    }

    // 6. 3D Wall Blood Splatter Decals with slow gravity drip elongation
    const activeDecalIds = new Set<string>();
    for (const faceList of state.wallDecals.values()) {
      for (let i = 0; i < faceList.length; i++) {
        const dec = faceList[i];
        activeDecalIds.add(dec.id);
        let entry = this.decalVisuals.get(dec.id);
        if (!entry) {
          entry = this.createDecalVisual(state.level, dec, atlas);
          this.decalVisuals.set(dec.id, entry);
        }
        const dripGrow = Math.min(1, dec.age / 3.2) * dec.dripLength * 1.15;
        const h = entry.baseSize * 0.95 + dripGrow;
        entry.mesh.scale.set(entry.baseSize, h, 1);
        entry.mesh.position.y = entry.baseTopY - h * 0.5;
      }
    }

    for (const [id, entry] of this.decalVisuals.entries()) {
      if (!activeDecalIds.has(id)) {
        this.dynamicRoot.remove(entry.mesh);
        entry.material.dispose();
        this.decalVisuals.delete(id);
      }
    }
  }

  private createDecalVisual(
    level: LevelData,
    dec: WallDecal,
    atlas: SpriteAtlas
  ): DecalVisualEntry {
    const texCanvas = atlas.wallDecals[dec.kind][dec.variant];
    const tex = this.getSpriteTexture(texCanvas, true);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      roughness: 0.35,
      metalness: 0.05,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const mesh = new THREE.Mesh(this.unitCenterPlaneGeo, mat);

    const eps = 0.016;
    let wx = dec.mapX + 0.5;
    let wz = dec.mapY + 0.5;
    let rotY = 0;
    let airX = dec.mapX;
    let airY = dec.mapY;

    if (dec.face === 0) {
      // West face (-X)
      wx = dec.mapX - eps;
      wz = dec.mapY + dec.u;
      rotY = -Math.PI / 2;
      airX = dec.mapX - 1;
    } else if (dec.face === 1) {
      // East face (+X)
      wx = dec.mapX + 1 + eps;
      wz = dec.mapY + dec.u;
      rotY = Math.PI / 2;
      airX = dec.mapX + 1;
    } else if (dec.face === 2) {
      // North face (-Z)
      wx = dec.mapX + dec.u;
      wz = dec.mapY - eps;
      rotY = Math.PI;
      airY = dec.mapY - 1;
    } else {
      // South face (+Z)
      wx = dec.mapX + dec.u;
      wz = dec.mapY + 1 + eps;
      rotY = 0;
      airY = dec.mapY + 1;
    }

    const baseFloor = getFloorHeightAt(level, airX, airY);
    const baseCeil = getCeilingHeightAt(level, airX, airY);
    const baseSize = Math.max(0.32, dec.size * 0.92);
    const centerY =
      dec.worldZ !== undefined
        ? Math.max(baseFloor + baseSize * 0.45, Math.min(baseCeil - 0.12, dec.worldZ))
        : baseFloor + (1 - dec.v) * 1.25;
    const baseTopY = centerY + baseSize * 0.46;

    mesh.position.set(wx, centerY, wz);
    mesh.rotation.set(0, rotY, 0);
    this.dynamicRoot.add(mesh);

    return { mesh, baseTopY, baseSize, material: mat };
  }

  public renderWorld(
    state: GameState,
    cameraOverride?: CameraOverride3D
  ): void {
    if (this.contextLost || this.disposed) return;
    const { atlas } = this.ensureAssets();

    const fp = computeLevelFingerprint(state.level);
    if (fp !== this.levelFingerprint) {
      this.levelFingerprint = fp;
      this.buildLevelGeometry(state);
    }

    // Swap exit switch material when activated
    if (
      state.exitActivated !== this.exitCurrentlyActive &&
      this.exitMaterial &&
      this.exitOnTex &&
      this.exitOffTex
    ) {
      this.exitCurrentlyActive = state.exitActivated;
      this.exitMaterial.map = state.exitActivated ? this.exitOnTex : this.exitOffTex;
      this.exitMaterial.emissive.setHex(state.exitActivated ? 0x0d3b1e : 0x220808);
      this.exitMaterial.needsUpdate = true;
    }

    const p = state.player;
    const camX = cameraOverride ? cameraOverride.x : p.x;
    const camY = cameraOverride ? cameraOverride.y : p.y;
    const camAngle = cameraOverride ? cameraOverride.angle : p.angle;
    const camPitch = cameraOverride ? (cameraOverride.pitch ?? 0) : p.pitch;

    // Smooth camera bob & trauma shake
    const shakeAmp = cameraOverride ? 0 : state.trauma * state.trauma * 0.045;
    const shakeRight =
      shakeAmp > 0.001 ? Math.sin(state.elapsedSeconds * 57) * shakeAmp : 0;
    const shakeUp =
      shakeAmp > 0.001 ? Math.cos(state.elapsedSeconds * 63) * shakeAmp : 0;
    const walkBob = cameraOverride
      ? 0
      : Math.sin(p.bobPhase * 2) * p.bobAmount * 0.032;

    this.lastShakeX = shakeRight * 220;

    const baseEyeZ = cameraOverride
      ? cameraOverride.z ??
        getFloorHeightAt(state.level, Math.floor(camX), Math.floor(camY)) + 0.72
      : p.z + p.eyeOffset;
    const camZ = baseEyeZ + walkBob + shakeUp;

    const cosP = Math.cos(camPitch);
    const fx = Math.cos(camAngle) * cosP;
    const fy = Math.sin(camPitch);
    const fz = Math.sin(camAngle) * cosP;

    const rightX = -Math.sin(camAngle);
    const rightZ = Math.cos(camAngle);

    this.camera.position.set(
      camX + rightX * shakeRight,
      camZ,
      camY + rightZ * shakeRight
    );
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(
      this.camera.position.x + fx,
      this.camera.position.y + fy,
      this.camera.position.z + fz
    );
    this.camera.updateMatrixWorld();

    this.syncDoors(state);
    this.syncDynamicLights(
      state,
      camX,
      camY,
      camZ,
      camAngle,
      Boolean(cameraOverride)
    );
    this.syncActors(state, atlas, camX, camY);

    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Draws crisp 2D HUD overlay on a transparent canvas layered above WebGL:
   * - Diegetic projected enemy HP bars & windup alerts
   * - Subtle atmospheric edge vignette
   * - Authentic Freedoom 4-weapon animated viewmodel (at exact 20% smaller HUD scale)
   * - Muzzle flash glow, damage/heal flashes, and hit-marker X
   */
  public renderHudOverlay(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    state: GameState,
    hideWeapon = false
  ): void {
    ctx.clearRect(0, 0, width, height);
    if (width <= 0 || height <= 0) return;

    const { atlas } = this.ensureAssets();
    const p = state.player;
    const shakeX = this.lastShakeX;

    // 1. Projected diegetic enemy HP bars & attack windup alerts
    if (!hideWeapon) {
      const camPos = this.camera.position;
      for (const enemy of state.enemies) {
        if (enemy.state === 'dead' || enemy.state === 'dying') continue;
        const isBoss = enemy.kind === 'boss';
        const showBar = enemy.hp < enemy.maxHp;
        const showWindup = enemy.state === 'windup';
        if (!showBar && !showWindup) continue;

        const dx = enemy.x - camPos.x;
        const dz = enemy.y - camPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > (isBoss ? 18 : 11.5) || dist < 0.3) continue;

        const headY =
          enemy.z + (isBoss ? 1.48 : enemy.kind === 'enforcer' ? 1.08 : 0.98);
        _projVec.set(enemy.x, headY, enemy.y);
        _projVec.project(this.camera);
        if (_projVec.z < -1 || _projVec.z > 1) continue;

        const sx = (_projVec.x * 0.5 + 0.5) * width;
        const sy = (-_projVec.y * 0.5 + 0.5) * height;
        if (sx < -40 || sx > width + 40 || sy < 8 || sy > height - 8) continue;

        if (showBar) {
          const hpRatio = Math.max(0, Math.min(1, enemy.hp / enemy.maxHp));
          const barW = isBoss
            ? Math.max(58, Math.min(130, Math.round(320 / dist)))
            : Math.max(28, Math.min(72, Math.round(160 / dist)));
          const barH = isBoss ? 7 : 5;
          const bx = Math.round(sx - barW * 0.5);
          const by = Math.round(sy - 6);
          ctx.fillStyle = 'rgba(10, 12, 16, 0.88)';
          ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
          ctx.fillStyle = isBoss
            ? '#f59e0b'
            : hpRatio > 0.45
              ? '#ef4444'
              : '#f59e0b';
          ctx.fillRect(bx, by, Math.round(barW * hpRatio), barH);
        }

        if (showWindup) {
          const cx = Math.round(sx);
          const cy = Math.round(sy - 16);
          ctx.fillStyle = '#fbbf24';
          ctx.fillRect(cx - 2, cy - 8, 4, 7);
          ctx.fillRect(cx - 2, cy + 1, 4, 3);
        }
      }
    }

    // 2. Subtle cinematic edge vignette
    const edgeVig = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      Math.min(width, height) * 0.4,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.74
    );
    edgeVig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    edgeVig.addColorStop(1, 'rgba(4, 6, 10, 0.3)');
    ctx.fillStyle = edgeVig;
    ctx.fillRect(0, 0, width, height);

    if (hideWeapon) return;

    // 3. Authentic Freedoom First-Person Weapon Viewmodel (exact 20% smaller HUD scale)
    const frame = selectWeaponFrame(
      p.weaponPhase,
      p.weaponTimer,
      p.weaponDuration
    );
    const wSprite = atlas.weapons[p.activeWeapon][frame];
    const spriteAspect = wSprite.width / Math.max(1, wSprite.height);
    const hudHeightScale =
      p.activeWeapon === 'mg'
        ? 0.77
        : p.activeWeapon === 'rocket'
          ? 0.76
          : p.activeWeapon === 'shotgun'
            ? 0.70
            : 0.67;
    const drawH = Math.round(height * hudHeightScale);
    const drawW = Math.round(drawH * spriteAspect);

    const idleBreathY = Math.sin(state.elapsedSeconds * 2.4) * 1.4;
    const bobX = Math.cos(p.bobPhase) * p.bobAmount * 10;
    const bobY = Math.abs(Math.sin(p.bobPhase)) * p.bobAmount * 7.5;
    const airDipY = p.grounded ? 0 : Math.max(-10, Math.min(12, -p.vz * 2.2));
    const recoilY =
      p.recoilOffset *
      (p.activeWeapon === 'rocket' ? 14 : p.activeWeapon === 'shotgun' ? 12 : 8.5);

    let reloadDipY = 0;
    if (
      p.weaponPhase === 'reloading' &&
      p.weaponDuration > 0 &&
      p.activeWeapon !== 'shotgun'
    ) {
      const prog = 1 - Math.max(0, p.weaponTimer) / p.weaponDuration;
      reloadDipY = Math.sin(prog * Math.PI) * 12;
    }

    const wx = Math.round(width * 0.5 - drawW * 0.5 + bobX + shakeX * 0.5);
    const wy = Math.round(
      height - drawH + 6 + idleBreathY + bobY + airDipY + recoilY + reloadDipY
    );

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(wSprite, wx, wy, drawW, drawH);
    ctx.restore();

    // 4. Muzzle flash bloom
    if (p.muzzleFlashTimer > 0) {
      const maxFlash =
        p.activeWeapon === 'rocket'
          ? 0.16
          : p.activeWeapon === 'shotgun'
            ? 0.115
            : 0.085;
      const strength = Math.min(1, p.muzzleFlashTimer / maxFlash);
      const muzzleX = width * 0.5 + bobX;
      const muzzleY = height * 0.7;
      const glow = ctx.createRadialGradient(
        muzzleX,
        muzzleY,
        8,
        muzzleX,
        muzzleY,
        Math.max(width, height) *
          (p.activeWeapon === 'rocket'
            ? 0.72
            : p.activeWeapon === 'shotgun'
              ? 0.62
              : 0.48)
      );
      glow.addColorStop(
        0,
        `rgba(255, 224, 130, ${(strength * (p.activeWeapon === 'rocket' ? 0.32 : p.activeWeapon === 'shotgun' ? 0.26 : 0.18)).toFixed(3)})`
      );
      glow.addColorStop(
        0.45,
        `rgba(251, 146, 60, ${(strength * (p.activeWeapon === 'rocket' ? 0.16 : 0.1)).toFixed(3)})`
      );
      glow.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);
    }

    // 5. Damage & Heal flashes
    if (p.damageFlashTimer > 0) {
      const alpha = (p.damageFlashTimer / 0.24) * 0.36;
      ctx.fillStyle = `rgba(220, 38, 38, ${alpha.toFixed(3)})`;
      ctx.fillRect(0, 0, width, height);
    } else if (p.hp > 0 && p.hp <= 28) {
      const pulse = 0.12 + Math.sin(state.elapsedSeconds * 5) * 0.06;
      const vig = ctx.createRadialGradient(
        width / 2,
        height / 2,
        height * 0.28,
        width / 2,
        height / 2,
        width * 0.7
      );
      vig.addColorStop(0, 'rgba(185, 28, 28, 0)');
      vig.addColorStop(1, `rgba(185, 28, 28, ${pulse.toFixed(3)})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, width, height);
    }

    if (p.healFlashTimer > 0) {
      const alpha = (p.healFlashTimer / 0.22) * 0.18;
      ctx.fillStyle = `rgba(34, 197, 94, ${alpha.toFixed(3)})`;
      ctx.fillRect(0, 0, width, height);
    }

    // 6. Zone-aware Crosshair Hit-Marker (Headshot critical crimson/gold vs Body amber vs Legs silver)
    if (p.hitMarkerTimer > 0) {
      const isHead = p.lastHitZone === 'head';
      const isLegs = p.lastHitZone === 'legs';
      const maxT = isHead ? 0.22 : 0.13;
      const alpha = Math.min(1, p.hitMarkerTimer / Math.max(0.05, maxT * 0.78));
      const cx = Math.round(width * 0.5);
      const cy = Math.round(height * 0.5);
      const inner = isHead ? 6 : 5;
      const outer = isHead ? 15 : isLegs ? 9 : 11;

      ctx.save();
      ctx.strokeStyle = isHead
        ? `rgba(239, 68, 68, ${alpha.toFixed(2)})`
        : isLegs
          ? `rgba(203, 213, 225, ${(alpha * 0.9).toFixed(2)})`
          : `rgba(255, 210, 76, ${alpha.toFixed(2)})`;
      ctx.lineWidth = isHead ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(cx - outer, cy - outer);
      ctx.lineTo(cx - inner, cy - inner);
      ctx.moveTo(cx + outer, cy - outer);
      ctx.lineTo(cx + inner, cy - inner);
      ctx.moveTo(cx - outer, cy + outer);
      ctx.lineTo(cx - inner, cy + inner);
      ctx.moveTo(cx + outer, cy + outer);
      ctx.lineTo(cx + inner, cy + inner);
      ctx.stroke();

      if (isHead) {
        // Crisp inner gold double-tick + halo ring for unmistakable critical headshot feedback
        ctx.strokeStyle = `rgba(254, 240, 138, ${alpha.toFixed(2)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, 9, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 7. Brief floating "HEADSHOT" critical callout above crosshair
    if (p.headshotBannerTimer > 0) {
      const alpha = Math.min(1, p.headshotBannerTimer / 0.22);
      const lift = (1 - Math.min(1, p.headshotBannerTimer / 0.65)) * 10;
      const cx = Math.round(width * 0.5);
      const cy = Math.round(height * 0.5 - 26 - lift);
      ctx.save();
      ctx.font = '800 13px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = `rgba(10, 12, 16, ${(alpha * 0.78).toFixed(2)})`;
      ctx.fillText('HEADSHOT', cx + 1, cy + 1);
      ctx.fillStyle = `rgba(252, 165, 165, ${alpha.toFixed(2)})`;
      ctx.fillText('HEADSHOT', cx, cy);
      ctx.restore();
    }
  }

  public renderMinimap(
    ctx: CanvasRenderingContext2D,
    size: number,
    state: GameState
  ): void {
    const level = state.level;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = 'rgba(12, 16, 22, 0.9)';
    ctx.fillRect(0, 0, size, size);

    const pad = 6;
    const cell = Math.min(
      (size - pad * 2) / level.width,
      (size - pad * 2) / level.height
    );
    const ox = (size - cell * level.width) * 0.5;
    const oy = (size - cell * level.height) * 0.5;

    for (let y = 0; y < level.height; y++) {
      for (let x = 0; x < level.width; x++) {
        const t = level.grid[y][x];
        const px = ox + x * cell;
        const py = oy + y * cell;

        if (t === TileType.Empty) {
          const explored = state.explored[y * level.width + x];
          const fh = getFloorHeightAt(level, x, y);
          if (!explored) {
            ctx.fillStyle = '#141922';
          } else if (fh > 0.05) {
            ctx.fillStyle = fh >= 0.5 ? '#3b4a5e' : '#2d3949';
          } else if (fh < -0.05) {
            ctx.fillStyle = '#1b2230';
          } else {
            ctx.fillStyle = '#232a36';
          }
        } else if (t === TileType.SecretWall) {
          const secret = state.doors.get(tileKey(x, y));
          if (secret && (secret.discovered || secret.openAmount >= 0.72)) {
            ctx.fillStyle = '#5b3c88';
          } else {
            const disguise = secret?.secretStyle ?? TileType.StoneWall;
            if (disguise === TileType.BlueBunker) {
              ctx.fillStyle = '#3b648f';
            } else if (disguise === TileType.WoodPanel) {
              ctx.fillStyle = '#8b5a34';
            } else if (disguise === TileType.BannerStone) {
              ctx.fillStyle = '#991b1b';
            } else {
              ctx.fillStyle = '#5c6675';
            }
          }
        } else if (t === TileType.Door) {
          ctx.fillStyle = '#d97706';
        } else if (t === TileType.ExitSwitch) {
          ctx.fillStyle = '#22c55e';
        } else if (t === TileType.BlueBunker) {
          ctx.fillStyle = '#3b648f';
        } else if (t === TileType.WoodPanel) {
          ctx.fillStyle = '#8b5a34';
        } else if (t === TileType.BannerStone) {
          ctx.fillStyle = '#991b1b';
        } else {
          ctx.fillStyle = '#5c6675';
        }
        ctx.fillRect(px, py, Math.ceil(cell), Math.ceil(cell));
      }
    }

    // Overhead catwalk bridges highlighted subtly in steel-cyan
    if (level.bridges && level.bridges.length > 0) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 1;
      for (const br of level.bridges) {
        const bx = ox + br.x1 * cell;
        const by = oy + br.y1 * cell;
        const bw = (br.x2 - br.x1) * cell;
        const bh = (br.y2 - br.y1) * cell;
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeRect(bx, by, bw, bh);
      }
    }

    // Pickups
    for (const item of state.pickups) {
      if (item.collected) continue;
      ctx.fillStyle =
        item.kind === 'medkit'
          ? '#4ade80'
          : item.kind === 'ammo'
            ? '#fbbf24'
            : '#fde047';
      ctx.fillRect(
        ox + item.x * cell - 1.5,
        oy + item.y * cell - 1.5,
        3,
        3
      );
    }

    // Living enemies
    for (const e of state.enemies) {
      if (e.state === 'dead' || e.state === 'dying') continue;
      const ex = ox + e.x * cell;
      const ey = oy + e.y * cell;
      if (e.kind === 'boss') {
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(
          ex + Math.cos(e.angle) * cell * 0.9,
          ey + Math.sin(e.angle) * cell * 0.9
        );
        ctx.stroke();

        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(ex, ey, Math.max(3.4, cell * 0.44), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.arc(ex, ey, Math.max(2.2, cell * 0.3), 0, Math.PI * 2);
        ctx.fill();
      } else {
        const dotColor =
          e.kind === 'enforcer'
            ? '#f43f5e'
            : e.kind === 'zombie'
              ? '#84cc16'
              : '#fb923c';
        ctx.strokeStyle = dotColor;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(
          ex + Math.cos(e.angle) * cell * 0.62,
          ey + Math.sin(e.angle) * cell * 0.62
        );
        ctx.stroke();

        ctx.fillStyle = dotColor;
        ctx.beginPath();
        ctx.arc(ex, ey, Math.max(2, cell * 0.28), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Player dot & facing ray
    const plx = ox + state.player.x * cell;
    const ply = oy + state.player.y * cell;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(plx, ply);
    ctx.lineTo(
      plx + Math.cos(state.player.angle) * cell * 1.35,
      ply + Math.sin(state.player.angle) * cell * 1.35
    );
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(plx, ply, Math.max(2.4, cell * 0.32), 0, Math.PI * 2);
    ctx.fill();
  }

  public dispose(): void {
    this.disposed = true;
    for (const t of this.pendingTimers) window.clearTimeout(t);
    this.pendingTimers.clear();
    for (const r of this.pendingRafs) window.cancelAnimationFrame(r);
    this.pendingRafs.clear();

    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener(
      'webglcontextrestored',
      this.onContextRestored
    );

    this.clearLevelScene();

    for (const entry of this.enemyVisuals.values()) {
      entry.material.dispose();
      if (entry.bossRing) (entry.bossRing.material as THREE.Material).dispose();
    }
    this.enemyVisuals.clear();

    for (const entry of this.pickupVisuals.values()) {
      (entry.sprite.material as THREE.Material).dispose();
    }
    this.pickupVisuals.clear();

    for (const mesh of this.projectileMeshes) {
      (mesh.material as THREE.Material).dispose();
    }
    this.projectileMeshes = [];

    for (const mesh of this.explosionMeshes) {
      (mesh.material as THREE.Material).dispose();
    }
    this.explosionMeshes = [];

    this.unitBottomPlaneGeo.dispose();
    this.unitCenterPlaneGeo.dispose();
    this.shadowDiscGeo.dispose();
    this.shadowDiscMat.dispose();
    this.shadowTex.dispose();
    this.bossRingGeo.dispose();
    this.particleInstanced.geometry.dispose();
    (this.particleInstanced.material as THREE.Material).dispose();

    for (const mat of Object.values(this.wallMaterials)) {
      mat?.dispose();
    }
    for (const tex of this.worldTextures) {
      tex.dispose();
    }
    this.worldTextures = [];

    if (this.envRT) {
      this.envRT.dispose();
      this.envRT = null;
    }

    this.renderer.dispose();
  }
}
