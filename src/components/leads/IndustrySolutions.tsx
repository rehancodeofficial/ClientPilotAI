/**
 * "Software they could use": the industry catalog for this type of business,
 * each item marked by what we know (a confirmed gap, or a question for the owner).
 */
import { useState } from 'react'
import { catalogFor, industrySolutionsFor, type RatedIndustrySolution } from '@/lib/industrySolutions'
import type { Lead } from '@/types'
import { cn } from '@/lib/utils'
import { formatPrice, useAgencyProfile, type AgencyService } from '@/api/agency'
import { togglePick, usePitchPicks } from '@/lib/pitchPicks'

const STATE_BADGE: Record<'gap' | 'unknown', { label: string; cls: string }> = {
  gap: { label: 'Gap confirmed', cls: 'bg-red-500/10 text-red-700 dark:text-red-400' },
  unknown: { label: 'Ask the owner', cls: 'bg-zinc-500/10 text-(--text-secondary)' },
}

const SIZE_LABEL = { Low: 'Small job', Medium: 'Medium job', High: 'Large job' } as const

function Item({ item, defaultOpen, offer, currency, picked, onPick }: { item: RatedIndustrySolution; defaultOpen: boolean; offer?: AgencyService; currency: string; picked: boolean; onPick: () => void }) {
  const [open, setOpen] = useState(defaultOpen)
  const badge = STATE_BADGE[item.state as 'gap' | 'unknown']
  return (
    <li className={cn('rounded-lg border bg-(--surface) overflow-hidden', picked ? 'border-(--primary)' : 'border-(--border-subtle)')}>
      <div className="flex items-start">
      <label className="shrink-0 flex items-start pl-3.5 pt-4 cursor-pointer" title="Include in the email and WhatsApp message">
        <input type="checkbox" className="h-4 w-4 accent-(--primary) cursor-pointer" checked={picked} onChange={onPick}
          aria-label={`Pitch ${item.name} in the message`} />
      </label>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex-1 min-w-0 flex items-start gap-3 p-3.5 text-left hover:bg-(--surface-raised)/50 transition-colors cursor-pointer"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-semibold text-(--text-primary)">{item.name}</span>
            <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-medium', badge.cls)}>{badge.label}</span>
            <span className="rounded px-1.5 py-0.5 text-[10px] font-medium bg-sky-500/10 text-sky-700 dark:text-sky-400">{SIZE_LABEL[item.size]}</span>
            {offer && (
              <span className="rounded px-1.5 py-0.5 text-[10px] font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                You build this{offer.priceFrom !== null ? ` · from ${formatPrice(offer.priceFrom, currency)}` : ''}
              </span>
            )}
          </span>
          <span className="mt-0.5 block text-[13px] text-(--text-secondary)">{item.pitch}</span>
        </span>
        <svg viewBox="0 0 24 24" className={cn('h-4 w-4 mt-1.5 shrink-0 text-(--text-muted) transition-transform', open && 'rotate-180')} fill="none" stroke="currentColor" strokeWidth={2}>
          <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      </div>
      {open && (
        <div className="px-3.5 pb-3.5 space-y-3">
          <p className="text-[13px] text-(--text-primary)"><span className="font-medium">What we know: </span>{item.evidence}</p>
          <p className="text-[13px] text-(--text-secondary) leading-relaxed"><span className="font-medium text-(--text-primary)">Why it matters: </span>{item.why}</p>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-(--text-muted)">What you'd build</p>
            <ul className="mt-1.5 space-y-1">
              {item.includes.map((d) => (
                <li key={d} className="flex items-start gap-2 text-[13px] text-(--text-secondary)">
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 mt-0.5 shrink-0 text-(--primary)" fill="none" stroke="currentColor" strokeWidth={2.5}>
                    <path d="M5 12l5 5L20 7" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  {d}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </li>
  )
}

export function IndustrySolutions({ lead }: { lead: Lead }) {
  const [showAll, setShowAll] = useState(false)
  const agency = useAgencyProfile()
  const offers = new Map(agency.services.map((s) => [s.id, s]))
  const picks = usePitchPicks(lead.id)
  // Within each state, the systems you build come first.
  const rank = (x: RatedIndustrySolution) => (x.state === 'gap' ? 0 : 2) + (offers.has(x.id) ? 0 : 1)
  const items = industrySolutionsFor(lead).sort((a, b) => rank(a) - rank(b))
  const label = catalogFor(lead.category).label
  if (items.length === 0) return null
  const visible = showAll ? items : items.slice(0, 3)
  return (
    <section>
      <div className="mb-3">
        <h3 className="text-base font-semibold text-(--text-primary)">Software for a {label}</h3>
        <p className="text-xs text-(--text-muted)">
          Systems this type of business usually needs. "Gap confirmed" means our check saw it missing; the rest are questions for the owner.
        </p>
      </div>
      <ul className="space-y-2">
        {visible.map((item, i) => <Item key={item.id} item={item} offer={offers.get(item.id)} currency={agency.currency} defaultOpen={i === 0 && item.state === 'gap'}
          picked={picks.some((p) => p.key === `sys:${item.id}`)}
          onPick={() => togglePick(lead.id, { key: `sys:${item.id}`, service: item.name, problem: item.state === 'gap' ? item.evidence : undefined })} />)}
      </ul>
      {items.length > 3 && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="mt-2 w-full rounded-md border border-dashed border-(--border) py-2 text-xs font-medium text-(--text-secondary) hover:bg-(--surface-raised) cursor-pointer"
        >
          {showAll ? 'Show fewer' : `Show all ${items.length} systems`}
        </button>
      )}
    </section>
  )
}
