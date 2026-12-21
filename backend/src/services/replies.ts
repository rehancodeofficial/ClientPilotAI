/**
 * Replies from businesses, caught automatically.
 *
 * Every outreach email (first one and follow-ups) gets a Reply-To address made
 * for that business: r-<lead id>-<signature>@<INBOUND_REPLY_DOMAIN>. Resend
 * receives mail for that domain and posts `email.received` to our webhook; we
 * fetch the message, match it to the business by the signed address, and:
 *   • save it on the lead (raw_osm_tags["clientpilot:replies"])
 *   • mark the business Replied and stop the automatic follow-ups
 *   • forward it to the person who sent the outreach, with Reply-To set to the
 *     business, so answering from their own inbox reaches the owner directly.
 * Out-of-office and other automatic replies are saved but change nothing.
 *
 * Off unless INBOUND_REPLY_DOMAIN is set; then Reply-To stays the sender's email.
 */
import crypto from 'node:crypto';
import { supabaseAdmin } from '../lib/supabase';
import { env } from '../lib/env';
import { resend, sendEmail, getOutreachAddress } from './email';
import { SEQUENCE_KEY, type Sequence } from './sequences';

export const REPLIES_KEY = 'clientpilot:replies';
const OUTCOME_KEY = 'clientpilot:outcome';
const FOLLOWUP_KEY = 'clientpilot:followup';
const MAX_REPLIES = 50;

const inboundDomain = () => (process.env.INBOUND_REPLY_DOMAIN || '').trim().toLowerCase().replace(/^@/, '');
export const repliesEnabled = () => inboundDomain().length > 0;

const key = () => crypto.createHmac('sha256', String(env.supabaseJwtSecret || 'dev-only')).update('clientpilot:reply:v1').digest();
const sign = (hex: string) => crypto.createHmac('sha256', key()).update(hex).digest('hex').slice(0, 12);

/** The Reply-To address for a business, or undefined when replies aren't set up. */
export function replyAddressFor(leadId: string): string | undefined {
  const domain = inboundDomain();
  if (!domain) return undefined;
  const hex = leadId.replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) return undefined;
  return `r-${hex}-${sign(hex)}@${domain}`;
}

/** The lead id in a reply address we issued, or null (wrong domain, bad signature). */
export function leadIdFromAddress(address: string): string | null {
  const m = /^r-([0-9a-f]{32})-([0-9a-f]{12})@(.+)$/i.exec(address.trim().toLowerCase().replace(/^.*<|>$/g, ''));
  if (!m || m[3] !== inboundDomain()) return null;
  const [, hex, sig] = m;
  const expected = sign(hex);
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface StoredReply {
  id: string;
  from: string;
  fromName?: string;
  subject: string;
  text: string;
  at: string;
  auto: boolean;
}

/** Drops the quoted earlier message ("On … wrote:", "> …", Outlook headers) and trims. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    if (/^On .+wrote:\s*$/i.test(line.trim())) break;
    if (/^-{2,}\s*Original Message\s*-{2,}/i.test(line.trim())) break;
    if (/^From:\s.+/i.test(line.trim()) && out.length > 0) break;
    if (/^>/.test(line)) continue;
    out.push(line);
  }
  const cleaned = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return (cleaned || text.trim()).slice(0, 5000);
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const htmlToText = (html: string) => html
  .replace(/<(br|\/p|\/div|\/li)\s*\/?>/gi, '\n')
  .replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '')
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** Out-of-office and other machine replies (RFC 3834 headers and common subjects). */
export function isAutoReply(headers: Record<string, unknown>, subject: string): boolean {
  const h = (name: string) => String(headers[name] ?? headers[name.toLowerCase()] ?? '').toLowerCase();
  if (h('auto-submitted') && h('auto-submitted') !== 'no') return true;
  if (h('x-autoreply') || h('x-autorespond') || h('x-auto-response-suppress')) return true;
  if (['auto_reply', 'bulk', 'junk', 'list'].includes(h('precedence'))) return true;
  return /^(auto(matic)?[\s-]*reply|out of (the )?office|away|abwesend|absence|r[ée]ponse automatique)\b/i.test(subject.trim());
}

interface ReceivedEmail {
  id: string; from: string; subject: string; text: string | null; html: string | null;
  headers?: Record<string, unknown>; created_at?: string;
}

async function fetchReceived(emailId: string): Promise<ReceivedEmail | null> {
  if (!env.resendApiKey) return null;
  const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
    headers: { Authorization: `Bearer ${env.resendApiKey}` },
  });
  if (!res.ok) {
    console.warn(`[replies] could not fetch received email ${emailId}: HTTP ${res.status}`);
    return null;
  }
  return (await res.json()) as ReceivedEmail;
}

/**
 * Handles one `email.received` webhook. Returns what happened (for logs/tests).
 * `fetchEmail` is injectable for tests.
 */
export async function handleReceivedEmail(
  data: { email_id?: string; to?: unknown; received_for?: unknown; from?: string; subject?: string },
  fetchEmail: (id: string) => Promise<ReceivedEmail | null> = fetchReceived,
): Promise<string> {
  if (!repliesEnabled()) return 'ignored:not_configured';
  const addresses = [
    ...(Array.isArray(data.to) ? data.to : []),
    ...(Array.isArray(data.received_for) ? data.received_for : []),
  ].filter((x): x is string => typeof x === 'string');
  const leadId = addresses.map(leadIdFromAddress).find((x): x is string => !!x);
  if (!leadId) return 'ignored:no_matching_address';
  if (!data.email_id) return 'ignored:no_email_id';

  const { data: lead } = await supabaseAdmin.from('leads')
    .select('id, workspace_id, business_name, raw_osm_tags').eq('id', leadId).maybeSingle();
  if (!lead) return 'ignored:lead_gone';

  // The body is not in the webhook; fetching it also proves the email is real.
  const email = await fetchEmail(data.email_id);
  if (!email) return 'error:fetch_failed';

  const tags = { ...((lead.raw_osm_tags as Record<string, unknown>) || {}) };
  const existing = Array.isArray(tags[REPLIES_KEY]) ? (tags[REPLIES_KEY] as StoredReply[]) : [];
  if (existing.some((r) => r.id === email.id)) return 'ignored:duplicate';

  const headers = (email.headers || {}) as Record<string, unknown>;
  const subject = (email.subject || data.subject || '').slice(0, 300);
  const auto = isAutoReply(headers, subject);
  const rawText = email.text?.trim() ? email.text : email.html ? htmlToText(email.html) : '';
  const fromHeader = String(headers.from ?? '');
  const fromName = /^\s*"?([^"<]+?)"?\s*</.exec(fromHeader)?.[1]?.trim();
  const at = email.created_at || new Date().toISOString();
  const reply: StoredReply = { id: email.id, from: email.from || data.from || '', fromName, subject, text: stripQuoted(rawText), at, auto };
  tags[REPLIES_KEY] = [reply, ...existing].slice(0, MAX_REPLIES);

  const seq = tags[SEQUENCE_KEY] as Sequence | undefined;
  let markedReplied = false;
  if (!auto) {
    // A real answer: stop the follow-ups and mark Replied, unless the deal has
    // already moved further (meeting, proposal, won) since the first email.
    if (seq?.status === 'active') tags[SEQUENCE_KEY] = { ...seq, status: 'stopped', stopReason: 'replied', nextAt: null };
    const outcome = tags[OUTCOME_KEY] as { type?: string; at?: string } | undefined;
    const since = seq?.firstSentAt ? Date.parse(seq.firstSentAt) : 0;
    // Already Replied or further along since the first email: leave it (and record no second event).
    const current = outcome && Date.parse(outcome.at ?? '') >= since;
    if (!current) {
      tags[OUTCOME_KEY] = { type: 'replied', at };
      markedReplied = true;
    }
    // The reminder now says what to do.
    tags[FOLLOWUP_KEY] = { dueAt: new Date().toISOString(), note: `They replied by email: answer ${reply.fromName || reply.from}`, setAt: new Date().toISOString() };
  }

  const { error } = await supabaseAdmin.from('leads').update({ raw_osm_tags: tags }).eq('id', lead.id);
  if (error) throw error;

  if (markedReplied) {
    await supabaseAdmin.from('outcome_events').insert({
      lead_id: lead.id, workspace_id: lead.workspace_id, event_type: 'replied',
      source: 'email_reply', notes: `Reply from ${reply.from}: ${subject}`.slice(0, 500),
    }).then(({ error: e }) => { if (e) console.warn(`[replies:${lead.id}] outcome event not saved: ${e.message}`); });
  }

  if (!auto) await forwardToSender(lead, seq, reply, email).catch((e) =>
    console.warn(`[replies:${lead.id}] forward failed: ${e instanceof Error ? e.message : e}`));
  return auto ? 'saved:auto_reply' : 'saved:reply';
}

/** Sends the reply to whoever wrote to this business, so it lands in their inbox too. */
async function forwardToSender(
  lead: { id: string; workspace_id: string; business_name: string },
  seq: Sequence | undefined,
  reply: StoredReply,
  email: ReceivedEmail,
) {
  if (!resend) return;
  let userId = seq?.senderUserId;
  if (!userId) {
    const { data: ws } = await supabaseAdmin.from('workspaces').select('owner_id').eq('id', lead.workspace_id).maybeSingle();
    userId = ws?.owner_id ?? undefined;
  }
  if (!userId) return;
  const { data: auth } = await supabaseAdmin.auth.admin.getUserById(userId);
  const to = auth?.user?.email;
  if (!to) return;
  const link = `${env.frontendUrl || ''}/app/leads`;
  const intro = `${reply.fromName || reply.from} (${lead.business_name}) replied to your email. Reply to this message to answer them directly.\nOpen in ClientPilot: ${link}\n\n----\n\n`;
  await sendEmail({
    to,
    subject: `Reply from ${lead.business_name}: ${reply.subject}`.slice(0, 200),
    text: intro + (email.text || reply.text),
    html: `<p style="font-family:sans-serif;font-size:14px;color:#555">${escapeHtml(intro).replace(/\n/g, '<br>')}</p>`
      + (email.html || `<pre style="font-family:sans-serif;white-space:pre-wrap">${escapeHtml(email.text || reply.text)}</pre>`),
    from: `ClientPilot <${getOutreachAddress()}>`,
    replyTo: reply.from,
  });
}
