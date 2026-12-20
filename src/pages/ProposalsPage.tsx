import { useEffect, useMemo, useState, useCallback } from 'react'
import { Button, Input, Textarea, Select, Sheet, Skeleton } from '@/components/ui'
import { getProposals, updateProposalStatusApi, deleteProposalApi, saveProposalApi } from '@/lib/apiClient'
import { useAppStore } from '@/store/useAppStore'
import type { Proposal } from '@/types'
import { cn, formatDate, getCategoryLabel } from '@/lib/utils'

type ProposalStatus = Proposal['status']

const STATUSES: ProposalStatus[] = ['draft', 'submitted', 'reviewed', 'replied', 'accepted', 'rejected']

/** Label, one-line meaning and colour dot for each stage of a proposal. */
const STATUS_META: Record<ProposalStatus, { label: string; hint: string; dot: string; pill: string }> = {
  draft: { label: 'Draft', hint: 'Written, not sent', dot: 'bg-(--text-muted)', pill: 'bg-(--surface-raised) text-(--text-secondary)' },
  submitted: { label: 'Sent', hint: 'With the client', dot: 'bg-sky-500', pill: 'bg-sky-500/10 text-sky-700 dark:text-sky-300' },
  reviewed: { label: 'Viewed', hint: 'Client has seen it', dot: 'bg-violet-500', pill: 'bg-violet-500/10 text-violet-700 dark:text-violet-300' },
  replied: { label: 'Replied', hint: 'In discussion', dot: 'bg-amber-500', pill: 'bg-amber-500/10 text-amber-700 dark:text-amber-300' },
  accepted: { label: 'Won', hint: 'Accepted', dot: 'bg-(--primary)', pill: 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)' },
  rejected: { label: 'Lost', hint: 'Declined', dot: 'bg-red-500', pill: 'bg-red-500/10 text-red-700 dark:text-red-300' },
}

// ── Markdown (headings, bullets, bold; enough for AI proposals) ──
function parseBold(text: string) {
  return text.split('**').map((part, i) =>
    i % 2 === 1 ? <strong key={i} className="font-semibold text-(--text-primary)">{part}</strong> : part
  )
}

function renderMarkdown(md: string) {
  if (!md) return <p className="text-sm text-(--text-muted)">This proposal is empty.</p>
  return md.split('\n').map((line, i) => {
    if (line.startsWith('# ')) return <h2 key={i} className="text-lg font-semibold text-(--text-primary) mt-5 mb-2">{line.slice(2)}</h2>
    if (line.startsWith('## ')) return <h3 key={i} className="text-base font-semibold text-(--text-primary) mt-4 mb-1.5">{line.slice(3)}</h3>
    if (line.startsWith('### ')) return <h4 key={i} className="text-sm font-semibold text-(--text-primary) mt-3 mb-1">{line.slice(4)}</h4>
    if (line.startsWith('- ') || line.startsWith('* ')) {
      return (
        <div key={i} className="flex gap-2 my-1 text-sm text-(--text-secondary) leading-relaxed">
          <span className="mt-2 h-1 w-1 rounded-full bg-(--text-muted) shrink-0" />
          <span>{parseBold(line.slice(2))}</span>
        </div>
      )
    }
    if (line.trim() === '') return <div key={i} className="h-2" />
    return <p key={i} className="text-sm text-(--text-secondary) leading-relaxed my-1.5">{parseBold(line)}</p>
  })
}

function previewText(md: string) {
  return md.replace(/[#*`>-]/g, ' ').replace(/\s+/g, ' ').trim()
}

// ── Card ─────────────────────────────────────────────────────
function ProposalCard({
  proposal,
  onSelect,
  onDragStart,
}: {
  proposal: Proposal
  onSelect: (p: Proposal) => void
  onDragStart: (id: string) => void
}) {
  const lead = proposal.leads
  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      onDragStart={() => onDragStart(proposal.id)}
      onClick={() => onSelect(proposal)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(proposal) } }}
      className="rounded-lg border border-(--border-subtle) bg-(--surface) p-3 cursor-pointer hover:border-(--border) hover:shadow-sm transition-[border-color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--primary)"
    >
      <p className="text-sm font-semibold text-(--text-primary) leading-snug line-clamp-1">
        {lead?.business_name || 'Unknown business'}
      </p>
      <p className="mt-0.5 text-xs text-(--text-muted) truncate">
        {[lead?.category ? getCategoryLabel(lead.category) : null, lead?.city].filter(Boolean).join(' · ') || proposal.title}
      </p>
      <p className="mt-2 text-xs text-(--text-secondary) line-clamp-2">{previewText(proposal.content) || proposal.title}</p>
      <p className="mt-2.5 pt-2 border-t border-(--border-subtle) text-[11px] text-(--text-muted) tabular-nums">
        Updated {formatDate(proposal.updatedAt || proposal.createdAt)}
      </p>
    </div>
  )
}

// ── Column ───────────────────────────────────────────────────
function ProposalColumn({
  status,
  proposals,
  onSelect,
  onDragStart,
  onDragOver,
  onDrop,
  isOver,
}: {
  status: ProposalStatus
  proposals: Proposal[]
  onSelect: (p: Proposal) => void
  onDragStart: (id: string) => void
  onDragOver: (e: React.DragEvent<HTMLElement>) => void
  onDrop: (e: React.DragEvent<HTMLElement>) => void
  isOver: boolean
}) {
  const meta = STATUS_META[status]
  return (
    <section
      aria-label={meta.label}
      onDragOver={onDragOver}
      onDrop={onDrop}
      className={cn(
        'flex flex-col min-w-[78vw] max-w-[78vw] sm:min-w-64 sm:max-w-64 snap-start rounded-xl border bg-(--surface-raised) transition-colors',
        isOver ? 'border-(--primary) bg-(--primary-soft)' : 'border-(--border-subtle)'
      )}
    >
      <header className="px-3 pt-3 pb-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className={cn('h-2 w-2 rounded-full', meta.dot)} />
            <h3 className="text-sm font-semibold text-(--text-primary)">{meta.label}</h3>
          </div>
          <span className="text-xs tabular-nums text-(--text-secondary) bg-(--surface) border border-(--border-subtle) px-1.5 py-0.5 rounded">
            {proposals.length}
          </span>
        </div>
        <p className="mt-0.5 text-[11px] text-(--text-muted)">{meta.hint}</p>
      </header>
      <div className="flex-1 space-y-2 p-2 pt-1 min-h-40">
        {proposals.length === 0 ? (
          <div className="h-20 rounded-lg border border-dashed border-(--border) flex items-center justify-center">
            <p className="text-xs text-(--text-muted)">Drag a proposal here</p>
          </div>
        ) : (
          proposals.map((p) => <ProposalCard key={p.id} proposal={p} onSelect={onSelect} onDragStart={onDragStart} />)
        )}
      </div>
    </section>
  )
}

// ── Page ─────────────────────────────────────────────────────
export function ProposalsPage() {
  const proposals = useAppStore((s) => s.proposals)
  const setProposals = useAppStore((s) => s.setProposals)
  const updateProposalStatus = useAppStore((s) => s.updateProposalStatus)
  const deleteProposal = useAppStore((s) => s.deleteProposal)
  const addProposal = useAppStore((s) => s.addProposal)
  const setSelectedLeadId = useAppStore((s) => s.setSelectedLeadId)

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [overCol, setOverCol] = useState<ProposalStatus | null>(null)
  const [search, setSearch] = useState('')

  const [selected, setSelected] = useState<Proposal | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editContent, setEditContent] = useState('')
  const [tab, setTab] = useState<'preview' | 'edit'>('preview')
  const [isSaving, setIsSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      setProposals(await getProposals())
    } catch (e: unknown) {
      setLoadError(e instanceof Error ? e.message : 'Proposals could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [setProposals])

  useEffect(() => {
    void load()
  }, [load])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return proposals
    return proposals.filter((p) =>
      `${p.title} ${p.leads?.business_name ?? ''} ${p.leads?.city ?? ''}`.toLowerCase().includes(q)
    )
  }, [proposals, search])

  const byStatus = useMemo(() => {
    const map = Object.fromEntries(STATUSES.map((s) => [s, [] as Proposal[]])) as Record<ProposalStatus, Proposal[]>
    for (const p of visible) (map[p.status] ?? map.draft).push(p)
    return map
  }, [visible])

  const stats = useMemo(() => {
    const open = proposals.filter((p) => ['submitted', 'reviewed', 'replied'].includes(p.status)).length
    const won = proposals.filter((p) => p.status === 'accepted').length
    const decided = won + proposals.filter((p) => p.status === 'rejected').length
    return { open, won, winRate: decided ? Math.round((won / decided) * 100) : null }
  }, [proposals])

  const openProposal = (p: Proposal) => {
    setSelected(p)
    setEditTitle(p.title)
    setEditContent(p.content)
    setTab('preview')
    setActionError(null)
  }

  const changeStatus = async (p: Proposal, status: ProposalStatus) => {
    if (p.status === status) return
    setActionError(null)
    updateProposalStatus(p.id, status)
    if (selected?.id === p.id) setSelected({ ...p, status })
    try {
      await updateProposalStatusApi(p.id, status)
    } catch (err: unknown) {
      updateProposalStatus(p.id, p.status)
      if (selected?.id === p.id) setSelected(p)
      setActionError(`Could not move the proposal: ${err instanceof Error ? err.message : 'try again'}`)
    }
  }

  const handleDrop = (e: React.DragEvent<HTMLElement>, status: ProposalStatus) => {
    e.preventDefault()
    setOverCol(null)
    const p = proposals.find((x) => x.id === draggedId)
    setDraggedId(null)
    if (p) void changeStatus(p, status)
  }

  const handleSave = async () => {
    if (!selected) return
    setIsSaving(true)
    setActionError(null)
    try {
      const updated = await saveProposalApi({
        leadId: selected.leadId,
        title: editTitle,
        content: editContent,
        status: selected.status,
      })
      addProposal(updated)
      setSelected(updated)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
      setTab('preview')
    } catch (err: unknown) {
      setActionError(`Could not save: ${err instanceof Error ? err.message : 'try again'}`)
    } finally {
      setIsSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!selected) return
    if (!confirm(`Delete the proposal for ${selected.leads?.business_name || 'this business'}? This cannot be undone.`)) return
    setIsDeleting(true)
    try {
      await deleteProposalApi(selected.id)
      deleteProposal(selected.id)
      setSelected(null)
    } catch (err: unknown) {
      setActionError(`Could not delete: ${err instanceof Error ? err.message : 'try again'}`)
    } finally {
      setIsDeleting(false)
    }
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(`${editTitle}\n\n${editContent}`)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      setActionError('Copy is blocked in this browser. Select the text and copy it by hand.')
    }
  }

  const dirty = !!selected && (editTitle !== selected.title || editContent !== selected.content)

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5 w-full max-w-7xl mx-auto">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-semibold text-(--text-primary)">Proposals</h2>
          <p className="text-sm text-(--text-secondary) mt-0.5">
            Proposals written for your businesses. Drag a card as the deal moves, or open it to edit and copy.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => load()} disabled={loading} className="shrink-0">
          {loading ? 'Loading…' : 'Refresh'}
        </Button>
      </div>

      {!loading && !loadError && proposals.length > 0 && (
        <>
          <div className="grid grid-cols-3 gap-2 sm:gap-3 sm:max-w-xl">
            {([
              ['Open', String(stats.open)],
              ['Won', String(stats.won)],
              ['Win rate', stats.winRate === null ? '—' : `${stats.winRate}%`],
            ] as const).map(([label, value]) => (
              <div key={label} className="rounded-lg border border-(--border-subtle) bg-(--surface) px-3 py-2.5 sm:px-4 sm:py-3">
                <p className="text-[11px] sm:text-xs text-(--text-muted)">{label}</p>
                <p className="mt-0.5 text-xl sm:text-2xl font-semibold tabular-nums text-(--text-primary)">{value}</p>
              </div>
            ))}
          </div>
          <Input
            placeholder="Search by business or title"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-11 sm:h-10 text-sm sm:max-w-sm"
          />
        </>
      )}

      {actionError && !selected && (
        <div role="alert" className="flex items-start justify-between gap-3 text-sm text-red-700 dark:text-red-300 bg-red-500/10 rounded-md px-3 py-2">
          <span>{actionError}</span>
          <button onClick={() => setActionError(null)} className="text-xs font-medium cursor-pointer shrink-0">Dismiss</button>
        </div>
      )}

      {loading ? (
        <div className="flex gap-3 overflow-x-auto">
          {STATUSES.slice(0, 4).map((s) => (
            <div key={s} className="min-w-[78vw] sm:min-w-64 space-y-2">
              <Skeleton className="h-14 w-full rounded-lg" />
              {[...Array(2)].map((_, i) => <Skeleton key={i} className="h-28 w-full rounded-lg" />)}
            </div>
          ))}
        </div>
      ) : loadError ? (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/5 p-6 text-center">
          <p className="text-sm font-medium text-red-700 dark:text-red-300">Proposals could not be loaded</p>
          <p className="mt-1 text-xs text-(--text-secondary)">{loadError}</p>
        </div>
      ) : proposals.length === 0 ? (
        <div className="rounded-lg border border-dashed border-(--border) p-10 text-center">
          <p className="text-sm font-medium text-(--text-primary)">No proposals yet</p>
          <p className="mt-1 text-sm text-(--text-secondary)">
            Open a business and press Analyse. Its proposal is written for you and lands here as a draft.
          </p>
        </div>
      ) : (
        <div className="flex gap-3 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-3 items-start snap-x snap-mandatory sm:snap-none">
          {STATUSES.map((status) => (
            <ProposalColumn
              key={status}
              status={status}
              proposals={byStatus[status]}
              onSelect={openProposal}
              onDragStart={setDraggedId}
              onDragOver={(e) => { e.preventDefault(); if (overCol !== status) setOverCol(status) }}
              onDrop={(e) => handleDrop(e, status)}
              isOver={overCol === status}
            />
          ))}
        </div>
      )}

      <Sheet open={!!selected} onClose={() => setSelected(null)} width="w-full sm:w-[600px]">
        {selected && (
          <div className="h-full flex flex-col bg-(--surface)">
            <div className="sticky top-0 z-10 bg-(--surface) border-b border-(--border-subtle) px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-(--text-muted)">Proposal for</p>
                  <h2 className="text-base font-semibold text-(--text-primary) truncate">
                    {selected.leads?.business_name || 'Unknown business'}
                  </h2>
                  <p className="text-xs text-(--text-muted) truncate">
                    {[selected.leads?.address, selected.leads?.city].filter(Boolean).join(', ')}
                  </p>
                </div>
                <button
                  onClick={() => setSelected(null)}
                  className="h-8 px-3 rounded-md text-xs font-medium text-(--text-secondary) hover:bg-(--surface-raised) cursor-pointer shrink-0"
                >
                  Close
                </button>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Select
                  aria-label="Proposal stage"
                  value={selected.status}
                  onChange={(e) => void changeStatus(selected, e.target.value as ProposalStatus)}
                  className="h-8 text-xs w-auto"
                >
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>{STATUS_META[s].label}</option>
                  ))}
                </Select>
                <div className="flex rounded-md border border-(--border-subtle) p-0.5 bg-(--surface-raised)">
                  {(['preview', 'edit'] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => setTab(t)}
                      aria-pressed={tab === t}
                      className={cn(
                        'h-7 px-3 rounded text-xs font-medium cursor-pointer transition-colors',
                        tab === t ? 'bg-(--surface) text-(--text-primary) shadow-sm' : 'text-(--text-secondary) hover:text-(--text-primary)'
                      )}
                    >
                      {t === 'preview' ? 'Read' : 'Edit'}
                    </button>
                  ))}
                </div>
                <div className="ml-auto flex items-center gap-1.5">
                  {saved && <span className="text-xs text-(--primary-deep) dark:text-(--primary)">Saved</span>}
                  <Button size="sm" variant="outline" onClick={handleCopy} className="h-8 text-xs">
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                  {tab === 'edit' && (
                    <Button size="sm" onClick={handleSave} isLoading={isSaving} disabled={!dirty} className="h-8 text-xs">
                      Save
                    </Button>
                  )}
                </div>
              </div>
              {actionError && (
                <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-300">{actionError}</p>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {tab === 'edit' ? (
                <div className="space-y-4">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-(--text-secondary)">Title</span>
                    <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="text-sm" />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-(--text-secondary)">
                      Proposal text <span className="text-(--text-muted) font-normal"># heading, - bullet, **bold**</span>
                    </span>
                    <Textarea
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      rows={20}
                      className="text-sm font-mono leading-relaxed"
                    />
                  </label>
                </div>
              ) : (
                <article>
                  <h1 className="text-xl font-semibold text-(--text-primary)">{editTitle}</h1>
                  <p className="mt-1 text-xs text-(--text-muted)">
                    {STATUS_META[selected.status].label} · Updated {formatDate(selected.updatedAt || selected.createdAt)}
                  </p>
                  <div className="mt-4 pt-4 border-t border-(--border-subtle)">{renderMarkdown(editContent)}</div>
                </article>
              )}
            </div>

            <div className="border-t border-(--border-subtle) px-5 py-3 flex items-center justify-between gap-2">
              <button
                onClick={() => { setSelectedLeadId(selected.leadId); setSelected(null) }}
                className="text-xs font-medium text-(--primary-deep) dark:text-(--primary) cursor-pointer hover:underline"
              >
                Open business
              </button>
              <Button
                size="sm"
                variant="ghost"
                onClick={handleDelete}
                isLoading={isDeleting}
                className="h-8 text-xs text-red-600 dark:text-red-400 hover:bg-red-500/10"
              >
                Delete
              </Button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  )
}
