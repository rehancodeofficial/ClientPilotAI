/**
 * Plan periods, manual renewal and expiry reminders.
 *
 * A paid plan can carry an end date, kept in workspaces.settings.billing
 * (a live JSONB column), so expiry works before migration 00021 is applied.
 * A paid plan with no end date never expires (plans an administrator granted
 * before billing existed, or gave away on purpose).
 *
 * Renewal is manual for now: a workspace sends a billing request saying how it
 * paid; an administrator checks the payment and approves it, which records a
 * payment and moves the end date on. The loop below emails owners 7 days and
 * 1 day before the end, and on the end date moves the workspace to the free plan.
 */
import { supabaseAdmin } from '../lib/supabase';
import { env } from '../lib/env';
import { PLAN_LABELS, normalizePlan, FREE_TRIAL_DAYS, FREE_TRIAL_COUNTED_FROM, type BillingPeriod, type Plan } from '../lib/plans';
import { sendEmail } from './email';

export interface BillingState {
  /** When the current paid period ends (ISO). null/absent = no end date. */
  expiresAt?: string | null;
  period?: BillingPeriod | null;
  /** Plan the workspace was on when it expired, to offer it back. */
  expiredFrom?: Plan | null;
  expiredAt?: string | null;
  /** End of the 14-day free trial, when an administrator set it by hand (ISO). */
  trialEndsAt?: string | null;
  /** Reminder already sent for the current end date: key → when. */
  reminders?: Record<string, string>;
}

const DAY = 86_400_000;

/** A PostgREST error meaning the table is not there yet (migration not applied). */
export const isMissingTable = (err: { code?: string; message?: string } | null | undefined) =>
  !!err && (err.code === 'PGRST205' || err.code === '42P01' || /does not exist|schema cache/i.test(err.message || ''));

export const MIGRATION_REQUIRED = {
  error: 'Billing tables are not set up yet. Run supabase/migrations/00021_billing_admin_tools.sql in the Supabase SQL editor.',
  code: 'MIGRATION_REQUIRED',
};

export async function readWorkspaceSettings(workspaceId: string): Promise<Record<string, unknown>> {
  const { data } = await supabaseAdmin.from('workspaces').select('settings').eq('id', workspaceId).maybeSingle();
  return ((data?.settings as Record<string, unknown>) || {});
}

export const billingOf = (settings: Record<string, unknown> | null | undefined): BillingState =>
  ((settings?.billing as BillingState) || {});

/** Writes settings.billing, keeping every other key of settings. */
export async function writeBilling(workspaceId: string, next: BillingState): Promise<void> {
  const settings = await readWorkspaceSettings(workspaceId);
  const { error } = await supabaseAdmin.from('workspaces').update({ settings: { ...settings, billing: next } }).eq('id', workspaceId);
  if (error) throw new Error(`Could not save billing state: ${error.message}`);
}

/** True when a paid plan's end date has passed. */
export const isExpired = (plan: Plan, billing: BillingState, now = Date.now()) =>
  plan !== 'free' && !!billing.expiresAt && Date.parse(billing.expiresAt) <= now;

/** The plan that applies right now: a paid plan past its end date counts as free. */
export const effectivePlan = (rawPlan: unknown, settings: Record<string, unknown> | null | undefined): Plan => {
  const plan = normalizePlan(rawPlan);
  return isExpired(plan, billingOf(settings)) ? 'free' : plan;
};

/**
 * The 14-day free trial. It ends 14 days after the workspace was made (older
 * workspaces count from FREE_TRIAL_COUNTED_FROM), or on settings.billing.trialEndsAt
 * when that is set. `ended` is true only while the workspace is on the free plan,
 * so a paying workspace is never locked, and one whose paid plan ran out is.
 */
export function trialStateOf(rawPlan: unknown, settings: Record<string, unknown> | null | undefined, createdAt: string | null | undefined, now = Date.now()) {
  const billing = billingOf(settings);
  const set = billing.trialEndsAt ? Date.parse(billing.trialEndsAt) : NaN;
  const made = createdAt ? Date.parse(createdAt) : NaN;
  const from = Math.max(Number.isFinite(made) ? made : now, Date.parse(FREE_TRIAL_COUNTED_FROM));
  const endsMs = Number.isFinite(set) ? set : from + FREE_TRIAL_DAYS * DAY;
  const onFree = effectivePlan(rawPlan, settings) === 'free';
  return {
    endsAt: new Date(endsMs).toISOString(),
    daysLeft: Math.max(0, Math.ceil((endsMs - now) / DAY)),
    ended: onFree && now >= endsMs,
  };
}

export const addPeriod = (fromMs: number, period: BillingPeriod): Date => {
  const d = new Date(fromMs);
  if (period === 'annual') d.setUTCFullYear(d.getUTCFullYear() + 1);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return d;
};

/**
 * Puts a workspace on `plan` for one more `period`. Renewing the same plan
 * early adds the period to the current end date; a new plan or an expired one
 * starts today. Returns the new period.
 */
export async function extendPlan(workspaceId: string, plan: Plan, period: BillingPeriod): Promise<{ start: Date; end: Date }> {
  const { data: ws, error } = await supabaseAdmin.from('workspaces').select('plan, settings').eq('id', workspaceId).maybeSingle();
  if (error || !ws) throw new Error('Workspace not found');
  const settings = (ws.settings as Record<string, unknown>) || {};
  const billing = billingOf(settings);
  const current = normalizePlan(ws.plan);
  const now = Date.now();
  const currentEnd = billing.expiresAt ? Date.parse(billing.expiresAt) : NaN;
  const startMs = current === plan && Number.isFinite(currentEnd) && currentEnd > now ? currentEnd : now;
  const end = addPeriod(startMs, period);
  const next: BillingState = { expiresAt: end.toISOString(), period, expiredFrom: null, expiredAt: null, reminders: {} };
  const { error: upErr } = await supabaseAdmin.from('workspaces').update({ plan, settings: { ...settings, billing: next } }).eq('id', workspaceId);
  if (upErr) throw new Error(`Could not update the plan: ${upErr.message}`);
  return { start: new Date(startMs), end };
}

/** Sets or clears a workspace's end date directly (administrator). */
export async function setExpiry(workspaceId: string, expiresAt: string | null): Promise<void> {
  const settings = await readWorkspaceSettings(workspaceId);
  const billing = billingOf(settings);
  const next: BillingState = { ...billing, expiresAt, reminders: {} };
  const { error } = await supabaseAdmin.from('workspaces').update({ settings: { ...settings, billing: next } }).eq('id', workspaceId);
  if (error) throw new Error(`Could not save the end date: ${error.message}`);
}

/** Sets a free workspace's trial end by hand, or clears it (null = 14 days from sign-up again). Administrator. */
export async function setTrialEnd(workspaceId: string, trialEndsAt: string | null): Promise<void> {
  const settings = await readWorkspaceSettings(workspaceId);
  const next: BillingState = { ...billingOf(settings), trialEndsAt };
  const { error } = await supabaseAdmin.from('workspaces').update({ settings: { ...settings, billing: next } }).eq('id', workspaceId);
  if (error) throw new Error(`Could not save the trial end: ${error.message}`);
}

/** Owner's email and name, for notices. */
export async function workspaceOwner(workspaceId: string): Promise<{ email: string | null; name: string; workspaceName: string }> {
  const { data: ws } = await supabaseAdmin.from('workspaces').select('name, owner_id').eq('id', workspaceId).maybeSingle();
  if (!ws) return { email: null, name: 'there', workspaceName: 'your workspace' };
  const { data } = await supabaseAdmin.auth.admin.getUserById(ws.owner_id as string);
  const email = data?.user?.email ?? null;
  const name = ((data?.user?.user_metadata?.full_name as string) || email?.split('@')[0] || 'there').trim();
  return { email, name, workspaceName: (ws.name as string) || 'your workspace' };
}

// ── Emails ───────────────────────────────────────────────────────────────

const appUrl = () => (env.appBaseUrl || env.frontendUrl || 'https://clientpilotai.rehanhussain.dev').replace(/\/$/, '');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function noticeHtml(title: string, paragraphs: string[], cta?: { label: string; url: string }) {
  return `<!DOCTYPE html><html><body style="margin:0;padding:32px 16px;background:#f6f7f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#141414">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border:1px solid #ebecee;border-radius:16px">
<tr><td style="padding:28px 28px 8px"><p style="margin:0 0 4px;font-size:13px;color:#2f8f4e;font-weight:600">ClientPilot AI</p>
<h1 style="margin:0 0 16px;font-size:20px">${esc(title)}</h1>
${paragraphs.map((p) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#333">${esc(p)}</p>`).join('')}
${cta ? `<p style="margin:20px 0 8px"><a href="${cta.url}" style="display:inline-block;background:#6cc24a;color:#0f1a14;text-decoration:none;font-weight:600;padding:11px 18px;border-radius:8px">${esc(cta.label)}</a></p>` : ''}
</td></tr><tr><td style="padding:12px 28px 24px;font-size:12px;color:#888">You get this email because you own a ClientPilot AI workspace.</td></tr>
</table></td></tr></table></body></html>`;
}

export async function sendBillingNotice(workspaceId: string, kind: 'reminder' | 'expired' | 'approved' | 'rejected', info: {
  plan?: Plan; expiresAt?: string; days?: number; adminNote?: string | null;
}) {
  const owner = await workspaceOwner(workspaceId);
  if (!owner.email) return;
  const planName = info.plan ? PLAN_LABELS[info.plan] : 'paid';
  const billingUrl = `${appUrl()}/app/billing`;
  let subject: string; let title: string; let lines: string[];
  if (kind === 'reminder') {
    const when = info.days === 1 ? 'tomorrow' : `in ${info.days} days`;
    subject = `Your ${planName} plan ends ${when}`;
    title = `Your plan ends ${when}`;
    lines = [`Hi ${owner.name},`, `The ${planName} plan for ${owner.workspaceName} ends on ${fmtDate(info.expiresAt!)}. After that the workspace is locked until it is renewed; your data is kept.`, 'Renew from the Billing page to keep everything running.'];
  } else if (kind === 'expired') {
    subject = `Your ${planName} plan has ended`;
    title = 'Your plan has ended';
    lines = [`Hi ${owner.name},`, `The ${planName} plan for ${owner.workspaceName} ended, so the workspace is locked until it is renewed. Your businesses and emails are kept.`, 'Renew from the Billing page to unlock it.'];
  } else if (kind === 'approved') {
    subject = `Payment confirmed: ${planName} plan active`;
    title = 'Your payment is confirmed';
    lines = [`Hi ${owner.name},`, `${owner.workspaceName} is on the ${planName} plan until ${fmtDate(info.expiresAt!)}.`, ...(info.adminNote ? [`Note from the team: ${info.adminNote}`] : [])];
  } else {
    subject = 'We could not confirm your payment';
    title = 'Your renewal request was not approved';
    lines = [`Hi ${owner.name},`, 'We could not match your payment to the renewal request, so the plan has not changed.', ...(info.adminNote ? [`Reason: ${info.adminNote}`] : []), 'You can send a new request from the Billing page.'];
  }
  const html = noticeHtml(title, lines, { label: 'Open billing', url: billingUrl });
  const text = `${lines.join('\n\n')}\n\nOpen billing: ${billingUrl}`;
  try {
    await sendEmail({ to: owner.email, subject, html, text });
  } catch (err) {
    console.warn(`[billing:${workspaceId}] could not email ${kind}: ${err instanceof Error ? err.message : err}`);
  }
}

/** Tells the administrator a renewal request is waiting (ADMIN_EMAIL, if set). */
export async function notifyAdminOfRequest(summary: string) {
  const to = (process.env.ADMIN_EMAIL || '').trim();
  if (!to) return;
  const url = `${appUrl()}/admin/billing`;
  try {
    await sendEmail({ to, subject: 'New plan renewal request', html: noticeHtml('New renewal request', [summary], { label: 'Review in admin', url }), text: `${summary}\n\n${url}` });
  } catch { /* the request is saved either way */ }
}

// ── Reminder and expiry loop ─────────────────────────────────────────────

const REMINDER_DAYS = [7, 1] as const;

export async function runBillingChecks(now = Date.now()): Promise<{ reminded: number; expired: number }> {
  const out = { reminded: 0, expired: 0 };
  const { data, error } = await supabaseAdmin.from('workspaces').select('id, plan, settings').neq('plan', 'free');
  if (error) { console.warn('[billing] could not read workspaces:', error.message); return out; }
  for (const ws of data || []) {
    const plan = normalizePlan(ws.plan);
    const settings = (ws.settings as Record<string, unknown>) || {};
    const billing = billingOf(settings);
    if (!billing.expiresAt) continue;
    const end = Date.parse(billing.expiresAt);
    if (!Number.isFinite(end)) continue;
    try {
      if (end <= now) {
        const next: BillingState = { ...billing, expiredFrom: plan, expiredAt: new Date(now).toISOString(), reminders: {} };
        const { error: upErr } = await supabaseAdmin.from('workspaces').update({ plan: 'free', settings: { ...settings, billing: next } }).eq('id', ws.id);
        if (upErr) throw new Error(upErr.message);
        await sendBillingNotice(ws.id, 'expired', { plan });
        out.expired++;
        continue;
      }
      const daysLeft = Math.ceil((end - now) / DAY);
      const due = REMINDER_DAYS.filter((d) => daysLeft <= d && !billing.reminders?.[`${d}d`]);
      if (due.length === 0) continue;
      const d = Math.min(...due);
      const reminders = { ...(billing.reminders || {}) };
      // Mark every reminder at or above this one as sent, so a late start does not send two.
      REMINDER_DAYS.filter((x) => x >= d).forEach((x) => { reminders[`${x}d`] = new Date(now).toISOString(); });
      await writeBilling(ws.id, { ...billing, reminders });
      await sendBillingNotice(ws.id, 'reminder', { plan, expiresAt: billing.expiresAt, days: Math.max(1, daysLeft) });
      out.reminded++;
    } catch (err) {
      console.warn(`[billing:${ws.id}] check failed: ${err instanceof Error ? err.message : err}`);
    }
  }
  if (out.reminded || out.expired) console.log(`[billing] reminders sent: ${out.reminded}, plans expired: ${out.expired}`);
  return out;
}

let timer: NodeJS.Timeout | null = null;
export function startBillingLoop() {
  if (timer || (process.env.BILLING_CHECKS_DISABLED || '').toLowerCase() === 'true') return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await runBillingChecks(); } finally { running = false; }
  };
  timer = setInterval(tick, 60 * 60 * 1000);
  setTimeout(tick, 60_000);
}
