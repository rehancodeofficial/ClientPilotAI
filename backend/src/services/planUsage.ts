import { supabaseAdmin } from '../lib/supabase';
import {
  PLAN_LABELS,
  accountTypeFor,
  limitsFor,
  normalizePlan,
  seatLimitFor,
  type Plan,
} from '../lib/plans';
import { billingOf, effectivePlan, readWorkspaceSettings, trialStateOf } from './billing';

/** First instant of the current calendar month, UTC. Quotas reset then. */
export const monthStartUtc = (now = new Date()): string =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

/** The plan that applies now: a paid plan past its end date counts as free. */
export const workspacePlan = async (workspaceId: string): Promise<Plan> => {
  const { data } = await supabaseAdmin.from('workspaces').select('plan, settings').eq('id', workspaceId).single();
  return effectivePlan(data?.plan, data?.settings as Record<string, unknown> | null);
};

/** Businesses this workspace saved for the first time this month. */
export const businessesSavedThisMonth = async (workspaceId: string): Promise<number> => {
  const { count, error } = await supabaseAdmin
    .from('leads')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId)
    .gte('created_at', monthStartUtc());
  if (error) throw new Error(`Could not count this month's businesses: ${error.message}`);
  return count ?? 0;
};

export interface PlanStatus {
  plan: Plan;
  name: string;
  accountType: 'freelancer' | 'agency';
  seats: { limit: number | null; used: number };
  businesses: { limit: number | null; used: number; remaining: number | null; resetsAt: string };
  /** End of the paid period, if it has one; and the plan it fell from, if it ended. */
  renewal: { expiresAt: string | null; daysLeft: number | null; expiredFrom: Plan | null };
  /** The 14-day free trial; present only on the free plan. `ended` = locked until the workspace pays. */
  trial: { endsAt: string; daysLeft: number; ended: boolean } | null;
  features: {
    aiWriting: boolean; team: boolean; autoFollowUps: boolean; replyInbox: boolean;
    analytics: boolean; customScoring: boolean; savedSearches: number;
  };
}

export const planStatusFor = async (workspaceId: string): Promise<PlanStatus> => {
  const plan = await workspacePlan(workspaceId);
  const limits = limitsFor(plan);
  const [used, members, settings, ws] = await Promise.all([
    businessesSavedThisMonth(workspaceId),
    supabaseAdmin.from('profiles').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId),
    readWorkspaceSettings(workspaceId),
    supabaseAdmin.from('workspaces').select('created_at').eq('id', workspaceId).maybeSingle(),
  ]);
  const billing = billingOf(settings);
  const expiresAt = plan !== 'free' && billing.expiresAt ? billing.expiresAt : null;
  const now = new Date();
  const resetsAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
  const seatLimit = seatLimitFor(plan);

  return {
    plan,
    name: PLAN_LABELS[plan],
    accountType: accountTypeFor(plan),
    seats: { limit: seatLimit, used: members.count ?? 1 },
    businesses: {
      limit: limits.businessesPerMonth,
      used,
      remaining: limits.businessesPerMonth === null ? null : Math.max(0, limits.businessesPerMonth - used),
      resetsAt,
    },
    renewal: {
      expiresAt,
      daysLeft: expiresAt ? Math.max(0, Math.ceil((Date.parse(expiresAt) - now.getTime()) / 86_400_000)) : null,
      expiredFrom: plan === 'free' && billing.expiredFrom && billing.expiredFrom !== 'free' ? billing.expiredFrom : null,
    },
    trial: plan === 'free' ? trialStateOf(plan, settings, (ws.data?.created_at as string | undefined) ?? null) : null,
    features: {
      aiWriting: limits.aiWriting,
      team: seatLimit !== 1,
      autoFollowUps: limits.autoFollowUps,
      replyInbox: limits.replyInbox,
      analytics: limits.analytics,
      customScoring: limits.customScoring,
      savedSearches: limits.savedSearches,
    },
  };
};

export const AI_WRITING_LOCKED_MESSAGE =
  'AI-written emails and proposals are not part of the Freelancer plan. You can still write and send an email yourself, or upgrade to Freelancer Pro.';
