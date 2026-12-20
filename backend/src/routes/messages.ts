/**
 * /api/messages — the workspace's outreach message record.
 *
 * The Message Records page previously derived its table from whatever leads
 * happened to be in the frontend store, so opening it directly showed an
 * endless skeleton and navigating to it after a partial lead load showed a
 * partial history. This router is the single source of truth: every outreach
 * message in the workspace, newest first, with the business it belongs to.
 */

import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';
import { respondWithError } from '../lib/errors';
import { updateLead } from '../services/leadUpdate';

const router = Router();

async function workspaceIdFor(userId: string): Promise<string | null> {
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('workspace_id')
    .eq('id', userId)
    .single();
  return profile?.workspace_id ?? null;
}

const ListSchema = z.object({
  status: z.enum(['draft', 'approved', 'sent', 'failed', 'all']).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

// GET /api/messages — every outreach message in the workspace
router.get('/', async (req, res) => {
  try {
    const { status = 'all', limit = 200 } = ListSchema.parse(req.query);
    const workspaceId = await workspaceIdFor(req.user!.sub);
    if (!workspaceId) return res.status(403).json({ error: 'No workspace found' });

    // outreach_messages has no workspace_id column, so the workspace filter is
    // applied through the lead it belongs to.
    const { data: leads, error: leadsError } = await supabaseAdmin
      .from('leads')
      .select('id, business_name, category, city, contact_email, outreach_status, outreach_sent_at')
      .eq('workspace_id', workspaceId);

    if (leadsError) throw leadsError;

    const leadById = new Map((leads || []).map((lead) => [lead.id as string, lead]));
    if (leadById.size === 0) {
      return res.json({ messages: [], counts: { total: 0, draft: 0, sent: 0, approved: 0, failed: 0 } });
    }

    // Joined on the lead's workspace instead of listing every lead id in the
    // URL, which fails once a workspace has a few hundred leads.
    let query = supabaseAdmin
      .from('outreach_messages')
      .select('*, leads!inner(workspace_id)')
      .eq('leads.workspace_id', workspaceId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (status !== 'all') query = query.eq('status', status);

    const { data: rows, error } = await query;
    if (error) throw error;

    const messages = (rows || []).map((row) => {
      const lead = leadById.get(row.lead_id as string);
      return {
        id: row.id,
        leadId: row.lead_id,
        leadName: lead?.business_name ?? 'Unknown business',
        leadCategory: lead?.category ?? null,
        leadCity: lead?.city ?? null,
        recipientEmail: lead?.contact_email ?? null,
        subject: row.subject || '(no subject)',
        body: row.content || '',
        status: row.status || 'draft',
        variant: row.variant ?? 1,
        generatedByAi: row.generated_by_ai ?? false,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        sentAt: lead?.outreach_sent_at ?? null,
      };
    });

    const counts = messages.reduce(
      (acc, message) => {
        acc.total += 1;
        const key = message.status as keyof typeof acc;
        if (key in acc && key !== 'total') acc[key] += 1;
        return acc;
      },
      { total: 0, draft: 0, approved: 0, sent: 0, failed: 0 }
    );

    res.json({ messages, counts });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid query', details: err.issues });
    }
    respondWithError(res, err, 'GET /api/messages');
  }
});

// DELETE /api/messages/:id — remove one email from the workspace's record.
// A draft is also cleared from its business, so it does not come back in the
// business panel. A sent email keeps the business's sent date, because the
// daily sending limit counts from it.
router.delete('/:id', async (req, res) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: 'Invalid message id' });
    const workspaceId = await workspaceIdFor(req.user!.sub);
    if (!workspaceId) return res.status(403).json({ error: 'No workspace found' });

    const { data: row, error: findErr } = await supabaseAdmin
      .from('outreach_messages')
      .select('id, lead_id, leads!inner(workspace_id)')
      .eq('id', id.data)
      .eq('leads.workspace_id', workspaceId)
      .maybeSingle();
    if (findErr) throw findErr;
    if (!row) return res.status(404).json({ error: 'Email not found in your workspace' });

    const { error: delErr } = await supabaseAdmin.from('outreach_messages').delete().eq('id', row.id);
    if (delErr) throw delErr;

    // select('*'): a column missing from the live schema must not break the delete.
    const { data: lead } = await supabaseAdmin
      .from('leads')
      .select('*')
      .eq('id', row.lead_id)
      .eq('workspace_id', workspaceId)
      .maybeSingle();
    if (lead && lead.outreach_status !== 'sent') {
      await updateLead(row.lead_id as string, workspaceId, {
        outreach_subject: null,
        outreach_body: null,
        updated_at: new Date().toISOString(),
      });
    }

    res.json({ deleted: true, id: row.id });
  } catch (err: unknown) {
    respondWithError(res, err, 'DELETE /api/messages/:id');
  }
});

export default router;
