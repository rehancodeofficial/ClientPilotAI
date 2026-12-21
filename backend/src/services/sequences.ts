/**
 * Automatic follow-up emails.
 *
 * When the first outreach email is sent, up to three follow-ups are scheduled
 * (default: 3 and 7 days later). A background loop sends each one when it is
 * due, as a reply ("Re: …") from the same sender, and stops the moment there is
 * a reason not to write again:
 *   • any outcome was recorded (replied, meeting, proposal, won, not interested)
 *   • the business became a client
 *   • the address unsubscribed, bounced or complained (do-not-contact list)
 *   • the user stopped it, or sent a new first email
 *
 * State lives on the lead in raw_osm_tags["clientpilot:sequence"]; the workspace
 * default (on/off, which days) in workspaces.settings.followUpSequence.
 */
import { supabaseAdmin } from '../lib/supabase';
import { resend, sendEmail, getOutreachAddress, getOutreachEmailHtml } from './email';
import { isDoNotContact, unsubscribeUrl } from './doNotContact';
import { workspacePlan } from './planUsage';
import { limitsFor } from '../lib/plans';
// replies.ts imports this module too; the cycle is safe because both are only used inside functions.
import { replyAddressFor as replyAddressForLead } from './replies';

export const SEQUENCE_KEY = 'clientpilot:sequence';
const OUTCOME_KEY = 'clientpilot:outcome';
const FOLLOWUP_KEY = 'clientpilot:followup';
/** PostgREST path to the sequence object (the key has a colon, so it is quoted). */
const SEQ_PATH = `raw_osm_tags->"${SEQUENCE_KEY}"`;

const MAX_STEPS = 3;
const TICK_MS = 5 * 60 * 1000;
const BATCH = 25;
const MAX_ATTEMPTS = 3;

export type StopReason = 'plan' | 'replied' | 'meeting_booked' | 'proposal_sent' | 'won' | 'lost' | 'client'
  | 'do_not_contact' | 'stopped_by_user' | 'replaced' | 'failed';

export interface SequenceStep {
  afterDays: number;
  body: string;
  sentAt?: string | null;
  error?: string | null;
}

export interface Sequence {
  status: 'active' | 'finished' | 'stopped';
  stopReason?: StopReason | null;
  recipient: string;
  subject: string;
  /** First email, quoted under each follow-up. */
  firstBody: string;
  firstSentAt: string;
  senderUserId: string;
  steps: SequenceStep[];
  /** When the next step is due; null when nothing is left to send. */
  nextAt: string | null;
  lastSentAt?: string | null;
  attempts?: number;
}

export interface SequenceSettings { enabled: boolean; days: number[] }
export const DEFAULT_SEQUENCE: SequenceSettings = { enabled: true, days: [3, 7] };

export function normalizeSequenceSettings(raw: unknown): SequenceSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<SequenceSettings>;
  const days = Array.isArray(r.days)
    ? [...new Set(r.days.map((d) => Math.round(Number(d))).filter((d) => d >= 1 && d <= 60))].sort((a, b) => a - b).slice(0, MAX_STEPS)
    : DEFAULT_SEQUENCE.days;
  return { enabled: r.enabled !== false, days: days.length ? days : DEFAULT_SEQUENCE.days };
}

export async function loadSequenceSettings(workspaceId: string): Promise<SequenceSettings> {
  const { data } = await supabaseAdmin.from('workspaces').select('settings').eq('id', workspaceId).maybeSingle();
  return normalizeSequenceSettings((data?.settings as Record<string, unknown> | null)?.followUpSequence);
}

/** Default wording for step `i` (0-based) when the user wrote none. */
export function defaultFollowUpBody(i: number, businessName: string, senderName?: string): string {
  const sign = senderName ? `\n\n${senderName}` : '';
  if (i === 0) {
    return `Hi, just following up on my email below in case it got buried. Would it help if I sent a short free report on what I found for ${businessName}? A simple yes or no is fine.${sign}`;
  }
  // Later steps close politely, so the last word is never pushy.
  return `Hi, I'll leave it here so I don't fill your inbox. If ${businessName} ever wants help with this, just reply to this email and I'll pick it up.${sign}`;
}

const addDays = (iso: string, days: number) => new Date(Date.parse(iso) + days * 86_400_000).toISOString();

/** The plan for a new sequence, or null when follow-ups are off or none are given. */
export function buildSequence(input: {
  recipient: string; subject: string; firstBody: string; firstSentAt: string; senderUserId: string;
  steps: { afterDays: number; body: string }[];
}): Sequence | null {
  const steps = input.steps
    .filter((s) => s.body.trim() && s.afterDays >= 1 && s.afterDays <= 60)
    .sort((a, b) => a.afterDays - b.afterDays)
    .slice(0, MAX_STEPS)
    .map((s) => ({ afterDays: Math.round(s.afterDays), body: s.body.trim().slice(0, 5000), sentAt: null, error: null }));
  if (!steps.length) return null;
  return {
    status: 'active', stopReason: null,
    recipient: input.recipient, subject: input.subject, firstBody: input.firstBody.slice(0, 10000),
    firstSentAt: input.firstSentAt, senderUserId: input.senderUserId,
    steps, nextAt: addDays(input.firstSentAt, steps[0].afterDays), lastSentAt: null, attempts: 0,
  };
}

/** Why this sequence must not send again, if there is a reason. */
async function stopReasonFor(lead: Record<string, any>, seq: Sequence): Promise<StopReason | null> {
  const tags = (lead.raw_osm_tags || {}) as Record<string, any>;
  const outcome = tags[OUTCOME_KEY]?.type as StopReason | undefined;
  // Only outcomes recorded after the first email count: an old "lost" from a
  // previous attempt is replaced when the user writes again.
  if (outcome && Date.parse(tags[OUTCOME_KEY]?.at ?? '') >= Date.parse(seq.firstSentAt)) return outcome;
  const { data: stage } = await supabaseAdmin.from('pipeline_stages')
    .select('stage').eq('lead_id', lead.id).order('changed_at', { ascending: false }).limit(1).maybeSingle();
  if (stage?.stage === 'client') return 'client';
  if (await isDoNotContact(lead.workspace_id, seq.recipient)) return 'do_not_contact';
  return null;
}

/** Writes the sequence back only if nobody changed it meanwhile (compare-and-set on the old JSON). */
async function saveSequence(lead: Record<string, any>, before: Sequence, next: Sequence | null): Promise<boolean> {
  const { data: fresh } = await supabaseAdmin.from('leads').select('raw_osm_tags').eq('id', lead.id).maybeSingle();
  const tags = { ...((fresh?.raw_osm_tags as Record<string, unknown>) || {}) };
  if (JSON.stringify(tags[SEQUENCE_KEY]) !== JSON.stringify(before)) return false;
  if (next) tags[SEQUENCE_KEY] = next; else delete tags[SEQUENCE_KEY];
  const { error } = await supabaseAdmin.from('leads').update({ raw_osm_tags: tags }).eq('id', lead.id);
  if (error) throw error;
  return true;
}

/** After the last follow-up with no answer: remind the user to try another way. */
async function remindAfterSequence(leadId: string) {
  const { data } = await supabaseAdmin.from('leads').select('raw_osm_tags').eq('id', leadId).maybeSingle();
  const tags = { ...((data?.raw_osm_tags as Record<string, unknown>) || {}) };
  if (tags[FOLLOWUP_KEY]) return;
  tags[FOLLOWUP_KEY] = {
    dueAt: addDays(new Date().toISOString(), 3),
    note: 'No reply to the emails. Try a call or WhatsApp.',
    setAt: new Date().toISOString(),
  };
  await supabaseAdmin.from('leads').update({ raw_osm_tags: tags }).eq('id', leadId);
}

async function followUpsSentToday(workspaceId: string): Promise<number> {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count } = await supabaseAdmin.from('leads').select('id', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId).gte(`${SEQ_PATH}->>lastSentAt`, since);
  return count ?? 0;
}

async function firstEmailsSentToday(workspaceId: string): Promise<number> {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count } = await supabaseAdmin.from('leads').select('id', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId).gte('outreach_sent_at', since);
  return count ?? 0;
}

const quote = (text: string, sentAt: string) =>
  `\n\nOn ${new Date(sentAt).toUTCString().slice(0, 16)} I wrote:\n${text.split('\n').map((l) => `> ${l}`).join('\n')}`;

/** Sends one due step, or stops/postpones. Returns what happened, for logs and tests. */
export async function processLead(lead: Record<string, any>, now = new Date()): Promise<string> {
  const seq = (lead.raw_osm_tags || {})[SEQUENCE_KEY] as Sequence | undefined;
  if (!seq || seq.status !== 'active' || !seq.nextAt) return 'skip';
  if (Date.parse(seq.nextAt) > now.getTime()) return 'not_due';

  const limits = limitsFor(await workspacePlan(lead.workspace_id));
  // Downgraded to a plan without automatic follow-ups: stop rather than send.
  const reason = limits.autoFollowUps ? await stopReasonFor(lead, seq) : 'plan';
  if (reason) {
    await saveSequence(lead, seq, { ...seq, status: 'stopped', stopReason: reason, nextAt: null });
    return `stopped:${reason}`;
  }

  const index = seq.steps.findIndex((s) => !s.sentAt);
  if (index === -1) {
    await saveSequence(lead, seq, { ...seq, status: 'finished', nextAt: null });
    return 'finished';
  }

  // Same daily cap as first emails, shared with them.
  const limit = limitsFor(await workspacePlan(lead.workspace_id)).emailsPerDay;
  if ((await firstEmailsSentToday(lead.workspace_id)) + (await followUpsSentToday(lead.workspace_id)) >= limit) {
    await saveSequence(lead, seq, { ...seq, nextAt: addDays(now.toISOString(), 1 / 24) });
    return 'postponed:daily_limit';
  }
  if (!resend) return 'skip:no_email_provider';

  const { data: profile } = await supabaseAdmin.from('profiles').select('full_name').eq('id', seq.senderUserId).maybeSingle();
  const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(seq.senderUserId);
  const senderName = (profile?.full_name || authUser?.user?.user_metadata?.full_name || '').toString().replace(/[<>"]/g, '').trim();
  const fromAddress = getOutreachAddress();
  const step = seq.steps[index];
  const body = step.body + quote(seq.firstBody, seq.firstSentAt);
  const unsubUrl = unsubscribeUrl(lead.workspace_id, seq.recipient);
  const subject = /^re:/i.test(seq.subject) ? seq.subject : `Re: ${seq.subject}`;

  // Claim the step before sending, so a second worker can't send it too.
  const sentAt = now.toISOString();
  const claimed: Sequence = {
    ...seq,
    steps: seq.steps.map((s, i) => (i === index ? { ...s, sentAt, error: null } : s)),
    lastSentAt: sentAt,
    attempts: 0,
  };
  const next = claimed.steps[index + 1];
  claimed.nextAt = next ? addDays(seq.firstSentAt, next.afterDays) : null;
  if (!next) claimed.status = 'finished';
  if (!(await saveSequence(lead, seq, claimed))) return 'skip:changed';

  try {
    await sendEmail({
      to: seq.recipient,
      subject,
      text: unsubUrl ? `${body}\n\n--\nNot interested? Don't email me again: ${unsubUrl}` : body,
      html: getOutreachEmailHtml(body, unsubUrl),
      from: senderName ? `${senderName} <${fromAddress}>` : fromAddress,
      replyTo: (limits.replyInbox ? replyAddressForLead(lead.id) : undefined) ?? authUser?.user?.email ?? undefined,
      tags: [{ name: 'workspace', value: lead.workspace_id }],
      ...(unsubUrl ? { headers: { 'List-Unsubscribe': `<${unsubUrl}>` } } : {}),
    });
  } catch (err) {
    // Undo the claim; give up after a few tries so a bad address isn't retried forever.
    const attempts = (seq.attempts ?? 0) + 1;
    const message = err instanceof Error ? err.message : String(err);
    const failed: Sequence = attempts >= MAX_ATTEMPTS
      ? { ...seq, attempts, status: 'stopped', stopReason: 'failed', nextAt: null, steps: seq.steps.map((s, i) => (i === index ? { ...s, error: message } : s)) }
      : { ...seq, attempts, nextAt: addDays(now.toISOString(), 1 / 24), steps: seq.steps.map((s, i) => (i === index ? { ...s, error: message } : s)) };
    await saveSequence(lead, claimed, failed);
    return `error:${message}`;
  }

  if (!next) await remindAfterSequence(lead.id).catch(() => {});
  return `sent:${index + 1}`;
}

/** One pass over due sequences. Safe to run often; each lead is claimed before it is sent. */
export async function runDueSequences(now = new Date()): Promise<string[]> {
  const { data, error } = await supabaseAdmin.from('leads')
    .select('id, workspace_id, business_name, raw_osm_tags')
    .eq(`${SEQ_PATH}->>status`, 'active')
    .lte(`${SEQ_PATH}->>nextAt`, now.toISOString())
    .limit(BATCH);
  if (error) { console.error('[sequences] query failed:', error.message); return []; }
  const results: string[] = [];
  for (const lead of data ?? []) {
    try { results.push(`${lead.id}:${await processLead(lead, now)}`); }
    catch (err) { results.push(`${lead.id}:error:${err instanceof Error ? err.message : err}`); }
  }
  if (results.length) console.log(`[sequences] ${results.join(' | ')}`);
  return results;
}

let timer: NodeJS.Timeout | null = null;
/** Starts the background loop (every 5 minutes). Set FOLLOW_UPS_DISABLED=true to turn it off. */
export function startSequenceLoop() {
  if (timer || (process.env.FOLLOW_UPS_DISABLED || '').toLowerCase() === 'true') return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await runDueSequences(); } finally { running = false; }
  };
  timer = setInterval(tick, TICK_MS);
  setTimeout(tick, 30_000);
}

/** Stops a lead's sequence (the user pressed Stop, or recorded an outcome). Never throws. */
export async function stopSequence(leadId: string, reason: StopReason): Promise<Sequence | null> {
  try {
    const { data } = await supabaseAdmin.from('leads').select('raw_osm_tags').eq('id', leadId).maybeSingle();
    const tags = { ...((data?.raw_osm_tags as Record<string, unknown>) || {}) };
    const seq = tags[SEQUENCE_KEY] as Sequence | undefined;
    if (!seq || seq.status !== 'active') return seq ?? null;
    const next: Sequence = { ...seq, status: 'stopped', stopReason: reason, nextAt: null };
    tags[SEQUENCE_KEY] = next;
    await supabaseAdmin.from('leads').update({ raw_osm_tags: tags }).eq('id', leadId);
    return next;
  } catch (err) {
    console.warn(`[sequences:${leadId}] could not stop: ${err instanceof Error ? err.message : err}`);
    return null;
  }
}
