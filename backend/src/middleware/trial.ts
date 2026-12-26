/**
 * The free Freelancer plan lasts 14 days. After that a workspace on the free
 * plan (including one whose paid plan ran out) is locked until it pays: its
 * members can still sign in, read their profile, see their plan and use
 * Billing, but every other workspace route answers 402 TRIAL_ENDED.
 * Nothing is deleted. Administrators are never locked.
 */
import type { Request, Response, NextFunction } from 'express';
import { supabaseAdmin } from '../lib/supabase';
import { trialStateOf } from '../services/billing';

/** Routes a locked workspace may still call, relative to where the guard is mounted. */
const ALLOWED = [/^\/plan\/?$/];

/** Short per-user cache so the guard does not cost two queries on every request. */
const CACHE_MS = 30_000;
const cache = new Map<string, { at: number; locked: boolean; endsAt: string | null }>();
export const clearTrialCache = () => cache.clear();

export const TRIAL_ENDED = (endsAt: string | null) => ({
  error: 'Your 14-day free trial has ended. Choose a plan on the Billing page to keep using ClientPilot AI. Your data is kept.',
  code: 'TRIAL_ENDED',
  trialEndedAt: endsAt,
});

async function lockState(userId: string): Promise<{ locked: boolean; endsAt: string | null }> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit;
  const { data: profile } = await supabaseAdmin.from('profiles').select('workspace_id, role').eq('id', userId).maybeSingle();
  let state = { locked: false, endsAt: null as string | null };
  if (profile?.workspace_id && profile.role !== 'admin') {
    const { data: ws } = await supabaseAdmin.from('workspaces').select('plan, settings, created_at').eq('id', profile.workspace_id).maybeSingle();
    if (ws) {
      const t = trialStateOf(ws.plan, ws.settings as Record<string, unknown> | null, ws.created_at as string | null);
      state = { locked: t.ended, endsAt: t.endsAt };
    }
  }
  cache.set(userId, { at: Date.now(), ...state });
  return state;
}

export const trialGuard = async (req: Request, res: Response, next: NextFunction) => {
  if (!req.user?.sub || req.user.is_demo) return next();
  if (ALLOWED.some((re) => re.test(req.path))) return next();
  try {
    const { locked, endsAt } = await lockState(req.user.sub);
    if (locked) return res.status(402).json(TRIAL_ENDED(endsAt));
  } catch (err) {
    // A failed check must not lock people out; the plan limits still apply.
    console.warn('[trial] check failed:', err instanceof Error ? err.message : err);
  }
  next();
};
