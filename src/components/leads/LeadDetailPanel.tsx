import { Icon } from '@/components/layout/icons'
import { usePlan, canUseAiWriting } from '@/lib/usePlan'
import { useState, useMemo, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Button, Skeleton, Textarea,
} from '@/components/ui'
import {
  prepareLead, generateOutreach, sendOutreach, saveDraft, discardDraft,
} from '@/lib/apiClient'
import { runAudit } from '@/api/audits'
import { SolutionsList } from './SolutionsList'
import { PlaceMap } from '@/components/maps/PlaceMap'
import { SaveButton } from './SaveButton'
import { fetchLead, setLeadWebsite } from '@/api/businesses'
import { IndustrySolutions } from './IndustrySolutions'
import { WhatsAppOutreach } from './WhatsAppOutreach'
import { ReportLink } from './ReportLink'
import { FollowUpBox } from './FollowUpBox'
import { NotesBox } from './NotesBox'
import { explainScore, type ScoreLine } from '@/lib/leadScore'
import { useScoring } from '@/api/scoring'
import { CallScript } from './CallScript'
import { FollowUpPlanner, FollowUpStatus, type FollowUpPlan } from './FollowUpEmails'
import { RepliesBox } from './RepliesBox'
import { OUTREACH_LANGUAGES, useOutreachLanguage, type OutreachLanguage } from '@/lib/outreachLanguage'
import { clearPicks, togglePick, usePitchPicks, type PitchPick } from '@/lib/pitchPicks'
import { WebsiteAuditReportView } from '@/components/leads/WebsiteAuditReportView'
import { useAppStore } from '@/store/useAppStore'
import type {
  Lead, PipelineStage,
  DigitalMaturityLevel,
  DigitalAudit,
} from '@/types'
import { cn, getCategoryLabel, getScoreColor, getPipelineLabel } from '@/lib/utils'

// ============================================================
// Constants & helpers
// ============================================================
const STAGES: PipelineStage[] = ['discovery', 'qualified', 'contacted', 'client']

// ============================================================
// Stage stepper
// ============================================================
function StageStepper({ current, onAdvance }: { current: PipelineStage; onAdvance: (s: PipelineStage) => void }) {
  const currentIdx = STAGES.indexOf(current)
  return (
    <div className="flex items-center gap-0">
      {STAGES.map((stage, i) => {
        const done = i < currentIdx
        const active = i === currentIdx
        return (
          <div key={stage} className="flex items-center flex-1">
            <button
              onClick={() => onAdvance(stage)}
              className="flex flex-col items-center gap-1 flex-1 group"
            >
              <motion.div
                animate={{ scale: active ? 1.1 : 1 }}
                className={cn(
                  'stage-dot text-xs',
                  done && 'completed',
                  active && 'active'
                )}
              >
                {i + 1}
              </motion.div>
              <span className={cn(
                'text-xs font-medium whitespace-nowrap',
                active ? 'text-indigo-600 dark:text-indigo-400' : done ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-400'
              )}>
                {getPipelineLabel(stage)}
              </span>
            </button>
            {i < STAGES.length - 1 && (
              <div className={cn('stage-connector', done ? 'filled' : '')} />
            )}
          </div>
        )
      })}
    </div>
  )
}

// ============================================================
// Preparation Banner
// ============================================================
function PreparationBanner({ lead }: { lead: Lead }) {
  return (
    <div className="rounded-lg border border-(--border-subtle) bg-(--surface-raised) px-4 py-3 flex items-center gap-3">
      <span className="h-4 w-4 rounded-full border-2 border-(--primary) border-t-transparent animate-spin shrink-0" />
      <p className="flex-1 min-w-0 text-sm text-(--text-secondary)">
        Analysing <span className="font-medium text-(--text-primary)">{lead.name}</span>: checking the website, finding
        contact details and drafting outreach. Up to a minute — press Stop to cancel.
      </p>
    </div>
  )
}

// ============================================================
// Tab: Overview (Clean, Modern Executive Dashboard)
// ============================================================
/** Address and city on one line, without repeating the city. */
function placeLine(lead: Lead): string {
  const address = lead.address || ''
  const city = lead.city || ''
  if (!address) return city
  if (!city || address.toLowerCase().includes(city.toLowerCase())) return address
  return `${address}, ${city}`
}

function ContactRow({
  label,
  value,
  muted,
  actions,
}: {
  label: string
  value: React.ReactNode
  muted?: boolean
  actions?: React.ReactNode
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5 border-b border-(--border-subtle) last:border-0">
      <div className="min-w-0">
        <p className="text-xs text-(--text-muted)">{label}</p>
        <div className={cn('text-sm break-words', muted ? 'text-(--text-muted)' : 'text-(--text-primary) font-medium')}>{value}</div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-3 pt-4 text-xs font-medium">{actions}</div>}
    </div>
  )
}

const actionLink = 'text-(--primary-deep) dark:text-(--primary) hover:underline cursor-pointer'

/**
 * Lets the user enter the business's website when no source knew it, or
 * correct a wrong one. Saving re-runs Analyse so the audit uses it.
 */
function WebsiteEditor({ lead, onSaved, onCancel }: { lead: Lead; onSaved: () => void; onCancel: () => void }) {
  const updateLeadStore = useAppStore((s) => s.updateLead)
  const [value, setValue] = useState(lead.websiteUrl || lead.website || '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!value.trim()) return
    setSaving(true)
    setError(null)
    try {
      const url = await setLeadWebsite(lead.id, value.trim())
      updateLeadStore(lead.id, { websiteUrl: url, website: url, websiteSource: 'manual' } as Partial<Lead>)
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the website.')
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="py-2.5 border-b border-(--border-subtle)">
      <label htmlFor="lead-website" className="text-xs text-(--text-muted)">Website</label>
      <div className="mt-1 flex gap-2">
        <input
          id="lead-website"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="example.com"
          inputMode="url"
          className="flex-1 min-w-0 h-9 px-3 text-sm rounded-md border border-(--border) bg-(--surface) text-(--text-primary) placeholder:text-(--text-muted) outline-none focus:ring-2 focus:ring-(--primary)"
        />
        <Button type="submit" disabled={saving || !value.trim()} className="h-9 px-3 text-xs font-semibold bg-(--primary) hover:bg-(--primary-hover) text-[#0F1A14]">
          {saving ? 'Saving…' : 'Save & analyse'}
        </Button>
        <button type="button" onClick={onCancel} className="h-9 px-2 text-xs font-medium text-(--text-secondary) hover:text-(--text-primary) cursor-pointer">
          Cancel
        </button>
      </div>
      {error && <p role="alert" className="mt-1.5 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </form>
  )
}

function OverviewTab({
  lead,
  onNavigateTab,
  onReanalyse,
}: {
  lead: Lead
  onNavigateTab?: (tab: TabId) => void
  onReanalyse?: () => void
}) {
  const [editingWebsite, setEditingWebsite] = useState(false)
  const opp = lead.opportunityAnalysis
  const audit = lead.audit
  const report = audit?.auditData?.websiteAudit ?? null
  const [copied, setCopied] = useState<string | null>(null)
  const updateLeadStore = useAppStore((s) => s.updateLead)

  const copy = (text: string, key: string) => {
    navigator.clipboard.writeText(text)
    setCopied(key)
    setTimeout(() => setCopied(null), 1500)
  }

  const phone = lead.contactPhone || lead.phone || ''
  // The audit's address counts too: an older save could fail to store a
  // website the audit had already found and graded.
  const website = lead.websiteUrl || lead.website || (report?.reachable || report?.blocked ? report.finalUrl || report.url : '') || ''
  const mapSearchUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${lead.name} ${lead.address || ''} ${lead.city}`
  )}`
  // The workspace's own criteria (Settings → How leads are scored).
  useScoring() // re-render when the criteria change
  const picks = usePitchPicks(lead.id)
  const scoreWhy = explainScore(lead)
  const leadScore = scoreWhy.checked ? scoreWhy.score : null
  const solutions = audit?.auditData?.solutions ?? opp?.recommendedServices ?? []

  const websiteState = audit?.summaryOnly
    ? { value: '…', sub: 'Loading the report', color: undefined }
    : report?.reachable
    ? { value: `${report.score}`, sub: `Grade ${report.grade}`, color: getScoreColor(report.score) }
    : report?.blocked
      ? { value: 'Protected', sub: `Online · ${report.blocked} blocks automated checks`, color: '#B45309' }
    : website && audit
      ? { value: 'Down', sub: 'Website does not load', color: '#DC2626' }
      : website
        ? { value: '—', sub: 'Not audited yet', color: undefined }
        : { value: 'None', sub: 'No website found', color: '#DC2626' }

  return (
    <div className="space-y-6">
      {/* Where and how to reach them */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div className="lg:col-span-2">
          <div className="relative isolate h-48 lg:h-full min-h-48 w-full rounded-lg overflow-hidden border border-(--border-subtle) bg-(--surface-raised)">
            {lead.latitude != null && lead.longitude != null ? (
              <PlaceMap lat={lead.latitude} lng={lead.longitude} label={lead.name} />
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-(--text-muted) p-6 text-center">
                No map position in the listing.
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-3 rounded-lg border border-(--border-subtle) bg-(--surface) px-4">
          <ContactRow
            label="Address"
            value={lead.address || lead.city || 'Not in the listing'}
            muted={!lead.address}
            actions={<a href={mapSearchUrl} target="_blank" rel="noopener noreferrer" className={actionLink}>Directions</a>}
          />
          <ContactRow
            label="Phone"
            value={phone || 'Not in the listing'}
            muted={!phone}
            actions={
              phone ? (
                <>
                  <a href={`tel:${phone}`} className={actionLink}>Call</a>
                  <a href={`https://wa.me/${phone.replace(/[^\d]/g, '')}`} target="_blank" rel="noopener noreferrer" className={actionLink}>WhatsApp</a>
                  <button onClick={() => copy(phone, 'phone')} className="text-(--text-muted) hover:text-(--text-primary) cursor-pointer">
                    {copied === 'phone' ? 'Copied' : 'Copy'}
                  </button>
                </>
              ) : undefined
            }
          />
          {editingWebsite ? (
            <WebsiteEditor
              lead={lead}
              onCancel={() => setEditingWebsite(false)}
              onSaved={() => {
                setEditingWebsite(false)
                onReanalyse?.()
              }}
            />
          ) : (
            <ContactRow
              label={lead.websiteSource === 'manual' ? 'Website (added by you)' : 'Website'}
              value={
                website ? (
                  <a href={website} target="_blank" rel="noopener noreferrer" className={cn(actionLink, 'font-medium')}>
                    {website.replace(/^https?:\/\//, '').replace(/\/$/, '')}
                  </a>
                ) : (
                  'No website found'
                )
              }
              muted={!website}
              actions={
                <button onClick={() => setEditingWebsite(true)} className={actionLink}>
                  {website ? 'Change' : 'Add website'}
                </button>
              }
            />
          )}
          <ContactRow
            label="Email"
            value={lead.contactEmail || 'Not found on the website or listing'}
            muted={!lead.contactEmail}
            actions={
              lead.contactEmail ? (
                <>
                  <a href={`mailto:${lead.contactEmail}`} className={actionLink}>Email</a>
                  <button onClick={() => copy(lead.contactEmail!, 'email')} className="text-(--text-muted) hover:text-(--text-primary) cursor-pointer">
                    {copied === 'email' ? 'Copied' : 'Copy'}
                  </button>
                </>
              ) : undefined
            }
          />
          {lead.google && !lead.google.notFound && (
            <ContactRow
              label="On Google"
              value={
                <span>
                  {typeof lead.google.rating === 'number'
                    ? `★ ${lead.google.rating.toFixed(1)} · ${lead.google.reviewCount ?? 0} reviews`
                    : 'Listed, no rating yet'}
                  {lead.google.businessStatus && lead.google.businessStatus !== 'OPERATIONAL' && (
                    <span className="ml-2 text-xs text-amber-700 dark:text-amber-300">
                      {lead.google.businessStatus === 'CLOSED_PERMANENTLY' ? 'Closed permanently' : 'Temporarily closed'}
                    </span>
                  )}
                  {lead.google.hours && lead.google.hours.length > 0 && (
                    <details className="mt-1 font-normal">
                      <summary className="text-xs text-(--text-secondary) cursor-pointer">Opening hours</summary>
                      <ul className="mt-1 text-xs text-(--text-secondary) space-y-0.5">
                        {lead.google.hours.map((line) => <li key={line}>{line}</li>)}
                      </ul>
                    </details>
                  )}
                </span>
              }
              actions={
                lead.google.mapsUrl ? (
                  <a href={lead.google.mapsUrl} target="_blank" rel="noopener noreferrer" className={actionLink}>Google Maps</a>
                ) : undefined
              }
            />
          )}
          {lead.socialLinks && Object.keys(lead.socialLinks).length > 0 && (
            <ContactRow
              label="Social"
              value={
                <span className="flex flex-wrap gap-x-3 gap-y-1">
                  {Object.entries(lead.socialLinks).map(([platform, url]) => (
                    <a key={platform} href={url} target="_blank" rel="noopener noreferrer" className={cn(actionLink, 'capitalize')}>
                      {platform}
                    </a>
                  ))}
                </span>
              }
            />
          )}
        </div>
      </div>

      {/* Two numbers that matter */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4">
          <p className="text-xs text-(--text-muted)">Lead score</p>
          {leadScore === null ? (
            <>
              <p className="mt-1 text-2xl font-semibold text-(--text-muted)">–</p>
              <p className="mt-1 text-xs text-(--text-muted)">Check the website to score it</p>
            </>
          ) : (
            <>
              <p className="mt-1 text-2xl font-semibold" style={{ color: getScoreColor(leadScore) }}>
                {leadScore}<span className="text-sm font-normal text-(--text-muted)"> /100</span>
              </p>
              <ScoreWhy lines={scoreWhy.lines} />
            </>
          )}
        </div>
        <div className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4">
          <p className="text-xs text-(--text-muted)">Website health</p>
          <p className="mt-1 text-2xl font-semibold" style={{ color: websiteState.color }}>
            {websiteState.value}
            {report?.reachable && <span className="text-sm font-normal text-(--text-muted)"> /100</span>}
          </p>
          <p className="mt-1 text-xs text-(--text-muted)">
            {websiteState.sub}
            {report?.reachable && onNavigateTab && (
              <>
                {' · '}
                <button onClick={() => onNavigateTab('audit')} className={actionLink}>Full audit</button>
              </>
            )}
          </p>
        </div>
      </div>

      {/* What to pitch */}
      <section>
        <div className="mb-3">
          <h3 className="text-base font-semibold text-(--text-primary)">What to pitch</h3>
          <p className="text-xs text-(--text-muted)">Only from problems our audit found on their listing and website. Tap one to see why. Tick the ones to offer: the email and WhatsApp message will cover only those.</p>
        </div>
        {audit || opp ? (
          <SolutionsList
            items={solutions}
            isPicked={(s) => picks.some((p) => p.key === `fix:${s.id ?? s.service}`)}
            onPick={(s) => togglePick(lead.id, { key: `fix:${s.id ?? s.service}`, service: s.service, problem: s.detectedProblem })}
            emptyText="The audit found nothing significant to fix. Talk to the owner about their plans before pitching."
          />
        ) : (
          <div className="rounded-md bg-(--surface-raised) px-3 py-3 text-sm text-(--text-muted) flex flex-wrap items-center justify-between gap-2">
            <span>Suggestions appear once the website check has run.</span>
            {onNavigateTab && (
              <button onClick={() => onNavigateTab('audit')} className={cn(actionLink, 'font-medium')}>Run the check</button>
            )}
          </div>
        )}
      </section>

      <IndustrySolutions lead={lead} />

      <ReportLink lead={lead} />

      {/* Next step */}
      {onNavigateTab && (
        <div className="rounded-lg bg-(--primary-soft) p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-(--primary-deep) dark:text-(--primary)">Next step</p>
            <p className="text-sm font-medium text-(--text-primary)">
              {picks.length ? `Pitch: ${picks.map((p) => p.service).join(', ')}` : opp?.recommendedNextAction?.action ||
                (solutions.length ? `Contact them about: ${solutions[0].service.toLowerCase()}` : 'Write to the owner')}
            </p>
          </div>
          <Button size="sm" onClick={() => onNavigateTab('outreach')} className="shrink-0">
            Write outreach
          </Button>
        </div>
      )}

      <RepliesBox lead={lead} />

      {(lead.pipelineStage !== 'discovery' || lead.outreachStatus === 'sent' || lead.followUp || lead.outcome) && <FollowUpBox lead={lead} />}

      <NotesBox lead={lead} />

      {/* Pipeline */}
      <section className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4">
        <div className="flex items-center justify-between mb-3">
          <p className="text-sm font-semibold text-(--text-primary)">Pipeline stage</p>
          <span className="text-xs font-medium text-(--primary-deep) dark:text-(--primary)">{getPipelineLabel(lead.pipelineStage)}</span>
        </div>
        <StageStepper
          current={lead.pipelineStage}
          onAdvance={(nextStage) => updateLeadStore(lead.id, { pipelineStage: nextStage })}
        />
      </section>
    </div>
  )
}

// ============================================================
// Tab: Digital Audit
// ============================================================

function DigitalAuditTab({ lead }: { lead: Lead }) {
  const updateLead = useAppStore((s) => s.updateLead)
  const addNotification = useAppStore((s) => s.addNotification)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  useEffect(() => () => abortRef.current?.abort(), [])

  const audit = lead.audit
  const report = audit?.auditData?.websiteAudit ?? null
  const website = lead.websiteUrl || lead.website || ''

  const stop = () => {
    abortRef.current?.abort()
    abortRef.current = null
    setRunning(false)
  }

  /** Re-runs the audit on the live site and folds the fresh row into the store. */
  const handleRun = async () => {
    setRunning(true)
    setError(null)
    try {
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      const saved = (await runAudit(lead.id, controller.signal)) as unknown as Record<string, any>
      const fresh: DigitalAudit = {
        id: saved.id,
        leadId: saved.lead_id ?? lead.id,
        workspaceId: saved.workspace_id ?? '',
        websiteExists: saved.website_exists ?? 'unknown',
        httpsEnabled: saved.https_enabled ?? 'unknown',
        mobileIndicator: saved.mobile_indicator ?? 'unknown',
        bookingDetected: saved.booking_detected ?? 'unknown',
        orderingDetected: saved.ordering_detected ?? 'unknown',
        contactFormDetected: saved.contact_form_detected ?? 'unknown',
        socialPresenceDetected: saved.social_presence_detected ?? 'unknown',
        digitalMaturityLevel: (saved.digital_maturity_level ?? 0) as DigitalMaturityLevel,
        auditScore: saved.audit_score ?? 0,
        auditData: saved.audit_data,
        evidence: saved.evidence ?? [],
        createdAt: saved.created_at,
        updatedAt: saved.updated_at,
      }
      updateLead(lead.id, { audit: fresh })
      const health = fresh.auditData?.websiteHealthScore
      addNotification({
        type: 'lead',
        title: 'Website audit complete',
        message:
          health !== null && health !== undefined
            ? `${lead.name}: ${health}/100 (grade ${fresh.auditData?.websiteGrade}).`
            : `${lead.name}: no working website found.`,
      })
    } catch (err: unknown) {
      if ((err as Error)?.name === 'AbortError') return // stopped by the user
      setError(err instanceof Error ? err.message : 'The audit could not be completed.')
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-(--text-primary)">Website audit</h3>
          <p className="text-xs text-(--text-muted) max-w-md">
            {website
              ? 'Design, mobile, speed, security, SEO, content, enquiries and accessibility — checked on the live site, plus Google’s phone speed test.'
              : 'No website is on record. Add one in the business details, or run the check to look again.'}
          </p>
        </div>
        {running ? (
          <Button size="sm" variant="outline" onClick={stop} className="shrink-0">Stop</Button>
        ) : (
          <Button size="sm" variant={audit ? 'outline' : 'default'} onClick={handleRun} className="shrink-0">
            {audit ? 'Run again' : 'Run audit'}
          </Button>
        )}
      </div>

      {running && (
        <div className="rounded-md bg-(--surface-raised) px-3 py-3 text-sm text-(--text-secondary) flex items-center gap-3">
          <span className="h-4 w-4 rounded-full border-2 border-(--primary) border-t-transparent animate-spin shrink-0" />
          Loading the website and running Google’s phone test. This can take up to a minute.
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-md bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400">{error}</p>
      )}

      {!audit && !running ? (
        <div className="rounded-lg border border-dashed border-(--border) px-4 py-10 text-center">
          <p className="text-sm font-medium text-(--text-primary)">Not audited yet</p>
          <p className="mx-auto mt-1 max-w-sm text-xs text-(--text-muted)">
            Run the audit to get a score for each area, every problem with how to fix it, and what to pitch.
          </p>
        </div>
      ) : audit?.summaryOnly ? (
        <div className="rounded-md bg-(--surface-raised) px-3 py-3 text-sm text-(--text-secondary) flex items-center gap-3">
          <span className="h-4 w-4 rounded-full border-2 border-(--primary) border-t-transparent animate-spin shrink-0" />
          Loading the saved report…
        </div>
      ) : report ? (
        <WebsiteAuditReportView report={report} />
      ) : audit ? (
        <div className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4">
          <p className="text-sm font-semibold text-(--text-primary)">No website found</p>
          <p className="mt-1 text-sm text-(--text-secondary)">
            The OpenStreetMap listing has no website, and none was found under the business name. Customers who search for{' '}
            {lead.name} online find nothing beyond the map listing.
          </p>
        </div>
      ) : null}
    </div>
  )
}

// ============================================================
// Tab: Outreach (AI-Tailored)
// ============================================================
function OutreachTab({ lead, onNavigateOverview }: { lead: Lead; onNavigateOverview?: () => void }) {
  const updateLeadStore = useAppStore((s) => s.updateLead)
  const updateLeadOutreachStore = useAppStore((s) => s.updateLeadOutreach)

  const firstMsg = lead.outreachMessages?.[0]
  const [subject, setSubject] = useState(() => lead.outreachSubject ?? firstMsg?.subject ?? '')
  const [body, setBody] = useState(() => lead.outreachBody ?? firstMsg?.body ?? '')
  // The saved-list copy and the search-result copy of a lead can differ for a
  // while; take the business email from whichever has it (the map shows the
  // search-result one).
  const searchCopyEmail = useAppStore((s) => s.discoveryResults.find((l) => l.id === lead.id)?.contactEmail)
  const businessEmail = lead.contactEmail || searchCopyEmail || ''
  const [recipientEmail, setRecipientEmail] = useState(() => businessEmail)
  // The business's email often arrives after the tab opens (the background
  // contact search or Analyse finds it). Fill it in then, unless the user has
  // already typed an address of their own.
  const typedEmailRef = useRef(false)
  useEffect(() => {
    if (businessEmail && !typedEmailRef.current) setRecipientEmail(businessEmail)
  }, [businessEmail])
  const [isRegenerating, setIsRegenerating] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [sentSuccess, setSentSuccess] = useState(false)
  const [savedSuccess, setSavedSuccess] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lastSyncedOutreachRef = useRef<string | null>(null)
  const lastSyncedEmailRef = useRef<string | undefined>(lead.contactEmail)

  useEffect(() => {
    const nextSubject = lead.outreachSubject ?? firstMsg?.subject ?? ''
    const nextBody = lead.outreachBody ?? firstMsg?.body ?? ''
    const syncKey = [lead.id, lead.outreachGeneratedAt ?? '', firstMsg?.id ?? '', nextSubject, nextBody].join('|')
    if ((!nextSubject && !nextBody) || lastSyncedOutreachRef.current === syncKey) return
    setSubject(nextSubject); setBody(nextBody)
    lastSyncedOutreachRef.current = syncKey
  }, [lead.id, lead.outreachGeneratedAt, lead.outreachSubject, lead.outreachBody, firstMsg?.id, firstMsg?.subject, firstMsg?.body])

  useEffect(() => {
    if (!lead.contactEmail || lead.contactEmail === lastSyncedEmailRef.current) return
    setRecipientEmail(lead.contactEmail)
    lastSyncedEmailRef.current = lead.contactEmail
  }, [lead.contactEmail])

  const plan = usePlan()
  const aiAllowed = canUseAiWriting(plan)
  const [writingByHand, setWritingByHand] = useState(false)
  const picks = usePitchPicks(lead.id)
  const [language, setLanguage] = useOutreachLanguage()
  const [followPlan, setFollowPlan] = useState<FollowUpPlan | null>(null)
  const pickedForDraftRef = useRef<string | null>(null)
  const picksChanged = pickedForDraftRef.current !== null && pickedForDraftRef.current !== pickSig(picks)

  const handleRegenerate = async () => {
    setIsRegenerating(true); setError(null); setSentSuccess(false)
    try {
      const generated = await generateOutreach(lead.id, undefined, picks.map(({ service, problem }) => ({ service, problem })), language)
      pickedForDraftRef.current = pickSig(picks)
      setFollowPlan(null)
      const nextSubject = generated.subject ?? ''; const nextBody = generated.body ?? ''
      const generatedAt = generated.generatedAt ?? new Date().toISOString()
      if (!nextBody.trim()) throw new Error('AI did not return an outreach message.')
      setSubject(nextSubject); setBody(nextBody)
      updateLeadStore(lead.id, { outreachSubject: nextSubject, outreachBody: nextBody, outreachStatus: 'draft', outreachGeneratedAt: generatedAt, lastError: null })
      updateLeadOutreachStore(lead.id, { ...generated, subject: nextSubject, body: nextBody, status: 'draft', generatedAt })
    } catch (e) { setError(e instanceof Error ? e.message : 'AI generation failed') }
    finally { setIsRegenerating(false) }
  }

  const handleSend = async () => {
    if (!body.trim()) return
    if (!recipientEmail.trim()) { setError('Add the recipient email address before sending.'); return }
    if (followPlan?.enabled && followPlan.steps.some((s) => s.body.trim().length < 10)) {
      setError('Each follow-up needs at least 10 characters, or turn automatic follow-ups off.'); return
    }
    setIsSending(true); setError(null)
    try {
      const result = await sendOutreach(lead.id, { subject, body, status: 'sent' }, recipientEmail,
        followPlan ? (followPlan.enabled ? followPlan.steps : []) : undefined)
      setSentSuccess(true)
      updateLeadStore(lead.id, { outreachStatus: 'sent', outreachSentAt: new Date().toISOString(), sequence: result?.sequence ?? undefined })
      setTimeout(() => setSentSuccess(false), 3000)
    } catch (e) { setError(e instanceof Error ? e.message : 'Send failed') }
    finally { setIsSending(false) }
  }

  const handleSaveDraft = async () => {
    setIsSaving(true); setError(null)
    try {
      await saveDraft(lead.id, { subject, body, status: 'draft' })
      setSavedSuccess(true)
      updateLeadStore(lead.id, { outreachSubject: subject, outreachBody: body, outreachStatus: 'draft' })
      setTimeout(() => setSavedSuccess(false), 2000)
    } catch (e) { setError(e instanceof Error ? e.message : 'Save failed') }
    finally { setIsSaving(false) }
  }

  const [isDiscarding, setIsDiscarding] = useState(false)
  const handleDiscard = async () => {
    if (!confirm(`Discard this draft for ${lead.name}? You can generate or write a new one afterwards.`)) return
    setIsDiscarding(true); setError(null)
    try {
      await discardDraft(lead.id)
      setSubject(''); setBody(''); setWritingByHand(false)
      lastSyncedOutreachRef.current = null
      updateLeadStore(lead.id, { outreachSubject: '', outreachBody: '', outreachStatus: undefined, outreachMessages: [] })
    } catch (e) { setError(e instanceof Error ? e.message : 'The draft could not be discarded') }
    finally { setIsDiscarding(false) }
  }

  const hasContent = !!(body.trim())

  return (
    <div className="space-y-4">
      {/* Intelligence summary badge */}
      <div className="px-3.5 py-2.5 rounded-lg bg-(--primary-soft) text-sm">
        <p className="text-(--text-secondary)">
          Written for <strong className="text-(--text-primary) font-semibold">{lead.name}</strong> from what the audit found. Read it before sending.
        </p>
      </div>

      {error && (
        <div className="flex items-center gap-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/60 rounded-lg px-3 py-2">
          {error}
        </div>
      )}

      <RepliesBox lead={lead} />

      <FollowUpStatus lead={lead} />

      <PicksBar picks={picks} leadId={lead.id} changed={picksChanged && aiAllowed} onOverview={onNavigateOverview} />

      {aiAllowed && (
        <label className="flex items-center gap-2 text-xs text-(--text-secondary)">
          AI writes in
          <select value={language} onChange={(e) => setLanguage(e.target.value as OutreachLanguage)}
            className="rounded-md border border-(--border-subtle) bg-(--surface) px-2 py-1 text-xs text-(--text-primary)">
            {OUTREACH_LANGUAGES.map((l) => <option key={l}>{l}</option>)}
          </select>
          <span className="text-(--text-muted)">Press Generate or Regenerate to use it.</span>
        </label>
      )}

      {lead.isPreparing ? (
        <div className="space-y-2">
          <div className="h-7 bg-zinc-200 dark:bg-zinc-700 animate-pulse rounded" />
          <div className="h-32 bg-zinc-200 dark:bg-zinc-700 animate-pulse rounded" />
        </div>
      ) : hasContent || writingByHand ? (
        <div className="space-y-3">
          {/* Recipient */}
          <div>
            <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Recipient Email</label>
            <div className="flex items-center gap-2">
              
              <input
                type="email"
                value={recipientEmail}
                onChange={(e) => { typedEmailRef.current = true; setRecipientEmail(e.target.value) }}
                placeholder="business@example.com"
                className="flex-1 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 outline-none focus:ring-2 focus:ring-(--primary)"
              />
            </div>
          </div>
          {/* Subject */}
          <div>
            <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block">Subject</label>
            <input
              type="text" value={subject} onChange={(e) => setSubject(e.target.value)}
              className="w-full text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 outline-none focus:ring-2 focus:ring-(--primary)"
            />
          </div>
          {/* Body */}
          <Textarea
            value={body} onChange={(e) => setBody(e.target.value)}
            className="text-sm min-h-40" placeholder="Outreach message body…"
          />
          {lead.outreachStatus !== 'sent' && (
            <FollowUpPlanner lead={lead} aiFollowUp={firstMsg?.followUp} plan={followPlan} onChange={setFollowPlan} />
          )}
          {/* Actions */}
          <div className="flex items-center gap-2 flex-wrap">
            {aiAllowed && (
              <Button onClick={handleRegenerate} isLoading={isRegenerating} variant="outline" size="sm" className="gap-1.5">
                Regenerate
              </Button>
            )}
            <Button onClick={handleSend} isLoading={isSending} size="sm" className="gap-1.5">
              {sentSuccess ? <>Sent!</> : <>Send</>}
            </Button>
            <Button onClick={handleSaveDraft} isLoading={isSaving} variant="outline" size="sm" className="gap-1.5">
              {savedSuccess ? <>Saved</> : <>Save Draft</>}
            </Button>
            {lead.outreachStatus !== 'sent' && (
              <Button
                onClick={handleDiscard}
                isLoading={isDiscarding}
                variant="ghost"
                size="sm"
                className="ml-auto text-red-600 dark:text-red-400 hover:bg-red-500/10"
              >
                Discard draft
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-lg border-2 border-dashed border-zinc-200 dark:border-zinc-700 px-4 py-6 text-center">
          
          {aiAllowed ? (
            <>
              <p className="text-xs text-(--text-muted)">
                The AI writes this email from the audit findings for this business.
              </p>
              <Button onClick={handleRegenerate} isLoading={isRegenerating} size="sm" className="mt-3 gap-1.5">
                Generate with AI
              </Button>
            </>
          ) : (
            <>
              <p className="text-xs text-(--text-muted) max-w-sm mx-auto">
                AI-written emails are not part of the {plan?.name ?? 'Freelancer'} plan. Write your own email and send it from here, or upgrade to Freelancer Pro.
              </p>
              <div className="mt-3 flex items-center justify-center gap-2 flex-wrap">
                <Button onClick={() => setWritingByHand(true)} size="sm">Write email</Button>
                <a href="/pricing" className="text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline">See plans</a>
              </div>
            </>
          )}
        </div>
      )}

      <WhatsAppOutreach key={`${lead.id}:${firstMsg?.whatsappBody ? 'ai' : 'plain'}`} lead={lead} aiVariant={firstMsg?.whatsappBody} />

      <CallScript lead={lead} />
    </div>
  )
}

// ============================================================
// Tab: Activity (Outcome Events)
// ============================================================
function ActivityTab({ lead }: { lead: Lead }) {
  const events = lead.outcomeEvents ?? []
  if (events.length === 0) {
    return (
      <div className="rounded-xl border-2 border-dashed border-zinc-200 dark:border-zinc-700 px-4 py-10 text-center">
        
        <p className="text-sm font-medium text-zinc-400">No events recorded yet</p>
        <p className="text-xs text-zinc-400 mt-1">Events are logged as the lead progresses through the pipeline.</p>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <p className="text-xs font-bold text-zinc-500 uppercase tracking-wide mb-3">{events.length} Events</p>
      {events.map((event) => {
        return (
          <div key={event.id} className="flex items-start gap-3 py-2.5 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700">
            
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200 capitalize">{event.eventType.replace(/_/g, ' ')}</p>
              {event.notes && <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">{event.notes}</p>}
              <p className="text-[10px] text-zinc-400 mt-1">{new Date(event.eventDate).toLocaleDateString()} · {event.source.replace(/_/g, ' ')}</p>
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ============================================================
// Tab definitions
// ============================================================
type TabId = 'overview' | 'audit' | 'outreach' | 'activity'

const TABS: { id: TabId; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'audit', label: 'Digital Audit' },
  { id: 'outreach', label: 'Outreach' },
  { id: 'activity', label: 'Activity' },
]


// ============================================================
// Main Lead Detail Panel
// ============================================================
export function LeadDetailPanel() {
  const selectedLeadId = useAppStore((s) => s.selectedLeadId)
  const setSelectedLeadId = useAppStore((s) => s.setSelectedLeadId)
  const updateLeadStore = useAppStore((s) => s.updateLead)
  const addProposal = useAppStore((s) => s.addProposal)
  const leads = useAppStore((s) => s.leads)
  const discoveryResults = useAppStore((s) => s.discoveryResults)
  const [activeTab, setActiveTab] = useState<TabId>('overview')

  const lead = useMemo(
    () =>
      leads.find((l) => l.id === selectedLeadId) ??
      discoveryResults.find((l) => l.id === selectedLeadId) ??
      null,
    [leads, discoveryResults, selectedLeadId]
  )

  const prepAbortRef = useRef<AbortController | null>(null)

  /**
   * Audit + contact details + outreach draft for one business. Stoppable: the
   * request is cancelled in the browser (the server may still finish and save,
   * which shows up next time the business is opened).
   */
  const startAnalysis = (id: string, force: boolean) => {
    prepAbortRef.current?.abort()
    const controller = new AbortController()
    prepAbortRef.current = controller
    updateLeadStore(id, { isPreparing: true, lastError: undefined })
    prepareLead(id, force, controller.signal)
      .then((result) => {
        updateLeadStore(id, { ...result.lead, isPreparing: false })
        if (result.proposalContent) {
          addProposal({
            id: `ai-${id}`,
            leadId: id,
            workspaceId: '',
            title: result.proposalTitle || `Proposal — ${result.lead.name}`,
            content: result.proposalContent,
            status: 'draft',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })
        }
        if (result.partialError) console.warn('[Prepare] Partial error:', result.partialError)
      })
      .catch((err) => {
        if ((err as Error)?.name === 'AbortError') return
        console.error('[Prepare] Failed:', err)
        updateLeadStore(id, { isPreparing: false, lastError: err instanceof Error ? err.message : 'Analysis failed' })
      })
      .finally(() => {
        if (prepAbortRef.current === controller) prepAbortRef.current = null
      })
  }

  const stopAnalysis = (id: string) => {
    prepAbortRef.current?.abort()
    prepAbortRef.current = null
    updateLeadStore(id, { isPreparing: false })
  }

  // The lead lists load without the full website report (it is several KB per lead);
  // fetch it once this business is opened.
  const needsFullAudit = !!lead?.audit?.summaryOnly
  useEffect(() => {
    const id = lead?.id
    if (!id || !needsFullAudit) return
    let cancelled = false
    fetchLead(id)
      .then((full) => {
        if (!cancelled) updateLeadStore(id, { audit: full.audit })
      })
      .catch((err: unknown) => {
        console.warn('[LeadDetailPanel] Could not load the full report:', err)
        // Show what the summary has rather than a spinner that never ends.
        if (!cancelled && lead?.audit) updateLeadStore(id, { audit: { ...lead.audit, summaryOnly: false } })
      })
    return () => { cancelled = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead?.id, needsFullAudit])

  // Closing the panel or switching business cancels a running analysis.
  useEffect(() => {
    const id = lead?.id
    return () => {
      if (id && prepAbortRef.current) stopAnalysis(id)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead?.id])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedLeadId(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [setSelectedLeadId])

  if (!selectedLeadId) return null

  return (
    <div
      className="fixed inset-0 z-1100 bg-black/50 flex items-stretch sm:items-center justify-center p-0 sm:p-6 overflow-y-auto"
      onClick={() => setSelectedLeadId(null)}
    >
      <div
        className="relative w-full max-w-5xl sm:my-auto bg-(--surface) text-(--text-primary) rounded-none sm:rounded-lg sm:border border-(--border-subtle) shadow-2xl overflow-hidden flex flex-col h-dvh sm:h-auto max-h-dvh sm:max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 bg-(--surface) border-b border-(--border-subtle) px-4 sm:px-6 py-3 sm:py-4">
          {!lead ? (
            <div className="flex items-center justify-between">
              <div className="space-y-2"><Skeleton className="h-5 w-48" /><Skeleton className="h-4 w-32" /></div>
              <button
                onClick={() => setSelectedLeadId(null)}
                className="h-9 px-3 flex items-center justify-center rounded-xl text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 shrink-0 cursor-pointer"
              >
                Close
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2 mb-3 sm:mb-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="hidden sm:flex h-11 w-11 rounded-lg bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary) items-center justify-center text-lg font-semibold shrink-0">
                    {(lead.name || '?').charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base sm:text-lg font-semibold text-(--text-primary) leading-snug line-clamp-2">{lead.name}</h2>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5">
                      <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary) whitespace-nowrap">
                        {getCategoryLabel(lead.category)}
                      </span>
                      <p className="text-xs text-(--text-muted)">{placeLine(lead)}</p>
                      {lead.score > 0 && (
                        <span
                          className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                          style={{ color: getScoreColor(lead.score), background: `${getScoreColor(lead.score)}20` }}
                        >
                          Score {lead.score}/100
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 ml-3">
                  <SaveButton lead={lead} size="md" />
                  {lead.isPreparing ? (
                    <Button size="sm" variant="outline" onClick={() => stopAnalysis(lead.id)} className="h-9 px-3 sm:px-4 text-xs font-semibold">
                      Stop
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      onClick={() => startAnalysis(lead.id, true)}
                      className="h-9 px-3 sm:px-4 text-xs font-semibold bg-(--primary) hover:bg-(--primary-hover) text-[#0F1A14]"
                    >
                      {lead.audit ? 'Analyse again' : 'Analyse'}
                    </Button>
                  )}
                  <button
                    onClick={() => setSelectedLeadId(null)}
                    aria-label="Close"
                    className="h-10 w-10 sm:w-auto sm:px-3 -mr-1 sm:mr-0 flex items-center justify-center rounded-md text-xs font-medium hover:bg-(--surface-raised) text-(--text-secondary) hover:text-(--text-primary) transition-colors shrink-0 cursor-pointer"
                  >
                    <Icon name="close" size={20} className="sm:hidden" />
                    <span className="hidden sm:inline">Close</span>
                  </button>
                </div>
              </div>

              {/* Tab Bar */}
              <div className="flex items-center gap-1 p-1 bg-(--surface-raised) rounded-md border border-(--border-subtle) w-full sm:w-fit overflow-x-auto [scrollbar-width:none]">
                {TABS.map(({ id, label }) => (
                  <button
                    key={id}
                    onClick={() => setActiveTab(id)}
                    className={cn(
                      'flex items-center gap-2 px-3.5 h-9 rounded text-xs font-medium whitespace-nowrap transition-colors shrink-0 cursor-pointer',
                      activeTab === id
                        ? 'bg-(--surface) text-(--text-primary) border border-(--border-subtle)'
                        : 'text-(--text-secondary) hover:text-(--text-primary)'
                    )}
                  >
                    
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {!lead ? (
            <div className="space-y-4">{[...Array(4)].map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
          ) : (
            <>
              {/* Preparation / error banners */}
              <AnimatePresence>
                {lead.isPreparing && (
                  <motion.div key="prep-banner" className="mb-4">
                    <PreparationBanner lead={lead} />
                  </motion.div>
                )}
              </AnimatePresence>
              {lead.lastError && !lead.isPreparing && (
                <div role="alert" className="text-sm text-amber-800 dark:text-amber-300 bg-amber-500/10 rounded-md px-3 py-2 mb-4">
                  {lead.lastError}
                </div>
              )}

              {/* Tab Content */}
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.15 }}
                >
                  {activeTab === 'overview' && <OverviewTab lead={lead} onNavigateTab={setActiveTab} onReanalyse={() => startAnalysis(lead.id, true)} />}
                  {activeTab === 'audit' && <DigitalAuditTab lead={lead} />}
                  {activeTab === 'outreach' && <OutreachTab key={lead.id} lead={lead} onNavigateOverview={() => setActiveTab('overview')} />}
                  {activeTab === 'activity' && <ActivityTab lead={lead} />}
                </motion.div>
              </AnimatePresence>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/** "Why this score": each criterion's share of the lead score. */
function ScoreWhy({ lines }: { lines: ScoreLine[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-1">
      <button type="button" onClick={() => setOpen((v) => !v)} className="text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline cursor-pointer" aria-expanded={open}>
        {open ? 'Hide' : 'Why this score'}
      </button>
      {open && (
        <ul className="mt-2 space-y-1">
          {lines.map((l) => (
            <li key={l.id} className="flex items-baseline justify-between gap-2 text-xs">
              <span className={l.value === null || l.points === 0 ? 'text-(--text-muted)' : 'text-(--text-primary)'}>{l.label}</span>
              <span className="shrink-0 tabular-nums text-(--text-muted)">{l.value === null ? 'not checked' : `+${l.points}`}</span>
            </li>
          ))}
          <li className="pt-1">
            <Link to="/app/settings" className="text-xs text-(--text-muted) hover:underline">Change the criteria in Settings</Link>
          </li>
        </ul>
      )}
    </div>
  )
}

const pickSig = (picks: PitchPick[]) => picks.map((p) => p.key).sort().join('|')

/** What the email will offer: the items ticked under "What to pitch". */
function PicksBar({ picks, leadId, changed, onOverview }: { picks: PitchPick[]; leadId: string; changed: boolean; onOverview?: () => void }) {
  if (!picks.length) {
    return (
      <p className="text-xs text-(--text-muted)">
        Tip: tick items under <strong>What to pitch</strong>{onOverview && <> (<button type="button" onClick={onOverview} className="underline cursor-pointer">Overview</button>)</>} to choose exactly what this email offers.
      </p>
    )
  }
  return (
    <div className="rounded-lg border border-(--primary)/40 bg-(--primary-soft) px-3 py-2.5 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-(--primary-deep) dark:text-(--primary)">This message will pitch only:</p>
        <button type="button" onClick={() => clearPicks(leadId)} className="text-xs text-(--text-muted) hover:underline cursor-pointer">Clear</button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {picks.map((p) => (
          <span key={p.key} className="inline-flex items-center gap-1 rounded-md bg-(--surface) border border-(--border-subtle) px-2 py-0.5 text-xs">
            {p.service}
            <button type="button" onClick={() => togglePick(leadId, p)} aria-label={`Remove ${p.service}`} className="text-(--text-muted) hover:text-red-600 cursor-pointer">×</button>
          </span>
        ))}
      </div>
      {changed && <p className="text-xs text-amber-700 dark:text-amber-400">You changed the picks. Press Regenerate to rewrite the email.</p>}
    </div>
  )
}
