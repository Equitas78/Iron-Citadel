import { HdTextureSet, RgbaTexture, getHdTextureSet } from './hdTextures';
import { isWallTile } from './levels';
import {
  DynamicLight,
  LevelLightmap,
  buildLevelLightmap,
  collectDynamicLights,
  sampleLightmap,
} from './lighting';
import { castRay, getTileAt, wallFaceKey } from './raycast';
import {
  SpriteAtlas,
  getSpriteAtlas,
  selectEnemyDirection,
  selectEnemyPose,
  selectWeaponFrame,
} from './sprites';
import { GameState, TileType, WallDecal } from './types';

interface RenderableSprite {
  x: number;
  y: number;
  distSq: number;
  canvas: HTMLCanvasElement;
  scale: number;
  vOffset: number;
  hpRatio?: number;
  windupGlow?: boolean;
  bossPhase?: number;
  smooth?: boolean;
  applyFog?: boolean;
}

interface ActiveColumnDecal {
  tex: RgbaTexture;
  srcX: number;
  rawTop: number;
  rawH: number;
}

export class RaycasterRenderer {
  private zBuffer: Float32Array = new Float32Array(0);
  private spriteList: RenderableSprite[] = [];
  private atlas: SpriteAtlas | null = null;
  private hdTex: HdTextureSet | null = null;
  private lightmap: LevelLightmap | null = null;
  private dynamicLights: DynamicLight[] = [];

  // Reusable software 3D framebuffer (zero per-frame allocations)
  private fbCanvas: HTMLCanvasElement | null = null;
  private fbCtx: CanvasRenderingContext2D | null = null;
  private fbImage: ImageData | null = null;
  private fbPixels: Uint8ClampedArray | null = null;
  private fbW = 0;
  private fbH = 0;
  private lmSpanR: Float32Array = new Float32Array(0);
  private lmSpanG: Float32Array = new Float32Array(0);
  private lmSpanB: Float32Array = new Float32Array(0);

  // Reusable scratch canvas for smooth distance-fogged sprite tinting
  private spriteFogCanvas: HTMLCanvasElement | null = null;
  private spriteFogCtx: CanvasRenderingContext2D | null = null;

  private ensureFramebuffer(targetW: number, targetH: number): void {
    const fbW = Math.max(240, Math.min(640, targetW));
    const fbH = Math.max(140, Math.round((fbW * targetH) / Math.max(1, targetW)));
    if (this.fbCanvas && this.fbW === fbW && this.fbH === fbH) return;

    const c = document.createElement('canvas');
    c.width = fbW;
    c.height = fbH;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(fbW, fbH);

    this.fbCanvas = c;
    this.fbCtx = ctx;
    this.fbImage = img;
    this.fbPixels = img.data;
    this.fbW = fbW;
    this.fbH = fbH;

    if (this.zBuffer.length < fbW) {
      this.zBuffer = new Float32Array(fbW);
    }
    const spanLen = Math.ceil(fbW / 4) + 2;
    if (this.lmSpanR.length < spanLen) {
      this.lmSpanR = new Float32Array(spanLen);
      this.lmSpanG = new Float32Array(spanLen);
      this.lmSpanB = new Float32Array(spanLen);
    }
  }

  private getFoggedSprite(
    src: HTMLCanvasElement,
    fogFactor: number,
    fogR: number,
    fogG: number,
    fogB: number
  ): HTMLCanvasElement {
    if (!this.spriteFogCanvas || !this.spriteFogCtx) {
      this.spriteFogCanvas = document.createElement('canvas');
      this.spriteFogCtx = this.spriteFogCanvas.getContext('2d')!;
    }
    const c = this.spriteFogCanvas;
    const ctx = this.spriteFogCtx;
    if (c.width !== src.width || c.height !== src.height) {
      c.width = src.width;
      c.height = src.height;
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(src, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = `rgba(${fogR}, ${fogG}, ${fogB}, ${Math.min(0.68, fogFactor).toFixed(2)})`;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.globalCompositeOperation = 'source-over';
    return c;
  }

  public render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    state: GameState,
    cameraOverride?: { x: number; y: number; angle: number; hideWeapon?: boolean }
  ): void {
    if (width <= 0 || height <= 0) return;
    if (!this.atlas) {
      this.atlas = getSpriteAtlas();
    }
    const atlas = this.atlas;
    if (!this.hdTex) {
      this.hdTex = getHdTextureSet(atlas.wallDecals);
    }
    const hd = this.hdTex;

    const levelKey = `${state.level.id}:${state.level.name}:${state.level.width}x${state.level.height}`;
    if (!this.lightmap || this.lightmap.levelId !== levelKey) {
      this.lightmap = buildLevelLightmap(state.level);
    }
    const lm = this.lightmap;

    this.ensureFramebuffer(width, height);
    const fbW = this.fbW;
    const fbH = this.fbH;
    const pixels = this.fbPixels!;

    const camX = cameraOverride ? cameraOverride.x : state.player.x;
    const camY = cameraOverride ? cameraOverride.y : state.player.y;
    const camAngle = cameraOverride ? cameraOverride.angle : state.player.angle;

    // Smooth sub-pixel camera shake & walking head-bob (no harsh integer snapping)
    const shakeAmp = cameraOverride ? 0 : state.trauma * state.trauma * 10;
    const shakeX = shakeAmp > 0.08 ? Math.sin(state.elapsedSeconds * 57) * shakeAmp : 0;
    const shakeY = shakeAmp > 0.08 ? Math.cos(state.elapsedSeconds * 63) * shakeAmp : 0;
    const walkBobY = cameraOverride
      ? 0
      : Math.sin(state.player.bobPhase * 2) * state.player.bobAmount * 5.5;

    const scaleToFbY = fbH / height;
    const horizonFb = fbH * 0.5 + (shakeY + walkBobY) * scaleToFbY;
    const horizonY = height * 0.5 + shakeY + walkBobY;

    // Camera basis vectors (classic 66° FOV)
    const dirX = Math.cos(camAngle);
    const dirY = Math.sin(camAngle);
    const fovPlane = 0.66;
    const planeX = -dirY * fovPlane;
    const planeY = dirX * fovPlane;

    // Theme-matched exponential atmospheric depth fog color
    const isBunker = state.level.theme === 'bunker';
    const fogR = isBunker ? 13 : 16;
    const fogG = isBunker ? 19 : 17;
    const fogB = isBunker ? 29 : 21;
    const fogDensity = isBunker ? 0.095 : 0.105;

    // Collect live dynamic colored lights (muzzle flash, flying rockets, explosions, boss glow)
    const dynLights = this.dynamicLights;
    collectDynamicLights(state, camX, camY, camAngle, Boolean(cameraOverride), dynLights);
    const numDyn = dynLights.length;

    const floorTex = isBunker ? hd.floors.bunker : hd.floors.stone;
    const ceilTex = isBunker ? hd.ceilings.bunker : hd.ceilings.stone;
    const fData = floorTex.data;
    const fSize = floorTex.size;
    const fMask = floorTex.mask;
    const fShift = floorTex.shift;
    const cData = ceilTex.data;
    const cSize = ceilTex.size;
    const cMask = ceilTex.mask;
    const cShift = ceilTex.shift;

    const rayDirX0 = dirX - planeX;
    const rayDirY0 = dirY - planeY;
    const rayDirX1 = dirX + planeX;
    const rayDirY1 = dirY + planeY;
    const invFbW = 1 / fbW;

    const lmTmp: [number, number, number] = [0.6, 0.6, 0.6];
    const lmSpanR = this.lmSpanR;
    const lmSpanG = this.lmSpanG;
    const lmSpanB = this.lmSpanB;

    const floorPosZ = fbH * 0.525; // Matches wallBottom = horizonFb + baseUnitH * 0.5
    const ceilPosZ = fbH * 0.735;  // Matches drawStart  = horizonFb - baseUnitH * 0.7 (20% taller walls)
    const horizonRow = Math.max(0, Math.min(fbH - 1, Math.floor(horizonFb)));

    // =========================================================================
    // 1. PERSPECTIVE-EXACT TEXTURED FLOOR & VAULTED CEILING CASTING
    //    with shadow-accurate corridor lightmap, glowing ceiling lamp fixtures,
    //    dynamic colored point lights, and smooth exponential depth fog!
    // =========================================================================
    const lmW = lm.width;
    const lmH = lm.height;
    const lampTiles = lm.lampTiles;
    const lampGlowR = isBunker ? 215 : 255;
    const lampGlowG = isBunker ? 240 : 226;
    const lampGlowB = isBunker ? 255 : 168;

    // 1A. Textured Floor (rows below horizon)
    for (let y = horizonRow; y < fbH; y++) {
      const p = y + 0.5 - horizonFb;
      const rowDist = p > 0.25 ? floorPosZ / p : 40;
      const fog = 1 - Math.exp(-rowDist * fogDensity);
      const invFog = 1 - fog;
      const fogAddR = fogR * fog;
      const fogAddG = fogG * fog;
      const fogAddB = fogB * fog;

      const stepX = (rowDist * (rayDirX1 - rayDirX0)) * invFbW;
      const stepY = (rowDist * (rayDirY1 - rayDirY0)) * invFbW;
      let fx = camX + rowDist * rayDirX0;
      let fy = camY + rowDist * rayDirY0;

      // Sample static + dynamic lighting every 4 pixels along the scanline and interpolate smoothly
      const blocks = Math.ceil(fbW / 4);
      for (let b = 0; b <= blocks; b++) {
        const bx = camX + rowDist * rayDirX0 + stepX * (b * 4);
        const by = camY + rowDist * rayDirY0 + stepY * (b * 4);
        sampleLightmap(lm, bx, by, lmTmp);
        let lr = lmTmp[0];
        let lg = lmTmp[1];
        let lb = lmTmp[2];
        for (let d = 0; d < numDyn; d++) {
          const dl = dynLights[d];
          const dx = bx - dl.x;
          const dy = by - dl.y;
          const dSq = dx * dx + dy * dy;
          if (dSq < dl.radius * dl.radius) {
            const att = 1 - dSq * dl.invRadiusSq;
            const fall = att * att;
            lr += dl.r * fall;
            lg += dl.g * fall;
            lb += dl.b * fall;
          }
        }
        lmSpanR[b] = lr;
        lmSpanG[b] = lg;
        lmSpanB[b] = lb;
      }

      let pixIdx = y * fbW * 4;
      for (let x = 0; x < fbW; x++) {
        const bIdx = x >> 2;
        const bt = (x & 3) * 0.25;
        const lr = lmSpanR[bIdx] + (lmSpanR[bIdx + 1] - lmSpanR[bIdx]) * bt;
        const lg = lmSpanG[bIdx] + (lmSpanG[bIdx + 1] - lmSpanG[bIdx]) * bt;
        const lb = lmSpanB[bIdx] + (lmSpanB[bIdx + 1] - lmSpanB[bIdx]) * bt;

        const tx = Math.floor(fx * fSize) & fMask;
        const ty = Math.floor(fy * fSize) & fMask;
        const tIdx = ((ty << fShift) | tx) << 2;

        const r = fData[tIdx] * lr * invFog + fogAddR;
        const g = fData[tIdx + 1] * lg * invFog + fogAddG;
        const b = fData[tIdx + 2] * lb * invFog + fogAddB;

        pixels[pixIdx] = r > 255 ? 255 : r;
        pixels[pixIdx + 1] = g > 255 ? 255 : g;
        pixels[pixIdx + 2] = b > 255 ? 255 : b;
        pixels[pixIdx + 3] = 255;

        pixIdx += 4;
        fx += stepX;
        fy += stepY;
      }
    }

    // 1B. Textured Vaulted/Bunker Ceiling + Glowing Recessed Lamp Fixtures (rows above horizon)
    for (let y = 0; y < horizonRow; y++) {
      const p = horizonFb - (y + 0.5);
      const rowDist = p > 0.25 ? ceilPosZ / p : 40;
      const fog = 1 - Math.exp(-rowDist * (fogDensity * 1.08));
      const invFog = 1 - fog;
      const fogAddR = fogR * fog;
      const fogAddG = fogG * fog;
      const fogAddB = fogB * fog;

      const stepX = (rowDist * (rayDirX1 - rayDirX0)) * invFbW;
      const stepY = (rowDist * (rayDirY1 - rayDirY0)) * invFbW;
      let cx = camX + rowDist * rayDirX0;
      let cy = camY + rowDist * rayDirY0;

      const blocks = Math.ceil(fbW / 4);
      for (let b = 0; b <= blocks; b++) {
        const bx = camX + rowDist * rayDirX0 + stepX * (b * 4);
        const by = camY + rowDist * rayDirY0 + stepY * (b * 4);
        sampleLightmap(lm, bx, by, lmTmp);
        let lr = lmTmp[0] * 0.88;
        let lg = lmTmp[1] * 0.88;
        let lb = lmTmp[2] * 0.88;
        for (let d = 0; d < numDyn; d++) {
          const dl = dynLights[d];
          const dx = bx - dl.x;
          const dy = by - dl.y;
          const dSq = dx * dx + dy * dy;
          if (dSq < dl.radius * dl.radius) {
            const att = 1 - dSq * dl.invRadiusSq;
            const fall = att * att * 0.85;
            lr += dl.r * fall;
            lg += dl.g * fall;
            lb += dl.b * fall;
          }
        }
        lmSpanR[b] = lr;
        lmSpanG[b] = lg;
        lmSpanB[b] = lb;
      }

      let pixIdx = y * fbW * 4;
      for (let x = 0; x < fbW; x++) {
        const cellX = Math.floor(cx);
        const cellY = Math.floor(cy);
        const fracX = cx - cellX;
        const fracY = cy - cellY;

        // Check if this ceiling cell has a glowing recessed corridor lamp fixture
        let isLampGlow = 0;
        if (
          cellX >= 0 &&
          cellY >= 0 &&
          cellX < lmW &&
          cellY < lmH &&
          lampTiles[cellY * lmW + cellX] === 1
        ) {
          const dx = fracX - 0.5;
          const dy = fracY - 0.5;
          const distSq = dx * dx + dy * dy;
          if (distSq < 0.036) {
            isLampGlow = 1 - distSq / 0.036;
          }
        }

        if (isLampGlow > 0) {
          const core = Math.min(1, isLampGlow * 1.6);
          const glowInv = 1 - fog * 0.72;
          const r = (lampGlowR * (0.65 + core * 0.5)) * glowInv + fogR * (1 - glowInv);
          const g = (lampGlowG * (0.65 + core * 0.5)) * glowInv + fogG * (1 - glowInv);
          const b = (lampGlowB * (0.65 + core * 0.5)) * glowInv + fogB * (1 - glowInv);
          pixels[pixIdx] = r > 255 ? 255 : r;
          pixels[pixIdx + 1] = g > 255 ? 255 : g;
          pixels[pixIdx + 2] = b > 255 ? 255 : b;
          pixels[pixIdx + 3] = 255;
        } else {
          const bIdx = x >> 2;
          const bt = (x & 3) * 0.25;
          const lr = lmSpanR[bIdx] + (lmSpanR[bIdx + 1] - lmSpanR[bIdx]) * bt;
          const lg = lmSpanG[bIdx] + (lmSpanG[bIdx + 1] - lmSpanG[bIdx]) * bt;
          const lb = lmSpanB[bIdx] + (lmSpanB[bIdx + 1] - lmSpanB[bIdx]) * bt;

          const tx = Math.floor(fracX * cSize) & cMask;
          const ty = Math.floor(fracY * cSize) & cMask;
          const tIdx = ((ty << cShift) | tx) << 2;

          const r = cData[tIdx] * lr * invFog + fogAddR;
          const g = cData[tIdx + 1] * lg * invFog + fogAddG;
          const b = cData[tIdx + 2] * lb * invFog + fogAddB;

          pixels[pixIdx] = r > 255 ? 255 : r;
          pixels[pixIdx + 1] = g > 255 ? 255 : g;
          pixels[pixIdx + 2] = b > 255 ? 255 : b;
          pixels[pixIdx + 3] = 255;
        }

        pixIdx += 4;
        cx += stepX;
        cy += stepY;
      }
    }

    // =========================================================================
    // 2. 1-PIXEL PER-COLUMN HD WALL RAYCASTER
    //    with 256x256 bilinear-filtered textures, concave-corner & contact AO,
    //    real corridor lightmap + dynamic colored lights, wall blood decals,
    //    and exponential depth fog!
    // =========================================================================
    const activeDecals: ActiveColumnDecal[] = [];
    const wallLight: [number, number, number] = [0.7, 0.7, 0.7];

    for (let col = 0; col < fbW; col++) {
      const cameraX = (2 * (col + 0.5)) * invFbW - 1;
      const rayDirX = dirX + planeX * cameraX;
      const rayDirY = dirY + planeY * cameraX;

      const hit = castRay(
        state.level,
        state.doors,
        camX,
        camY,
        rayDirX,
        rayDirY,
        36
      );
      const dist = hit.perpWallDist;
      this.zBuffer[col] = dist;

      // Preserve exact 20% taller wall proportions
      const baseUnitH = (fbH * 1.05) / dist;
      const lineHeight = baseUnitH * 1.2;
      const wallBottomF = horizonFb + baseUnitH * 0.5;
      const drawStartF = wallBottomF - lineHeight;

      const yStart = Math.max(0, Math.floor(drawStartF));
      const yEnd = Math.min(fbH - 1, Math.floor(wallBottomF));
      if (yEnd < yStart) continue;

      let tex = hd.walls[hit.tile] ?? hd.walls[TileType.StoneWall];
      if (hit.tile === TileType.ExitSwitch && state.exitActivated) {
        tex = hd.exitActive;
      } else if (hit.isDoorJamb && !hit.isDoorFace) {
        tex = hd.doorJamb;
      }

      // Compute exact world hit position shifted slightly into the open air face
      // for accurate static lightmap + dynamic colored point-light sampling!
      const hitWX = camX + rayDirX * dist;
      const hitWY = camY + rayDirY * dist;
      let normX = 0;
      let normY = 0;
      if (hit.face === 0) normX = -1;
      else if (hit.face === 1) normX = 1;
      else if (hit.face === 2) normY = -1;
      else normY = 1;

      const sampleWX = hitWX + normX * 0.22;
      const sampleWY = hitWY + normY * 0.22;
      sampleLightmap(lm, sampleWX, sampleWY, wallLight);

      // Realistic 4-way subtle directional shading (never harsh flat black/white sides)
      const faceShade =
        hit.face === 0 ? 1.03 : hit.face === 1 ? 0.93 : hit.face === 2 ? 0.87 : 0.96;

      // Concave wall-to-wall corner Ambient Occlusion (2 cheap neighbor checks per column!)
      let cornerAo = 1.0;
      const airX = hit.mapX + normX;
      const airY = hit.mapY + normY;
      if (hit.isDoorFace) {
        // Recessed blast door pocket shadow on left & right door edges
        if (hit.texU < 0.12) {
          cornerAo *= 1 - 0.32 * (1 - hit.texU / 0.12);
        } else if (hit.texU > 0.88) {
          cornerAo *= 1 - 0.32 * ((hit.texU - 0.88) / 0.12);
        }
        cornerAo *= 0.92;
      } else {
        const leftSolid =
          hit.side === 0
            ? isWallTile(getTileAt(state.level, airX, airY - 1))
            : isWallTile(getTileAt(state.level, airX - 1, airY));
        const rightSolid =
          hit.side === 0
            ? isWallTile(getTileAt(state.level, airX, airY + 1))
            : isWallTile(getTileAt(state.level, airX + 1, airY));

        if (leftSolid && hit.texU < 0.22) {
          const t = 1 - hit.texU / 0.22;
          cornerAo *= 1 - 0.34 * t * t;
        }
        if (rightSolid && hit.texU > 0.78) {
          const t = (hit.texU - 0.78) / 0.22;
          cornerAo *= 1 - 0.34 * t * t;
        }
      }

      // Accumulate dynamic colored point lights at this wall column
      let litR = wallLight[0];
      let litG = wallLight[1];
      let litB = wallLight[2];
      for (let d = 0; d < numDyn; d++) {
        const dl = dynLights[d];
        const dx = hitWX - dl.x;
        const dy = hitWY - dl.y;
        const dSq = dx * dx + dy * dy;
        if (dSq < dl.radius * dl.radius) {
          // Subtle Lambertian normal weighting so front-facing walls catch brighter glow
          const invD = 1 / Math.max(0.2, Math.sqrt(dSq));
          const ndotl = Math.max(0.25, -(dx * normX + dy * normY) * invD);
          const att = 1 - dSq * dl.invRadiusSq;
          const fall = att * att * (0.45 + 0.55 * ndotl);
          litR += dl.r * fall;
          litG += dl.g * fall;
          litB += dl.b * fall;
        }
      }

      // Exponential depth fog matching floor & ceiling seamlessly
      const fog = 1 - Math.exp(-dist * fogDensity);
      const invFog = 1 - fog;
      const colR = litR * faceShade * cornerAo * invFog;
      const colG = litG * faceShade * cornerAo * invFog;
      const colB = litB * faceShade * cornerAo * invFog;
      const fogAddR = fogR * fog;
      const fogAddG = fogG * fog;
      const fogAddB = fogB * fog;

      // Prepare any active wall blood splatter decals intersecting this column
      activeDecals.length = 0;
      if (!hit.isDoorFace && state.wallDecals.size > 0) {
        const faceList: WallDecal[] | undefined = state.wallDecals.get(
          wallFaceKey(hit.mapX, hit.mapY, hit.face)
        );
        if (faceList && faceList.length > 0) {
          for (let di = 0; di < faceList.length; di++) {
            const dec = faceList[di];
            const localU = (hit.texU - (dec.u - dec.size * 0.5)) / dec.size;
            if (localU < 0 || localU >= 1) continue;
            const dTex = hd.decals[dec.kind][dec.variant];
            const dripGrow = Math.min(1, dec.age / 3.2) * dec.dripLength;
            const rawH = lineHeight * (dec.size * 0.92 + dripGrow);
            const rawTop = drawStartF + lineHeight * (dec.v - dec.size * 0.44);
            if (rawH > 0.5) {
              activeDecals.push({
                tex: dTex,
                srcX: Math.min(dTex.size - 1, Math.floor(localU * dTex.size)),
                rawTop,
                rawH,
              });
            }
          }
        }
      }
      const hasDecals = activeDecals.length > 0;

      // Smooth 2D Bilinear Wall Texel Sampling (horizontal + vertical interpolation!)
      const wData = tex.data;
      const wSize = tex.size;
      const wMask = tex.mask;
      const wShift = tex.shift;

      const exactU = hit.texU * (wSize - 1);
      const tx0 = Math.floor(exactU) & wMask;
      const tx1 = Math.min(wSize - 1, tx0 + 1);
      const fx = exactU - Math.floor(exactU);
      const ifx = 1 - fx;

      const invLineH = 1 / Math.max(1, lineHeight);
      const useVerticalBilinear = dist < 4.5;

      for (let y = yStart; y <= yEnd; y++) {
        const vNorm = (y + 0.5 - drawStartF) * invLineH;
        const clampedV = vNorm < 0 ? 0 : vNorm > 1 ? 1 : vNorm;

        // Vertical wall-floor & wall-ceiling contact Ambient Occlusion!
        let vAo = 1.0;
        if (clampedV > 0.86) {
          const t = (clampedV - 0.86) / 0.14;
          vAo = 1 - 0.34 * t * t;
        } else if (clampedV < 0.11) {
          const t = (0.11 - clampedV) / 0.11;
          vAo = 1 - 0.24 * t * t;
        }

        const exactV = clampedV * (wSize - 1);
        const ty0 = Math.floor(exactV) & wMask;

        let tr: number;
        let tg: number;
        let tb: number;

        if (useVerticalBilinear) {
          const ty1 = Math.min(wSize - 1, ty0 + 1);
          const fy = exactV - Math.floor(exactV);
          const ify = 1 - fy;

          const row0 = ty0 << wShift;
          const row1 = ty1 << wShift;
          const i00 = (row0 | tx0) << 2;
          const i10 = (row0 | tx1) << 2;
          const i01 = (row1 | tx0) << 2;
          const i11 = (row1 | tx1) << 2;

          const w00 = ifx * ify;
          const w10 = fx * ify;
          const w01 = ifx * fy;
          const w11 = fx * fy;

          tr = wData[i00] * w00 + wData[i10] * w10 + wData[i01] * w01 + wData[i11] * w11;
          tg = wData[i00 + 1] * w00 + wData[i10 + 1] * w10 + wData[i01 + 1] * w01 + wData[i11 + 1] * w11;
          tb = wData[i00 + 2] * w00 + wData[i10 + 2] * w10 + wData[i01 + 2] * w01 + wData[i11 + 2] * w11;
        } else {
          const row0 = ty0 << wShift;
          const i00 = (row0 | tx0) << 2;
          const i10 = (row0 | tx1) << 2;
          tr = wData[i00] * ifx + wData[i10] * fx;
          tg = wData[i00 + 1] * ifx + wData[i10 + 1] * fx;
          tb = wData[i00 + 2] * ifx + wData[i10 + 2] * fx;
        }

        // Composite perspective-exact zombie wall blood splatter decals BEFORE lighting & fog!
        if (hasDecals) {
          for (let di = 0; di < activeDecals.length; di++) {
            const ad = activeDecals[di];
            const dv = (y - ad.rawTop) / ad.rawH;
            if (dv < 0 || dv >= 1) continue;
            const dSize = ad.tex.size;
            const sy = Math.min(dSize - 1, Math.floor(dv * dSize));
            const dIdx = (sy * dSize + ad.srcX) << 2;
            const da = ad.tex.data[dIdx + 3] / 255;
            if (da > 0.02) {
              const invA = 1 - da;
              tr = tr * invA + ad.tex.data[dIdx] * da;
              tg = tg * invA + ad.tex.data[dIdx + 1] * da;
              tb = tb * invA + ad.tex.data[dIdx + 2] * da;
            }
          }
        }

        const outR = tr * colR * vAo + fogAddR;
        const outG = tg * colG * vAo + fogAddG;
        const outB = tb * colB * vAo + fogAddB;

        const pIdx = (y * fbW + col) << 2;
        pixels[pIdx] = outR > 255 ? 255 : outR;
        pixels[pIdx + 1] = outG > 255 ? 255 : outG;
        pixels[pIdx + 2] = outB > 255 ? 255 : outB;
        pixels[pIdx + 3] = 255;
      }
    }

    // Blit the completed smooth lit 3D world framebuffer onto the display canvas in 1 draw call!
    this.fbCtx!.putImageData(this.fbImage!, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (Math.abs(shakeX) > 0.1) {
      ctx.fillStyle = `rgb(${fogR},${fogG},${fogB})`;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(this.fbCanvas!, shakeX, 0, width, height);
    ctx.restore();

    // =========================================================================
    // 3. COLLECT & DEPTH-SORT HIGH-RES 8-ANGLE SPRITES (with Smooth Fog Integration)
    // =========================================================================
    this.spriteList.length = 0;

    for (const item of state.pickups) {
      if (item.collected) continue;
      const dx = item.x - camX;
      const dy = item.y - camY;
      this.spriteList.push({
        x: item.x,
        y: item.y,
        distSq: dx * dx + dy * dy,
        canvas: atlas.pickups[item.kind],
        scale: 0.44,
        vOffset: 0.28,
        smooth: false,
        applyFog: true,
      });
    }

    for (const enemy of state.enemies) {
      const dx = enemy.x - camX;
      const dy = enemy.y - camY;
      const pose = selectEnemyPose(
        enemy.state,
        enemy.stateTimer,
        enemy.animTime,
        enemy.kind === 'zombie'
      );
      const dir = selectEnemyDirection(
        enemy.x,
        enemy.y,
        enemy.angle,
        camX,
        camY
      );
      const spriteCanvas = atlas.getEnemySprite(
        enemy.kind,
        pose,
        dir,
        enemy.hitFlashTimer > 0
      );
      const isBoss = enemy.kind === 'boss';
      this.spriteList.push({
        x: enemy.x,
        y: enemy.y,
        distSq: dx * dx + dy * dy,
        canvas: spriteCanvas,
        scale: isBoss
          ? 1.16
          : enemy.kind === 'enforcer'
            ? 0.85
            : enemy.kind === 'zombie'
              ? 0.76
              : 0.77,
        vOffset: isBoss ? -0.01 : enemy.kind === 'enforcer' ? 0.125 : 0.145,
        hpRatio:
          enemy.state !== 'dead' &&
          enemy.state !== 'dying' &&
          enemy.hp < enemy.maxHp
            ? enemy.hp / enemy.maxHp
            : undefined,
        windupGlow: enemy.state === 'windup',
        bossPhase:
          isBoss && enemy.state !== 'dead' && enemy.state !== 'dying'
            ? enemy.bossPhase
            : undefined,
        smooth: true,
        applyFog: enemy.hitFlashTimer <= 0,
      });
    }

    // Flying 3D rocket projectiles (emissive — no fog darkening)
    for (const proj of state.projectiles) {
      const dx = proj.x - camX;
      const dy = proj.y - camY;
      this.spriteList.push({
        x: proj.x,
        y: proj.y,
        distSq: dx * dx + dy * dy,
        canvas: atlas.rocketMissile,
        scale: 0.34,
        vOffset: 0.04,
        smooth: false,
        applyFog: false,
      });
    }

    // 3-stage billowing Freedoom rocket explosions (emissive)
    for (const exp of state.explosions) {
      const dx = exp.x - camX;
      const dy = exp.y - camY;
      const prog = Math.min(0.999, Math.max(0, exp.age / Math.max(0.01, exp.duration)));
      const frameIdx = prog < 0.3 ? 0 : prog < 0.65 ? 1 : 2;
      this.spriteList.push({
        x: exp.x,
        y: exp.y,
        distSq: dx * dx + dy * dy,
        canvas: atlas.rocketExplosion[frameIdx],
        scale: 0.85 + prog * 0.45,
        vOffset: 0.02,
        smooth: false,
        applyFog: false,
      });
    }

    this.spriteList.sort((a, b) => b.distSq - a.distSq);

    const invDet = 1.0 / (planeX * dirY - dirX * planeY);
    const fbToDisplayX = width / fbW;

    for (const sp of this.spriteList) {
      const relX = sp.x - camX;
      const relY = sp.y - camY;
      const transformX = invDet * (dirY * relX - dirX * relY);
      const transformY = invDet * (-planeY * relX + planeX * relY);

      if (transformY <= 0.18) continue;

      const spriteScreenX = (width * 0.5) * (1 + transformX / transformY);
      const baseH = Math.abs((height * 1.05) / transformY);
      const drawH = baseH * sp.scale;
      const drawW = drawH;
      const vShift = baseH * sp.vOffset;

      const drawStartY = horizonY - drawH * 0.5 + vShift;
      const drawStartX = spriteScreenX - drawW * 0.5;

      const startCol = Math.max(0, Math.floor((drawStartX / width) * fbW));
      const endCol = Math.min(fbW - 1, Math.ceil(((drawStartX + drawW) / width) * fbW));

      // Distance-matched atmospheric depth fog on non-emissive sprites
      let drawCanvas = sp.canvas;
      if (sp.applyFog && transformY > 2.4) {
        const spFog = (1 - Math.exp(-(transformY - 1.6) * (fogDensity * 0.88))) * 0.82;
        if (spFog > 0.06) {
          drawCanvas = this.getFoggedSprite(sp.canvas, spFog, fogR, fogG, fogB);
        }
      }

      const srcW = drawCanvas.width;
      const srcH = drawCanvas.height;

      ctx.imageSmoothingEnabled = Boolean(sp.smooth);
      if (sp.smooth) {
        ctx.imageSmoothingQuality = 'high';
      }

      let anyVisible = false;
      let col = startCol;
      while (col <= endCol) {
        if (transformY >= this.zBuffer[col]) {
          col++;
          continue;
        }
        const spanStart = col;
        while (col <= endCol && transformY < this.zBuffer[col]) {
          col++;
        }
        const spanEnd = col - 1;

        const dstX = Math.max(drawStartX, spanStart * fbToDisplayX);
        const dstRight = Math.min(drawStartX + drawW, (spanEnd + 1) * fbToDisplayX);
        const dstSliceW = dstRight - dstX;
        if (dstSliceW <= 0) continue;

        const u0 = (dstX - drawStartX) / Math.max(1, drawW);
        const u1 = (dstRight - drawStartX) / Math.max(1, drawW);
        const srcX = u0 * srcW;
        const srcSliceW = Math.max(0.5, (u1 - u0) * srcW);

        anyVisible = true;
        ctx.drawImage(
          drawCanvas,
          srcX,
          0,
          srcSliceW,
          srcH,
          dstX + shakeX,
          drawStartY,
          dstSliceW,
          drawH
        );
      }

      // Iron Overlord Phase 2/3 Overdrive & Critical Enrage heat aura
      if (anyVisible && sp.bossPhase && sp.bossPhase >= 2 && transformY < 13) {
        const pulse = 0.22 + Math.sin(state.elapsedSeconds * (sp.bossPhase === 3 ? 11 : 6)) * 0.1;
        const auraR = Math.max(24, drawW * 0.56);
        const cx = spriteScreenX + shakeX;
        const cy = drawStartY + drawH * 0.44;
        const aura = ctx.createRadialGradient(cx, cy, auraR * 0.12, cx, cy, auraR);
        if (sp.bossPhase >= 3) {
          aura.addColorStop(0, `rgba(255, 220, 120, ${(pulse * 1.15).toFixed(2)})`);
          aura.addColorStop(0.5, `rgba(239, 68, 68, ${pulse.toFixed(2)})`);
          aura.addColorStop(1, 'rgba(220, 38, 38, 0)');
        } else {
          aura.addColorStop(0, `rgba(251, 191, 36, ${(pulse * 0.85).toFixed(2)})`);
          aura.addColorStop(0.55, `rgba(249, 115, 22, ${(pulse * 0.7).toFixed(2)})`);
          aura.addColorStop(1, 'rgba(234, 88, 12, 0)');
        }
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Crisp diegetic enemy & boss health bar above damaged targets
      const isBossSprite = sp.bossPhase !== undefined;
      if (
        anyVisible &&
        sp.hpRatio !== undefined &&
        transformY < (isBossSprite ? 16.5 : 10.5)
      ) {
        const barW = isBossSprite
          ? Math.max(54, Math.min(126, Math.floor(drawW * 0.56)))
          : Math.max(28, Math.min(76, Math.floor(drawW * 0.44)));
        const barH = isBossSprite ? 7 : 5;
        const bx = Math.round(spriteScreenX - barW / 2 + shakeX);
        const by = Math.max(12, Math.round(drawStartY) - (isBossSprite ? 12 : 10));
        ctx.fillStyle = 'rgba(10, 12, 16, 0.88)';
        ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
        ctx.fillStyle = isBossSprite
          ? '#f59e0b'
          : sp.hpRatio > 0.45
            ? '#ef4444'
            : '#f59e0b';
        ctx.fillRect(bx, by, Math.round(barW * sp.hpRatio), barH);
      }

      if (anyVisible && sp.windupGlow && transformY < 11) {
        const cx = Math.round(spriteScreenX + shakeX);
        const cy = Math.max(16, Math.round(drawStartY) - 16);
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(cx - 2, cy - 8, 4, 7);
        ctx.fillRect(cx - 2, cy + 1, 4, 3);
      }
    }

    // =========================================================================
    // 4. 3D PROJECTED POOLED PARTICLES (Sparks, Smoke & Blood Bursts)
    // =========================================================================
    for (const pt of state.particles) {
      if (!pt.active) continue;
      const relX = pt.x - camX;
      const relY = pt.y - camY;
      const transformX = invDet * (dirY * relX - dirX * relY);
      const transformY = invDet * (-planeY * relX + planeX * relY);
      if (transformY <= 0.15) continue;

      const sx = (width * 0.5) * (1 + transformX / transformY);
      const col = Math.floor((sx / width) * fbW);
      if (col < 0 || col >= fbW || transformY >= this.zBuffer[col]) continue;

      const baseH = (height * 1.05) / transformY;
      const sy = horizonY + (0.5 - pt.z) * baseH;
      const pSize = Math.min(24, Math.max(2.5, (pt.size * height) / transformY));

      ctx.globalAlpha = Math.max(0, Math.min(1, pt.life / pt.maxLife));
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(sx + shakeX, sy, pSize * 0.52, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Subtle cinematic edge vignette for atmospheric depth (non-obstructive)
    const edgeVig = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      Math.min(width, height) * 0.38,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    edgeVig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    edgeVig.addColorStop(1, 'rgba(4, 6, 10, 0.34)');
    ctx.fillStyle = edgeVig;
    ctx.fillRect(0, 0, width, height);

    // =========================================================================
    // 5. AUTHENTIC FREEDOOM FIRST-PERSON WEAPON VIEWMODEL
    // =========================================================================
    if (!cameraOverride?.hideWeapon) {
      const p = state.player;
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
      const recoilY =
        p.recoilOffset *
        (p.activeWeapon === 'rocket' ? 14 : p.activeWeapon === 'shotgun' ? 12 : 8.5);

      let reloadDipY = 0;
      if (p.weaponPhase === 'reloading' && p.weaponDuration > 0 && p.activeWeapon !== 'shotgun') {
        const prog = 1 - Math.max(0, p.weaponTimer) / p.weaponDuration;
        reloadDipY = Math.sin(prog * Math.PI) * 12;
      }

      const wx = Math.round(width * 0.5 - drawW * 0.5 + bobX + shakeX * 0.55);
      const wy = Math.round(
        height - drawH + 6 + idleBreathY + bobY + recoilY + reloadDipY
      );

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(wSprite, wx, wy, drawW, drawH);
      ctx.restore();

      // Dynamic warm radial muzzle flash lighting around barrel
      if (p.muzzleFlashTimer > 0) {
        const maxFlash =
          p.activeWeapon === 'rocket'
            ? 0.16
            : p.activeWeapon === 'shotgun'
              ? 0.115
              : 0.085;
        const strength = Math.min(1, p.muzzleFlashTimer / maxFlash);
        const muzzleX = width * 0.5 + bobX;
        const muzzleY = height * 0.70;
        const glow = ctx.createRadialGradient(
          muzzleX,
          muzzleY,
          8,
          muzzleX,
          muzzleY,
          Math.max(width, height) *
            (p.activeWeapon === 'rocket'
              ? 0.78
              : p.activeWeapon === 'shotgun'
                ? 0.68
                : 0.52)
        );
        glow.addColorStop(
          0,
          `rgba(255, 224, 130, ${(strength * (p.activeWeapon === 'rocket' ? 0.36 : p.activeWeapon === 'shotgun' ? 0.3 : 0.22)).toFixed(3)})`
        );
        glow.addColorStop(
          0.45,
          `rgba(251, 146, 60, ${(strength * (p.activeWeapon === 'rocket' ? 0.2 : p.activeWeapon === 'shotgun' ? 0.14 : 0.1)).toFixed(3)})`
        );
        glow.addColorStop(1, 'rgba(251, 146, 60, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, height);
      }

      // Red damage flash vignette & low-HP peripheral pulse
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

      // Crisp center crosshair hit-marker X confirmation when bullets/pellets connect
      if (p.hitMarkerTimer > 0) {
        const alpha = Math.min(1, p.hitMarkerTimer / 0.11);
        const cx = Math.round(width * 0.5);
        const cy = Math.round(height * 0.5);
        const inner = 5;
        const outer = 11;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 210, 76, ${alpha.toFixed(2)})`;
        ctx.lineWidth = 2;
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
        ctx.restore();
      }
    }
  }

  public renderMinimap(
    ctx: CanvasRenderingContext2D,
    size: number,
    state: GameState
  ): void {
    const level = state.level;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = 'rgba(12, 16, 22, 0.88)';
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
          ctx.fillStyle = state.explored[y * level.width + x]
            ? '#232a36'
            : '#141922';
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

    // Living enemies & subtle facing tick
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
}
