/**
 * What to pitch a business, from its audit. Each suggestion opens to show the
 * audit findings behind it and the work involved, so the pitch can be backed
 * up line by line. Nothing is listed unless a check failed.
 */
import { useState } from 'react'
import type { DigitalSolution, RecommendedServiceItem, WebsiteIssueSeverity } from '@/types'
import { cn } from '@/lib/utils'

type Item = DigitalSolution | (RecommendedServiceItem & { id?: string })

const SEVERITY_DOT: Record<WebsiteIssueSeverity, string> = {
  critical: 'bg-red-500',
  high: 'bg-orange-500',
  medium: 'bg-amber-500',
  low: 'bg-zinc-400',
}

const SIZE: Record<'Low' | 'Medium' | 'High', { label: string; cls: string }> = {
  Low: { label: 'Small job', cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' },
  Medium: { label: 'Medium job', cls: 'bg-sky-500/10 text-sky-700 dark:text-sky-400' },
  High: { label: 'Large job', cls: 'bg-violet-500/10 text-violet-700 dark:text-violet-400' },
}

function SolutionCard({ item, index, defaultOpen, picked, onPick }: { item: Item; index: number; defaultOpen: boolean; picked?: boolean; onPick?: () => void }) {
  const [open, setOpen] = useState(defaultOpen)
  const findings = item.findings ?? []
  const deliverables = item.deliverables ?? []
  const size = SIZE[item.estimatedComplexity] ?? SIZE.Medium

  return (
    <li className={cn('rounded-lg border bg-(--surface) overflow-hidden', picked ? 'border-(--primary)' : 'border-(--border-subtle)')}>
      <div className="flex items-start">
      {onPick && (
      <label className="shrink-0 flex items-start pl-3.5 pt-4 cursor-pointer" title="Include in the email and WhatsApp message">
        <input type="checkbox" className="h-4 w-4 accent-(--primary) cursor-pointer" checked={picked} onChange={onPick}
          aria-label={`Pitch ${item.service} in the message`} />
      </label>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex-1 min-w-0 flex items-start gap-3 p-3.5 text-left hover:bg-(--surface-raised)/50 transition-colors cursor-pointer"
      >
        <span className="h-7 w-7 shrink-0 rounded-full bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary) text-xs font-semibold flex items-center justify-center">
          {index + 1}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-semibold text-(--text-primary)">{item.service}</span>
            <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-medium', size.cls)}>{size.label}</span>
          </span>
          <span className="mt-0.5 block text-[13px] text-(--text-secondary)">{item.detectedProblem}</span>
        </span>
        <svg viewBox="0 0 24 24" className={cn('h-4 w-4 mt-1.5 shrink-0 text-(--text-muted) transition-transform', open && 'rotate-180')} fill="none" stroke="currentColor" strokeWidth={2}>
          <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      </div>

      {open && (
        <div className="px-3.5 pb-3.5 pl-13.5 space-y-3">
          <p className="text-[13px] text-(--text-secondary) leading-relaxed">{item.reason}</p>

          {findings.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-(--text-muted)">Found in the audit</p>
              <ul className="mt-1.5 space-y-1">
                {findings.map((f) => (
                  <li key={f.id} className="flex items-start gap-2 text-[13px] text-(--text-primary)">
                    <span className={cn('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', SEVERITY_DOT[f.severity])} />
                    {f.title}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {deliverables.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-(--text-muted)">The work</p>
              <ul className="mt-1.5 space-y-1">
                {deliverables.map((d) => (
                  <li key={d} className="flex items-start gap-2 text-[13px] text-(--text-secondary)">
                    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 mt-0.5 shrink-0 text-(--primary)" fill="none" stroke="currentColor" strokeWidth={2.5}>
                      <path d="M5 12l5 5L20 7" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    {d}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-[13px] text-(--text-primary)">
            <span className="font-medium">For the business: </span>
            {item.expectedBenefit}
          </p>
        </div>
      )}
    </li>
  )
}

export function SolutionsList({ items, emptyText, isPicked, onPick }: { items: Item[]; emptyText: string; isPicked?: (item: Item) => boolean; onPick?: (item: Item) => void }) {
  const [showAll, setShowAll] = useState(false)
  if (!items.length) {
    return <p className="rounded-md bg-(--surface-raised) px-3 py-3 text-sm text-(--text-muted)">{emptyText}</p>
  }
  const visible = showAll ? items : items.slice(0, 4)
  return (
    <div>
      <ol className="space-y-2">
        {visible.map((item, i) => (
          <SolutionCard key={item.id ?? item.service} item={item} index={i} defaultOpen={i === 0}
            picked={isPicked?.(item)} onPick={onPick ? () => onPick(item) : undefined} />
        ))}
      </ol>
      {items.length > 4 && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="mt-2 w-full rounded-md border border-dashed border-(--border) py-2 text-xs font-medium text-(--text-secondary) hover:bg-(--surface-raised) cursor-pointer"
        >
          {showAll ? 'Show fewer' : `Show all ${items.length} suggestions`}
        </button>
      )}
    </div>
  )
}
