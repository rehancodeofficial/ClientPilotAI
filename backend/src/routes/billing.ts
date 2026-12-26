/**
 * /api/billing — a workspace's plan period, renewal requests and payments.
 * /api/announcements — messages from the platform for the signed-in user.
 *
 * Renewal is manual: the user pays by the method in the payment instructions
 * and sends the reference here; an administrator approves it (routes/admin.ts).
 */
import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';
import { respondWithError } from '../lib/errors';
import { PLAN_LABELS, PLAN_PRICES, RENEWABLE_PLANS, isRenewablePlan, priceFor, PAYMENT_WALLETS, BILLING_CURRENCY, type PaymentReceiver } from '../lib/plans';
import { planStatusFor } from '../services/planUsage';
import { MIGRATION_REQUIRED, isMissingTable, notifyAdminOfRequest } from '../services/billing';

export const billingRouter = Router();
export const announcementsRouter = Router();

async function workspaceOf(userId: string) {
  const { data: profile } = await supabaseAdmin.from('profiles').select('workspace_id, role').eq('id', userId).maybeSingle();
  if (!profile?.workspace_id) return null;
  const { data: ws } = await supabaseAdmin.from('workspaces').select('id, name, owner_id, plan').eq('id', profile.workspace_id).maybeSingle();
  return ws;
}

/**
 * The Easypaisa account that receives payments, as the administrator set it.
 * Null until an account number is saved; older saved values without one count as unset.
 */
export async function paymentInstructions(): Promise<PaymentReceiver | null> {
  const { data, error } = await supabaseAdmin.from('platform_settings').select('value').eq('key', 'billing_instructions').maybeSingle();
  if (error || !data) return null;
  const v = (data.value || {}) as { number?: string; title?: string; note?: string };
  if (!v.number) return null;
  return { number: v.number, title: v.title || '', note: v.note || '' };
}

const toRequest = (r: any) => ({
  id: r.id, plan: r.plan, planName: PLAN_LABELS[r.plan as keyof typeof PLAN_LABELS] ?? r.plan, period: r.period,
  amount: Number(r.amount), currency: r.currency, method: r.method, reference: r.reference, note: r.note,
  status: r.status, adminNote: r.admin_note, createdAt: r.created_at, reviewedAt: r.reviewed_at,
});
const toPayment = (p: any) => ({
  id: p.id, plan: p.plan, planName: PLAN_LABELS[p.plan as keyof typeof PLAN_LABELS] ?? p.plan, period: p.period,
  amount: Number(p.amount), currency: p.currency, method: p.method, reference: p.reference,
  periodStart: p.period_start, periodEnd: p.period_end, createdAt: p.created_at,
});

// GET /api/billing
billingRouter.get('/', async (req, res) => {
  try {
    const ws = await workspaceOf(req.user!.sub);
    if (!ws) return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    const [status, reqs, pays, instructions] = await Promise.all([
      planStatusFor(ws.id),
      supabaseAdmin.from('billing_requests').select('*').eq('workspace_id', ws.id).order('created_at', { ascending: false }).limit(20),
      supabaseAdmin.from('payments').select('*').eq('workspace_id', ws.id).order('created_at', { ascending: false }).limit(50),
      paymentInstructions(),
    ]);
    const ready = !isMissingTable(reqs.error) && !isMissingTable(pays.error);
    res.json({
      status,
      isOwner: ws.owner_id === req.user!.sub,
      ready,
      prices: RENEWABLE_PLANS.map((p) => ({ plan: p, name: PLAN_LABELS[p], monthly: PLAN_PRICES[p].monthly, annual: priceFor(p, 'annual'), annualPerMonth: PLAN_PRICES[p].annualPerMonth })),
      currency: BILLING_CURRENCY,
      instructions,
      requests: (reqs.data || []).map(toRequest),
      payments: (pays.data || []).map(toPayment),
    });
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/billing');
  }
});

const RequestSchema = z.object({
  plan: z.string().refine(isRenewablePlan, 'Pick Freelancer Pro, Agency or Agency Pro.'),
  period: z.enum(['monthly', 'annual']),
  method: z.enum(PAYMENT_WALLETS, { message: 'Payments are made by Easypaisa.' }).default('Easypaisa'),
  reference: z.string().trim().min(3, 'Add the transaction ID or reference.').max(120),
  note: z.string().trim().max(500).optional(),
});

// POST /api/billing/requests — "I paid, please renew/upgrade"
billingRouter.post('/requests', async (req, res) => {
  const parsed = RequestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Check the form.', code: 'VALIDATION_FAILED' });
  try {
    const ws = await workspaceOf(req.user!.sub);
    if (!ws) return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    if (!(await paymentInstructions())) {
      return res.status(409).json({ error: 'Payments are not open yet: the Easypaisa account has not been published.', code: 'PAYMENTS_NOT_OPEN' });
    }
    const plan = parsed.data.plan as (typeof RENEWABLE_PLANS)[number];
    const amount = priceFor(plan, parsed.data.period);
    const { data, error } = await supabaseAdmin.from('billing_requests').insert({
      workspace_id: ws.id,
      requested_by: req.user!.sub,
      plan,
      period: parsed.data.period,
      amount,
      currency: BILLING_CURRENCY,
      method: parsed.data.method,
      reference: parsed.data.reference,
      note: parsed.data.note || null,
    }).select('*').single();
    if (error) {
      if (isMissingTable(error)) return res.status(503).json(MIGRATION_REQUIRED);
      if (error.code === '23505') return res.status(409).json({ error: 'You already have a request waiting. Cancel it first to send a different one.', code: 'REQUEST_PENDING' });
      throw new Error(error.message);
    }
    void notifyAdminOfRequest(`${ws.name} asks for ${PLAN_LABELS[plan]} (${parsed.data.period}, Rs ${amount.toLocaleString('en-PK')}). Paid by ${parsed.data.method}, reference ${parsed.data.reference}.`);
    res.status(201).json(toRequest(data));
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/billing/requests');
  }
});

// DELETE /api/billing/requests/:id — cancel a pending request
billingRouter.delete('/requests/:id', async (req, res) => {
  try {
    const ws = await workspaceOf(req.user!.sub);
    if (!ws) return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    const { data, error } = await supabaseAdmin.from('billing_requests')
      .update({ status: 'cancelled' })
      .eq('id', req.params.id).eq('workspace_id', ws.id).eq('status', 'pending')
      .select('id').maybeSingle();
    if (error) {
      if (isMissingTable(error)) return res.status(503).json(MIGRATION_REQUIRED);
      throw new Error(error.message);
    }
    if (!data) return res.status(404).json({ error: 'No pending request with that id.', code: 'NOT_FOUND' });
    res.json({ ok: true });
  } catch (err: unknown) {
    respondWithError(res, err, 'DELETE /api/billing/requests/:id');
  }
});

// GET /api/announcements — active messages for this user's plan
announcementsRouter.get('/', async (req, res) => {
  try {
    const ws = await workspaceOf(req.user!.sub);
    const paid = !!ws && ws.plan && ws.plan !== 'free';
    const nowIso = new Date().toISOString();
    const { data, error } = await supabaseAdmin.from('announcements').select('id, title, body, level, audience, starts_at, ends_at')
      .eq('active', true).lte('starts_at', nowIso).order('created_at', { ascending: false }).limit(5);
    if (error) return res.json([]); // table not there yet: nothing to show
    res.json((data || [])
      .filter((a) => !a.ends_at || a.ends_at > nowIso)
      .filter((a) => a.audience === 'all' || (a.audience === 'paid') === paid)
      .map((a) => ({ id: a.id, title: a.title, body: a.body, level: a.level })));
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/announcements');
  }
});
