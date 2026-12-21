/**
 * Billing: the workspace's plan and when it ends, a renewal/upgrade request
 * (manual: pay by the method shown, then send the reference), and payments.
 * An administrator checks the payment and approves the request.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Input, Skeleton, Textarea } from '@/components/ui'
import { cn, formatDate } from '@/lib/utils'
import { cancelRenewalRequest, getBilling, sendRenewalRequest, type BillingOverview, type Period, type RenewablePlan, PAYMENT_WALLETS, type PaymentWallet } from '@/api/billing'

const STATUS: Record<string, [string, string]> = {
  pending: ['Waiting for review', 'bg-amber-500/10 text-amber-700 dark:text-amber-300'],
  approved: ['Approved', 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)'],
  rejected: ['Not approved', 'bg-red-500/10 text-red-700 dark:text-red-300'],
  cancelled: ['Cancelled', 'bg-(--surface-raised) text-(--text-secondary)'],
}

const money = (n: number) => `$${n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`

function Section({ title, sub, children, className }: { title: string; sub?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-lg border border-(--border-subtle) bg-(--surface) p-4 sm:p-5', className)}>
      <h2 className="text-sm font-semibold text-(--text-primary)">{title}</h2>
      {sub && <p className="text-xs text-(--text-muted) mt-0.5">{sub}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

export function BillingPage() {
  const [data, setData] = useState<BillingOverview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [plan, setPlan] = useState<RenewablePlan>('starter')
  const [period, setPeriod] = useState<Period>('monthly')
  const [method, setMethod] = useState<PaymentWallet>('Easypaisa')
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [formMsg, setFormMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const load = async () => {
    setError(null)
    try {
      const d = await getBilling()
      setData(d)
      // Start the form on the plan they have (or had), so renewing is one step.
      const current = d.status.plan !== 'free' ? d.status.plan : d.status.renewal?.expiredFrom
      if (current === 'starter' || current === 'agency' || current === 'pro') setPlan(current)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Billing could not be loaded.')
    }
  }
  useEffect(() => { void load() }, [])

  const price = useMemo(() => data?.prices.find((p) => p.plan === plan), [data, plan])
  const amount = price ? (period === 'monthly' ? price.monthly : price.annual) : 0
  const pending = data?.requests.find((r) => r.status === 'pending') ?? null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setFormMsg(null)
    try {
      await sendRenewalRequest({ plan, period, method, reference: reference.trim(), note: note.trim() || undefined })
      setReference('')
      setNote('')
      setFormMsg({ ok: true, text: 'Request sent. We check the payment and confirm by email, usually within a day.' })
      await load()
    } catch (err) {
      setFormMsg({ ok: false, text: err instanceof Error ? err.message : 'The request could not be sent.' })
    } finally {
      setBusy(false)
    }
  }

  const cancel = async (id: string) => {
    if (!confirm('Cancel this renewal request?')) return
    try {
      await cancelRenewalRequest(id)
      await load()
    } catch (err) {
      setFormMsg({ ok: false, text: err instanceof Error ? err.message : 'Could not cancel.' })
    }
  }

  if (error) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto">
        <div role="alert" className="rounded-lg bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</div>
      </div>
    )
  }
  if (!data) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto space-y-4">
        <Skeleton className="h-8 w-48" /><Skeleton className="h-36 w-full rounded-lg" /><Skeleton className="h-72 w-full rounded-lg" />
      </div>
    )
  }

  const s = data.status
  const r = s.renewal
  const ends = r?.expiresAt ? formatDate(r.expiresAt) : null
  const soon = r?.daysLeft !== null && r?.daysLeft !== undefined && r.daysLeft <= 7

  return (
    <div className="p-4 sm:p-6 lg:p-8 w-full max-w-5xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold text-(--text-primary)">Billing</h1>
        <p className="text-sm text-(--text-secondary) mt-0.5">Your plan, when it ends, and how to renew or upgrade.</p>
      </div>

      {/* Current plan */}
      <section className="rounded-lg border border-(--border-subtle) bg-(--surface) p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs text-(--text-muted)">Current plan</p>
            <p className="mt-0.5 text-2xl font-semibold text-(--text-primary)">{s.name}</p>
            <p className={cn('mt-1 text-sm', soon ? 'text-amber-700 dark:text-amber-300' : 'text-(--text-secondary)')}>
              {s.plan === 'free'
                ? r?.expiredFrom
                  ? `Your paid plan ended. Renew below to switch its features back on.`
                  : 'Free plan. Upgrade below for AI writing, follow-ups, reply detection and higher limits.'
                : ends
                  ? `${soon ? 'Ends' : 'Active until'} ${ends}${r?.daysLeft !== null ? ` · ${r?.daysLeft} day${r?.daysLeft === 1 ? '' : 's'} left` : ''}`
                  : 'No end date set.'}
            </p>
          </div>
          <Link to="/pricing" className="text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline">Compare plans</Link>
        </div>
        {s.plan !== 'free' && r?.expiresAt && (
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-(--surface-raised)">
            <div className={cn('h-full rounded-full', soon ? 'bg-amber-500' : 'bg-(--primary)')} style={{ width: `${Math.min(100, Math.max(4, ((r.daysLeft ?? 0) / 31) * 100))}%` }} />
          </div>
        )}
      </section>

      {!data.ready && (
        <div role="status" className="rounded-lg bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
          Renewals are not open yet. Please try again later.
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-5">
        {/* Renew / upgrade */}
        <Section title={s.plan === 'free' && !r?.expiredFrom ? 'Upgrade' : 'Renew or change plan'} sub="Pay, then send the payment reference. Your plan changes when we confirm it." className="lg:col-span-3">
          {pending ? (
            <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-4 text-sm">
              <p className="font-medium text-(--text-primary)">Request waiting for review</p>
              <p className="mt-1 text-(--text-secondary)">
                {pending.planName}, {pending.period} · {money(pending.amount)} · {pending.method} ref. {pending.reference} · sent {formatDate(pending.createdAt)}
              </p>
              <Button size="sm" variant="outline" className="mt-3" onClick={() => cancel(pending.id)}>Cancel request</Button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {data.prices.map((p) => (
                  <button
                    type="button"
                    key={p.plan}
                    onClick={() => setPlan(p.plan)}
                    aria-pressed={plan === p.plan}
                    className={cn('rounded-lg border p-3 text-left transition-colors cursor-pointer',
                      plan === p.plan ? 'border-(--primary) bg-(--primary-soft)' : 'border-(--border-subtle) hover:border-(--border)')}
                  >
                    <p className="text-sm font-semibold text-(--text-primary)">{p.name}</p>
                    <p className="text-xs text-(--text-muted)">{money(p.monthly)}/month · {money(p.annual)}/year</p>
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                {(['monthly', 'annual'] as const).map((v) => (
                  <button type="button" key={v} onClick={() => setPeriod(v)} aria-pressed={period === v}
                    className={cn('h-9 px-3 rounded-full border text-xs font-medium cursor-pointer',
                      period === v ? 'bg-(--text-primary) text-(--surface) border-(--text-primary)' : 'border-(--border-subtle) text-(--text-secondary)')}>
                    {v === 'monthly' ? 'Monthly' : `Yearly${price ? ` (save ${money(price.monthly * 12 - price.annual)})` : ''}`}
                  </button>
                ))}
              </div>

              <div className="rounded-md bg-(--surface-raised) p-3 text-sm">
                <p className="text-(--text-primary)">Amount to pay: <strong>{money(amount)}</strong> <span className="text-(--text-muted)">USD{period === 'annual' ? ' for 12 months' : ' for 1 month'}</span></p>
                {data.instructions ? (
                  <div className="mt-2 text-(--text-secondary)">
                    <p>Send it to this Easypaisa account from your JazzCash or Easypaisa wallet:</p>
                    <p className="mt-1 text-(--text-primary)"><span className="font-mono font-semibold tracking-wide">{data.instructions.number}</span>{data.instructions.title ? <> · {data.instructions.title}</> : null}</p>
                    {data.instructions.note && <p className="mt-1 whitespace-pre-line">{data.instructions.note}</p>}
                  </div>
                ) : (
                  <p className="mt-2 text-(--text-muted)">Payments are not open yet: the Easypaisa account has not been published. Please check back later.</p>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <fieldset className="text-xs text-(--text-secondary)">
                  <legend>Wallet you paid from</legend>
                  <div className="mt-1 flex gap-2">
                    {PAYMENT_WALLETS.map((w) => (
                      <button type="button" key={w} onClick={() => setMethod(w)} aria-pressed={method === w}
                        className={cn('h-10 flex-1 rounded-md border text-sm font-medium cursor-pointer',
                          method === w ? 'border-(--primary) bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)' : 'border-(--border) text-(--text-secondary)')}>
                        {w}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <label className="block text-xs text-(--text-secondary)">Transaction ID (TID)
                  <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder={`From your ${method} receipt`} className="mt-1" required minLength={3} maxLength={120} />
                </label>
              </div>
              <label className="block text-xs text-(--text-secondary)">Note (optional)
                <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} className="mt-1" placeholder="Anything we should know" />
              </label>

              {formMsg && (
                <p role="status" className={cn('rounded-md px-3 py-2 text-sm', formMsg.ok ? 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)' : 'bg-red-500/10 text-red-700 dark:text-red-300')}>{formMsg.text}</p>
              )}
              <Button type="submit" disabled={busy || !data.ready || !data.instructions || reference.trim().length < 3}>
                {busy ? 'Sending…' : `I have paid ${money(amount)}: send for review`}
              </Button>
            </form>
          )}
        </Section>

        {/* Requests */}
        <Section title="Your requests" className="lg:col-span-2">
          {data.requests.length === 0 ? (
            <p className="text-sm text-(--text-muted)">No requests yet.</p>
          ) : (
            <ul className="divide-y divide-(--border-subtle)">
              {data.requests.map((q) => (
                <li key={q.id} className="py-2.5 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-(--text-primary)">{q.planName} · {q.period}</span>
                    <span className={cn('inline-flex h-6 items-center rounded-full px-2 text-[11px] font-medium', STATUS[q.status]?.[1])}>{STATUS[q.status]?.[0] ?? q.status}</span>
                  </div>
                  <p className="text-xs text-(--text-muted)">{money(q.amount)} · {q.method} · {formatDate(q.createdAt)}</p>
                  {q.adminNote && <p className="mt-1 text-xs text-(--text-secondary)">“{q.adminNote}”</p>}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      {/* Payments */}
      <Section title="Payment history">
        {data.payments.length === 0 ? (
          <p className="text-sm text-(--text-muted)">No payments yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-140 text-sm">
              <thead><tr className="text-left text-xs text-(--text-muted)">
                {['Date', 'Plan', 'Period covered', 'Method', 'Amount'].map((h) => <th key={h} className="pb-2 pr-3 font-medium">{h}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-(--border-subtle)">
                {data.payments.map((p) => (
                  <tr key={p.id} className="text-(--text-primary)">
                    <td className="py-2 pr-3 tabular-nums">{formatDate(p.createdAt)}</td>
                    <td className="py-2 pr-3">{p.planName} · {p.period}</td>
                    <td className="py-2 pr-3 tabular-nums">{formatDate(p.periodStart)} – {formatDate(p.periodEnd)}</td>
                    <td className="py-2 pr-3">{p.method}</td>
                    <td className="py-2 pr-3 tabular-nums font-medium">{money(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  )
}
