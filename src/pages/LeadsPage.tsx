import { useEffect, useState, useMemo } from 'react'
import { motion } from 'framer-motion'
import { Input, Skeleton } from '@/components/ui'
import { ContactChips, contactLevel } from '@/components/leads/ContactChips'
import { isSaved } from '@/components/leads/SaveButton'
import { getAllLeads, updateLeadStage } from '@/lib/apiClient'
import { setLeadSaved } from '@/api/businesses'
import { useAppStore } from '@/store/useAppStore'
import { downloadCsv } from '@/lib/exportCsv'
import type { Lead, PipelineStage } from '@/types'
import { cn, getCategoryLabel, getScoreColor, getScoreBg, getPipelineLabel, formatDate } from '@/lib/utils'

/** The city as text, or empty when it is stored in a non-Latin script. */
function englishCity(lead: Lead): string {
  return /[\u0600-\u06FF\u0750-\u077F]/.test(lead.city || '') ? '' : lead.city || ''
}

const PAGE_SIZE = 50

type ContactFilter = 'all' | 'direct' | 'phone' | 'email' | 'none'

const CHIP_BASE = 'shrink-0 whitespace-nowrap h-9 sm:h-8 px-3 rounded-full text-xs font-medium border transition-colors cursor-pointer'
const chipClass = (on: boolean) =>
  cn(CHIP_BASE, on
    ? 'bg-(--text-primary) text-(--surface) border-(--text-primary)'
    : 'bg-(--surface) text-(--text-secondary) border-(--border-subtle) hover:border-(--border) hover:text-(--text-primary)')

const STAGE_COLORS: Record<PipelineStage, string> = {
  discovery: 'text-indigo-600 bg-indigo-50 border-indigo-200 dark:text-indigo-400 dark:bg-indigo-950 dark:border-indigo-800',
  qualified: 'text-teal-600 bg-teal-50 border-teal-200 dark:text-teal-400 dark:bg-teal-950 dark:border-teal-800',
  contacted: 'text-amber-600 bg-amber-50 border-amber-200 dark:text-amber-400 dark:bg-amber-950 dark:border-amber-800',
  client: 'text-emerald-600 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-950 dark:border-emerald-800',
}


type SortKey = 'name' | 'score' | 'city' | 'pipelineStage' | 'discoveredAt'

/**
 * Takes a business off the Saved list. A business also shows here once it has
 * moved along the Pipeline, so removing one of those puts it back to Discovery
 * as well (after asking), or it would stay on the list.
 */
function RemoveButton({ lead, onError }: { lead: Lead; onError: (message: string | null) => void }) {
  const updateLead = useAppStore((s) => s.updateLead)
  const updateStageInStore = useAppStore((s) => s.updateLeadStage)
  const [busy, setBusy] = useState(false)

  const remove = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (busy) return
    const onPipeline = lead.pipelineStage !== 'discovery'
    const question = onPipeline
      ? `Remove ${lead.name} from Saved? It is at "${getPipelineLabel(lead.pipelineStage)}" on the Pipeline and will go back to Discovery.`
      : `Remove ${lead.name} from Saved?`
    if (!confirm(question)) return

    setBusy(true)
    onError(null)
    const before = { savedAt: lead.savedAt, stage: lead.pipelineStage }
    updateLead(lead.id, { savedAt: undefined })
    if (onPipeline) updateStageInStore(lead.id, 'discovery')
    try {
      await setLeadSaved(lead.id, false)
      if (onPipeline) await updateLeadStage(lead.id, 'discovery')
    } catch (err: unknown) {
      updateLead(lead.id, { savedAt: before.savedAt })
      updateStageInStore(lead.id, before.stage)
      onError(`${lead.name} could not be removed: ${err instanceof Error ? err.message : 'try again'}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={remove}
      disabled={busy}
      aria-label={`Remove ${lead.name} from Saved`}
      className="h-7 px-2.5 rounded-md border border-(--border-subtle) text-xs font-medium text-(--text-secondary) hover:text-red-600 dark:hover:text-red-400 hover:border-red-400/50 hover:bg-red-500/5 cursor-pointer disabled:opacity-50 disabled:cursor-default transition-colors shrink-0"
    >
      {busy ? 'Removing…' : 'Remove'}
    </button>
  )
}

export function LeadsPage() {
  const leads = useAppStore((s) => s.leads)
  const setLeads = useAppStore((s) => s.setLeads)
  const setSelectedLeadId = useAppStore((s) => s.setSelectedLeadId)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [stageFilter, setStageFilter] = useState<PipelineStage | 'all'>('all')
  const [scoreFilter, setScoreFilter] = useState<'all' | 'high' | 'medium' | 'low'>('all')
  const [contactFilter, setContactFilter] = useState<ContactFilter>('all')
  const [sortKey, setSortKey] = useState<SortKey>('score')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [removeError, setRemoveError] = useState<string | null>(null)

  useEffect(() => {
    let active = true

    setLoading(true)
    setError(null)
    getAllLeads()
      .then((data) => {
        if (!active) return
        setLeads(data)
      })
      .catch((err: unknown) => {
        if (!active) return
        setLeads([])
        setError(err instanceof Error ? err.message : 'Unable to load real leads data.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [setLeads])

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortKey(key); setSortDir('desc') }
  }

  const savedLeads = useMemo(() => leads.filter(isSaved), [leads])

  const filtered = useMemo(() => {
    let result = [...savedLeads]
    if (search) {
      const q = search.toLowerCase()
      result = result.filter(
        (l) => l.name.toLowerCase().includes(q) || l.city.toLowerCase().includes(q) || l.address.toLowerCase().includes(q)
      )
    }
    if (stageFilter !== 'all') result = result.filter((l) => l.pipelineStage === stageFilter)
    if (scoreFilter === 'high') result = result.filter((l) => l.score >= 80)
    else if (scoreFilter === 'medium') result = result.filter((l) => l.score >= 50 && l.score < 80)
    else if (scoreFilter === 'low') result = result.filter((l) => l.score < 50)
    if (contactFilter === 'direct') result = result.filter((l) => contactLevel(l) === 'direct')
    else if (contactFilter === 'phone') result = result.filter((l) => !!(l.phone || l.contactPhone))
    else if (contactFilter === 'email') result = result.filter((l) => !!l.contactEmail)
    else if (contactFilter === 'none') result = result.filter((l) => contactLevel(l) === 'none')

    result.sort((a, b) => {
      let av: string | number = 0, bv: string | number = 0
      if (sortKey === 'name') { av = a.name; bv = b.name }
      else if (sortKey === 'score') { av = a.score; bv = b.score }
      else if (sortKey === 'city') { av = englishCity(a); bv = englishCity(b) }
      else if (sortKey === 'pipelineStage') { av = a.pipelineStage; bv = b.pipelineStage }
      else if (sortKey === 'discoveredAt') { av = a.discoveredAt; bv = b.discoveredAt }
      if (av < bv) return sortDir === 'asc' ? -1 : 1
      if (av > bv) return sortDir === 'asc' ? 1 : -1
      return 0
    })

    return result
  }, [savedLeads, search, stageFilter, scoreFilter, contactFilter, sortKey, sortDir])

  // 50 rows a page keeps long lists quick to render and scroll. Any change to the
  // filters or sort goes back to the first page.
  const [page, setPage] = useState(0)
  useEffect(() => { setPage(0) }, [search, stageFilter, scoreFilter, contactFilter, sortKey, sortDir])
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount - 1)
  const visible = useMemo(
    () => filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE),
    [filtered, currentPage]
  )

  const exportFiltered = () => {
    const headers = ['Name', 'Category', 'Address', 'City', 'Phone', 'Email', 'Website', 'Score', 'Stage', 'Rating', 'Reviews', 'Saved on']
    const rows = filtered.map((l) => [
      l.name,
      getCategoryLabel(l.category),
      l.address,
      englishCity(l),
      l.contactPhone || l.phone,
      l.contactEmail,
      l.websiteUrl || l.website,
      l.score,
      getPipelineLabel(l.pipelineStage),
      l.rating,
      l.reviewCount,
      l.savedAt ? l.savedAt.slice(0, 10) : '',
    ])
    downloadCsv(`saved-businesses-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows)
  }

  const SortMark = ({ k }: { k: SortKey }) => {
    if (sortKey !== k) return null
    return <span className="text-[10px]">{sortDir === 'asc' ? 'asc' : 'desc'}</span>
  }

  const ColHeader = ({ k, label }: { k: SortKey; label: string }) => (
    <th
      onClick={() => handleSort(k)}
      className="text-left px-4 py-3 text-xs font-semibold text-(--text-muted) uppercase tracking-wide cursor-pointer hover:text-(--text-primary) select-none"
    >
      <div className="flex items-center gap-1.5">
        {label}
        <SortMark k={k} />
      </div>
    </th>
  )

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5 w-full max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-semibold text-(--text-primary)">Saved businesses</h2>
          <p className="text-sm text-(--text-secondary) mt-0.5">
            Businesses you saved from Find, plus any you have moved along the pipeline.
          </p>
        </div>
        <div className="shrink-0 flex items-center gap-2">
          <span className="text-xs tabular-nums bg-(--surface) border border-(--border-subtle) text-(--text-secondary) px-2 py-1 rounded-md">
            {filtered.length} of {savedLeads.length}
          </span>
          <button
            type="button"
            onClick={exportFiltered}
            disabled={filtered.length === 0}
            title="Download the businesses shown below as a CSV file"
            className="h-9 sm:h-8 px-3 rounded-md text-xs font-medium border border-(--border-subtle) bg-(--surface) text-(--text-primary) hover:border-(--border) disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            Export CSV
          </button>
        </div>
      </div>

      {/* Search and filters */}
      <div className="space-y-3">
        <Input
          placeholder="Search by name, area or city"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-11 sm:h-10 text-sm sm:max-w-sm"
        />
        <div className="flex items-center gap-2 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap pb-1 [scrollbar-width:none]">
          <span className="text-xs text-(--text-muted) shrink-0">Reach</span>
          {([
            ['all', 'Everyone'],
            ['direct', 'Can contact'],
            ['phone', 'Has phone'],
            ['email', 'Has email'],
            ['none', 'No contact found'],
          ] as const).map(([value, label]) => (
            <button key={value} onClick={() => setContactFilter(value)} className={chipClass(contactFilter === value)}>
              {label}
            </button>
          ))}
          <span className="h-4 w-px bg-(--border-subtle) mx-1 shrink-0" />
          <span className="text-xs text-(--text-muted) shrink-0">Score</span>
          {([
            ['all', 'Any'],
            ['high', '80+'],
            ['medium', '50–79'],
            ['low', 'Under 50'],
          ] as const).map(([value, label]) => (
            <button key={value} onClick={() => setScoreFilter(value)} className={chipClass(scoreFilter === value)}>
              {label}
            </button>
          ))}
          <span className="h-4 w-px bg-(--border-subtle) mx-1 shrink-0" />
          <span className="text-xs text-(--text-muted) shrink-0">Stage</span>
          {([
            ['all', 'All'],
            ['discovery', 'Discovery'],
            ['qualified', 'Qualified'],
            ['contacted', 'Contacted'],
            ['client', 'Client'],
          ] as const).map(([value, label]) => (
            <button key={value} onClick={() => setStageFilter(value)} className={chipClass(stageFilter === value)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {removeError && (
        <div role="alert" className="flex items-start justify-between gap-3 text-sm text-red-700 dark:text-red-300 bg-red-500/10 rounded-md px-3 py-2">
          <span>{removeError}</span>
          <button onClick={() => setRemoveError(null)} className="text-xs font-medium cursor-pointer shrink-0">Dismiss</button>
        </div>
      )}

      {/* Table */}
      {loading ? (
        <div className="space-y-2">
          {[...Array(8)].map((_, i) => <Skeleton key={i} className="h-14 w-full rounded-lg" />)}
        </div>
      ) : error ? (
        <div className="bg-(--surface) border border-red-200 dark:border-red-900/60 rounded-lg p-8 text-center">
          <p className="text-sm font-semibold text-red-600 dark:text-red-400">Could not load your saved businesses</p>
          <p className="text-sm text-(--text-muted) mt-2 max-w-xl mx-auto">
            {error}
          </p>
          <p className="text-xs text-(--text-muted) mt-3">
            Please refresh, or sign in again.
          </p>
        </div>
      ) : (
        <>
        {/* Phones: one card per business */}
        <ul className="md:hidden space-y-2.5">
          {filtered.length === 0 && (
            <li className="text-center py-12 text-sm text-(--text-muted) bg-(--surface) border border-(--border-subtle) rounded-lg">
              {savedLeads.length === 0 ? 'Nothing saved yet. On Find businesses, press Save on the ones worth your time.' : 'No businesses match your filters.'}
            </li>
          )}
          {visible.map((lead) => (
            <li key={lead.id}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => setSelectedLeadId(lead.id)}
                onKeyDown={(e) => e.key === 'Enter' && setSelectedLeadId(lead.id)}
                className="w-full text-left cursor-pointer bg-(--surface) border border-(--border-subtle) rounded-lg p-4 active:bg-(--surface-raised) transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-(--text-primary) truncate">{lead.name}</p>
                    <p className="text-xs text-(--text-muted) mt-0.5 truncate">
                      {[getCategoryLabel(lead.category), englishCity(lead)].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  {lead.score > 0 && (
                    <span className={cn('shrink-0 text-sm font-bold tabular-nums px-2 py-0.5 rounded border', getScoreBg(lead.score), getScoreColor(lead.score))}>
                      {lead.score}
                    </span>
                  )}
                </div>
                <div className="mt-3">
                  <ContactChips lead={lead} compact />
                </div>
                <div className="flex items-center gap-2 mt-3 flex-wrap">
                  <span className={cn('text-xs font-medium px-2 py-0.5 rounded border', STAGE_COLORS[lead.pipelineStage])}>
                    {getPipelineLabel(lead.pipelineStage)}
                  </span>
                  <span className="ml-auto text-xs text-(--text-muted) tabular-nums">{formatDate(lead.discoveredAt)}</span>
                  <RemoveButton lead={lead} onError={setRemoveError} />
                </div>
              </div>
            </li>
          ))}
        </ul>

        <div className="hidden md:block bg-(--surface) border border-(--border-subtle) rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-(--border-subtle) bg-(--surface-raised)">
                <tr>
                  <ColHeader k="name" label="Business" />
                  <th className="text-left px-4 py-3 text-xs font-semibold text-(--text-muted) uppercase tracking-wide">Contact</th>
                  <ColHeader k="score" label="Score" />
                  <ColHeader k="pipelineStage" label="Stage" />
                  <ColHeader k="discoveredAt" label="Saved" />
                  <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--border-subtle)">
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center py-12 text-sm text-(--text-muted)">
                      {savedLeads.length === 0 ? 'Nothing saved yet. On Find businesses, press Save on the ones worth your time.' : 'No businesses match your filters.'}
                    </td>
                  </tr>
                )}
                {visible.map((lead, i) => (
                  <motion.tr
                    key={lead.id}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: i * 0.02 }}
                    onClick={() => setSelectedLeadId(lead.id)}
                    className="hover:bg-(--surface-raised) cursor-pointer transition-colors"
                  >
                    {/* Name */}
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <div>
                          <p className="font-medium text-(--text-primary) text-sm leading-none">
                            {lead.name}
                          </p>
                          <p className="text-xs text-(--text-muted) mt-1 truncate max-w-72">
                            {[getCategoryLabel(lead.category), lead.address || englishCity(lead)].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Contact */}
                    <td className="px-4 py-3 max-w-md">
                      <ContactChips lead={lead} compact />
                    </td>

                    {/* Score */}
                    <td className="px-4 py-3">
                      <span className={cn(
                        'text-sm font-bold font-mono px-2 py-0.5 rounded border',
                        getScoreBg(lead.score), getScoreColor(lead.score)
                      )}>
                        {lead.score}
                      </span>
                    </td>

                    {/* Stage */}
                    <td className="px-4 py-3">
                      <span className={cn(
                        'text-xs font-medium px-2 py-0.5 rounded border',
                        STAGE_COLORS[lead.pipelineStage]
                      )}>
                        {getPipelineLabel(lead.pipelineStage)}
                      </span>
                    </td>

                    {/* Discovered */}
                    <td className="px-4 py-3">
                      <span className="text-xs text-(--text-muted) font-mono">
                        {formatDate(lead.discoveredAt)}
                      </span>
                    </td>

                    <td className="px-4 py-3 text-right">
                      <RemoveButton lead={lead} onError={setRemoveError} />
                    </td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Table footer */}
          <div className="px-4 py-2.5 border-t border-(--border-subtle) bg-(--surface-raised)">
            <p className="text-xs text-(--text-muted)">
              {filtered.length === savedLeads.length
                ? `${savedLeads.length} saved businesses`
                : `${filtered.length} of ${savedLeads.length} saved businesses match`}
            </p>
          </div>
        </div>

        {pageCount > 1 && (
          <nav aria-label="Pages" className="flex items-center justify-between gap-3">
            <p className="text-xs text-(--text-muted) tabular-nums">
              {currentPage * PAGE_SIZE + 1}–{Math.min(filtered.length, (currentPage + 1) * PAGE_SIZE)} of {filtered.length}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => { setPage(currentPage - 1); window.scrollTo({ top: 0 }) }}
                disabled={currentPage === 0}
                className="h-10 sm:h-8 px-3 rounded-md text-xs font-medium border border-(--border-subtle) bg-(--surface) text-(--text-primary) hover:border-(--border) disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                Previous
              </button>
              <span className="text-xs text-(--text-secondary) tabular-nums">Page {currentPage + 1} of {pageCount}</span>
              <button
                type="button"
                onClick={() => { setPage(currentPage + 1); window.scrollTo({ top: 0 }) }}
                disabled={currentPage >= pageCount - 1}
                className="h-10 sm:h-8 px-3 rounded-md text-xs font-medium border border-(--border-subtle) bg-(--surface) text-(--text-primary) hover:border-(--border) disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                Next
              </button>
            </div>
          </nav>
        )}
        </>
      )}
    </div>
  )
}
