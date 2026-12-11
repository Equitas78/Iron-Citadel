import {
  drawSmoothBossSprite,
  drawSmoothSoldierSprite,
  drawSmoothZombieSprite,
} from './enemySprites';
import type { EnemySpritePose } from './sprites';
import { EnemyDirectionIndex, EnemyKind } from './types';

function makeSmoothCanvas(
  w: number,
  h: number
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return [c, ctx];
}

function mirrorCanvasHorizontal(src: HTMLCanvasElement): HTMLCanvasElement {
  const [c, ctx] = makeSmoothCanvas(src.width, src.height);
  ctx.save();
  ctx.translate(src.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(src, 0, 0);
  ctx.restore();
  return c;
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

function drawMuzzleBloom(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  coreColor = '#ffffff',
  midColor = '#fef08a',
  outerColor = '#ea580c'
): void {
  ctx.save();
  const g = ctx.createRadialGradient(cx, cy, r * 0.05, cx, cy, r * 1.3);
  g.addColorStop(0, coreColor);
  g.addColorStop(0.35, midColor);
  g.addColorStop(0.7, outerColor);
  g.addColorStop(1, 'rgba(234, 88, 12, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.3, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.36, 0, Math.PI * 2);
  ctx.fillStyle = coreColor;
  ctx.fill();
  ctx.restore();
}

interface SoldierPalette {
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
  packDark: string;
  packMid: string;
  packLight: string;
}

const GUARD_PAL: SoldierPalette = {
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
  packDark: '#38301e',
  packMid: '#5c4f33',
  packLight: '#806f4b',
};

const ENFORCER_PAL: SoldierPalette = {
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
  packDark: '#111827',
  packMid: '#283548',
  packLight: '#475569',
};

/* =========================================================================
   SOLDIER (GUARD & ENFORCER) CANONICAL ANGLES: 1 (45°), 2 (90°), 3 (135°), 4 (180°)
   ========================================================================= */

function drawSoldierAngled(
  kind: 'guard' | 'enforcer',
  pose: EnemySpritePose,
  dir: 1 | 2 | 3 | 4
): HTMLCanvasElement {
  const [c, ctx] = makeSmoothCanvas(192, 192);
  const pal = kind === 'enforcer' ? ENFORCER_PAL : GUARD_PAL;
  const isHeavy = kind === 'enforcer';

  const isFront34 = dir === 1;
  const isProfile = dir === 2;
  const isBack34 = dir === 3;
  const isBack = dir === 4;

  const dy = pose === 'death1' ? 26 : pose === 'hurt' ? 6 : 0;
  const tiltX = pose === 'death1' ? -8 : pose === 'hurt' ? -5 : 0;
  const isWalk1 = pose === 'walk1';
  const isWalk2 = pose === 'walk2';
  const isAiming = pose === 'windup' || pose === 'fire';

  drawGroundShadow(ctx, 96, 178, isProfile ? 38 : isHeavy ? 46 : 42, 11);

  // --- LEGS & COMBAT BOOTS (stride front-to-back on side/3-4 angles!) ---
  const drawLeg = (lx: number, ly: number, w: number, len: number, bootDir: number) => {
    const tg = ctx.createLinearGradient(lx, ly, lx + w, ly);
    tg.addColorStop(0, pal.trouserDark);
    tg.addColorStop(0.45, pal.trouserLight);
    tg.addColorStop(1, pal.trouserDark);
    roundRect(ctx, lx, ly, w, len * 0.65, 7);
    ctx.fillStyle = tg;
    ctx.fill();
    ctx.strokeStyle = '#090c11';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Jackboot with toe jutting forward on profile/3-4 angles
    const bootX = lx - 1 + (bootDir < 0 ? -4 : 0);
    const bootW = w + (bootDir !== 0 ? 7 : 2);
    const bg = ctx.createLinearGradient(bootX, ly + len * 0.56, bootX + bootW, ly + len);
    bg.addColorStop(0, '#101318');
    bg.addColorStop(0.4, '#363e4a');
    bg.addColorStop(1, '#080a0e');
    roundRect(ctx, bootX, ly + len * 0.56, bootW, len * 0.46, 6);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  };

  const legLen = Math.max(36, 54 - dy * 0.45);
  if (isProfile) {
    // True side-profile stride (back leg & front leg swinging wide horizontally!)
    const stride = isWalk1 ? 14 : isWalk2 ? -14 : isAiming ? 9 : 4;
    drawLeg(82 - stride + tiltX, 120 + dy + (isWalk2 ? -5 : 0), 22, legLen, 1);
    drawLeg(88 + stride + tiltX, 120 + dy + (isWalk1 ? -5 : 0), 23, legLen, 1);
  } else if (isBack) {
    drawLeg(66 + tiltX, 120 + dy + (isWalk1 ? -8 : 0), 25, legLen, 0);
    drawLeg(101 + tiltX, 120 + dy + (isWalk2 ? -8 : 0), 25, legLen, 0);
  } else {
    // 45° / 135° diagonal stance
    const stride = isWalk1 ? 10 : isWalk2 ? -10 : 5;
    drawLeg(70 - stride * 0.6 + tiltX, 120 + dy + (isWalk1 ? -7 : 0), 24, legLen, 1);
    drawLeg(98 + stride * 0.6 + tiltX, 120 + dy + (isWalk2 ? -7 : 0), 24, legLen, 1);
  }

  // --- FAR ARM (behind torso on profile / 3-4 views) ---
  const torsoW = isProfile
    ? isHeavy
      ? 46
      : 38
    : isBack
      ? isHeavy
        ? 72
        : 58
      : isHeavy
        ? 60
        : 48;
  const torsoH = isHeavy ? 72 : 64;
  const torsoX = 96 - torsoW / 2 + tiltX;
  const torsoY = 62 + dy;

  const drawSleeve = (x: number, y: number, w: number, h: number, rot = 0) => {
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(rot);
    const ag = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    ag.addColorStop(0, pal.coatDark);
    ag.addColorStop(0.45, pal.coatLight);
    ag.addColorStop(1, pal.coatDark);
    roundRect(ctx, -w / 2, -h / 2, w, h, 7);
    ctx.fillStyle = ag;
    ctx.fill();
    ctx.strokeStyle = '#090c11';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  };

  if (isFront34 || isProfile) {
    // Far right-side arm peeking ahead
    const armY = torsoY + (isAiming ? 16 : 12 + (isWalk2 ? -6 : 5));
    drawSleeve(torsoX + torsoW - 8, armY, 17, 36, isAiming ? -0.9 : -0.2);
  } else if (isBack34) {
    // Forward weapon barrel & far hand peeking past right shoulder!
    const barrelY = torsoY + (isAiming ? 26 : 38);
    roundRect(ctx, torsoX + torsoW - 2, barrelY, isHeavy ? 34 : 24, 11, 3);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#090c11';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    if (isAiming) {
      drawMuzzleBloom(
        ctx,
        torsoX + torsoW + (isHeavy ? 34 : 24),
        barrelY + 5,
        pose === 'fire' ? 22 : 11
      );
    }
  }

  // --- TORSO COAT / GREATCOAT ---
  const coatG = ctx.createLinearGradient(torsoX, torsoY, torsoX + torsoW, torsoY);
  coatG.addColorStop(0, pal.coatDark);
  coatG.addColorStop(0.32, pal.coatMid);
  coatG.addColorStop(0.55, pal.coatLight);
  coatG.addColorStop(1, pal.coatDark);

  roundRect(ctx, torsoX, torsoY, torsoW, torsoH, isProfile ? 12 : 10);
  ctx.fillStyle = coatG;
  ctx.fill();
  ctx.strokeStyle = '#090c11';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Front placket/buttons on Front-3/4, back seam & field pack on Back/Back-3/4!
  if (isFront34) {
    const placketX = torsoX + torsoW * 0.68;
    ctx.strokeStyle = 'rgba(10, 14, 20, 0.55)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(placketX, torsoY + 8);
    ctx.lineTo(placketX, torsoY + 46);
    ctx.stroke();
    for (const by of [torsoY + 18, torsoY + 32]) {
      ctx.beginPath();
      ctx.arc(placketX, by, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = pal.buckle;
      ctx.fill();
    }
    if (isHeavy) {
      // Crimson front collar tab shifted right
      ctx.fillStyle = pal.trim;
      ctx.beginPath();
      ctx.moveTo(placketX - 10, torsoY + 2);
      ctx.lineTo(placketX + 6, torsoY + 2);
      ctx.lineTo(placketX, torsoY + 18);
      ctx.closePath();
      ctx.fill();
    }
  } else if (isBack || isBack34) {
    // Center rear coat seam
    const seamX = isBack ? 96 + tiltX : torsoX + torsoW * 0.36;
    ctx.strokeStyle = 'rgba(8, 10, 14, 0.55)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(seamX, torsoY + 6);
    ctx.lineTo(seamX, torsoY + torsoH - 4);
    ctx.stroke();

    // Military field backpack (Guard canvas rucksack / Enforcer armored pack)
    const packW = isBack ? (isHeavy ? 42 : 36) : isHeavy ? 32 : 28;
    const packX = isBack ? 96 - packW / 2 + tiltX : torsoX + 4;
    const packY = torsoY + 8;
    const pg = ctx.createLinearGradient(packX, packY, packX + packW, packY + 34);
    pg.addColorStop(0, pal.packLight);
    pg.addColorStop(0.55, pal.packMid);
    pg.addColorStop(1, pal.packDark);
    roundRect(ctx, packX, packY, packW, 34, 6);
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.strokeStyle = '#090c11';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Backpack flap & brass strap buckles
    ctx.fillStyle = pal.packDark;
    ctx.fillRect(packX + 2, packY + 12, packW - 4, 3);
    ctx.fillStyle = isHeavy ? pal.trim : pal.buckle;
    ctx.fillRect(packX + 6, packY + 10, 5, 8);
    ctx.fillRect(packX + packW - 11, packY + 10, 5, 8);
  } else if (isProfile) {
    // Side edge of backpack jutting out behind torso!
    roundRect(ctx, torsoX - 10, torsoY + 10, 13, 32, 4);
    ctx.fillStyle = pal.packMid;
    ctx.fill();
    ctx.strokeStyle = '#090c11';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  // Sam Browne Belt (buckle only on Front-3/4; ammo pouches on rear!)
  roundRect(ctx, torsoX - 1, torsoY + 44, torsoW + 2, 11, 2);
  ctx.fillStyle = pal.belt;
  ctx.fill();
  ctx.strokeStyle = '#090c11';
  ctx.lineWidth = 2;
  ctx.stroke();

  if (isFront34) {
    roundRect(ctx, torsoX + torsoW * 0.58, torsoY + 43, 14, 13, 2.5);
    ctx.fillStyle = pal.buckle;
    ctx.fill();
    ctx.stroke();
  } else if (isBack || isBack34) {
    const pouchX = isBack ? 72 + tiltX : torsoX + 8;
    roundRect(ctx, pouchX, torsoY + 42, 16, 13, 3);
    ctx.fillStyle = pal.packDark;
    ctx.fill();
    ctx.stroke();
    if (isBack) {
      roundRect(ctx, 104 + tiltX, torsoY + 42, 16, 13, 3);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Enforcer crimson shoulder pauldrons
  if (isHeavy) {
    const drawPad = (px: number, pw: number) => {
      roundRect(ctx, px, torsoY - 2, pw, 18, 7);
      const pg = ctx.createLinearGradient(px, torsoY, px, torsoY + 16);
      pg.addColorStop(0, '#ef4444');
      pg.addColorStop(0.55, '#b91c1c');
      pg.addColorStop(1, '#7f1d1d');
      ctx.fillStyle = pg;
      ctx.fill();
      ctx.strokeStyle = '#090c11';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    };
    if (isBack) {
      drawPad(torsoX - 7, 22);
      drawPad(torsoX + torsoW - 15, 22);
    } else if (isProfile) {
      drawPad(torsoX + 10, 24);
    } else {
      drawPad(torsoX - 6, 20);
      drawPad(torsoX + torsoW - 12, 18);
    }
  }

  // --- HEAD & HELMET / OFFICER CAP ---
  const headX = 96 + tiltX + (isProfile ? 4 : isFront34 ? 2 : isBack34 ? -1 : 0);
  const headY = 42 + dy;

  // Neck
  ctx.fillStyle = pal.skinDark;
  ctx.fillRect(headX - 8, headY + 11, 16, 13);

  if (isBack) {
    // Back of head (hair/nape, ZERO face!)
    ctx.beginPath();
    ctx.ellipse(headX, headY + 3, 16, 17, 0, 0, Math.PI * 2);
    ctx.fillStyle = pal.skinDark;
    ctx.fill();
    ctx.strokeStyle = '#0c0f15';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    // Hairline nape
    ctx.beginPath();
    ctx.arc(headX, headY + 2, 15, Math.PI * 0.9, Math.PI * 2.1);
    ctx.fillStyle = '#291f17';
    ctx.fill();
  } else if (isBack34) {
    // Back-right 3/4 head: clipped natural nape/hair covering rear 70%, crisp right cheek & ear
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(headX, headY + 2, 16, 18, 0, 0, Math.PI * 2);
    ctx.fillStyle = pal.skinMid;
    ctx.fill();
    ctx.save();
    ctx.clip();
    // Hair covering rear-left crown & nape naturally inside head contour
    ctx.beginPath();
    ctx.ellipse(headX - 6, headY - 1, 15, 16, -0.15, 0, Math.PI * 2);
    ctx.fillStyle = '#291f17';
    ctx.fill();
    // Subtle cheek shade on right edge
    ctx.fillStyle = pal.skinLight;
    ctx.fillRect(headX + 8, headY - 6, 9, 22);
    ctx.restore();
    ctx.strokeStyle = '#0c0f15';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    // Crisp right ear
    ctx.beginPath();
    ctx.ellipse(headX + 3, headY + 4, 3.2, 5, 0, 0, Math.PI * 2);
    ctx.fillStyle = pal.skinLight;
    ctx.fill();
    ctx.strokeStyle = '#6c3e26';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  } else if (isProfile) {
    // Crisp right-facing profile head with protruding nose & chin!
    ctx.beginPath();
    ctx.moveTo(headX - 13, headY - 10);
    ctx.lineTo(headX + 11, headY - 10);
    ctx.lineTo(headX + 14, headY - 2);
    ctx.lineTo(headX + 19, headY + 4); // nose tip
    ctx.lineTo(headX + 14, headY + 7);
    ctx.lineTo(headX + 15, headY + 14); // chin
    ctx.quadraticCurveTo(headX + 6, headY + 21, headX - 6, headY + 18);
    ctx.quadraticCurveTo(headX - 16, headY + 12, headX - 13, headY - 10);
    ctx.closePath();
    const fg = ctx.createLinearGradient(headX - 14, headY, headX + 18, headY);
    fg.addColorStop(0, pal.skinDark);
    fg.addColorStop(0.55, pal.skinMid);
    fg.addColorStop(1, pal.skinLight);
    ctx.fillStyle = fg;
    ctx.fill();
    ctx.strokeStyle = '#0c0f15';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Single focused profile eye + brow
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(headX + 6, headY - 2, 5.5, 3.5);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(headX + 9, headY - 2, 2.5, 3.5);
    ctx.strokeStyle = '#3b2416';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(headX + 4, headY - 4);
    ctx.lineTo(headX + 12, headY - 3);
    ctx.stroke();
    // Side mouth & ear
    ctx.strokeStyle = '#6c3e26';
    ctx.beginPath();
    ctx.moveTo(headX + 9, headY + 11);
    ctx.lineTo(headX + 14, headY + 11);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(headX - 5, headY + 4, 3.5, 5.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = pal.skinMid;
    ctx.fill();
    ctx.stroke();
  } else {
    // Front-Right 3/4 face (turned 45° right: both eyes shifted right, ear on left)
    const fg = ctx.createRadialGradient(headX + 3, headY - 2, 2, headX, headY + 2, 21);
    fg.addColorStop(0, pal.skinLight);
    fg.addColorStop(0.65, pal.skinMid);
    fg.addColorStop(1, pal.skinDark);
    ctx.beginPath();
    ctx.ellipse(headX, headY + 2, 16, 18.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = fg;
    ctx.fill();
    ctx.strokeStyle = '#0c0f15';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Left ear visible
    ctx.beginPath();
    ctx.ellipse(headX - 15, headY + 4, 3.2, 5, 0, 0, Math.PI * 2);
    ctx.fillStyle = pal.skinMid;
    ctx.fill();
    ctx.stroke();

    // Eyes shifted right (near eye wider, far eye narrower)
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(headX - 2, headY - 1, 6, 3.5);
    ctx.fillRect(headX + 8, headY - 1, 4.5, 3.5);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(headX + 1, headY - 1, 3, 3.5);
    ctx.fillRect(headX + 10, headY - 1, 2.5, 3.5);

    // Nose & grim mouth shifted right
    ctx.fillStyle = pal.skinDark;
    ctx.fillRect(headX + 5.5, headY + 1, 3, 6);
    ctx.strokeStyle = '#6c3e26';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(headX + 1, headY + 11);
    ctx.lineTo(headX + 11, headY + 11);
    ctx.stroke();
  }

  // Helmet / Officer Cap geometry matched to exact yaw angle
  if (isHeavy) {
    // Officer Cap
    const capG = ctx.createLinearGradient(headX - 24, headY - 24, headX + 24, headY - 4);
    capG.addColorStop(0, pal.helmetDark);
    capG.addColorStop(0.45, pal.helmetLight);
    capG.addColorStop(1, pal.helmetDark);
    const leftEdge = isProfile ? -21 : -24;
    const rightEdge = isProfile ? 22 : 24;
    ctx.beginPath();
    ctx.moveTo(headX + leftEdge, headY - 18);
    ctx.quadraticCurveTo(headX, headY - 28, headX + rightEdge, headY - 18);
    ctx.lineTo(headX + rightEdge - 4, headY - 5);
    ctx.lineTo(headX + leftEdge + 4, headY - 5);
    ctx.closePath();
    ctx.fillStyle = capG;
    ctx.fill();
    ctx.strokeStyle = '#090c11';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Crimson band
    ctx.fillStyle = pal.trim;
    ctx.fillRect(headX + leftEdge + 5, headY - 10, rightEdge - leftEdge - 10, 6);

    // Visor peak projects RIGHT on profile/front-3/4, hidden on back!
    if (isFront34 || isProfile) {
      ctx.beginPath();
      ctx.ellipse(
        headX + (isProfile ? 13 : 7),
        headY - 4,
        isProfile ? 16 : 19,
        5,
        0,
        0,
        Math.PI
      );
      ctx.fillStyle = '#090d14';
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      // Gold crest shifted right
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(headX + (isProfile ? 14 : 8), headY - 16, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Steel Stahlhelm Combat Helmet (distinct flared neck-guard brim at back!)
    const helmG = ctx.createRadialGradient(
      headX - 4,
      headY - 18,
      3,
      headX,
      headY - 10,
      28
    );
    helmG.addColorStop(0, pal.helmetLight);
    helmG.addColorStop(0.55, pal.helmetMid);
    helmG.addColorStop(1, pal.helmetDark);

    ctx.beginPath();
    if (isProfile) {
      // Iconic side-profile Stahlhelm with low sweeping rear neck-skirt on LEFT, visor on RIGHT
      ctx.moveTo(headX - 24, headY + 4);
      ctx.quadraticCurveTo(headX - 23, headY - 27, headX + 2, headY - 27);
      ctx.quadraticCurveTo(headX + 22, headY - 25, headX + 24, headY - 5);
      ctx.lineTo(headX + 6, headY - 6);
      ctx.lineTo(headX - 2, headY + 3);
      ctx.lineTo(headX - 24, headY + 4);
    } else if (isBack || isBack34) {
      // Full low curved rear helmet shell covering upper nape
      ctx.moveTo(headX - 24, headY + 3);
      ctx.quadraticCurveTo(headX - 24, headY - 27, headX, headY - 27);
      ctx.quadraticCurveTo(headX + 24, headY - 27, headX + 24, headY + 3);
      ctx.quadraticCurveTo(headX, headY + 8, headX - 24, headY + 3);
    } else {
      // Front-3/4 helmet
      ctx.moveTo(headX - 24, headY + 1);
      ctx.quadraticCurveTo(headX - 23, headY - 27, headX + 1, headY - 27);
      ctx.quadraticCurveTo(headX + 23, headY - 27, headX + 23, headY - 4);
      ctx.quadraticCurveTo(headX + 4, headY - 8, headX - 24, headY + 1);
    }
    ctx.closePath();
    ctx.fillStyle = helmG;
    ctx.fill();
    ctx.strokeStyle = '#090c11';
    ctx.lineWidth = 2.8;
    ctx.stroke();
  }

  // --- NEAR ARM & DIRECTIONAL WEAPON ---
  const walkArm = isWalk1 ? -6 : isWalk2 ? 6 : 0;
  if (isBack) {
    // Both arms visible at sides of coat back
    drawSleeve(torsoX - 15, torsoY + 10 + walkArm, 18, 42);
    drawSleeve(torsoX + torsoW - 3, torsoY + 10 - walkArm, 18, 42);
    ctx.fillStyle = pal.skinMid;
    ctx.beginPath();
    ctx.arc(torsoX - 6, torsoY + 52 + walkArm, 6, 0, Math.PI * 2);
    ctx.arc(torsoX + torsoW + 6, torsoY + 52 - walkArm, 6, 0, Math.PI * 2);
    ctx.fill();
  } else if (isBack34) {
    // Near left arm down at side
    drawSleeve(torsoX - 10, torsoY + 12 + walkArm, 19, 42);
    ctx.fillStyle = pal.skinMid;
    ctx.beginPath();
    ctx.arc(torsoX, torsoY + 54 + walkArm, 6, 0, Math.PI * 2);
    ctx.fill();
  } else if (isProfile) {
    // Near arm holding weapon HORIZONTALLY pointing right!
    if (isAiming) {
      drawSleeve(torsoX + 14, torsoY + 14, 34, 17, 0);
      const gunX = torsoX + 42;
      const gunY = torsoY + 16;
      const gunLen = isHeavy ? 46 : 30;
      roundRect(ctx, gunX, gunY, gunLen, isHeavy ? 13 : 10, 3);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.strokeStyle = '#090c11';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(gunX + 6, gunY + 2, gunLen - 10, 3);
      if (isHeavy) {
        roundRect(ctx, gunX + 16, gunY + 11, 8, 20, 2);
        ctx.fillStyle = '#475569';
        ctx.fill();
        ctx.stroke();
      }
      drawMuzzleBloom(
        ctx,
        gunX + gunLen + 4,
        gunY + 5,
        pose === 'fire' ? 24 : 11
      );
    } else {
      drawSleeve(torsoX + 12, torsoY + 14 + walkArm * 0.5, 19, 36, -0.35);
      const gunX = torsoX + 26;
      const gunY = torsoY + 34 + walkArm * 0.4;
      roundRect(ctx, gunX, gunY, isHeavy ? 44 : 26, 11, 3);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.strokeStyle = '#090c11';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
  } else {
    // Front-Right 3/4: near arm & weapon angled 45° forward-right
    drawSleeve(torsoX - 8, torsoY + 12 + (isAiming ? 0 : walkArm * 0.6), 19, 38, isAiming ? -0.4 : -0.15);
    const gunX = torsoX + 12;
    const gunY = torsoY + (isAiming ? 24 : 36);
    const gunLen = isHeavy ? 52 : 32;
    roundRect(ctx, gunX, gunY, gunLen, isHeavy ? 14 : 11, 3);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#090c11';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(gunX + 8, gunY + 3, gunLen - 14, 3);
    if (isHeavy) {
      roundRect(ctx, gunX + 22, gunY + 12, 9, 22, 2);
      ctx.fillStyle = '#475569';
      ctx.fill();
      ctx.stroke();
    }
    if (isAiming) {
      drawMuzzleBloom(
        ctx,
        gunX + gunLen + 2,
        gunY + 6,
        pose === 'fire' ? 26 : 12
      );
    }
  }

  return c;
}

/* =========================================================================
   ZOMBIE CANONICAL ANGLES: 1 (45°), 2 (90°), 3 (135°), 4 (180°)
   ========================================================================= */

function drawZombieAngled(
  pose: EnemySpritePose,
  dir: 1 | 2 | 3 | 4
): HTMLCanvasElement {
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

  const isFront34 = dir === 1;
  const isProfile = dir === 2;
  const isBack34 = dir === 3;
  const isBack = dir === 4;

  const isWalk1 = pose === 'walk1';
  const isWalk2 = pose === 'walk2';
  const isWindup = pose === 'windup';
  const isBiting = pose === 'fire';
  const isHurt = pose === 'hurt';
  const isDeath1 = pose === 'death1';

  const bodyDrop = isDeath1 ? 14 : isHurt ? 4 : isBiting ? 6 : isWindup ? -3 : 2;
  const leanX = isProfile ? 6 : isFront34 ? 4 : isBack34 ? 2 : 0;

  drawGroundShadow(ctx, 96, 178, isProfile ? 40 : 44, 11);

  // --- LEGS (FAST HUNCHED SPRINT STRIDE) ---
  const drawZombieLeg = (lx: number, lift: number, w: number) => {
    const topY = 122 + bodyDrop;
    const legH = 44 + lift * 0.45;
    roundRect(ctx, lx, topY, w, legH, 6);
    ctx.fillStyle = '#202620';
    ctx.fill();
    ctx.strokeStyle = '#080a08';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    const bootY = Math.min(164, topY + legH - 2);
    roundRect(ctx, lx - 2, bootY, w + (isProfile ? 8 : 5), 15, 5);
    ctx.fillStyle = '#141517';
    ctx.fill();
    ctx.stroke();
  };

  if (isProfile) {
    const stride = isWalk1 ? 16 : isWalk2 ? -16 : 6;
    drawZombieLeg(82 - stride, isWalk2 ? -8 : 2, 19);
    drawZombieLeg(88 + stride, isWalk1 ? -8 : 2, 20);
  } else if (isBack) {
    drawZombieLeg(69, isWalk1 ? -10 : 3, 21);
    drawZombieLeg(102, isWalk2 ? -10 : 3, 21);
  } else {
    const stride = isWalk1 ? 10 : isWalk2 ? -10 : 4;
    drawZombieLeg(70 - stride * 0.5, isWalk1 ? -9 : 3, 20);
    drawZombieLeg(100 + stride * 0.5, isWalk2 ? -9 : 3, 20);
  }

  // Helper to draw a rotting clawed arm
  const drawClawArm = (sx: number, sy: number, ex: number, ey: number, scale = 1) => {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#090c0a';
    ctx.lineWidth = 17;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    ctx.strokeStyle = skinMid;
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    // Clawed hand & bloody fingers oriented along actual arm reach direction
    ctx.beginPath();
    ctx.arc(ex, ey, 7.5 * scale, 0, Math.PI * 2);
    ctx.fillStyle = skinMid;
    ctx.fill();
    ctx.strokeStyle = '#090c0a';
    ctx.lineWidth = 2;
    ctx.stroke();

    const armDir = Math.atan2(ey - sy, ex - sx);
    for (let f = -1; f <= 1; f++) {
      const a = armDir + f * 0.34;
      ctx.strokeStyle = goreBright;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(ex + Math.cos(a) * 3.5, ey + Math.sin(a) * 3.5);
      ctx.lineTo(ex + Math.cos(a) * (12 * scale), ey + Math.sin(a) * (12 * scale));
      ctx.stroke();
    }
    ctx.restore();
  };

  const torsoW = isProfile ? 48 : isBack ? 72 : 58;
  const torsoX = 96 - torsoW / 2 + leanX;
  const torsoY = 67 + bodyDrop;
  const torsoH = 62;

  // Far reaching clawed arm (behind torso on profile / 3-4)
  if (isProfile || isFront34 || isBack34) {
    const reachX = isProfile ? torsoX + torsoW + 38 : torsoX + torsoW + 26;
    const reachY = torsoY + (isBiting ? 18 : isWindup ? 4 : isWalk1 ? 14 : 26);
    drawClawArm(torsoX + torsoW - 6, torsoY + 16, reachX, reachY, isBiting ? 1.2 : 1.0);
  }

  // --- HUNCHED TATTERED ZOMBIE TORSO ---
  const coatGrad = ctx.createLinearGradient(torsoX, torsoY, torsoX + torsoW, torsoY + torsoH);
  coatGrad.addColorStop(0, coatLight);
  coatGrad.addColorStop(0.5, coatMid);
  coatGrad.addColorStop(1, coatDark);

  ctx.save();
  ctx.beginPath();
  if (isProfile) {
    // Hunched arched undead spine curving left, chest leaning forward right
    ctx.moveTo(torsoX + 6, torsoY + 4);
    ctx.quadraticCurveTo(torsoX + torsoW * 0.6, torsoY - 8, torsoX + torsoW, torsoY + 12);
    ctx.lineTo(torsoX + torsoW - 4, torsoY + torsoH);
    ctx.lineTo(torsoX + torsoW * 0.5, torsoY + torsoH - 8);
    ctx.lineTo(torsoX + 2, torsoY + torsoH + 4);
    ctx.quadraticCurveTo(torsoX - 10, torsoY + 26, torsoX + 6, torsoY + 4);
  } else {
    ctx.moveTo(torsoX + 10, torsoY);
    ctx.lineTo(torsoX + torsoW - 10, torsoY);
    ctx.quadraticCurveTo(torsoX + torsoW + 4, torsoY + 14, torsoX + torsoW - 4, torsoY + torsoH);
    ctx.lineTo(torsoX + torsoW * 0.7, torsoY + torsoH - 7);
    ctx.lineTo(torsoX + torsoW * 0.5, torsoY + torsoH + 5);
    ctx.lineTo(torsoX + torsoW * 0.25, torsoY + torsoH - 6);
    ctx.lineTo(torsoX + 4, torsoY + torsoH);
    ctx.quadraticCurveTo(torsoX - 4, torsoY + 14, torsoX + 10, torsoY);
  }
  ctx.closePath();
  ctx.fillStyle = coatGrad;
  ctx.fill();
  ctx.strokeStyle = '#090c0a';
  ctx.lineWidth = 3;
  ctx.stroke();

  if (isFront34) {
    // Exposed necrotic ribs shifted toward right side of chest
    const rcx = torsoX + torsoW * 0.66;
    const rcy = torsoY + 26;
    ctx.beginPath();
    ctx.ellipse(rcx, rcy, 12, 15, 0, 0, Math.PI * 2);
    ctx.fillStyle = goreMid;
    ctx.fill();
    ctx.strokeStyle = '#d6d3c4';
    ctx.lineWidth = 2.4;
    for (let r = 0; r < 3; r++) {
      ctx.beginPath();
      ctx.moveTo(rcx - 7, rcy - 5 + r * 5);
      ctx.lineTo(rcx + 7, rcy - 4 + r * 5);
      ctx.stroke();
    }
  } else if (isBack || isBack34) {
    // Ripped open bloody back revealing pale jagged spine vertebrae!
    const spX = isBack ? 96 : torsoX + torsoW * 0.38;
    ctx.beginPath();
    ctx.ellipse(spX, torsoY + 28, 12, 20, 0, 0, Math.PI * 2);
    ctx.fillStyle = goreDark;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(spX, torsoY + 28, 8, 16, 0, 0, Math.PI * 2);
    ctx.fillStyle = goreMid;
    ctx.fill();
    // Pale exposed spinal vertebrae
    ctx.fillStyle = '#e7e5d8';
    for (let v = 0; v < 5; v++) {
      roundRect(ctx, spX - 4, torsoY + 13 + v * 6.5, 8, 4, 2);
      ctx.fill();
    }
  } else {
    // Profile bloody shoulder tear
    ctx.beginPath();
    ctx.ellipse(torsoX + torsoW * 0.55, torsoY + 34, 10, 12, 0.2, 0, Math.PI * 2);
    ctx.fillStyle = goreMid;
    ctx.fill();
  }
  ctx.restore();

  // --- UNDEAD HEAD ---
  const headX = 96 + (isProfile ? 14 : isFront34 ? 6 : isBack34 ? 2 : 0);
  const headY = (isBiting ? 54 : 50) + bodyDrop;

  ctx.save();
  ctx.translate(headX, headY);
  const headGrad = ctx.createRadialGradient(-4, -8, 3, 0, 0, 23);
  headGrad.addColorStop(0, skinLight);
  headGrad.addColorStop(0.55, skinMid);
  headGrad.addColorStop(1, skinDark);

  if (isBack) {
    // Back of decaying skull with matted dark hair & crimson head gash (ZERO face!)
    ctx.beginPath();
    ctx.ellipse(0, -2, 18, 19.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = headGrad;
    ctx.fill();
    ctx.strokeStyle = '#090c0a';
    ctx.lineWidth = 2.8;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, -5, 16.5, Math.PI * 0.9, Math.PI * 2.1);
    ctx.fillStyle = '#1c1917';
    ctx.fill();
    // Jagged gash across back of skull
    ctx.strokeStyle = goreMid;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-9, 3);
    ctx.lineTo(8, -2);
    ctx.stroke();
  } else if (isBack34) {
    ctx.beginPath();
    ctx.ellipse(0, -2, 17.5, 19, 0, 0, Math.PI * 2);
    ctx.fillStyle = headGrad;
    ctx.fill();
    ctx.strokeStyle = '#090c0a';
    ctx.lineWidth = 2.8;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-4, -5, 13, 15, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#1c1917';
    ctx.fill();
    // Slight glimpse of bloodied jaw on far right edge
    ctx.fillStyle = goreMid;
    ctx.beginPath();
    ctx.arc(14, 7, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (isProfile) {
    // Feral side-profile zombie skull with jutting gaping fanged jaw facing RIGHT!
    ctx.beginPath();
    ctx.ellipse(-2, -4, 17, 18, 0, 0, Math.PI * 2);
    ctx.fillStyle = headGrad;
    ctx.fill();
    ctx.strokeStyle = '#090c0a';
    ctx.lineWidth = 2.8;
    ctx.stroke();

    // Matted hair on back of skull
    ctx.beginPath();
    ctx.arc(-5, -8, 14, Math.PI * 0.75, Math.PI * 1.85);
    ctx.fillStyle = '#1c1917';
    ctx.fill();

    // Single sunken glowing eye facing RIGHT
    ctx.beginPath();
    ctx.ellipse(9, -5, 4.8, 3.8, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#111610';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(10.5, -5, isBiting ? 2.8 : 2.3, 0, Math.PI * 2);
    ctx.fillStyle = isBiting ? '#ef4444' : '#fde047';
    ctx.fill();

    // Protruding fanged open jaw on RIGHT
    const jawDrop = isBiting ? 13 : isWindup ? 9 : 6;
    ctx.beginPath();
    ctx.moveTo(6, 2);
    ctx.lineTo(22, 2);
    ctx.lineTo(18, 5 + jawDrop);
    ctx.lineTo(5, 6 + jawDrop * 0.7);
    ctx.closePath();
    ctx.fillStyle = '#1a0404';
    ctx.fill();
    ctx.strokeStyle = goreMid;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Side fangs
    ctx.fillStyle = '#f5f0dc';
    for (const fx of [11, 16, 20]) {
      ctx.beginPath();
      ctx.moveTo(fx - 1.5, 3);
      ctx.lineTo(fx, 8);
      ctx.lineTo(fx + 1.5, 3);
      ctx.fill();
    }
  } else {
    // Front-Right 3/4 zombie face (glowing eyes & bloody fanged jaw turned 45° right!)
    ctx.beginPath();
    ctx.ellipse(0, -3, 18, 20, 0, 0, Math.PI * 2);
    ctx.fillStyle = headGrad;
    ctx.fill();
    ctx.strokeStyle = '#090c0a';
    ctx.lineWidth = 2.8;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(-2, -10, 15, Math.PI * 1.0, Math.PI * 1.9);
    ctx.fillStyle = '#1c1917';
    ctx.fill();

    // Shifted glowing eyes
    for (const [ex, rx] of [
      [-1, 4.8],
      [11, 3.8],
    ]) {
      ctx.beginPath();
      ctx.ellipse(ex, -4, rx, 3.8, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#111610';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ex + 1, -4, isBiting ? 2.8 : 2.2, 0, Math.PI * 2);
      ctx.fillStyle = isBiting ? '#ef4444' : '#fde047';
      ctx.fill();
    }

    // Bloody gaping fanged jaw shifted right
    const jawH = isBiting ? 13 : 8;
    ctx.beginPath();
    ctx.ellipse(6, 10, 10, jawH * 0.65, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#1a0404';
    ctx.fill();
    ctx.strokeStyle = goreMid;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.fillStyle = '#f5f0dc';
    for (const tx of [0, 5, 10, 14]) {
      ctx.beginPath();
      ctx.moveTo(tx - 1.4, 10 - jawH * 0.5);
      ctx.lineTo(tx, 10 - jawH * 0.5 + 4.5);
      ctx.lineTo(tx + 1.4, 10 - jawH * 0.5);
      ctx.fill();
    }
  }
  ctx.restore();

  // --- NEAR CLAWED ARM ---
  if (isBack) {
    const lY = isWalk1 ? torsoY + 26 : torsoY + 42;
    const rY = isWalk2 ? torsoY + 26 : torsoY + 42;
    drawClawArm(torsoX + 6, torsoY + 14, 42, lY, 0.95);
    drawClawArm(torsoX + torsoW - 6, torsoY + 14, 150, rY, 0.95);
  } else if (isBack34) {
    drawClawArm(torsoX + 10, torsoY + 16, torsoX - 10, torsoY + 44, 0.95);
  } else if (isProfile) {
    // Near arm reaching straight forward-right!
    const reachY = torsoY + (isBiting ? 28 : isWindup ? 10 : isWalk2 ? 16 : 30);
    drawClawArm(torsoX + 18, torsoY + 20, torsoX + torsoW + 34, reachY, isBiting ? 1.25 : 1.05);
  } else {
    // Front-Right 3/4: near clawed arm reaching diagonally right
    const reachY = torsoY + (isBiting ? 30 : isWindup ? 8 : isWalk2 ? 20 : 34);
    drawClawArm(torsoX + 10, torsoY + 18, torsoX + torsoW + 14, reachY, isBiting ? 1.25 : 1.08);
  }

  return c;
}

/* =========================================================================
   IRON OVERLORD BOSS CANONICAL ANGLES: 1 (45°), 2 (90°), 3 (135°), 4 (180°)
   ========================================================================= */

function drawBossAngled(
  pose: EnemySpritePose,
  dir: 1 | 2 | 3 | 4
): HTMLCanvasElement {
  const [c, ctx] = makeSmoothCanvas(240, 240);

  const isFront34 = dir === 1;
  const isProfile = dir === 2;
  const isBack34 = dir === 3;
  const isBack = dir === 4;

  const dy = pose === 'death1' ? 24 : pose === 'hurt' ? 6 : 0;
  const tiltX = pose === 'death1' ? -8 : pose === 'hurt' ? -5 : 0;
  const isFiring = pose === 'fire';
  const isWindup = pose === 'windup';
  const isWalk1 = pose === 'walk1';
  const isWalk2 = pose === 'walk2';

  drawGroundShadow(ctx, 120, 222, isProfile ? 60 : 72, 16);

  // Flowing Crimson Royal Cape (drawn BEHIND torso on front-3/4 & profile, OVER back on back/back-3/4!)
  const drawRoyalCape = (leftX: number, rightX: number) => {
    const capeG = ctx.createLinearGradient(leftX, 72 + dy, rightX, 206);
    capeG.addColorStop(0, '#450a0a');
    capeG.addColorStop(0.5, '#991b1b');
    capeG.addColorStop(1, '#3b0707');
    ctx.beginPath();
    ctx.moveTo(leftX + 8, 74 + dy);
    ctx.lineTo(rightX - 8, 74 + dy);
    ctx.lineTo(rightX + 10, 206);
    ctx.lineTo(leftX - 10, 206);
    ctx.closePath();
    ctx.fillStyle = capeG;
    ctx.fill();
    ctx.strokeStyle = '#090c11';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Gold trim border at bottom of cape
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(leftX - 6, 198);
    ctx.lineTo(rightX + 6, 198);
    ctx.stroke();
  };

  if (isFront34) {
    drawRoyalCape(54 + tiltX, 168 + tiltX);
  } else if (isProfile) {
    // Cape trailing behind the left/rear edge of the Boss
    drawRoyalCape(50 + tiltX, 108 + tiltX);
  }

  // --- HYDRAULIC MECH GREAVES ---
  const drawGreave = (gx: number, gy: number, w: number, footShift: number) => {
    const lg = ctx.createLinearGradient(gx, gy, gx + w, gy);
    lg.addColorStop(0, '#111827');
    lg.addColorStop(0.45, '#64748b');
    lg.addColorStop(1, '#111827');
    roundRect(ctx, gx, gy, w, 66 - dy * 0.4, 9);
    ctx.fillStyle = lg;
    ctx.fill();
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 3;
    ctx.stroke();

    roundRect(ctx, gx + 4, gy + 16, w - 8, 13, 4);
    ctx.fillStyle = '#b91c1c';
    ctx.fill();
    ctx.stroke();

    roundRect(ctx, gx - 2 + footShift, gy + 46, w + 10, 22, 6);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.stroke();
  };

  if (isProfile) {
    const stride = isWalk1 ? 18 : isWalk2 ? -18 : 6;
    drawGreave(96 - stride + tiltX, 144 + dy + (isWalk2 ? -8 : 0), 36, 4);
    drawGreave(104 + stride + tiltX, 144 + dy + (isWalk1 ? -8 : 0), 38, 6);
  } else if (isBack) {
    drawGreave(66 + tiltX, 144 + dy + (isWalk1 ? -10 : 0), 42, -3);
    drawGreave(132 + tiltX, 144 + dy + (isWalk2 ? -10 : 0), 42, -3);
  } else {
    const stride = isWalk1 ? 12 : isWalk2 ? -12 : 4;
    drawGreave(72 - stride * 0.5 + tiltX, 144 + dy + (isWalk1 ? -9 : 0), 40, 2);
    drawGreave(124 + stride * 0.5 + tiltX, 144 + dy + (isWalk2 ? -9 : 0), 40, 4);
  }

  const torsoW = isProfile ? 84 : isBack ? 128 : 108;
  const torsoX = 120 - torsoW / 2 + tiltX;
  const torsoY = 60 + dy;

  // Far Chaingun peeking forward-right on 45°/90°/135° views
  if (!isBack) {
    const farGunX = torsoX + torsoW - 6;
    const farGunY = torsoY + (isFiring || isWindup ? 34 : 44);
    roundRect(ctx, farGunX, farGunY, 44, 24, 6);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 2.8;
    ctx.stroke();
    // Rotary barrel tubes extending right
    for (const by of [farGunY + 3, farGunY + 10, farGunY + 17]) {
      ctx.fillStyle = '#64748b';
      ctx.fillRect(farGunX + 38, by, 22, 4);
    }
    if (isFiring || isWindup) {
      drawMuzzleBloom(ctx, farGunX + 62, farGunY + 12, isFiring ? 30 : 14);
    }
  }

  // --- POWER-ARMOR CHEST / BACK DORSAL CHASSIS ---
  const chestG = ctx.createLinearGradient(torsoX, torsoY, torsoX + torsoW, torsoY);
  chestG.addColorStop(0, '#0f172a');
  chestG.addColorStop(0.3, '#334155');
  chestG.addColorStop(0.55, '#94a3b8');
  chestG.addColorStop(1, '#0f172a');

  roundRect(ctx, torsoX, torsoY, torsoW, 92, 18);
  ctx.fillStyle = chestG;
  ctx.fill();
  ctx.strokeStyle = '#07090d';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  if (isFront34) {
    // Glowing Plasma Chest Core shifted 45° right
    const coreX = torsoX + torsoW * 0.68;
    ctx.beginPath();
    ctx.arc(coreX, torsoY + 38, 19, 0, Math.PI * 2);
    ctx.fillStyle = '#090c11';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    drawMuzzleBloom(
      ctx,
      coreX,
      torsoY + 38,
      isFiring || isWindup ? 20 : 14,
      '#ffffff',
      '#fca5a5',
      '#dc2626'
    );
  } else if (isBack || isBack34) {
    // Royal cape draped down lower back + Towering Glowing Twin Furnace Reactor Backpack!
    drawRoyalCape(
      isBack ? 62 + tiltX : torsoX - 4,
      isBack ? 178 + tiltX : torsoX + torsoW - 14
    );

    const packW = isBack ? 92 : 70;
    const packX = isBack ? 120 - packW / 2 + tiltX : torsoX + 2;
    roundRect(ctx, packX, torsoY + 4, packW, 74, 12);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 3.2;
    ctx.stroke();

    // Twin glowing furnace reactor exhaust vents!
    const ventPositions = isBack ? [packX + 24, packX + packW - 24] : [packX + 22, packX + 48];
    for (const vx of ventPositions) {
      roundRect(ctx, vx - 13, torsoY + 16, 26, 44, 6);
      ctx.fillStyle = '#090c11';
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.stroke();

      const fg = ctx.createLinearGradient(vx, torsoY + 18, vx, torsoY + 58);
      fg.addColorStop(0, '#fef08a');
      fg.addColorStop(0.5, '#f97316');
      fg.addColorStop(1, '#991b1b');
      roundRect(ctx, vx - 9, torsoY + 20, 18, 36, 4);
      ctx.fillStyle = fg;
      ctx.fill();
      // Exhaust grille slats
      ctx.fillStyle = '#18181b';
      for (let sy = torsoY + 26; sy <= torsoY + 48; sy += 8) {
        ctx.fillRect(vx - 10, sy, 20, 3);
      }
    }
  } else if (isProfile) {
    // Heavy rear furnace backpack jutting out on LEFT of side profile!
    roundRect(ctx, torsoX - 24, torsoY + 6, 30, 68, 8);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 3;
    ctx.stroke();
    // Glowing orange exhaust slit facing rear-left
    roundRect(ctx, torsoX - 20, torsoY + 18, 12, 42, 4);
    ctx.fillStyle = '#f97316';
    ctx.fill();
  }

  // Spiked Crimson & Gold Pauldrons
  const drawPauldron = (px: number, pw: number) => {
    const pg = ctx.createLinearGradient(px, torsoY - 8, px, torsoY + 46);
    pg.addColorStop(0, '#ef4444');
    pg.addColorStop(0.5, '#991b1b');
    pg.addColorStop(1, '#450a0a');
    roundRect(ctx, px, torsoY - 6, pw, 48, 15);
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(px + 4, torsoY + 32, pw - 8, 6);
    ctx.beginPath();
    ctx.moveTo(px + pw * 0.35, torsoY - 6);
    ctx.lineTo(px + pw * 0.5, torsoY - 24);
    ctx.lineTo(px + pw * 0.65, torsoY - 6);
    ctx.closePath();
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
    ctx.stroke();
  };

  if (isBack) {
    drawPauldron(24 + tiltX, 48);
    drawPauldron(168 + tiltX, 48);
  } else if (isProfile) {
    drawPauldron(torsoX + 16, 48);
  } else {
    drawPauldron(torsoX - 20, 46);
    drawPauldron(torsoX + torsoW - 22, 40);
  }

  // --- OVERLORD ARMORED HELM ---
  const headX = 120 + tiltX + (isProfile ? 10 : isFront34 ? 4 : 0);
  const headY = 38 + dy;
  const hg = ctx.createLinearGradient(headX - 28, headY - 20, headX + 28, headY + 24);
  hg.addColorStop(0, '#1e293b');
  hg.addColorStop(0.45, '#94a3b8');
  hg.addColorStop(1, '#0f172a');

  roundRect(ctx, headX - 28, headY - 20, 56, 48, 15);
  ctx.fillStyle = hg;
  ctx.fill();
  ctx.strokeStyle = '#07090d';
  ctx.lineWidth = 3.2;
  ctx.stroke();

  // Golden imperial helm crest
  ctx.beginPath();
  ctx.moveTo(headX - 8, headY - 18);
  ctx.lineTo(headX + (isProfile ? 6 : 0), headY - 36);
  ctx.lineTo(headX + 8, headY - 18);
  ctx.closePath();
  ctx.fillStyle = '#fbbf24';
  ctx.fill();
  ctx.stroke();

  if (isFront34 || isProfile) {
    // Glowing crimson/amber visor slit shifted RIGHT!
    const vx = isProfile ? headX + 4 : headX - 6;
    const vw = isProfile ? 24 : 32;
    roundRect(ctx, vx, headY - 2, vw, 11, 3);
    ctx.fillStyle = '#090c11';
    ctx.fill();
    roundRect(ctx, vx + 3, headY + 1, vw - 6, 5.5, 2.5);
    ctx.fillStyle = isFiring || isWindup ? '#fde047' : '#ef4444';
    ctx.fill();
  } else {
    // Rear armored helm vent rivets (no visor!)
    ctx.fillStyle = '#334155';
    roundRect(ctx, headX - 18, headY - 4, 36, 20, 5);
    ctx.fill();
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(headX - 12, headY + 3, 24, 5);
  }

  // --- NEAR ROTARY CHAINGUN ---
  if (isBack) {
    // Both chaingun housings & brass ammo drums visible on flanks from behind
    for (const gx of [18 + tiltX, 184 + tiltX]) {
      roundRect(ctx, gx, torsoY + 36, 38, 48, 8);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.strokeStyle = '#07090d';
      ctx.lineWidth = 3;
      ctx.stroke();
      roundRect(ctx, gx + 5, torsoY + 46, 28, 22, 4);
      ctx.fillStyle = '#b45309';
      ctx.fill();
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(gx + 8, torsoY + 52, 22, 6);
    }
  } else if (isBack34) {
    // Near left chaingun housing
    roundRect(ctx, torsoX - 28, torsoY + 38, 36, 48, 8);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 3;
    ctx.stroke();
    roundRect(ctx, torsoX - 23, torsoY + 52, 26, 18, 4);
    ctx.fillStyle = '#b45309';
    ctx.fill();
  } else {
    // Profile or Front-3/4 near chaingun aimed horizontally / diagonally RIGHT (kept clear of chest core!)
    const gx = torsoX + (isProfile ? 26 : -2);
    const gy = torsoY + (isProfile ? (isFiring || isWindup ? 36 : 44) : isFiring || isWindup ? 48 : 54);
    const housingW = isProfile ? 54 : 50;
    roundRect(ctx, gx, gy, housingW, 28, 7);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Brass drum magazine slung below
    roundRect(ctx, gx + 10, gy + 24, 28, 16, 4);
    ctx.fillStyle = '#b45309';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(gx + 14, gy + 28, 20, 5);

    // Rotary multi-barrel tubes projecting RIGHT
    for (const by of [gy + 4, gy + 12, gy + 20]) {
      roundRect(ctx, gx + housingW - 4, by, 28, 5.5, 2);
      ctx.fillStyle = '#64748b';
      ctx.fill();
      ctx.strokeStyle = '#090c11';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    if (isFiring || isWindup) {
      drawMuzzleBloom(ctx, gx + housingW + 28, gy + 14, isFiring ? 34 : 16);
    }
  }

  return c;
}

/* =========================================================================
   PUBLIC 8-DIRECTION DISPATCHER (0°..315° EVERY 45°)
   ========================================================================= */

export function drawDirectionalEnemySprite(
  kind: EnemyKind,
  pose: EnemySpritePose,
  dir: EnemyDirectionIndex
): HTMLCanvasElement {
  // Grounded fallen/collapsing poses stay canonical front/horizontal silhouettes
  if (pose === 'dead' || pose === 'death2' || dir === 0) {
    if (kind === 'boss') return drawSmoothBossSprite(pose);
    if (kind === 'zombie') return drawSmoothZombieSprite(pose);
    return drawSmoothSoldierSprite(kind, pose);
  }

  // Mirror directions 5 (225°), 6 (270°), 7 (315°) from canonical 3 (135°), 2 (90°), 1 (45°)
  const needsMirror = dir >= 5;
  const canonical: 1 | 2 | 3 | 4 =
    dir === 5 ? 3 : dir === 6 ? 2 : dir === 7 ? 1 : (dir as 1 | 2 | 3 | 4);

  let base: HTMLCanvasElement;
  if (kind === 'boss') {
    base = drawBossAngled(pose, canonical);
  } else if (kind === 'zombie') {
    base = drawZombieAngled(pose, canonical);
  } else {
    base = drawSoldierAngled(kind, pose, canonical);
  }

  return needsMirror ? mirrorCanvasHorizontal(base) : base;
}
