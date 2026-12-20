import { Router } from 'express';
import type { User } from '@supabase/supabase-js';
import { supabaseAdmin } from '../lib/supabase';
import { PLANS, isPlan, seatLimitFor, accountTypeFor } from '../lib/plans';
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

// ── Platform-wide records ─────────────────────────────────────────────────────
// select('*') where the live schema may lag the migrations, so a missing
// column never empties a list. Each list is newest first, capped at 1000.
const RECORD_LIMIT = 1000;

async function workspaceNames(): Promise<Map<string, string>> {
  const { data } = await supabaseAdmin.from('workspaces').select('id, name');
  return new Map((data || []).map((w) => [w.id as string, (w.name as string) || 'Workspace']));
}

const tag = (tags: unknown, key: string): string | null => {
  const v = (tags as Record<string, unknown> | null)?.[key];
  return typeof v === 'string' && v ? v : null;
};

// GET /api/admin/leads — every business in every workspace
router.get('/leads', async (_req, res) => {
  try {
    const [names, leadsRes, scoresRes] = await Promise.all([
      workspaceNames(),
      supabaseAdmin.from('leads').select('*').order('created_at', { ascending: false }).limit(RECORD_LIMIT),
      supabaseAdmin.from('lead_scores').select('lead_id, overall_score'),
    ]);
    if (leadsRes.error) throw leadsRes.error;
    const scoreBy = new Map((scoresRes.data || []).map((s) => [s.lead_id as string, s.overall_score as number]));
    res.json((leadsRes.data || []).map((l) => ({
      id: l.id,
      name: l.business_name,
      category: l.category,
      city: l.city,
      address: l.address ?? null,
      phone: l.contact_phone || l.phone || null,
      email: l.contact_email || null,
      website: l.website_url || l.website || null,
      score: scoreBy.get(l.id) ?? 0,
      saved: !!tag(l.raw_osm_tags, 'clientpilot:saved_at'),
      outreachStatus: l.outreach_status ?? null,
      workspaceId: l.workspace_id,
      workspaceName: names.get(l.workspace_id) || '—',
      createdAt: l.created_at,
    })));
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/admin/leads');
  }
});

// GET /api/admin/messages — every outreach email in every workspace
router.get('/messages', async (_req, res) => {
  try {
    const [names, msgRes] = await Promise.all([
      workspaceNames(),
      supabaseAdmin.from('outreach_messages').select('*').order('created_at', { ascending: false }).limit(RECORD_LIMIT),
    ]);
    if (msgRes.error) throw msgRes.error;
    const leadIds = [...new Set((msgRes.data || []).map((m) => m.lead_id as string))];
    const leadBy = new Map<string, Record<string, any>>();
    for (let i = 0; i < leadIds.length; i += 150) {
      const { data } = await supabaseAdmin.from('leads').select('*').in('id', leadIds.slice(i, i + 150));
      (data || []).forEach((l) => leadBy.set(l.id, l));
    }
    res.json((msgRes.data || []).map((m) => {
      const lead = leadBy.get(m.lead_id);
      return {
        id: m.id,
        leadId: m.lead_id,
        business: lead?.business_name ?? 'Deleted business',
        to: lead?.contact_email ?? null,
        subject: m.subject || '(no subject)',
        body: m.content || '',
        status: m.status || 'draft',
        workspaceName: lead ? names.get(lead.workspace_id) || '—' : '—',
        sentAt: lead?.outreach_sent_at ?? null,
        createdAt: m.created_at,
      };
    }));
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/admin/messages');
  }
});

// GET /api/admin/proposals — every proposal in every workspace
router.get('/proposals', async (_req, res) => {
  try {
    const [names, propRes] = await Promise.all([
      workspaceNames(),
      supabaseAdmin.from('proposals').select('*, leads(business_name, city)').order('updated_at', { ascending: false }).limit(RECORD_LIMIT),
    ]);
    if (propRes.error) throw propRes.error;
    res.json((propRes.data || []).map((p) => {
      const lead = (Array.isArray(p.leads) ? p.leads[0] : p.leads) as { business_name?: string; city?: string } | null;
      return {
        id: p.id,
        title: p.title,
        content: p.content,
        status: p.status,
        business: lead?.business_name ?? 'Deleted business',
        city: lead?.city ?? null,
        workspaceName: names.get(p.workspace_id) || '—',
        createdAt: p.created_at,
        updatedAt: p.updated_at,
      };
    }));
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/admin/proposals');
  }
});

export default router;
