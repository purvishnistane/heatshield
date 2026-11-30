import type { AuthUser } from '../types/heatshield';

const TOKEN_STORAGE_KEY = 'heatshield_jwt_token_v1';

let unauthorizedHandler: (() => void) | null = null;

export function registerUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export function triggerUnauthorizedHandler() {
  if (unauthorizedHandler) {
    unauthorizedHandler();
  }
}

export function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '';
  return configured.trim().replace(/\/$/, '');
}

export function getCurrentIdToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function storeSessionToken(token: string) {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota errors
  }
}

export function clearSessionToken() {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage cleanup errors
  }
}

export async function signUpLocal(params: {
  name: string;
  email: string;
  password: string;
}): Promise<{ user: AuthUser; token: string }> {
  const base = getApiBaseUrl();
  const res = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    user?: AuthUser;
    error?: string;
  };
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Unable to create account.');
  }
  storeSessionToken(data.token);
  return { user: data.user, token: data.token };
}

export async function signInLocal(params: {
  email: string;
  password: string;
}): Promise<{ user: AuthUser; token: string }> {
  const base = getApiBaseUrl();
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    user?: AuthUser;
    error?: string;
  };
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Invalid email or password.');
  }
  storeSessionToken(data.token);
  return { user: data.user, token: data.token };
}

export async function restoreLocalSession(): Promise<AuthUser | null> {
  const token = getCurrentIdToken();
  if (!token) return null;

  const base = getApiBaseUrl();
  try {
    const res = await fetch(`${base}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      clearSessionToken();
      return null;
    }
    const data = (await res.json()) as { user?: AuthUser };
    return data.user ?? null;
  } catch {
    return null;
  }
}

export async function signOutLocal(): Promise<void> {
  clearSessionToken();
}
