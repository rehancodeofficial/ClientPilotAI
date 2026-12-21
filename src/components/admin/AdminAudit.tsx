/** Every administrator action, newest first (GET /api/admin/audit). */
import { useEffect, useState } from 'react'
import { Skeleton } from '@/components/ui'
import { apiGet } from '@/api/client'
import { cn } from '@/lib/utils'

interface Entry { id: string; adminEmail: string | null; action: string; targetType: string | null; targetId: string | null; targetLabel: string | null; details: Record<string, unknown>; createdAt: string }

const PLAN_LABEL: Record<string, string> = { free: 'Freelancer', starter: 'Freelancer Pro', agency: 'Agency', pro: 'Agency Pro', enterprise: 'Enterprise' }
const ACTIONS: Record<string, [string, string]> = {
  'user.make_admin': ['Made administrator', 'bg-violet-500/10 text-violet-700 dark:text-violet-300'],
  'user.remove_admin': ['Removed administrator', 'bg-(--surface-raised) text-(--text-secondary)'],
  'user.suspend': ['Suspended account', 'bg-red-500/10 text-red-700 dark:text-red-300'],
  'user.unsuspend': ['Lifted suspension', 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)'],
  'user.delete': ['Deleted account', 'bg-red-500/10 text-red-700 dark:text-red-300'],
  'workspace.change_plan': ['Changed plan', 'bg-sky-500/10 text-sky-700 dark:text-sky-300'],
  'workspace.set_end_date': ['Set end date', 'bg-sky-500/10 text-sky-700 dark:text-sky-300'],
  'billing.approve': ['Approved payment', 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)'],
  'billing.reject': ['Rejected payment', 'bg-amber-500/10 text-amber-700 dark:text-amber-300'],
  'billing.record_payment': ['Recorded payment', 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)'],
  'billing.update_instructions': ['Updated payment details', 'bg-(--surface-raised) text-(--text-secondary)'],
  'announcement.create': ['Posted announcement', 'bg-sky-500/10 text-sky-700 dark:text-sky-300'],
  'announcement.show': ['Showed announcement', 'bg-(--surface-raised) text-(--text-secondary)'],
  'announcement.hide': ['Hid announcement', 'bg-(--surface-raised) text-(--text-secondary)'],
  'announcement.delete': ['Deleted announcement', 'bg-(--surface-raised) text-(--text-secondary)'],
}

function describe(e: Entry): string {
  const d = e.details as Record<string, any>
  switch (e.action) {
    case 'workspace.change_plan': return `${PLAN_LABEL[d.from] ?? d.from ?? '—'} → ${PLAN_LABEL[d.to] ?? d.to}`
    case 'workspace.set_end_date': return d.expiresAt ? `Ends ${new Date(d.expiresAt).toLocaleDateString()}` : 'No end date'
    case 'billing.approve': case 'billing.record_payment': return `${PLAN_LABEL[d.plan] ?? d.plan} ${d.period} · $${d.amount} · until ${d.until ? new Date(d.until).toLocaleDateString() : '—'}`
    case 'billing.reject': return d.note ? `“${d.note}”` : ''
    case 'user.suspend': return d.reason ? `Reason: ${d.reason}` : ''
    case 'user.delete': return Array.isArray(d.workspaces) && d.workspaces.length ? `With workspace ${d.workspaces.join(', ')}` : ''
    case 'billing.update_instructions': return Array.isArray(d.methods) ? d.methods.join(', ') : ''
    default: return ''
  }
}

export function AdminAudit({ search }: { search: string }) {
  const [rows, setRows] = useState<Entry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { apiGet<Entry[]>('/admin/audit').then(setRows).catch((err) => setError(err instanceof Error ? err.message : 'Could not load.')) }, [])

  if (error) return <div role="alert" className="rounded-lg bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</div>
  if (!rows) return <div className="space-y-2">{[...Array(6)].map((_, i) => <Skeleton key={i} className="h-12 w-full rounded-lg" />)}</div>
  const q = search.trim().toLowerCase()
  const list = rows.filter((e) => !q || [e.adminEmail, e.targetLabel, ACTIONS[e.action]?.[0], e.action, describe(e)].some((x) => (x || '').toLowerCase().includes(q)))
  if (list.length === 0) return <div className="rounded-lg border border-dashed border-(--border) p-10 text-center text-sm text-(--text-secondary)">{rows.length ? 'Nothing matches.' : 'No administrator actions recorded yet.'}</div>

  return (
    <ol className="rounded-lg border border-(--border-subtle) bg-(--surface) divide-y divide-(--border-subtle)">
      {list.map((e) => {
        const [label, tone] = ACTIONS[e.action] ?? [e.action, 'bg-(--surface-raised) text-(--text-secondary)']
        const extra = describe(e)
        return (
          <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
            <span className={cn('inline-flex h-6 items-center rounded-full px-2 text-[11px] font-medium', tone)}>{label}</span>
            <span className="text-sm text-(--text-primary)">{e.targetLabel ?? '—'}</span>
            {extra && <span className="text-xs text-(--text-secondary)">{extra}</span>}
            <span className="ml-auto text-xs text-(--text-muted) tabular-nums">{e.adminEmail ?? 'admin'} · {new Date(e.createdAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
          </li>
        )
      })}
    </ol>
  )
}
