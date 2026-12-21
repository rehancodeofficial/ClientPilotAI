/**
 * Projects for a business that became a client: what was sold, its value, what has
 * been paid, and any monthly retainer.
 *
 *   POST   /api/leads/:id/projects          create
 *   PATCH  /api/leads/:id/projects/:pid     update fields
 *   DELETE /api/leads/:id/projects/:pid     remove
 *
 * Stored on the lead in raw_osm_tags under `clientpilot:projects` (no migration; the
 * lead list already carries it), at most 50 per client.
 */
import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';
import { respondWithError } from '../lib/errors';

const KEY = 'clientpilot:projects';
const MAX_PROJECTS = 50;

const STATUSES = ['planned', 'in_progress', 'delivered', 'cancelled'] as const;

const money = z.number().nonnegative().max(1_000_000_000);
const fields = {
  name: z.string().trim().min(1).max(120),
  status: z.enum(STATUSES),
  value: money,
  paid: money,
  monthly: money,
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  notes: z.string().trim().max(1000),
};
const createSchema = z.object({
  name: fields.name,
  status: fields.status.default('planned'),
  value: fields.value.default(0),
  paid: fields.paid.default(0),
  monthly: fields.monthly.default(0),
  currency: fields.currency.default('USD'),
  dueDate: fields.dueDate.default(null),
  notes: fields.notes.default(''),
});
const updateSchema = z.object(fields).partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export type Project = z.infer<typeof createSchema> & { id: string; createdAt: string; updatedAt: string };

async function workspaceOf(userId: string): Promise<string | null> {
  const { data } = await supabaseAdmin.from('profiles').select('workspace_id').eq('id', userId).maybeSingle();
  return data?.workspace_id ?? null;
}

/** Applies `change` to the lead's project list; null when the lead isn't in the workspace. */
async function withProjects(
  leadId: string,
  workspaceId: string,
  change: (projects: Project[]) => Project[] | { error: string; status: number },
): Promise<Project[] | { error: string; status: number } | null> {
  const { data: lead, error } = await supabaseAdmin
    .from('leads').select('id, raw_osm_tags').eq('id', leadId).eq('workspace_id', workspaceId).maybeSingle();
  if (error) throw error;
  if (!lead) return null;
  const tags = { ...((lead.raw_osm_tags as Record<string, unknown>) || {}) };
  const current = Array.isArray(tags[KEY]) ? (tags[KEY] as Project[]) : [];
  const next = change(current);
  if (!Array.isArray(next)) return next;
  tags[KEY] = next;
  const { error: writeError } = await supabaseAdmin
    .from('leads').update({ raw_osm_tags: tags }).eq('id', leadId).eq('workspace_id', workspaceId);
  if (writeError) throw writeError;
  return next;
}

const firstIssue = (e: z.ZodError) => {
  const i = e.issues[0];
  return `${i.path.join('.') || 'project'}: ${i.message}`;
};

export const projectsRouter = Router();

projectsRouter.post('/:id/projects', async (req, res) => {
  try {
    const parsed = createSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: firstIssue(parsed.error), code: 'INVALID_PROJECT' });
    const workspaceId = await workspaceOf(req.user!.sub);
    if (!workspaceId) return res.status(403).json({ error: 'No workspace found' });
    const now = new Date().toISOString();
    const project: Project = { ...parsed.data, id: crypto.randomUUID(), createdAt: now, updatedAt: now };
    const result = await withProjects(req.params.id, workspaceId, (list) =>
      list.length >= MAX_PROJECTS ? { error: `A client can have at most ${MAX_PROJECTS} projects.`, status: 400 } : [...list, project]);
    if (!result) return res.status(404).json({ error: 'Business not found' });
    if (!Array.isArray(result)) return res.status(result.status).json({ error: result.error });
    res.status(201).json({ projects: result, project });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/leads/:id/projects');
  }
});

projectsRouter.patch('/:id/projects/:pid', async (req, res) => {
  try {
    const parsed = updateSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: firstIssue(parsed.error), code: 'INVALID_PROJECT' });
    const workspaceId = await workspaceOf(req.user!.sub);
    if (!workspaceId) return res.status(403).json({ error: 'No workspace found' });
    const result = await withProjects(req.params.id, workspaceId, (list) => {
      if (!list.some((p) => p.id === req.params.pid)) return { error: 'Project not found', status: 404 };
      return list.map((p) => (p.id === req.params.pid ? { ...p, ...parsed.data, updatedAt: new Date().toISOString() } : p));
    });
    if (!result) return res.status(404).json({ error: 'Business not found' });
    if (!Array.isArray(result)) return res.status(result.status).json({ error: result.error });
    res.json({ projects: result });
  } catch (err: unknown) {
    respondWithError(res, err, 'PATCH /api/leads/:id/projects/:pid');
  }
});

projectsRouter.delete('/:id/projects/:pid', async (req, res) => {
  try {
    const workspaceId = await workspaceOf(req.user!.sub);
    if (!workspaceId) return res.status(403).json({ error: 'No workspace found' });
    const result = await withProjects(req.params.id, workspaceId, (list) => {
      if (!list.some((p) => p.id === req.params.pid)) return { error: 'Project not found', status: 404 };
      return list.filter((p) => p.id !== req.params.pid);
    });
    if (!result) return res.status(404).json({ error: 'Business not found' });
    if (!Array.isArray(result)) return res.status(result.status).json({ error: result.error });
    res.json({ projects: result });
  } catch (err: unknown) {
    respondWithError(res, err, 'DELETE /api/leads/:id/projects/:pid');
  }
});
