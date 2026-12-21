/** Follow-up reminders and outcomes (backend/src/routes/followups.ts). */
import { apiPost } from './client'
import type { Lead, OutcomeType } from '@/types'

export async function setFollowUp(leadId: string, dueAt: string | null, note = ''): Promise<Lead['followUp'] | null> {
  const r = await apiPost<{ followUp: Lead['followUp'] | null }>(`/leads/${encodeURIComponent(leadId)}/follow-up`, { dueAt, note })
  return r.followUp
}

export async function recordOutcome(leadId: string, type: OutcomeType, note = '') {
  return apiPost<{ outcome: NonNullable<Lead['outcome']>; followUp: Lead['followUp'] | null; stage: string | null }>(
    `/leads/${encodeURIComponent(leadId)}/outcome`, { type, note })
}

export const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()

export const OUTCOME_LABELS: Record<OutcomeType, string> = {
  replied: 'Replied',
  meeting_booked: 'Meeting booked',
  proposal_sent: 'Proposal sent',
  won: 'Won',
  lost: 'Not interested',
}

/** "today", "tomorrow", "in 3 days", "2 days overdue". */
export function dueLabel(iso: string): { text: string; overdue: boolean } {
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOf(new Date(iso)) - startOf(new Date())) / 86_400_000)
  if (days < 0) return { text: `${-days} day${days === -1 ? '' : 's'} overdue`, overdue: true }
  if (days === 0) return { text: 'today', overdue: true }
  if (days === 1) return { text: 'tomorrow', overdue: false }
  return { text: `in ${days} days`, overdue: false }
}
