/**
 * Do-not-contact list, per workspace.
 *
 * Addresses land here when the recipient clicks the unsubscribe link in an outreach
 * email, when Resend reports a hard bounce or a spam complaint, or when the user adds
 * one by hand. Sending to a listed address is refused.
 *
 * Kept in workspaces.settings.doNotContact (live column from migration 00015) as
 * { email, at, reason }, newest first, capped so the row stays small.
 *
 * Unsubscribe links carry `<payload>/<signature>`: the payload is base64url JSON of
 * { w: workspace id, e: email }, signed with HMAC-SHA256 under a key derived from
 * the server's JWT secret, so nobody can unsubscribe an address they made up, and
 * no token has to be stored.
 */
import crypto from 'node:crypto';
import { supabaseAdmin } from '../lib/supabase';
import { env } from '../lib/env';

export type DoNotContactReason = 'unsubscribed' | 'bounced' | 'complained' | 'manual';
export interface DoNotContactEntry { email: string; at: string; reason: DoNotContactReason }

const MAX_ENTRIES = 5000;

const normalize = (email: string) => email.trim().toLowerCase();

const signingKey = () =>
  crypto.createHmac('sha256', String(env.supabaseJwtSecret || 'dev-only')).update('clientpilot:unsubscribe:v1').digest();

const sign = (payload: string) => crypto.createHmac('sha256', signingKey()).update(payload).digest('base64url');

export function unsubscribeUrl(workspaceId: string, email: string): string | undefined {
  const base = String(env.frontendUrl || '').split(',')[0].trim().replace(/\/$/, '');
  if (!base) return undefined;
  const payload = Buffer.from(JSON.stringify({ w: workspaceId, e: normalize(email) })).toString('base64url');
  return `${base}/u/${payload}/${sign(payload)}`;
}

/** The workspace and email in a link, or null if it was tampered with. */
export function readUnsubscribeToken(payload: string, signature: string): { workspaceId: string; email: string } | null {
  if (!payload || !signature || payload.length > 600) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  try {
    const { w, e } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof w === 'string' && typeof e === 'string' ? { workspaceId: w, email: e } : null;
  } catch {
    return null;
  }
}

async function readSettings(workspaceId: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await supabaseAdmin.from('workspaces').select('settings').eq('id', workspaceId).maybeSingle();
  if (error) throw error;
  return data ? ((data.settings as Record<string, unknown>) || {}) : null;
}

const entriesOf = (settings: Record<string, unknown> | null): DoNotContactEntry[] =>
  Array.isArray(settings?.doNotContact) ? (settings!.doNotContact as DoNotContactEntry[]).filter((x) => x && typeof x.email === 'string') : [];

export async function listDoNotContact(workspaceId: string): Promise<DoNotContactEntry[]> {
  return entriesOf(await readSettings(workspaceId));
}

export async function isDoNotContact(workspaceId: string, email: string): Promise<DoNotContactEntry | null> {
  const target = normalize(email);
  return (await listDoNotContact(workspaceId)).find((x) => x.email === target) ?? null;
}

/** Adds the address (no-op if already listed). Returns false if the workspace is unknown. */
export async function addDoNotContact(workspaceId: string, email: string, reason: DoNotContactReason): Promise<boolean> {
  const settings = await readSettings(workspaceId);
  if (!settings) return false;
  const target = normalize(email);
  const entries = entriesOf(settings);
  if (entries.some((x) => x.email === target)) return true;
  const next = [{ email: target, at: new Date().toISOString(), reason }, ...entries].slice(0, MAX_ENTRIES);
  const { error } = await supabaseAdmin.from('workspaces').update({ settings: { ...settings, doNotContact: next } }).eq('id', workspaceId);
  if (error) throw error;
  return true;
}

export async function removeDoNotContact(workspaceId: string, email: string): Promise<void> {
  const settings = await readSettings(workspaceId);
  if (!settings) return;
  const target = normalize(email);
  const next = entriesOf(settings).filter((x) => x.email !== target);
  const { error } = await supabaseAdmin.from('workspaces').update({ settings: { ...settings, doNotContact: next } }).eq('id', workspaceId);
  if (error) throw error;
}
