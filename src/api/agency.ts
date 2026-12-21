/** The agency's own profile: what it offers and how prospects reach it. */
import { useEffect, useState } from 'react'
import { apiGet, apiPut } from './client'

export interface AgencyService {
  /** A catalog id from src/lib/industrySolutions.ts, or `custom-…`. */
  id: string
  name: string
  priceFrom: number | null
}

export interface AgencyProfile {
  displayName: string
  tagline: string
  whatsapp: string
  website: string
  bookingUrl: string
  currency: string
  services: AgencyService[]
}

export const EMPTY_AGENCY: AgencyProfile = { displayName: '', tagline: '', whatsapp: '', website: '', bookingUrl: '', currency: 'USD', services: [] }

let cache: Promise<{ agency: AgencyProfile; canEdit: boolean }> | null = null
const listeners = new Set<(a: AgencyProfile) => void>()

export function getAgency(force = false) {
  if (!cache || force) {
    cache = apiGet<{ agency: AgencyProfile; canEdit: boolean }>('/workspace/agency')
    cache.catch(() => { cache = null })
  }
  return cache
}

export async function saveAgency(agency: AgencyProfile) {
  const result = await apiPut<{ agency: AgencyProfile; canEdit: boolean }>('/workspace/agency', agency)
  cache = Promise.resolve(result)
  listeners.forEach((fn) => fn(result.agency))
  return result
}

/** Calls `fn` whenever the agency profile is saved. Returns an unsubscribe. */
export function subscribeAgency(fn: (a: AgencyProfile) => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** The agency profile for display; empty until loaded, and empty if it fails. */
export function useAgencyProfile(): AgencyProfile {
  const [agency, setAgency] = useState<AgencyProfile>(EMPTY_AGENCY)
  useEffect(() => {
    let live = true
    getAgency().then((r) => { if (live) setAgency(r.agency) }).catch(() => {})
    listeners.add(setAgency)
    return () => { live = false; listeners.delete(setAgency) }
  }, [])
  return agency
}

export function formatPrice(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount)
  } catch {
    return `${currency} ${amount}`
  }
}
