import {
  drawSmoothBossSprite,
  drawSmoothSoldierSprite,
  drawSmoothZombieSprite,
} from './enemySprites';
import { drawDirectionalEnemySprite } from './enemySpritesDirectional';
import {
  createFreedoomRocketAssets,
  createFreedoomWeaponSprites,
} from './freedoomWeapons';
import {
  EnemyDirectionIndex,
  EnemyKind,
  PickupKind,
  TileType,
  WallDecalKind,
  WeaponId,
} from './types';

export type EnemySpritePose =
  | 'idle'
  | 'walk1'
  | 'walk2'
  | 'windup'
  | 'fire'
  | 'hurt'
  | 'death1'
  | 'death2'
  | 'dead';

export type WeaponSpriteFrame =
  | 'idle'
  | 'fire1'
  | 'fire2'
  | 'fire3'
  | 'reload1'
  | 'reload2'
  | 'reload3'
  | 'reload4';

export interface SpriteAtlas {
  walls: Record<TileType, HTMLCanvasElement>;
  doorJamb: HTMLCanvasElement;
  exitActive: HTMLCanvasElement;
  enemies: Record<EnemyKind, Record<EnemySpritePose, HTMLCanvasElement>>;
  enemyFlash: Record<EnemyKind, Record<EnemySpritePose, HTMLCanvasElement>>;
  getEnemySprite: (
    kind: EnemyKind,
    pose: EnemySpritePose,
    dir: EnemyDirectionIndex,
    flash: boolean
  ) => HTMLCanvasElement;
  weapons: Record<WeaponId, Record<WeaponSpriteFrame, HTMLCanvasElement>>;
  pickups: Record<PickupKind, HTMLCanvasElement>;
  wallDecals: Record<WallDecalKind, HTMLCanvasElement[]>;
  rocketMissile: HTMLCanvasElement;
  rocketExplosion: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/* =========================================================================
   WALL & DOOR TEXTURES (64x64)
   ========================================================================= */

function createStoneWallTexture(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(64, 64);
  px(ctx, 0, 0, 64, 64, '#363b42'); // mortar base

  const rowHeights = [15, 16, 16, 17];
  let curY = 0;
  rowHeights.forEach((rh, rowIdx) => {
    const offset = rowIdx % 2 === 0 ? 0 : 16;
    for (let col = -1; col < 3; col++) {
      const bx = col * 32 + offset;
      const bw = 30;
      const bh = rh - 2;
      const shade = 74 + Math.floor(hash2(col + 5, rowIdx + 2) * 18);
      px(ctx, bx + 1, curY + 1, bw, bh, `rgb(${shade},${shade + 3},${shade + 8})`);
      // Top & left bevel highlight
      px(ctx, bx + 1, curY + 1, bw, 2, `rgb(${shade + 22},${shade + 24},${shade + 28})`);
      px(ctx, bx + 1, curY + 1, 2, bh, `rgb(${shade + 14},${shade + 16},${shade + 20})`);
      // Bottom & right shadow
      px(ctx, bx + 1, curY + bh - 1, bw, 2, `rgb(${shade - 24},${shade - 24},${shade - 22})`);
      px(ctx, bx + bw - 1, curY + 1, 2, bh, `rgb(${shade - 20},${shade - 20},${shade - 18})`);
    }
    curY += rh;
  });

  // Pixel grit & subtle moss near base
  for (let y = 0; y < 64; y += 2) {
    for (let x = 0; x < 64; x += 2) {
      const h = hash2(x, y);
      if (h > 0.88) {
        px(ctx, x, y, 2, 2, 'rgba(20,24,28,0.35)');
      } else if (h < 0.08) {
        px(ctx, x, y, 2, 2, 'rgba(210,218,228,0.16)');
      }
      if (y > 50 && h > 0.72) {
        px(ctx, x, y, 2, 2, 'rgba(42,64,46,0.45)');
      }
    }
  }
  return c;
}

function createBlueBunkerTexture(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(64, 64);
  px(ctx, 0, 0, 64, 64, '#1b2a3c');

  // Steel armor plates
  const plates = [
    [2, 2, 28, 28],
    [34, 2, 28, 28],
    [2, 34, 28, 28],
    [34, 34, 28, 28],
  ];
  for (const [x, y, w, h] of plates) {
    px(ctx, x, y, w, h, '#2d4663');
    px(ctx, x, y, w, 2, '#4c7098');
    px(ctx, x, y, 2, h, '#3d5c80');
    px(ctx, x, y + h - 2, w, 2, '#182638');
    px(ctx, x + w - 2, y, 2, h, '#1c2c40');
    // Subtle diagonal steel sheen
    px(ctx, x + 5, y + 5, 18, 2, 'rgba(130,175,220,0.16)');
    px(ctx, x + 8, y + 10, 12, 2, 'rgba(130,175,220,0.10)');
    // Corner rivets
    const rivets = [
      [x + 3, y + 3],
      [x + w - 6, y + 3],
      [x + 3, y + h - 6],
      [x + w - 6, y + h - 6],
    ];
    for (const [rx, ry] of rivets) {
      px(ctx, rx, ry, 3, 3, '#131d2a');
      px(ctx, rx, ry, 2, 2, '#7da2c8');
    }
  }

  // Horizontal steel reinforcement band
  px(ctx, 0, 29, 64, 6, '#1f3044');
  px(ctx, 0, 30, 64, 1, '#587da3');
  px(ctx, 0, 34, 64, 1, '#101924');
  return c;
}

function createWoodPanelTexture(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(64, 64);
  px(ctx, 0, 0, 64, 64, '#5a3821');

  // Vertical grain streaks
  for (let x = 0; x < 64; x += 2) {
    const v = hash2(x, 7);
    const tone = v > 0.65 ? '#694228' : v < 0.35 ? '#4c2e1a' : '#5c3922';
    px(ctx, x, 0, 2, 64, tone);
  }

  // Upper and lower carved wainscot molding panels
  const drawPanel = (x: number, y: number, w: number, h: number) => {
    px(ctx, x, y, w, h, '#3d2413');
    px(ctx, x + 2, y + 2, w - 4, h - 4, '#6e472b');
    px(ctx, x + 2, y + 2, w - 4, 2, '#8b5c3b');
    px(ctx, x + 2, y + 2, 2, h - 4, '#805233');
    px(ctx, x + 2, y + h - 4, w - 4, 2, '#3d2413');
    px(ctx, x + w - 4, y + 2, 2, h - 4, '#462916');
  };

  drawPanel(5, 6, 24, 22);
  drawPanel(35, 6, 24, 22);
  drawPanel(5, 36, 54, 20);

  // Horizontal wainscoting chair rail
  px(ctx, 0, 30, 64, 4, '#3a2110');
  px(ctx, 0, 31, 64, 1, '#9c6b46');
  return c;
}

function createBannerStoneTexture(): HTMLCanvasElement {
  const base = createStoneWallTexture();
  const [c, ctx] = makeCanvas(64, 64);
  ctx.drawImage(base, 0, 0);

  // Iron rod mount
  px(ctx, 12, 5, 40, 4, '#252930');
  px(ctx, 14, 6, 36, 1, '#9ca3af');
  px(ctx, 10, 4, 4, 6, '#d97706');
  px(ctx, 50, 4, 4, 6, '#d97706');

  // Deep crimson tapestry banner with gold trim & iron citadel crest
  px(ctx, 16, 9, 32, 42, '#7f1d1d');
  px(ctx, 18, 9, 28, 40, '#991b1b');
  px(ctx, 16, 9, 3, 42, '#d97706');
  px(ctx, 45, 9, 3, 42, '#d97706');
  // Pointed pennant tail
  px(ctx, 20, 51, 24, 4, '#991b1b');
  px(ctx, 24, 55, 16, 3, '#991b1b');
  px(ctx, 28, 58, 8, 2, '#d97706');

  // Geometric Iron Citadel Shield Emblem (original, non-historical motif)
  px(ctx, 24, 18, 16, 18, '#18181b');
  px(ctx, 26, 20, 12, 14, '#f59e0b');
  px(ctx, 28, 22, 8, 10, '#18181b');
  px(ctx, 31, 22, 2, 10, '#fbbf24');
  px(ctx, 28, 26, 8, 2, '#fbbf24');
  return c;
}

function createDoorTexture(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(64, 64);
  px(ctx, 0, 0, 64, 64, '#2a3038');

  // Outer armored steel frame
  px(ctx, 2, 2, 60, 60, '#475261');
  px(ctx, 2, 2, 60, 2, '#78889c');
  px(ctx, 2, 2, 2, 60, '#66768a');
  px(ctx, 2, 60, 60, 2, '#1f252d');
  px(ctx, 60, 2, 2, 60, '#1f252d');

  // Recessed armored inner plates
  px(ctx, 8, 8, 48, 20, '#363f4c');
  px(ctx, 10, 10, 44, 16, '#525f70');
  px(ctx, 10, 10, 44, 2, '#7c8da3');

  px(ctx, 8, 36, 48, 20, '#363f4c');
  px(ctx, 10, 38, 44, 16, '#525f70');
  px(ctx, 10, 38, 44, 2, '#7c8da3');

  // Central hazard stripe lock bar
  px(ctx, 6, 28, 52, 8, '#1e242c');
  for (let x = 8; x < 54; x += 8) {
    px(ctx, x, 30, 4, 4, '#d97706');
  }

  // Heavy iron handle bar on right side
  px(ctx, 48, 24, 6, 16, '#181c22');
  px(ctx, 49, 25, 4, 14, '#cbd5e1');
  px(ctx, 50, 26, 2, 12, '#64748b');

  // Rivets down edges
  for (let y = 6; y < 60; y += 10) {
    px(ctx, 4, y, 2, 2, '#94a3b8');
    px(ctx, 58, y, 2, 2, '#94a3b8');
  }
  return c;
}

function createDoorJambTexture(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(64, 64);
  px(ctx, 0, 0, 64, 64, '#2d333d');
  for (let y = 0; y < 64; y += 8) {
    px(ctx, 0, y, 64, 2, '#475261');
    px(ctx, 0, y + 6, 64, 2, '#1b2028');
  }
  // Center vertical door slide slot
  px(ctx, 26, 0, 12, 64, '#11151b');
  px(ctx, 28, 0, 8, 64, '#080a0e');
  px(ctx, 24, 0, 2, 64, '#7c8da3');
  px(ctx, 38, 0, 2, 64, '#7c8da3');
  return c;
}

function createExitSwitchTexture(active: boolean): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(64, 64);
  // Brushed elevator bulkhead steel
  px(ctx, 0, 0, 64, 64, '#363f4a');
  px(ctx, 2, 2, 60, 60, '#4b5665');
  px(ctx, 2, 2, 60, 2, '#7d8ca0');
  px(ctx, 2, 60, 60, 2, '#20262e');

  // Top "EXIT" illuminated sign box
  px(ctx, 10, 6, 44, 14, '#14181f');
  px(ctx, 12, 8, 40, 10, active ? '#14532d' : '#7f1d1d');
  const textCol = active ? '#4ade80' : '#fca5a5';
  // Pixel letters: E X I T
  // E
  px(ctx, 16, 10, 2, 6, textCol);
  px(ctx, 18, 10, 4, 1, textCol);
  px(ctx, 18, 12, 3, 2, textCol);
  px(ctx, 18, 15, 4, 1, textCol);
  // X
  px(ctx, 25, 10, 2, 2, textCol);
  px(ctx, 29, 10, 2, 2, textCol);
  px(ctx, 27, 12, 2, 2, textCol);
  px(ctx, 25, 14, 2, 2, textCol);
  px(ctx, 29, 14, 2, 2, textCol);
  // I
  px(ctx, 34, 10, 4, 1, textCol);
  px(ctx, 35, 11, 2, 4, textCol);
  px(ctx, 34, 15, 4, 1, textCol);
  // T
  px(ctx, 41, 10, 6, 1, textCol);
  px(ctx, 43, 11, 2, 5, textCol);

  // Switch housing panel
  px(ctx, 16, 24, 32, 30, '#1e242c');
  px(ctx, 18, 26, 28, 26, '#2d3540');
  px(ctx, 26, 30, 12, 18, '#0f1318');

  // Brass lever handle (UP when active, DOWN before activation)
  if (active) {
    px(ctx, 28, 30, 8, 9, '#94a3b8');
    px(ctx, 24, 28, 16, 5, '#22c55e');
    px(ctx, 25, 29, 14, 2, '#86efac');
  } else {
    px(ctx, 28, 38, 8, 9, '#94a3b8');
    px(ctx, 24, 44, 16, 5, '#f59e0b');
    px(ctx, 25, 45, 14, 2, '#fde68a');
  }

  // Side status lamps
  px(ctx, 10, 34, 4, 6, active ? '#22c55e' : '#ef4444');
  px(ctx, 50, 34, 4, 6, active ? '#22c55e' : '#ef4444');

  return c;
}

/* Smooth high-res enemy (192x192 / 240x240) sprites live in ./enemySprites.ts;
   BSD-licensed Freedoom weapon viewmodels (320x168) load in ./freedoomWeapons.ts */

/* =========================================================================
   PICKUP SPRITES (48x48)
   ========================================================================= */

function createPickupSprite(kind: PickupKind): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(48, 48);
  // Subtle ground shadow
  px(ctx, 10, 41, 28, 5, 'rgba(0,0,0,0.42)');

  if (kind === 'medkit') {
    px(ctx, 9, 18, 30, 24, '#111827');
    px(ctx, 11, 20, 26, 20, '#e2e8f0');
    px(ctx, 11, 20, 26, 4, '#ffffff');
    px(ctx, 11, 36, 26, 4, '#94a3b8');
    // Carry handle
    px(ctx, 18, 13, 12, 6, '#111827');
    px(ctx, 20, 15, 8, 3, '#cbd5e1');
    // Bold red cross
    px(ctx, 21, 23, 6, 14, '#dc2626');
    px(ctx, 17, 27, 14, 6, '#dc2626');
    px(ctx, 22, 24, 2, 12, '#f87171');
  } else if (kind === 'ammo') {
    // Military olive steel ammo box
    px(ctx, 7, 20, 34, 22, '#0f172a');
    px(ctx, 9, 22, 30, 18, '#3f6212');
    px(ctx, 9, 22, 30, 4, '#65a30d');
    px(ctx, 9, 36, 30, 4, '#273c0b');
    // Brass latch & bullet silhouettes
    px(ctx, 21, 22, 6, 6, '#f59e0b');
    for (let bx = 13; bx <= 31; bx += 6) {
      px(ctx, bx, 29, 3, 7, '#f59e0b');
      px(ctx, bx, 28, 3, 2, '#fef08a');
    }
  } else {
    // Gold Citadel Chalice
    px(ctx, 16, 12, 16, 14, '#18181b');
    px(ctx, 18, 14, 12, 10, '#f59e0b');
    px(ctx, 20, 14, 5, 9, '#fef08a');
    px(ctx, 22, 17, 4, 4, '#dc2626'); // ruby gem
    // Stem & base
    px(ctx, 21, 26, 6, 10, '#18181b');
    px(ctx, 22, 26, 4, 9, '#d97706');
    px(ctx, 14, 35, 20, 7, '#18181b');
    px(ctx, 16, 37, 16, 4, '#f59e0b');
    px(ctx, 18, 37, 8, 2, '#fef08a');
  }
  return c;
}

/* =========================================================================
   WALL BLOOD SPLATTER DECAL TEXTURES (96x96 transparent overlays)
   ========================================================================= */

function createBloodSplatterDecal(
  kind: WallDecalKind,
  variant: number
): HTMLCanvasElement {
  const size = 96;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const seedBase = (kind === 'bite_blood' ? 71 : 19) + variant * 37;
  const rand = (n: number): number => hash2(seedBase + n * 1.73, variant * 11.3 + n * 0.91);

  const isBite = kind === 'bite_blood';
  const darkRim = isBite ? 'rgba(92, 10, 14, 0.92)' : 'rgba(56, 8, 12, 0.94)';
  const mainBlood = isBite ? 'rgba(185, 22, 26, 0.92)' : 'rgba(136, 16, 22, 0.92)';
  const brightBlood = isBite ? 'rgba(225, 34, 34, 0.88)' : 'rgba(165, 24, 28, 0.85)';
  const deepCore = isBite ? 'rgba(110, 12, 16, 0.95)' : 'rgba(68, 10, 16, 0.95)';

  const cx = 48 + (rand(1) - 0.5) * 8;
  const cy = 40 + (rand(2) - 0.5) * 8;

  // 1. Directional high-velocity arterial spray streaks radiating outward
  const streakCount = isBite ? 14 : 11;
  for (let i = 0; i < streakCount; i++) {
    const angle = (i / streakCount) * Math.PI * 2 + (rand(10 + i) - 0.5) * 0.45;
    const len = 14 + rand(30 + i) * 26;
    const width = 1.6 + rand(50 + i) * 3.4;
    const startR = 5 + rand(70 + i) * 6;
    const sx = cx + Math.cos(angle) * startR;
    const sy = cy + Math.sin(angle) * startR;
    const ex = cx + Math.cos(angle) * (startR + len);
    const ey = cy + Math.sin(angle) * (startR + len);

    ctx.save();
    ctx.strokeStyle = i % 3 === 0 ? darkRim : mainBlood;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    // Terminal droplet bead at end of spray streak
    ctx.beginPath();
    ctx.arc(ex, ey, width * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = i % 2 === 0 ? brightBlood : mainBlood;
    ctx.fill();
    ctx.restore();
  }

  // 2. Irregular organic core impact blotch (overlapping dark rim + arterial body)
  const lobeCount = 8;
  for (let pass = 0; pass < 2; pass++) {
    ctx.fillStyle = pass === 0 ? darkRim : mainBlood;
    const shrink = pass === 0 ? 1.0 : 0.86;
    for (let i = 0; i < lobeCount; i++) {
      const a = (i / lobeCount) * Math.PI * 2 + rand(90 + i) * 0.5;
      const dist = (4 + rand(110 + i) * 11) * shrink;
      const rx = (8 + rand(130 + i) * 9) * shrink;
      const ry = (7 + rand(150 + i) * 9) * shrink;
      ctx.beginPath();
      ctx.ellipse(
        cx + Math.cos(a) * dist,
        cy + Math.sin(a) * dist,
        rx,
        ry,
        a,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  }

  // Coagulated central gore heart
  ctx.beginPath();
  ctx.ellipse(cx, cy, 11.5, 10, rand(3) * Math.PI, 0, Math.PI * 2);
  ctx.fillStyle = deepCore;
  ctx.fill();

  // 3. Bite-specific visceral diagonal claw/fang spray slashes
  if (isBite) {
    const slashTilt = -0.35 + (variant % 2) * 0.65;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(slashTilt);
    for (let s = -1; s <= 1; s++) {
      ctx.strokeStyle = s === 0 ? brightBlood : mainBlood;
      ctx.lineWidth = s === 0 ? 4.2 : 3.0;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-26, s * 9 - 4);
      ctx.quadraticCurveTo(0, s * 8 + 3, 28, s * 9 + 5);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4. Downward gravity drip runs extending toward bottom of decal canvas
  const dripCount = 3 + (variant % 2);
  for (let d = 0; d < dripCount; d++) {
    const dx = cx - 14 + (d / Math.max(1, dripCount - 1)) * 28 + (rand(180 + d) - 0.5) * 5;
    const startY = cy + 6 + rand(190 + d) * 6;
    const dripLen = 22 + rand(200 + d) * 26;
    const dripW = 2.0 + rand(210 + d) * 2.1;

    const dg = ctx.createLinearGradient(dx, startY, dx, startY + dripLen);
    dg.addColorStop(0, darkRim);
    dg.addColorStop(0.65, mainBlood);
    dg.addColorStop(1, brightBlood);

    ctx.strokeStyle = dg;
    ctx.lineWidth = dripW;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(dx, startY);
    ctx.lineTo(dx + (rand(220 + d) - 0.5) * 2, Math.min(size - 5, startY + dripLen));
    ctx.stroke();

    // Heavy tear-drop bead at tip of drip
    ctx.beginPath();
    ctx.arc(
      dx + (rand(220 + d) - 0.5) * 2,
      Math.min(size - 4, startY + dripLen),
      dripW * 0.78,
      0,
      Math.PI * 2
    );
    ctx.fillStyle = brightBlood;
    ctx.fill();
  }

  // 5. Fine satellite micro-droplets around periphery
  for (let p = 0; p < 18; p++) {
    const a = rand(240 + p) * Math.PI * 2;
    const r = 16 + rand(270 + p) * 28;
    const pxPos = cx + Math.cos(a) * r;
    const pyPos = cy + Math.sin(a) * r;
    if (pxPos < 3 || pyPos < 3 || pxPos > size - 3 || pyPos > size - 3) continue;
    ctx.beginPath();
    ctx.arc(pxPos, pyPos, 1.0 + rand(300 + p) * 2.1, 0, Math.PI * 2);
    ctx.fillStyle = p % 3 === 0 ? darkRim : brightBlood;
    ctx.fill();
  }

  // Subtle wet specular sheen highlights near upper-left of central splatter
  ctx.fillStyle = isBite ? 'rgba(255, 210, 210, 0.28)' : 'rgba(235, 180, 180, 0.2)';
  ctx.beginPath();
  ctx.ellipse(cx - 5, cy - 5, 4.2, 2.0, -0.45, 0, Math.PI * 2);
  ctx.fill();

  return c;
}

let cachedAtlas: SpriteAtlas | null = null;

export function getSpriteAtlas(): SpriteAtlas {
  if (cachedAtlas) return cachedAtlas;

  const stone = createStoneWallTexture();
  const bunker = createBlueBunkerTexture();
  const wood = createWoodPanelTexture();
  const banner = createBannerStoneTexture();
  const door = createDoorTexture();
  const exitOff = createExitSwitchTexture(false);
  const exitOn = createExitSwitchTexture(true);
  const doorJamb = createDoorJambTexture();

  const poses: EnemySpritePose[] = [
    'idle',
    'walk1',
    'walk2',
    'windup',
    'fire',
    'hurt',
    'death1',
    'death2',
    'dead',
  ];

  const createFlashVariant = (src: HTMLCanvasElement): HTMLCanvasElement => {
    const [fc, fctx] = makeCanvas(src.width, src.height);
    fctx.drawImage(src, 0, 0);
    fctx.globalCompositeOperation = 'source-atop';
    fctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
    fctx.fillRect(0, 0, src.width, src.height);
    fctx.globalCompositeOperation = 'source-over';
    return fc;
  };

  const guardSprites = {} as Record<EnemySpritePose, HTMLCanvasElement>;
  const enforcerSprites = {} as Record<EnemySpritePose, HTMLCanvasElement>;
  const zombieSprites = {} as Record<EnemySpritePose, HTMLCanvasElement>;
  const bossSprites = {} as Record<EnemySpritePose, HTMLCanvasElement>;
  const guardFlash = {} as Record<EnemySpritePose, HTMLCanvasElement>;
  const enforcerFlash = {} as Record<EnemySpritePose, HTMLCanvasElement>;
  const zombieFlash = {} as Record<EnemySpritePose, HTMLCanvasElement>;
  const bossFlash = {} as Record<EnemySpritePose, HTMLCanvasElement>;
  for (const pose of poses) {
    guardSprites[pose] = drawSmoothSoldierSprite('guard', pose);
    enforcerSprites[pose] = drawSmoothSoldierSprite('enforcer', pose);
    zombieSprites[pose] = drawSmoothZombieSprite(pose);
    bossSprites[pose] = drawSmoothBossSprite(pose);
    guardFlash[pose] = createFlashVariant(guardSprites[pose]);
    enforcerFlash[pose] = createFlashVariant(enforcerSprites[pose]);
    zombieFlash[pose] = createFlashVariant(zombieSprites[pose]);
    bossFlash[pose] = createFlashVariant(bossSprites[pose]);
  }

  const weapons = createFreedoomWeaponSprites();
  const rocketAssets = createFreedoomRocketAssets();

  const enemiesMap: Record<EnemyKind, Record<EnemySpritePose, HTMLCanvasElement>> = {
    guard: guardSprites,
    enforcer: enforcerSprites,
    zombie: zombieSprites,
    boss: bossSprites,
  };
  const enemyFlashMap: Record<EnemyKind, Record<EnemySpritePose, HTMLCanvasElement>> = {
    guard: guardFlash,
    enforcer: enforcerFlash,
    zombie: zombieFlash,
    boss: bossFlash,
  };

  // Lazy O(1) cache for angled enemy sprites (directions 1..7) & hit-flash variants
  const directionalCache = new Map<string, HTMLCanvasElement>();
  const getEnemySprite = (
    kind: EnemyKind,
    pose: EnemySpritePose,
    dir: EnemyDirectionIndex,
    flash: boolean
  ): HTMLCanvasElement => {
    if (dir === 0 || pose === 'dead' || pose === 'death2') {
      return flash ? enemyFlashMap[kind][pose] : enemiesMap[kind][pose];
    }
    const key = `${kind}:${pose}:${dir}:${flash ? 1 : 0}`;
    const cached = directionalCache.get(key);
    if (cached) return cached;

    const baseKey = `${kind}:${pose}:${dir}:0`;
    let baseSprite = directionalCache.get(baseKey);
    if (!baseSprite) {
      baseSprite = drawDirectionalEnemySprite(kind, pose, dir);
      directionalCache.set(baseKey, baseSprite);
    }
    if (!flash) return baseSprite;

    const flashed = createFlashVariant(baseSprite);
    directionalCache.set(key, flashed);
    return flashed;
  };

  cachedAtlas = {
    walls: {
      [TileType.Empty]: stone,
      [TileType.StoneWall]: stone,
      [TileType.BlueBunker]: bunker,
      [TileType.WoodPanel]: wood,
      [TileType.BannerStone]: banner,
      [TileType.Door]: door,
      [TileType.ExitSwitch]: exitOff,
      [TileType.SecretWall]: stone,
    },
    doorJamb,
    exitActive: exitOn,
    enemies: enemiesMap,
    enemyFlash: enemyFlashMap,
    getEnemySprite,
    weapons,
    pickups: {
      medkit: createPickupSprite('medkit'),
      ammo: createPickupSprite('ammo'),
      treasure: createPickupSprite('treasure'),
    },
    wallDecals: {
      zombie_blood: [0, 1, 2, 3].map((v) =>
        createBloodSplatterDecal('zombie_blood', v)
      ),
      bite_blood: [0, 1, 2, 3].map((v) =>
        createBloodSplatterDecal('bite_blood', v)
      ),
    },
    rocketMissile: rocketAssets.missile,
    rocketExplosion: rocketAssets.explosion,
  };

  return cachedAtlas;
}

/**
 * Computes which of the 8 viewing positions (every 45°) an enemy shows to the camera:
 * 0 = Front (0°), 1 = Front-Right (45°), 2 = Right Profile (90°), 3 = Back-Right (135°),
 * 4 = Back (180°), 5 = Back-Left (225°), 6 = Left Profile (270°), 7 = Front-Left (315°).
 */
export function selectEnemyDirection(
  enemyX: number,
  enemyY: number,
  enemyAngle: number,
  camX: number,
  camY: number
): EnemyDirectionIndex {
  const angleToCam = Math.atan2(camY - enemyY, camX - enemyX);
  let rel = (angleToCam - enemyAngle) % (Math.PI * 2);
  if (rel < 0) rel += Math.PI * 2;
  return (Math.floor((rel + Math.PI / 8) / (Math.PI / 4)) % 8) as EnemyDirectionIndex;
}

export function selectEnemyPose(
  state: string,
  stateTimer: number,
  animTime: number,
  fastWalk = false
): EnemySpritePose {
  switch (state) {
    case 'idle':
      return 'idle';
    case 'chase':
      return Math.floor(animTime * (fastWalk ? 8.6 : 5.2)) % 2 === 0 ? 'walk1' : 'walk2';
    case 'windup':
      return 'windup';
    case 'attack':
      return 'fire';
    case 'hurt':
      return 'hurt';
    case 'dying':
      return stateTimer > 0.22 ? 'death1' : 'death2';
    case 'dead':
      return 'dead';
    default:
      return 'idle';
  }
}

export function selectWeaponFrame(
  phase: string,
  timer: number,
  duration: number
): WeaponSpriteFrame {
  if (phase === 'firing' && duration > 0) {
    const progress = 1 - Math.max(0, timer) / duration;
    if (progress < 0.28) return 'fire1';
    if (progress < 0.6) return 'fire2';
    return 'fire3';
  }
  if (phase === 'reloading' && duration > 0) {
    const progress = 1 - Math.max(0, timer) / duration;
    if (progress < 0.25) return 'reload1';
    if (progress < 0.52) return 'reload2';
    if (progress < 0.78) return 'reload3';
    return 'reload4';
  }
  return 'idle';
}
