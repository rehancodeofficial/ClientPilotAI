/** Messages shown as a strip at the top of every user's app. */
import { useCallback, useEffect, useState } from 'react'
import { Button, Input, Skeleton, Textarea } from '@/components/ui'
import { apiFetch, apiGet } from '@/api/client'
import { cn, formatDate } from '@/lib/utils'

interface Item { id: string; title: string; body: string; level: 'info' | 'success' | 'warning'; audience: 'all' | 'free' | 'paid'; active: boolean; startsAt: string; endsAt: string | null; createdAt: string }

const LEVEL = { info: 'bg-sky-500/10 text-sky-900 dark:text-sky-100', success: 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)', warning: 'bg-amber-500/10 text-amber-900 dark:text-amber-100' }
const AUDIENCE = { all: 'Everyone', free: 'Free plan', paid: 'Paid plans' }
const sel = 'mt-1 h-10 w-full rounded-md border border-(--border) bg-(--surface) px-3 text-sm text-(--text-primary)'

export function AdminAnnouncements({ onNotice }: { onNotice: (n: { ok: boolean; text: string }) => void }) {
  const [rows, setRows] = useState<Item[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ title: '', body: '', level: 'info', audience: 'all', endsAt: '' })

  const load = useCallback(() => apiGet<Item[]>('/admin/announcements').then(setRows).catch((err) => setError(err instanceof Error ? err.message : 'Could not load.')), [])
  useEffect(() => { void load() }, [load])

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    try { await fn(); onNotice({ ok: true, text: ok }); await load() }
    catch (err) { onNotice({ ok: false, text: err instanceof Error ? err.message : 'That did not work.' }) }
    finally { setBusy(false) }
  }

  if (error) return <div role="alert" className="rounded-lg bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</div>

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <section className="lg:col-span-2 rounded-lg border border-(--border-subtle) bg-(--surface) p-4 sm:p-5">
        <h3 className="text-sm font-semibold text-(--text-primary)">New announcement</h3>
        <p className="text-xs text-(--text-muted) mt-0.5">Shows at the top of the app until it ends, is hidden, or the user dismisses it.</p>
        <form className="mt-4 space-y-3" onSubmit={(e) => {
          e.preventDefault()
          void run(() => apiFetch('/admin/announcements', { method: 'POST', body: JSON.stringify({ ...form, endsAt: form.endsAt ? new Date(`${form.endsAt}T23:59:59`).toISOString() : null }) }), 'Announcement posted.')
            .then(() => setForm({ title: '', body: '', level: 'info', audience: 'all', endsAt: '' }))
        }}>
          <label className="block text-xs text-(--text-secondary)">Title
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required minLength={3} maxLength={120} className="mt-1" placeholder="Scheduled maintenance on Sunday" />
          </label>
          <label className="block text-xs text-(--text-secondary)">Message (optional)
            <Textarea rows={3} maxLength={1000} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} className="mt-1" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs text-(--text-secondary)">Style
              <select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })} className={sel}><option value="info">Information</option><option value="success">Good news</option><option value="warning">Warning</option></select>
            </label>
            <label className="text-xs text-(--text-secondary)">Who sees it
              <select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })} className={sel}><option value="all">Everyone</option><option value="free">Free plan</option><option value="paid">Paid plans</option></select>
            </label>
          </div>
          <label className="block text-xs text-(--text-secondary)">Ends on (optional)
            <Input type="date" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} className="mt-1" />
          </label>
          {form.title.trim().length >= 3 && (
            <div className={cn('rounded-md px-3 py-2 text-sm', LEVEL[form.level as Item['level']])}><strong>{form.title}</strong>{form.body && <span className="opacity-90"> {form.body}</span>}</div>
          )}
          <Button type="submit" disabled={busy}>Post announcement</Button>
        </form>
      </section>

      <section className="lg:col-span-3 rounded-lg border border-(--border-subtle) bg-(--surface) p-4 sm:p-5">
        <h3 className="text-sm font-semibold text-(--text-primary)">Announcements</h3>
        {!rows ? <div className="mt-4 space-y-2">{[...Array(3)].map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-md" />)}</div> : rows.length === 0 ? (
          <p className="mt-4 text-sm text-(--text-muted)">None yet.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {rows.map((a) => {
              const over = !!a.endsAt && Date.parse(a.endsAt) < Date.now()
              return (
                <li key={a.id} className={cn('rounded-md border border-(--border-subtle) p-3', (!a.active || over) && 'opacity-60')}>
                  <div className={cn('rounded px-2 py-1.5 text-sm', LEVEL[a.level])}><strong>{a.title}</strong>{a.body && <span className="opacity-90"> {a.body}</span>}</div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-(--text-muted)">
                    <span>{AUDIENCE[a.audience]}</span><span>·</span>
                    <span>{over ? `Ended ${formatDate(a.endsAt!)}` : a.active ? (a.endsAt ? `Until ${formatDate(a.endsAt)}` : 'Showing') : 'Hidden'}</span>
                    <span className="ml-auto flex gap-2">
                      <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy} onClick={() => run(() => apiFetch(`/admin/announcements/${a.id}`, { method: 'PATCH', body: JSON.stringify({ active: !a.active }) }), a.active ? 'Hidden.' : 'Showing again.')}>{a.active ? 'Hide' : 'Show'}</Button>
                      <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy} onClick={() => { if (confirm(`Delete “${a.title}”?`)) void run(() => apiFetch(`/admin/announcements/${a.id}`, { method: 'DELETE' }), 'Deleted.') }}>Delete</Button>
                    </span>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
