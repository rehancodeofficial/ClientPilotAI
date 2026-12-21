/**
 * Unsubscribe and the do-not-contact list.
 *
 *   GET    /api/public/unsubscribe/:payload/:sig   (public) who the link is for, masked
 *   POST   /api/public/unsubscribe/:payload/:sig   (public) add the address to the list
 *   GET    /api/workspace/do-not-contact           (member) the list
 *   POST   /api/workspace/do-not-contact {email}   (member) add an address by hand
 *   DELETE /api/workspace/do-not-contact {email}   (owner)  remove one
 *
 * The public GET changes nothing, so link scanners in mail filters that open every
 * link can't unsubscribe someone; the page asks the person to press a button first.
 */
import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';
import { respondWithError } from '../lib/errors';
import { addDoNotContact, listDoNotContact, readUnsubscribeToken, removeDoNotContact } from '../services/doNotContact';
import { loadAgencyProfile } from './profile';

const mask = (email: string) => {
  const [user, domain] = email.split('@');
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(1, user.length - 2))}@${domain ?? ''}`;
};

export const publicUnsubscribeRouter = Router();

publicUnsubscribeRouter.get('/:payload/:sig', async (req, res) => {
  try {
    const token = readUnsubscribeToken(req.params.payload, req.params.sig);
    if (!token) return res.status(404).json({ error: 'This link is not valid.', code: 'BAD_LINK' });
    const [{ data: ws }, agency] = await Promise.all([
      supabaseAdmin.from('workspaces').select('name').eq('id', token.workspaceId).maybeSingle(),
      loadAgencyProfile(token.workspaceId),
    ]);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ email: mask(token.email), sender: agency.displayName || ws?.name || null });
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/public/unsubscribe');
  }
});

publicUnsubscribeRouter.post('/:payload/:sig', async (req, res) => {
  try {
    const token = readUnsubscribeToken(req.params.payload, req.params.sig);
    if (!token) return res.status(404).json({ error: 'This link is not valid.', code: 'BAD_LINK' });
    const ok = await addDoNotContact(token.workspaceId, token.email, 'unsubscribed');
    if (!ok) return res.status(404).json({ error: 'This link is not valid.', code: 'BAD_LINK' });
    res.json({ ok: true });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/public/unsubscribe');
  }
});

export const doNotContactRouter = Router();

async function membership(userId: string) {
  const { data: profile } = await supabaseAdmin.from('profiles').select('workspace_id').eq('id', userId).maybeSingle();
  if (!profile?.workspace_id) return null;
  const { data: ws } = await supabaseAdmin.from('workspaces').select('id, owner_id').eq('id', profile.workspace_id).maybeSingle();
  return ws ? { workspaceId: ws.id as string, isOwner: ws.owner_id === userId } : null;
}

const emailSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254) });

doNotContactRouter.get('/do-not-contact', async (req, res) => {
  try {
    const m = await membership(req.user!.sub);
    if (!m) return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    res.json({ entries: await listDoNotContact(m.workspaceId), canRemove: m.isOwner });
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/workspace/do-not-contact');
  }
});

doNotContactRouter.post('/do-not-contact', async (req, res) => {
  try {
    const parsed = emailSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Enter a valid email address.', code: 'INVALID_EMAIL' });
    const m = await membership(req.user!.sub);
    if (!m) return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    await addDoNotContact(m.workspaceId, parsed.data.email, 'manual');
    res.json({ entries: await listDoNotContact(m.workspaceId), canRemove: m.isOwner });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/workspace/do-not-contact');
  }
});

doNotContactRouter.delete('/do-not-contact', async (req, res) => {
  try {
    const parsed = emailSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Enter a valid email address.', code: 'INVALID_EMAIL' });
    const m = await membership(req.user!.sub);
    if (!m) return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    if (!m.isOwner) return res.status(403).json({ error: 'Only the workspace owner can remove an address.', code: 'NOT_OWNER' });
    await removeDoNotContact(m.workspaceId, parsed.data.email);
    res.json({ entries: await listDoNotContact(m.workspaceId), canRemove: true });
  } catch (err: unknown) {
    respondWithError(res, err, 'DELETE /api/workspace/do-not-contact');
  }
});
