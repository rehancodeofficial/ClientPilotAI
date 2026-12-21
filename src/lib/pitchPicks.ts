/**
 * The items a user ticked under "What to pitch" for each business. Shared by the
 * Overview (where they tick) and the Outreach tab (email and WhatsApp use only
 * these). Kept for this browser session; nothing is ticked by default.
 */
import { useSyncExternalStore } from 'react'

export interface PitchPick {
  /** Stable key: the suggestion's id, or its service name. */
  key: string
  /** What you would build or fix, e.g. "Online ordering system". */
  service: string
  /** The problem it solves for this business, when known. */
  problem?: string
}

const picks = new Map<string, PitchPick[]>()
const listeners = new Set<() => void>()
const EMPTY: PitchPick[] = []
const emit = () => listeners.forEach((fn) => fn())

export function togglePick(leadId: string, pick: PitchPick) {
  const list = picks.get(leadId) ?? []
  picks.set(leadId, list.some((p) => p.key === pick.key) ? list.filter((p) => p.key !== pick.key) : [...list, pick].slice(0, 8))
  emit()
}

export function clearPicks(leadId: string) {
  picks.delete(leadId)
  emit()
}

export function usePitchPicks(leadId: string): PitchPick[] {
  return useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => { listeners.delete(fn) } },
    () => picks.get(leadId) ?? EMPTY,
  )
}
