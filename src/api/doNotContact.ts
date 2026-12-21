/** Do-not-contact list and the public unsubscribe link. */
import { API_BASE, apiFetch, apiGet, apiPost } from './client'

export interface DoNotContactEntry { email: string; at: string; reason: 'unsubscribed' | 'bounced' | 'complained' | 'manual' }
interface ListResult { entries: DoNotContactEntry[]; canRemove: boolean }

export const getDoNotContact = () => apiGet<ListResult>('/workspace/do-not-contact')
export const addDoNotContact = (email: string) => apiPost<ListResult>('/workspace/do-not-contact', { email })
export const removeDoNotContact = (email: string) =>
  apiFetch<ListResult>('/workspace/do-not-contact', { method: 'DELETE', body: JSON.stringify({ email }) })

async function publicCall<T>(path: string, method: 'GET' | 'POST'): Promise<T> {
  const res = await fetch(`${API_BASE}/public/unsubscribe/${path}`, { method })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body?.error || 'Something went wrong.')
  return body as T
}

export const readUnsubscribeLink = (payload: string, sig: string) =>
  publicCall<{ email: string; sender: string | null }>(`${encodeURIComponent(payload)}/${encodeURIComponent(sig)}`, 'GET')
export const confirmUnsubscribe = (payload: string, sig: string) =>
  publicCall<{ ok: true }>(`${encodeURIComponent(payload)}/${encodeURIComponent(sig)}`, 'POST')
