import { Router } from 'express';
import type { User } from '@supabase/supabase-js';
import { supabaseAdmin } from '../lib/supabase';
import { PLANS, PLAN_LABELS, isPlan, seatLimitFor, accountTypeFor, limitsFor, normalizePlan } from '../lib/plans';
import { monthStartUtc } from '../services/planUsage';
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

      return {
        id: u.id,
        email: u.email,
        fullName: profile?.full_name || u.user_metadata?.full_name || 'Unnamed User',
        role: profile?.role || 'user',
        createdAt: u.created_at,
        lastSignInAt: u.last_sign_in_at,
        workspace: workspace ? {
          id: workspace.id,
          name: workspace.name,
          plan: workspace.plan || 'free',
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

    const { data, error } = await supabaseAdmin
      .from('workspaces')
      .update({ plan })
      .eq('id', id)
      .select('id, name, owner_id, plan, created_at')
      .maybeSingle();

    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Workspace not found' });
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
      allRows<{ id: string; name: string; plan: string | null; owner_id: string; created_at: string }>('workspaces', 'id, name, plan, owner_id, created_at'),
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

export default router;
