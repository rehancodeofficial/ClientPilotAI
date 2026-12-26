/**
 * src/api/client.ts
 *
 * Central API fetch helper. All API calls must go through this module.
 *
 * Rules:
 * - NEVER returns mock data
 * - NEVER silently catches errors and substitutes fake data
 * - ALWAYS throws ApiError on failure so callers can display real error states
 * - Gets auth token from Zustand store (real Supabase OR demo JWT)
 */

import { useAppStore } from '@/store/useAppStore';

let rawApiUrl = (import.meta.env.VITE_API_URL || '/api').trim();

// Normalize the URL
if (rawApiUrl.startsWith('http')) {
  if (rawApiUrl.endsWith('/')) rawApiUrl = rawApiUrl.slice(0, -1);
  if (!rawApiUrl.endsWith('/api')) rawApiUrl += '/api';
} else if (!rawApiUrl.startsWith('/api')) {
  rawApiUrl = '/api';
}

export const API_BASE = rawApiUrl;

// ─── Error type ────────────────────────────────────────────────────────────────

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = 'ApiError';
  }
}

// ─── Token resolution ───────────────────────────────────────────────────────────

/**
 * Gets the auth token to use for API calls.
 * Priority: custom auth token → demo JWT → fallback Supabase session token
 */
async function getAuthToken(): Promise<string | null> {
  // 1. Check for custom auth token in store / localStorage
  const state = useAppStore.getState();
  const customToken = state.authToken || (typeof window !== 'undefined' ? localStorage.getItem('cp_auth_token') : null);
  if (customToken) return customToken;

  // 2. Check for demo token in store
  const demoToken = state.demoToken;
  if (demoToken) return demoToken;

  // 3. Fall back to real Supabase session if any
  try {
    const { supabase } = await import('@/lib/supabaseClient');
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token ?? null;
  } catch {
    return null;
  }
}

// ─── Core fetch ────────────────────────────────────────────────────────────────

export async function apiFetch<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const token = await getAuthToken();

  if (!token) {
    throw new ApiError(401, 'NOT_AUTHENTICATED', 'No authentication token available. Please log in.');
  }

  const url = `${API_BASE}${endpoint}`;
  const send = () =>
    fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
        ...options.headers,
      },
    });

  // A request that never got an answer (server restarting after a deploy,
  // waking from sleep, or offline) reaches the browser as a bare TypeError,
  // reported as a CORS failure because the gateway's reply has no CORS
  // header. Reads are retried once; writes are not, since the server may
  // have done the work.
  let response: Response;
  try {
    response = await send();
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    const isRead = !options.method || options.method === 'GET';
    if (isRead) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      try {
        response = await send();
      } catch {
        throw networkError();
      }
    } else {
      throw networkError();
    }
  }

  if (!response.ok) {
    let errorCode = 'API_ERROR';
    let errorMessage = response.statusText || 'An unexpected error occurred';

    try {
      const body = await response.json();
      errorMessage = body.error || body.message || errorMessage;
      errorCode = body.code || errorCode;
    } catch {
      // Body was not JSON — use status text
    }

    // A suspended account is signed out everywhere at once.
    if (response.status === 403 && errorCode === 'ACCOUNT_SUSPENDED' && typeof window !== 'undefined') {
      useAppStore.getState().clearAuth();
      sessionStorage.setItem('cp_suspended', errorMessage);
      if (!window.location.pathname.startsWith('/login')) window.location.assign('/login');
    }

    // The 14-day free trial is over and the workspace has not paid: only Billing is open.
    if (response.status === 402 && errorCode === 'TRIAL_ENDED' && typeof window !== 'undefined'
      && window.location.pathname.startsWith('/app') && !window.location.pathname.startsWith('/app/billing')) {
      window.location.assign('/app/billing');
    }

    throw new ApiError(response.status, errorCode, errorMessage);
  }

  return response.json() as Promise<T>;
}

function networkError(): ApiError {
  return new ApiError(
    0,
    'NETWORK',
    'Could not reach the server. It may be restarting after an update. Wait a minute and try again.'
  );
}

export async function apiGet<T>(endpoint: string): Promise<T> {
  return apiFetch<T>(endpoint, { method: 'GET' });
}

export async function apiPost<T>(endpoint: string, body: unknown, signal?: AbortSignal): Promise<T> {
  return apiFetch<T>(endpoint, {
    method: 'POST',
    body: JSON.stringify(body),
    signal,
  });
}

export async function apiPatch<T>(endpoint: string, body: unknown): Promise<T> {
  return apiFetch<T>(endpoint, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function apiPut<T>(endpoint: string, body: unknown): Promise<T> {
  return apiFetch<T>(endpoint, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export async function apiDelete<T>(endpoint: string): Promise<T> {
  return apiFetch<T>(endpoint, { method: 'DELETE' });
}
