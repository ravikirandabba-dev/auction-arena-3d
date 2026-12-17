/**
 * Resolves the authoritative backend HTTP/WebSocket origin safely across
 * development (LAN or localhost:4000) and production HTTPS / WSS deployments.
 */
export function getServerBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined'
      ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_SERVER_URL?.trim()
      : undefined;

  if (configured) {
    return configured.replace(/\/+$/, '');
  }

  if (
    typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV &&
    typeof window !== 'undefined'
  ) {
    const host = window.location.hostname || 'localhost';
    return `${window.location.protocol}//${host}:4000`;
  }

  return typeof window !== 'undefined' ? window.location.origin : '';
}

const BETA_TOKEN_STORAGE_KEY = 'aa3d_beta_session_token';

export function getStoredBetaToken(): string | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(BETA_TOKEN_STORAGE_KEY) : null;
  } catch {
    return null;
  }
}

export function setStoredBetaToken(token: string | null): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (token) {
      sessionStorage.setItem(BETA_TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.removeItem(BETA_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore restricted storage contexts
  }
}

export function getBetaAuthHeaders(): Record<string, string> {
  const token = getStoredBetaToken();
  return token ? { 'x-beta-session': token } : {};
}
