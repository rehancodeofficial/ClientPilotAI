/**
 * The sales funnel from the workspace's saved businesses:
 * saved → checked → contacted → replied → meeting → won.
 *
 * A business counts in every step it has reached. The step comes from the
 * latest outcome (a "won" business also replied and met), the pipeline stage and
 * sent emails. "Not interested" counts as contacted only, since we keep the
 * latest outcome, not the history.
 */
import type { Lead } from '@/types'

export const FUNNEL_STEPS = [
  { id: 'saved', label: 'Saved' },
  { id: 'checked', label: 'Website checked' },
  { id: 'contacted', label: 'Contacted' },
  { id: 'replied', label: 'Replied' },
  { id: 'meeting', label: 'Meeting or proposal' },
  { id: 'won', label: 'Won' },
] as const
export type FunnelStep = (typeof FUNNEL_STEPS)[number]['id']

/** How far down the funnel this business got (index into FUNNEL_STEPS). */
export function funnelDepth(l: Lead): number {
  const o = l.outcome?.type
  if (o === 'won' || l.pipelineStage === 'client') return 5
  if (o === 'meeting_booked' || o === 'proposal_sent') return 4
  if (o === 'replied') return 3
  if (o === 'lost' || l.pipelineStage === 'contacted' || l.outreachStatus === 'sent') return 2
  if (l.audit) return 1
  return 0
}

export interface FunnelRow { key: string; saved: number; contacted: number; replied: number; won: number; lost: number }

export function funnelCounts(leads: Lead[]): number[] {
  const counts = FUNNEL_STEPS.map(() => 0)
  for (const l of leads) for (let i = 0; i <= funnelDepth(l); i++) counts[i]++
  return counts
}

/** Per group (business type, city): saved, contacted, replied, won, lost. */
export function funnelBy(leads: Lead[], keyOf: (l: Lead) => string): FunnelRow[] {
  const rows = new Map<string, FunnelRow>()
  for (const l of leads) {
    const key = keyOf(l) || 'Unknown'
    const r = rows.get(key) ?? { key, saved: 0, contacted: 0, replied: 0, won: 0, lost: 0 }
    const d = funnelDepth(l)
    r.saved++
    if (d >= 2) r.contacted++
    if (d >= 3) r.replied++
    if (d >= 5) r.won++
    if (l.outcome?.type === 'lost') r.lost++
    rows.set(key, r)
  }
  return [...rows.values()].sort((a, b) => b.won - a.won || b.contacted - a.contacted || b.saved - a.saved)
}

export const pct = (n: number, of: number) => (of > 0 ? Math.round((100 * n) / of) : null)
