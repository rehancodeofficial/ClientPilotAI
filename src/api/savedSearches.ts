/** Saved Find searches, shared by the workspace (backend: /api/workspace/saved-searches). */
import { apiGet, apiPut } from './client'

export interface SavedSearch {
  id: string
  name: string
  place: string
  center: [number, number]
  radius: number
  types: string[]
  custom: string
  createdAt: string
  lastRunAt: string | null
}

export const getSavedSearches = () => apiGet<{ searches: SavedSearch[] }>('/workspace/saved-searches').then((r) => r.searches)
export const putSavedSearches = (searches: SavedSearch[]) =>
  apiPut<{ searches: SavedSearch[] }>('/workspace/saved-searches', { searches }).then((r) => r.searches)
