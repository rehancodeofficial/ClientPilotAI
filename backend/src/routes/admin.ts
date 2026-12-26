import { Router } from 'express';
import type { User } from '@supabase/supabase-js';
import { supabaseAdmin } from '../lib/supabase';
import { PLANS, PLAN_LABELS, isPlan, seatLimitFor, accountTypeFor, limitsFor, normalizePlan } from '../lib/plans';
import { monthStartUtc } from '../services/planUsage';
import { clearTrialCache } from '../middleware/trial';
import { z } from 'zod';
import { PAYMENT_WALLETS, BILLING_CURRENCY, PLAN_PRICES, RENEWABLE_PLANS, isRenewablePlan, priceFor, type BillingPeriod } from '../lib/plans';
import {
  MIGRATION_REQUIRED, billingOf, extendPlan, isMissingTable, readWorkspaceSettings, sendBillingNotice, setExpiry, setTrialEnd, trialStateOf, workspaceOwner,
} from '../services/billing';
import { setBan } from '../services/accountBans';
import { logAdminAction } from '../services/adminAudit';
import { paymentInstructions } from './billing';
import { respondWithError } from '../lib/errors';

const router = Router();

interface AdminLeadMessage {
  id: string;
  subject: string | null;
  body: string;
  status: 'draft' | 'sent' | null;
  createdAt: string;
}

interface AdminLead {
  id: string;
  name: string;
  category: string;
  city: string;
  score: number;
  scoreBreakdown: {
    digitalPresenceGap: number;
    categoryFit: number;
    reviewActivity: number;
    marketDensity: number;
    competitorPresence: number;
  };
  aiAnalysis: string;
  pipelineStage: string;
  discoveredAt: string;
  outreachMessages: AdminLeadMessage[];
}

interface AdminUserWorkspace {
  id: string;
  name: string;
  plan: string;
  expiresAt: string | null;
  isOwner: boolean;
  totalLeads: number;
  leadsByStage: {
    discovery: number;
    qualified: number;
    contacted: number;
    client: number;
  };
  totalOutreachSent: number;
  leads: AdminLead[];
}

interface AdminUserResponse {
  id: string;
  email: string | undefined;
  banned: boolean;
  banReason: string | null;
  fullName: string;
  role: string;
  createdAt: string;
  lastSignInAt: string | undefined;
  workspace: AdminUserWorkspace | null;
}

// GET /api/admin/users
router.get('/users', async (req, res) => {
  try {
    // 1. Get auth users
    // listUsers returns 50 a page by default; read every page.
    const authUsers: User[] = [];
    for (let page = 1; page <= 50; page++) {
      const { data, error: authError } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
      if (authError) throw authError;
      authUsers.push(...data.users);
      if (data.users.length < 1000) break;
    }

    // 2. Get profiles
    const { data: profiles, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('*');
    if (profileError) throw profileError;

    // 3. Get workspaces
    const { data: workspaces, error: workspaceError } = await supabaseAdmin
      .from('workspaces')
      .select('*');
    if (workspaceError) throw workspaceError;

    // 4. Get all leads (to count)
    const { data: leads, error: leadsError } = await supabaseAdmin
      .from('leads')
      .select('id, workspace_id, business_name, category, city, created_at');
    if (leadsError) throw leadsError;

    // 5. Get all lead scores
    const { data: scores, error: scoresError } = await supabaseAdmin
      .from('lead_scores')
      .select('lead_id, overall_score, digital_presence_gap, category_fit, review_activity, market_density, competitor_presence, ai_reasoning');
    if (scoresError) throw scoresError;

    // 6. Get all pipeline stages to determine current stage per lead
    const { data: stages, error: stagesError } = await supabaseAdmin
      .from('pipeline_stages')
      .select('lead_id, workspace_id, stage')
      .order('changed_at', { ascending: false });
    if (stagesError) throw stagesError;

    // 7. Get outreach messages
    const { data: messages, error: messagesError } = await supabaseAdmin
      .from('outreach_messages')
      .select('id, lead_id, status, subject, content, created_at');
    if (messagesError) throw messagesError;

    // Build indexing maps for fast lookup
    const profileMap = new Map(profiles?.map(p => [p.id, p]));
    const workspaceByOwnerMap = new Map(workspaces?.map(w => [w.owner_id, w]));
    
    // Deduplicate stages to get current stage per lead
    const leadStageMap = new Map<string, string>();
    stages?.forEach(s => {
      if (!leadStageMap.has(s.lead_id)) {
        leadStageMap.set(s.lead_id, s.stage);
      }
    });

    const leadScoresMap = new Map(scores?.map(s => [s.lead_id, s]));
    const leadMessagesMap = new Map<string, any[]>();
    messages?.forEach(m => {
      const list = leadMessagesMap.get(m.lead_id) || [];
      list.push(m);
      leadMessagesMap.set(m.lead_id, list);
    });

    // Group leads by workspace
    const workspaceLeadsMap = new Map<string, AdminLead[]>();
    leads?.forEach(l => {
      const wId = l.workspace_id;
      const list = workspaceLeadsMap.get(wId) || [];
      
      const currentStage = leadStageMap.get(l.id) || 'discovery';
      const scoreObj = leadScoresMap.get(l.id);
      const msgsObj = leadMessagesMap.get(l.id) || [];
      
      list.push({
        id: l.id,
        name: l.business_name,
        category: l.category,
        city: l.city,
        score: scoreObj?.overall_score || 0,
        scoreBreakdown: scoreObj ? {
          digitalPresenceGap: scoreObj.digital_presence_gap,
          categoryFit: scoreObj.category_fit,
          reviewActivity: scoreObj.review_activity,
          marketDensity: scoreObj.market_density,
          competitorPresence: scoreObj.competitor_presence,
        } : {
          digitalPresenceGap: 0,
          categoryFit: 0,
          reviewActivity: 0,
          marketDensity: 0,
          competitorPresence: 0,
        },
        aiAnalysis: scoreObj?.ai_reasoning || 'No analysis available.',
        pipelineStage: currentStage,
        discoveredAt: l.created_at,
        outreachMessages: msgsObj.map(mo => ({
          id: mo.id,
          subject: mo.subject,
          body: mo.content,
          status: mo.status,
          createdAt: mo.created_at
        }))
      });
      workspaceLeadsMap.set(wId, list);
    });

    // Compile result list
    const result: AdminUserResponse[] = authUsers.map(u => {
      const profile = profileMap.get(u.id);
      
      const workspace = workspaces.find(w => w.id === profile?.workspace_id) || workspaceByOwnerMap.get(u.id);
      const workspaceLeads = workspace ? (workspaceLeadsMap.get(workspace.id) || []) : [];
      
      const stageCounts = { discovery: 0, qualified: 0, contacted: 0, client: 0 };
      workspaceLeads.forEach((leadItem) => {
        const stage = leadItem.pipelineStage as keyof typeof stageCounts;
        if (stage in stageCounts) {
          stageCounts[stage]++;
        }
      });

      const totalOutreachSent = workspaceLeads.reduce((acc, leadItem) => {
        return acc + leadItem.outreachMessages.filter((m) => m.status === 'sent').length;
      }, 0);

      const bannedUntil = u.banned_until ? Date.parse(u.banned_until) : NaN;
      const banned = Number.isFinite(bannedUntil) && bannedUntil > Date.now();
      return {
        id: u.id,
        email: u.email,
        banned,
        banReason: banned ? ((u.app_metadata?.ban_reason as string) || null) : null,
        fullName: profile?.full_name || u.user_metadata?.full_name || 'Unnamed User',
        role: profile?.role || 'user',
        createdAt: u.created_at,
        lastSignInAt: u.last_sign_in_at,
        workspace: workspace ? {
          id: workspace.id,
          name: workspace.name,
          plan: workspace.plan || 'free',
          expiresAt: billingOf(workspace.settings).expiresAt ?? null,
          isOwner: workspace.owner_id === u.id,
          totalLeads: workspaceLeads.length,
          leadsByStage: stageCounts,
          totalOutreachSent,
          leads: workspaceLeads
        } : null
      };
    });

    res.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Error fetching admin users:', message);
    res.status(500).json({ error: message });
  }
});

// GET /api/admin/overview
// Platform stat strip & plan distribution
router.get('/overview', async (req, res) => {
  try {
    const { count: totalWorkspaces } = await supabaseAdmin
      .from('workspaces')
      .select('id', { count: 'exact', head: true });

    const { count: totalUsers } = await supabaseAdmin
      .from('profiles')
      .select('id', { count: 'exact', head: true });

    const { count: totalLeads } = await supabaseAdmin
      .from('leads')
      .select('id', { count: 'exact', head: true });

    const { count: totalProposals } = await supabaseAdmin
      .from('proposals')
      .select('id', { count: 'exact', head: true });

    // Active in last 7 days
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: activeLeads } = await supabaseAdmin
      .from('leads')
      .select('workspace_id')
      .gte('created_at', sevenDaysAgo);

    const activeWorkspaceIds = new Set((activeLeads || []).map((l) => l.workspace_id));

    // Plan distribution
    const { data: workspaces } = await supabaseAdmin
      .from('workspaces')
      .select('id, plan');

    const planCounts: Record<string, number> = {
      free: 0,
      starter: 0,
      agency: 0,
      pro: 0,
      enterprise: 0,
    };

    (workspaces || []).forEach((w) => {
      const plan = w.plan || 'free';
      planCounts[plan] = (planCounts[plan] || 0) + 1;
    });

    res.json({
      stats: {
        totalWorkspaces: totalWorkspaces || 0,
        totalUsers: totalUsers || 0,
        activeWorkspaces7d: activeWorkspaceIds.size,
        totalLeads: totalLeads || 0,
        totalProposals: totalProposals || 0,
      },
      planDistribution: planCounts,
    });
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/admin/overview');
  }
});

// GET /api/admin/system
// System health: booleans only, NEVER expose raw keys or secrets
router.get('/system', async (req, res) => {
  try {
    const { error } = await supabaseAdmin.from('profiles').select('count', { count: 'exact', head: true });
    
    // Check AI and email flags
    const hasAiKey = !!(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY);
    const hasEmailProvider = !!(process.env.RESEND_API_KEY);

    res.json({
      database: error ? 'unreachable' : 'connected',
      aiConfigured: hasAiKey,
      emailConfigured: hasEmailProvider,
      environment: process.env.NODE_ENV || 'development',
    });
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/admin/system');
  }
});

// PATCH /api/admin/users/:id/role
router.patch('/users/:id/role', async (req, res) => {
  const { id } = req.params;
  const { role } = req.body;
  const caller = req.user!;

  if (role !== 'admin' && role !== 'user') {
    return res.status(400).json({ error: 'Invalid role. Must be admin or user.' });
  }

  // Guard against self-demotion
  if (caller.sub === id && role !== 'admin') {
    return res.status(403).json({
      error: 'You cannot demote yourself from administrator. Have another admin change your role.',
      code: 'SELF_DEMOTION_FORBIDDEN',
    });
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .update({ role })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    void logAdminAction(req, role === 'admin' ? 'user.make_admin' : 'user.remove_admin', { type: 'user', id, label: data?.email ?? null });
    res.json(data);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error updating role for user ${id}:`, message);
    res.status(500).json({ error: message });
  }
});

// PATCH /api/admin/workspaces/:id/plan
// Plans are granted by an admin (no self-serve billing). The plan decides the
// account type: free/starter are single-seat freelancer workspaces, agency/pro/
// enterprise are multi-seat agency workspaces.
router.patch('/workspaces/:id/plan', async (req, res) => {
  const { id } = req.params;
  const { plan } = req.body ?? {};

  if (!isPlan(plan)) {
    return res.status(400).json({ error: `Invalid plan. Must be one of: ${PLANS.join(', ')}.` });
  }

  try {
    const limit = seatLimitFor(plan);
    if (limit !== null) {
      const { count, error: countError } = await supabaseAdmin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('workspace_id', id);
      if (countError) throw countError;
      if ((count ?? 0) > limit) {
        return res.status(409).json({
          error: `This workspace has ${count} members; the ${plan} plan allows ${limit}. Remove members first.`,
          code: 'SEATS_EXCEEDED',
        });
      }
    }

    // An end date already in the past would make the new plan count as expired
    // at once, so it is cleared; a future one is kept.
    const settings = await readWorkspaceSettings(id);
    const billing = billingOf(settings);
    const stale = !billing.expiresAt || Date.parse(billing.expiresAt) <= Date.now() || plan === 'free';
    const nextSettings = stale ? { ...settings, billing: { ...billing, expiresAt: null, expiredFrom: null, expiredAt: null, reminders: {} } } : settings;
    const { data: before } = await supabaseAdmin.from('workspaces').select('plan').eq('id', id).maybeSingle();

    const { data, error } = await supabaseAdmin
      .from('workspaces')
      .update({ plan, settings: nextSettings })
      .eq('id', id)
      .select('id, name, owner_id, plan, created_at')
      .maybeSingle();

    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Workspace not found' });
    clearTrialCache();
    void logAdminAction(req, 'workspace.change_plan', { type: 'workspace', id, label: data.name, details: { from: before?.plan ?? null, to: plan } });
    res.json({ workspace: { ...data, seatLimit: limit, accountType: accountTypeFor(plan) } });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error updating plan for workspace ${id}:`, message);
    res.status(500).json({ error: message });
  }
});

// GET /api/admin/usage — how much of its plan each workspace uses, plus the
// plan catalogue with how many workspaces are on each. Counts come from rows,
// read in pages because PostgREST returns at most 1000 rows a request.
async function allRows<T>(table: string, columns: string, filter?: (q: any) => any): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < 200_000; from += 1000) {
    let q = supabaseAdmin.from(table).select(columns).range(from, from + 999);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data || []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

router.get('/usage', async (_req, res) => {
  try {
    const monthStart = monthStartUtc();
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
    const [workspaces, profiles, leads, sentRows, aiRows, proposals] = await Promise.all([
      allRows<{ id: string; name: string; plan: string | null; owner_id: string; created_at: string; settings: Record<string, unknown> | null }>('workspaces', 'id, name, plan, owner_id, created_at, settings'),
      allRows<{ id: string; workspace_id: string | null }>('profiles', 'id, workspace_id'),
      allRows<{ id: string; workspace_id: string; created_at: string }>('leads', 'id, workspace_id, created_at'),
      allRows<{ workspace_id: string; outreach_sent_at: string }>('leads', 'workspace_id, outreach_sent_at', (q) => q.gte('outreach_sent_at', monthStart)),
      // AI counts are extras: a schema that lags the migrations must not break the page.
      allRows<{ lead_id: string }>('outreach_messages', 'lead_id', (q) => q.eq('generated_by_ai', true).gte('created_at', monthStart)).catch(() => []),
      allRows<{ workspace_id: string }>('proposals', 'workspace_id', (q) => q.gte('created_at', monthStart)).catch(() => []),
    ]);

    const { data: owners } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const emailOf = new Map((owners?.users || []).map((u) => [u.id, u.email ?? '']));
    const leadWs = new Map(leads.map((l) => [l.id, l.workspace_id]));
    const bump = (m: Map<string, number>, k: string | null | undefined) => { if (k) m.set(k, (m.get(k) || 0) + 1); };

    const members = new Map<string, number>(); profiles.forEach((p) => bump(members, p.workspace_id));
    const savedMonth = new Map<string, number>(); const total = new Map<string, number>(); const lastActive = new Map<string, string>();
    for (const l of leads) {
      bump(total, l.workspace_id);
      if (l.created_at >= monthStart) bump(savedMonth, l.workspace_id);
      if ((lastActive.get(l.workspace_id) || '') < l.created_at) lastActive.set(l.workspace_id, l.created_at);
    }
    const sentMonth = new Map<string, number>(); const sentDay = new Map<string, number>();
    for (const r of sentRows) { bump(sentMonth, r.workspace_id); if (r.outreach_sent_at >= dayAgo) bump(sentDay, r.workspace_id); }
    const aiMonth = new Map<string, number>(); aiRows.forEach((r) => bump(aiMonth, leadWs.get(r.lead_id)));
    const propMonth = new Map<string, number>(); proposals.forEach((r) => bump(propMonth, r.workspace_id));

    const rows = workspaces.map((w) => {
      const plan = normalizePlan(w.plan);
      const limits = limitsFor(plan);
      return {
        id: w.id,
        name: w.name || 'Workspace',
        ownerEmail: emailOf.get(w.owner_id) || null,
        plan,
        expiresAt: plan === 'free' ? null : billingOf(w.settings).expiresAt ?? null,
        createdAt: w.created_at,
        lastActiveAt: lastActive.get(w.id) || null,
        seats: { used: members.get(w.id) || 0, limit: seatLimitFor(plan) },
        businesses: { used: savedMonth.get(w.id) || 0, limit: limits.businessesPerMonth, total: total.get(w.id) || 0 },
        emails: { last24h: sentDay.get(w.id) || 0, perDay: limits.emailsPerDay, thisMonth: sentMonth.get(w.id) || 0 },
        ai: { allowed: limits.aiWriting, emailsThisMonth: aiMonth.get(w.id) || 0, proposalsThisMonth: propMonth.get(w.id) || 0 },
      };
    });

    const plans = PLANS.map((p) => ({ id: p, name: PLAN_LABELS[p], seats: seatLimitFor(p), ...limitsFor(p), workspaces: rows.filter((r) => r.plan === p).length }));
    res.json({ monthStart, workspaces: rows, plans });
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/admin/usage');
  }
});


// ── Accounts: suspend and delete ──────────────────────────────────────────

async function targetUser(id: string) {
  const { data } = await supabaseAdmin.auth.admin.getUserById(id);
  const { data: profile } = await supabaseAdmin.from('profiles').select('role, workspace_id').eq('id', id).maybeSingle();
  return { user: data?.user ?? null, role: (profile?.role as string) || 'user', workspaceId: (profile?.workspace_id as string) || null };
}

// POST /api/admin/users/:id/ban { reason? }
router.post('/users/:id/ban', async (req, res) => {
  const { id } = req.params;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
  if (id === req.user!.sub) return res.status(403).json({ error: 'You cannot suspend your own account.', code: 'SELF_ACTION_FORBIDDEN' });
  try {
    const t = await targetUser(id);
    if (!t.user) return res.status(404).json({ error: 'Account not found' });
    if (t.role === 'admin') return res.status(403).json({ error: 'Remove administrator rights before suspending this account.', code: 'TARGET_IS_ADMIN' });
    await setBan(id, true, reason || null);
    void logAdminAction(req, 'user.suspend', { type: 'user', id, label: t.user.email ?? null, details: { reason: reason || null } });
    res.json({ ok: true, banned: true });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/admin/users/:id/ban');
  }
});

// POST /api/admin/users/:id/unban
router.post('/users/:id/unban', async (req, res) => {
  const { id } = req.params;
  try {
    const t = await targetUser(id);
    if (!t.user) return res.status(404).json({ error: 'Account not found' });
    await setBan(id, false);
    void logAdminAction(req, 'user.unsuspend', { type: 'user', id, label: t.user.email ?? null });
    res.json({ ok: true, banned: false });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/admin/users/:id/unban');
  }
});

// DELETE /api/admin/users/:id { confirmEmail } — removes the account. An
// account that owns a workspace takes the workspace and its data with it, so
// it is refused while other people still belong to that workspace.
router.delete('/users/:id', async (req, res) => {
  const { id } = req.params;
  const confirmEmail = String(req.body?.confirmEmail || '').trim().toLowerCase();
  if (id === req.user!.sub) return res.status(403).json({ error: 'You cannot delete your own account here.', code: 'SELF_ACTION_FORBIDDEN' });
  try {
    const t = await targetUser(id);
    if (!t.user) return res.status(404).json({ error: 'Account not found' });
    if (t.role === 'admin') return res.status(403).json({ error: 'Remove administrator rights before deleting this account.', code: 'TARGET_IS_ADMIN' });
    if (!confirmEmail || confirmEmail !== (t.user.email || '').toLowerCase()) {
      return res.status(400).json({ error: 'Type the account’s email to confirm.', code: 'CONFIRMATION_MISMATCH' });
    }
    const { data: owned } = await supabaseAdmin.from('workspaces').select('id, name').eq('owner_id', id);
    for (const w of owned || []) {
      const { count } = await supabaseAdmin.from('profiles').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id).neq('id', id);
      if ((count ?? 0) > 0) {
        return res.status(409).json({ error: `${w.name} still has ${count} other member${count === 1 ? '' : 's'}. Remove them first.`, code: 'WORKSPACE_HAS_MEMBERS' });
      }
    }
    const { error } = await supabaseAdmin.auth.admin.deleteUser(id);
    if (error) throw new Error(error.message);
    void logAdminAction(req, 'user.delete', { type: 'user', id, label: t.user.email ?? null, details: { workspaces: (owned || []).map((w) => w.name) } });
    res.json({ ok: true });
  } catch (err: unknown) {
    respondWithError(res, err, 'DELETE /api/admin/users/:id');
  }
});

// ── Billing ───────────────────────────────────────────────────────────────

const PeriodSchema = z.enum(['monthly', 'annual']);

// GET /api/admin/billing — requests, payments, paid workspaces, instructions
router.get('/billing', async (_req, res) => {
  try {
    const [reqs, pays, wss, instructions] = await Promise.all([
      supabaseAdmin.from('billing_requests').select('*').order('created_at', { ascending: false }).limit(300),
      supabaseAdmin.from('payments').select('*').order('created_at', { ascending: false }).limit(500),
      allRows<{ id: string; name: string; plan: string | null; owner_id: string; settings: Record<string, unknown> | null; created_at: string | null }>('workspaces', 'id, name, plan, owner_id, settings, created_at'),
      paymentInstructions(),
    ]);
    const ready = !isMissingTable(reqs.error) && !isMissingTable(pays.error);
    const { data: users } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const emailOf = new Map((users?.users || []).map((u) => [u.id, u.email ?? '']));
    const nameOf = new Map(wss.map((w) => [w.id, w.name || 'Workspace']));
    const monthStart = monthStartUtc();
    const payments = (pays.data || []).map((p: any) => ({
      id: p.id, workspaceId: p.workspace_id, workspaceName: nameOf.get(p.workspace_id) || 'Deleted workspace',
      plan: p.plan, period: p.period, amount: Number(p.amount), currency: p.currency, method: p.method, reference: p.reference,
      periodStart: p.period_start, periodEnd: p.period_end, createdAt: p.created_at,
    }));
    res.json({
      ready,
      instructions,
      prices: RENEWABLE_PLANS.map((p) => ({ plan: p, name: PLAN_LABELS[p], monthly: PLAN_PRICES[p].monthly, annual: priceFor(p, 'annual') })),
      requests: (reqs.data || []).map((r: any) => ({
        id: r.id, workspaceId: r.workspace_id, workspaceName: nameOf.get(r.workspace_id) || 'Deleted workspace',
        requesterEmail: r.requested_by ? emailOf.get(r.requested_by) || null : null,
        plan: r.plan, period: r.period, amount: Number(r.amount), currency: r.currency, method: r.method, reference: r.reference,
        note: r.note, status: r.status, adminNote: r.admin_note, createdAt: r.created_at, reviewedAt: r.reviewed_at,
      })),
      payments,
      // Workspaces on the free plan: when their 14-day trial ends, and whether they are locked now.
      trials: wss
        .filter((w) => normalizePlan(w.plan) === 'free')
        .map((w) => {
          const t = trialStateOf(w.plan, w.settings, w.created_at);
          return { workspaceId: w.id, workspaceName: w.name || 'Workspace', ownerEmail: emailOf.get(w.owner_id) || null,
            createdAt: w.created_at, endsAt: t.endsAt, daysLeft: t.daysLeft, ended: t.ended, setByAdmin: !!billingOf(w.settings).trialEndsAt };
        })
        .sort((x, y) => Date.parse(x.endsAt) - Date.parse(y.endsAt)),
      subscriptions: wss
        .map((w) => ({ w, b: billingOf(w.settings) }))
        .filter(({ w, b }) => (w.plan && w.plan !== 'free') || b.expiredFrom)
        .map(({ w, b }) => ({
          workspaceId: w.id, workspaceName: w.name || 'Workspace', ownerEmail: emailOf.get(w.owner_id) || null,
          plan: normalizePlan(w.plan), period: b.period ?? null,
          expiresAt: normalizePlan(w.plan) === 'free' ? null : b.expiresAt ?? null,
          expiredFrom: normalizePlan(w.plan) === 'free' ? b.expiredFrom ?? null : null, expiredAt: b.expiredAt ?? null,
        })),
      totals: {
        thisMonth: payments.filter((p) => p.createdAt >= monthStart).reduce((a, p) => a + p.amount, 0),
        allTime: payments.reduce((a, p) => a + p.amount, 0),
        pending: (reqs.data || []).filter((r: any) => r.status === 'pending').length,
      },
    });
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/admin/billing');
  }
});

async function recordPayment(req: import('express').Request, workspaceId: string, p: {
  plan: string; period: BillingPeriod; amount: number; method: string; reference: string | null; requestId?: string;
}) {
  const plan = normalizePlan(p.plan);
  const { start, end } = await extendPlan(workspaceId, plan, p.period);
  clearTrialCache(); // the workspace's members are unlocked at once, not after the cache runs out
  const { error } = await supabaseAdmin.from('payments').insert({
    workspace_id: workspaceId, request_id: p.requestId ?? null, plan, period: p.period, amount: p.amount, currency: BILLING_CURRENCY,
    method: p.method, reference: p.reference, period_start: start.toISOString(), period_end: end.toISOString(), recorded_by: req.user!.sub,
  });
  if (error) throw new Error(`Plan extended, but the payment was not recorded: ${error.message}`);
  return { start, end };
}

// POST /api/admin/billing/requests/:id/approve { note? }
router.post('/billing/requests/:id/approve', async (req, res) => {
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';
  try {
    const { data: r, error } = await supabaseAdmin.from('billing_requests').select('*').eq('id', req.params.id).maybeSingle();
    if (error) { if (isMissingTable(error)) return res.status(503).json(MIGRATION_REQUIRED); throw new Error(error.message); }
    if (!r) return res.status(404).json({ error: 'Request not found' });
    if (r.status !== 'pending') return res.status(409).json({ error: `This request is already ${r.status}.`, code: 'NOT_PENDING' });
    // Claim it first, so two admins cannot approve it twice.
    const { data: claimed } = await supabaseAdmin.from('billing_requests')
      .update({ status: 'approved', reviewed_by: req.user!.sub, reviewed_at: new Date().toISOString(), admin_note: note || null })
      .eq('id', r.id).eq('status', 'pending').select('id').maybeSingle();
    if (!claimed) return res.status(409).json({ error: 'Someone else already reviewed this request.', code: 'NOT_PENDING' });
    const { end } = await recordPayment(req, r.workspace_id, { plan: r.plan, period: r.period, amount: Number(r.amount), method: r.method, reference: r.reference, requestId: r.id });
    const owner = await workspaceOwner(r.workspace_id);
    void sendBillingNotice(r.workspace_id, 'approved', { plan: normalizePlan(r.plan), expiresAt: end.toISOString(), adminNote: note || null });
    void logAdminAction(req, 'billing.approve', { type: 'workspace', id: r.workspace_id, label: owner.workspaceName, details: { plan: r.plan, period: r.period, amount: Number(r.amount), reference: r.reference, until: end.toISOString() } });
    res.json({ ok: true, expiresAt: end.toISOString() });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/admin/billing/requests/:id/approve');
  }
});

// POST /api/admin/billing/requests/:id/reject { note }
router.post('/billing/requests/:id/reject', async (req, res) => {
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';
  if (!note) return res.status(400).json({ error: 'Say why, so the user knows what to fix.', code: 'VALIDATION_FAILED' });
  try {
    const { data, error } = await supabaseAdmin.from('billing_requests')
      .update({ status: 'rejected', reviewed_by: req.user!.sub, reviewed_at: new Date().toISOString(), admin_note: note })
      .eq('id', req.params.id).eq('status', 'pending').select('workspace_id, plan, reference').maybeSingle();
    if (error) { if (isMissingTable(error)) return res.status(503).json(MIGRATION_REQUIRED); throw new Error(error.message); }
    if (!data) return res.status(409).json({ error: 'This request is not pending any more.', code: 'NOT_PENDING' });
    void sendBillingNotice(data.workspace_id, 'rejected', { adminNote: note });
    const owner = await workspaceOwner(data.workspace_id);
    void logAdminAction(req, 'billing.reject', { type: 'workspace', id: data.workspace_id, label: owner.workspaceName, details: { plan: data.plan, reference: data.reference, note } });
    res.json({ ok: true });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/admin/billing/requests/:id/reject');
  }
});

const PaymentSchema = z.object({
  workspaceId: z.string().uuid(),
  plan: z.string().refine(isRenewablePlan, 'Pick a paid plan.'),
  period: PeriodSchema,
  amount: z.coerce.number().min(0).max(10_000_000).optional(),
  method: z.enum(PAYMENT_WALLETS, { message: 'Payments are made by Easypaisa.' }).default('Easypaisa'),
  reference: z.string().trim().max(120).optional(),
});

// POST /api/admin/billing/payments — record a payment received outside a request
router.post('/billing/payments', async (req, res) => {
  const parsed = PaymentSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Check the form.', code: 'VALIDATION_FAILED' });
  try {
    const d = parsed.data;
    const plan = d.plan as (typeof RENEWABLE_PLANS)[number];
    const amount = d.amount ?? priceFor(plan, d.period);
    const { end } = await recordPayment(req, d.workspaceId, { plan, period: d.period, amount, method: d.method, reference: d.reference || null });
    const owner = await workspaceOwner(d.workspaceId);
    void sendBillingNotice(d.workspaceId, 'approved', { plan, expiresAt: end.toISOString() });
    void logAdminAction(req, 'billing.record_payment', { type: 'workspace', id: d.workspaceId, label: owner.workspaceName, details: { plan, period: d.period, amount, method: d.method, until: end.toISOString() } });
    res.status(201).json({ ok: true, expiresAt: end.toISOString() });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/admin/billing/payments');
  }
});

// PATCH /api/admin/workspaces/:id/trial { trialEndsAt: ISO | null } — null puts it back to 14 days from sign-up
router.patch('/workspaces/:id/trial', async (req, res) => {
  const raw = req.body?.trialEndsAt;
  const trialEndsAt = raw === null ? null : typeof raw === 'string' && Number.isFinite(Date.parse(raw)) ? new Date(raw).toISOString() : undefined;
  if (trialEndsAt === undefined) return res.status(400).json({ error: 'Give a date, or null for 14 days from sign-up.', code: 'VALIDATION_FAILED' });
  try {
    await setTrialEnd(req.params.id, trialEndsAt);
    clearTrialCache();
    const owner = await workspaceOwner(req.params.id);
    void logAdminAction(req, 'workspace.set_trial_end', { type: 'workspace', id: req.params.id, label: owner.workspaceName, details: { trialEndsAt } });
    res.json({ ok: true, trialEndsAt });
  } catch (err: unknown) {
    respondWithError(res, err, 'PATCH /api/admin/workspaces/:id/trial');
  }
});

// PATCH /api/admin/workspaces/:id/expiry { expiresAt: ISO | null }
router.patch('/workspaces/:id/expiry', async (req, res) => {
  const raw = req.body?.expiresAt;
  const expiresAt = raw === null ? null : typeof raw === 'string' && Number.isFinite(Date.parse(raw)) ? new Date(raw).toISOString() : undefined;
  if (expiresAt === undefined) return res.status(400).json({ error: 'Give a date, or null for no end date.', code: 'VALIDATION_FAILED' });
  try {
    await setExpiry(req.params.id, expiresAt);
    const owner = await workspaceOwner(req.params.id);
    void logAdminAction(req, 'workspace.set_end_date', { type: 'workspace', id: req.params.id, label: owner.workspaceName, details: { expiresAt } });
    res.json({ ok: true, expiresAt });
  } catch (err: unknown) {
    respondWithError(res, err, 'PATCH /api/admin/workspaces/:id/expiry');
  }
});

// Pakistani mobile number: 03XXXXXXXXX, also accepted as +923… / 923… and with spaces or dashes.
const EasypaisaNumber = z.string().trim()
  .transform((v) => v.replace(/[\s-]/g, '').replace(/^\+?92/, '0'))
  .refine((v) => /^03\d{9}$/.test(v), 'Enter the Easypaisa number as 03XXXXXXXXX.');

const InstructionsSchema = z.object({
  number: EasypaisaNumber,
  title: z.string().trim().min(2, 'Enter the account title (the name on the Easypaisa account).').max(80),
  note: z.string().trim().max(1000).default(''),
});

// PUT /api/admin/billing/instructions { number, title, note }: the one Easypaisa account that receives payments
router.put('/billing/instructions', async (req, res) => {
  const parsed = InstructionsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Check the form.', code: 'VALIDATION_FAILED' });
  try {
    const { error } = await supabaseAdmin.from('platform_settings').upsert({
      key: 'billing_instructions', value: parsed.data, updated_by: req.user!.sub, updated_at: new Date().toISOString(),
    });
    if (error) { if (isMissingTable(error)) return res.status(503).json(MIGRATION_REQUIRED); throw new Error(error.message); }
    void logAdminAction(req, 'billing.update_instructions', { type: 'platform', details: { number: parsed.data.number, title: parsed.data.title } });
    res.json({ ok: true });
  } catch (err: unknown) {
    respondWithError(res, err, 'PUT /api/admin/billing/instructions');
  }
});

// ── Audit log ─────────────────────────────────────────────────────────────

// GET /api/admin/audit
router.get('/audit', async (_req, res) => {
  try {
    const { data, error } = await supabaseAdmin.from('admin_audit_log').select('*').order('created_at', { ascending: false }).limit(500);
    if (error) { if (isMissingTable(error)) return res.status(503).json(MIGRATION_REQUIRED); throw new Error(error.message); }
    res.json((data || []).map((e: any) => ({
      id: e.id, adminEmail: e.admin_email, action: e.action, targetType: e.target_type, targetId: e.target_id,
      targetLabel: e.target_label, details: e.details || {}, createdAt: e.created_at,
    })));
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/admin/audit');
  }
});

// ── Announcements ─────────────────────────────────────────────────────────

const AnnouncementSchema = z.object({
  title: z.string().trim().min(3).max(120),
  body: z.string().trim().max(1000).default(''),
  level: z.enum(['info', 'success', 'warning']).default('info'),
  audience: z.enum(['all', 'free', 'paid']).default('all'),
  endsAt: z.string().refine((v) => Number.isFinite(Date.parse(v)), 'Invalid end date').nullable().optional(),
  active: z.boolean().optional(),
});
const toAnnouncement = (a: any) => ({
  id: a.id, title: a.title, body: a.body, level: a.level, audience: a.audience, active: a.active,
  startsAt: a.starts_at, endsAt: a.ends_at, createdAt: a.created_at,
});

router.get('/announcements', async (_req, res) => {
  try {
    const { data, error } = await supabaseAdmin.from('announcements').select('*').order('created_at', { ascending: false }).limit(100);
    if (error) { if (isMissingTable(error)) return res.status(503).json(MIGRATION_REQUIRED); throw new Error(error.message); }
    res.json((data || []).map(toAnnouncement));
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/admin/announcements');
  }
});

router.post('/announcements', async (req, res) => {
  const parsed = AnnouncementSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Check the form.', code: 'VALIDATION_FAILED' });
  try {
    const d = parsed.data;
    const { data, error } = await supabaseAdmin.from('announcements').insert({
      title: d.title, body: d.body, level: d.level, audience: d.audience, active: d.active ?? true,
      ends_at: d.endsAt ? new Date(d.endsAt).toISOString() : null, created_by: req.user!.sub,
    }).select('*').single();
    if (error) { if (isMissingTable(error)) return res.status(503).json(MIGRATION_REQUIRED); throw new Error(error.message); }
    void logAdminAction(req, 'announcement.create', { type: 'announcement', id: data.id, label: d.title, details: { audience: d.audience, level: d.level } });
    res.status(201).json(toAnnouncement(data));
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/admin/announcements');
  }
});

router.patch('/announcements/:id', async (req, res) => {
  const active = req.body?.active;
  if (typeof active !== 'boolean') return res.status(400).json({ error: 'Send active: true or false.', code: 'VALIDATION_FAILED' });
  try {
    const { data, error } = await supabaseAdmin.from('announcements').update({ active }).eq('id', req.params.id).select('*').maybeSingle();
    if (error) { if (isMissingTable(error)) return res.status(503).json(MIGRATION_REQUIRED); throw new Error(error.message); }
    if (!data) return res.status(404).json({ error: 'Announcement not found' });
    void logAdminAction(req, active ? 'announcement.show' : 'announcement.hide', { type: 'announcement', id: data.id, label: data.title });
    res.json(toAnnouncement(data));
  } catch (err: unknown) {
    respondWithError(res, err, 'PATCH /api/admin/announcements/:id');
  }
});

router.delete('/announcements/:id', async (req, res) => {
  try {
    const { data, error } = await supabaseAdmin.from('announcements').delete().eq('id', req.params.id).select('id, title').maybeSingle();
    if (error) { if (isMissingTable(error)) return res.status(503).json(MIGRATION_REQUIRED); throw new Error(error.message); }
    if (!data) return res.status(404).json({ error: 'Announcement not found' });
    void logAdminAction(req, 'announcement.delete', { type: 'announcement', id: data.id, label: data.title });
    res.json({ ok: true });
  } catch (err: unknown) {
    respondWithError(res, err, 'DELETE /api/admin/announcements/:id');
  }
});

export default router;
