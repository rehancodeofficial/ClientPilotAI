/**
 * Automatic follow-up emails, in the Outreach tab.
 *
 * FollowUpPlanner: before sending, choose whether follow-ups go out and edit
 * their text. FollowUpStatus: after sending, what was sent, what is next, and
 * a Stop button. Sending happens on the server (services/sequences.ts) and
 * stops by itself when the business answers or unsubscribes.
 */
import { useEffect, useState } from 'react'
import { usePlan, hasFeature } from '@/lib/usePlan'
import { UpgradeNotice } from '@/components/ui/UpgradeNotice'
import type { EmailSequence, Lead } from '@/types'
import { Button, Textarea } from '@/components/ui'
import { defaultFollowUpBody, editSequence, STOP_REASON, stopSequence, useSequenceSettings } from '@/api/sequences'
import { useAppStore } from '@/store/useAppStore'
import { cn } from '@/lib/utils'

export interface FollowUpPlan { enabled: boolean; steps: { afterDays: number; body: string }[] }

const dateOf = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
const addDays = (iso: string, d: number) => new Date(Date.parse(iso) + d * 86_400_000).toISOString()

/** Keeps `plan` filled from the workspace settings and the AI's follow-up text. */
export function FollowUpPlanner({ lead, aiFollowUp, senderName, plan, onChange }: {
  lead: Lead
  aiFollowUp?: string
  senderName?: string
  plan: FollowUpPlan | null
  onChange: (plan: FollowUpPlan) => void
}) {
  const { settings, loaded } = useSequenceSettings()
  const [open, setOpen] = useState(false)
  const allowed = hasFeature(usePlan(), 'autoFollowUps')

  // Build the plan once settings are known; the AI's follow-up becomes step 1.
  useEffect(() => {
    if (!loaded || plan) return
    onChange({
      enabled: settings.enabled,
      steps: settings.days.map((d, i) => ({
        afterDays: d,
        body: i === 0 && aiFollowUp?.trim() ? aiFollowUp.trim() : defaultFollowUpBody(i, lead.name, senderName),
      })),
    })
  }, [loaded, settings, plan, aiFollowUp, lead.name, senderName, onChange])

  // Not on this plan: nothing is scheduled (the send passes no follow-ups).
  useEffect(() => {
    if (!allowed && plan?.enabled) onChange({ ...plan, enabled: false })
  }, [allowed, plan, onChange])
  if (!allowed) return (
    <UpgradeNotice title="Automatic follow-ups">
      Send day-3 and day-7 follow-ups in the same thread automatically, stopping the moment they reply.
    </UpgradeNotice>
  )
  if (!plan) return null
  const setStep = (i: number, body: string) => onChange({ ...plan, steps: plan.steps.map((s, j) => (j === i ? { ...s, body } : s)) })

  return (
    <div className="rounded-lg border border-(--border-subtle) bg-(--surface-raised) p-3 space-y-2">
      <label className="flex items-start gap-2.5 cursor-pointer">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-(--primary)" checked={plan.enabled}
          onChange={(e) => onChange({ ...plan, enabled: e.target.checked })} />
        <span className="text-sm">
          <span className="font-medium">Follow up automatically if they don't reply</span>
          <span className="block text-xs text-(--text-muted)">
            {plan.steps.map((s) => `day ${s.afterDays}`).join(' and ')} after this email, as a reply in the same thread.
            Stops as soon as you mark a reply, meeting or "not interested", or they unsubscribe.
          </span>
        </span>
      </label>
      {plan.enabled && (
        <>
          <button type="button" onClick={() => setOpen((v) => !v)} className="text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline cursor-pointer">
            {open ? 'Hide the follow-up texts' : 'Read or edit the follow-up texts'}
          </button>
          {open && plan.steps.map((s, i) => (
            <div key={i}>
              <p className="text-xs font-medium text-(--text-secondary) mb-1">Follow-up {i + 1} · day {s.afterDays}</p>
              <Textarea value={s.body} onChange={(e) => setStep(i, e.target.value)} className="text-sm min-h-20" aria-label={`Follow-up ${i + 1} text`} />
              {s.body.trim().length < 10 && <p className="text-xs text-red-600 dark:text-red-400 mt-1">Write at least 10 characters.</p>}
            </div>
          ))}
        </>
      )}
    </div>
  )
}

export function FollowUpStatus({ lead }: { lead: Lead }) {
  const seq = lead.sequence
  const updateLeadStore = useAppStore((s) => s.updateLead)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [drafts, setDrafts] = useState<string[]>([])
  if (!seq) return null

  const apply = (next: EmailSequence) => updateLeadStore(lead.id, { sequence: next })
  const stop = async () => {
    if (!confirm('Stop the follow-up emails that have not been sent yet?')) return
    setBusy(true); setError(null)
    try { apply(await stopSequence(lead.id)) } catch (e) { setError(e instanceof Error ? e.message : 'Could not stop them') } finally { setBusy(false) }
  }
  const save = async () => {
    setBusy(true); setError(null)
    try { apply(await editSequence(lead.id, drafts)); setEditing(false) } catch (e) { setError(e instanceof Error ? e.message : 'Could not save') } finally { setBusy(false) }
  }

  const title = seq.status === 'active' ? 'Follow-ups scheduled'
    : seq.status === 'finished' ? 'All follow-ups sent'
      : `Follow-ups stopped${seq.stopReason ? `: ${STOP_REASON[seq.stopReason]}` : ''}`

  return (
    <div className={cn('rounded-lg border p-3 space-y-2', seq.status === 'active' ? 'border-(--primary)/40 bg-(--primary-soft)' : 'border-(--border-subtle) bg-(--surface-raised)')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{title}</p>
        {seq.status === 'active' && (
          <span className="flex gap-3">
            {!editing && (
              <button type="button" onClick={() => { setDrafts(seq.steps.map((s) => s.body)); setEditing(true) }}
                className="text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline cursor-pointer">Edit texts</button>
            )}
            <button type="button" onClick={stop} disabled={busy} className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer">Stop</button>
          </span>
        )}
      </div>
      <ol className="space-y-1.5">
        <li className="text-xs text-(--text-secondary)">First email to {seq.recipient} · sent {dateOf(seq.firstSentAt)}</li>
        {seq.steps.map((s, i) => {
          const due = addDays(seq.firstSentAt, s.afterDays)
          const state = s.sentAt ? `sent ${dateOf(s.sentAt)}`
            : seq.status === 'active' ? `due ${dateOf(seq.nextAt && i === seq.steps.findIndex((x) => !x.sentAt) ? seq.nextAt : due)}`
              : 'not sent'
          return (
            <li key={i} className="text-xs">
              <span className={cn(s.sentAt ? 'text-(--text-primary)' : 'text-(--text-secondary)')}>Follow-up {i + 1} (day {s.afterDays}) · {state}</span>
              {s.error && !s.sentAt && <span className="block text-amber-700 dark:text-amber-400">Last try failed: {s.error}</span>}
              {editing && !s.sentAt && (
                <Textarea value={drafts[i]} onChange={(e) => setDrafts(drafts.map((d, j) => (j === i ? e.target.value : d)))}
                  className="mt-1 text-sm min-h-20" aria-label={`Follow-up ${i + 1} text`} />
              )}
            </li>
          )
        })}
      </ol>
      {editing && (
        <div className="flex gap-2">
          <Button size="sm" onClick={save} isLoading={busy} disabled={drafts.some((d, i) => !seq.steps[i].sentAt && d.trim().length < 10)}>Save texts</Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
        </div>
      )}
      {seq.status === 'active' && !editing && (
        <p className="text-xs text-(--text-muted)">When they answer, record it under Follow-up in the Overview (Replied, Meeting, Not interested) and the rest stop.</p>
      )}
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}
