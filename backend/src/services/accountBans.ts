/**
 * Suspending accounts. A ban is a Supabase Auth ban (ban_duration), so it
 * needs no table and also stops Supabase-issued sessions. Our own tokens are
 * checked on every request through isBanned(), cached briefly so a busy page
 * does not call Auth on each request.
 */
import { supabaseAdmin } from '../lib/supabase';

const TTL_MS = 60_000;
const cache = new Map<string, { banned: boolean; reason: string | null; at: number }>();

export interface BanInfo { banned: boolean; reason: string | null }

export async function banInfo(userId: string): Promise<BanInfo> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < TTL_MS) return { banned: hit.banned, reason: hit.reason };
  const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
  // If Auth cannot be reached, let the request through rather than lock everyone out.
  if (error || !data?.user) return { banned: false, reason: null };
  const until = data.user.banned_until ? Date.parse(data.user.banned_until) : NaN;
  const banned = Number.isFinite(until) && until > Date.now();
  const reason = banned ? ((data.user.app_metadata?.ban_reason as string) || null) : null;
  cache.set(userId, { banned, reason, at: Date.now() });
  return { banned, reason };
}

export async function setBan(userId: string, banned: boolean, reason?: string | null): Promise<void> {
  const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
  const appMeta = { ...(data?.user?.app_metadata || {}) } as Record<string, unknown>;
  if (banned) { appMeta.ban_reason = reason || null; appMeta.banned_at = new Date().toISOString(); }
  else { delete appMeta.ban_reason; delete appMeta.banned_at; }
  const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
    ban_duration: banned ? '876000h' : 'none',
    app_metadata: appMeta,
  });
  if (error) throw new Error(error.message);
  cache.delete(userId);
}

export const forgetBan = (userId: string) => cache.delete(userId);

export const SUSPENDED = (reason: string | null) => ({
  error: reason ? `This account has been suspended: ${reason}` : 'This account has been suspended. Contact support if you think this is a mistake.',
  code: 'ACCOUNT_SUSPENDED',
});
