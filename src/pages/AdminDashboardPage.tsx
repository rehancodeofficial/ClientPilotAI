import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Input, Skeleton } from '@/components/ui'
import { apiGet, apiPatch } from '@/api/client'
import { useAppStore } from '@/store/useAppStore'
import { cn, formatDate, getCategoryLabel } from '@/lib/utils'

// ── Types (shapes of /api/admin/*) ───────────────────────────
interface Overview {
  stats: { totalWorkspaces: number; totalUsers: number; activeWorkspaces7d: number; totalLeads: number; totalProposals: number }
  planDistribution: Record<string, number>
}
interface SystemHealth { database: 'connected' | 'unreachable'; aiConfigured: boolean; emailConfigured: boolean; environment: string }
interface AdminUser {
  id: string
  email?: string
  fullName: string
  role: string
  createdAt: string
  lastSignInAt?: string
  workspace: {
    id: string
    name: string
    plan?: string
    totalLeads: number
    totalOutreachSent: number
    leadsByStage: { discovery: number; qualified: number; contacted: number; client: number }
  } | null
}
interface AdminLead {
  id: string; name: string; category: string; city: string; address: string | null
  phone: string | null; email: string | null; website: string | null
  score: number; saved: boolean; outreachStatus: string | null
  workspaceName: string; createdAt: string
}
interface AdminMessage { id: string; business: string; to: string | null; subject: string; body: string; status: string; workspaceName: string; sentAt: string | null; createdAt: string }
interface AdminProposal { id: string; title: string; content: string; status: string; business: string; city: string | null; workspaceName: string; createdAt: string; updatedAt: string }

type Tab = 'overview' | 'users' | 'businesses' | 'emails' | 'proposals'
const PLANS = ['free', 'starter', 'agency', 'pro', 'enterprise'] as const
const PLAN_LABEL: Record<string, string> = { free: 'Free', starter: 'Starter', agency: 'Agency', pro: 'Agency Pro', enterprise: 'Enterprise' }

const CHIP = 'shrink-0 whitespace-nowrap h-9 sm:h-8 px-3 rounded-full text-xs font-medium border transition-colors cursor-pointer'
const chip = (on: boolean) => cn(CHIP, on
  ? 'bg-(--text-primary) text-(--surface) border-(--text-primary)'
  : 'bg-(--surface) text-(--text-secondary) border-(--border-subtle) hover:border-(--border) hover:text-(--text-primary)')

const PILL: Record<string, string> = {
  sent: 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)',
  accepted: 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)',
  failed: 'bg-red-500/10 text-red-700 dark:text-red-300',
  rejected: 'bg-red-500/10 text-red-700 dark:text-red-300',
  submitted: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  reviewed: 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
  replied: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  admin: 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
}
function Pill({ value }: { value: string }) {
  return (
    <span className={cn('inline-flex h-6 items-center px-2 rounded-full text-[11px] font-medium capitalize', PILL[value] ?? 'bg-(--surface-raised) text-(--text-secondary)')}>
      {value}
    </span>
  )
}

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="rounded-lg border border-(--border-subtle) bg-(--surface) px-4 py-3">
      <p className="text-xs text-(--text-muted)">{label}</p>
      <p className="mt-0.5 text-2xl font-semibold tabular-nums text-(--text-primary)">{value}</p>
      {hint && <p className="text-[11px] text-(--text-muted)">{hint}</p>}
    </div>
  )
}

function Empty({ text }: { text: string }) {
  return <div className="rounded-lg border border-dashed border-(--border) p-10 text-center text-sm text-(--text-secondary)">{text}</div>
}

/** Loads one admin list the first time its tab opens. */
function useAdminList<T>(path: string, enabled: boolean) {
  const [rows, setRows] = useState<T[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    setError(null)
    setRows(null)
    try {
      setRows(await apiGet<T[]>(path))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not load')
      setRows([])
    }
  }, [path])
  useEffect(() => {
    if (enabled && rows === null && !error) void load()
  }, [enabled, rows, error, load])
  return { rows, error, reload: load }
}

// ── Page ─────────────────────────────────────────────────────
export function AdminDashboardPage() {
  const currentEmail = useAppStore((s) => s.userEmail)
  const [tab, setTab] = useState<Tab>('overview')
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)

  const [overview, setOverview] = useState<Overview | null>(null)
  const [system, setSystem] = useState<SystemHealth | null>(null)
  const [users, setUsers] = useState<AdminUser[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [openUser, setOpenUser] = useState<string | null>(null)
  const [roleFilter, setRoleFilter] = useState<'all' | 'admin' | 'user'>('all')
  const [statusFilter, setStatusFilter] = useState('all')

  const leads = useAdminList<AdminLead>('/admin/leads', tab === 'businesses')
  const messages = useAdminList<AdminMessage>('/admin/messages', tab === 'emails')
  const proposals = useAdminList<AdminProposal>('/admin/proposals', tab === 'proposals')

  const loadCore = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [ov, sys, us] = await Promise.all([
        apiGet<Overview>('/admin/overview'),
        apiGet<SystemHealth>('/admin/system').catch(() => null),
        apiGet<AdminUser[]>('/admin/users'),
      ])
      setOverview(ov)
      setSystem(sys)
      setUsers(Array.isArray(us) ? us : [])
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Platform data could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadCore()
  }, [loadCore])

  const refresh = () => {
    void loadCore()
    if (tab === 'businesses') void leads.reload()
    if (tab === 'emails') void messages.reload()
    if (tab === 'proposals') void proposals.reload()
  }

  const switchTab = (next: Tab) => {
    setTab(next)
    setSearch('')
    setStatusFilter('all')
  }

  const changeRole = async (u: AdminUser, role: 'admin' | 'user') => {
    if (!confirm(role === 'admin' ? `Make ${u.email} an administrator? They will see every workspace's data.` : `Remove administrator rights from ${u.email}?`)) return
    setBusyId(u.id)
    setNotice(null)
    try {
      await apiPatch(`/admin/users/${u.id}/role`, { role })
      setUsers((list) => list.map((x) => (x.id === u.id ? { ...x, role } : x)))
      setNotice({ ok: true, text: `${u.email} is now ${role === 'admin' ? 'an administrator' : 'a standard user'}.` })
    } catch (err: unknown) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'The role could not be changed.' })
    } finally {
      setBusyId(null)
    }
  }

  const changePlan = async (u: AdminUser, plan: string) => {
    if (!u.workspace) return
    setBusyId(u.id)
    setNotice(null)
    try {
      await apiPatch(`/admin/workspaces/${u.workspace.id}/plan`, { plan })
      setUsers((list) => list.map((x) => (x.workspace?.id === u.workspace!.id ? { ...x, workspace: { ...x.workspace!, plan } } : x)))
      setNotice({ ok: true, text: `${u.workspace.name} is now on ${PLAN_LABEL[plan] ?? plan}.` })
    } catch (err: unknown) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'The plan could not be changed.' })
    } finally {
      setBusyId(null)
    }
  }

  const q = search.trim().toLowerCase()
  const has = (...parts: Array<string | null | undefined>) => !q || parts.some((p) => (p || '').toLowerCase().includes(q))

  const visibleUsers = useMemo(
    () => users
      .filter((u) => roleFilter === 'all' || (u.role || 'user') === roleFilter)
      .filter((u) => has(u.email, u.fullName, u.workspace?.name))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [users, roleFilter, q]
  )
  const visibleLeads = useMemo(
    () => (leads.rows || []).filter((l) => has(l.name, l.city, l.workspaceName, l.email, l.phone, l.website))
      .filter((l) => statusFilter === 'all' || (statusFilter === 'saved' ? l.saved : statusFilter === 'no-website' ? !l.website : statusFilter === 'has-email' ? !!l.email : true)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [leads.rows, q, statusFilter]
  )
  const visibleMessages = useMemo(
    () => (messages.rows || []).filter((m) => (statusFilter === 'all' || m.status === statusFilter) && has(m.business, m.subject, m.to, m.workspaceName)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [messages.rows, q, statusFilter]
  )
  const visibleProposals = useMemo(
    () => (proposals.rows || []).filter((p) => (statusFilter === 'all' || p.status === statusFilter) && has(p.business, p.title, p.workspaceName)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [proposals.rows, q, statusFilter]
  )

  const stats = overview?.stats
  const tabs: Array<[Tab, string, number | undefined]> = [
    ['overview', 'Overview', undefined],
    ['users', 'Users', stats?.totalUsers ?? users.length],
    ['businesses', 'Businesses', stats?.totalLeads],
    ['emails', 'Emails', messages.rows?.length],
    ['proposals', 'Proposals', stats?.totalProposals],
  ]

  const listState = (rows: unknown[] | null, error: string | null) =>
    rows === null ? (
      <div className="space-y-2">{[...Array(6)].map((_, i) => <Skeleton key={i} className="h-14 w-full rounded-lg" />)}</div>
    ) : error ? (
      <div role="alert" className="rounded-lg bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</div>
    ) : null

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5 w-full max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-violet-700 dark:text-violet-300">Administrator</p>
          <h2 className="text-xl sm:text-2xl font-semibold text-(--text-primary)">Admin panel</h2>
          <p className="text-sm text-(--text-secondary) mt-0.5 truncate">
            Every account, business, email and proposal on ClientPilot. Signed in as {currentEmail || 'admin'}.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={refresh} disabled={loading} className="shrink-0">
          {loading ? 'Loading…' : 'Refresh'}
        </Button>
      </div>

      {/* Tabs */}
      <div role="tablist" className="flex gap-1 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 border-b border-(--border-subtle) [scrollbar-width:none]">
        {tabs.map(([id, label, count]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => switchTab(id)}
            className={cn(
              'shrink-0 h-10 px-3 -mb-px border-b-2 text-sm font-medium transition-colors cursor-pointer',
              tab === id ? 'border-(--primary) text-(--text-primary)' : 'border-transparent text-(--text-secondary) hover:text-(--text-primary)'
            )}
          >
            {label}
            {count !== undefined && <span className="ml-1.5 text-xs tabular-nums text-(--text-muted)">{count}</span>}
          </button>
        ))}
      </div>

      {loadError && (
        <div role="alert" className="rounded-lg bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {loadError}
        </div>
      )}
      {notice && (
        <div role="status" className={cn('flex items-start justify-between gap-3 rounded-md px-3 py-2 text-sm', notice.ok ? 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)' : 'bg-red-500/10 text-red-700 dark:text-red-300')}>
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} className="text-xs font-medium cursor-pointer shrink-0">Dismiss</button>
        </div>
      )}

      {/* Search + filters (lists only) */}
      {tab !== 'overview' && (
        <div className="space-y-3">
          <Input
            placeholder={tab === 'users' ? 'Search name, email or workspace' : tab === 'businesses' ? 'Search business, city, contact or workspace' : 'Search business, subject or workspace'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-11 sm:h-10 text-sm sm:max-w-sm"
          />
          <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-1 [scrollbar-width:none]">
            {tab === 'users' && (['all', 'admin', 'user'] as const).map((r) => (
              <button key={r} onClick={() => setRoleFilter(r)} className={chip(roleFilter === r)}>
                {r === 'all' ? 'Everyone' : r === 'admin' ? 'Administrators' : 'Users'}
              </button>
            ))}
            {tab === 'businesses' && ([['all', 'All'], ['saved', 'Saved'], ['has-email', 'Has email'], ['no-website', 'No website']] as const).map(([v, l]) => (
              <button key={v} onClick={() => setStatusFilter(v)} className={chip(statusFilter === v)}>{l}</button>
            ))}
            {tab === 'emails' && ['all', 'draft', 'sent', 'failed'].map((v) => (
              <button key={v} onClick={() => setStatusFilter(v)} className={chip(statusFilter === v)}>{v === 'all' ? 'All' : v[0].toUpperCase() + v.slice(1)}</button>
            ))}
            {tab === 'proposals' && ['all', 'draft', 'submitted', 'replied', 'accepted', 'rejected'].map((v) => (
              <button key={v} onClick={() => setStatusFilter(v)} className={chip(statusFilter === v)}>
                {({ all: 'All', draft: 'Draft', submitted: 'Sent', replied: 'Replied', accepted: 'Won', rejected: 'Lost' } as Record<string, string>)[v]}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── Overview ── */}
      {tab === 'overview' && (
        loading && !overview ? (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-20 rounded-lg" />)}</div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <Stat label="Accounts" value={stats?.totalUsers ?? '—'} />
              <Stat label="Workspaces" value={stats?.totalWorkspaces ?? '—'} />
              <Stat label="Active this week" value={stats?.activeWorkspaces7d ?? '—'} hint="found businesses in 7 days" />
              <Stat label="Businesses" value={stats?.totalLeads ?? '—'} />
              <Stat label="Proposals" value={stats?.totalProposals ?? '—'} />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <section className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4">
                <h3 className="text-sm font-semibold text-(--text-primary)">Plans</h3>
                <div className="mt-3 space-y-2">
                  {PLANS.map((p) => {
                    const n = overview?.planDistribution?.[p] ?? 0
                    const total = Math.max(1, stats?.totalWorkspaces ?? 1)
                    return (
                      <div key={p} className="flex items-center gap-3">
                        <span className="w-24 text-xs text-(--text-secondary)">{PLAN_LABEL[p]}</span>
                        <div className="flex-1 h-2 rounded-full bg-(--surface-raised) overflow-hidden">
                          <div className="h-full rounded-full bg-(--primary)" style={{ width: `${(n / total) * 100}%` }} />
                        </div>
                        <span className="w-8 text-right text-xs tabular-nums text-(--text-primary)">{n}</span>
                      </div>
                    )
                  })}
                </div>
              </section>

              <section className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4">
                <h3 className="text-sm font-semibold text-(--text-primary)">System</h3>
                <dl className="mt-3 divide-y divide-(--border-subtle) text-sm">
                  {([
                    ['Database', system ? (system.database === 'connected' ? 'Connected' : 'Unreachable') : '—', system?.database === 'connected'],
                    ['AI writing', system ? (system.aiConfigured ? 'Configured' : 'No API key') : '—', !!system?.aiConfigured],
                    ['Email sending', system ? (system.emailConfigured ? 'Ready' : 'Not set up') : '—', !!system?.emailConfigured],
                    ['Environment', system?.environment ?? '—', true],
                  ] as const).map(([label, value, ok]) => (
                    <div key={label} className="flex items-center justify-between py-2">
                      <dt className="text-(--text-secondary)">{label}</dt>
                      <dd className="flex items-center gap-2 text-(--text-primary)">
                        <span className={cn('h-2 w-2 rounded-full', ok ? 'bg-(--primary)' : 'bg-amber-500')} />
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            </div>

            <section className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-(--text-primary)">Newest accounts</h3>
                <button onClick={() => switchTab('users')} className="text-xs font-medium text-(--primary-deep) dark:text-(--primary) cursor-pointer">See all</button>
              </div>
              <ul className="mt-2 divide-y divide-(--border-subtle)">
                {[...users].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 6).map((u) => (
                  <li key={u.id} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm text-(--text-primary) truncate">{u.fullName}</p>
                      <p className="text-xs text-(--text-muted) truncate">{u.email}</p>
                    </div>
                    <span className="text-xs text-(--text-muted) tabular-nums shrink-0">{formatDate(u.createdAt)}</span>
                  </li>
                ))}
                {users.length === 0 && <li className="py-3 text-sm text-(--text-muted)">No accounts yet.</li>}
              </ul>
            </section>
          </div>
        )
      )}

      {/* ── Users ── */}
      {tab === 'users' && (
        loading && users.length === 0 ? listState(null, null) : visibleUsers.length === 0 ? <Empty text="No accounts match." /> : (
          <ul className="space-y-2">
            {visibleUsers.map((u) => {
              const isMe = !!currentEmail && u.email === currentEmail
              const open = openUser === u.id
              const ws = u.workspace
              return (
                <li key={u.id} className="rounded-lg border border-(--border-subtle) bg-(--surface)">
                  <div className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
                    <button onClick={() => setOpenUser(open ? null : u.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer" aria-expanded={open}>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-(--primary-soft) text-sm font-semibold text-(--primary-deep) dark:text-(--primary)">
                        {(u.fullName || u.email || '?').charAt(0).toUpperCase()}
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-(--text-primary) truncate">{u.fullName}</span>
                          {u.role === 'admin' && <Pill value="admin" />}
                          {isMe && <span className="text-[11px] text-(--text-muted)">you</span>}
                        </span>
                        <span className="block text-xs text-(--text-muted) truncate">{u.email}</span>
                      </span>
                    </button>
                    <div className="flex items-center gap-2 text-xs text-(--text-secondary)">
                      <span className="hidden md:inline tabular-nums">{ws?.totalLeads ?? 0} businesses · {ws?.totalOutreachSent ?? 0} sent</span>
                      {ws && (
                        <select
                          aria-label={`Plan for ${ws.name}`}
                          value={ws.plan || 'free'}
                          disabled={busyId === u.id}
                          onChange={(e) => changePlan(u, e.target.value)}
                          className="h-8 rounded-md border border-(--border-subtle) bg-(--surface) px-2 text-xs text-(--text-primary) cursor-pointer"
                        >
                          {PLANS.map((p) => <option key={p} value={p}>{PLAN_LABEL[p]}</option>)}
                        </select>
                      )}
                      {!isMe && (
                        <Button size="sm" variant="outline" disabled={busyId === u.id} onClick={() => changeRole(u, u.role === 'admin' ? 'user' : 'admin')} className="h-8 text-xs">
                          {u.role === 'admin' ? 'Remove admin' : 'Make admin'}
                        </Button>
                      )}
                    </div>
                  </div>
                  {open && (
                    <div className="border-t border-(--border-subtle) px-4 py-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div><p className="text-(--text-muted)">Workspace</p><p className="text-(--text-primary)">{ws?.name ?? '—'}</p></div>
                      <div><p className="text-(--text-muted)">Joined</p><p className="text-(--text-primary)">{formatDate(u.createdAt)}</p></div>
                      <div><p className="text-(--text-muted)">Last sign-in</p><p className="text-(--text-primary)">{u.lastSignInAt ? formatDate(u.lastSignInAt) : 'Never (Supabase)'}</p></div>
                      <div><p className="text-(--text-muted)">Pipeline</p><p className="text-(--text-primary) tabular-nums">
                        {ws ? `${ws.leadsByStage.discovery} · ${ws.leadsByStage.qualified} · ${ws.leadsByStage.contacted} · ${ws.leadsByStage.client} won` : '—'}
                      </p></div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )
      )}

      {/* ── Businesses ── */}
      {tab === 'businesses' && (listState(leads.rows, leads.error) ?? (visibleLeads.length === 0 ? <Empty text="No businesses match." /> : (
        <div className="overflow-hidden rounded-lg border border-(--border-subtle) bg-(--surface)">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-(--border-subtle) bg-(--surface-raised) text-left text-xs text-(--text-muted)">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Business</th>
                  <th className="px-4 py-2.5 font-medium">Contact</th>
                  <th className="px-4 py-2.5 font-medium">Score</th>
                  <th className="px-4 py-2.5 font-medium">Workspace</th>
                  <th className="px-4 py-2.5 font-medium">Found</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--border-subtle)">
                {visibleLeads.map((l) => (
                  <tr key={l.id} className="align-top hover:bg-(--surface-raised)">
                    <td className="px-4 py-3 min-w-56">
                      <p className="font-medium text-(--text-primary)">{l.name}</p>
                      <p className="text-xs text-(--text-muted)">{[getCategoryLabel(l.category), l.city].filter(Boolean).join(' · ')}</p>
                      {l.saved && <span className="mt-1 inline-block text-[11px] text-(--primary-deep) dark:text-(--primary)">Saved</span>}
                    </td>
                    <td className="px-4 py-3 text-xs space-y-0.5 min-w-56">
                      {l.phone && <p className="text-(--text-secondary)">{l.phone}</p>}
                      {l.email && <p className="text-(--text-secondary) break-all">{l.email}</p>}
                      {l.website ? (
                        <a href={l.website} target="_blank" rel="noopener noreferrer" className="block text-(--primary-deep) dark:text-(--primary) hover:underline break-all">
                          {l.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}
                        </a>
                      ) : <p className="text-amber-700 dark:text-amber-300">No website</p>}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-(--text-primary)">{l.score || '—'}</td>
                    <td className="px-4 py-3 text-xs text-(--text-secondary)">{l.workspaceName}</td>
                    <td className="px-4 py-3 text-xs text-(--text-muted) whitespace-nowrap">{formatDate(l.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-(--border-subtle) px-4 py-2 text-xs text-(--text-muted)">Showing {visibleLeads.length} of {leads.rows?.length ?? 0} (newest 1000)</p>
        </div>
      )))}

      {/* ── Emails ── */}
      {tab === 'emails' && (listState(messages.rows, messages.error) ?? (visibleMessages.length === 0 ? <Empty text="No emails match." /> : (
        <ul className="space-y-2">
          {visibleMessages.map((m) => (
            <li key={m.id} className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-(--text-primary) truncate">{m.business}</p>
                  <p className="text-xs text-(--text-muted) truncate">{m.workspaceName}{m.to ? ` · to ${m.to}` : ''}</p>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <Pill value={m.status} />
                  <span className="text-[11px] text-(--text-muted) tabular-nums">{formatDate(m.sentAt || m.createdAt)}</span>
                </div>
              </div>
              <p className="mt-2 text-sm font-medium text-(--text-primary) line-clamp-1">{m.subject}</p>
              <p className="mt-0.5 text-xs text-(--text-secondary) line-clamp-2">{m.body}</p>
            </li>
          ))}
        </ul>
      )))}

      {/* ── Proposals ── */}
      {tab === 'proposals' && (listState(proposals.rows, proposals.error) ?? (visibleProposals.length === 0 ? <Empty text="No proposals match." /> : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {visibleProposals.map((p) => (
            <li key={p.id} className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-(--text-primary) truncate">{p.business}</p>
                  <p className="text-xs text-(--text-muted) truncate">{[p.city, p.workspaceName].filter(Boolean).join(' · ')}</p>
                </div>
                <Pill value={p.status} />
              </div>
              <p className="mt-2 text-sm text-(--text-primary) line-clamp-1">{p.title}</p>
              <p className="mt-0.5 text-xs text-(--text-secondary) line-clamp-2">{p.content.replace(/[#*`>-]/g, ' ').replace(/\s+/g, ' ').trim()}</p>
              <p className="mt-2 text-[11px] text-(--text-muted) tabular-nums">Updated {formatDate(p.updatedAt || p.createdAt)}</p>
            </li>
          ))}
        </ul>
      )))}
    </div>
  )
}
