import { useEffect, useState } from 'react';
import { FRANCHISES, type FranchiseConfig } from '@auction-arena/shared';

export interface ResolvedFranchiseLogo {
  url: string | null;
  image: HTMLImageElement | null;
}

const logoCache = new Map<string, Promise<ResolvedFranchiseLogo>>();
const EXTENSIONS = ['png', 'webp', 'svg'] as const;
let officialLogosEnabled = true;

export function setOfficialLogosEnabled(enabled: boolean): void {
  if (officialLogosEnabled === enabled) return;
  officialLogosEnabled = enabled;
  logoCache.clear();
}

export function areOfficialLogosEnabled(): boolean {
  return officialLogosEnabled;
}

async function probeImageUrl(url: string): Promise<HTMLImageElement | null> {
  try {
    const res = await fetch(url, { method: 'HEAD', credentials: 'include' });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || ct.includes('text/html')) {
      return null;
    }
    return await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'use-credentials';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  } catch {
    return null;
  }
}

export function loadOptionalFranchiseLogo(code: string): Promise<ResolvedFranchiseLogo> {
  if (!officialLogosEnabled) {
    return Promise.resolve({ url: null, image: null });
  }
  const key = code.trim().toLowerCase();
  const cached = logoCache.get(key);
  if (cached) return cached;

  const task = (async (): Promise<ResolvedFranchiseLogo> => {
    for (const ext of EXTENSIONS) {
      const url = `/assets/logos/${key}.${ext}`;
      const img = await probeImageUrl(url);
      if (img) {
        return { url, image: img };
      }
    }
    return { url: null, image: null };
  })();

  logoCache.set(key, task);
  return task;
}

export function useFranchiseLogo(code?: string | null): ResolvedFranchiseLogo {
  const [logo, setLogo] = useState<ResolvedFranchiseLogo>({ url: null, image: null });

  useEffect(() => {
    if (!code) {
      setLogo({ url: null, image: null });
      return;
    }
    let active = true;
    loadOptionalFranchiseLogo(code).then((res) => {
      if (active) setLogo(res);
    });
    return () => {
      active = false;
    };
  }, [code]);

  return logo;
}

export function useAllFranchiseLogoStatus(): {
  checked: boolean;
  missingFiles: string[];
  loadedCodes: string[];
} {
  const [status, setStatus] = useState<{
    checked: boolean;
    missingFiles: string[];
    loadedCodes: string[];
  }>({ checked: false, missingFiles: [], loadedCodes: [] });

  useEffect(() => {
    let active = true;
    Promise.all(
      FRANCHISES.map(async (f) => ({
        code: f.code,
        resolved: await loadOptionalFranchiseLogo(f.code),
      }))
    ).then((items) => {
      if (!active) return;
      setStatus({
        checked: true,
        loadedCodes: items.filter((i) => i.resolved.url !== null).map((i) => i.code),
        missingFiles: items
          .filter((i) => i.resolved.url === null)
          .map((i) => `${i.code.toLowerCase()}.(png|webp|svg)`),
      });
    });
    return () => {
      active = false;
    };
  }, []);

  return status;
}

/**
 * Draws either an authorized franchise logo image (contained cleanly inside box)
 * or a crisp high-contrast abbreviation crest on HTML2D canvases (nameplates, tabletops, LED wall).
 */
export function drawFranchiseBadgeOrLogo(
  ctx: CanvasRenderingContext2D,
  config: Pick<FranchiseConfig, 'code' | 'primaryColor' | 'secondaryColor'>,
  logoImg: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number
) {
  ctx.save();
  const bw = Math.max(2, Math.round(Math.min(w, h) * 0.06));
  ctx.fillStyle = config.primaryColor;
  ctx.fillRect(x, y, w, h);

  if (logoImg) {
    // High-contrast porcelain crest backing so red/pink/blue/gold IPL logos pop against any team color
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(x + bw, y + bw, w - bw * 2, h - bw * 2);

    const pad = Math.min(w, h) * 0.11;
    const availW = w - pad * 2;
    const availH = h - pad * 2;
    const scale = Math.min(availW / (logoImg.width || 1), availH / (logoImg.height || 1));
    const dw = logoImg.width * scale;
    const dh = logoImg.height * scale;
    ctx.drawImage(logoImg, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  } else {
    ctx.fillStyle = getReadableTextColor(config.primaryColor);
    const fontSize = Math.round(Math.min(w, h) * (config.code.length >= 4 ? 0.34 : 0.42));
    ctx.font = `900 ${fontSize}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(config.code, x + w / 2, y + h / 2);
  }

  ctx.strokeStyle = config.secondaryColor;
  ctx.lineWidth = Math.max(2, Math.round(Math.min(w, h) * 0.04));
  ctx.strokeRect(x + bw * 0.5, y + bw * 0.5, w - bw, h - bw);
  ctx.restore();
}

export function getReadableTextColor(hexColor: string): string {
  const clean = hexColor.replace('#', '');
  if (clean.length !== 6) return '#ffffff';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62 ? '#090d16' : '#ffffff';
}
