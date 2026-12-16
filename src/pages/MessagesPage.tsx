import { useCallback, useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Badge, Button, Skeleton } from '@/components/ui'
import { getMessages, type MessageCounts, type MessageRecord } from '@/api/messages'
import { useAppStore } from '@/store/useAppStore'
import { cn, formatDate } from '@/lib/utils'

const FILTERS: { id: string; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'draft', label: 'Drafts' },
  { id: 'approved', label: 'Approved' },
  { id: 'sent', label: 'Sent' },
]

const EMPTY_COUNTS: MessageCounts = { total: 0, draft: 0, approved: 0, sent: 0, failed: 0 }

/**
 * Message Records — the full outreach history for the workspace.
 *
 * Loads from `GET /api/messages` rather than deriving rows from whatever leads
 * the store happened to hold, so the page is correct when opened directly and
 * does not sit on a skeleton forever when the workspace has no messages.
 */
export function MessagesPage() {
  const setSelectedLeadId = useAppStore((s) => s.setSelectedLeadId)

  const [messages, setMessages] = useState<MessageRecord[]>([])
  const [counts, setCounts] = useState<MessageCounts>(EMPTY_COUNTS)
  const [filter, setFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (status: string) => {
    setLoading(true)
    setError(null)
    try {
      const data = await getMessages(status)
      setMessages(data.messages)
      setCounts(data.counts ?? EMPTY_COUNTS)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Message records could not be loaded.')
      setMessages([])
      setCounts(EMPTY_COUNTS)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(filter)
  }, [filter, load])

  const statusBadge = (status: string) => {
    if (status === 'sent') {
      return (
        <Badge variant="success" className="capitalize">
           sent
        </Badge>
      )
    }
    if (status === 'failed') {
      return (
        <Badge variant="warning" className="capitalize">
           failed
        </Badge>
      )
    }
    if (status === 'approved') {
      return (
        <Badge variant="secondary" className="capitalize">
           approved
        </Badge>
      )
    }
    return (
      <Badge variant="muted" className="capitalize">
         {status}
      </Badge>
    )
  }

  return (
    <div className="w-full max-w-7xl mx-auto space-y-5 p-4 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-semibold text-(--text-primary)">Outreach</h2>
          <p className="mt-0.5 text-sm text-(--text-muted)">
            Every email drafted or sent from this workspace.
          </p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <span className="flex-1 sm:flex-none rounded-md border border-(--border-subtle) bg-(--surface) px-2 py-1.5 tabular-nums text-xs text-(--text-secondary)">
            {counts.total} total · {counts.sent} sent · {counts.draft} draft
          </span>
          <Button size="sm" variant="outline" onClick={() => load(filter)} disabled={loading}>
             Refresh
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none]">
        {FILTERS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => setFilter(id)}
            className={cn(
              'shrink-0 rounded-md px-3.5 h-10 sm:h-8 text-sm sm:text-xs font-medium transition-colors cursor-pointer',
              filter === id
                ? 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)'
                : 'text-(--text-secondary) hover:bg-(--surface-raised) hover:text-(--text-primary)'
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 dark:border-red-900/50 dark:bg-red-950/30">
          
          <div>
            <p className="text-sm font-medium text-red-700 dark:text-red-300">
              Message records could not be loaded
            </p>
            <p className="mt-0.5 text-xs text-red-600/90 dark:text-red-300/80">{error}</p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="mt-6 space-y-2">
          {[...Array(5)].map((_, i) => (
            <Skeleton key={i} className="h-16 w-full rounded-lg" />
          ))}
        </div>
      ) : (
        <>
        {/* Phones: one card per email */}
        <ul className="md:hidden space-y-2.5">
          {messages.length === 0 && !error && (
            <li className="py-12 text-center text-sm text-(--text-muted) bg-(--surface) border border-(--border-subtle) rounded-lg">
              No emails yet. Open a saved business to write one.
            </li>
          )}
          {messages.map((message) => (
            <li key={message.id}>
              <button
                onClick={() => setSelectedLeadId(message.leadId)}
                className="w-full text-left bg-(--surface) border border-(--border-subtle) rounded-lg p-4 active:bg-(--surface-raised) transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="font-medium text-(--text-primary) truncate">{message.leadName}</p>
                  <span className="shrink-0">{statusBadge(message.status)}</span>
                </div>
                <p className="mt-1.5 text-sm text-(--text-primary) line-clamp-1">{message.subject}</p>
                <p className="mt-0.5 text-xs text-(--text-muted) line-clamp-2">{message.body}</p>
                <p className="mt-2 text-xs text-(--text-muted) tabular-nums truncate">
                  {formatDate(message.createdAt)}{message.recipientEmail ? ` · ${message.recipientEmail}` : ''}
                </p>
              </button>
            </li>
          ))}
        </ul>

        <div className="hidden md:block overflow-hidden rounded-lg border border-(--border-subtle) bg-(--surface)">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-(--border-subtle) bg-(--surface-raised)">
                <tr>
                  {['Date', 'Business', 'Subject', 'Status'].map((heading) => (
                    <th
                      key={heading}
                      className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-(--text-muted)"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-(--border-subtle)">
                {messages.length === 0 && !error && (
                  <tr>
                    <td colSpan={4} className="py-12 text-center text-sm text-(--text-muted)">
                      No emails yet. Open a saved business to write one.
                    </td>
                  </tr>
                )}
                {messages.map((message, index) => (
                  <motion.tr
                    key={message.id}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: Math.min(index * 0.02, 0.4) }}
                    onClick={() => setSelectedLeadId(message.leadId)}
                    className="cursor-pointer transition-colors hover:bg-(--surface-raised)"
                  >
                    <td className="whitespace-nowrap px-4 py-4 align-top">
                      <span className="font-mono text-xs text-(--text-muted)">
                        {formatDate(message.createdAt)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 align-top">
                      <span className="text-sm font-medium text-(--text-primary)">
                        {message.leadName}
                      </span>
                      {message.recipientEmail && (
                        <span className="mt-0.5 block text-[11px] text-(--text-muted)">{message.recipientEmail}</span>
                      )}
                    </td>
                    <td className="w-full max-w-md px-4 py-4">
                      <p className="flex items-center gap-1.5 font-medium text-(--text-primary)">
                         {message.subject}
                      </p>
                      <p className="mt-1 line-clamp-1 text-xs text-(--text-muted)">{message.body}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 align-top">{statusBadge(message.status)}</td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        </>
      )}
    </div>
  )
}
