/**
 * Follow-ups and outcomes for a business after it has been contacted.
 *
 *   POST /api/leads/:id/follow-up   { dueAt: ISO | null, note? }   set or clear the reminder
 *   POST /api/leads/:id/outcome     { type, note? }                 replied / meeting / proposal / won / lost
 *
 * The reminder and the latest outcome live in the lead's `raw_osm_tags` under
 * `clientpilot:followup` and `clientpilot:outcome` (no migration, and the lead list
 * already carries them). Each outcome is also written to `outcome_events`, which the
 * Activity feed reads, so the history is kept.
 */
import crypto from 'node:crypto';
import { SEQUENCE_KEY, type Sequence } from '../services/sequences';
import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';
import { respondWithError } from '../lib/errors';

const FOLLOWUP_KEY = 'clientpilot:followup';
const OUTCOME_KEY = 'clientpilot:outcome';

export const OUTCOME_TYPES = ['replied', 'meeting_booked', 'proposal_sent', 'won', 'lost'] as const;

async function workspaceOf(userId: string): Promise<string | null> {
  const { data } = await supabaseAdmin.from('profiles').select('workspace_id').eq('id', userId).maybeSingle();
  return data?.workspace_id ?? null;
}

/** Read-modify-write of a lead's tags, scoped to the workspace. Returns null if not found. */
async function updateTags(
  leadId: string,
  workspaceId: string,
  change: (tags: Record<string, unknown>) => void,
): Promise<Record<string, unknown> | null> {
  const { data: lead, error } = await supabaseAdmin
    .from('leads').select('id, raw_osm_tags').eq('id', leadId).eq('workspace_id', workspaceId).maybeSingle();
  if (error) throw error;
  if (!lead) return null;
  const tags = { ...((lead.raw_osm_tags as Record<string, unknown>) || {}) };
  change(tags);
  const { error: writeError } = await supabaseAdmin
    .from('leads').update({ raw_osm_tags: tags }).eq('id', leadId).eq('workspace_id', workspaceId);
  if (writeError) throw writeError;
  return tags;
}

/**
 * After a first message goes out, remind the user in `days` unless a reminder is
 * already set. Never throws: a missing reminder must not fail a send.
 */
export async function scheduleFollowUpIfNone(leadId: string, workspaceId: string, days = 3, channel = 'email'): Promise<void> {
  try {
    await updateTags(leadId, workspaceId, (tags) => {
      if (tags[FOLLOWUP_KEY]) return;
      tags[FOLLOWUP_KEY] = {
        dueAt: new Date(Date.now() + days * 86_400_000).toISOString(),
        note: `Follow up on the ${channel} sent ${new Date().toISOString().slice(0, 10)}`,
        setAt: new Date().toISOString(),
      };
    });
  } catch (err) {
    console.warn(`[followup:${leadId}] could not schedule: ${err instanceof Error ? err.message : err}`);
  }
}

export const followUpsRouter = Router();

const followUpSchema = z.object({
  dueAt: z.string().datetime({ offset: true }).nullable(),
  note: z.string().trim().max(300).optional().default(''),
});

followUpsRouter.post('/:id/follow-up', async (req, res) => {
  try {
    const parsed = followUpSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'dueAt must be a date-time or null.', code: 'INVALID_FOLLOWUP' });
    const workspaceId = await workspaceOf(req.user!.sub);
    if (!workspaceId) return res.status(403).json({ error: 'No workspace found' });

    const { dueAt, note } = parsed.data;
    const tags = await updateTags(req.params.id, workspaceId, (t) => {
      if (dueAt) t[FOLLOWUP_KEY] = { dueAt, note, setAt: new Date().toISOString() };
      else delete t[FOLLOWUP_KEY];
    });
    if (!tags) return res.status(404).json({ error: 'Business not found' });
    res.json({ followUp: tags[FOLLOWUP_KEY] ?? null });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/leads/:id/follow-up');
  }
});

const outcomeSchema = z.object({
  type: z.enum(OUTCOME_TYPES),
  note: z.string().trim().max(500).optional().default(''),
});

const OUTCOME_LABEL: Record<(typeof OUTCOME_TYPES)[number], string> = {
  replied: 'They replied',
  meeting_booked: 'Meeting booked',
  proposal_sent: 'Proposal sent',
  won: 'Won: now a client',
  lost: 'Not interested',
};

followUpsRouter.post('/:id/outcome', async (req, res) => {
  try {
    const parsed = outcomeSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: `type must be one of ${OUTCOME_TYPES.join(', ')}.`, code: 'INVALID_OUTCOME' });
    const workspaceId = await workspaceOf(req.user!.sub);
    if (!workspaceId) return res.status(403).json({ error: 'No workspace found' });

    const { type, note } = parsed.data;
    const at = new Date().toISOString();
    const tags = await updateTags(req.params.id, workspaceId, (t) => {
      t[OUTCOME_KEY] = { type, at };
      // A decided deal needs no reminder; replies and meetings keep whatever the user set.
      if (type === 'won' || type === 'lost') delete t[FOLLOWUP_KEY];
      // Any answer from the business ends the automatic follow-up emails.
      const seq = t[SEQUENCE_KEY] as Sequence | undefined;
      if (seq?.status === 'active') t[SEQUENCE_KEY] = { ...seq, status: 'stopped', stopReason: type, nextAt: null };
    });
    if (!tags) return res.status(404).json({ error: 'Business not found' });

    const { error: eventError } = await supabaseAdmin.from('outcome_events').insert({
      lead_id: req.params.id,
      workspace_id: workspaceId,
      event_type: type,
      source: 'user_action',
      notes: note || OUTCOME_LABEL[type],
    });
    if (eventError) console.warn(`[outcome:${req.params.id}] event not recorded: ${eventError.message}`);

    let stage: string | null = null;
    if (type === 'won') {
      const { error: stageError } = await supabaseAdmin.from('pipeline_stages').insert({
        lead_id: req.params.id, workspace_id: workspaceId, stage: 'client', changed_by: req.user!.sub,
      });
      if (stageError) throw stageError;
      stage = 'client';
    }

    res.json({ outcome: tags[OUTCOME_KEY], followUp: tags[FOLLOWUP_KEY] ?? null, stage });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/leads/:id/outcome');
  }
});

// ─── Notes ────────────────────────────────────────────────────────────────────
//   POST   /api/leads/:id/notes        { text }   add a note (newest first, max 100)
//   DELETE /api/leads/:id/notes/:nid             remove one
// Kept in raw_osm_tags under `clientpilot:notes`.
const NOTES_KEY = 'clientpilot:notes';
const noteSchema = z.object({ text: z.string().trim().min(1).max(2000) });

followUpsRouter.post('/:id/notes', async (req, res) => {
  try {
    const parsed = noteSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Write a note of up to 2,000 characters.', code: 'INVALID_NOTE' });
    const workspaceId = await workspaceOf(req.user!.sub);
    if (!workspaceId) return res.status(403).json({ error: 'No workspace found' });
    const { data: author } = await supabaseAdmin.from('profiles').select('full_name').eq('id', req.user!.sub).maybeSingle();
    const note = {
      id: crypto.randomUUID(),
      text: parsed.data.text,
      at: new Date().toISOString(),
      by: author?.full_name || null,
    };
    const tags = await updateTags(req.params.id, workspaceId, (t) => {
      const list = Array.isArray(t[NOTES_KEY]) ? (t[NOTES_KEY] as unknown[]) : [];
      t[NOTES_KEY] = [note, ...list].slice(0, 100);
    });
    if (!tags) return res.status(404).json({ error: 'Business not found' });
    res.status(201).json({ notes: tags[NOTES_KEY] });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/leads/:id/notes');
  }
});

followUpsRouter.delete('/:id/notes/:nid', async (req, res) => {
  try {
    const workspaceId = await workspaceOf(req.user!.sub);
    if (!workspaceId) return res.status(403).json({ error: 'No workspace found' });
    const tags = await updateTags(req.params.id, workspaceId, (t) => {
      const list = Array.isArray(t[NOTES_KEY]) ? (t[NOTES_KEY] as { id: string }[]) : [];
      t[NOTES_KEY] = list.filter((n) => n.id !== req.params.nid);
    });
    if (!tags) return res.status(404).json({ error: 'Business not found' });
    res.json({ notes: tags[NOTES_KEY] });
  } catch (err: unknown) {
    respondWithError(res, err, 'DELETE /api/leads/:id/notes/:nid');
  }
});

// ─── Automatic follow-up emails ───────────────────────────────────────────────
//   POST  /api/leads/:id/sequence/stop          stop the remaining follow-ups
//   PATCH /api/leads/:id/sequence  { steps }    edit the text of steps not sent yet
const editSequenceSchema = z.object({
  steps: z.array(z.object({ body: z.string().trim().min(10).max(5000) })).min(1).max(3),
});

followUpsRouter.post('/:id/sequence/stop', async (req, res) => {
  try {
    const workspaceId = await workspaceOf(req.user!.sub);
    if (!workspaceId) return res.status(403).json({ error: 'No workspace found' });
    let found = true;
    const tags = await updateTags(req.params.id, workspaceId, (t) => {
      const seq = t[SEQUENCE_KEY] as Sequence | undefined;
      if (!seq) { found = false; return; }
      if (seq.status === 'active') t[SEQUENCE_KEY] = { ...seq, status: 'stopped', stopReason: 'stopped_by_user', nextAt: null };
    });
    if (!tags) return res.status(404).json({ error: 'Business not found' });
    if (!found) return res.status(404).json({ error: 'No follow-ups are scheduled for this business.' });
    res.json({ sequence: tags[SEQUENCE_KEY] });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/leads/:id/sequence/stop');
  }
});

followUpsRouter.patch('/:id/sequence', async (req, res) => {
  try {
    const parsed = editSequenceSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Each follow-up needs at least 10 characters.', code: 'INVALID_SEQUENCE' });
    const workspaceId = await workspaceOf(req.user!.sub);
    if (!workspaceId) return res.status(403).json({ error: 'No workspace found' });
    let problem: string | null = null;
    const tags = await updateTags(req.params.id, workspaceId, (t) => {
      const seq = t[SEQUENCE_KEY] as Sequence | undefined;
      if (!seq || seq.status !== 'active') { problem = 'There are no follow-ups waiting to be sent.'; return; }
      if (parsed.data.steps.length !== seq.steps.length) { problem = 'The number of follow-ups does not match.'; return; }
      t[SEQUENCE_KEY] = { ...seq, steps: seq.steps.map((s, i) => (s.sentAt ? s : { ...s, body: parsed.data.steps[i].body })) };
    });
    if (!tags) return res.status(404).json({ error: 'Business not found' });
    if (problem) return res.status(409).json({ error: problem });
    res.json({ sequence: tags[SEQUENCE_KEY] });
  } catch (err: unknown) {
    respondWithError(res, err, 'PATCH /api/leads/:id/sequence');
  }
});
