import type { WeaponSpriteFrame } from './sprites';
import type { WeaponId } from './types';

export const WEAPON_CANVAS_W = 320;
export const WEAPON_CANVAS_H = 168;

const BASE_PATH = '/assets/weapons/freedoom';

const SPRITE_FILES = [
  'chgga0.png',
  'chggb0.png',
  'chgfa0.png',
  'chgfb0.png',
  'pisga0.png',
  'pisgb0.png',
  'pisgc0.png',
  'pisgd0.png',
  'pisge0.png',
  'pisfa0.png',
  'shtga0.png',
  'shtgb0.png',
  'shtgc0.png',
  'shtgd0.png',
  'shtfa0.png',
  'shtfb0.png',
  'misga0.png',
  'misgb0.png',
  'misfa0.png',
  'misfb0.png',
  'misfc0.png',
  'misfd0.png',
] as const;

type SpriteFileName = (typeof SPRITE_FILES)[number];

interface LayerSpec {
  file: SpriteFileName;
  x: number;
  y: number;
  tilt?: number;
}

/**
 * Exact Doom 320x168 HUD coordinates sourced from Freedoom (3-clause BSD license,
 * see /public/assets/weapons/freedoom/LICENSE.txt).
 */
const FRAME_RECIPES: Record<WeaponId, Record<WeaponSpriteFrame, LayerSpec[]>> = {
  mg: {
    idle: [{ file: 'chgga0.png', x: 107, y: 117 }],
    fire1: [
      { file: 'chgga0.png', x: 107, y: 119 },
      { file: 'chgfa0.png', x: 126, y: 98 },
    ],
    fire2: [
      { file: 'chggb0.png', x: 107, y: 121 },
      { file: 'chgfb0.png', x: 128, y: 111 },
    ],
    fire3: [
      { file: 'chgga0.png', x: 107, y: 118 },
      { file: 'chgfb0.png', x: 128, y: 108 },
    ],
    reload1: [{ file: 'chgga0.png', x: 103, y: 129, tilt: -0.08 }],
    reload2: [{ file: 'chggb0.png', x: 100, y: 138, tilt: -0.12 }],
    reload3: [{ file: 'chgga0.png', x: 104, y: 132, tilt: -0.06 }],
    reload4: [{ file: 'chggb0.png', x: 107, y: 122, tilt: 0.02 }],
  },
  pistol: {
    idle: [{ file: 'pisga0.png', x: 134, y: 100 }],
    fire1: [
      { file: 'pisgb0.png', x: 133, y: 92 },
      { file: 'pisfa0.png', x: 144, y: 79 },
    ],
    fire2: [{ file: 'pisgc0.png', x: 133, y: 92 }],
    fire3: [{ file: 'pisgd0.png', x: 133, y: 86 }],
    reload1: [{ file: 'pisgd0.png', x: 126, y: 104, tilt: -0.16 }],
    reload2: [{ file: 'pisge0.png', x: 118, y: 98, tilt: -0.22 }],
    reload3: [{ file: 'pisgd0.png', x: 126, y: 102, tilt: -0.12 }],
    reload4: [{ file: 'pisgb0.png', x: 133, y: 97, tilt: -0.03 }],
  },
  shotgun: {
    idle: [{ file: 'shtga0.png', x: 122, y: 107 }],
    fire1: [
      { file: 'shtga0.png', x: 122, y: 109 },
      { file: 'shtfb0.png', x: 131, y: 90 },
    ],
    fire2: [{ file: 'shtgb0.png', x: 73, y: 62 }],
    fire3: [{ file: 'shtgc0.png', x: 38, y: 36 }],
    reload1: [{ file: 'shtgb0.png', x: 73, y: 64 }],
    reload2: [{ file: 'shtgc0.png', x: 38, y: 38 }],
    reload3: [{ file: 'shtgd0.png', x: 44, y: 54 }],
    reload4: [{ file: 'shtgb0.png', x: 78, y: 72 }],
  },
  rocket: {
    idle: [{ file: 'misga0.png', x: 111, y: 104 }],
    fire1: [
      { file: 'misgb0.png', x: 107, y: 106 },
      { file: 'misfa0.png', x: 110, y: 99 },
    ],
    fire2: [
      { file: 'misgb0.png', x: 107, y: 108 },
      { file: 'misfb0.png', x: 110, y: 94 },
    ],
    fire3: [
      { file: 'misga0.png', x: 111, y: 106 },
      { file: 'misfd0.png', x: 115, y: 91 },
    ],
    reload1: [{ file: 'misga0.png', x: 106, y: 114, tilt: -0.1 }],
    reload2: [{ file: 'misgb0.png', x: 102, y: 124, tilt: -0.16 }],
    reload3: [{ file: 'misga0.png', x: 106, y: 118, tilt: -0.09 }],
    reload4: [{ file: 'misga0.png', x: 110, y: 108, tilt: -0.02 }],
  },
};

function createEmptyWeaponCanvas(w = WEAPON_CANVAS_W, h = WEAPON_CANVAS_H): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function compositeFrame(
  target: HTMLCanvasElement,
  layers: LayerSpec[],
  loaded: Map<SpriteFileName, HTMLImageElement>
): void {
  const ctx = target.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.imageSmoothingEnabled = false;

  for (const layer of layers) {
    const img = loaded.get(layer.file);
    if (!img) continue;
    ctx.save();
    if (layer.tilt) {
      const pivotX = layer.x + img.naturalWidth * 0.5;
      const pivotY = target.height;
      ctx.translate(pivotX, pivotY);
      ctx.rotate(layer.tilt);
      ctx.translate(-pivotX, -pivotY);
    }
    ctx.drawImage(img, layer.x, layer.y);
    ctx.restore();
  }
}

/**
 * Allocates synchronously-usable 320x168 weapon frame canvases and hydrates them
 * in-place as soon as the bundled Freedoom PNG sprites finish loading.
 */
export function createFreedoomWeaponSprites(): Record<
  WeaponId,
  Record<WeaponSpriteFrame, HTMLCanvasElement>
> {
  const frames: WeaponSpriteFrame[] = [
    'idle',
    'fire1',
    'fire2',
    'fire3',
    'reload1',
    'reload2',
    'reload3',
    'reload4',
  ];

  const weapons = {
    mg: {} as Record<WeaponSpriteFrame, HTMLCanvasElement>,
    pistol: {} as Record<WeaponSpriteFrame, HTMLCanvasElement>,
    shotgun: {} as Record<WeaponSpriteFrame, HTMLCanvasElement>,
    rocket: {} as Record<WeaponSpriteFrame, HTMLCanvasElement>,
  };

  for (const wid of ['mg', 'pistol', 'shotgun', 'rocket'] as WeaponId[]) {
    for (const f of frames) {
      weapons[wid][f] = createEmptyWeaponCanvas();
    }
  }

  if (typeof window !== 'undefined' && typeof Image !== 'undefined') {
    void Promise.all(
      SPRITE_FILES.map(async (file) => {
        const img = await loadImage(`${BASE_PATH}/${file}`);
        return [file, img] as const;
      })
    ).then((results) => {
      const loaded = new Map<SpriteFileName, HTMLImageElement>();
      for (const [file, img] of results) {
        if (img) loaded.set(file, img);
      }
      if (loaded.size === 0) return;

      for (const wid of ['mg', 'pistol', 'shotgun', 'rocket'] as WeaponId[]) {
        for (const f of frames) {
          compositeFrame(weapons[wid][f], FRAME_RECIPES[wid][f], loaded);
        }
      }
    });
  }

  return weapons;
}

/**
 * Loads the flying Freedoom rocket projectile (misla5.png) and 3-stage
 * explosion billboard sprites (mislb0/c0/d0.png) onto centered square canvases.
 */
export function createFreedoomRocketAssets(): {
  missile: HTMLCanvasElement;
  explosion: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];
} {
  const missile = createEmptyWeaponCanvas(48, 48);
  const exp0 = createEmptyWeaponCanvas(96, 96);
  const exp1 = createEmptyWeaponCanvas(96, 96);
  const exp2 = createEmptyWeaponCanvas(96, 96);

  // Draw crisp immediate fallback while PNGs hydrate (~15ms)
  const mctx = missile.getContext('2d');
  if (mctx) {
    mctx.fillStyle = '#fb923c';
    mctx.beginPath();
    mctx.arc(24, 24, 9, 0, Math.PI * 2);
    mctx.fill();
    mctx.fillStyle = '#fef08a';
    mctx.beginPath();
    mctx.arc(24, 24, 4.5, 0, Math.PI * 2);
    mctx.fill();
  }

  const paintCentered = (target: HTMLCanvasElement, img: HTMLImageElement, scale = 1) => {
    const ctx = target.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.imageSmoothingEnabled = false;
    const dw = Math.round(img.naturalWidth * scale);
    const dh = Math.round(img.naturalHeight * scale);
    ctx.drawImage(
      img,
      Math.round((target.width - dw) * 0.5),
      Math.round((target.height - dh) * 0.5),
      dw,
      dh
    );
  };

  if (typeof window !== 'undefined' && typeof Image !== 'undefined') {
    void loadImage(`${BASE_PATH}/misla5.png`).then((img) => {
      if (img) paintCentered(missile, img, 2);
    });
    const expTargets: [HTMLCanvasElement, string][] = [
      [exp0, 'mislb0.png'],
      [exp1, 'mislc0.png'],
      [exp2, 'misld0.png'],
    ];
    for (const [canvas, file] of expTargets) {
      void loadImage(`${BASE_PATH}/${file}`).then((img) => {
        if (img) paintCentered(canvas, img, 1);
      });
    }
  }

  return {
    missile,
    explosion: [exp0, exp1, exp2],
  };
}
