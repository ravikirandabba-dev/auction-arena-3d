import * as THREE from 'three';
import { drawFranchiseBadgeOrLogo, getReadableTextColor } from '../branding/franchiseLogos';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

let cachedDarkCarpet: PbrTextureSet | null = null;
let cachedApronCarpet: PbrTextureSet | null = null;
let cachedUpholstery: PbrTextureSet | null = null;
let cachedStudioWall: PbrTextureSet | null = null;
let cachedStageDeck: PbrTextureSet | null = null;
let cachedDocumentTex: THREE.CanvasTexture | null = null;

function configureTiledTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Dark studio-grade convention hall carpet (matching Reference Image 2 floor under booths).
 */
export function getDarkArenaCarpetTextures(): PbrTextureSet {
  if (cachedDarkCarpet) return cachedDarkCarpet;

  const size = 1024;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  ctx.fillStyle = '#181a22';
  ctx.fillRect(0, 0, size, size);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 42000; i++) {
    const x = (i * 193) % size;
    const y = (i * 317) % size;
    const light = i % 3 === 0;
    ctx.fillStyle = light ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.12)';
    ctx.fillRect(x, y, 2, 2);

    bCtx.fillStyle = light ? '#9a9a9a' : '#656565';
    bCtx.fillRect(x, y, 2, 2);
  }

  // Subtle architectural tile seams
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
  ctx.lineWidth = 2;
  for (let g = 0; g < size; g += 256) {
    ctx.beginPath();
    ctx.moveTo(g, 0);
    ctx.lineTo(g, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, g);
    ctx.lineTo(size, g);
    ctx.stroke();
  }

  cachedDarkCarpet = {
    map: configureTiledTexture(colorCanvas, 16, 16, true),
    roughnessMap: configureTiledTexture(bumpCanvas, 16, 16, false),
    bumpMap: configureTiledTexture(bumpCanvas, 16, 16, false),
  };
  return cachedDarkCarpet;
}

/**
 * Light warm taupe-stone woven carpet for the curved apron in front of the stage (Reference Image 2).
 */
export function getStageApronCarpetTextures(): PbrTextureSet {
  if (cachedApronCarpet) return cachedApronCarpet;

  const size = 1024;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  ctx.fillStyle = '#9c8b7a';
  ctx.fillRect(0, 0, size, size);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#888888';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 36000; i++) {
    const x = (i * 179) % size;
    const y = (i * 251) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,250,242,0.06)' : 'rgba(60,48,38,0.06)';
    ctx.fillRect(x, y, 3, 2);

    bCtx.fillStyle = i % 2 === 0 ? '#a4a4a4' : '#6c6c6c';
    bCtx.fillRect(x, y, 3, 2);
  }

  cachedApronCarpet = {
    map: configureTiledTexture(colorCanvas, 6, 4, true),
    roughnessMap: configureTiledTexture(bumpCanvas, 6, 4, false),
    bumpMap: configureTiledTexture(bumpCanvas, 6, 4, false),
  };
  return cachedApronCarpet;
}

/**
 * Fine woven upholstery fabric texture for curved booth enclosures and banquet chairs.
 */
export function getUpholsteredFabricTextures(): PbrTextureSet {
  if (cachedUpholstery) return cachedUpholstery;

  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 3) {
    for (let x = 0; x < size; x += 3) {
      const checker = ((x + y) / 3) % 2 === 0;
      ctx.fillStyle = checker ? 'rgba(255,255,255,0.96)' : 'rgba(226,232,240,0.92)';
      ctx.fillRect(x, y, 2, 2);
      bCtx.fillStyle = checker ? '#9c9c9c' : '#646464';
      bCtx.fillRect(x, y, 2, 2);
    }
  }

  cachedUpholstery = {
    map: configureTiledTexture(colorCanvas, 6, 3, true),
    roughnessMap: configureTiledTexture(bumpCanvas, 6, 3, false),
    bumpMap: configureTiledTexture(bumpCanvas, 6, 3, false),
  };
  return cachedUpholstery;
}

/**
 * Architectural dark ribbed studio wall panels for the convention arena perimeter.
 */
export function getStudioWallTextures(): PbrTextureSet {
  if (cachedStudioWall) return cachedStudioWall;

  const size = 1024;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  ctx.fillStyle = '#1f2430';
  ctx.fillRect(0, 0, size, size);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let x = 0; x < size; x += 32) {
    ctx.fillStyle = '#171b24';
    ctx.fillRect(x, 0, 8, size);
    ctx.fillStyle = '#293040';
    ctx.fillRect(x + 8, 0, 4, size);

    bCtx.fillStyle = '#484848';
    bCtx.fillRect(x, 0, 8, size);
    bCtx.fillStyle = '#a8a8a8';
    bCtx.fillRect(x + 8, 0, 4, size);
  }

  cachedStudioWall = {
    map: configureTiledTexture(colorCanvas, 10, 2, true),
    roughnessMap: configureTiledTexture(bumpCanvas, 10, 2, false),
    bumpMap: configureTiledTexture(bumpCanvas, 10, 2, false),
  };
  return cachedStudioWall;
}

/**
 * Polished dark-slate stage deck texture with subtle metallic fleck.
 */
export function getStageDeckTextures(): PbrTextureSet {
  if (cachedStageDeck) return cachedStageDeck;

  const size = 1024;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  ctx.fillStyle = '#192234';
  ctx.fillRect(0, 0, size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = '#424242';
  rCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 18000; i++) {
    const x = (i * 149) % size;
    const y = (i * 271) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(10,15,28,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  cachedStageDeck = {
    map: configureTiledTexture(colorCanvas, 4, 2, true),
    roughnessMap: configureTiledTexture(roughCanvas, 4, 2, false),
    bumpMap: configureTiledTexture(roughCanvas, 4, 2, false),
  };
  return cachedStageDeck;
}

/**
 * High-DPI printed round tabletop texture with sweeping radial gold broadcast arcs (Reference Image 2).
 */
export function createRoundTabletopTexture(params: {
  code: string;
  primaryColor: string;
  secondaryColor: string;
  logoImg?: HTMLImageElement | null;
}): THREE.CanvasTexture {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = params.primaryColor;
  ctx.fillRect(0, 0, size, size);

  // Rich soft vignette tint
  ctx.fillStyle = 'rgba(10, 15, 28, 0.28)';
  ctx.fillRect(0, 0, size, size);

  // Sweeping metallic gold/secondary concentric geometric wave arcs along edges (Reference Image 2 style)
  for (let side = 0; side < 2; side++) {
    const originX = side === 0 ? size * 0.15 : size * 0.85;
    const originY = side === 0 ? size * 0.85 : size * 0.15;
    for (let r = 0; r < 8; r++) {
      ctx.beginPath();
      ctx.arc(originX, originY, 170 + r * 24, 0, Math.PI * 2);
      ctx.strokeStyle =
        r % 2 === 0 ? 'rgba(245, 196, 98, 0.42)' : 'rgba(255, 255, 255, 0.18)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }

  // Outer perimeter secondary pinstripe
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.485, 0, Math.PI * 2);
  ctx.strokeStyle = params.secondaryColor;
  ctx.lineWidth = 10;
  ctx.stroke();

  // Crisp medallion crest printed onto tabletop surface ahead of centerpiece drum
  if (params.logoImg) {
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.drawImage(params.logoImg, cx - 150, cy - 150, 300, 300);
    ctx.restore();
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.font = 'bold 104px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(params.code, cx, cy);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function createCenterpieceEmblemTexture(params: {
  code: string;
  primaryColor: string;
  secondaryColor: string;
  logoImg?: HTMLImageElement | null;
}): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  drawFranchiseBadgeOrLogo(ctx, params, params.logoImg ?? null, 0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createNameplateTexture(params: {
  code: string;
  name: string;
  city: string;
  primaryColor: string;
  secondaryColor: string;
  isHighest: boolean;
  isMine: boolean;
  logoImg?: HTMLImageElement | null;
}): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 180;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = params.isHighest ? params.primaryColor : '#0f172a';
  ctx.fillRect(0, 0, 640, 180);

  ctx.strokeStyle = params.isMine ? '#fbbf24' : params.secondaryColor;
  ctx.lineWidth = params.isMine ? 10 : 6;
  ctx.strokeRect(5, 5, 630, 170);

  drawFranchiseBadgeOrLogo(ctx, params, params.logoImg ?? null, 18, 22, 132, 136);

  const mainTextColor = params.isHighest ? getReadableTextColor(params.primaryColor) : '#ffffff';
  const subTextColor =
    params.isHighest && mainTextColor === '#090d16'
      ? '#1e293b'
      : params.isHighest
        ? '#fde68a'
        : '#cbd5e1';

  ctx.textAlign = 'left';
  ctx.fillStyle = mainTextColor;
  ctx.font = 'bold 31px Inter, system-ui, sans-serif';
  ctx.fillText(params.name.toUpperCase(), 170, 66, 445);

  ctx.fillStyle = subTextColor;
  ctx.font = '600 22px Inter, system-ui, sans-serif';
  ctx.fillText(
    params.isHighest
      ? 'HOLDING HIGHEST BID'
      : params.isMine
        ? `${params.city.toUpperCase()} • YOUR POD`
        : params.city.toUpperCase(),
    170,
    120,
    445
  );

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function createLaptopScreenTexture(primaryColor: string, code: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 320;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, 512, 320);
  ctx.fillStyle = primaryColor;
  ctx.fillRect(0, 0, 512, 46);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 22px Inter, sans-serif';
  ctx.fillText(`${code} • AUCTION TELEMETRY`, 18, 30);

  ctx.fillStyle = '#38bdf8';
  [90, 165, 118, 198, 142, 176].forEach((h, i) => {
    ctx.fillRect(28 + i * 44, 280 - h, 26, h);
  });
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(310, 74, 172, 62);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(310, 154, 172, 126);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function getDocumentTexture(): THREE.CanvasTexture {
  if (cachedDocumentTex) return cachedDocumentTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 340;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 340);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 36);
  ctx.fillStyle = '#cbd5e1';
  for (let y = 56; y < 310; y += 20) {
    ctx.fillRect(18, y, (y % 40 === 0 ? 180 : 210), 8);
  }
  cachedDocumentTex = new THREE.CanvasTexture(c);
  cachedDocumentTex.colorSpace = THREE.SRGBColorSpace;
  return cachedDocumentTex;
}
