import { useEffect, useState, useMemo } from 'react'
import { motion } from 'framer-motion'
import { Input, Badge, Skeleton, Select } from '@/components/ui'
import { getAllLeads } from '@/lib/apiClient'
import { useAppStore } from '@/store/useAppStore'
import type { Lead, PipelineStage } from '@/types'
import { cn, getCategoryLabel, getScoreColor, getScoreBg, getPipelineLabel, formatDate } from '@/lib/utils'

const STAGE_COLORS: Record<PipelineStage, string> = {
  discovery: 'text-indigo-600 bg-indigo-50 border-indigo-200 dark:text-indigo-400 dark:bg-indigo-950 dark:border-indigo-800',
  qualified: 'text-teal-600 bg-teal-50 border-teal-200 dark:text-teal-400 dark:bg-teal-950 dark:border-teal-800',
  contacted: 'text-amber-600 bg-amber-50 border-amber-200 dark:text-amber-400 dark:bg-amber-950 dark:border-amber-800',
  client: 'text-emerald-600 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-950 dark:border-emerald-800',
}


type SortKey = 'name' | 'score' | 'city' | 'pipelineStage' | 'discoveredAt'

export function LeadsPage() {
  const leads = useAppStore((s) => s.leads)
  const setLeads = useAppStore((s) => s.setLeads)
  const setSelectedLeadId = useAppStore((s) => s.setSelectedLeadId)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [stageFilter, setStageFilter] = useState<PipelineStage | 'all'>('all')
  const [scoreFilter, setScoreFilter] = useState<'all' | 'high' | 'medium' | 'low'>('all')
  const [sortKey, setSortKey] = useState<SortKey>('score')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')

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

  const filtered = useMemo(() => {
    let result = [...leads]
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

    result.sort((a, b) => {
      let av: string | number = 0, bv: string | number = 0
      if (sortKey === 'name') { av = a.name; bv = b.name }
      else if (sortKey === 'score') { av = a.score; bv = b.score }
      else if (sortKey === 'city') { av = a.city; bv = b.city }
      else if (sortKey === 'pipelineStage') { av = a.pipelineStage; bv = b.pipelineStage }
      else if (sortKey === 'discoveredAt') { av = a.discoveredAt; bv = b.discoveredAt }
      if (av < bv) return sortDir === 'asc' ? -1 : 1
      if (av > bv) return sortDir === 'asc' ? 1 : -1
      return 0
    })

    return result
  }, [leads, search, stageFilter, scoreFilter, sortKey, sortDir])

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
            Every business you saved from the map. Open one to check its website and pitch.
          </p>
        </div>
        <span className="shrink-0 text-xs tabular-nums bg-(--surface) border border-(--border-subtle) text-(--text-secondary) px-2 py-1 rounded-md">
          {filtered.length} of {leads.length}
        </span>
      </div>

      {/* Filter bar */}
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2.5 sm:gap-3 items-center">
        {/* Search */}
        <div className="relative col-span-2 sm:flex-1 sm:min-w-50 sm:max-w-xs">
          
          <Input
            placeholder="Search businesses, cities..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-11 sm:h-9 text-sm"
          />
        </div>

        {/* Stage filter */}
        <Select
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value as typeof stageFilter)}
          className="h-11 sm:h-9 text-sm sm:text-xs w-full sm:w-40"
        >
          <option value="all">All stages</option>
          <option value="discovery">Discovery</option>
          <option value="qualified">Qualified</option>
          <option value="contacted">Contacted</option>
          <option value="client">Client</option>
        </Select>

        {/* Score filter */}
        <Select
          value={scoreFilter}
          onChange={(e) => setScoreFilter(e.target.value as typeof scoreFilter)}
          className="h-11 sm:h-9 text-sm sm:text-xs w-full sm:w-40"
        >
          <option value="all">All scores</option>
          <option value="high">High (80+)</option>
          <option value="medium">Medium (50-79)</option>
          <option value="low">Low (&lt;50)</option>
        </Select>
      </div>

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
              {leads.length === 0 ? 'No saved businesses yet. Find some on the map.' : 'No businesses match your filters.'}
            </li>
          )}
          {filtered.map((lead) => (
            <li key={lead.id}>
              <button
                onClick={() => setSelectedLeadId(lead.id)}
                className="w-full text-left bg-(--surface) border border-(--border-subtle) rounded-lg p-4 active:bg-(--surface-raised) transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-(--text-primary) truncate">{lead.name}</p>
                    <p className="text-xs text-(--text-muted) mt-0.5 truncate">
                      {[getCategoryLabel(lead.category), lead.city].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  {lead.score > 0 && (
                    <span className={cn('shrink-0 text-sm font-bold tabular-nums px-2 py-0.5 rounded border', getScoreBg(lead.score), getScoreColor(lead.score))}>
                      {lead.score}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-3 flex-wrap">
                  <span className={cn('text-xs font-medium px-2 py-0.5 rounded border', STAGE_COLORS[lead.pipelineStage])}>
                    {getPipelineLabel(lead.pipelineStage)}
                  </span>
                  <Badge variant={lead.websiteStatus === 'none' ? 'warning' : lead.websiteStatus === 'outdated' ? 'secondary' : 'muted'}>
                    {lead.websiteStatus === 'none' ? 'No website' : lead.websiteStatus === 'outdated' ? 'Outdated site' : 'Has website'}
                  </Badge>
                  <span className="ml-auto text-xs text-(--text-muted) tabular-nums">{formatDate(lead.discoveredAt)}</span>
                </div>
              </button>
            </li>
          ))}
        </ul>

        <div className="hidden md:block bg-(--surface) border border-(--border-subtle) rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-(--border-subtle) bg-(--surface-raised)">
                <tr>
                  <ColHeader k="name" label="Business" />
                  <th className="text-left px-4 py-3 text-xs font-semibold text-(--text-muted) uppercase tracking-wide">Category</th>
                  <ColHeader k="city" label="City" />
                  <ColHeader k="score" label="Score" />
                  <th className="text-left px-4 py-3 text-xs font-semibold text-(--text-muted) uppercase tracking-wide">Website</th>
                  <ColHeader k="pipelineStage" label="Stage" />
                  <ColHeader k="discoveredAt" label="Discovered" />
                </tr>
              </thead>
              <tbody className="divide-y divide-(--border-subtle)">
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={7} className="text-center py-12 text-sm text-(--text-muted)">
                      {leads.length === 0 ? 'No real leads found yet. Run discovery to save workspace leads.' : 'No leads match your filters.'}
                    </td>
                  </tr>
                )}
                {filtered.map((lead, i) => (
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
                          <p className="text-xs text-(--text-muted) mt-0.5 truncate max-w-[180px]">
                            {lead.address}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Category */}
                    <td className="px-4 py-3">
                      <span className="text-xs text-(--text-secondary)">
                        {getCategoryLabel(lead.category)}
                      </span>
                    </td>

                    {/* City */}
                    <td className="px-4 py-3">
                      <span className="text-xs text-(--text-secondary)">{lead.city}</span>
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

                    {/* Website status */}
                    <td className="px-4 py-3">
                      <Badge variant={lead.websiteStatus === 'none' ? 'warning' : lead.websiteStatus === 'outdated' ? 'secondary' : 'muted'}>
                        {lead.websiteStatus === 'none' ? (
                          <> None</>
                        ) : lead.websiteStatus === 'outdated' ? (
                          <> Outdated</>
                        ) : (
                          <> Active</>
                        )}
                      </Badge>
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
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Table footer */}
          <div className="px-4 py-2.5 border-t border-(--border-subtle) bg-(--surface-raised)">
            <p className="text-xs text-(--text-muted)">
              Showing {filtered.length} of {leads.length} businesses
            </p>
          </div>
        </div>
        </>
      )}
    </div>
  )
}
