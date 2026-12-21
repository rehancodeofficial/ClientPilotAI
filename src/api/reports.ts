/** Shareable audit reports (see backend/src/routes/reports.ts). */
import { API_BASE, apiDelete, apiPost } from './client'

export interface ShareInfo {
  url: string
  createdAt: string
  lastViewedAt: string | null
  views: number
}

/** The link as this app serves it, whatever FRONTEND_URL the backend has. */
export const reportLink = (leadId: string, token: string) => `${window.location.origin}/r/${leadId}/${token}`

export async function createReportLink(leadId: string): Promise<ShareInfo> {
  const info = await apiPost<ShareInfo>(`/leads/${encodeURIComponent(leadId)}/share`, {})
  const token = info.url.split('/r/')[1]?.split('/')[1] ?? ''
  return { ...info, url: reportLink(leadId, token) }
}

export async function turnOffReportLink(leadId: string): Promise<void> {
  await apiDelete(`/leads/${encodeURIComponent(leadId)}/share`)
}

export type Detection = 'detected' | 'not_detected' | 'unknown'

export interface PublicReport {
  business: { name: string; category: string; city: string | null; address: string | null; website: string | null }
  checkedAt: string | null
  audited: boolean
  detections: Record<'websiteExists' | 'httpsEnabled' | 'mobileIndicator' | 'bookingDetected' | 'orderingDetected' | 'contactFormDetected' | 'socialPresenceDetected', Detection> | null
  website: {
    reachable: boolean
    blocked: string | null
    score: number | null
    grade: string | null
    verdict: string | null
    categories: { label: string; score: number; grade: string }[]
    issues: { title: string; detail: string; recommendation: string; severity: 'critical' | 'high' | 'medium' | 'low' }[]
    strengths: string[]
    lighthouse: { performance: number | null; accessibility: number | null; bestPractices: number | null; seo: number | null } | null
    certificateDaysLeft: number | null
  } | null
  solutions: { service: string; detectedProblem: string; expectedBenefit: string; deliverables: string[] }[]
  agency: { name: string | null; tagline: string | null; contactName: string | null; email: string | null; whatsapp: string | null; website: string | null; bookingUrl: string | null }
}

/** Public: no sign-in. Throws with the server's message on 404. */
export async function fetchPublicReport(leadId: string, token: string): Promise<PublicReport> {
  const res = await fetch(`${API_BASE}/public/reports/${encodeURIComponent(leadId)}/${encodeURIComponent(token)}`)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body?.error || 'This report could not be loaded.')
  return body as PublicReport
}
