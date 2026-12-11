import { TileType, WallDecalKind } from './types';

export interface RgbaTexture {
  size: number;
  mask: number; // size - 1 (power of two)
  shift: number; // log2(size)
  /** Packed RGBA bytes (length = size * size * 4) for fast lookup */
  data: Uint8ClampedArray;
  /** Backing Canvas element for direct Three.js CanvasTexture upload */
  canvas: HTMLCanvasElement;
}

export interface HdTextureSet {
  walls: Record<TileType, RgbaTexture>;
  doorJamb: RgbaTexture;
  exitActive: RgbaTexture;
  stepRiser: RgbaTexture;
  bridgeDeck: RgbaTexture;
  floors: {
    stone: RgbaTexture;
    bunker: RgbaTexture;
  };
  ceilings: {
    stone: RgbaTexture;
    bunker: RgbaTexture;
  };
  decals: Record<WallDecalKind, RgbaTexture[]>;
}

const WALL_SIZE = 256;
const FLOOR_SIZE = 128;

// Fast deterministic integer hash (no slow Math.sin loops -> instant startup!)
function hash2(x: number, y: number): number {
  let h = Math.imul(Math.floor(x) | 0, 374761393) + Math.imul(Math.floor(y) | 0, 668265263);
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Precomputed 64x64 tileable organic noise table (eliminates millions of sin calls on startup)
const NOISE_SIZE = 64;
const NOISE_MASK = NOISE_SIZE - 1;
const NOISE_TABLE = new Float32Array(NOISE_SIZE * NOISE_SIZE);
(() => {
  const coarse = new Float32Array(16 * 16);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      coarse[y * 16 + x] = hash2(x + 17, y + 31);
    }
  }
  const sampleCoarse = (u: number, v: number, freq: number) => {
    const gx = u * freq;
    const gy = v * freq;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = gx - x0;
    const fy = gy - y0;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const ix0 = ((x0 % freq) + freq) % freq;
    const iy0 = ((y0 % freq) + freq) % freq;
    const ix1 = (ix0 + 1) % freq;
    const iy1 = (iy0 + 1) % freq;
    const a = coarse[(iy0 & 15) * 16 + (ix0 & 15)];
    const b = coarse[(iy0 & 15) * 16 + (ix1 & 15)];
    const c = coarse[(iy1 & 15) * 16 + (ix0 & 15)];
    const d = coarse[(iy1 & 15) * 16 + (ix1 & 15)];
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  for (let y = 0; y < NOISE_SIZE; y++) {
    const v = y / NOISE_SIZE;
    for (let x = 0; x < NOISE_SIZE; x++) {
      const u = x / NOISE_SIZE;
      NOISE_TABLE[y * NOISE_SIZE + x] =
        sampleCoarse(u, v, 8) * 0.62 + sampleCoarse(u, v, 16) * 0.38;
    }
  }
})();

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return [c, ctx];
}

function canvasToRgba(c: HTMLCanvasElement): RgbaTexture {
  const size = c.width;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, size, size);
  const shift = Math.round(Math.log2(size));
  return {
    size,
    mask: size - 1,
    shift,
    data: img.data,
    canvas: c,
  };
}

function applyProceduralGrain(
  ctx: CanvasRenderingContext2D,
  size: number,
  strength: number,
  bottomGrime = 0.24,
  topShadow = 0.12
): void {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  const shiftToNoise = size >= 256 ? 2 : 1;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const grime =
      v > 0.76 ? ((v - 0.76) / 0.24) * ((v - 0.76) / 0.24) * bottomGrime : 0;
    const ceilingShade =
      v < 0.12 ? ((0.12 - v) / 0.12) * ((0.12 - v) / 0.12) * topShadow : 0;
    const mult = 1 - grime - ceilingShade;
    const ny = (y >> shiftToNoise) & NOISE_MASK;
    const nRow = ny * NOISE_SIZE;
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const nx = (x >> shiftToNoise) & NOISE_MASK;
      const n = (NOISE_TABLE[nRow + nx] - 0.5) * strength;
      const fine = (hash2(x, y) - 0.5) * (strength * 0.42);
      const delta = n + fine;
      const r = (d[idx] + delta) * mult;
      const g = (d[idx + 1] + delta) * mult;
      const b = (d[idx + 2] + delta) * mult;
      d[idx] = r < 0 ? 0 : r > 255 ? 255 : r;
      d[idx + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      d[idx + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/* =========================================================================
   256x256 HD WALL TEXTURES
   ========================================================================= */

function buildHdStoneWall(): HTMLCanvasElement {
  const S = WALL_SIZE;
  const [c, ctx] = makeCanvas(S);

  ctx.fillStyle = '#242931';
  ctx.fillRect(0, 0, S, S);

  const rowHeights = [62, 64, 64, 66];
  let curY = 0;

  rowHeights.forEach((rh, rowIdx) => {
    const offset = rowIdx % 2 === 0 ? 0 : 64;
    for (let col = -1; col < 3; col++) {
      const bx = col * 128 + offset;
      const bw = 122;
      const bh = rh - 6;
      const x = bx + 3;
      const y = curY + 3;

      const tone = 88 + Math.floor(hash2(col + 13, rowIdx + 5) * 24);
      const warm = Math.floor((hash2(col + 31, rowIdx + 17) - 0.5) * 10);

      const bg = ctx.createLinearGradient(x, y, x, y + bh);
      bg.addColorStop(0, `rgb(${tone + 14 + warm},${tone + 15},${tone + 18 - warm})`);
      bg.addColorStop(0.5, `rgb(${tone + warm},${tone + 2},${tone + 6 - warm})`);
      bg.addColorStop(1, `rgb(${tone - 16 + warm},${tone - 14},${tone - 10 - warm})`);
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, bw, bh);

      ctx.fillStyle = 'rgba(225, 232, 242, 0.25)';
      ctx.fillRect(x, y, bw, 4);
      ctx.fillStyle = 'rgba(215, 224, 236, 0.15)';
      ctx.fillRect(x, y, 4, bh);

      ctx.fillStyle = 'rgba(12, 16, 22, 0.42)';
      ctx.fillRect(x, y + bh - 5, bw, 5);
      ctx.fillStyle = 'rgba(12, 16, 22, 0.30)';
      ctx.fillRect(x + bw - 5, y, 5, bh);

      if (hash2(col + 7, rowIdx + 23) > 0.45) {
        ctx.strokeStyle = 'rgba(18, 22, 28, 0.32)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        const fx = x + 18 + hash2(col, rowIdx) * 70;
        ctx.moveTo(fx, y + 6);
        ctx.lineTo(fx + 10, y + bh * 0.45);
        ctx.lineTo(fx + 4, y + bh - 8);
        ctx.stroke();
      }
    }
    curY += rh;
  });

  applyProceduralGrain(ctx, S, 22, 0.24, 0.12);
  return c;
}

function buildHdBlueBunker(): HTMLCanvasElement {
  const S = WALL_SIZE;
  const [c, ctx] = makeCanvas(S);

  ctx.fillStyle = '#141e2b';
  ctx.fillRect(0, 0, S, S);

  const plates = [
    [6, 6, 116, 114],
    [134, 6, 116, 114],
    [6, 136, 116, 114],
    [134, 136, 116, 114],
  ];

  for (const [x, y, w, h] of plates) {
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#416288');
    g.addColorStop(0.45, '#304c6d');
    g.addColorStop(0.65, '#38577a');
    g.addColorStop(1, '#20354f');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);

    for (let sy = y + 3; sy < y + h - 3; sy += 4) {
      const a = 0.03 + hash2(x, sy) * 0.05;
      ctx.fillStyle =
        sy % 8 === 0 ? `rgba(185,215,245,${a.toFixed(3)})` : `rgba(8,14,22,${a.toFixed(3)})`;
      ctx.fillRect(x + 4, sy, w - 8, 1);
    }

    ctx.fillStyle = 'rgba(155, 200, 240, 0.36)';
    ctx.fillRect(x, y, w, 4);
    ctx.fillRect(x, y, 4, h);
    ctx.fillStyle = 'rgba(8, 14, 22, 0.56)';
    ctx.fillRect(x, y + h - 4, w, 4);
    ctx.fillRect(x + w - 4, y, 4, h);

    const rivets = [
      [x + 14, y + 14],
      [x + w - 14, y + 14],
      [x + 14, y + h - 14],
      [x + w - 14, y + h - 14],
    ];
    for (const [rx, ry] of rivets) {
      ctx.beginPath();
      ctx.arc(rx + 1.5, ry + 2, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(6, 10, 16, 0.65)';
      ctx.fill();

      const rg = ctx.createRadialGradient(rx - 1.8, ry - 1.8, 0.8, rx, ry, 5.5);
      rg.addColorStop(0, '#d0e4f8');
      rg.addColorStop(0.55, '#5d81a8');
      rg.addColorStop(1, '#1a2838');
      ctx.beginPath();
      ctx.arc(rx, ry, 5, 0, Math.PI * 2);
      ctx.fillStyle = rg;
      ctx.fill();
    }
  }

  const beam = ctx.createLinearGradient(0, 120, 0, 136);
  beam.addColorStop(0, '#6288b2');
  beam.addColorStop(0.25, '#2b425c');
  beam.addColorStop(0.75, '#19293b');
  beam.addColorStop(1, '#0d1621');
  ctx.fillStyle = beam;
  ctx.fillRect(0, 120, S, 16);

  applyProceduralGrain(ctx, S, 12, 0.18, 0.12);
  return c;
}

function buildHdWoodPanel(): HTMLCanvasElement {
  const S = WALL_SIZE;
  const [c, ctx] = makeCanvas(S);

  const img = ctx.createImageData(S, S);
  const d = img.data;
  for (let y = 0; y < S; y++) {
    const ny = (y >> 2) & NOISE_MASK;
    const nRow = ny * NOISE_SIZE;
    for (let x = 0; x < S; x++) {
      const nx = (x >> 2) & NOISE_MASK;
      const grain = Math.sin(x * 0.22 + NOISE_TABLE[nRow + nx] * 9) * 0.6;
      const plankEdge = (x & 63) < 2 ? -22 : 0;
      const idx = (y * S + x) * 4;
      d[idx] = Math.max(0, Math.min(255, 102 + grain * 18 + plankEdge));
      d[idx + 1] = Math.max(0, Math.min(255, 66 + grain * 13 + plankEdge * 0.7));
      d[idx + 2] = Math.max(0, Math.min(255, 38 + grain * 8 + plankEdge * 0.5));
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const drawCarvedPanel = (x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = 'rgba(28, 15, 7, 0.65)';
    ctx.fillRect(x, y, w, h);

    const inner = ctx.createLinearGradient(x + 8, y + 8, x + w - 8, y + h - 8);
    inner.addColorStop(0, '#8d5b37');
    inner.addColorStop(0.5, '#714628');
    inner.addColorStop(1, '#523018');
    ctx.fillStyle = inner;
    ctx.fillRect(x + 8, y + 8, w - 16, h - 16);

    ctx.fillStyle = 'rgba(222, 174, 124, 0.34)';
    ctx.fillRect(x + 8, y + 8, w - 16, 4);
    ctx.fillRect(x + 8, y + 8, 4, h - 16);
    ctx.fillStyle = 'rgba(22, 12, 5, 0.5)';
    ctx.fillRect(x + 8, y + h - 12, w - 16, 4);
    ctx.fillRect(x + w - 12, y + 8, 4, h - 16);
  };

  drawCarvedPanel(18, 20, 100, 92);
  drawCarvedPanel(138, 20, 100, 92);
  drawCarvedPanel(18, 144, 220, 86);

  const rail = ctx.createLinearGradient(0, 118, 0, 134);
  rail.addColorStop(0, '#b0784e');
  rail.addColorStop(0.35, '#6b4122');
  rail.addColorStop(1, '#2b1609');
  ctx.fillStyle = rail;
  ctx.fillRect(0, 118, S, 16);

  ctx.fillStyle = 'rgba(24, 13, 6, 0.65)';
  ctx.fillRect(0, 238, S, 18);

  applyProceduralGrain(ctx, S, 9, 0.18, 0.12);
  return c;
}

function buildHdBannerStone(baseStone: HTMLCanvasElement): HTMLCanvasElement {
  const S = WALL_SIZE;
  const [c, ctx] = makeCanvas(S);
  ctx.drawImage(baseStone, 0, 0);

  ctx.fillStyle = 'rgba(8, 10, 14, 0.5)';
  ctx.beginPath();
  ctx.moveTo(68, 36);
  ctx.lineTo(198, 36);
  ctx.lineTo(198, 212);
  ctx.lineTo(133, 246);
  ctx.lineTo(68, 212);
  ctx.closePath();
  ctx.fill();

  const rodG = ctx.createLinearGradient(0, 20, 0, 34);
  rodG.addColorStop(0, '#9ca3af');
  rodG.addColorStop(0.5, '#374151');
  rodG.addColorStop(1, '#111827');
  ctx.fillStyle = rodG;
  ctx.fillRect(46, 22, 164, 12);

  for (const fx of [42, 214]) {
    const fg = ctx.createRadialGradient(fx - 2, 25, 2, fx, 28, 11);
    fg.addColorStop(0, '#fde68a');
    fg.addColorStop(0.55, '#d97706');
    fg.addColorStop(1, '#78350f');
    ctx.beginPath();
    ctx.arc(fx, 28, 10, 0, Math.PI * 2);
    ctx.fillStyle = fg;
    ctx.fill();
  }

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(62, 34);
  ctx.lineTo(194, 34);
  ctx.lineTo(194, 204);
  ctx.lineTo(128, 240);
  ctx.lineTo(62, 204);
  ctx.closePath();
  ctx.clip();

  const clothG = ctx.createLinearGradient(62, 0, 194, 0);
  clothG.addColorStop(0, '#691515');
  clothG.addColorStop(0.18, '#9b1c1c');
  clothG.addColorStop(0.36, '#7f1616');
  clothG.addColorStop(0.52, '#b32424');
  clothG.addColorStop(0.72, '#7d1616');
  clothG.addColorStop(0.88, '#991b1b');
  clothG.addColorStop(1, '#5e1111');
  ctx.fillStyle = clothG;
  ctx.fillRect(62, 34, 132, 210);

  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(68, 34);
  ctx.lineTo(68, 200);
  ctx.lineTo(128, 232);
  ctx.lineTo(188, 200);
  ctx.lineTo(188, 34);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(96, 72);
  ctx.lineTo(160, 72);
  ctx.lineTo(160, 126);
  ctx.quadraticCurveTo(160, 154, 128, 168);
  ctx.quadraticCurveTo(96, 154, 96, 126);
  ctx.closePath();
  ctx.fillStyle = '#18181b';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#f59e0b';
  ctx.stroke();

  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(123, 84, 10, 68);
  ctx.fillRect(106, 108, 44, 10);
  ctx.restore();

  return c;
}

function buildHdDoor(): HTMLCanvasElement {
  const S = WALL_SIZE;
  const [c, ctx] = makeCanvas(S);

  ctx.fillStyle = '#252b34';
  ctx.fillRect(0, 0, S, S);

  const frameG = ctx.createLinearGradient(0, 0, S, S);
  frameG.addColorStop(0, '#627185');
  frameG.addColorStop(0.5, '#475464');
  frameG.addColorStop(1, '#2b333e');
  ctx.fillStyle = frameG;
  ctx.fillRect(8, 8, S - 16, S - 16);

  ctx.fillStyle = 'rgba(200, 218, 240, 0.34)';
  ctx.fillRect(8, 8, S - 16, 6);
  ctx.fillRect(8, 8, 6, S - 16);
  ctx.fillStyle = 'rgba(10, 14, 20, 0.55)';
  ctx.fillRect(8, S - 14, S - 16, 6);
  ctx.fillRect(S - 14, 8, 6, S - 16);

  const drawArmorBay = (y: number) => {
    ctx.fillStyle = '#1d232b';
    ctx.fillRect(28, y, 200, 82);

    const bg = ctx.createLinearGradient(34, y + 6, 222, y + 76);
    bg.addColorStop(0, '#637388');
    bg.addColorStop(0.5, '#4c596b');
    bg.addColorStop(1, '#36404e');
    ctx.fillStyle = bg;
    ctx.fillRect(34, y + 6, 188, 70);

    ctx.fillStyle = 'rgba(200, 220, 240, 0.32)';
    ctx.fillRect(34, y + 6, 188, 4);
    ctx.fillStyle = 'rgba(10, 14, 20, 0.45)';
    ctx.fillRect(34, y + 72, 188, 4);
  };

  drawArmorBay(26);
  drawArmorBay(148);

  ctx.fillStyle = '#181e26';
  ctx.fillRect(20, 112, 216, 32);
  for (let hx = 30; hx < 186; hx += 30) {
    const hg = ctx.createLinearGradient(hx, 118, hx, 138);
    hg.addColorStop(0, '#fbbf24');
    hg.addColorStop(1, '#b45309');
    ctx.fillStyle = hg;
    ctx.fillRect(hx, 118, 18, 20);
  }

  ctx.fillStyle = '#0f141a';
  ctx.fillRect(190, 92, 26, 72);
  const handleG = ctx.createLinearGradient(194, 0, 212, 0);
  handleG.addColorStop(0, '#64748b');
  handleG.addColorStop(0.45, '#e2e8f0');
  handleG.addColorStop(1, '#475569');
  ctx.fillStyle = handleG;
  ctx.fillRect(194, 96, 18, 64);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(199, 108, 8, 40);

  for (let by = 24; by < 240; by += 36) {
    for (const bx of [16, 240]) {
      ctx.beginPath();
      ctx.arc(bx, by, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = '#94a3b8';
      ctx.fill();
    }
  }

  applyProceduralGrain(ctx, S, 10, 0.16, 0.1);
  return c;
}

function buildHdDoorJamb(): HTMLCanvasElement {
  const S = WALL_SIZE;
  const [c, ctx] = makeCanvas(S);

  ctx.fillStyle = '#2a313b';
  ctx.fillRect(0, 0, S, S);

  for (let y = 0; y < S; y += 24) {
    ctx.fillStyle = '#475466';
    ctx.fillRect(0, y, S, 4);
    ctx.fillStyle = '#181d24';
    ctx.fillRect(0, y + 20, S, 4);
  }

  const slotG = ctx.createLinearGradient(96, 0, 160, 0);
  slotG.addColorStop(0, '#1e2630');
  slotG.addColorStop(0.25, '#070a0e');
  slotG.addColorStop(0.75, '#070a0e');
  slotG.addColorStop(1, '#1e2630');
  ctx.fillStyle = slotG;
  ctx.fillRect(96, 0, 64, S);

  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(92, 0, 5, S);
  ctx.fillRect(159, 0, 5, S);

  applyProceduralGrain(ctx, S, 10, 0.18, 0.1);
  return c;
}

function buildHdExitSwitch(active: boolean): HTMLCanvasElement {
  const S = WALL_SIZE;
  const [c, ctx] = makeCanvas(S);

  const bg = ctx.createLinearGradient(0, 0, S, S);
  bg.addColorStop(0, '#586679');
  bg.addColorStop(0.5, '#414c5b');
  bg.addColorStop(1, '#28303b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);

  ctx.strokeStyle = '#1b212a';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, S - 8, S - 8);

  ctx.fillStyle = '#10141b';
  ctx.fillRect(36, 22, 184, 54);
  const signG = ctx.createLinearGradient(42, 28, 42, 70);
  signG.addColorStop(0, active ? '#15803d' : '#991b1b');
  signG.addColorStop(1, active ? '#14532d' : '#7f1d1d');
  ctx.fillStyle = signG;
  ctx.fillRect(42, 28, 172, 42);

  ctx.font = '800 32px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = active ? '#86efac' : '#fecaca';
  ctx.fillText('EXIT', 128, 50);

  ctx.fillStyle = '#191f28';
  ctx.fillRect(60, 96, 136, 126);
  ctx.fillStyle = '#2d3745';
  ctx.fillRect(68, 104, 120, 110);
  ctx.fillStyle = '#0c1016';
  ctx.fillRect(102, 120, 52, 78);

  if (active) {
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(116, 122, 24, 38);
    const lg = ctx.createLinearGradient(96, 112, 96, 134);
    lg.addColorStop(0, '#86efac');
    lg.addColorStop(1, '#16a34a');
    ctx.fillStyle = lg;
    ctx.fillRect(94, 112, 68, 22);
  } else {
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(116, 152, 24, 38);
    const lg = ctx.createLinearGradient(96, 174, 96, 196);
    lg.addColorStop(0, '#fde68a');
    lg.addColorStop(1, '#d97706');
    ctx.fillStyle = lg;
    ctx.fillRect(94, 174, 68, 22);
  }

  for (const lx of [34, 222]) {
    const glow = ctx.createRadialGradient(lx, 152, 2, lx, 152, 22);
    glow.addColorStop(0, active ? 'rgba(74,222,128,0.95)' : 'rgba(248,113,113,0.95)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(lx, 152, 22, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = active ? '#4ade80' : '#ef4444';
    ctx.fillRect(lx - 7, 138, 14, 28);
  }

  applyProceduralGrain(ctx, S, 8, 0.14, 0.1);
  return c;
}

function buildHdStepRiser(): HTMLCanvasElement {
  const S = FLOOR_SIZE;
  const [c, ctx] = makeCanvas(S);

  // Heavy chiseled stair riser with amber safety trim lip along top nosing
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#5a6370');
  g.addColorStop(0.18, '#464e5a');
  g.addColorStop(0.85, '#333a44');
  g.addColorStop(1, '#1d2229');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);

  // Top metallic edge bevel + subtle safety chevrons so stairs read instantly in 3D
  ctx.fillStyle = '#d97706';
  ctx.fillRect(0, 0, S, 10);
  ctx.fillStyle = '#1e242c';
  for (let x = 0; x < S; x += 24) {
    ctx.fillRect(x + 12, 0, 10, 10);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(0, 10, S, 3);

  // Vertical masonry joints
  ctx.fillStyle = 'rgba(12,15,20,0.45)';
  ctx.fillRect(0, 10, 3, S);
  ctx.fillRect(63, 10, 3, S);

  applyProceduralGrain(ctx, S, 14, 0.18, 0);
  return c;
}

function buildHdBridgeDeck(): HTMLCanvasElement {
  const S = FLOOR_SIZE;
  const [c, ctx] = makeCanvas(S);

  // Heavy industrial catwalk steel grating with golden edge trim
  ctx.fillStyle = '#1b2532';
  ctx.fillRect(0, 0, S, S);

  const g = ctx.createLinearGradient(0, 0, S, S);
  g.addColorStop(0, '#3e4e63');
  g.addColorStop(1, '#263344');
  ctx.fillStyle = g;
  ctx.fillRect(4, 4, S - 8, S - 8);

  // Crosshatch steel catwalk ribs
  ctx.strokeStyle = 'rgba(170, 200, 232, 0.22)';
  ctx.lineWidth = 2;
  for (let i = -S; i < S * 2; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + S, S);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i + S, 0);
    ctx.lineTo(i, S);
    ctx.stroke();
  }

  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, S - 4, S - 4);

  applyProceduralGrain(ctx, S, 10, 0, 0);
  return c;
}

/* =========================================================================
   128x128 HD FLOOR & CEILING TEXTURES
   ========================================================================= */

function buildHdStoneFloor(): HTMLCanvasElement {
  const S = FLOOR_SIZE;
  const [c, ctx] = makeCanvas(S);

  ctx.fillStyle = '#24211d';
  ctx.fillRect(0, 0, S, S);

  const tiles = [
    [2, 2, 60, 60],
    [66, 2, 60, 60],
    [2, 66, 60, 60],
    [66, 66, 60, 60],
  ];
  tiles.forEach(([x, y, w, h], idx) => {
    const base = 76 + Math.floor(hash2(idx + 3, 19) * 16);
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, `rgb(${base + 12},${base + 8},${base + 2})`);
    g.addColorStop(1, `rgb(${base - 8},${base - 10},${base - 12})`);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);

    ctx.fillStyle = 'rgba(225, 215, 200, 0.14)';
    ctx.fillRect(x, y, w, 2);
    ctx.fillRect(x, y, 2, h);
    ctx.fillStyle = 'rgba(10, 9, 8, 0.28)';
    ctx.fillRect(x, y + h - 2, w, 2);
    ctx.fillRect(x + w - 2, y, 2, h);
  });

  applyProceduralGrain(ctx, S, 18, 0, 0);
  return c;
}

function buildHdStoneCeiling(): HTMLCanvasElement {
  const S = FLOOR_SIZE;
  const [c, ctx] = makeCanvas(S);

  ctx.fillStyle = '#1e2229';
  ctx.fillRect(0, 0, S, S);

  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 72);
  g.addColorStop(0, '#414854');
  g.addColorStop(0.75, '#2f3540');
  g.addColorStop(1, '#1b1f27');
  ctx.fillStyle = g;
  ctx.fillRect(10, 10, S - 20, S - 20);

  ctx.strokeStyle = '#12151b';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, S - 8, S - 8);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(11, 11, S - 22, S - 22);

  applyProceduralGrain(ctx, S, 14, 0, 0);
  return c;
}

function buildHdBunkerFloor(): HTMLCanvasElement {
  const S = FLOOR_SIZE;
  const [c, ctx] = makeCanvas(S);

  ctx.fillStyle = '#161e2a';
  ctx.fillRect(0, 0, S, S);

  const g = ctx.createLinearGradient(0, 0, S, S);
  g.addColorStop(0, '#3a4c63');
  g.addColorStop(0.5, '#2e3d52');
  g.addColorStop(1, '#222e3f');
  ctx.fillStyle = g;
  ctx.fillRect(3, 3, S - 6, S - 6);

  ctx.fillStyle = 'rgba(185, 214, 244, 0.13)';
  for (let y = 10; y < S - 8; y += 16) {
    for (let x = 10; x < S - 8; x += 16) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(((x + y) / 16) % 2 === 0 ? 0.75 : -0.75);
      ctx.fillRect(-4, -1.2, 8, 2.4);
      ctx.restore();
    }
  }

  ctx.strokeStyle = 'rgba(10, 15, 22, 0.65)';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, S - 4, S - 4);
  ctx.strokeStyle = 'rgba(148, 185, 222, 0.2)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(5, 5, S - 10, S - 10);

  applyProceduralGrain(ctx, S, 11, 0, 0);
  return c;
}

function buildHdBunkerCeiling(): HTMLCanvasElement {
  const S = FLOOR_SIZE;
  const [c, ctx] = makeCanvas(S);

  ctx.fillStyle = '#151e2c';
  ctx.fillRect(0, 0, S, S);

  for (let y = 8; y < S - 8; y += 16) {
    ctx.fillStyle = '#293a51';
    ctx.fillRect(8, y, S - 16, 11);
    ctx.fillStyle = 'rgba(165, 204, 242, 0.16)';
    ctx.fillRect(8, y, S - 16, 2);
  }

  ctx.strokeStyle = '#0c121b';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, S - 8, S - 8);

  applyProceduralGrain(ctx, S, 9, 0, 0);
  return c;
}

let cachedHdSet: HdTextureSet | null = null;

export function getHdTextureSet(
  wallDecalCanvases: Record<WallDecalKind, HTMLCanvasElement[]>
): HdTextureSet {
  if (cachedHdSet) return cachedHdSet;

  const stoneCanvas = buildHdStoneWall();
  const stone = canvasToRgba(stoneCanvas);
  const bunker = canvasToRgba(buildHdBlueBunker());
  const wood = canvasToRgba(buildHdWoodPanel());
  const banner = canvasToRgba(buildHdBannerStone(stoneCanvas));
  const door = canvasToRgba(buildHdDoor());
  const exitOff = canvasToRgba(buildHdExitSwitch(false));
  const exitOn = canvasToRgba(buildHdExitSwitch(true));
  const doorJamb = canvasToRgba(buildHdDoorJamb());
  const stepRiser = canvasToRgba(buildHdStepRiser());
  const bridgeDeck = canvasToRgba(buildHdBridgeDeck());

  const extractDecals = (arr: HTMLCanvasElement[]): RgbaTexture[] =>
    arr.map((c) => {
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      const img = ctx.getImageData(0, 0, c.width, c.height);
      return {
        size: c.width,
        mask: c.width - 1,
        shift: Math.round(Math.log2(c.width)),
        data: img.data,
        canvas: c,
      };
    });

  cachedHdSet = {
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
    stepRiser,
    bridgeDeck,
    floors: {
      stone: canvasToRgba(buildHdStoneFloor()),
      bunker: canvasToRgba(buildHdBunkerFloor()),
    },
    ceilings: {
      stone: canvasToRgba(buildHdStoneCeiling()),
      bunker: canvasToRgba(buildHdBunkerCeiling()),
    },
    decals: {
      zombie_blood: extractDecals(wallDecalCanvases.zombie_blood),
      bite_blood: extractDecals(wallDecalCanvases.bite_blood),
    },
  };

  return cachedHdSet;
}
