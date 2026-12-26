/**
 * Admin billing: renewal requests to approve or reject, paid workspaces and
 * their end dates, recorded payments, and the payment instructions users see.
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, Input, Skeleton, Textarea } from '@/components/ui'
import { apiFetch, apiGet } from '@/api/client'
import { type PaymentReceiver } from '@/api/billing'
import { cn, formatDate } from '@/lib/utils'

interface Req {
  id: string; workspaceId: string; workspaceName: string; requesterEmail: string | null; plan: string; period: string
  amount: number; currency: string; method: string; reference: string; note: string | null
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'; adminNote: string | null; createdAt: string; reviewedAt: string | null
}
interface Pay { id: string; workspaceId: string; workspaceName: string; plan: string; period: string; amount: number; method: string; reference: string | null; periodStart: string; periodEnd: string; createdAt: string }
interface Sub { workspaceId: string; workspaceName: string; ownerEmail: string | null; plan: string; period: string | null; expiresAt: string | null; expiredFrom: string | null; expiredAt: string | null }
interface Trial { workspaceId: string; workspaceName: string; ownerEmail: string | null; createdAt: string | null; endsAt: string; daysLeft: number; ended: boolean; setByAdmin: boolean }
interface Data {
  ready: boolean
  instructions: PaymentReceiver | null
  prices: { plan: string; name: string; monthly: number; annual: number }[]
  requests: Req[]; payments: Pay[]; subscriptions: Sub[]; trials?: Trial[]
  totals: { thisMonth: number; allTime: number; pending: number }
}

const PLAN_LABEL: Record<string, string> = { free: 'Freelancer', starter: 'Freelancer Pro', agency: 'Agency', pro: 'Agency Pro', enterprise: 'Enterprise' }
const money = (n: number) => `Rs ${n.toLocaleString('en-PK', { maximumFractionDigits: 2 })}`
const DAY = 86_400_000
const daysLeft = (iso: string) => Math.ceil((Date.parse(iso) - Date.now()) / DAY)
const CHIP = 'shrink-0 whitespace-nowrap h-8 px-3 rounded-full text-xs font-medium border transition-colors cursor-pointer'
const chip = (on: boolean) => cn(CHIP, on ? 'bg-(--text-primary) text-(--surface) border-(--text-primary)' : 'bg-(--surface) text-(--text-secondary) border-(--border-subtle) hover:text-(--text-primary)')

function Card({ title, sub, children, action }: { title: string; sub?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div><h3 className="text-sm font-semibold text-(--text-primary)">{title}</h3>{sub && <p className="text-xs text-(--text-muted) mt-0.5">{sub}</p>}</div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  )
}

export function AdminBilling({ search, workspaces, onNotice }: { search: string; workspaces: { id: string; name: string }[]; onNotice: (n: { ok: boolean; text: string }) => void }) {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<'requests' | 'subscriptions' | 'trials' | 'payments' | 'settings'>('requests')
  const [reqFilter, setReqFilter] = useState<'pending' | 'all'>('pending')
  const [busy, setBusy] = useState<string | null>(null)
  const [instr, setInstr] = useState({ number: '', title: '', note: '' })
  const [pay, setPay] = useState({ workspaceId: '', plan: 'starter', period: 'monthly', method: 'Easypaisa', reference: '', amount: '' })

  const load = useCallback(async () => {
    setError(null)
    try {
      const d = await apiGet<Data>('/admin/billing')
      setData(d)
      setInstr({ number: d.instructions?.number ?? '', title: d.instructions?.title ?? '', note: d.instructions?.note ?? '' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Billing could not be loaded.')
    }
  }, [])
  useEffect(() => { void load() }, [load])

  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key)
    try { await fn(); onNotice({ ok: true, text: ok }); await load() }
    catch (err) { onNotice({ ok: false, text: err instanceof Error ? err.message : 'That did not work.' }) }
    finally { setBusy(null) }
  }

  const approve = (r: Req) => {
    const note = prompt(`Approve ${r.workspaceName}: ${PLAN_LABEL[r.plan]} ${r.period}, ${money(r.amount)} by ${r.method} (ref. ${r.reference})?\n\nOptional note for the user:`, '')
    if (note === null) return
    void act(r.id, () => apiFetch(`/admin/billing/requests/${r.id}/approve`, { method: 'POST', body: JSON.stringify({ note }) }), `${r.workspaceName} is on ${PLAN_LABEL[r.plan]}. The user was emailed.`)
  }
  const reject = (r: Req) => {
    const note = prompt(`Why is ${r.workspaceName}'s request not approved? The user will see this.`, 'We could not find this payment.')
    if (!note) return
    void act(r.id, () => apiFetch(`/admin/billing/requests/${r.id}/reject`, { method: 'POST', body: JSON.stringify({ note }) }), 'Request rejected. The user was emailed.')
  }
  const setEnd = (s: Sub) => {
    const current = s.expiresAt ? s.expiresAt.slice(0, 10) : ''
    const v = prompt(`End date for ${s.workspaceName} (YYYY-MM-DD). Leave empty for no end date.`, current)
    if (v === null) return
    const expiresAt = v.trim() ? new Date(`${v.trim()}T23:59:59Z`).toISOString() : null
    if (v.trim() && Number.isNaN(Date.parse(v.trim()))) { onNotice({ ok: false, text: 'Use the format YYYY-MM-DD.' }); return }
    void act(s.workspaceId, () => apiFetch(`/admin/workspaces/${s.workspaceId}/expiry`, { method: 'PATCH', body: JSON.stringify({ expiresAt }) }), expiresAt ? `${s.workspaceName} now ends on ${formatDate(expiresAt)}.` : `${s.workspaceName} has no end date.`)
  }

  const setTrial = (t: Trial) => {
    const v = prompt(`Free trial end for ${t.workspaceName} (YYYY-MM-DD). Leave empty for 14 days from sign-up.`, t.endsAt.slice(0, 10))
    if (v === null) return
    if (v.trim() && Number.isNaN(Date.parse(v.trim()))) { onNotice({ ok: false, text: 'Use the format YYYY-MM-DD.' }); return }
    const trialEndsAt = v.trim() ? new Date(`${v.trim()}T23:59:59Z`).toISOString() : null
    void act(t.workspaceId, () => apiFetch(`/admin/workspaces/${t.workspaceId}/trial`, { method: 'PATCH', body: JSON.stringify({ trialEndsAt }) }),
      trialEndsAt ? `${t.workspaceName}'s free trial now ends on ${formatDate(trialEndsAt)}.` : `${t.workspaceName}'s free trial is back to 14 days from sign-up.`)
  }

  if (error) return <div role="alert" className="rounded-lg bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</div>
  if (!data) return <div className="space-y-2">{[...Array(4)].map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-lg" />)}</div>

  const q = search.trim().toLowerCase()
  const has = (...parts: Array<string | null | undefined>) => !q || parts.some((p) => (p || '').toLowerCase().includes(q))
  const requests = data.requests.filter((r) => (reqFilter === 'all' || r.status === 'pending') && has(r.workspaceName, r.requesterEmail, r.reference, r.method))
  const subs = data.subscriptions.filter((s) => has(s.workspaceName, s.ownerEmail, PLAN_LABEL[s.plan]))
    .sort((a, b) => (a.expiresAt ? Date.parse(a.expiresAt) : Infinity) - (b.expiresAt ? Date.parse(b.expiresAt) : Infinity))
  const payments = data.payments.filter((p) => has(p.workspaceName, p.method, p.reference))
  const expiringSoon = data.subscriptions.filter((s) => s.expiresAt && daysLeft(s.expiresAt) <= 7).length

  return (
    <div className="space-y-5">
      {!data.ready && (
        <div role="alert" className="rounded-lg bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
          Billing tables are not set up yet. Run <code className="font-mono">supabase/migrations/00021_billing_admin_tools.sql</code> in the Supabase SQL editor. End dates and reminders already work.
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([
          ['Waiting for review', String(data.totals.pending), 'renewal requests'],
          ['Received this month', money(data.totals.thisMonth), 'approved payments'],
          ['Received in total', money(data.totals.allTime), `${data.payments.length} payments`],
          ['Ending within 7 days', String(expiringSoon), 'owners get reminders at 7 and 1 day'],
        ] as const).map(([l, v, sub]) => (
          <div key={l} className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4">
            <p className="text-xs text-(--text-muted)">{l}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-(--text-primary)">{v}</p>
            <p className="mt-0.5 text-[11px] text-(--text-muted)">{sub}</p>
          </div>
        ))}
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">
        {([['requests', `Requests${data.totals.pending ? ` (${data.totals.pending})` : ''}`], ['subscriptions', 'Paid workspaces'], ['trials', 'Free trials'], ['payments', 'Payments'], ['settings', 'Payment details']] as const).map(([v, l]) => (
          <button key={v} onClick={() => setView(v)} className={chip(view === v)}>{l}</button>
        ))}
      </div>

      {view === 'requests' && (
        <Card title="Renewal requests" sub="Check the payment arrived, then approve. Approving extends the plan and emails the owner." action={
          <div className="flex gap-1.5">{(['pending', 'all'] as const).map((v) => <button key={v} onClick={() => setReqFilter(v)} className={chip(reqFilter === v)}>{v === 'pending' ? 'Waiting' : 'All'}</button>)}</div>
        }>
          {requests.length === 0 ? <p className="text-sm text-(--text-muted)">{reqFilter === 'pending' ? 'Nothing waiting.' : 'No requests yet.'}</p> : (
            <ul className="space-y-2">
              {requests.map((r) => (
                <li key={r.id} className="rounded-md border border-(--border-subtle) p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-(--text-primary)">{r.workspaceName}</span>
                    <span className="text-xs text-(--text-muted)">{r.requesterEmail}</span>
                    <span className={cn('ml-auto inline-flex h-6 items-center rounded-full px-2 text-[11px] font-medium',
                      r.status === 'pending' ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300' : r.status === 'approved' ? 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)' : r.status === 'rejected' ? 'bg-red-500/10 text-red-700 dark:text-red-300' : 'bg-(--surface-raised) text-(--text-secondary)')}>{r.status}</span>
                  </div>
                  <p className="mt-1 text-sm text-(--text-primary)">{PLAN_LABEL[r.plan]} · {r.period} · <strong>{money(r.amount)}</strong></p>
                  <p className="text-xs text-(--text-secondary)">{r.method} · reference <span className="font-mono">{r.reference}</span> · sent {formatDate(r.createdAt)}</p>
                  {r.note && <p className="mt-1 text-xs text-(--text-secondary)">User: “{r.note}”</p>}
                  {r.adminNote && <p className="mt-1 text-xs text-(--text-secondary)">Admin: “{r.adminNote}”</p>}
                  {r.status === 'pending' && (
                    <div className="mt-2 flex gap-2">
                      <Button size="sm" disabled={busy === r.id} onClick={() => approve(r)}>Approve</Button>
                      <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => reject(r)}>Reject</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {view === 'subscriptions' && (
        <Card title="Paid workspaces" sub="Soonest end date first. A workspace with no end date keeps its plan until you change it.">
          {subs.length === 0 ? <p className="text-sm text-(--text-muted)">No paid workspaces.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-160 text-sm">
                <thead><tr className="text-left text-xs text-(--text-muted)">{['Workspace', 'Plan', 'Ends', 'Status', ''].map((h) => <th key={h} className="pb-2 pr-3 font-medium">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-(--border-subtle)">
                  {subs.map((s) => {
                    const d = s.expiresAt ? daysLeft(s.expiresAt) : null
                    return (
                      <tr key={s.workspaceId} className="text-(--text-primary)">
                        <td className="py-2 pr-3"><p>{s.workspaceName}</p><p className="text-xs text-(--text-muted)">{s.ownerEmail}</p></td>
                        <td className="py-2 pr-3">{s.expiredFrom ? `${PLAN_LABEL[s.expiredFrom]} (ended)` : PLAN_LABEL[s.plan]}{s.period ? ` · ${s.period}` : ''}</td>
                        <td className="py-2 pr-3 tabular-nums">{s.expiredFrom ? (s.expiredAt ? formatDate(s.expiredAt) : '—') : s.expiresAt ? formatDate(s.expiresAt) : 'No end date'}</td>
                        <td className="py-2 pr-3">
                          <span className={cn('inline-flex h-6 items-center rounded-full px-2 text-[11px] font-medium',
                            s.expiredFrom ? 'bg-red-500/10 text-red-700 dark:text-red-300' : d !== null && d <= 7 ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)')}>
                            {s.expiredFrom ? 'Ended' : d === null ? 'Active' : d <= 0 ? 'Ends today' : `${d} day${d === 1 ? '' : 's'} left`}
                          </span>
                        </td>
                        <td className="py-2 text-right">
                          {!s.expiredFrom && <Button size="sm" variant="outline" className="h-8 text-xs" disabled={busy === s.workspaceId} onClick={() => setEnd(s)}>Set end date</Button>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {view === 'trials' && (
        <Card title="Free trials" sub="Workspaces on the free plan, soonest trial end first. After the end date the workspace is locked to Billing until it pays. Set a later date to give more time.">
          {!(data.trials?.length) ? <p className="text-sm text-(--text-muted)">No workspaces on the free plan.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-160 text-sm">
                <thead><tr className="text-left text-xs text-(--text-muted)">{['Workspace', 'Signed up', 'Trial ends', 'Status', ''].map((h) => <th key={h} className="pb-2 pr-3 font-medium">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-(--border-subtle)">
                  {data.trials!.filter((t) => has(t.workspaceName, t.ownerEmail)).map((t) => (
                    <tr key={t.workspaceId} className="text-(--text-primary)">
                      <td className="py-2 pr-3"><p>{t.workspaceName}</p><p className="text-xs text-(--text-muted)">{t.ownerEmail}</p></td>
                      <td className="py-2 pr-3 tabular-nums">{t.createdAt ? formatDate(t.createdAt) : '—'}</td>
                      <td className="py-2 pr-3 tabular-nums">{formatDate(t.endsAt)}{t.setByAdmin ? <span className="text-xs text-(--text-muted)"> · set by admin</span> : null}</td>
                      <td className="py-2 pr-3">
                        <span className={cn('inline-flex h-6 items-center rounded-full px-2 text-[11px] font-medium',
                          t.ended ? 'bg-red-500/10 text-red-700 dark:text-red-300' : t.daysLeft <= 3 ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)')}>
                          {t.ended ? 'Locked' : t.daysLeft <= 0 ? 'Ends today' : `${t.daysLeft} day${t.daysLeft === 1 ? '' : 's'} left`}
                        </span>
                      </td>
                      <td className="py-2 text-right"><Button size="sm" variant="outline" className="h-8 text-xs" disabled={busy === t.workspaceId} onClick={() => setTrial(t)}>Set trial end</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {view === 'payments' && (
        <>
          <Card title="Record a payment" sub="For money received without a request. Extends the plan from today, or from its current end date if it is the same plan.">
            <form className="grid gap-3 sm:grid-cols-3" onSubmit={(e) => {
              e.preventDefault()
              const ws = workspaces.find((w) => w.id === pay.workspaceId)
              void act('record', () => apiFetch('/admin/billing/payments', { method: 'POST', body: JSON.stringify({ ...pay, amount: pay.amount ? Number(pay.amount) : undefined }) }),
                `Payment recorded${ws ? ` for ${ws.name}` : ''}.`).then(() => setPay((p) => ({ ...p, reference: '', amount: '' })))
            }}>
              <label className="text-xs text-(--text-secondary) sm:col-span-3">Workspace
                <select value={pay.workspaceId} onChange={(e) => setPay({ ...pay, workspaceId: e.target.value })} required className="mt-1 h-10 w-full rounded-md border border-(--border) bg-(--surface) px-3 text-sm text-(--text-primary)">
                  <option value="">Choose a workspace</option>
                  {[...workspaces].sort((a, b) => a.name.localeCompare(b.name)).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </label>
              <label className="text-xs text-(--text-secondary)">Plan
                <select value={pay.plan} onChange={(e) => setPay({ ...pay, plan: e.target.value })} className="mt-1 h-10 w-full rounded-md border border-(--border) bg-(--surface) px-3 text-sm text-(--text-primary)">
                  {data.prices.map((p) => <option key={p.plan} value={p.plan}>{p.name}</option>)}
                </select>
              </label>
              <label className="text-xs text-(--text-secondary)">Period
                <select value={pay.period} onChange={(e) => setPay({ ...pay, period: e.target.value })} className="mt-1 h-10 w-full rounded-md border border-(--border) bg-(--surface) px-3 text-sm text-(--text-primary)">
                  <option value="monthly">Monthly</option><option value="annual">Yearly</option>
                </select>
              </label>
              <label className="text-xs text-(--text-secondary)">Amount (PKR, blank = list price)
                <Input type="number" min={0} step="0.01" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} className="mt-1" />
              </label>
              <label className="text-xs text-(--text-secondary) sm:col-span-3">Easypaisa transaction ID
                <Input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} className="mt-1" />
              </label>
              <div className="sm:col-span-3"><Button type="submit" disabled={busy === 'record' || !data.ready}>Record payment</Button></div>
            </form>
          </Card>
          <Card title="Payments" sub="Newest first.">
            {payments.length === 0 ? <p className="text-sm text-(--text-muted)">No payments yet.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-160 text-sm">
                  <thead><tr className="text-left text-xs text-(--text-muted)">{['Date', 'Workspace', 'Plan', 'Covers', 'Method', 'Amount'].map((h) => <th key={h} className="pb-2 pr-3 font-medium">{h}</th>)}</tr></thead>
                  <tbody className="divide-y divide-(--border-subtle)">
                    {payments.map((p) => (
                      <tr key={p.id} className="text-(--text-primary)">
                        <td className="py-2 pr-3 tabular-nums">{formatDate(p.createdAt)}</td>
                        <td className="py-2 pr-3">{p.workspaceName}</td>
                        <td className="py-2 pr-3">{PLAN_LABEL[p.plan] ?? p.plan} · {p.period}</td>
                        <td className="py-2 pr-3 tabular-nums">{formatDate(p.periodStart)} – {formatDate(p.periodEnd)}</td>
                        <td className="py-2 pr-3">{p.method}{p.reference ? ` · ${p.reference}` : ''}</td>
                        <td className="py-2 pr-3 tabular-nums font-medium">{money(p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {view === 'settings' && (
        <Card title="Easypaisa account that receives payments" sub="Every payment goes to this one account by Easypaisa. Renewal requests stay closed until a number is saved.">
          <form className="space-y-3" onSubmit={(e) => {
            e.preventDefault()
            void act('instr', () => apiFetch('/admin/billing/instructions', { method: 'PUT', body: JSON.stringify(instr) }), 'Easypaisa account saved. Users can now send renewal requests.')
          }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs text-(--text-secondary)">Easypaisa number
                <Input value={instr.number} onChange={(e) => setInstr({ ...instr, number: e.target.value })} placeholder="03XXXXXXXXX" inputMode="tel" className="mt-1" required />
              </label>
              <label className="block text-xs text-(--text-secondary)">Account title
                <Input value={instr.title} onChange={(e) => setInstr({ ...instr, title: e.target.value })} placeholder="Name on the Easypaisa account" className="mt-1" required minLength={2} maxLength={80} />
              </label>
            </div>
            <label className="block text-xs text-(--text-secondary)">Note for payers (optional)
              <Textarea rows={3} maxLength={1000} value={instr.note} onChange={(e) => setInstr({ ...instr, note: e.target.value })} className="mt-1"
                placeholder="e.g. Write your workspace name in the payment message." />
            </label>
            <Button type="submit" disabled={busy === 'instr' || !data.ready}>Save Easypaisa account</Button>
          </form>
          <div className="mt-5">
            <p className="text-xs font-medium text-(--text-secondary)">Prices (from the pricing page)</p>
            <ul className="mt-2 grid gap-2 sm:grid-cols-3 text-sm">
              {data.prices.map((p) => <li key={p.plan} className="rounded-md bg-(--surface-raised) px-3 py-2"><strong>{p.name}</strong><br /><span className="text-xs text-(--text-muted)">{money(p.monthly)}/month · {money(p.annual)}/year</span></li>)}
            </ul>
          </div>
        </Card>
      )}
    </div>
  )
}
