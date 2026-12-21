import * as React from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { Button, Skeleton } from '@/components/ui'
import { apiGet } from '@/api/client'
import { fetchLeads } from '@/api/businesses'
import { dueLabel, OUTCOME_LABELS } from '@/api/followups'
import { useAppStore } from '@/store/useAppStore'
import type { Lead } from '@/types'
import { cn } from '@/lib/utils'
import { usePlan, type PlanStatus } from '@/lib/usePlan'

interface DashboardSummaryResponse {
  metrics: { discovered: number; qualified: number; contacted: number; won: number }
  proposals: { total: number; statusCounts: Record<string, number> }
}

interface ActivityResponse {
  activities: Array<{ id: string; type: string; title: string; description?: string; timestamp: string; leadId?: string }>
}

/** Gaps the audit actually confirmed for a lead — nothing inferred. */
function confirmedGaps(lead: Lead): string[] {
  const a = lead.audit
  const gaps: string[] = []
  if (a?.websiteExists === 'not_detected' || (!a && !lead.website)) gaps.push('No website')
  if (a?.mobileIndicator === 'not_detected') gaps.push('Not mobile friendly')
  if (a?.bookingDetected === 'not_detected') gaps.push('No online booking')
  if (a?.contactFormDetected === 'not_detected') gaps.push('No contact form')
  if (a?.httpsEnabled === 'not_detected') gaps.push('No HTTPS')
  return gaps
}

function timeAgo(iso: string): string {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60); if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60); if (h < 24) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

export function DashboardPage() {
  const navigate = useNavigate()
  const userRole = useAppStore((s) => s.userRole)
  const setLeadsInStore = useAppStore((s) => s.setLeads)
  const setSelectedLeadId = useAppStore((s) => s.setSelectedLeadId)
  const plan = usePlan()

  React.useEffect(() => {
    if (userRole === 'admin') navigate('/admin', { replace: true })
  }, [userRole, navigate])

  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [summary, setSummary] = React.useState<DashboardSummaryResponse | null>(null)
  const [activities, setActivities] = React.useState<ActivityResponse['activities']>([])
  const [leads, setLeads] = React.useState<Lead[]>([])

  React.useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const [leadList, sum, act] = await Promise.all([
          fetchLeads({ summary: true }),
          apiGet<DashboardSummaryResponse>('/dashboard/summary').catch(() => null),
          apiGet<ActivityResponse>('/activity?limit=8').catch(() => ({ activities: [] })),
        ])
        if (!alive) return
        setLeads(leadList)
        setLeadsInStore(leadList)
        setSummary(sum)
        setActivities(act?.activities ?? [])
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Could not load your dashboard.')
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [setLeadsInStore])

  const checked = leads.filter((l) => !!l.audit).length
  const contacted = leads.filter((l) => l.outreachStatus === 'sent' || l.pipelineStage === 'contacted' || l.pipelineStage === 'client' || !!l.outcome).length

  // Follow-ups due in the next 7 days (overdue first), skipping deals already decided.
  const followUps = React.useMemo(() => {
    const horizon = Date.now() + 7 * 86_400_000
    return leads
      .filter((l) => l.followUp && Date.parse(l.followUp.dueAt) <= horizon && l.outcome?.type !== 'won' && l.outcome?.type !== 'lost')
      .sort((a, b) => Date.parse(a.followUp!.dueAt) - Date.parse(b.followUp!.dueAt))
  }, [leads])
  const won = summary?.metrics.won ?? leads.filter((l) => l.pipelineStage === 'client').length
  const proposals = summary?.proposals?.statusCounts ?? {}

  // Next up: businesses with confirmed gaps that have not been contacted yet, best score first.
  const nextUp = React.useMemo(
    () =>
      leads
        .filter((l) => l.outreachStatus !== 'sent' && confirmedGaps(l).length > 0)
        .sort((a, b) => (b.score || 0) - (a.score || 0))
        .slice(0, 6),
    [leads]
  )
  const notChecked = leads.filter((l) => !l.audit).length

  const steps = [
    { label: 'Found', value: leads.length, hint: 'Businesses saved from the map', to: '/app/leads', tone: 'bg-[#EAF7E4] text-[#15803D]' },
    { label: 'Checked', value: checked, hint: 'Websites audited', to: '/app/leads', tone: 'bg-[#E6F0FF] text-[#1D4ED8]' },
    { label: 'Contacted', value: contacted, hint: 'By email or WhatsApp', to: '/app/pipeline', tone: 'bg-[#FFF4D6] text-[#B45309]' },
    { label: 'Won', value: won, hint: 'Became clients', to: '/app/pipeline', tone: 'bg-[#EFEBFF] text-[#6D28D9]' },
  ]

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto w-full space-y-6 text-(--text-primary)">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-heading font-bold tracking-tight">Your clients pipeline</h1>
          <p className="text-sm text-(--text-secondary) mt-1">Find a business on the map, check its website, send the pitch.</p>
        </div>
        <Button onClick={() => navigate('/app/discover')} className="clay-btn-primary h-11 px-5 text-sm">
          Find businesses on the map
        </Button>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-(--danger)/25 bg-(--danger)/8 text-sm text-(--danger)">{error}</div>
      )}

      {/* Flow: Found → Checked → Contacted → Won */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {steps.map((s, i) => (
          <Link key={s.label} to={s.to} className="clay-raised rounded-2xl p-5 hover:-translate-y-0.5 transition-transform">
            <div className="flex items-center justify-between mb-4">
              <span className={cn('text-xs font-semibold px-2.5 py-1 rounded-full', s.tone)}>{i + 1}. {s.label}</span>
            </div>
            {loading ? <Skeleton className="h-9 w-16 rounded" /> : <p className="text-4xl font-heading font-bold tabular-nums">{s.value}</p>}
            <p className="text-xs text-(--text-muted) mt-1">{s.hint}</p>
          </Link>
        ))}
      </div>

      {followUps.length > 0 && (
        <section className="clay-raised rounded-2xl p-5 sm:p-6">
          <div className="mb-3">
            <h2 className="text-lg font-heading font-bold">Follow-ups due</h2>
            <p className="text-xs text-(--text-muted)">Businesses you contacted that are waiting on you, in the next 7 days.</p>
          </div>
          <ul className="divide-y divide-(--border-subtle)">
            {followUps.slice(0, 8).map((lead) => {
              const due = dueLabel(lead.followUp!.dueAt)
              return (
                <li key={lead.id}>
                  <button onClick={() => setSelectedLeadId(lead.id)} className="w-full flex items-center gap-3 py-3 text-left hover:bg-(--surface-hover) rounded-lg px-2 -mx-2 transition-colors">
                    <span className="flex-1 min-w-0">
                      <span className="block font-medium truncate">{lead.name}</span>
                      <span className="block text-xs text-(--text-muted) truncate">
                        {lead.outcome ? `${OUTCOME_LABELS[lead.outcome.type]} · ` : ''}{lead.followUp!.note || [lead.category, lead.city].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <span className={cn('shrink-0 text-xs font-medium', due.overdue ? 'text-amber-700 dark:text-amber-400' : 'text-(--text-secondary)')}>{due.text}</span>
                  </button>
                </li>
              )
            })}
          </ul>
          {followUps.length > 8 && <p className="mt-2 text-xs text-(--text-muted)">and {followUps.length - 8} more</p>}
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Next up */}
        <section className="lg:col-span-2 clay-raised rounded-2xl p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-lg font-heading font-bold">Ready to pitch</h2>
              <p className="text-xs text-(--text-muted)">Businesses with problems our audit confirmed, not contacted yet.</p>
            </div>
            <Link to="/app/leads" className="shrink-0 whitespace-nowrap text-xs font-medium text-(--primary) hover:underline">See all</Link>
          </div>

          {loading ? (
            <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}</div>
          ) : leads.length === 0 ? (
            <div className="text-center py-12">
              <p className="font-medium">No businesses yet</p>
              <p className="text-sm text-(--text-muted) mt-1 mb-5">Pick a category and an area on the map to start.</p>
              <Button onClick={() => navigate('/app/discover')} className="clay-btn-primary">Open the map</Button>
            </div>
          ) : nextUp.length === 0 ? (
            <p className="text-sm text-(--text-muted) py-10 text-center">
              {notChecked > 0
                ? `${notChecked} saved ${notChecked === 1 ? 'business has' : 'businesses have'} not been checked yet. Open one and run the website check.`
                : 'Nothing waiting — every business with confirmed gaps has been contacted.'}
            </p>
          ) : (
            <ul className="divide-y divide-(--border-subtle)">
              {nextUp.map((lead) => {
                const gaps = confirmedGaps(lead)
                return (
                  <li key={lead.id}>
                    <button
                      onClick={() => setSelectedLeadId(lead.id)}
                      className="w-full flex items-center gap-4 py-3.5 text-left hover:bg-(--surface-hover) rounded-xl px-2 -mx-2 transition-colors"
                    >
                      <span className="w-10 h-10 shrink-0 rounded-xl bg-(--primary-soft) text-(--primary) flex items-center justify-center font-semibold">
                        {(lead.name || '?').charAt(0).toUpperCase()}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block font-medium truncate">{lead.name}</span>
                        <span className="block text-xs text-(--text-muted) truncate capitalize">
                          {[lead.category, lead.city].filter(Boolean).join(' · ')}
                        </span>
                        <span className="mt-1.5 flex flex-wrap gap-1.5">
                          {gaps.slice(0, 3).map((g) => (
                            <span key={g} className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#FDECEA] text-[#A3271B]">{g}</span>
                          ))}
                        </span>
                      </span>
                      {lead.score > 0 && (
                        <span className="text-right shrink-0">
                          <span className="block text-xl font-heading font-bold text-(--primary) tabular-nums">{lead.score}</span>
                          <span className="block text-[10px] text-(--text-muted)">score</span>
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {/* Right column */}
        <div className="space-y-6">
          <PlanCard plan={plan} />

          <section className="clay-raised rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-heading font-bold">Proposals</h3>
              <Link to="/app/proposals" className="text-xs font-medium text-(--primary) hover:underline">Open</Link>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[['Draft', proposals.draft ?? 0], ['Sent', proposals.submitted ?? 0], ['Accepted', proposals.accepted ?? 0]].map(([l, v]) => (
                <div key={l as string} className="clay-inset rounded-xl py-3">
                  <p className="text-xl font-bold tabular-nums">{v}</p>
                  <p className="text-[11px] text-(--text-muted)">{l}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="clay-raised rounded-2xl p-5">
            <h3 className="font-heading font-bold mb-3">Recent activity</h3>
            {activities.length === 0 ? (
              <p className="text-sm text-(--text-muted) py-4">Nothing yet.</p>
            ) : (
              <ul className="space-y-3">
                {activities.slice(0, 6).map((a) => (
                  <li key={a.id} className="flex gap-3 text-sm">
                    <span className="mt-1.5 w-2 h-2 rounded-full bg-(--primary) shrink-0" />
                    <span className="min-w-0">
                      <span className="block truncate">{a.title}</span>
                      <span className="block text-xs text-(--text-muted)">{timeAgo(a.timestamp)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

/** What the workspace's plan includes and how much of this month is used. */
function PlanCard({ plan }: { plan: PlanStatus | null }) {
  if (!plan) {
    return <div className="clay-raised rounded-2xl p-5"><Skeleton className="h-24 w-full rounded" /></div>
  }
  const { limit, used, resetsAt } = plan.businesses
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0
  const full = limit !== null && used >= limit
  const resets = new Date(resetsAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  const rows: [string, boolean, string?][] = [
    ['Find businesses on the map', true],
    ['Website audit & score', true],
    ['Write and send emails yourself', true],
    ['AI-written emails & proposals', plan.features.aiWriting],
    ['Automatic follow-ups', plan.features.autoFollowUps ?? true],
    ['Replies caught in the app', plan.features.replyInbox ?? true],
    ['Results page', plan.features.analytics ?? true],
    ['Your own scoring criteria', plan.features.customScoring ?? true],
    ['Saved searches', true, `Up to ${plan.features.savedSearches ?? 30}`],
    ['Team seats', plan.features.team, plan.features.team ? (plan.seats.limit === null ? 'Unlimited' : `${plan.seats.used} of ${plan.seats.limit}`) : undefined],
  ]

  return (
    <section className="clay-raised rounded-2xl p-5">
      <div className="flex items-center justify-between mb-4">
        <div>
          <p className="text-xs text-(--text-muted)">Your plan</p>
          <h3 className="font-heading font-bold">{plan.name}</h3>
        </div>
        <Link to="/app/billing" className="text-xs font-medium text-(--primary) hover:underline">{plan.plan === 'free' ? 'Upgrade' : 'Billing'}</Link>
      </div>

      {plan.renewal?.expiresAt && (
        <p className={cn('-mt-2 mb-4 text-xs', (plan.renewal.daysLeft ?? 99) <= 7 ? 'text-amber-700 dark:text-amber-300' : 'text-(--text-muted)')}>
          {(plan.renewal.daysLeft ?? 99) <= 7 ? 'Ends on' : 'Active until'} {new Date(plan.renewal.expiresAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
          {' · '}<Link to="/app/billing" className="font-medium underline underline-offset-2">Renew</Link>
        </p>
      )}
      <div className="mb-4">
        <div className="flex items-baseline justify-between text-sm mb-1.5">
          <span>New businesses this month</span>
          <span className="tabular-nums font-medium">{limit === null ? `${used} · unlimited` : `${used} / ${limit}`}</span>
        </div>
        {limit !== null && (
          <div className="h-2 rounded-full bg-(--surface-raised) overflow-hidden">
            <div className={cn('h-full rounded-full', full ? 'bg-(--danger)' : 'bg-(--primary)')} style={{ width: `${pct}%` }} />
          </div>
        )}
        <p className={cn('text-xs mt-1.5', full ? 'text-(--danger)' : 'text-(--text-muted)')}>
          {full ? `Used up. New businesses can be saved again from ${resets}.` : `Resets on ${resets}.`}
        </p>
      </div>

      <ul className="space-y-2 text-sm">
        {rows.map(([label, on, note]) => (
          <li key={label} className={cn('flex items-center gap-2.5', !on && 'text-(--text-muted)')}>
            <span className={cn('w-4 h-4 shrink-0 rounded-full flex items-center justify-center text-[10px] font-bold', on ? 'bg-(--primary-soft) text-(--primary-deep)' : 'bg-(--surface-raised) text-(--text-muted)')}>
              {on ? '✓' : '–'}
            </span>
            <span className="flex-1">{label}</span>
            {note && <span className="text-xs text-(--text-muted) tabular-nums">{note}</span>}
            {!on && <span className="text-[11px] text-(--text-muted)">Not in plan</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}
