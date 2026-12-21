import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button, Input, Skeleton } from '@/components/ui'
import { apiGet, apiPatch } from '@/api/client'
import { useAppStore } from '@/store/useAppStore'
import { cn, formatDate } from '@/lib/utils'
import { AdminOverview } from '@/components/admin/AdminOverview'
import { AdminUsage, type UsageData, type UsageFilter } from '@/components/admin/AdminUsage'
import { AdminBilling } from '@/components/admin/AdminBilling'
import { AdminAudit } from '@/components/admin/AdminAudit'
import { AdminAnnouncements } from '@/components/admin/AdminAnnouncements'
import { apiFetch } from '@/api/client'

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
  banned?: boolean
  banReason?: string | null
  workspace: {
    id: string
    name: string
    plan?: string
    expiresAt?: string | null
    isOwner?: boolean
    totalLeads: number
    totalOutreachSent: number
    leadsByStage: { discovery: number; qualified: number; contacted: number; client: number }
  } | null
}
type Tab = 'overview' | 'users' | 'usage' | 'billing' | 'audit' | 'announcements'
const TITLES: Record<Tab, [string, string]> = {
  overview: ['Platform overview', 'Accounts, plans and activity across every workspace.'],
  users: ['Users & plans', 'Every account: change a plan or administrator rights.'],
  usage: ['Plan usage', 'How much of its plan each workspace uses this month, and who is near a limit.'],
  billing: ['Billing', 'Renewal requests, paid workspaces and their end dates, payments and payment details.'],
  audit: ['Audit log', 'Every change an administrator made, and who made it.'],
  announcements: ['Announcements', 'Messages shown at the top of every user’s app.'],
}
const PLANS = ['free', 'starter', 'agency', 'pro', 'enterprise'] as const
const PLAN_LABEL: Record<string, string> = { free: 'Freelancer', starter: 'Freelancer Pro', agency: 'Agency', pro: 'Agency Pro', enterprise: 'Enterprise' }

const CHIP = 'shrink-0 whitespace-nowrap h-9 sm:h-8 px-3 rounded-full text-xs font-medium border transition-colors cursor-pointer'
const chip = (on: boolean) => cn(CHIP, on
  ? 'bg-(--text-primary) text-(--surface) border-(--text-primary)'
  : 'bg-(--surface) text-(--text-secondary) border-(--border-subtle) hover:border-(--border) hover:text-(--text-primary)')

const PILL: Record<string, string> = {
  sent: 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)',
  accepted: 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)',
  failed: 'bg-red-500/10 text-red-700 dark:text-red-300',
  suspended: 'bg-red-500/10 text-red-700 dark:text-red-300',
  rejected: 'bg-red-500/10 text-red-700 dark:text-red-300',
  submitted: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  reviewed: 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
  replied: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  admin: 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)',
}
function Pill({ value }: { value: string }) {
  return (
    <span className={cn('inline-flex h-6 items-center px-2 rounded-full text-[11px] font-medium capitalize', PILL[value] ?? 'bg-(--surface-raised) text-(--text-secondary)')}>
      {value}
    </span>
  )
}

function Empty({ text }: { text: string }) {
  return <div className="rounded-lg border border-dashed border-(--border) p-10 text-center text-sm text-(--text-secondary)">{text}</div>
}

// ── Page ─────────────────────────────────────────────────────
export function AdminDashboardPage() {
  const currentEmail = useAppStore((s) => s.userEmail)
  const { section } = useParams()
  const navigate = useNavigate()
  const tab: Tab = (['users', 'usage', 'billing', 'audit', 'announcements'] as const).find((t) => t === section) ?? 'overview'
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)

  const [overview, setOverview] = useState<Overview | null>(null)
  const [system, setSystem] = useState<SystemHealth | null>(null)
  const [users, setUsers] = useState<AdminUser[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [openUser, setOpenUser] = useState<string | null>(null)
  const [roleFilter, setRoleFilter] = useState<'all' | 'admin' | 'user' | 'suspended'>('all')
  const [usageFilter, setUsageFilter] = useState<UsageFilter>('all')
  const [usage, setUsage] = useState<UsageData | null>(null)

  const loadCore = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [ov, sys, us, use] = await Promise.all([
        apiGet<Overview>('/admin/overview'),
        apiGet<SystemHealth>('/admin/system').catch(() => null),
        apiGet<AdminUser[]>('/admin/users'),
        apiGet<UsageData>('/admin/usage').catch(() => null),
      ])
      setOverview(ov)
      setSystem(sys)
      setUsage(use)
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

  const refresh = () => { void loadCore() }

  // Each section has its own address (/admin/users …); filters reset on the way.
  useEffect(() => {
    setSearch('')
    setUsageFilter('all')
  }, [tab])
  const switchTab = (next: Tab) => navigate(next === 'overview' ? '/admin' : `/admin/${next}`)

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

  const toggleBan = async (u: AdminUser) => {
    let reason = ''
    if (!u.banned) {
      const r = prompt(`Suspend ${u.email}? They are signed out at once and cannot sign in until you lift it.\n\nReason (shown to them):`, '')
      if (r === null) return
      reason = r.trim()
    } else if (!confirm(`Lift the suspension on ${u.email}?`)) return
    setBusyId(u.id)
    setNotice(null)
    try {
      await apiFetch(`/admin/users/${u.id}/${u.banned ? 'unban' : 'ban'}`, { method: 'POST', body: JSON.stringify({ reason }) })
      setUsers((list) => list.map((x) => (x.id === u.id ? { ...x, banned: !u.banned, banReason: u.banned ? null : reason || null } : x)))
      setNotice({ ok: true, text: u.banned ? `${u.email} can sign in again.` : `${u.email} is suspended.` })
    } catch (err: unknown) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'That did not work.' })
    } finally {
      setBusyId(null)
    }
  }

  const deleteUser = async (u: AdminUser) => {
    const owns = u.workspace?.isOwner
    const typed = prompt(
      `Delete ${u.email} permanently?${owns ? `\n\nThis also deletes their workspace “${u.workspace!.name}” with all its businesses, emails and proposals.` : ''}\n\nThis cannot be undone. Type the email to confirm:`,
      '',
    )
    if (typed === null) return
    if (typed.trim().toLowerCase() !== (u.email || '').toLowerCase()) { setNotice({ ok: false, text: 'The email did not match, so nothing was deleted.' }); return }
    setBusyId(u.id)
    setNotice(null)
    try {
      await apiFetch(`/admin/users/${u.id}`, { method: 'DELETE', body: JSON.stringify({ confirmEmail: typed.trim() }) })
      setUsers((list) => list.filter((x) => x.id !== u.id))
      setNotice({ ok: true, text: `${u.email} was deleted.` })
      void loadCore()
    } catch (err: unknown) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'The account could not be deleted.' })
    } finally {
      setBusyId(null)
    }
  }

  const changeWorkspacePlan = async (busyKey: string, workspaceId: string, name: string, plan: string) => {
    setBusyId(busyKey)
    setNotice(null)
    try {
      await apiPatch(`/admin/workspaces/${workspaceId}/plan`, { plan })
      setUsers((list) => list.map((x) => (x.workspace?.id === workspaceId ? { ...x, workspace: { ...x.workspace!, plan } } : x)))
      // Limits follow the plan, so read usage again.
      void apiGet<UsageData>('/admin/usage').then(setUsage).catch(() => {})
      setNotice({ ok: true, text: `${name} is now on ${PLAN_LABEL[plan] ?? plan}.` })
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
      .filter((u) => roleFilter === 'all' || (roleFilter === 'suspended' ? !!u.banned : (u.role || 'user') === roleFilter))
      .filter((u) => has(u.email, u.fullName, u.workspace?.name))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [users, roleFilter, q]
  )
  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5 w-full max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold text-(--text-primary)">{TITLES[tab][0]}</h1>
          <p className="text-sm text-(--text-secondary) mt-0.5 truncate">
            {TITLES[tab][1]}{tab === 'overview' && ` Signed in as ${currentEmail || 'admin'}.`}
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={refresh} disabled={loading} className="shrink-0">
          {loading ? 'Loading…' : 'Refresh'}
        </Button>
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
      {tab !== 'overview' && tab !== 'announcements' && (
        <div className="space-y-3">
          <Input
            placeholder={tab === 'users' ? 'Search name, email or workspace' : tab === 'audit' ? 'Search action, account or admin' : tab === 'billing' ? 'Search workspace, email or reference' : 'Search workspace, owner or plan'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-11 sm:h-10 text-sm sm:max-w-sm"
          />
          <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-1 [scrollbar-width:none]">
            {tab === 'users' && (['all', 'admin', 'user', 'suspended'] as const).map((r) => (
              <button key={r} onClick={() => setRoleFilter(r)} className={chip(roleFilter === r)}>
                {r === 'all' ? 'Everyone' : r === 'admin' ? 'Administrators' : r === 'user' ? 'Users' : `Suspended (${users.filter((x) => x.banned).length})`}
              </button>
            ))}
            {tab === 'usage' && ([['all', 'All workspaces'], ['attention', 'Near a limit'], ['over', 'Over a limit'], ['idle', 'Idle 14+ days']] as const).map(([v, l]) => (
              <button key={v} onClick={() => setUsageFilter(v)} className={chip(usageFilter === v)}>{l}</button>
            ))}
          </div>
        </div>
      )}

      {/* ── Overview ── */}
      {tab === 'overview' && (
        loading && !overview ? (
          <div className="space-y-4">
            <Skeleton className="h-36 w-full rounded-lg" />
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[...Array(4)].map((_, i) => <Skeleton key={i} className="h-24 rounded-lg" />)}</div>
            <div className="grid gap-4 lg:grid-cols-5"><Skeleton className="h-60 rounded-lg lg:col-span-3" /><Skeleton className="h-60 rounded-lg lg:col-span-2" /></div>
          </div>
        ) : (
          <AdminOverview overview={overview} system={system} users={users} usage={usage} onOpenUsers={() => switchTab('users')} onOpenUsage={() => switchTab('usage')} />
        )
      )}

      {/* ── Users ── */}
      {tab === 'users' && (
        loading && users.length === 0 ? <div className="space-y-2">{[...Array(6)].map((_, i) => <Skeleton key={i} className="h-14 w-full rounded-lg" />)}</div> : visibleUsers.length === 0 ? <Empty text="No accounts match." /> : (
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
                          {u.banned && <Pill value="suspended" />}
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
                          onChange={(e) => ws && changeWorkspacePlan(u.id, ws.id, ws.name, e.target.value)}
                          className="h-8 rounded-md border border-(--border-subtle) bg-(--surface) px-2 text-xs text-(--text-primary) cursor-pointer"
                        >
                          {PLANS.map((p) => <option key={p} value={p}>{PLAN_LABEL[p]}</option>)}
                        </select>
                      )}
                      {!isMe && !u.banned && (
                        <Button size="sm" variant="outline" disabled={busyId === u.id} onClick={() => changeRole(u, u.role === 'admin' ? 'user' : 'admin')} className="h-8 text-xs">
                          {u.role === 'admin' ? 'Remove admin' : 'Make admin'}
                        </Button>
                      )}
                      {!isMe && u.role !== 'admin' && (
                        <Button size="sm" variant="outline" disabled={busyId === u.id} onClick={() => toggleBan(u)} className={cn('h-8 text-xs', !u.banned && 'text-amber-700 dark:text-amber-300')}>
                          {u.banned ? 'Lift suspension' : 'Suspend'}
                        </Button>
                      )}
                      {!isMe && u.role !== 'admin' && (
                        <Button size="sm" variant="outline" disabled={busyId === u.id} onClick={() => deleteUser(u)} className="h-8 text-xs text-red-700 dark:text-red-300">
                          Delete
                        </Button>
                      )}
                    </div>
                  </div>
                  {open && (
                    <div className="border-t border-(--border-subtle) px-4 py-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div><p className="text-(--text-muted)">Workspace</p><p className="text-(--text-primary)">{ws?.name ?? '—'}</p></div>
                      <div><p className="text-(--text-muted)">Plan ends</p><p className="text-(--text-primary)">{ws?.plan && ws.plan !== 'free' ? (ws.expiresAt ? formatDate(ws.expiresAt) : 'No end date') : '—'}</p></div>
                      {u.banned && <div className="col-span-2"><p className="text-(--text-muted)">Suspended</p><p className="text-(--text-primary)">{u.banReason || 'No reason given'}</p></div>}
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

      {/* ── Plan usage ── */}
      {tab === 'usage' && (
        loading && !usage ? (
          <div className="space-y-2">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-lg" />)}</div>
        ) : !usage ? (
          <Empty text="Plan usage could not be loaded. Press Refresh to try again." />
        ) : (
          <AdminUsage data={usage} search={search} filter={usageFilter} busyId={busyId} onChangePlan={(id, name, plan) => changeWorkspacePlan(id, id, name, plan)} />
        )
      )}
      {tab === 'billing' && (
        <AdminBilling
          search={search}
          workspaces={[...new Map(users.filter((u) => u.workspace).map((u) => [u.workspace!.id, { id: u.workspace!.id, name: u.workspace!.name }])).values()]}
          onNotice={setNotice}
        />
      )}
      {tab === 'audit' && <AdminAudit search={search} />}
      {tab === 'announcements' && <AdminAnnouncements onNotice={setNotice} />}
    </div>
  )
}
