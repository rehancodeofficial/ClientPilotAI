import { useEffect, useState } from 'react'
import { apiGet } from '@/api/client'

/** Mirrors GET /api/workspace/plan (backend/src/services/planUsage.ts). */
export interface PlanStatus {
  plan: 'free' | 'starter' | 'agency' | 'pro' | 'enterprise'
  name: string
  accountType: 'freelancer' | 'agency'
  seats: { limit: number | null; used: number }
  businesses: { limit: number | null; used: number; remaining: number | null; resetsAt: string }
  /** Missing on an older server. */
  renewal?: { expiresAt: string | null; daysLeft: number | null; expiredFrom: PlanStatus['plan'] | null }
  /** The 14-day free trial, on the free plan only. `ended` = locked to Billing until the workspace pays. */
  trial?: { endsAt: string; daysLeft: number; ended: boolean } | null
  features: {
    aiWriting: boolean; team: boolean
    // Missing on an older server: treated as available (the server still enforces).
    autoFollowUps?: boolean; replyInbox?: boolean; analytics?: boolean; customScoring?: boolean; savedSearches?: number
  }
}

// One request per page load, shared by every component that asks.
let cached: Promise<PlanStatus | null> | null = null
const listeners = new Set<(p: PlanStatus | null) => void>()

function load(force = false) {
  if (!cached || force) {
    cached = apiGet<PlanStatus>('/workspace/plan').catch(() => null)
    cached.then((p) => listeners.forEach((fn) => fn(p)))
  }
  return cached
}

/** Re-read usage after something that changes it (a discovery run). */
export const refreshPlan = () => load(true)

export function usePlan(): PlanStatus | null {
  const [plan, setPlan] = useState<PlanStatus | null>(null)
  useEffect(() => {
    let alive = true
    const set = (p: PlanStatus | null) => { if (alive) setPlan(p) }
    listeners.add(set)
    load().then(set)
    return () => { alive = false; listeners.delete(set) }
  }, [])
  return plan
}

/** Until the plan is known, assume features are available; the server still enforces. */
export const canUseAiWriting = (plan: PlanStatus | null) => plan?.features.aiWriting ?? true

export type PlanFeature = 'autoFollowUps' | 'replyInbox' | 'analytics' | 'customScoring'
/** Until the plan is known, assume available; the server enforces either way. */
export const hasFeature = (plan: PlanStatus | null, feature: PlanFeature) => plan?.features[feature] ?? true
export const savedSearchLimit = (plan: PlanStatus | null) => plan?.features.savedSearches ?? 30
