/** Workspace lead-score criteria (backend: /api/workspace/scoring). */
import { useEffect, useState } from 'react'
import { apiGet, apiPut } from './client'
import { getAgency, subscribeAgency } from './agency'
import { DEFAULT_SCORING, normalizeScoring, setActiveScoring, getActiveScoring, type ScoringConfig } from '@/lib/leadScore'
import { useAppStore } from '@/store/useAppStore'

const listeners = new Set<(c: ScoringConfig) => void>()
let canEditCache = false

function activate(config: ScoringConfig, services?: string[]) {
  setActiveScoring(config, services)
  useAppStore.getState().rescoreLeads()
  listeners.forEach((fn) => fn(config))
}

/** Loads the saved criteria and the agency's services, then re-scores every lead. */
export async function loadScoring(): Promise<{ scoring: ScoringConfig; canEdit: boolean }> {
  const [res, agency] = await Promise.all([
    apiGet<{ scoring: unknown; canEdit: boolean }>('/workspace/scoring'),
    getAgency().catch(() => null),
  ])
  const scoring = res.scoring ? normalizeScoring(res.scoring) : DEFAULT_SCORING
  canEditCache = res.canEdit
  activate(scoring, agency?.agency.services.map((s) => s.id))
  return { scoring, canEdit: res.canEdit }
}

/** Saves the criteria (null resets to defaults) and re-scores at once. */
export async function saveScoring(config: ScoringConfig | null): Promise<ScoringConfig> {
  await apiPut('/workspace/scoring', { scoring: config })
  const next = config ?? DEFAULT_SCORING
  activate(next)
  return next
}

// Agency services feed the "Needs something you build" criterion.
subscribeAgency((agency) => activate(getActiveScoring(), agency.services.map((s) => s.id)))

export function useScoring(): { scoring: ScoringConfig; canEdit: boolean } {
  const [state, setState] = useState(() => ({ scoring: getActiveScoring(), canEdit: canEditCache }))
  useEffect(() => {
    const fn = (scoring: ScoringConfig) => setState({ scoring, canEdit: canEditCache })
    listeners.add(fn)
    // Settings may have loaded between the first render and this effect.
    fn(getActiveScoring())
    return () => { listeners.delete(fn) }
  }, [])
  return state
}
