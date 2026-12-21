/**
 * After contact: when to follow up, and what happened (replied, meeting, won...).
 */
import { useState } from 'react'
import type { Lead, OutcomeType } from '@/types'
import { Button } from '@/components/ui'
import { dueLabel, inDays, OUTCOME_LABELS, recordOutcome, setFollowUp } from '@/api/followups'
import { useAppStore } from '@/store/useAppStore'
import { cn } from '@/lib/utils'

const OUTCOME_ORDER: OutcomeType[] = ['replied', 'meeting_booked', 'proposal_sent', 'won', 'lost']

export function FollowUpBox({ lead }: { lead: Lead }) {
  const updateLeadStore = useAppStore((s) => s.updateLead)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const due = lead.followUp ? dueLabel(lead.followUp.dueAt) : null

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key); setError(null)
    try { await fn() } catch (e) { setError(e instanceof Error ? e.message : 'Could not save') } finally { setBusy(null) }
  }

  const remind = (dueAt: string | null) => run(`r:${dueAt ?? 'clear'}`, async () => {
    const followUp = await setFollowUp(lead.id, dueAt)
    updateLeadStore(lead.id, { followUp: followUp ?? undefined })
    setPicking(false)
  })

  const outcome = (type: OutcomeType) => run(`o:${type}`, async () => {
    if (type === 'lost' && !confirm(`Mark ${lead.name} as not interested? Its reminder is cleared.`)) return
    const r = await recordOutcome(lead.id, type)
    updateLeadStore(lead.id, {
      outcome: r.outcome,
      followUp: r.followUp ?? undefined,
      ...(r.stage ? { pipelineStage: r.stage as Lead['pipelineStage'] } : {}),
    })
  })

  return (
    <section className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-(--text-primary)">Follow-up</p>
        {lead.outcome && (
          <span className={cn('text-xs font-medium rounded px-2 py-0.5',
            lead.outcome.type === 'won' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
              : lead.outcome.type === 'lost' ? 'bg-zinc-500/10 text-(--text-secondary)'
                : 'bg-sky-500/10 text-sky-700 dark:text-sky-400')}>
            {OUTCOME_LABELS[lead.outcome.type]} · {new Date(lead.outcome.at).toLocaleDateString()}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        {lead.followUp && due ? (
          <>
            <span className={cn('font-medium', due.overdue ? 'text-amber-700 dark:text-amber-400' : 'text-(--text-primary)')}>
              Follow up {due.text}
            </span>
            <span className="text-xs text-(--text-muted)">({new Date(lead.followUp.dueAt).toLocaleDateString()})</span>
            <button type="button" onClick={() => remind(null)} disabled={!!busy} className="text-xs text-(--text-muted) hover:underline cursor-pointer">Clear</button>
          </>
        ) : (
          <span className="text-(--text-muted)">No reminder set.</span>
        )}
      </div>
      {lead.followUp?.note && <p className="text-xs text-(--text-muted) -mt-2">{lead.followUp.note}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-(--text-secondary)">Remind me:</span>
        {[1, 3, 7].map((d) => (
          <Button key={d} size="sm" variant="outline" onClick={() => remind(inDays(d))} disabled={!!busy}>
            {d === 1 ? 'Tomorrow' : `In ${d} days`}
          </Button>
        ))}
        {picking ? (
          <input type="date" autoFocus min={new Date().toISOString().slice(0, 10)}
            aria-label="Follow-up date"
            onChange={(e) => e.target.value && remind(new Date(`${e.target.value}T09:00:00`).toISOString())}
            className="h-8 text-xs rounded-md border border-(--border-subtle) bg-(--surface) px-2" />
        ) : (
          <button type="button" onClick={() => setPicking(true)} className="text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline cursor-pointer">Pick a date</button>
        )}
      </div>

      <div>
        <p className="text-xs text-(--text-secondary) mb-1.5">What happened?</p>
        <div className="flex flex-wrap gap-2">
          {OUTCOME_ORDER.map((t) => (
            <Button key={t} size="sm" variant={lead.outcome?.type === t ? 'default' : 'outline'}
              onClick={() => outcome(t)} isLoading={busy === `o:${t}`} disabled={!!busy}>
              {OUTCOME_LABELS[t]}
            </Button>
          ))}
        </div>
      </div>
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </section>
  )
}
