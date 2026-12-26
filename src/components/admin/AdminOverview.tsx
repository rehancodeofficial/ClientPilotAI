/**
 * The admin console's overview: platform pulse, growth, plans, funnel and
 * health, all computed from /api/admin/overview, /system and /users.
 */
import { useMemo } from 'react'
import { Icon, type IconName } from '@/components/layout/icons'
import { cn, formatDate } from '@/lib/utils'
import { peakShare, type UsageData } from './AdminUsage'

export interface OverviewData {
  stats: { totalWorkspaces: number; totalUsers: number; activeWorkspaces7d: number; totalLeads: number; totalProposals: number }
  planDistribution: Record<string, number>
}
export interface SystemData { database: 'connected' | 'unreachable'; aiConfigured: boolean; emailConfigured: boolean; environment: string }
export interface OverviewUser {
  id: string
  email?: string
  fullName: string
  role: string
  createdAt: string
  workspace: {
    id: string; name: string; plan?: string; totalLeads: number; totalOutreachSent: number
    leadsByStage: { discovery: number; qualified: number; contacted: number; client: number }
  } | null
}

const PLAN_ORDER = ['free', 'starter', 'agency', 'pro', 'enterprise'] as const
const PLAN_LABEL: Record<string, string> = { free: 'Freelancer', starter: 'Freelancer Pro', agency: 'Agency', pro: 'Agency Pro', enterprise: 'Enterprise' }
/** Monthly list prices from the pricing page; Enterprise is custom, so it is left out. */
const PLAN_PRICE: Record<string, number> = { free: 0, starter: 5000, agency: 13500, pro: 27500, enterprise: 0 }
const PLAN_COLOR: Record<string, string> = { free: '#A3B3AA', starter: '#6CC24A', agency: '#2F8F4E', pro: '#F2A93B', enterprise: '#3B82C4' }

const DAY = 86_400_000
const fmt = (n: number) => n.toLocaleString()

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

function Kpi({ icon, label, value, sub, tone }: { icon: IconName; label: string; value: string; sub?: string; tone: string }) {
  return (
    <div className="group relative overflow-hidden rounded-lg border border-(--border-subtle) bg-(--surface) p-4 transition-shadow hover:shadow-md">
            <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-(--text-muted)">{label}</p>
        <span className={cn('flex h-8 w-8 items-center justify-center rounded-md', tone)}><Icon name={icon} size={16} /></span>
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-(--text-primary)">{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-(--text-muted)">{sub}</p>}
    </div>
  )
}

function Card({ title, sub, children, className, action }: { title: string; sub?: string; children: React.ReactNode; className?: string; action?: React.ReactNode }) {
  return (
    <section className={cn('rounded-lg border border-(--border-subtle) bg-(--surface) p-4 sm:p-5', className)}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-(--text-primary)">{title}</h3>
          {sub && <p className="text-xs text-(--text-muted) mt-0.5">{sub}</p>}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  )
}

/** Daily sign-ups for the last 30 days as bars. */
function SignupChart({ users }: { users: OverviewUser[] }) {
  const days = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const start = today.getTime() - 29 * DAY
    const counts = Array.from({ length: 30 }, (_, i) => ({ t: start + i * DAY, n: 0 }))
    for (const u of users) {
      const t = Date.parse(u.createdAt)
      if (Number.isNaN(t) || t < start) continue
      const i = Math.min(29, Math.floor((t - start) / DAY))
      counts[i].n += 1
    }
    return counts
  }, [users])
  const max = Math.max(1, ...days.map((d) => d.n))
  const total = days.reduce((a, d) => a + d.n, 0)
  return (
    <div>
      <p className="text-2xl font-semibold tabular-nums text-(--text-primary)">{total}<span className="ml-1.5 text-xs font-normal text-(--text-muted)">new accounts in 30 days</span></p>
      <div className="mt-4 flex h-32 items-end gap-[3px]" role="img" aria-label={`${total} sign-ups in the last 30 days`}>
        {days.map((d) => (
          <div key={d.t} className="group relative flex-1">
            <div
              className={cn('w-full rounded-t-sm transition-colors', d.n ? 'bg-(--primary) group-hover:bg-(--primary-deep)' : 'bg-(--surface-raised)')}
              style={{ height: `${d.n ? Math.max(8, (d.n / max) * 128) : 4}px` }}
            />
            <span className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-slate-900 px-1.5 py-0.5 text-[10px] text-white opacity-0 group-hover:opacity-100">
              {new Date(d.t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}: {d.n}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[10px] text-(--text-muted)">
        <span>{new Date(days[0].t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
        <span>Today</span>
      </div>
    </div>
  )
}

/** Plan mix as a donut with a legend. */
function PlanDonut({ dist }: { dist: Record<string, number> }) {
  const rows = PLAN_ORDER.map((p) => ({ p, n: dist[p] ?? 0 }))
  const total = rows.reduce((a, r) => a + r.n, 0)
  const R = 52, C = 2 * Math.PI * R
  let offset = 0
  return (
    <div className="flex items-center gap-5">
      <svg viewBox="0 0 140 140" className="h-36 w-36 shrink-0 -rotate-90" role="img" aria-label="Workspaces by plan">
        <circle cx="70" cy="70" r={R} fill="none" stroke="var(--surface-raised)" strokeWidth="18" />
        {total > 0 && rows.filter((r) => r.n).map((r) => {
          const len = (r.n / total) * C
          const el = <circle key={r.p} cx="70" cy="70" r={R} fill="none" stroke={PLAN_COLOR[r.p]} strokeWidth="18" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-offset} />
          offset += len
          return el
        })}
        <text x="70" y="66" textAnchor="middle" className="rotate-90 origin-center fill-(--text-primary) text-[22px] font-semibold">{total}</text>
        <text x="70" y="84" textAnchor="middle" className="rotate-90 origin-center fill-(--text-muted) text-[10px]">workspaces</text>
      </svg>
      <ul className="flex-1 space-y-1.5 text-xs">
        {rows.map((r) => (
          <li key={r.p} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: PLAN_COLOR[r.p] }} />
            <span className="flex-1 text-(--text-secondary)">{PLAN_LABEL[r.p]}</span>
            <span className="tabular-nums font-medium text-(--text-primary)">{r.n}</span>
            <span className="w-9 text-right tabular-nums text-(--text-muted)">{total ? Math.round((r.n / total) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The limit a workspace is closest to, in words: what the % above refers to. */
function limitingFact(w: UsageData['workspaces'][number]) {
  const b = w.businesses.limit ? w.businesses.used / w.businesses.limit : 0
  const e = w.emails.perDay ? w.emails.last24h / w.emails.perDay : 0
  const seatsOver = !!w.seats.limit && w.seats.used >= w.seats.limit && w.seats.limit > 1
  if (seatsOver && w.seats.used / w.seats.limit! >= Math.max(b, e)) return `${w.seats.used} / ${w.seats.limit} seats`
  return e > b ? `${w.emails.last24h} / ${w.emails.perDay} emails in 24 hours` : `${w.businesses.used} / ${w.businesses.limit} businesses this month`
}

export function AdminOverview({ overview, system, users, usage, onOpenUsers, onOpenUsage }: {
  overview: OverviewData | null
  system: SystemData | null
  users: OverviewUser[]
  usage: UsageData | null
  onOpenUsers: () => void
  onOpenUsage: () => void
}) {
  const stats = overview?.stats
  const dist = overview?.planDistribution ?? {}

  // One entry per workspace (a team has several members).
  const workspaces = useMemo(() => {
    const m = new Map<string, NonNullable<OverviewUser['workspace']>>()
    for (const u of users) if (u.workspace && !m.has(u.workspace.id)) m.set(u.workspace.id, u.workspace)
    return [...m.values()]
  }, [users])

  const newThisWeek = users.filter((u) => Date.now() - Date.parse(u.createdAt) < 7 * DAY).length
  const paying = PLAN_ORDER.filter((p) => p !== 'free').reduce((a, p) => a + (dist[p] ?? 0), 0)
  const listValue = PLAN_ORDER.reduce((a, p) => a + (dist[p] ?? 0) * PLAN_PRICE[p], 0)
  const activePct = stats?.totalWorkspaces ? Math.round((stats.activeWorkspaces7d / stats.totalWorkspaces) * 100) : 0

  const funnel = useMemo(() => {
    const s = { discovery: 0, qualified: 0, contacted: 0, client: 0, sent: 0 }
    for (const w of workspaces) {
      s.discovery += w.leadsByStage.discovery; s.qualified += w.leadsByStage.qualified
      s.contacted += w.leadsByStage.contacted; s.client += w.leadsByStage.client; s.sent += w.totalOutreachSent
    }
    return s
  }, [workspaces])
  const funnelRows: [string, number, string][] = [
    ['In discovery', funnel.discovery, 'from-sky-500 to-cyan-400'],
    ['Qualified', funnel.qualified, 'from-amber-500 to-yellow-400'],
    ['Contacted', funnel.contacted, 'from-violet-500 to-violet-400'],
    ['Won clients', funnel.client, 'from-(--primary-deep) to-(--primary)'],
  ]
  const funnelMax = Math.max(1, ...funnelRows.map((r) => r[1]))
  const top = [...workspaces].sort((a, b) => b.totalLeads - a.totalLeads).slice(0, 5)
  const topMax = Math.max(1, ...top.map((w) => w.totalLeads))

  const health: [string, boolean | null, string, IconName][] = [
    ['Database', system ? system.database === 'connected' : null, system ? (system.database === 'connected' ? 'Connected' : 'Unreachable') : '—', 'dashboard'],
    ['AI writing', system ? system.aiConfigured : null, system ? (system.aiConfigured ? 'Configured' : 'No API key') : '—', 'file'],
    ['Email sending', system ? system.emailConfigured : null, system ? (system.emailConfigured ? 'Ready' : 'Not set up') : '—', 'send'],
  ]
  const allOk = !!system && health.every((h) => h[1])

  return (
    <div className="space-y-5">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-lg border border-(--border-subtle) bg-(--surface) p-5 sm:p-6">
        <div aria-hidden className="absolute -right-20 -top-24 h-64 w-64 rounded-full bg-(--primary)/15 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-sm text-(--text-muted)">{greeting()}</p>
            <h2 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-(--text-primary)">Platform at a glance</h2>
            <span className={cn('mt-3 inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium',
              !system ? 'bg-(--surface-raised) text-(--text-muted)' : allOk ? 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300')}>
              <span className={cn('h-2 w-2 rounded-full', !system ? 'bg-(--text-muted)' : allOk ? 'bg-(--primary) animate-pulse' : 'bg-amber-500')} />
              {!system ? 'Checking systems…' : allOk ? 'All systems operational' : 'Some systems need attention'}
              {system && <span className="opacity-60">· {system.environment}</span>}
            </span>
          </div>
          <dl className="grid grid-cols-3 gap-6 sm:gap-10">
            {([['Accounts', stats?.totalUsers], ['Businesses', stats?.totalLeads], ['Emails sent', funnel.sent]] as const).map(([l, v]) => (
              <div key={l}>
                <dt className="text-[11px] uppercase tracking-wide text-(--text-muted)">{l}</dt>
                <dd className="mt-1 text-2xl sm:text-3xl font-semibold tabular-nums text-(--text-primary)">{v === undefined ? '—' : fmt(v)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon="users" label="Accounts" value={stats ? fmt(stats.totalUsers) : '—'} sub={`${newThisWeek} new this week`} tone="bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)" />
        <Kpi icon="briefcase" label="Paying workspaces" value={fmt(paying)} sub={`of ${fmt(stats?.totalWorkspaces ?? 0)} workspaces`} tone="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" />
        <Kpi icon="chart" label="Plan value / month" value={`Rs ${fmt(listValue)}`} sub="at list price, Enterprise excluded" tone="bg-amber-500/10 text-amber-700 dark:text-amber-300" />
        <Kpi icon="map" label="Active this week" value={stats ? fmt(stats.activeWorkspaces7d) : '—'} sub={`${activePct}% of workspaces found businesses`} tone="bg-sky-500/10 text-sky-700 dark:text-sky-300" />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card title="Sign-ups" sub="New accounts per day, last 30 days" className="lg:col-span-3"><SignupChart users={users} /></Card>
        <Card title="Plans" sub="Workspaces on each plan" className="lg:col-span-2"><PlanDonut dist={dist} /></Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card title="Platform pipeline" sub="Every workspace’s businesses by stage" className="lg:col-span-3">
          <ul className="space-y-3">
            {funnelRows.map(([label, n, grad]) => (
              <li key={label}>
                <div className="flex justify-between text-xs"><span className="text-(--text-secondary)">{label}</span><span className="tabular-nums font-medium text-(--text-primary)">{fmt(n)}</span></div>
                <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-(--surface-raised)">
                  <div className={cn('h-full rounded-full bg-gradient-to-r', grad)} style={{ width: `${(n / funnelMax) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-(--text-muted)">{fmt(stats?.totalProposals ?? 0)} proposals written · {fmt(funnel.sent)} emails sent</p>
        </Card>
        <Card title="System health" className="lg:col-span-2">
          <ul className="space-y-2.5">
            {health.map(([label, ok, text, icon]) => (
              <li key={label} className="flex items-center gap-3 rounded-md border border-(--border-subtle) px-3 py-2.5">
                <span className={cn('flex h-8 w-8 items-center justify-center rounded-md', ok === null ? 'bg-(--surface-raised) text-(--text-muted)' : ok ? 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)' : 'bg-amber-500/10 text-amber-600')}>
                  <Icon name={icon} size={15} />
                </span>
                <span className="flex-1 text-sm text-(--text-primary)">{label}</span>
                <span className={cn('text-xs font-medium', ok === null ? 'text-(--text-muted)' : ok ? 'text-(--primary-deep) dark:text-(--primary)' : 'text-amber-600')}>{text}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Needs attention" sub="Closest to a plan limit this month" action={<button onClick={onOpenUsage} className="text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline cursor-pointer">Plan usage</button>}>
          {(() => {
            const list = [...(usage?.workspaces ?? [])].filter((w) => peakShare(w) > 0).sort((a, b) => peakShare(b) - peakShare(a)).slice(0, 5)
            if (!usage) return <p className="text-sm text-(--text-muted)">Usage could not be loaded.</p>
            if (list.length === 0) return <p className="text-sm text-(--text-muted)">Every workspace is well inside its plan.</p>
            return (
              <ul className="space-y-3">
                {list.map((w) => {
                  const pct = Math.round(peakShare(w) * 100)
                  const tone = pct >= 100 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-(--primary)'
                  return (
                    <li key={w.id}>
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="truncate text-(--text-primary)">{w.name}</span>
                        <span className={cn('shrink-0 tabular-nums text-xs font-medium', pct >= 100 ? 'text-red-600 dark:text-red-400' : pct >= 80 ? 'text-amber-600' : 'text-(--text-secondary)')}>{pct}%</span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-(--surface-raised)">
                        <div className={cn('h-full rounded-full', tone)} style={{ width: `${Math.min(100, pct)}%` }} />
                      </div>
                      <p className="mt-0.5 text-[11px] text-(--text-muted)">{PLAN_LABEL[w.plan] ?? w.plan} · {limitingFact(w)}</p>
                    </li>
                  )
                })}
              </ul>
            )
          })()}
        </Card>
        <Card title="Most active workspaces" sub="By businesses found">
          {top.length === 0 ? <p className="text-sm text-(--text-muted)">No workspaces yet.</p> : (
            <ol className="space-y-3">
              {top.map((w, i) => (
                <li key={w.id} className="flex items-center gap-3">
                  <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                    i === 0 ? 'bg-amber-400 text-amber-950' : i === 1 ? 'bg-slate-300 text-slate-800' : i === 2 ? 'bg-orange-300 text-orange-900' : 'bg-(--surface-raised) text-(--text-secondary)')}>{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate text-(--text-primary)">{w.name}</span>
                      <span className="shrink-0 tabular-nums text-xs text-(--text-secondary)">{fmt(w.totalLeads)}</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-(--surface-raised)">
                      <div className="h-full rounded-full" style={{ width: `${(w.totalLeads / topMax) * 100}%`, background: PLAN_COLOR[w.plan ?? 'free'] ?? PLAN_COLOR.free }} />
                    </div>
                  </div>
                  <span className="hidden sm:inline shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ background: `${PLAN_COLOR[w.plan ?? 'free']}22`, color: PLAN_COLOR[w.plan ?? 'free'] }}>
                    {PLAN_LABEL[w.plan ?? 'free'] ?? w.plan}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Card>
        <Card title="Newest accounts" action={<button onClick={onOpenUsers} className="text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline cursor-pointer">See all</button>}>
          <ul className="divide-y divide-(--border-subtle)">
            {[...users].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 5).map((u) => (
              <li key={u.id} className="flex items-center gap-3 py-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-(--primary-soft) text-xs font-semibold text-(--primary-deep) dark:text-(--primary)">
                  {(u.fullName || u.email || '?').charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-(--text-primary)">{u.fullName || u.email}</p>
                  <p className="truncate text-xs text-(--text-muted)">{u.email}</p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] tabular-nums text-(--text-muted)">{formatDate(u.createdAt)}</p>
                  <p className="text-[10px]" style={{ color: PLAN_COLOR[u.workspace?.plan ?? 'free'] }}>{PLAN_LABEL[u.workspace?.plan ?? 'free'] ?? ''}</p>
                </div>
              </li>
            ))}
            {users.length === 0 && <li className="py-3 text-sm text-(--text-muted)">No accounts yet.</li>}
          </ul>
        </Card>
      </div>
    </div>
  )
}
