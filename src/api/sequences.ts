/** Automatic follow-up emails (backend/src/services/sequences.ts). */
import { useEffect, useState } from 'react'
import { apiGet, apiPatch, apiPost, apiPut } from './client'
import type { EmailSequence } from '@/types'

export interface SequenceSettings { enabled: boolean; days: number[] }
export const DEFAULT_SEQUENCE: SequenceSettings = { enabled: true, days: [3, 7] }

let cache: Promise<{ sequence: SequenceSettings; canEdit: boolean }> | null = null
const listeners = new Set<(s: SequenceSettings) => void>()

export function getSequenceSettings(force = false) {
  if (!cache || force) {
    cache = apiGet<{ sequence: SequenceSettings; canEdit: boolean }>('/workspace/follow-up-sequence')
      .catch(() => ({ sequence: DEFAULT_SEQUENCE, canEdit: false }))
  }
  return cache
}

export async function saveSequenceSettings(s: SequenceSettings) {
  const r = await apiPut<{ sequence: SequenceSettings; canEdit: boolean }>('/workspace/follow-up-sequence', s)
  cache = Promise.resolve(r)
  listeners.forEach((fn) => fn(r.sequence))
  return r
}

export function useSequenceSettings(): { settings: SequenceSettings; canEdit: boolean; loaded: boolean } {
  const [state, setState] = useState({ settings: DEFAULT_SEQUENCE, canEdit: false, loaded: false })
  useEffect(() => {
    let alive = true
    getSequenceSettings().then((r) => alive && setState({ settings: r.sequence, canEdit: r.canEdit, loaded: true }))
    const fn = (settings: SequenceSettings) => setState((s) => ({ ...s, settings }))
    listeners.add(fn)
    return () => { alive = false; listeners.delete(fn) }
  }, [])
  return state
}

export const stopSequence = (leadId: string) =>
  apiPost<{ sequence: EmailSequence }>(`/leads/${encodeURIComponent(leadId)}/sequence/stop`, {}).then((r) => r.sequence)
export const editSequence = (leadId: string, bodies: string[]) =>
  apiPatch<{ sequence: EmailSequence }>(`/leads/${encodeURIComponent(leadId)}/sequence`, { steps: bodies.map((body) => ({ body })) }).then((r) => r.sequence)

/** Same wording the server uses when no text is given (keep in step with defaultFollowUpBody). */
export function defaultFollowUpBody(i: number, businessName: string, senderName?: string) {
  const sign = senderName ? `\n\n${senderName}` : ''
  return i === 0
    ? `Hi, just following up on my email below in case it got buried. Would it help if I sent a short free report on what I found for ${businessName}? A simple yes or no is fine.${sign}`
    : `Hi, I'll leave it here so I don't fill your inbox. If ${businessName} ever wants help with this, just reply to this email and I'll pick it up.${sign}`
}

export const STOP_REASON: Record<NonNullable<EmailSequence['stopReason']>, string> = {
  plan: 'your plan no longer includes them',
  replied: 'they replied',
  meeting_booked: 'a meeting was booked',
  proposal_sent: 'a proposal was sent',
  won: 'they became a client',
  lost: 'they said not interested',
  client: 'they became a client',
  do_not_contact: 'the address unsubscribed or bounced',
  stopped_by_user: 'you stopped them',
  replaced: 'a new first email was sent',
  failed: 'sending failed 3 times',
}
