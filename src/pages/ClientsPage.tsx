/**
 * Clients: businesses that said yes, the projects sold to them, and the money.
 * A client is a business in the Client stage, marked Won, or with a project.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Input, Skeleton } from '@/components/ui'
import { getAllLeads } from '@/lib/apiClient'
import { createProject, deleteProject, PROJECT_STATUS, projectTotals, updateProject, type ProjectInput } from '@/api/projects'
import { formatPrice, useAgencyProfile } from '@/api/agency'
import { catalogFor } from '@/lib/industrySolutions'
import { useAppStore } from '@/store/useAppStore'
import type { ClientProject, Lead } from '@/types'
import { cn } from '@/lib/utils'

const isClient = (l: Lead) => l.pipelineStage === 'client' || l.outcome?.type === 'won' || (l.projects?.length ?? 0) > 0

const STATUS_TONE: Record<ClientProject['status'], string> = {
  planned: 'bg-zinc-500/10 text-(--text-secondary)',
  in_progress: 'bg-sky-500/10 text-sky-700 dark:text-sky-400',
  delivered: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  cancelled: 'bg-red-500/10 text-red-700 dark:text-red-400',
}

function ProjectForm({ initial, currency, onSave, onCancel, saving }: {
  initial?: ClientProject
  currency: string
  onSave: (v: Partial<ProjectInput> & { name: string }) => void
  onCancel: () => void
  saving: boolean
}) {
  const [v, setV] = useState({
    name: initial?.name ?? '',
    status: initial?.status ?? 'planned' as ClientProject['status'],
    value: initial?.value ?? 0,
    paid: initial?.paid ?? 0,
    monthly: initial?.monthly ?? 0,
    currency: initial?.currency ?? currency,
    dueDate: initial?.dueDate ?? '',
    notes: initial?.notes ?? '',
  })
  const num = (s: string) => (s === '' ? 0 : Math.max(0, Number(s) || 0))
  const field = 'w-full text-sm rounded-md border border-(--border-subtle) bg-(--surface) px-2.5 py-2'
  return (
    <form
      className="rounded-lg border border-(--border-subtle) bg-(--surface-raised) p-3 space-y-2.5"
      onSubmit={(e) => { e.preventDefault(); if (v.name.trim()) onSave({ ...v, name: v.name.trim(), dueDate: v.dueDate || null }) }}
    >
      <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="Project, e.g. Online ordering system" aria-label="Project name" autoFocus />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <label className="text-xs text-(--text-secondary)">Value<input type="number" min={0} inputMode="numeric" className={field} value={v.value || ''} onChange={(e) => setV({ ...v, value: num(e.target.value) })} /></label>
        <label className="text-xs text-(--text-secondary)">Paid<input type="number" min={0} inputMode="numeric" className={field} value={v.paid || ''} onChange={(e) => setV({ ...v, paid: num(e.target.value) })} /></label>
        <label className="text-xs text-(--text-secondary)">Monthly<input type="number" min={0} inputMode="numeric" className={field} value={v.monthly || ''} onChange={(e) => setV({ ...v, monthly: num(e.target.value) })} placeholder="0" /></label>
        <label className="text-xs text-(--text-secondary)">Currency
          <select className={field} value={v.currency} onChange={(e) => setV({ ...v, currency: e.target.value })}>
            {[...new Set([v.currency, 'USD', 'EUR', 'GBP', 'PKR', 'INR', 'AED', 'SAR', 'CAD', 'AUD'])].map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="text-xs text-(--text-secondary)">Status
          <select className={field} value={v.status} onChange={(e) => setV({ ...v, status: e.target.value as ClientProject['status'] })}>
            {Object.entries(PROJECT_STATUS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
        <label className="text-xs text-(--text-secondary)">Due<input type="date" className={field} value={v.dueDate} onChange={(e) => setV({ ...v, dueDate: e.target.value })} /></label>
      </div>
      <textarea className={cn(field, 'min-h-16')} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} placeholder="Notes (scope, links, contacts)" aria-label="Project notes" />
      <div className="flex gap-2">
        <Button type="submit" size="sm" isLoading={saving} disabled={!v.name.trim()}>{initial ? 'Save' : 'Add project'}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

function ClientCard({ lead, currency }: { lead: Lead; currency: string }) {
  const updateLeadStore = useAppStore((s) => s.updateLead)
  const setSelectedLeadId = useAppStore((s) => s.setSelectedLeadId)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const projects = lead.projects ?? []
  const totals = projectTotals(projects)

  const run = async (fn: () => Promise<ClientProject[]>) => {
    setSaving(true); setError(null)
    try { updateLeadStore(lead.id, { projects: await fn() }); setAdding(false); setEditing(null) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save') }
    finally { setSaving(false) }
  }

  return (
    <li className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <button type="button" onClick={() => setSelectedLeadId(lead.id)} className="text-base font-semibold text-(--text-primary) hover:underline text-left cursor-pointer">{lead.name}</button>
          <p className="text-xs text-(--text-muted) capitalize">{[catalogFor(lead.category).label, lead.city].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="text-right text-xs text-(--text-secondary) space-y-0.5">
          {totals.map((t) => (
            <p key={t.currency} className="tabular-nums">
              {formatPrice(t.value, t.currency)} · <span className={t.outstanding > 0 ? 'text-amber-700 dark:text-amber-400' : ''}>{formatPrice(t.outstanding, t.currency)} due</span>
              {t.monthly > 0 && <> · {formatPrice(t.monthly, t.currency)}/mo</>}
            </p>
          ))}
        </div>
      </div>

      {projects.length > 0 && (
        <ul className="divide-y divide-(--border-subtle)">
          {projects.map((p) => editing === p.id ? (
            <li key={p.id} className="py-2">
              <ProjectForm initial={p} currency={currency} saving={saving} onCancel={() => setEditing(null)}
                onSave={(v) => run(() => updateProject(lead.id, p.id, v))} />
            </li>
          ) : (
            <li key={p.id} className="py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">{p.name}</span>
                  <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-medium', STATUS_TONE[p.status])}>{PROJECT_STATUS[p.status]}</span>
                </span>
                <span className="block text-xs text-(--text-muted) tabular-nums">
                  {[
                    p.value > 0 && `${formatPrice(p.paid, p.currency)} of ${formatPrice(p.value, p.currency)} paid`,
                    p.monthly > 0 && `${formatPrice(p.monthly, p.currency)}/month`,
                  ].filter(Boolean).join(' · ')}
                  {p.dueDate && ` · due ${new Date(`${p.dueDate}T00:00:00`).toLocaleDateString()}`}
                </span>
              </span>
              <span className="flex gap-3">
                <button type="button" onClick={() => setEditing(p.id)} className="text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline cursor-pointer">Edit</button>
                <button type="button" onClick={() => { if (confirm(`Delete the project "${p.name}"?`)) run(() => deleteProject(lead.id, p.id)) }} className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer">Delete</button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {adding ? (
        <ProjectForm currency={currency} saving={saving} onCancel={() => setAdding(false)} onSave={(v) => run(() => createProject(lead.id, v))} />
      ) : (
        <Button size="sm" variant="outline" onClick={() => setAdding(true)}>Add project</Button>
      )}
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </li>
  )
}

export function ClientsPage() {
  const leads = useAppStore((s) => s.leads)
  const setLeads = useAppStore((s) => s.setLeads)
  const agency = useAgencyProfile()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  useEffect(() => {
    getAllLeads().then(setLeads).catch((e) => setError(e instanceof Error ? e.message : 'Could not load clients')).finally(() => setLoading(false))
  }, [setLeads])

  const clients = useMemo(() => leads.filter(isClient).sort((a, b) => a.name.localeCompare(b.name)), [leads])
  const shown = query ? clients.filter((c) => c.name.toLowerCase().includes(query.toLowerCase())) : clients
  const totals = useMemo(() => projectTotals(clients.flatMap((c) => c.projects ?? [])), [clients])
  const active = clients.flatMap((c) => c.projects ?? []).filter((p) => p.status === 'in_progress').length

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto w-full space-y-5 text-(--text-primary)">
      <div>
        <h2 className="text-xl sm:text-2xl font-semibold">Clients</h2>
        <p className="text-sm text-(--text-secondary) mt-0.5">Businesses that said yes, what you are building for them, and what is still owed.</p>
      </div>

      {totals.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Contracted', value: (t: typeof totals[number]) => t.value },
            { label: 'Received', value: (t: typeof totals[number]) => t.paid },
            { label: 'Still owed', value: (t: typeof totals[number]) => t.outstanding },
            { label: 'Monthly retainers', value: (t: typeof totals[number]) => t.monthly },
          ].map((k) => (
            <div key={k.label} className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4">
              <p className="text-xs text-(--text-muted)">{k.label}</p>
              {totals.map((t) => <p key={t.currency} className="text-lg font-semibold tabular-nums">{formatPrice(k.value(t), t.currency)}</p>)}
            </div>
          ))}
        </div>
      )}

      {loading ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full rounded-lg" />)}</div>
      ) : error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>
      ) : clients.length === 0 ? (
        <div className="rounded-lg border border-dashed border-(--border) p-8 text-center">
          <p className="font-medium">No clients yet</p>
          <p className="text-sm text-(--text-muted) mt-1">When a business says yes, open it and press <strong>Won</strong> under Follow-up. It will show up here.</p>
          <Link to="/app/pipeline" className="mt-3 inline-block text-sm font-medium text-(--primary) hover:underline">Go to the pipeline</Link>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search clients" className="sm:max-w-xs h-10" aria-label="Search clients" />
            <p className="text-xs text-(--text-muted)">{clients.length} client{clients.length === 1 ? '' : 's'} · {active} project{active === 1 ? '' : 's'} in progress</p>
          </div>
          <ul className="space-y-3">
            {shown.map((lead) => <ClientCard key={lead.id} lead={lead} currency={agency.currency} />)}
          </ul>
        </>
      )}
    </div>
  )
}
