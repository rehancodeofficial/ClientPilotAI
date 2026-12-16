import type { Lead } from '@/types'
import { cn } from '@/lib/utils'

/** The ways to reach a business that are on record, from the listing or its website. */
export function contactsOf(lead: Lead) {
  return {
    phone: lead.phone || lead.contactPhone || '',
    email: lead.contactEmail || '',
    website: lead.websiteUrl || lead.website || '',
  }
}

export type ContactLevel = 'checking' | 'none' | 'website' | 'direct'

/**
 * How reachable a business is: "direct" (phone or email), "website" (only a
 * site), "none", or "checking" while the backend has not looked yet.
 */
export function contactLevel(lead: Lead): ContactLevel {
  const c = contactsOf(lead)
  if (c.phone || c.email) return 'direct'
  if (!lead.lastEnrichmentRunAt) return 'checking'
  return c.website ? 'website' : 'none'
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url.replace(/^https?:\/\//i, '').replace(/^www\./, '').split('/')[0]
  }
}

const CHIP = 'inline-flex items-center gap-1 h-6 px-2 rounded-md text-xs max-w-full'

function Glyph({ d }: { d: string }) {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d={d} />
    </svg>
  )
}
const PHONE = 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8.1 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z'
const MAIL = 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm18 2-10 7L2 6'
const GLOBE = 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20'

/**
 * Phone, email and website as small chips; a missing one is shown crossed out
 * so a business with no way to reach it is obvious before anyone opens it.
 * Links stop the click from opening the row.
 */
export function ContactChips({ lead, compact = false }: { lead: Lead; compact?: boolean }) {
  const c = contactsOf(lead)
  const checking = !lead.lastEnrichmentRunAt && !c.phone && !c.email
  const stop = (e: React.MouseEvent) => e.stopPropagation()
  const missing = (label: string) => (
    <span className={cn(CHIP, 'text-(--text-muted) line-through decoration-(--text-muted)/50')} title={`No ${label} found`}>
      {label}
    </span>
  )

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {c.phone ? (
        <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} onClick={stop} className={cn(CHIP, 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary) font-medium tabular-nums hover:underline')}>
          <Glyph d={PHONE} />
          <span className="truncate">{c.phone}</span>
        </a>
      ) : checking ? null : missing('phone')}

      {c.email ? (
        <a href={`mailto:${c.email}`} onClick={stop} title={c.email} className={cn(CHIP, 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary) font-medium hover:underline', compact ? 'max-w-40' : 'max-w-56')}>
          <Glyph d={MAIL} />
          <span className="truncate">{c.email}</span>
        </a>
      ) : checking ? null : missing('email')}

      {c.website ? (
        <a href={c.website} target="_blank" rel="noopener noreferrer" onClick={stop} title={c.website} className={cn(CHIP, 'bg-(--surface-raised) text-(--text-secondary) hover:underline', compact ? 'max-w-36' : 'max-w-48')}>
          <Glyph d={GLOBE} />
          <span className="truncate">{domainOf(c.website)}</span>
        </a>
      ) : checking ? null : missing('website')}

      {checking && (
        <span className={cn(CHIP, 'bg-(--surface-raised) text-(--text-muted)')}>
          <span className="h-2.5 w-2.5 rounded-full border-[1.5px] border-current border-t-transparent animate-spin" />
          Looking for contacts…
        </span>
      )}
    </div>
  )
}
