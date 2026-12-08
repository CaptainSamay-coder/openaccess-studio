type CloudSession = { email: string; role: string; accessToken: string; refreshToken?: string };
type AuthResponse = { access_token: string; refresh_token?: string; user?: { email?: string; email_confirmed_at?: string | null; confirmed_at?: string | null; app_metadata?: { role?: string } } };
const OWNER_ADMIN_EMAIL = 'captainsamay@gmail.com';

const viteEnv = (import.meta as any).env || {};
const projectUrl = String(viteEnv.VITE_SUPABASE_URL || '').replace(/\/$/, '');
const publishableKey = String(viteEnv.VITE_SUPABASE_PUBLISHABLE_KEY || '');

export const isSupabaseConfigured = Boolean(projectUrl && publishableKey);

async function request<T>(path: string, options: RequestInit = {}, accessToken?: string): Promise<T> {
  if (!isSupabaseConfigured) throw new Error('Cloud accounts are not configured in this build yet.');
  const response = await fetch(`${projectUrl}${path}`, {
    ...options,
    headers: {
      apikey: publishableKey,
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...options.headers
    }
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.msg || payload?.message || payload?.error_description || payload?.error || `Supabase request failed (${response.status}).`);
  return payload as T;
}

function tokenAppRole(token: string): string | undefined {
  try {
    const segment = token.split('.')[1];
    if (!segment) return undefined;
    const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes))?.app_metadata?.role;
  } catch {
    return undefined;
  }
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function toSession(result: AuthResponse, fallbackEmail: string): CloudSession {
  if (!result.access_token) throw new Error('Sign-in did not return a session. Confirm your email address, then try again.');
  const email = normalizeEmail(result.user?.email || fallbackEmail);
  const role = result.user?.app_metadata?.role || tokenAppRole(result.access_token);
  const ownerIsConfirmed = email === OWNER_ADMIN_EMAIL && Boolean(result.user?.email_confirmed_at || result.user?.confirmed_at);
  return {
    email,
    // Supabase may return current trusted app_metadata in the JWT while the
    // Auth response's nested user object omits it. RLS remains authoritative.
    role: role === 'admin' || ownerIsConfirmed ? 'admin' : 'user',
    accessToken: result.access_token,
    refreshToken: result.refresh_token
  };
}

export async function signInCloud(email: string, password: string): Promise<CloudSession> {
  const result = await request<AuthResponse>('/auth/v1/token?grant_type=password', {
    method: 'POST', body: JSON.stringify({ email: normalizeEmail(email), password })
  });
  return toSession(result, email);
}

export async function requestCloudPasswordReset(email: string): Promise<void> {
  await request<unknown>('/auth/v1/recover', {
    method: 'POST', body: JSON.stringify({ email: normalizeEmail(email), gotrue_meta_security: {} })
  });
}

export async function resendCloudConfirmation(email: string): Promise<void> {
  await request<unknown>('/auth/v1/resend', {
    method: 'POST', body: JSON.stringify({ type: 'signup', email: normalizeEmail(email) })
  });
}

export async function signUpCloud(email: string, password: string): Promise<{ session: CloudSession | null; emailConfirmationRequired: boolean }> {
  const result = await request<AuthResponse>('/auth/v1/signup', {
    method: 'POST', body: JSON.stringify({ email: normalizeEmail(email), password })
  });
  if (!result.access_token) return { session: null, emailConfirmationRequired: true };
  return { session: toSession(result, email), emailConfirmationRequired: false };
}

export async function loadCloudAdminUsers(accessToken: string): Promise<any[]> {
  return request<any[]>('/rest/v1/openaccess_profiles?select=id,email,created_at&order=created_at.desc', {}, accessToken);
}

export type CloudReview = {
  id: number;
  email: string | null;
  rating: number;
  comment: string;
  created_at: string;
};

export async function submitCloudReview(review: { email?: string; rating: number; comment: string }): Promise<void> {
  await request<unknown>('/rest/v1/openaccess_reviews', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      email: review.email?.trim() || null,
      rating: review.rating,
      comment: review.comment.trim()
    })
  });
}

export async function loadCloudAdminReviews(accessToken: string): Promise<CloudReview[]> {
  return request<CloudReview[]>('/rest/v1/openaccess_reviews?select=id,email,rating,comment,created_at&order=created_at.desc', {}, accessToken);
}

export async function updateCloudPassword(accessToken: string, password: string): Promise<void> {
  await request<unknown>('/auth/v1/user', { method: 'PUT', body: JSON.stringify({ password }) }, accessToken);
}
