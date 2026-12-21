/** Results: where businesses drop out of the funnel, and which types and cities win. */
import { useEffect, useMemo, useState } from 'react'
import { usePlan, hasFeature } from '@/lib/usePlan'
import { UpgradeNotice } from '@/components/ui/UpgradeNotice'
import { Link } from 'react-router-dom'
import { Skeleton } from '@/components/ui'
import { getAllLeads } from '@/lib/apiClient'
import { useAppStore } from '@/store/useAppStore'
import { FUNNEL_STEPS, funnelBy, funnelCounts, funnelDepth, pct, type FunnelRow } from '@/lib/funnel'
import { isSaved } from '@/components/leads/SaveButton'
import { catalogFor } from '@/lib/industrySolutions'
import { projectTotals } from '@/api/projects'
import { formatPrice } from '@/api/agency'
import { cn } from '@/lib/utils'

const RANGES = [
  { id: '30', label: 'Last 30 days', days: 30 },
  { id: '90', label: 'Last 90 days', days: 90 },
  { id: 'all', label: 'All time', days: null },
] as const

function Table({ title, rows, label }: { title: string; rows: FunnelRow[]; label: (k: string) => string }) {
  const [all, setAll] = useState(false)
  const shown = all ? rows : rows.slice(0, 8)
  return (
    <section className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4">
      <h3 className="text-sm font-semibold mb-3">{title}</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-(--text-muted)">
              <th className="font-medium pb-2 pr-3"></th>
              <th className="font-medium pb-2 px-2 text-right">Saved</th>
              <th className="font-medium pb-2 px-2 text-right">Contacted</th>
              <th className="font-medium pb-2 px-2 text-right">Reply rate</th>
              <th className="font-medium pb-2 px-2 text-right">Won</th>
              <th className="font-medium pb-2 pl-2 text-right">Win rate</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-(--border-subtle)">
            {shown.map((r) => {
              const reply = pct(r.replied, r.contacted)
              const win = pct(r.won, r.contacted)
              return (
                <tr key={r.key}>
                  <td className="py-2 pr-3 capitalize truncate max-w-48">{label(r.key)}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{r.saved}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{r.contacted}</td>
                  <td className="py-2 px-2 text-right tabular-nums text-(--text-secondary)">{reply === null ? '–' : `${reply}%`}</td>
                  <td className="py-2 px-2 text-right tabular-nums font-medium">{r.won}</td>
                  <td className={cn('py-2 pl-2 text-right tabular-nums font-semibold', win !== null && win >= 20 && 'text-emerald-700 dark:text-emerald-400')}>
                    {win === null ? '–' : `${win}%`}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {rows.length > 8 && (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-2 text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline cursor-pointer">
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
      <p className="mt-2 text-xs text-(--text-muted)">Rates are out of the businesses you contacted. A dash means none contacted yet.</p>
    </section>
  )
}

export function AnalyticsPage() {
  const allowed = hasFeature(usePlan(), 'analytics')
  if (!allowed) return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-3xl mx-auto w-full space-y-4 text-(--text-primary)">
      <h2 className="text-xl sm:text-2xl font-semibold">Results</h2>
      <UpgradeNotice title="See where businesses drop out">
        The Results page shows your funnel from found to client, the money you have won, and which business types and cities convert best. It is part of Freelancer Pro and every higher plan.
      </UpgradeNotice>
    </div>
  )
  return <AnalyticsContent />
}

function AnalyticsContent() {
  const leads = useAppStore((s) => s.leads)
  const setLeads = useAppStore((s) => s.setLeads)
  const [loading, setLoading] = useState(leads.length === 0)
  const [error, setError] = useState<string | null>(null)
  const [range, setRange] = useState<(typeof RANGES)[number]['id']>('all')

  useEffect(() => {
    getAllLeads().then(setLeads).catch((e) => setError(e instanceof Error ? e.message : 'Could not load results')).finally(() => setLoading(false))
  }, [setLeads])

  const inRange = useMemo(() => {
    // Only businesses on the Saved list (or already contacted): found-only ones aren't prospects yet.
    const saved = leads.filter((l) => isSaved(l) || funnelDepth(l) >= 2)
    const days = RANGES.find((r) => r.id === range)!.days
    if (days === null) return saved
    const since = Date.now() - days * 86_400_000
    return saved.filter((l) => {
      const t = Date.parse(l.savedAt ?? '')
      return Number.isNaN(t) || t >= since // no date: kept, rather than silently dropped
    })
  }, [leads, range])

  const counts = useMemo(() => funnelCounts(inRange), [inRange])
  const byType = useMemo(() => funnelBy(inRange, (l) => l.category), [inRange])
  const byCity = useMemo(() => funnelBy(inRange, (l) => l.city), [inRange])
  const money = useMemo(() => projectTotals(inRange.flatMap((l) => l.projects ?? [])), [inRange])
  const max = Math.max(1, counts[0])

  // The step that loses the most businesses, to say where to focus.
  const leak = useMemo(() => {
    let worst: { from: string; to: string; kept: number } | null = null
    for (let i = 1; i < counts.length; i++) {
      if (counts[i - 1] < 5) continue
      const kept = counts[i] / counts[i - 1]
      if (!worst || kept < worst.kept) worst = { from: FUNNEL_STEPS[i - 1].label, to: FUNNEL_STEPS[i].label, kept }
    }
    return worst
  }, [counts])

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto w-full space-y-5 text-(--text-primary)">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-semibold">Results</h2>
          <p className="text-sm text-(--text-secondary) mt-0.5">Where businesses drop out, and which types and cities turn into clients.</p>
        </div>
        <div className="flex rounded-md border border-(--border-subtle) overflow-hidden text-xs" role="group" aria-label="Time range">
          {RANGES.map((r) => (
            <button key={r.id} type="button" onClick={() => setRange(r.id)} aria-pressed={range === r.id}
              className={cn('px-3 py-1.5 cursor-pointer', range === r.id ? 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary) font-medium' : 'text-(--text-secondary) hover:bg-(--surface-raised)')}>
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 w-full rounded-lg" />)}</div>
      ) : error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>
      ) : counts[0] === 0 ? (
        <div className="rounded-lg border border-dashed border-(--border) p-8 text-center">
          <p className="font-medium">Nothing to show yet</p>
          <p className="text-sm text-(--text-muted) mt-1">Save businesses from Find, contact them, and record what happened under Follow-up.</p>
          <Link to="/app/discover" className="mt-3 inline-block text-sm font-medium text-(--primary) hover:underline">Find businesses</Link>
        </div>
      ) : (
        <>
          <section className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4 space-y-2.5">
            <h3 className="text-sm font-semibold">Funnel</h3>
            {FUNNEL_STEPS.map((s, i) => {
              const fromPrev = i > 0 ? pct(counts[i], counts[i - 1]) : null
              return (
                <div key={s.id} className="grid grid-cols-[8.5rem_1fr_auto] sm:grid-cols-[11rem_1fr_7rem] items-center gap-3">
                  <span className="text-sm text-(--text-secondary) truncate">{s.label}</span>
                  <span className="h-6 rounded bg-(--surface-raised) overflow-hidden">
                    <span className="block h-full rounded bg-(--primary)" style={{ width: `${Math.max(counts[i] ? 1.5 : 0, (100 * counts[i]) / max)}%`, opacity: 1 - i * 0.1 }} />
                  </span>
                  <span className="text-sm tabular-nums text-right">
                    <span className="font-semibold">{counts[i]}</span>
                    {fromPrev !== null && <span className="ml-1.5 text-xs text-(--text-muted)">{fromPrev}%</span>}
                  </span>
                </div>
              )
            })}
            <p className="text-xs text-(--text-muted) pt-1">
              The % is how many of the step above made it to this step.
              {leak && leak.kept < 1 && <> The biggest drop is from <strong>{leak.from}</strong> to <strong>{leak.to}</strong>: only {Math.round(leak.kept * 100)}% move on.</>}
            </p>
          </section>

          {money.length > 0 && (
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { label: 'Won in projects', v: (t: (typeof money)[number]) => t.value },
                { label: 'Received', v: (t: (typeof money)[number]) => t.paid },
                { label: 'Still owed', v: (t: (typeof money)[number]) => t.outstanding },
                { label: 'Monthly retainers', v: (t: (typeof money)[number]) => t.monthly },
              ].map((k) => (
                <div key={k.label} className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4">
                  <p className="text-xs text-(--text-muted)">{k.label}</p>
                  {money.map((t) => <p key={t.currency} className="text-lg font-semibold tabular-nums">{formatPrice(k.v(t), t.currency)}</p>)}
                </div>
              ))}
            </section>
          )}

          <Table title="By business type" rows={byType} label={(k) => catalogFor(k).label} />
          <Table title="By city" rows={byCity} label={(k) => k} />
        </>
      )}
    </div>
  )
}
