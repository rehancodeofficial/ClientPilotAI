import { apiFetch, apiGet } from './client'
import type { PlanStatus } from '@/lib/usePlan'

export type Period = 'monthly' | 'annual'
export type RenewablePlan = 'starter' | 'agency' | 'pro'

export interface BillingRequest {
  id: string; plan: RenewablePlan; planName: string; period: Period; amount: number; currency: string
  method: string; reference: string; note: string | null
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'; adminNote: string | null; createdAt: string; reviewedAt: string | null
}
export interface Payment {
  id: string; plan: string; planName: string; period: Period; amount: number; currency: string
  method: string; reference: string | null; periodStart: string; periodEnd: string; createdAt: string
}
export interface BillingOverview {
  status: PlanStatus
  isOwner: boolean
  /** False until the billing tables exist (migration 00021). */
  ready: boolean
  prices: { plan: RenewablePlan; name: string; monthly: number; annual: number; annualPerMonth: number }[]
  currency: string
  instructions: { text: string; methods: string[] } | null
  requests: BillingRequest[]
  payments: Payment[]
}
export interface Announcement { id: string; title: string; body: string; level: 'info' | 'success' | 'warning' }

export const getBilling = () => apiGet<BillingOverview>('/billing')
export const sendRenewalRequest = (body: { plan: RenewablePlan; period: Period; method: string; reference: string; note?: string }) =>
  apiFetch<BillingRequest>('/billing/requests', { method: 'POST', body: JSON.stringify(body) })
export const cancelRenewalRequest = (id: string) => apiFetch<{ ok: true }>(`/billing/requests/${id}`, { method: 'DELETE' })
export const getAnnouncements = () => apiGet<Announcement[]>('/announcements')
