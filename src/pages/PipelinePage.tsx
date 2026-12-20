import { useEffect, useMemo, useState } from 'react'
import {
  DndContext, DragOverlay, closestCorners, PointerSensor, KeyboardSensor,
  useDroppable, useSensor, useSensors, type DragStartEvent, type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Input, Skeleton } from '@/components/ui'
import { getAllLeads, updateLeadStage } from '@/lib/apiClient'
import { useAppStore } from '@/store/useAppStore'
import { isSaved } from '@/components/leads/SaveButton'
import { ContactChips } from '@/components/leads/ContactChips'
import type { Lead, PipelineStage } from '@/types'
import { cn, getCategoryLabel, getPipelineLabel } from '@/lib/utils'

const STAGES: PipelineStage[] = ['discovery', 'qualified', 'contacted', 'client']

/** What each stage means, so the board explains itself. */
const STAGE_META: Record<PipelineStage, { hint: string; dot: string }> = {
  discovery: { hint: 'Saved, not reviewed yet', dot: 'bg-sky-500' },
  qualified: { hint: 'Worth pitching', dot: 'bg-amber-500' },
  contacted: { hint: 'Email sent or called', dot: 'bg-violet-500' },
  client: { hint: 'Won', dot: 'bg-(--primary)' },
}

function scoreTone(score: number) {
  if (score >= 75) return 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)'
  if (score >= 50) return 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
  return 'bg-(--surface-raised) text-(--text-secondary)'
}

/** The one website fact worth showing on a card, or nothing when the site is fine. */
function websiteNote(lead: Lead): string | null {
  // A missing site already shows as a crossed-out chip; only flag an old one.
  if ((lead.websiteUrl || lead.website) && lead.websiteStatus === 'outdated') return 'Outdated site'
  return null
}

// ── Card ─────────────────────────────────────────────────────
function CardBody({ lead, onMove }: { lead: Lead; onMove?: (stage: PipelineStage) => void }) {
  const note = websiteNote(lead)
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-(--text-primary) leading-snug line-clamp-2">{lead.name}</p>
        <span className={cn('shrink-0 text-xs font-semibold tabular-nums px-1.5 py-0.5 rounded', scoreTone(lead.score))}>
          {lead.score}
        </span>
      </div>
      <p className="mt-0.5 text-xs text-(--text-muted) truncate">
        {[getCategoryLabel(lead.category), lead.city].filter(Boolean).join(' · ')}
      </p>
      <div className="mt-2.5 min-w-0 [&_a]:max-w-full!">
        <ContactChips lead={lead} compact />
      </div>
      {(note || onMove) && (
        <div className="mt-2.5 pt-2.5 border-t border-(--border-subtle) flex items-center justify-between gap-2">
          <span className="text-[11px] text-amber-700 dark:text-amber-300 truncate">{note ?? ''}</span>
          {onMove && (
            <select
              aria-label={`Move ${lead.name} to stage`}
              value={lead.pipelineStage}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => onMove(e.target.value as PipelineStage)}
              className="h-7 px-1.5 text-[11px] rounded-md border border-(--border-subtle) bg-(--surface) text-(--text-secondary) cursor-pointer hover:border-(--border)"
            >
              {STAGES.map((s) => (
                <option key={s} value={s}>{getPipelineLabel(s)}</option>
              ))}
            </select>
          )}
        </div>
      )}
    </>
  )
}

function KanbanCard({ lead, onMove }: { lead: Lead; onMove: (stage: PipelineStage) => void }) {
  const setSelectedLeadId = useAppStore((s) => s.setSelectedLeadId)
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: lead.id })

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      onClick={() => setSelectedLeadId(lead.id)}
      className={cn(
        'rounded-lg border border-(--border-subtle) bg-(--surface) p-3 cursor-grab active:cursor-grabbing touch-manipulation',
        'hover:border-(--border) hover:shadow-sm transition-[border-color,box-shadow]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--primary)',
        isDragging && 'opacity-40'
      )}
    >
      <CardBody lead={lead} onMove={onMove} />
    </div>
  )
}

// ── Column ───────────────────────────────────────────────────
function KanbanColumn({
  stage,
  leads,
  onMove,
}: {
  stage: PipelineStage
  leads: Lead[]
  onMove: (leadId: string, stage: PipelineStage) => void
}) {
  // The column itself is a drop target, so an empty column still accepts cards.
  const { setNodeRef, isOver } = useDroppable({ id: `stage:${stage}` })
  const meta = STAGE_META[stage]

  return (
    <section
      aria-label={getPipelineLabel(stage)}
      className="flex flex-col min-w-[80vw] max-w-[80vw] sm:min-w-0 sm:max-w-none snap-start rounded-xl bg-(--surface-raised) border border-(--border-subtle)"
    >
      <header className="px-3 pt-3 pb-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={cn('h-2 w-2 rounded-full shrink-0', meta.dot)} />
            <h3 className="text-sm font-semibold text-(--text-primary)">{getPipelineLabel(stage)}</h3>
          </div>
          <span className="text-xs tabular-nums text-(--text-secondary) bg-(--surface) border border-(--border-subtle) px-1.5 py-0.5 rounded">
            {leads.length}
          </span>
        </div>
        <p className="mt-0.5 text-[11px] text-(--text-muted)">{meta.hint}</p>
      </header>

      <SortableContext items={leads.map((l) => l.id)} strategy={verticalListSortingStrategy}>
        <div
          ref={setNodeRef}
          className={cn(
            'flex-1 space-y-2 p-2 pt-1 min-h-40 rounded-b-xl transition-colors',
            isOver && 'bg-(--primary-soft)'
          )}
        >
          {leads.length === 0 ? (
            <div className="h-24 rounded-lg border border-dashed border-(--border) flex items-center justify-center px-3 text-center">
              <p className="text-xs text-(--text-muted)">Drag a business here</p>
            </div>
          ) : (
            leads.map((lead) => (
              <KanbanCard key={lead.id} lead={lead} onMove={(next) => onMove(lead.id, next)} />
            ))
          )}
        </div>
      </SortableContext>
    </section>
  )
}

// ── Page ─────────────────────────────────────────────────────
export function PipelinePage() {
  const leads = useAppStore((s) => s.leads)
  const setLeads = useAppStore((s) => s.setLeads)
  const updateLeadStageStore = useAppStore((s) => s.updateLeadStage)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [moveError, setMoveError] = useState<string | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [search, setSearch] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    getAllLeads()
      .then((data) => {
        if (active) setLeads(data)
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'The pipeline could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [setLeads])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor)
  )

  // Only businesses the user saved (or already moved along) belong here,
  // not every place a search turned up.
  const board = useMemo(() => {
    const q = search.trim().toLowerCase()
    return leads
      .filter(isSaved)
      .filter((l) => !q || `${l.name} ${l.city} ${l.address ?? ''} ${l.category}`.toLowerCase().includes(q))
  }, [leads, search])

  const byStage = useMemo(() => {
    const map: Record<PipelineStage, Lead[]> = { discovery: [], qualified: [], contacted: [], client: [] }
    for (const lead of board) (map[lead.pipelineStage] ?? map.discovery).push(lead)
    for (const stage of STAGES) map[stage].sort((a, b) => b.score - a.score)
    return map
  }, [board])

  const totalSaved = useMemo(() => leads.filter(isSaved).length, [leads])

  const moveLead = async (leadId: string, stage: PipelineStage) => {
    const lead = leads.find((l) => l.id === leadId)
    if (!lead || lead.pipelineStage === stage) return
    const previous = lead.pipelineStage
    setMoveError(null)
    updateLeadStageStore(leadId, stage)
    try {
      await updateLeadStage(leadId, stage)
    } catch (err: unknown) {
      updateLeadStageStore(leadId, previous)
      setMoveError(`${lead.name} could not be moved: ${err instanceof Error ? err.message : 'try again'}`)
    }
  }

  const handleDragEnd = (e: DragEndEvent) => {
    setActiveId(null)
    const { active, over } = e
    if (!over) return
    const overId = String(over.id)
    const target = overId.startsWith('stage:')
      ? (overId.slice(6) as PipelineStage)
      : leads.find((l) => l.id === overId)?.pipelineStage
    if (target) void moveLead(String(active.id), target)
  }

  const activeLead = leads.find((l) => l.id === activeId)

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5 w-full max-w-7xl mx-auto">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-semibold text-(--text-primary)">Pipeline</h2>
          <p className="text-sm text-(--text-secondary) mt-0.5">
            Move saved businesses from first look to client. Drag a card, or pick its stage.
          </p>
        </div>
        {!loading && !error && (
          <span className="shrink-0 text-xs tabular-nums bg-(--surface) border border-(--border-subtle) text-(--text-secondary) px-2 py-1 rounded-md">
            {byStage.client.length} won · {totalSaved} saved
          </span>
        )}
      </div>

      {!loading && !error && totalSaved > 0 && (
        <Input
          placeholder="Search by name, area or type"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-11 sm:h-10 text-sm sm:max-w-sm"
        />
      )}

      {moveError && (
        <div role="alert" className="flex items-start justify-between gap-3 text-sm text-red-700 dark:text-red-300 bg-red-500/10 rounded-md px-3 py-2">
          <span>{moveError}</span>
          <button onClick={() => setMoveError(null)} className="text-xs font-medium cursor-pointer shrink-0">Dismiss</button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-flow-col auto-cols-[80vw] sm:grid-flow-row sm:grid-cols-2 lg:grid-cols-4 gap-3 overflow-x-auto">
          {STAGES.map((s) => (
            <div key={s} className="space-y-2">
              <Skeleton className="h-14 w-full rounded-lg" />
              {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-lg" />)}
            </div>
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/5 p-6 text-center">
          <p className="text-sm font-medium text-red-700 dark:text-red-300">The pipeline could not be loaded</p>
          <p className="mt-1 text-xs text-(--text-secondary)">{error}</p>
        </div>
      ) : totalSaved === 0 ? (
        <div className="rounded-lg border border-dashed border-(--border) p-10 text-center">
          <p className="text-sm font-medium text-(--text-primary)">No saved businesses yet</p>
          <p className="mt-1 text-sm text-(--text-secondary)">Save businesses from Find and they appear here under Discovery.</p>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={(e: DragStartEvent) => setActiveId(String(e.active.id))}
          onDragCancel={() => setActiveId(null)}
          onDragEnd={handleDragEnd}
        >
          <div className="flex sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-3 overflow-x-auto sm:overflow-visible -mx-4 px-4 sm:mx-0 sm:px-0 pb-2 snap-x snap-mandatory sm:snap-none items-start">
            {STAGES.map((stage) => (
              <KanbanColumn key={stage} stage={stage} leads={byStage[stage]} onMove={moveLead} />
            ))}
          </div>

          <DragOverlay>
            {activeLead && (
              <div className="rounded-lg border border-(--primary) bg-(--surface) p-3 shadow-xl rotate-1 cursor-grabbing">
                <CardBody lead={activeLead} />
              </div>
            )}
          </DragOverlay>
        </DndContext>
      )}
    </div>
  )
}
