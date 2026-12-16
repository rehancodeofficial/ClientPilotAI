import { useState } from 'react'
import type { Lead } from '@/types'
import { setLeadSaved } from '@/api/businesses'
import { useAppStore } from '@/store/useAppStore'
import { cn } from '@/lib/utils'

/** On the Saved list: saved by the user, or already moved along the pipeline. */
export function isSaved(lead: Lead): boolean {
  return !!lead.savedAt || lead.pipelineStage !== 'discovery'
}

/**
 * Adds a business to the Saved list or takes it off. Discovery stores every
 * business it finds; only the ones saved here show under Saved.
 */
export function SaveButton({ lead, size = 'sm' }: { lead: Lead; size?: 'sm' | 'md' }) {
  const updateLead = useAppStore((s) => s.updateLead)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const saved = !!lead.savedAt
  // Businesses that were never stored (no real id) cannot be saved.
  const storable = !!lead.id && !lead.id.startsWith('osm-')

  const toggle = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (busy || !storable) return
    setBusy(true)
    setFailed(false)
    const previous = lead.savedAt
    updateLead(lead.id, { savedAt: saved ? undefined : new Date().toISOString() })
    try {
      const savedAt = await setLeadSaved(lead.id, !saved)
      updateLead(lead.id, { savedAt: savedAt ?? undefined })
    } catch {
      updateLead(lead.id, { savedAt: previous })
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      onClick={toggle}
      disabled={!storable}
      aria-pressed={saved}
      title={!storable ? 'This business was not stored, so it cannot be saved' : failed ? 'Could not save. Try again.' : saved ? 'Remove from Saved' : 'Save to your list'}
      className={cn(
        'shrink-0 inline-flex items-center justify-center gap-1.5 rounded-md border font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default',
        size === 'sm' ? 'h-7 px-2 text-xs' : 'h-9 px-3 text-xs sm:text-sm',
        saved
          ? 'bg-(--primary-soft) border-(--primary)/40 text-(--primary-deep) dark:text-(--primary)'
          : failed
            ? 'border-red-400 text-red-600 dark:text-red-400'
            : 'border-(--border) text-(--text-secondary) hover:text-(--text-primary) hover:border-(--text-muted)'
      )}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill={saved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
      </svg>
      {saved ? 'Saved' : 'Save'}
    </button>
  )
}
