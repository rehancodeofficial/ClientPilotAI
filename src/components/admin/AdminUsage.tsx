/**
 * Plan usage: how much of its plan every workspace uses this month, who is
 * close to a limit (an upgrade conversation), who is idle, and what each plan
 * includes. Data from GET /api/admin/usage.
 */
import { useMemo } from 'react'
import { cn, formatDate } from '@/lib/utils'

export interface UsageWorkspace {
  id: string
  name: string
  ownerEmail: string | null
  plan: string
  createdAt: string
  lastActiveAt: string | null
  seats: { used: number; limit: number | null }
  businesses: { used: number; limit: number | null; total: number }
  emails: { last24h: number; perDay: number; thisMonth: number }
  ai: { allowed: boolean; emailsThisMonth: number; proposalsThisMonth: number }
}
export interface UsagePlan {
  id: string; name: string; seats: number | null; businessesPerMonth: number | null; emailsPerDay: number
  aiWriting: boolean; autoFollowUps: boolean; replyInbox: boolean; analytics: boolean; customScoring: boolean; savedSearches: number
  workspaces: number
}
export interface UsageData { monthStart: string; workspaces: UsageWorkspace[]; plans: UsagePlan[] }

export type UsageFilter = 'all' | 'attention' | 'over' | 'idle'

const PLANS = ['free', 'starter', 'agency', 'pro', 'enterprise'] as const
const PLAN_LABEL: Record<string, string> = { free: 'Freelancer', starter: 'Freelancer Pro', agency: 'Agency', pro: 'Agency Pro', enterprise: 'Enterprise' }
const DAY = 86_400_000
const fmt = (n: number) => n.toLocaleString()

/** Share of a limit used, 0..∞; unlimited counts as 0. */
const share = (used: number, limit: number | null) => (limit ? used / limit : 0)
/**
 * Seats only matter when a team is full or over: a one-person plan is always
 * "1 of 1", which is normal, not a warning.
 */
const seatShare = ({ used, limit }: UsageWorkspace['seats']) =>
  !limit ? 0 : used > limit ? used / limit : limit > 1 && used >= limit ? 0.8 : 0
/** The highest share across the limits that matter. */
export const peakShare = (w: UsageWorkspace) =>
  Math.max(share(w.businesses.used, w.businesses.limit), share(w.emails.last24h, w.emails.perDay), seatShare(w.seats))
export const isIdle = (w: UsageWorkspace) => !w.lastActiveAt || Date.now() - Date.parse(w.lastActiveAt) > 14 * DAY

export function matchesUsageFilter(w: UsageWorkspace, f: UsageFilter) {
  const p = peakShare(w)
  return f === 'all' || (f === 'attention' && p >= 0.8) || (f === 'over' && p >= 1) || (f === 'idle' && isIdle(w))
}

function Meter({ label, used, limit, suffix, seats }: { label: string; used: number; limit: number | null; suffix?: string; seats?: boolean }) {
  const s = seats ? seatShare({ used, limit }) : share(used, limit)
  const tone = s >= 1 ? 'bg-red-500' : s >= 0.8 ? 'bg-amber-500' : 'bg-(--primary)'
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-[11px]">
        <span className="text-(--text-muted) truncate">{label}</span>
        <span className={cn('tabular-nums font-medium', s >= 1 ? 'text-red-600 dark:text-red-400' : 'text-(--text-primary)')}>
          {fmt(used)}<span className="text-(--text-muted) font-normal"> / {limit === null ? '∞' : fmt(limit)}{suffix}</span>
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-(--surface-raised)">
        <div className={cn('h-full rounded-full', tone)} style={{ width: `${limit === null ? 0 : Math.min(100, (used / limit) * 100)}%` }} />
      </div>
    </div>
  )
}

function StatusPill({ w }: { w: UsageWorkspace }) {
  const p = peakShare(w)
  const [text, cls] = p >= 1
    ? ['Over limit', 'bg-red-500/10 text-red-700 dark:text-red-300']
    : p >= 0.8
      ? ['Near limit', 'bg-amber-500/10 text-amber-700 dark:text-amber-300']
      : isIdle(w)
        ? ['Idle', 'bg-(--surface-raised) text-(--text-secondary)']
        : ['Healthy', 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)']
  return <span className={cn('inline-flex h-6 items-center rounded-full px-2 text-[11px] font-medium', cls)}>{text}</span>
}

export function AdminUsage({ data, search, filter, busyId, onChangePlan }: {
  data: UsageData | null
  search: string
  filter: UsageFilter
  busyId: string | null
  onChangePlan: (workspaceId: string, name: string, plan: string) => void
}) {
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (data?.workspaces ?? [])
      .filter((w) => matchesUsageFilter(w, filter))
      .filter((w) => !q || [w.name, w.ownerEmail, PLAN_LABEL[w.plan]].some((x) => (x || '').toLowerCase().includes(q)))
      .sort((a, b) => peakShare(b) - peakShare(a))
  }, [data, search, filter])

  if (!data) return null
  const ws = data.workspaces
  const month = new Date(data.monthStart).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  const totals = {
    saved: ws.reduce((a, w) => a + w.businesses.used, 0),
    sent: ws.reduce((a, w) => a + w.emails.thisMonth, 0),
    ai: ws.reduce((a, w) => a + w.ai.emailsThisMonth + w.ai.proposalsThisMonth, 0),
    attention: ws.filter((w) => peakShare(w) >= 0.8).length,
    upgrade: ws.filter((w) => w.plan === 'free' && peakShare(w) >= 0.8).length,
    idle: ws.filter(isIdle).length,
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([
          ['Businesses saved', fmt(totals.saved), `in ${month}`],
          ['Emails sent', fmt(totals.sent), `in ${month}`],
          ['AI emails & proposals', fmt(totals.ai), `written in ${month}`],
          ['Near or over a limit', fmt(totals.attention), `${totals.upgrade} on the free plan · ${totals.idle} idle 14+ days`],
        ] as const).map(([l, v, sub]) => (
          <div key={l} className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4">
            <p className="text-xs text-(--text-muted)">{l}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-(--text-primary)">{v}</p>
            <p className="mt-0.5 text-[11px] text-(--text-muted)">{sub}</p>
          </div>
        ))}
      </div>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-(--border) p-10 text-center text-sm text-(--text-secondary)">No workspaces match.</div>
      ) : (
        <ul className="space-y-2">
          {rows.map((w) => (
            <li key={w.id} className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-(--primary-soft) text-sm font-semibold text-(--primary-deep) dark:text-(--primary)">
                  {(w.name || '?').charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-(--text-primary)">{w.name}</span>
                    <StatusPill w={w} />
                  </div>
                  <p className="truncate text-xs text-(--text-muted)">
                    {w.ownerEmail ?? 'No owner email'} · last active {w.lastActiveAt ? formatDate(w.lastActiveAt) : 'never'}
                  </p>
                </div>
                <select
                  aria-label={`Plan for ${w.name}`}
                  value={w.plan}
                  disabled={busyId === w.id}
                  onChange={(e) => onChangePlan(w.id, w.name, e.target.value)}
                  className="h-8 rounded-md border border-(--border-subtle) bg-(--surface) px-2 text-xs text-(--text-primary) cursor-pointer"
                >
                  {PLANS.map((p) => <option key={p} value={p}>{PLAN_LABEL[p]}</option>)}
                </select>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Meter label="Businesses this month" used={w.businesses.used} limit={w.businesses.limit} />
                <Meter label="Emails, last 24 hours" used={w.emails.last24h} limit={w.emails.perDay} />
                <Meter label="Seats" used={w.seats.used} limit={w.seats.limit} seats />
              </div>
              <p className="mt-2 text-[11px] text-(--text-muted)">
                {fmt(w.businesses.total)} businesses in total · {fmt(w.emails.thisMonth)} emails this month ·{' '}
                {w.ai.allowed ? `${fmt(w.ai.emailsThisMonth)} AI emails and ${fmt(w.ai.proposalsThisMonth)} proposals this month` : 'AI writing not in plan'}
              </p>
            </li>
          ))}
        </ul>
      )}

      <section className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4 sm:p-5">
        <h3 className="text-sm font-semibold text-(--text-primary)">What each plan includes</h3>
        <p className="text-xs text-(--text-muted) mt-0.5">The limits the app enforces, and how many workspaces are on each plan.</p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-160 text-xs">
            <thead>
              <tr className="text-left text-(--text-muted)">
                {['Plan', 'Workspaces', 'Businesses / month', 'Emails / day', 'Seats', 'AI writing', 'Follow-ups & replies', 'Saved searches'].map((h) => (
                  <th key={h} className="pb-2 pr-3 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-(--border-subtle)">
              {data.plans.map((p) => (
                <tr key={p.id} className="text-(--text-primary)">
                  <td className="py-2 pr-3 font-medium">{p.name}</td>
                  <td className="py-2 pr-3 tabular-nums">{p.workspaces}</td>
                  <td className="py-2 pr-3 tabular-nums">{p.businessesPerMonth === null ? 'Unlimited' : fmt(p.businessesPerMonth)}</td>
                  <td className="py-2 pr-3 tabular-nums">{fmt(p.emailsPerDay)}</td>
                  <td className="py-2 pr-3 tabular-nums">{p.seats === null ? 'Unlimited' : p.seats}</td>
                  <td className="py-2 pr-3">{p.aiWriting ? 'Yes' : '—'}</td>
                  <td className="py-2 pr-3">{p.autoFollowUps && p.replyInbox ? 'Yes' : '—'}</td>
                  <td className="py-2 pr-3 tabular-nums">{p.savedSearches}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
