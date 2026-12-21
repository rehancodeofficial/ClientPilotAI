/**
 * The lead score (0-100): how good a prospect a business is for this workspace.
 *
 * It replaces a fixed formula that filled missing data with "neutral" values, so
 * scores looked arbitrary. Here every point comes from a named criterion the
 * workspace can switch off or re-weight in Settings (workspaces.settings.scoring):
 *
 *   score = 100 × Σ(weight × value) / Σ(weight)    over criteria we have data for
 *
 * Each criterion's value is 0..1, or null when we don't know yet (not checked),
 * and a null criterion is left out instead of guessed. `explainScore` returns the
 * per-criterion contribution so the panel can show why a business got its number.
 */
import type { Lead } from '@/types'
import { industrySolutionsFor } from './industrySolutions'

export type CriterionId =
  | 'noWebsite'
  | 'websiteProblems'
  | 'missingBookingOrdering'
  | 'notMobileOrSecure'
  | 'noSocial'
  | 'reachable'
  | 'busyBusiness'
  | 'priorityCategory'
  | 'youBuildIt'

export interface CriterionSetting { enabled: boolean; weight: number }

export interface ScoringConfig {
  criteria: Record<CriterionId, CriterionSetting>
  /** Business types to favour (category ids); empty means no preference. */
  priorityCategories: string[]
}

export const CRITERIA: { id: CriterionId; label: string; help: string }[] = [
  { id: 'noWebsite', label: 'No website', help: 'The check found no website for the business.' },
  { id: 'websiteProblems', label: 'Website has problems', help: 'The site is down, or the check scored it low.' },
  { id: 'missingBookingOrdering', label: 'No online booking or ordering', help: 'The check confirmed customers cannot book or order online.' },
  { id: 'notMobileOrSecure', label: 'Not mobile-friendly or not secure', help: 'The site fails the phone test or has no HTTPS.' },
  { id: 'noSocial', label: 'No social pages', help: 'No Instagram or Facebook page was found.' },
  { id: 'reachable', label: 'Easy to contact', help: 'An email scores full marks, a phone number alone a little less.' },
  { id: 'busyBusiness', label: 'Busy business', help: 'Many Google reviews: customers come, so it can afford the work.' },
  { id: 'priorityCategory', label: 'Business type you target', help: 'The business is one of the types you picked below.' },
  { id: 'youBuildIt', label: 'Needs something you build', help: 'A confirmed gap matches a service in your agency profile.' },
]

export const DEFAULT_SCORING: ScoringConfig = {
  criteria: {
    noWebsite: { enabled: true, weight: 8 },
    websiteProblems: { enabled: true, weight: 7 },
    missingBookingOrdering: { enabled: true, weight: 6 },
    notMobileOrSecure: { enabled: true, weight: 4 },
    noSocial: { enabled: true, weight: 2 },
    reachable: { enabled: true, weight: 6 },
    busyBusiness: { enabled: true, weight: 5 },
    priorityCategory: { enabled: true, weight: 5 },
    youBuildIt: { enabled: true, weight: 6 },
  },
  priorityCategories: [],
}

/** Fills gaps from defaults so an older or partial saved config still works. */
export function normalizeScoring(raw: unknown): ScoringConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<ScoringConfig>
  const criteria = { ...DEFAULT_SCORING.criteria }
  for (const { id } of CRITERIA) {
    const c = r.criteria?.[id]
    if (c && typeof c === 'object') {
      criteria[id] = {
        enabled: c.enabled !== false,
        weight: Math.min(10, Math.max(0, Math.round(Number(c.weight) || 0))),
      }
    }
  }
  return { criteria, priorityCategories: Array.isArray(r.priorityCategories) ? r.priorityCategories.filter((x) => typeof x === 'string') : [] }
}

// ── Active config (set once Settings load; used by the store to score leads) ──
let active: ScoringConfig = DEFAULT_SCORING
let offeredServices = new Set<string>()

export function setActiveScoring(config: ScoringConfig, services?: string[]) {
  active = config
  if (services) offeredServices = new Set(services)
}
export const getActiveScoring = () => active

/** Each criterion's value for this business: 0..1, or null when unknown. */
function values(lead: Lead, config: ScoringConfig): Record<CriterionId, number | null> {
  const a = lead.audit
  const hasSite = !!(lead.websiteUrl || lead.website)
  const siteSeen = !!a && a.websiteExists === 'detected'
  const siteDown = hasSite && lead.websiteReachable === false
  const reviews = lead.google?.reviewCount ?? lead.reviewCount

  const det = (v: string | undefined) => (v === 'not_detected' ? 1 : v === 'detected' ? 0 : null)
  const anyOf = (...xs: (number | null)[]) => {
    const known = xs.filter((x): x is number => x !== null)
    return known.length ? Math.max(...known) : null
  }

  return {
    noWebsite: hasSite ? 0 : a ? 1 : null,
    websiteProblems: !hasSite ? null : siteDown ? 1 : siteSeen && a!.auditScore > 0 ? Math.max(0, Math.min(1, (100 - a!.auditScore) / 100)) : null,
    missingBookingOrdering: !hasSite && a ? 1 : siteSeen ? anyOf(det(a!.bookingDetected), det(a!.orderingDetected)) : null,
    notMobileOrSecure: siteSeen ? anyOf(det(a!.mobileIndicator), det(a!.httpsEnabled)) : null,
    noSocial: lead.socialLinks && Object.keys(lead.socialLinks).length ? 0 : a ? 1 : null,
    reachable: lead.contactEmail ? 1 : lead.contactPhone || lead.phone ? 0.8 : 0,
    busyBusiness: typeof reviews === 'number' ? (reviews >= 100 ? 1 : reviews >= 30 ? 0.7 : reviews > 0 ? 0.4 : 0.1) : null,
    priorityCategory: config.priorityCategories.length ? (config.priorityCategories.includes(lead.category) ? 1 : 0) : null,
    youBuildIt: offeredServices.size === 0 ? null
      : industrySolutionsFor(lead).some((s) => s.state === 'gap' && offeredServices.has(s.id)) ? 1 : 0,
  }
}

export interface ScoreLine { id: CriterionId; label: string; weight: number; value: number | null; points: number }

/** The score and how it was reached. `checked` is false when nothing is known yet. */
export function explainScore(lead: Lead, config: ScoringConfig = active): { score: number; checked: boolean; lines: ScoreLine[] } {
  const v = values(lead, config)
  let total = 0
  let max = 0
  const lines: ScoreLine[] = []
  for (const { id, label } of CRITERIA) {
    const c = config.criteria[id]
    if (!c.enabled || c.weight <= 0) continue
    const value = v[id]
    if (value !== null) { total += c.weight * value; max += c.weight }
    lines.push({ id, label, weight: c.weight, value, points: value === null ? 0 : c.weight * value })
  }
  // Only "easy to contact" known (always is) means the business was never checked.
  const knownBeyondContact = lines.some((l) => l.value !== null && l.id !== 'reachable')
  const score = max > 0 ? Math.round((100 * total) / max) : 0
  // Turn points into the share of the final score for display.
  for (const l of lines) l.points = max > 0 ? Math.round((100 * l.points) / max) : 0
  return { score: knownBeyondContact ? score : 0, checked: knownBeyondContact, lines }
}

/** The lead with `score` recomputed from the active criteria. */
export function applyScore<T extends Lead>(lead: T): T {
  const { score } = explainScore(lead)
  return lead.score === score ? lead : { ...lead, score }
}
