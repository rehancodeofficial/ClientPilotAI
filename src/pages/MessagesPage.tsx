import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Input, Skeleton } from '@/components/ui'
import { deleteMessage, getMessages, type MessageRecord } from '@/api/messages'
import { useAppStore } from '@/store/useAppStore'
import { cn, formatDate, getCategoryLabel } from '@/lib/utils'

type StatusFilter = 'all' | 'draft' | 'sent' | 'failed' | 'approved'

const CHIP_BASE = 'shrink-0 whitespace-nowrap h-9 sm:h-8 px-3 rounded-full text-xs font-medium border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default'
const chipClass = (on: boolean) =>
  cn(CHIP_BASE, on
    ? 'bg-(--text-primary) text-(--surface) border-(--text-primary)'
    : 'bg-(--surface) text-(--text-secondary) border-(--border-subtle) hover:border-(--border) hover:text-(--text-primary)')

const STATUS_STYLE: Record<string, { label: string; className: string }> = {
  draft: { label: 'Draft', className: 'bg-(--surface-raised) text-(--text-secondary) border-(--border-subtle)' },
  approved: { label: 'Approved', className: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20' },
  sent: { label: 'Sent', className: 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary) border-transparent' },
  failed: { label: 'Failed', className: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/20' },
}

function StatusPill({ status }: { status: string }) {
  const style = STATUS_STYLE[status] ?? STATUS_STYLE.draft
  return (
    <span className={cn('inline-flex items-center h-6 px-2 rounded-full border text-[11px] font-medium', style.className)}>
      {style.label}
    </span>
  )
}

/**
 * Outreach — every email drafted or sent from this workspace.
 *
 * Loads everything once and filters on the page, so the counts on the chips
 * always add up and switching filters is instant.
 */
export function MessagesPage() {
  const setSelectedLeadId = useAppStore((s) => s.setSelectedLeadId)

  const [messages, setMessages] = useState<MessageRecord[]>([])
  const [filter, setFilter] = useState<StatusFilter>('all')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const removeMessage = async (m: MessageRecord) => {
    const what = m.status === 'sent' ? 'this sent email from your history' : 'this draft'
    if (!confirm(`Delete ${what} for ${m.leadName}? This cannot be undone.`)) return
    setDeletingId(m.id)
    setActionError(null)
    try {
      await deleteMessage(m.id)
      setMessages((list) => list.filter((x) => x.id !== m.id))
    } catch (err: unknown) {
      setActionError(`Could not delete the email: ${err instanceof Error ? err.message : 'try again'}`)
    } finally {
      setDeletingId(null)
    }
  }

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await getMessages('all')
      setMessages(data.messages)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Emails could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const counts = useMemo(() => {
    const c: Record<StatusFilter, number> = { all: messages.length, draft: 0, sent: 0, failed: 0, approved: 0 }
    for (const m of messages) {
      if (m.status in c) c[m.status as StatusFilter]++
    }
    return c
  }, [messages])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return messages.filter((m) => {
      if (filter !== 'all' && m.status !== filter) return false
      if (!q) return true
      return `${m.leadName} ${m.subject} ${m.recipientEmail ?? ''} ${m.leadCity ?? ''}`.toLowerCase().includes(q)
    })
  }, [messages, filter, search])

  const filters: Array<[StatusFilter, string]> = [
    ['all', 'All'],
    ['draft', 'Drafts'],
    ['sent', 'Sent'],
    ['failed', 'Failed'],
    ...(counts.approved > 0 ? [['approved', 'Approved'] as [StatusFilter, string]] : []),
  ]

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5 w-full max-w-5xl mx-auto">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-semibold text-(--text-primary)">Outreach</h2>
          <p className="text-sm text-(--text-secondary) mt-0.5">
            Every email written or sent from this workspace. Open one to edit, regenerate or send it.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => load()} disabled={loading} className="shrink-0">
          {loading ? 'Loading…' : 'Refresh'}
        </Button>
      </div>

      {!loading && !error && messages.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {([
            ['Drafts to review', counts.draft, 'text-(--text-primary)'],
            ['Sent', counts.sent, 'text-(--primary-deep) dark:text-(--primary)'],
            ['Failed', counts.failed, counts.failed ? 'text-red-600 dark:text-red-400' : 'text-(--text-primary)'],
          ] as const).map(([label, value, tone]) => (
            <div key={label} className="rounded-lg border border-(--border-subtle) bg-(--surface) px-3 py-2.5 sm:px-4 sm:py-3">
              <p className="text-[11px] sm:text-xs text-(--text-muted)">{label}</p>
              <p className={cn('mt-0.5 text-xl sm:text-2xl font-semibold tabular-nums', tone)}>{value}</p>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-3">
        <Input
          placeholder="Search by business, subject or email"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-11 sm:h-10 text-sm sm:max-w-sm"
        />
        <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-1 [scrollbar-width:none]">
          {filters.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              disabled={value !== 'all' && counts[value] === 0}
              className={chipClass(filter === value)}
            >
              {label} <span className="tabular-nums opacity-70">{counts[value]}</span>
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-start justify-between gap-3 rounded-lg bg-red-500/10 px-3 py-2.5">
          <div>
            <p className="text-sm font-medium text-red-700 dark:text-red-300">Emails could not be loaded</p>
            <p className="mt-0.5 text-xs text-red-700/80 dark:text-red-300/80">{error}</p>
          </div>
          <button onClick={() => load()} className="text-xs font-medium text-red-700 dark:text-red-300 cursor-pointer shrink-0">
            Try again
          </button>
        </div>
      )}

      {actionError && (
        <div role="alert" className="flex items-start justify-between gap-3 text-sm text-red-700 dark:text-red-300 bg-red-500/10 rounded-md px-3 py-2">
          <span>{actionError}</span>
          <button onClick={() => setActionError(null)} className="text-xs font-medium cursor-pointer shrink-0">Dismiss</button>
        </div>
      )}

      {loading ? (
        <div className="space-y-2">
          {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-lg" />)}
        </div>
      ) : messages.length === 0 && !error ? (
        <div className="rounded-lg border border-dashed border-(--border) p-10 text-center">
          <p className="text-sm font-medium text-(--text-primary)">No emails yet</p>
          <p className="mt-1 text-sm text-(--text-secondary)">
            Open a business, press Analyse, and its email draft appears here.
          </p>
        </div>
      ) : visible.length === 0 && !error ? (
        <div className="rounded-lg border border-dashed border-(--border) p-8 text-center">
          <p className="text-sm font-medium text-(--text-primary)">Nothing matches</p>
          <button
            onClick={() => { setFilter('all'); setSearch('') }}
            className="mt-1 text-xs font-medium text-(--primary-deep) dark:text-(--primary) cursor-pointer"
          >
            Clear search and filters
          </button>
        </div>
      ) : (
        <ul className="space-y-2">
          {visible.map((m) => (
            <li key={m.id} className="relative">
              <button
                onClick={() => setSelectedLeadId(m.leadId)}
                className="w-full text-left rounded-lg border border-(--border-subtle) bg-(--surface) p-4 hover:border-(--border) hover:shadow-sm transition-[border-color,box-shadow] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--primary)"
              >
                <div className="flex items-start gap-3">
                  <span className="hidden sm:flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-(--primary-soft) text-sm font-semibold text-(--primary-deep) dark:text-(--primary)">
                    {(m.leadName || '?').charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-(--text-primary) truncate">{m.leadName}</p>
                        <p className="text-xs text-(--text-muted) truncate">
                          {[m.leadCategory ? getCategoryLabel(m.leadCategory) : null, m.leadCity].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <StatusPill status={m.status} />
                        <span className="text-[11px] text-(--text-muted) tabular-nums">
                          {formatDate(m.sentAt || m.updatedAt || m.createdAt)}
                        </span>
                      </div>
                    </div>
                    <p className="mt-2 text-sm font-medium text-(--text-primary) line-clamp-1">{m.subject}</p>
                    <p className="mt-0.5 text-xs text-(--text-secondary) line-clamp-2">{m.body}</p>
                    <p className="mt-2 pr-16 text-xs truncate">
                      {m.recipientEmail ? (
                        <span className="text-(--text-muted)">To {m.recipientEmail}</span>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-300">No email address for this business yet</span>
                      )}
                    </p>
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => removeMessage(m)}
                disabled={deletingId === m.id}
                aria-label={`Delete email for ${m.leadName}`}
                className="absolute bottom-3 right-3 h-7 px-2.5 rounded-md text-xs font-medium text-(--text-muted) hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 cursor-pointer disabled:opacity-50 disabled:cursor-default transition-colors"
              >
                {deletingId === m.id ? 'Deleting…' : 'Delete'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
