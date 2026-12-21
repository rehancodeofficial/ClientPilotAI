/** Email replies from the business, caught by the reply address (backend/src/services/replies.ts). */
import { useState } from 'react'
import type { Lead } from '@/types'
import { cn } from '@/lib/utils'

export function RepliesBox({ lead }: { lead: Lead }) {
  const replies = lead.replies ?? []
  const [showAll, setShowAll] = useState(false)
  if (!replies.length) return null
  const shown = showAll ? replies : replies.slice(0, 2)
  const real = replies.filter((r) => !r.auto).length

  return (
    <section className="rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-3 space-y-2">
      <p className="text-sm font-semibold">
        {real ? `They replied${real > 1 ? ` (${real})` : ''}` : 'Automatic reply received'}
      </p>
      <ul className="space-y-2">
        {shown.map((r) => (
          <li key={r.id} className={cn('rounded-md bg-(--surface) border border-(--border-subtle) px-3 py-2', r.auto && 'opacity-75')}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs text-(--text-muted)">
              <span><span className="font-medium text-(--text-primary)">{r.fromName || r.from}</span>{r.fromName && ` · ${r.from}`}</span>
              <span>{new Date(r.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
            </div>
            {r.auto && <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">Out-of-office or automatic reply: follow-ups keep going.</p>}
            <p className="mt-1 text-sm whitespace-pre-wrap break-words">{r.text || '(no text)'}</p>
            {!r.auto && /^[^\s@<>?&]+@[^\s@<>?&]+$/.test(r.from) && (
              <a href={`mailto:${r.from}?subject=${encodeURIComponent(/^re:/i.test(r.subject) ? r.subject : `Re: ${r.subject}`)}`}
                className="mt-1.5 inline-block text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline">Answer by email</a>
            )}
          </li>
        ))}
      </ul>
      {replies.length > 2 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline cursor-pointer">
          {showAll ? 'Show fewer' : `Show all ${replies.length}`}
        </button>
      )}
      <p className="text-xs text-(--text-muted)">Each reply was also forwarded to your inbox; answering it there goes straight to them.</p>
    </section>
  )
}
