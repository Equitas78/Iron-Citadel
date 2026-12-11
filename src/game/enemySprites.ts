import type { EnemySpritePose } from './sprites';
import { EnemyKind } from './types';

function makeSmoothCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return [c, ctx];
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawRadialBloom(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  coreColor = '#ffffff',
  midColor = '#fef08a',
  outerColor = '#ea580c'
): void {
  ctx.save();
  const g = ctx.createRadialGradient(cx, cy, r * 0.05, cx, cy, r * 1.35);
  g.addColorStop(0, coreColor);
  g.addColorStop(0.32, midColor);
  g.addColorStop(0.68, outerColor);
  g.addColorStop(1, 'rgba(234, 88, 12, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.35, 0, Math.PI * 2);
  ctx.fill();

  // Sharp muzzle spikes
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    const len = i % 2 === 0 ? r * 1.15 : r * 0.32;
    const x = cx + Math.cos(a) * len;
    const y = cy + Math.sin(a) * len;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = midColor;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.34, 0, Math.PI * 2);
  ctx.fillStyle = coreColor;
  ctx.fill();
  ctx.restore();
}

function drawGroundShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number
): void {
  const g = ctx.createRadialGradient(cx, cy, rx * 0.1, cx, cy, rx);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  g.addColorStop(0.7, 'rgba(0, 0, 0, 0.28)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

interface SmoothSoldierPalette {
  coatDark: string;
  coatMid: string;
  coatLight: string;
  trouserDark: string;
  trouserLight: string;
  helmetDark: string;
  helmetMid: string;
  helmetLight: string;
  trim: string;
  skinDark: string;
  skinMid: string;
  skinLight: string;
  belt: string;
  buckle: string;
}

const GUARD_PAL: SmoothSoldierPalette = {
  coatDark: '#3f3d28',
  coatMid: '#6b6542',
  coatLight: '#968f61',
  trouserDark: '#2f2d1e',
  trouserLight: '#565238',
  helmetDark: '#1f2820',
  helmetMid: '#3d4c3e',
  helmetLight: '#738974',
  trim: '#c26a19',
  skinDark: '#a66e4d',
  skinMid: '#d9a47e',
  skinLight: '#f1c9aa',
  belt: '#342012',
  buckle: '#e5b84b',
};

const ENFORCER_PAL: SmoothSoldierPalette = {
  coatDark: '#131c2e',
  coatMid: '#243656',
  coatLight: '#405d8c',
  trouserDark: '#0f1624',
  trouserLight: '#21304a',
  helmetDark: '#0e1422',
  helmetMid: '#1f2e4a',
  helmetLight: '#4b6899',
  trim: '#dc2626',
  skinDark: '#9e6849',
  skinMid: '#d49d78',
  skinLight: '#ecc2a3',
  belt: '#13151a',
  buckle: '#f59e0b',
};

export function drawSmoothSoldierSprite(
  kind: 'guard' | 'enforcer',
  pose: EnemySpritePose
): HTMLCanvasElement {
  const [c, ctx] = makeSmoothCanvas(192, 192);
  const pal = kind === 'enforcer' ? ENFORCER_PAL : GUARD_PAL;
  const isHeavy = kind === 'enforcer';

  // Ground shadow
  if (pose === 'dead') {
    drawGroundShadow(ctx, 96, 174, 72, 14);
  } else {
    drawGroundShadow(ctx, 96, 178, isHeavy ? 48 : 42, 11);
  }

  // DEAD POSE: smooth fallen figure on floor
  if (pose === 'dead') {
    ctx.save();
    // Boots left
    roundRect(ctx, 26, 148, 26, 20, 6);
    ctx.fillStyle = '#121418';
    ctx.fill();
    ctx.strokeStyle = '#080a0e';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Fallen coat torso
    const cg = ctx.createLinearGradient(46, 140, 128, 172);
    cg.addColorStop(0, pal.coatLight);
    cg.addColorStop(0.55, pal.coatMid);
    cg.addColorStop(1, pal.coatDark);
    roundRect(ctx, 44, 140, 82, 30, 12);
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.strokeStyle = '#090c11';
    ctx.lineWidth = 2.8;
    ctx.stroke();

    // Belt & buckle
    ctx.fillStyle = pal.belt;
    ctx.fillRect(82, 141, 9, 28);
    ctx.fillStyle = pal.buckle;
    ctx.fillRect(83, 150, 7, 10);

    // Fallen head & helmet right
    ctx.beginPath();
    ctx.ellipse(134, 154, 15, 13, 0, 0, Math.PI * 2);
    ctx.fillStyle = pal.skinMid;
    ctx.fill();
    ctx.strokeStyle = '#090c11';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(146, 155, 14, -Math.PI * 0.55, Math.PI * 0.55);
    ctx.fillStyle = pal.helmetMid;
    ctx.fill();
    ctx.stroke();

    // Dropped weapon on floor
    roundRect(ctx, 74, 168, 38, 9, 3);
    ctx.fillStyle = '#1f2937';
    ctx.fill();
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(80, 170, 22, 2.5);
    ctx.restore();
    return c;
  }

  // DEATH2 POSE: collapsing low
  if (pose === 'death2') {
    ctx.save();
    const cg = ctx.createLinearGradient(48, 106, 144, 168);
    cg.addColorStop(0, pal.coatLight);
    cg.addColorStop(0.5, pal.coatMid);
    cg.addColorStop(1, pal.coatDark);
    roundRect(ctx, 48, 112, 92, 54, 16);
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.strokeStyle = '#090c11';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Boots splayed
    roundRect(ctx, 38, 156, 28, 18, 6);
    ctx.fillStyle = '#111418';
    ctx.fill();
    ctx.stroke();
    roundRect(ctx, 126, 154, 28, 18, 6);
    ctx.fill();
    ctx.stroke();

    // Tilted head & helmet
    ctx.beginPath();
    ctx.ellipse(116, 100, 16, 17, 0.25, 0, Math.PI * 2);
    ctx.fillStyle = pal.skinMid;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(118, 88, 20, 11, 0.2, Math.PI, 0);
    ctx.fillStyle = pal.helmetMid;
    ctx.fill();
    ctx.stroke();
    if (isHeavy) {
      ctx.fillStyle = pal.trim;
      ctx.fillRect(100, 88, 36, 5);
    }
    ctx.restore();
    return c;
  }

  const dy = pose === 'death1' ? 28 : pose === 'hurt' ? 6 : 0;
  const tiltX = pose === 'death1' ? -8 : pose === 'hurt' ? 6 : 0;
  const wShift = pose === 'walk1' ? -7 : pose === 'walk2' ? 7 : 0;
  const legSpread = pose === 'windup' || pose === 'fire' ? 10 : 4;

  // --- LEGS & POLISHED COMBAT BOOTS ---
  const drawLeg = (lx: number, ly: number, len: number) => {
    const tg = ctx.createLinearGradient(lx, ly, lx + 26, ly);
    tg.addColorStop(0, pal.trouserDark);
    tg.addColorStop(0.42, pal.trouserLight);
    tg.addColorStop(1, pal.trouserDark);
    roundRect(ctx, lx, ly, 26, len * 0.65, 8);
    ctx.fillStyle = tg;
    ctx.fill();
    ctx.strokeStyle = '#090c11';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Polished leather jackboot
    const bg = ctx.createLinearGradient(lx, ly + len * 0.56, lx + 28, ly + len);
    bg.addColorStop(0, '#101318');
    bg.addColorStop(0.38, '#363e4a');
    bg.addColorStop(0.75, '#14181f');
    bg.addColorStop(1, '#080a0e');
    roundRect(ctx, lx - 1, ly + len * 0.56, 28, len * 0.48, 7);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 2.6;
    ctx.stroke();
    // Specular boot toe shine
    ctx.fillStyle = 'rgba(203, 213, 225, 0.25)';
    roundRect(ctx, lx + 4, ly + len * 0.64, 9, 10, 4);
    ctx.fill();
  };

  const legLen = Math.max(36, 54 - dy * 0.45);
  drawLeg(64 - legSpread + tiltX, 120 + dy + (pose === 'walk1' ? -9 : 0), legLen);
  drawLeg(102 + legSpread + tiltX, 120 + dy + (pose === 'walk2' ? -9 : 0), legLen);

  // --- TAILORED MILITARY COAT / GREATCOAT TORSO ---
  const torsoW = isHeavy ? 72 : 56;
  const torsoH = isHeavy ? 72 : 64;
  const torsoX = 96 - torsoW / 2 + tiltX;
  const torsoY = 62 + dy;

  const coatG = ctx.createLinearGradient(torsoX, torsoY, torsoX + torsoW, torsoY);
  coatG.addColorStop(0, pal.coatDark);
  coatG.addColorStop(0.28, pal.coatMid);
  coatG.addColorStop(0.5, pal.coatLight);
  coatG.addColorStop(0.75, pal.coatMid);
  coatG.addColorStop(1, pal.coatDark);

  ctx.beginPath();
  ctx.moveTo(torsoX + 6, torsoY);
  ctx.lineTo(torsoX + torsoW - 6, torsoY);
  ctx.quadraticCurveTo(torsoX + torsoW + 4, torsoY + 12, torsoX + torsoW - 2, torsoY + torsoH);
  ctx.lineTo(torsoX + 2, torsoY + torsoH);
  ctx.quadraticCurveTo(torsoX - 4, torsoY + 12, torsoX + 6, torsoY);
  ctx.closePath();
  ctx.fillStyle = coatG;
  ctx.fill();
  ctx.strokeStyle = '#090c11';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Center coat placket & brass uniform buttons
  ctx.strokeStyle = 'rgba(10, 14, 20, 0.55)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(96 + tiltX, torsoY + 8);
  ctx.lineTo(96 + tiltX, torsoY + 46);
  ctx.stroke();

  for (const by of [torsoY + 18, torsoY + 32]) {
    ctx.beginPath();
    ctx.arc(96 + tiltX, by, 3, 0, Math.PI * 2);
    ctx.fillStyle = pal.buckle;
    ctx.fill();
  }

  // Collar lapels & shoulder pauldrons
  if (isHeavy) {
    // Crimson armored shoulder pads & officer collar tabs
    for (const sx of [torsoX - 8, torsoX + torsoW - 14]) {
      roundRect(ctx, sx, torsoY - 2, 22, 18, 7);
      const pg = ctx.createLinearGradient(sx, torsoY, sx, torsoY + 16);
      pg.addColorStop(0, '#ef4444');
      pg.addColorStop(0.55, '#b91c1c');
      pg.addColorStop(1, '#7f1d1d');
      ctx.fillStyle = pg;
      ctx.fill();
      ctx.strokeStyle = '#090c11';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    // Crimson V-collar trim
    ctx.fillStyle = pal.trim;
    ctx.beginPath();
    ctx.moveTo(81 + tiltX, torsoY + 2);
    ctx.lineTo(94 + tiltX, torsoY + 20);
    ctx.lineTo(86 + tiltX, torsoY + 20);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(111 + tiltX, torsoY + 2);
    ctx.lineTo(98 + tiltX, torsoY + 20);
    ctx.lineTo(106 + tiltX, torsoY + 20);
    ctx.closePath();
    ctx.fill();
  } else {
    // Guard epaulets & chest pockets
    roundRect(ctx, torsoX + 4, torsoY + 2, 14, 6, 2);
    ctx.fillStyle = pal.trim;
    ctx.fill();
    roundRect(ctx, torsoX + torsoW - 18, torsoY + 2, 14, 6, 2);
    ctx.fill();
    // Breast pockets
    ctx.strokeStyle = 'rgba(20, 20, 12, 0.5)';
    ctx.lineWidth = 1.6;
    roundRect(ctx, torsoX + 8, torsoY + 17, 14, 13, 2);
    ctx.stroke();
    roundRect(ctx, torsoX + torsoW - 22, torsoY + 17, 14, 13, 2);
    ctx.stroke();
  }

  // Leather Sam Browne belt & polished brass buckle
  roundRect(ctx, torsoX - 1, torsoY + 44, torsoW + 2, 11, 2);
  ctx.fillStyle = pal.belt;
  ctx.fill();
  ctx.strokeStyle = '#090c11';
  ctx.lineWidth = 2;
  ctx.stroke();

  roundRect(ctx, 88 + tiltX, torsoY + 43, 16, 13, 2.5);
  ctx.fillStyle = pal.buckle;
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fef3c7';
  ctx.fillRect(91 + tiltX, torsoY + 45, 5, 4);

  // --- CONTOURED HEAD, FACE & HELMET / OFFICER CAP ---
  const headX = 96 + tiltX;
  const headY = 42 + dy;

  // Neck shadow
  ctx.fillStyle = pal.skinDark;
  ctx.fillRect(headX - 8, headY + 12, 16, 12);

  // Sculpted face oval with realistic cheek/jaw shading
  const faceG = ctx.createRadialGradient(headX - 3, headY - 2, 2, headX, headY + 2, 22);
  faceG.addColorStop(0, pal.skinLight);
  faceG.addColorStop(0.62, pal.skinMid);
  faceG.addColorStop(1, pal.skinDark);
  ctx.beginPath();
  ctx.ellipse(headX, headY + 2, 16.5, 19, 0, 0, Math.PI * 2);
  ctx.fillStyle = faceG;
  ctx.fill();
  ctx.strokeStyle = '#0c0f15';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Brow shadow under visor/helmet
  ctx.fillStyle = 'rgba(20, 12, 8, 0.28)';
  ctx.fillRect(headX - 14, headY - 6, 28, 6);

  // Eyes, brows & expression
  if (pose === 'hurt' || pose === 'death1') {
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(headX - 10, headY - 1);
    ctx.lineTo(headX - 4, headY + 2);
    ctx.moveTo(headX + 10, headY - 1);
    ctx.lineTo(headX + 4, headY + 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(headX, headY + 11, 6, 4.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#7f1d1d';
    ctx.fill();
  } else {
    // Focused stern eyes
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(headX - 10, headY - 1, 6, 3.5);
    ctx.fillRect(headX + 4, headY - 1, 6, 3.5);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(headX - 8, headY - 1, 3, 3.5);
    ctx.fillRect(headX + 5, headY - 1, 3, 3.5);
    // Furrowed brows
    ctx.strokeStyle = '#3b2416';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(headX - 11, headY - 3.5);
    ctx.lineTo(headX - 3, headY - 2);
    ctx.moveTo(headX + 11, headY - 3.5);
    ctx.lineTo(headX + 3, headY - 2);
    ctx.stroke();
    // Nose bridge & grim mouth
    ctx.fillStyle = pal.skinDark;
    ctx.fillRect(headX - 1.5, headY + 1, 3, 6);
    ctx.strokeStyle = '#6c3e26';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(headX - 6, headY + 11);
    ctx.lineTo(headX + 6, headY + 11);
    ctx.stroke();
  }

  if (isHeavy) {
    // Peaked Officer Cap with Crimson Band, Brass Crest & Glossy Visor
    const capG = ctx.createLinearGradient(headX - 24, headY - 24, headX + 24, headY - 4);
    capG.addColorStop(0, pal.helmetDark);
    capG.addColorStop(0.45, pal.helmetLight);
    capG.addColorStop(1, pal.helmetDark);
    ctx.beginPath();
    ctx.moveTo(headX - 25, headY - 18);
    ctx.quadraticCurveTo(headX, headY - 28, headX + 25, headY - 18);
    ctx.lineTo(headX + 20, headY - 5);
    ctx.lineTo(headX - 20, headY - 5);
    ctx.closePath();
    ctx.fillStyle = capG;
    ctx.fill();
    ctx.strokeStyle = '#090c11';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Crimson band & gold emblem
    ctx.fillStyle = pal.trim;
    ctx.fillRect(headX - 19, headY - 10, 38, 6);
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(headX, headY - 16, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Glossy black peak visor
    ctx.beginPath();
    ctx.ellipse(headX, headY - 4, 21, 5, 0, 0, Math.PI);
    ctx.fillStyle = '#090d14';
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  } else {
    // Smooth Contoured Steel Stahlhelm Combat Helmet
    const helmG = ctx.createRadialGradient(headX - 6, headY - 18, 3, headX, headY - 10, 28);
    helmG.addColorStop(0, pal.helmetLight);
    helmG.addColorStop(0.55, pal.helmetMid);
    helmG.addColorStop(1, pal.helmetDark);
    ctx.beginPath();
    ctx.moveTo(headX - 24, headY - 3);
    ctx.quadraticCurveTo(headX - 24, headY - 27, headX, headY - 27);
    ctx.quadraticCurveTo(headX + 24, headY - 27, headX + 24, headY - 3);
    ctx.quadraticCurveTo(headX, headY - 8, headX - 24, headY - 3);
    ctx.closePath();
    ctx.fillStyle = helmG;
    ctx.fill();
    ctx.strokeStyle = '#090c11';
    ctx.lineWidth = 2.8;
    ctx.stroke();
  }

  // --- ARMS & SMOOTH WEAPONS ---
  const drawArm = (ax: number, ay: number, aw: number, ah: number) => {
    const ag = ctx.createLinearGradient(ax, ay, ax + aw, ay);
    ag.addColorStop(0, pal.coatDark);
    ag.addColorStop(0.45, pal.coatLight);
    ag.addColorStop(1, pal.coatDark);
    roundRect(ctx, ax, ay, aw, ah, 8);
    ctx.fillStyle = ag;
    ctx.fill();
    ctx.strokeStyle = '#090c11';
    ctx.lineWidth = 2.6;
    ctx.stroke();
  };

  if (pose === 'windup' || pose === 'fire') {
    if (isHeavy) {
      drawArm(torsoX - 14, torsoY + 14, 22, 36);
      drawArm(torsoX + torsoW - 8, torsoY + 14, 22, 36);
      // Forward-leveled MP-40 SMG
      roundRect(ctx, 76 + tiltX, torsoY + 22, 40, 22, 5);
      ctx.fillStyle = '#141820';
      ctx.fill();
      ctx.strokeStyle = '#080b10';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.arc(96 + tiltX, torsoY + 32, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#090c11';
      ctx.beginPath();
      ctx.arc(96 + tiltX, torsoY + 32, 3.2, 0, Math.PI * 2);
      ctx.fill();
      // Vertical SMG magazine
      roundRect(ctx, 91 + tiltX, torsoY + 42, 10, 26, 2);
      ctx.fillStyle = '#334155';
      ctx.fill();
      ctx.stroke();

      if (pose === 'windup') {
        drawRadialBloom(ctx, 96 + tiltX, torsoY + 32, 14, '#ffffff', '#fde047', '#f59e0b');
      } else {
        drawRadialBloom(ctx, 96 + tiltX, torsoY + 32, 30);
      }
    } else {
      drawArm(torsoX - 12, torsoY + 12, 18, 38);
      drawArm(torsoX + torsoW - 6, torsoY + 14, 20, 28);
      // Service pistol aimed forward
      roundRect(ctx, 104 + tiltX, torsoY + 19, 22, 18, 4);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.strokeStyle = '#090c11';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(115 + tiltX, torsoY + 27, 4.5, 0, Math.PI * 2);
      ctx.fill();

      if (pose === 'windup') {
        drawRadialBloom(ctx, 115 + tiltX, torsoY + 27, 11, '#ffffff', '#fde047', '#f59e0b');
      } else {
        drawRadialBloom(ctx, 115 + tiltX, torsoY + 27, 24);
      }
    }
  } else if (pose === 'hurt' || pose === 'death1') {
    drawArm(torsoX - 20, torsoY + 6, 20, 34);
    drawArm(torsoX + torsoW, torsoY + 6, 20, 34);
    ctx.fillStyle = pal.skinMid;
    ctx.beginPath();
    ctx.arc(torsoX - 10, torsoY + 42, 7, 0, Math.PI * 2);
    ctx.arc(torsoX + torsoW + 10, torsoY + 42, 7, 0, Math.PI * 2);
    ctx.fill();
  } else {
    drawArm(torsoX - 15, torsoY + 10 + wShift, 19, 42);
    drawArm(torsoX + torsoW - 4, torsoY + 10 - wShift, 19, 42);
    ctx.fillStyle = pal.skinMid;
    ctx.beginPath();
    ctx.arc(torsoX - 6, torsoY + 52 + wShift, 6.5, 0, Math.PI * 2);
    ctx.arc(torsoX + torsoW + 6, torsoY + 52 - wShift, 6.5, 0, Math.PI * 2);
    ctx.fill();

    if (isHeavy) {
      // Cradled MP-40 diagonally across chest
      ctx.save();
      ctx.translate(96 + tiltX, torsoY + 34);
      ctx.rotate(-0.14);
      roundRect(ctx, -40, -7, 80, 14, 4);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.strokeStyle = '#090c11';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(-30, -4, 52, 4);
      roundRect(ctx, 8, 5, 10, 26, 2);
      ctx.fillStyle = '#475569';
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else {
      // Guard pistol at hip
      roundRect(ctx, torsoX + torsoW - 4, torsoY + 40 - wShift, 24, 13, 3);
      ctx.fillStyle = '#334155';
      ctx.fill();
      ctx.strokeStyle = '#090c11';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  return c;
}

export function drawSmoothBossSprite(pose: EnemySpritePose): HTMLCanvasElement {
  const [c, ctx] = makeSmoothCanvas(240, 240);

  // Heavy ground shadow
  if (pose === 'dead') {
    drawGroundShadow(ctx, 120, 214, 96, 18);
  } else {
    drawGroundShadow(ctx, 120, 222, 72, 16);
  }

  // DEAD POSE: Shattered armored wreck + smoking reactor
  if (pose === 'dead') {
    ctx.save();
    const ag = ctx.createLinearGradient(36, 154, 180, 212);
    ag.addColorStop(0, '#64748b');
    ag.addColorStop(0.5, '#273244');
    ag.addColorStop(1, '#0f172a');
    roundRect(ctx, 36, 158, 138, 48, 14);
    ctx.fillStyle = ag;
    ctx.fill();
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Crimson pauldron & gold trim
    roundRect(ctx, 48, 160, 32, 24, 8);
    ctx.fillStyle = '#991b1b';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(54, 164, 20, 5);

    // Dying smoldering reactor core
    ctx.beginPath();
    ctx.arc(104, 182, 12, 0, Math.PI * 2);
    ctx.fillStyle = '#450a0a';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(104, 182, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#ea580c';
    ctx.fill();

    // Fallen horned helm right
    roundRect(ctx, 154, 166, 42, 36, 10);
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#450a0a';
    ctx.fillRect(164, 180, 22, 6);

    // Smoke wisps
    for (const [sx, sy, sr] of [
      [104, 144, 22],
      [118, 122, 28],
    ]) {
      const sg = ctx.createRadialGradient(sx, sy, 2, sx, sy, sr);
      sg.addColorStop(0, 'rgba(148,163,184,0.42)');
      sg.addColorStop(1, 'rgba(148,163,184,0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return c;
  }

  // DEATH2 POSE: Exploding reactor collapse
  if (pose === 'death2') {
    ctx.save();
    roundRect(ctx, 44, 114, 152, 98, 20);
    ctx.fillStyle = '#273244';
    ctx.fill();
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    roundRect(ctx, 48, 118, 36, 30, 8);
    ctx.fillStyle = '#991b1b';
    ctx.fill();
    ctx.stroke();
    roundRect(ctx, 156, 118, 36, 30, 8);
    ctx.fill();
    ctx.stroke();

    // Detonating core bloom
    drawRadialBloom(ctx, 120, 156, 42);

    // Tilted helm
    roundRect(ctx, 96, 80, 48, 42, 12);
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(106, 98, 28, 8);
    ctx.restore();
    return c;
  }

  const dy = pose === 'death1' ? 24 : pose === 'hurt' ? 6 : 0;
  const tiltX = pose === 'death1' ? -8 : pose === 'hurt' ? 6 : 0;
  const walkShift = pose === 'walk1' ? -9 : pose === 'walk2' ? 9 : 0;
  const isFiring = pose === 'fire';
  const isWindup = pose === 'windup';
  const spread = isWindup || isFiring ? 12 : 6;

  // Flowing Crimson Royal Cape behind armor
  const capeG = ctx.createLinearGradient(56 + tiltX, 72 + dy, 184 + tiltX, 204);
  capeG.addColorStop(0, '#450a0a');
  capeG.addColorStop(0.5, '#991b1b');
  capeG.addColorStop(1, '#3b0707');
  ctx.beginPath();
  ctx.moveTo(64 + tiltX, 72 + dy);
  ctx.lineTo(176 + tiltX, 72 + dy);
  ctx.lineTo(192 + tiltX, 204);
  ctx.lineTo(48 + tiltX, 204);
  ctx.closePath();
  ctx.fillStyle = capeG;
  ctx.fill();
  ctx.strokeStyle = '#090c11';
  ctx.lineWidth = 3;
  ctx.stroke();

  // --- HYDRAULIC ARMORED LEGS & MECH GREAVES ---
  const drawGreave = (gx: number, gy: number) => {
    const lg = ctx.createLinearGradient(gx, gy, gx + 42, gy);
    lg.addColorStop(0, '#111827');
    lg.addColorStop(0.35, '#475569');
    lg.addColorStop(0.55, '#94a3b8');
    lg.addColorStop(1, '#111827');
    roundRect(ctx, gx, gy, 42, 68 - dy * 0.4, 10);
    ctx.fillStyle = lg;
    ctx.fill();
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 3.2;
    ctx.stroke();

    // Crimson armored knee guard
    roundRect(ctx, gx + 6, gy + 16, 30, 14, 5);
    ctx.fillStyle = '#b91c1c';
    ctx.fill();
    ctx.stroke();

    // Heavy armored sabaton foot
    roundRect(ctx, gx - 3, gy + 46, 48, 24, 7);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#64748b';
    ctx.fillRect(gx + 5, gy + 50, 32, 6);
  };

  drawGreave(66 - spread + tiltX, 144 + dy + (pose === 'walk1' ? -10 : 0));
  drawGreave(132 + spread + tiltX, 144 + dy + (pose === 'walk2' ? -10 : 0));

  // --- TOWERING POWER-ARMOR CHESTPLATE ---
  const torsoY = 60 + dy;
  const chestG = ctx.createLinearGradient(56 + tiltX, torsoY, 184 + tiltX, torsoY);
  chestG.addColorStop(0, '#0f172a');
  chestG.addColorStop(0.26, '#334155');
  chestG.addColorStop(0.5, '#94a3b8');
  chestG.addColorStop(0.76, '#334155');
  chestG.addColorStop(1, '#0f172a');

  roundRect(ctx, 56 + tiltX, torsoY, 128, 92, 18);
  ctx.fillStyle = chestG;
  ctx.fill();
  ctx.strokeStyle = '#07090d';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // Crimson breastplate flanks
  roundRect(ctx, 64 + tiltX, torsoY + 8, 20, 62, 6);
  ctx.fillStyle = '#991b1b';
  ctx.fill();
  roundRect(ctx, 156 + tiltX, torsoY + 8, 20, 62, 6);
  ctx.fill();

  // Heavy gold-plated waist belt
  roundRect(ctx, 56 + tiltX, torsoY + 70, 128, 18, 4);
  ctx.fillStyle = '#18181b';
  ctx.fill();
  ctx.stroke();
  roundRect(ctx, 100 + tiltX, torsoY + 68, 40, 22, 5);
  ctx.fillStyle = '#d97706';
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(108 + tiltX, torsoY + 72, 24, 8);

  // Glowing Plasma Chest Reactor Core
  ctx.beginPath();
  ctx.arc(120 + tiltX, torsoY + 38, 21, 0, Math.PI * 2);
  ctx.fillStyle = '#090c11';
  ctx.fill();
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  const coreGlow = ctx.createRadialGradient(
    120 + tiltX,
    torsoY + 38,
    2,
    120 + tiltX,
    torsoY + 38,
    isFiring || isWindup ? 28 : 19
  );
  coreGlow.addColorStop(0, '#ffffff');
  coreGlow.addColorStop(0.35, isFiring || isWindup ? '#fef08a' : '#fca5a5');
  coreGlow.addColorStop(0.75, isFiring || isWindup ? '#f97316' : '#dc2626');
  coreGlow.addColorStop(1, 'rgba(220, 38, 38, 0)');
  ctx.fillStyle = coreGlow;
  ctx.beginPath();
  ctx.arc(120 + tiltX, torsoY + 38, isFiring || isWindup ? 28 : 19, 0, Math.PI * 2);
  ctx.fill();

  // Massive Spiked Crimson & Gold Shoulder Pauldrons
  const drawPauldron = (px: number, side: -1 | 1) => {
    const pg = ctx.createLinearGradient(px, torsoY - 8, px, torsoY + 46);
    pg.addColorStop(0, '#ef4444');
    pg.addColorStop(0.5, '#991b1b');
    pg.addColorStop(1, '#450a0a');
    roundRect(ctx, px, torsoY - 6, 48, 48, 16);
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 3.2;
    ctx.stroke();

    // Gold trim rim
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(px + 4, torsoY + 32, 40, 6);

    // Golden armor spike
    ctx.beginPath();
    ctx.moveTo(px + 18, torsoY - 6);
    ctx.lineTo(px + 24 + side * 4, torsoY - 24);
    ctx.lineTo(px + 32, torsoY - 6);
    ctx.closePath();
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
    ctx.stroke();
  };
  drawPauldron(24 + tiltX, -1);
  drawPauldron(168 + tiltX, 1);

  // --- OVERLORD ARMORED HELM & GLOWING VISOR ---
  const headX = 120 + tiltX;
  const headY = 38 + dy;
  const hg = ctx.createLinearGradient(headX - 30, headY - 22, headX + 30, headY + 26);
  hg.addColorStop(0, '#1e293b');
  hg.addColorStop(0.45, '#94a3b8');
  hg.addColorStop(1, '#0f172a');

  roundRect(ctx, headX - 30, headY - 20, 60, 48, 16);
  ctx.fillStyle = hg;
  ctx.fill();
  ctx.strokeStyle = '#07090d';
  ctx.lineWidth = 3.2;
  ctx.stroke();

  // Golden imperial helm crest
  ctx.beginPath();
  ctx.moveTo(headX - 9, headY - 18);
  ctx.lineTo(headX, headY - 36);
  ctx.lineTo(headX + 9, headY - 18);
  ctx.closePath();
  ctx.fillStyle = '#fbbf24';
  ctx.fill();
  ctx.stroke();

  // Menacing glowing visor slit
  roundRect(ctx, headX - 22, headY - 2, 44, 12, 4);
  ctx.fillStyle = '#090c11';
  ctx.fill();
  const vg = ctx.createLinearGradient(headX - 20, headY, headX + 20, headY);
  vg.addColorStop(0, isFiring || isWindup ? '#f59e0b' : '#dc2626');
  vg.addColorStop(0.5, '#fef08a');
  vg.addColorStop(1, isFiring || isWindup ? '#f59e0b' : '#dc2626');
  roundRect(ctx, headX - 19, headY + 1, 38, 6, 3);
  ctx.fillStyle = vg;
  ctx.fill();

  // Ventilated steel jaw respirator grille
  roundRect(ctx, headX - 16, headY + 14, 32, 11, 3);
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.fillStyle = '#94a3b8';
  for (let gx = headX - 11; gx <= headX + 9; gx += 7) {
    ctx.fillRect(gx, headY + 15, 3, 9);
  }

  // --- TWIN ARM-MOUNTED ROTARY CHAINGUNS ---
  const drawChaingun = (gx: number, gy: number, aimed: boolean) => {
    roundRect(ctx, gx, gy, 38, 52, 8);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Brass drum feed box
    roundRect(ctx, gx + 5, gy + 32, 28, 16, 4);
    ctx.fillStyle = '#b45309';
    ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(gx + 8, gy + 36, 22, 5);

    if (aimed) {
      // Rotary 6-barrel cluster aimed directly at player!
      ctx.beginPath();
      ctx.arc(gx + 19, gy + 18, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#090c11';
      ctx.fill();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.arc(gx + 19 + Math.cos(a) * 7.5, gy + 18 + Math.sin(a) * 7.5, 3, 0, Math.PI * 2);
        ctx.fillStyle = '#cbd5e1';
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(gx + 19, gy + 18, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
    } else {
      // Lowered multi-barrel rotary tubes
      for (const bx of [gx + 6, gx + 16, gx + 26]) {
        roundRect(ctx, bx, gy + 48, 7, 30, 2);
        ctx.fillStyle = '#475569';
        ctx.fill();
        ctx.strokeStyle = '#090c11';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  };

  if (isWindup || isFiring) {
    drawChaingun(18 + tiltX, torsoY + 30, true);
    drawChaingun(184 + tiltX, torsoY + 30, true);
    if (isWindup) {
      drawRadialBloom(ctx, 37 + tiltX, torsoY + 48, 18, '#ffffff', '#fde047', '#f59e0b');
      drawRadialBloom(ctx, 203 + tiltX, torsoY + 48, 18, '#ffffff', '#fde047', '#f59e0b');
    } else {
      drawRadialBloom(ctx, 37 + tiltX, torsoY + 48, 40);
      drawRadialBloom(ctx, 203 + tiltX, torsoY + 48, 40);
    }
  } else if (pose === 'death1') {
    drawChaingun(12 + tiltX, torsoY + 36, false);
    drawChaingun(190 + tiltX, torsoY + 36, false);
    drawRadialBloom(ctx, 84 + tiltX, torsoY + 32, 18);
    drawRadialBloom(ctx, 152 + tiltX, torsoY + 48, 15);
  } else {
    drawChaingun(18 + tiltX, torsoY + 38 + walkShift, false);
    drawChaingun(184 + tiltX, torsoY + 38 - walkShift, false);
  }

  return c;
}

/* =========================================================================
   SMOOTH HIGH-RES ZOMBIE SPRITE (192x192) — FAST MELEE BITER
   ========================================================================= */

export function drawSmoothZombieSprite(pose: EnemySpritePose): HTMLCanvasElement {
  const [c, ctx] = makeSmoothCanvas(192, 192);

  const skinDark = '#3f5732';
  const skinMid = '#6b8c4c';
  const skinLight = '#98ba6a';
  const coatDark = '#1c211d';
  const coatMid = '#323a33';
  const coatLight = '#4c574d';
  const goreDark = '#5c1111';
  const goreMid = '#991b1b';
  const goreBright = '#dc2626';

  if (pose === 'dead') {
    drawGroundShadow(ctx, 96, 174, 70, 14);
  } else {
    drawGroundShadow(ctx, 96, 178, 44, 11);
  }

  // DEAD POSE: crumpled undead body on stone floor
  if (pose === 'dead') {
    ctx.save();
    // Dark gore pool under corpse
    ctx.beginPath();
    ctx.ellipse(98, 170, 56, 11, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(110, 18, 18, 0.72)';
    ctx.fill();

    // Tattered trousers & boots left
    roundRect(ctx, 26, 150, 32, 18, 6);
    ctx.fillStyle = '#181c19';
    ctx.fill();
    ctx.strokeStyle = '#080a09';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Fallen tattered coat torso
    const cg = ctx.createLinearGradient(48, 140, 126, 170);
    cg.addColorStop(0, coatLight);
    cg.addColorStop(0.55, coatMid);
    cg.addColorStop(1, coatDark);
    roundRect(ctx, 48, 142, 76, 28, 11);
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.strokeStyle = '#090c0a';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Gore splatter on fallen coat
    ctx.beginPath();
    ctx.ellipse(86, 155, 18, 8, -0.15, 0, Math.PI * 2);
    ctx.fillStyle = goreMid;
    ctx.fill();

    // Outstretched dead clawed arm
    roundRect(ctx, 114, 158, 34, 10, 4);
    ctx.fillStyle = skinMid;
    ctx.fill();
    ctx.strokeStyle = '#090c0a';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Fallen rotting head right
    ctx.beginPath();
    ctx.ellipse(134, 151, 15, 13, 0.2, 0, Math.PI * 2);
    ctx.fillStyle = skinMid;
    ctx.fill();
    ctx.strokeStyle = '#090c0a';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Slack open jaw
    ctx.beginPath();
    ctx.ellipse(142, 156, 6, 4, 0.1, 0, Math.PI * 2);
    ctx.fillStyle = '#1a0707';
    ctx.fill();

    ctx.restore();
    return c;
  }

  // DEATH2: collapsing forward onto knees
  if (pose === 'death2') {
    ctx.save();
    ctx.translate(96, 136);
    ctx.rotate(-0.24);
    ctx.translate(-96, -136);

    // Buckled legs
    roundRect(ctx, 64, 140, 24, 34, 6);
    roundRect(ctx, 100, 142, 24, 32, 6);
    ctx.fillStyle = '#1f2520';
    ctx.fill();
    ctx.strokeStyle = '#090c0a';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Slumped torn torso
    const tg = ctx.createLinearGradient(58, 96, 134, 146);
    tg.addColorStop(0, coatLight);
    tg.addColorStop(0.6, coatMid);
    tg.addColorStop(1, coatDark);
    roundRect(ctx, 56, 98, 78, 48, 14);
    ctx.fillStyle = tg;
    ctx.fill();
    ctx.stroke();

    // Exposed chest wound
    ctx.beginPath();
    ctx.ellipse(95, 118, 16, 12, 0, 0, Math.PI * 2);
    ctx.fillStyle = goreDark;
    ctx.fill();

    // Dropping head
    ctx.beginPath();
    ctx.ellipse(98, 86, 18, 19, 0.15, 0, Math.PI * 2);
    ctx.fillStyle = skinMid;
    ctx.fill();
    ctx.stroke();

    // Limp arms
    roundRect(ctx, 36, 112, 24, 36, 8);
    roundRect(ctx, 130, 112, 24, 36, 8);
    ctx.fillStyle = skinDark;
    ctx.fill();
    ctx.stroke();

    ctx.restore();
    return c;
  }

  const isWalk1 = pose === 'walk1';
  const isWalk2 = pose === 'walk2';
  const isWindup = pose === 'windup';
  const isBiting = pose === 'fire';
  const isHurt = pose === 'hurt';
  const isDeath1 = pose === 'death1';

  const bodyDrop = isDeath1 ? 14 : isHurt ? 4 : isBiting ? 6 : isWindup ? -4 : isWalk1 || isWalk2 ? 3 : 0;
  const leanX = isHurt ? -7 : isDeath1 ? -10 : isBiting ? 3 : isWalk1 ? -5 : isWalk2 ? 5 : 0;

  // --- LEGS (FAST SPRINTING STRIDE) ---
  const leftLegLift = isWalk1 ? -11 : isWalk2 ? 3 : isBiting ? -4 : 0;
  const rightLegLift = isWalk2 ? -11 : isWalk1 ? 3 : isBiting ? 2 : 0;
  const leftLegX = 69 + (isWalk1 ? -7 : isWalk2 ? 5 : 0) + leanX * 0.4;
  const rightLegX = 102 + (isWalk2 ? 7 : isWalk1 ? -5 : 0) + leanX * 0.4;

  const drawZombieLeg = (lx: number, lift: number) => {
    const topY = 122 + bodyDrop;
    const legH = 44 + lift * 0.45;
    const lg = ctx.createLinearGradient(lx, topY, lx + 21, topY);
    lg.addColorStop(0, '#363d35');
    lg.addColorStop(0.55, '#202620');
    lg.addColorStop(1, '#121612');
    roundRect(ctx, lx, topY, 21, legH, 6);
    ctx.fillStyle = lg;
    ctx.fill();
    ctx.strokeStyle = '#080a08';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Torn knee patch showing decayed skin
    ctx.beginPath();
    ctx.ellipse(lx + 11, topY + 20, 6, 4.5, 0.1, 0, Math.PI * 2);
    ctx.fillStyle = skinDark;
    ctx.fill();

    // Worn heavy boot
    const bootY = Math.min(164, topY + legH - 2);
    roundRect(ctx, lx - 3, bootY, 26, 15, 5);
    ctx.fillStyle = '#141517';
    ctx.fill();
    ctx.strokeStyle = '#07080a';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(lx + 2, bootY + 3, 12, 3);
  };

  drawZombieLeg(leftLegX, leftLegLift);
  drawZombieLeg(rightLegX, rightLegLift);

  // --- HUNCHED TATTERED TORSO ---
  const torsoX = 60 + leanX;
  const torsoY = 67 + bodyDrop;
  const torsoW = 72;
  const torsoH = 62;

  const coatGrad = ctx.createLinearGradient(torsoX, torsoY, torsoX + torsoW, torsoY + torsoH);
  coatGrad.addColorStop(0, coatLight);
  coatGrad.addColorStop(0.45, coatMid);
  coatGrad.addColorStop(1, coatDark);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(torsoX + 12, torsoY);
  ctx.lineTo(torsoX + torsoW - 12, torsoY);
  ctx.quadraticCurveTo(torsoX + torsoW + 4, torsoY + 14, torsoX + torsoW - 4, torsoY + torsoH);
  // Jagged shredded coat hem
  ctx.lineTo(torsoX + torsoW - 14, torsoY + torsoH - 8);
  ctx.lineTo(torsoX + torsoW - 24, torsoY + torsoH + 4);
  ctx.lineTo(torsoX + torsoW * 0.5, torsoY + torsoH - 5);
  ctx.lineTo(torsoX + 20, torsoY + torsoH + 5);
  ctx.lineTo(torsoX + 10, torsoY + torsoH - 6);
  ctx.lineTo(torsoX + 4, torsoY + torsoH);
  ctx.quadraticCurveTo(torsoX - 4, torsoY + 14, torsoX + 12, torsoY);
  ctx.closePath();
  ctx.fillStyle = coatGrad;
  ctx.fill();
  ctx.strokeStyle = '#090c0a';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Ripped open necrotic chest cavity & pale rib striations
  const chestCx = torsoX + torsoW * 0.5;
  const chestCy = torsoY + 26;
  ctx.beginPath();
  ctx.ellipse(chestCx, chestCy, 16, 17, 0, 0, Math.PI * 2);
  ctx.fillStyle = goreDark;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(chestCx, chestCy - 2, 12, 13, 0, 0, Math.PI * 2);
  ctx.fillStyle = goreMid;
  ctx.fill();

  // Pale exposed ribs
  ctx.strokeStyle = '#d6d3c4';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  for (let r = 0; r < 3; r++) {
    const ry = chestCy - 6 + r * 6;
    ctx.beginPath();
    ctx.moveTo(chestCx - 9, ry);
    ctx.quadraticCurveTo(chestCx, ry + 2.5, chestCx + 9, ry);
    ctx.stroke();
  }

  // Bloodstains running down tattered coat
  ctx.fillStyle = 'rgba(135, 18, 18, 0.82)';
  ctx.beginPath();
  ctx.ellipse(chestCx - 6, torsoY + 46, 8, 10, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(chestCx + 9, torsoY + 44, 6, 9, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // --- OUTSTRETCHED CLAWED ARMS ---
  const drawClawedArm = (
    sx: number,
    sy: number,
    ex: number,
    ey: number,
    clawScale: number
  ) => {
    ctx.save();
    // Upper sleeve
    ctx.strokeStyle = '#090c0a';
    ctx.lineWidth = 20;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo((sx + ex) * 0.52, (sy + ey) * 0.52);
    ctx.stroke();

    ctx.strokeStyle = coatMid;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo((sx + ex) * 0.52, (sy + ey) * 0.52);
    ctx.stroke();

    // Bare decayed forearm reaching out
    const mx = (sx + ex) * 0.48;
    const my = (sy + ey) * 0.48;
    ctx.strokeStyle = '#090c0a';
    ctx.lineWidth = 17;
    ctx.beginPath();
    ctx.moveTo(mx, my);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    ctx.strokeStyle = skinMid;
    ctx.lineWidth = 11.5;
    ctx.beginPath();
    ctx.moveTo(mx, my);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    // Highlight along upper arm ridge
    ctx.strokeStyle = skinLight;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(mx, my - 2);
    ctx.lineTo(ex, ey - 2);
    ctx.stroke();

    // Clawed hand & blood-tipped fingers
    ctx.beginPath();
    ctx.arc(ex, ey, 8.5 * clawScale, 0, Math.PI * 2);
    ctx.fillStyle = skinMid;
    ctx.fill();
    ctx.strokeStyle = '#090c0a';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    const dirSign = ex < 96 ? -1 : 1;
    for (let f = -1; f <= 1; f++) {
      const fx = ex + dirSign * (3 * clawScale) + f * (4.5 * clawScale);
      const fy = ey + (5 + Math.abs(f) * 2) * clawScale;
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(ex + f * 3.5, ey + 2);
      ctx.lineTo(fx, fy + 6 * clawScale);
      ctx.stroke();
      // Bloody claw tip
      ctx.strokeStyle = goreBright;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(fx - dirSign * 0.5, fy + 2 * clawScale);
      ctx.lineTo(fx, fy + 6.5 * clawScale);
      ctx.stroke();
    }
    ctx.restore();
  };

  if (isBiting) {
    // Lunging both claws wide toward camera!
    drawClawedArm(torsoX + 8, torsoY + 14, 34 + leanX, torsoY + 34, 1.35);
    drawClawedArm(torsoX + torsoW - 8, torsoY + 14, 158 + leanX, torsoY + 34, 1.35);
  } else if (isWindup) {
    // Coiled high before biting lunge
    drawClawedArm(torsoX + 10, torsoY + 14, 38 + leanX, torsoY - 2, 1.18);
    drawClawedArm(torsoX + torsoW - 10, torsoY + 14, 154 + leanX, torsoY - 2, 1.18);
  } else if (isHurt || isDeath1) {
    drawClawedArm(torsoX + 8, torsoY + 16, 36 + leanX, torsoY + 46, 1.0);
    drawClawedArm(torsoX + torsoW - 8, torsoY + 16, 156 + leanX, torsoY + 44, 1.0);
  } else {
    // Feral sprinting arms pumping/reaching forward
    const lArmY = isWalk1 ? torsoY + 18 : isWalk2 ? torsoY + 36 : torsoY + 26;
    const rArmY = isWalk2 ? torsoY + 18 : isWalk1 ? torsoY + 36 : torsoY + 26;
    drawClawedArm(torsoX + 8, torsoY + 14, 42 + leanX, lArmY, 1.12);
    drawClawedArm(torsoX + torsoW - 8, torsoY + 14, 150 + leanX, rArmY, 1.12);
  }

  // --- UNDEAD HEAD & BITING JAW ---
  const headX = 96 + leanX + (isBiting ? 0 : isWalk1 ? -2 : isWalk2 ? 2 : 0);
  const headY = (isBiting ? 54 : isWindup ? 44 : 50) + bodyDrop;
  const headScale = isBiting ? 1.18 : 1.0;

  ctx.save();
  ctx.translate(headX, headY);
  ctx.scale(headScale, headScale);
  if (isHurt) ctx.rotate(-0.18);
  else if (isWindup) ctx.rotate(0.1);
  else if (isWalk1) ctx.rotate(-0.07);
  else if (isWalk2) ctx.rotate(0.07);

  // Gaunt decayed skull cranium
  const headGrad = ctx.createRadialGradient(-5, -10, 3, 0, 0, 24);
  headGrad.addColorStop(0, skinLight);
  headGrad.addColorStop(0.55, skinMid);
  headGrad.addColorStop(1, skinDark);

  ctx.beginPath();
  ctx.ellipse(0, -3, 18.5, 20.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = headGrad;
  ctx.fill();
  ctx.strokeStyle = '#090c0a';
  ctx.lineWidth = 2.8;
  ctx.stroke();

  // Ragged hair / forehead scar tissue
  ctx.beginPath();
  ctx.arc(0, -10, 16, Math.PI * 1.08, Math.PI * 1.92);
  ctx.fillStyle = '#1c1917';
  ctx.fill();
  // Forehead gash
  ctx.strokeStyle = goreMid;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-8, -14);
  ctx.lineTo(3, -9);
  ctx.stroke();

  // Sunken dark eye sockets + glowing feral yellow-crimson eyes
  for (const ex of [-7.5, 7.5]) {
    ctx.beginPath();
    ctx.ellipse(ex, -4, 5.2, 4.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#111610';
    ctx.fill();

    // Glowing pupil
    ctx.beginPath();
    ctx.arc(ex, -4, isBiting || isWindup ? 3.1 : 2.4, 0, Math.PI * 2);
    ctx.fillStyle = isBiting ? '#ef4444' : '#fde047';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(ex, -4, 1.2, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  // Hollow skeletal nose cavity
  ctx.beginPath();
  ctx.moveTo(-2.5, 3.5);
  ctx.lineTo(0, -0.5);
  ctx.lineTo(2.5, 3.5);
  ctx.closePath();
  ctx.fillStyle = '#1a2417';
  ctx.fill();

  // Jaw & fanged bite mouth!
  const jawOpenH = isBiting ? 14 : isWindup ? 10 : isHurt ? 9 : 6;
  const jawW = isBiting ? 13 : 10;
  const mouthY = 10 + (isBiting ? 3 : 0);

  // Bloodied chin & lips
  ctx.beginPath();
  ctx.ellipse(0, mouthY + 2, jawW + 3.5, jawOpenH * 0.72 + 3, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(130, 18, 18, 0.78)';
  ctx.fill();

  // Dark gaping maw
  ctx.beginPath();
  ctx.ellipse(0, mouthY, jawW, jawOpenH * 0.65, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#1a0404';
  ctx.fill();
  ctx.strokeStyle = '#090c0a';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Jagged upper and lower fangs
  ctx.fillStyle = '#f5f0dc';
  const toothCount = isBiting ? 5 : 4;
  for (let t = 0; t < toothCount; t++) {
    const tx = -jawW * 0.65 + (t / (toothCount - 1)) * (jawW * 1.3);
    const isFang = t === 0 || t === toothCount - 1;
    const tLen = (isFang ? 5.2 : 3.2) * (isBiting ? 1.2 : 1.0);
    // Upper tooth
    ctx.beginPath();
    ctx.moveTo(tx - 1.8, mouthY - jawOpenH * 0.52);
    ctx.lineTo(tx, mouthY - jawOpenH * 0.52 + tLen);
    ctx.lineTo(tx + 1.8, mouthY - jawOpenH * 0.52);
    ctx.closePath();
    ctx.fill();

    // Lower tooth
    ctx.beginPath();
    ctx.moveTo(tx - 1.6, mouthY + jawOpenH * 0.52);
    ctx.lineTo(tx, mouthY + jawOpenH * 0.52 - tLen * 0.85);
    ctx.lineTo(tx + 1.6, mouthY + jawOpenH * 0.52);
    ctx.closePath();
    ctx.fill();
  }

  // Bite slash / bloody snap arc when lunging in fire pose!
  if (isBiting) {
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(0, mouthY, jawW + 7, 0.2, Math.PI - 0.2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, mouthY, jawW + 7, Math.PI + 0.2, Math.PI * 2 - 0.2);
    ctx.stroke();
  }

  ctx.restore();

  // Hurt impact splatter flash
  if (isHurt) {
    ctx.beginPath();
    ctx.arc(headX + 12, torsoY + 14, 11, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(185, 28, 28, 0.72)';
    ctx.fill();
  }

  return c;
}

