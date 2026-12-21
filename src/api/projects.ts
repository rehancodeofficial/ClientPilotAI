/** Client projects and lead notes (backend/src/routes/projects.ts, followups.ts). */
import { apiDelete, apiPatch, apiPost } from './client'
import type { ClientProject, LeadNote } from '@/types'

export type ProjectInput = Omit<ClientProject, 'id' | 'createdAt' | 'updatedAt'>

const base = (leadId: string) => `/leads/${encodeURIComponent(leadId)}`

export const createProject = (leadId: string, input: Partial<ProjectInput> & { name: string }) =>
  apiPost<{ projects: ClientProject[] }>(`${base(leadId)}/projects`, input).then((r) => r.projects)
export const updateProject = (leadId: string, id: string, changes: Partial<ProjectInput>) =>
  apiPatch<{ projects: ClientProject[] }>(`${base(leadId)}/projects/${encodeURIComponent(id)}`, changes).then((r) => r.projects)
export const deleteProject = (leadId: string, id: string) =>
  apiDelete<{ projects: ClientProject[] }>(`${base(leadId)}/projects/${encodeURIComponent(id)}`).then((r) => r.projects)

export const addNote = (leadId: string, text: string) =>
  apiPost<{ notes: LeadNote[] }>(`${base(leadId)}/notes`, { text }).then((r) => r.notes)
export const deleteNote = (leadId: string, id: string) =>
  apiDelete<{ notes: LeadNote[] }>(`${base(leadId)}/notes/${encodeURIComponent(id)}`).then((r) => r.notes)

export const PROJECT_STATUS: Record<ClientProject['status'], string> = {
  planned: 'Planned',
  in_progress: 'In progress',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
}

/** Totals per currency, so PKR and USD projects are never added together. */
export function projectTotals(projects: ClientProject[]) {
  const by = new Map<string, { value: number; paid: number; outstanding: number; monthly: number }>()
  for (const p of projects) {
    if (p.status === 'cancelled') continue
    const t = by.get(p.currency) ?? { value: 0, paid: 0, outstanding: 0, monthly: 0 }
    t.value += p.value
    t.paid += p.paid
    t.outstanding += Math.max(0, p.value - p.paid)
    t.monthly += p.monthly
    by.set(p.currency, t)
  }
  return [...by].map(([currency, t]) => ({ currency, ...t }))
}
