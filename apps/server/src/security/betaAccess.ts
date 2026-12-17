import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';

export const BETA_COOKIE_NAME = 'aa3d_beta_session';
export const BETA_HEADER_NAME = 'x-beta-session';

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function toBase64Url(buf: Buffer | string): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(value: string): Buffer | null {
  try {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
    return Buffer.from(padded, 'base64');
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const out: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export class BetaAccessManager {
  private readonly accessCodes: string[];
  private readonly signingKey: Buffer;
  private readonly ttlMs: number;

  constructor(options?: {
    rawAccessCodes?: string;
    sessionSecret?: string;
    ttlHours?: number;
  }) {
    const raw = (options?.rawAccessCodes ?? '').trim();
    this.accessCodes = raw
      ? raw
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean)
      : [];

    const secretInput =
      options?.sessionSecret?.trim() ||
      (this.accessCodes.length > 0
        ? `aa3d-beta:${this.accessCodes.join('|')}:${process.pid}`
        : 'aa3d-dev-unprotected');
    this.signingKey = sha256(secretInput);
    const ttlHours = Math.max(1, Math.min(720, options?.ttlHours ?? 72));
    this.ttlMs = ttlHours * 60 * 60 * 1000;
  }

  public isEnabled(): boolean {
    return this.accessCodes.length > 0;
  }

  public verifyAccessCode(candidate: unknown): boolean {
    if (!this.isEnabled()) return true;
    if (typeof candidate !== 'string') return false;
    const trimmed = candidate.trim();
    if (!trimmed) return false;

    const candidateHash = sha256(trimmed);
    let matched = false;
    for (const validCode of this.accessCodes) {
      const validHash = sha256(validCode);
      if (crypto.timingSafeEqual(candidateHash, validHash)) {
        matched = true;
      }
    }
    return matched;
  }

  public issueSessionToken(nowMs = Date.now()): { token: string; expiresAtMs: number } {
    const expiresAtMs = nowMs + this.ttlMs;
    const nonce = crypto.randomBytes(12).toString('hex');
    const payload = `${expiresAtMs}.${nonce}`;
    const sig = toBase64Url(crypto.createHmac('sha256', this.signingKey).update(payload).digest());
    return {
      token: `${payload}.${sig}`,
      expiresAtMs,
    };
  }

  public verifySessionToken(token: unknown, nowMs = Date.now()): boolean {
    if (!this.isEnabled()) return true;
    if (typeof token !== 'string' || !token.trim()) return false;
    const parts = token.trim().split('.');
    if (parts.length !== 3) return false;
    const [expRaw, nonce, sigRaw] = parts;
    if (!expRaw || !nonce || !sigRaw) return false;
    const expiresAtMs = Number(expRaw);
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) return false;

    const expectedSig = crypto
      .createHmac('sha256', this.signingKey)
      .update(`${expRaw}.${nonce}`)
      .digest();
    const providedSig = fromBase64Url(sigRaw);
    if (!providedSig || providedSig.length !== expectedSig.length) return false;
    return crypto.timingSafeEqual(expectedSig, providedSig);
  }

  public extractTokenFromRequest(req: IncomingMessage, authToken?: unknown): string | null {
    if (typeof authToken === 'string' && authToken.trim()) {
      return authToken.trim();
    }
    const headerVal = req.headers[BETA_HEADER_NAME];
    if (typeof headerVal === 'string' && headerVal.trim()) {
      return headerVal.trim();
    }
    const cookies = parseCookieHeader(req.headers.cookie);
    return cookies[BETA_COOKIE_NAME] ?? null;
  }

  public isRequestAuthorized(req: IncomingMessage, authToken?: unknown, nowMs = Date.now()): boolean {
    if (!this.isEnabled()) return true;
    const token = this.extractTokenFromRequest(req, authToken);
    return this.verifySessionToken(token, nowMs);
  }

  public buildSetCookieHeader(token: string, isHttps: boolean): string {
    const maxAgeSec = Math.floor(this.ttlMs / 1000);
    const parts = [
      `${BETA_COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      `Max-Age=${maxAgeSec}`,
      'HttpOnly',
      'SameSite=Lax',
    ];
    if (isHttps) {
      parts.push('Secure');
    }
    return parts.join('; ');
  }

  public buildClearCookieHeader(isHttps: boolean): string {
    const parts = [`${BETA_COOKIE_NAME}=`, 'Path=/', 'Max-Age=0', 'HttpOnly', 'SameSite=Lax'];
    if (isHttps) {
      parts.push('Secure');
    }
    return parts.join('; ');
  }
}
