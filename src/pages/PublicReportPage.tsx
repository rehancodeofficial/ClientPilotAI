/**
 * The audit report a business owner opens from a link the agency sent them.
 * Public, no sign-in, no app chrome. Shows only what the backend chose to share.
 */
import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { fetchPublicReport, type PublicReport } from '@/api/reports'
import { catalogFor, industrySolutionsFor } from '@/lib/industrySolutions'
import type { Lead } from '@/types'
import { cn, getCategoryLabel } from '@/lib/utils'
import { parseWhatsAppNumber, whatsAppUrl } from '@/lib/whatsapp'

const SEVERITY: Record<string, { label: string; dot: string }> = {
  critical: { label: 'Urgent', dot: 'bg-red-500' },
  high: { label: 'Important', dot: 'bg-orange-500' },
  medium: { label: 'Worth fixing', dot: 'bg-amber-500' },
  low: { label: 'Minor', dot: 'bg-zinc-400' },
}

/** Network error codes mean nothing to an owner; say what they mean instead. */
function plainDetail(detail: string): string {
  if (/ENOTFOUND|getaddrinfo|EAI_AGAIN/i.test(detail)) return 'The web address does not point to any server, so the site cannot be opened. The domain may have expired or its settings may be wrong.'
  if (/ECONNREFUSED|ECONNRESET|ETIMEDOUT|timeout|socket hang up/i.test(detail)) return 'The server did not answer, so the site could not be opened. Hosting may be down or overloaded.'
  if (/certificate|CERT_|SSL|TLS/i.test(detail) && /ERR|error/i.test(detail)) return 'The site\'s security certificate is not valid, so browsers show visitors a warning.'
  return detail
}

function scoreColor(score: number) {
  return score >= 80 ? 'text-emerald-600' : score >= 50 ? 'text-amber-600' : 'text-red-600'
}

/** Enough of a Lead for the industry catalog to rate against. */
function asLead(r: PublicReport): Lead {
  const d = r.detections
  return {
    id: 'report', name: r.business.name, category: r.business.category as Lead['category'],
    address: r.business.address || '', city: (r.business.city || '') as Lead['city'],
    websiteStatus: r.business.website ? 'has_website' : 'none', websiteUrl: r.business.website || undefined,
    score: 0, scoreBreakdown: { digitalPresenceGap: 0, categoryFit: 0, reviewActivity: 0, marketDensity: 0, competitorPresence: 0 },
    pipelineStage: 'discovery', discoveredAt: '', aiAnalysis: '', outreachMessages: [],
    socialLinks: d?.socialPresenceDetected === 'detected' ? { facebook: 'seen' } : undefined,
    audit: d ? {
      leadId: 'report', workspaceId: '', websiteExists: d.websiteExists, httpsEnabled: d.httpsEnabled,
      mobileIndicator: d.mobileIndicator, bookingDetected: d.bookingDetected, orderingDetected: d.orderingDetected,
      contactFormDetected: d.contactFormDetected, socialPresenceDetected: d.socialPresenceDetected,
      digitalMaturityLevel: 0, auditScore: 0, auditData: {} as never, evidence: [],
    } : undefined,
  }
}

export function PublicReportPage() {
  const { leadId = '', token = '' } = useParams()
  const [report, setReport] = useState<PublicReport | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    fetchPublicReport(leadId, token).then((r) => { if (live) setReport(r) }).catch((e) => { if (live) setError(e instanceof Error ? e.message : 'This report could not be loaded.') })
    return () => { live = false }
  }, [leadId, token])

  useEffect(() => {
    if (report) document.title = `${report.business.name}: online presence report`
    const meta = document.createElement('meta'); meta.name = 'robots'; meta.content = 'noindex'
    document.head.appendChild(meta)
    return () => { meta.remove() }
  }, [report])

  const systems = useMemo(() => (report ? industrySolutionsFor(asLead(report)).filter((s) => s.state === 'gap') : []), [report])

  if (error) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6 bg-(--background)">
        <div className="max-w-sm text-center">
          <p className="text-lg font-semibold text-(--text-primary)">Report not available</p>
          <p className="mt-2 text-sm text-(--text-secondary)">{error} Ask whoever sent it for a new link.</p>
        </div>
      </main>
    )
  }
  if (!report) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-(--background)">
        <span className="h-6 w-6 rounded-full border-2 border-(--primary) border-t-transparent animate-spin" aria-label="Loading" />
      </main>
    )
  }

  const { business, website, agency } = report
  const place = [getCategoryLabel(business.category as Lead['category']), business.city].filter(Boolean).join(' · ')
  const from = agency.name || agency.contactName || 'Your consultant'
  const mail = agency.email
    ? `mailto:${agency.email}?subject=${encodeURIComponent(`About the report for ${business.name}`)}`
    : null
  const waDigits = agency.whatsapp ? parseWhatsAppNumber(agency.whatsapp).digits : null
  const checked = report.checkedAt ? new Date(report.checkedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : null

  return (
    <main className="min-h-screen bg-(--background) text-(--text-primary)">
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
        <header className="space-y-1">
          <p className="text-xs font-medium uppercase tracking-wide text-(--text-muted)">Online presence report · prepared by {from}</p>
          <h1 className="text-2xl sm:text-3xl font-semibold">{business.name}</h1>
          <p className="text-sm text-(--text-secondary)">{[place, checked && `Checked ${checked}`].filter(Boolean).join(' · ')}</p>
        </header>

        {/* Summary */}
        <section className="rounded-lg border border-(--border-subtle) bg-(--surface) p-5">
          {website?.reachable && website.score !== null ? (
            <div className="flex items-start gap-5">
              <div className="shrink-0 text-center">
                <p className={cn('text-4xl font-semibold tabular-nums', scoreColor(website.score))}>{website.score}</p>
                <p className="text-xs text-(--text-muted)">out of 100</p>
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold">Website health{website.grade ? `: grade ${website.grade}` : ''}</p>
                {website.verdict && <p className="mt-1 text-sm text-(--text-secondary)">{website.verdict}</p>}
                {business.website && <p className="mt-1 text-xs text-(--text-muted) break-all">{business.website}</p>}
              </div>
            </div>
          ) : website?.blocked ? (
            <p className="text-sm text-(--text-secondary)">Your website is online, but its security service ({website.blocked}) blocked our automated check, so the details below are limited.</p>
          ) : business.website ? (
            <p className="text-sm text-(--text-secondary)"><strong className="text-(--text-primary)">Your website did not load when we checked it</strong> ({business.website}). Customers who try to visit it may see an error.</p>
          ) : (
            <p className="text-sm text-(--text-secondary)"><strong className="text-(--text-primary)">We could not find a website for {business.name}.</strong> People searching online only see your map listing, or a competitor.</p>
          )}
        </section>

        {website?.reachable && website.categories.length > 0 && (
          <section>
            <h2 className="text-base font-semibold mb-3">Scores by area</h2>
            <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {website.categories.map((c) => (
                <li key={c.label} className="rounded-lg border border-(--border-subtle) bg-(--surface) p-3">
                  <p className="text-xs text-(--text-muted)">{c.label}</p>
                  <p className={cn('text-lg font-semibold tabular-nums', scoreColor(c.score))}>{c.score}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {website && website.issues.length > 0 && (
          <section>
            <h2 className="text-base font-semibold mb-3">What we found</h2>
            <ul className="space-y-2">
              {website.issues.map((i) => (
                <li key={i.title} className="rounded-lg border border-(--border-subtle) bg-(--surface) p-3.5">
                  <div className="flex items-center gap-2">
                    <span className={cn('h-2 w-2 rounded-full shrink-0', SEVERITY[i.severity]?.dot)} />
                    <p className="text-sm font-semibold">{i.title}</p>
                    <span className="ml-auto text-[11px] text-(--text-muted) shrink-0">{SEVERITY[i.severity]?.label}</span>
                  </div>
                  <p className="mt-1 text-[13px] text-(--text-secondary)">{plainDetail(i.detail)}</p>
                  <p className="mt-1.5 text-[13px]"><span className="font-medium">Fix: </span>{i.recommendation}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {(report.solutions.length > 0 || systems.length > 0) && (
          <section>
            <h2 className="text-base font-semibold mb-1">What would help</h2>
            <p className="text-xs text-(--text-muted) mb-3">Based on what we found, and on what works for a {catalogFor(business.category).label}.</p>
            <ul className="space-y-2">
              {report.solutions.map((s) => (
                <li key={s.service} className="rounded-lg border border-(--border-subtle) bg-(--surface) p-3.5">
                  <p className="text-sm font-semibold">{s.service}</p>
                  <p className="mt-0.5 text-[13px] text-(--text-secondary)">{s.expectedBenefit}</p>
                </li>
              ))}
              {systems.filter((sys) => !report.solutions.some((s) => s.service.toLowerCase() === sys.name.toLowerCase())).map((sys) => (
                <li key={sys.id} className="rounded-lg border border-(--border-subtle) bg-(--surface) p-3.5">
                  <p className="text-sm font-semibold">{sys.name}</p>
                  <p className="mt-0.5 text-[13px] text-(--text-secondary)">{sys.pitch}</p>
                  <p className="mt-1 text-xs text-(--text-muted)">{sys.evidence}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {website && website.strengths.length > 0 && (
          <section>
            <h2 className="text-base font-semibold mb-3">What is already working</h2>
            <ul className="space-y-1">
              {website.strengths.map((s) => (
                <li key={s} className="flex items-start gap-2 text-[13px] text-(--text-secondary)">
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 mt-0.5 shrink-0 text-emerald-600" fill="none" stroke="currentColor" strokeWidth={2.5}><path d="M5 12l5 5L20 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  {s}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="rounded-lg bg-(--primary-soft) p-5">
          <p className="text-sm font-semibold">Want help fixing this?</p>
          <p className="mt-1 text-sm text-(--text-secondary)">
            {agency.contactName ? `${agency.contactName}${agency.name ? ` at ${agency.name}` : ''}` : from} prepared this report and can walk you through it.
          </p>
          {agency.tagline && <p className="mt-1 text-xs text-(--text-muted)">{agency.name}: {agency.tagline}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {agency.bookingUrl && (
              <a href={agency.bookingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center rounded-md bg-(--primary) px-4 text-sm font-medium text-white hover:opacity-90">
                Book a free call
              </a>
            )}
            {waDigits && (
              <a href={whatsAppUrl(waDigits, `Hi, I saw the report for ${business.name}.`)} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center rounded-md bg-emerald-600 px-4 text-sm font-medium text-white hover:bg-emerald-700">
                WhatsApp
              </a>
            )}
            {mail && (
              <a href={mail} className={cn('inline-flex h-10 items-center rounded-md px-4 text-sm font-medium', agency.bookingUrl || waDigits ? 'border border-(--border) bg-(--surface) text-(--text-primary)' : 'bg-(--primary) text-white hover:opacity-90')}>
                Email {agency.contactName || from}
              </a>
            )}
          </div>
          {agency.website && (
            <a href={agency.website} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs text-(--text-muted) hover:underline">{agency.website.replace(/^https?:\/\//, '')}</a>
          )}
        </section>

        <footer className="text-center text-xs text-(--text-muted)">
          Every finding comes from an automated check of public information on the date shown.
        </footer>
      </div>
    </main>
  )
}
