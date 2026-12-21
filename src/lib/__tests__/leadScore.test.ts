import { afterEach, describe, expect, it } from 'vitest'
import type { Lead } from '@/types'
import { DEFAULT_SCORING, explainScore, normalizeScoring, setActiveScoring, type ScoringConfig } from '../leadScore'

const lead = (extra: Partial<Lead> = {}): Lead =>
  ({ id: '1', name: 'Test', category: 'restaurant', city: 'Lahore', score: 0, pipelineStage: 'discovery', outreachMessages: [], ...extra }) as unknown as Lead
const audited = (audit: Record<string, unknown>, extra: Partial<Lead> = {}) => lead({ audit: { auditScore: 0, ...audit } as never, ...extra })

afterEach(() => setActiveScoring(DEFAULT_SCORING, []))

describe('explainScore', () => {
  it('gives no score to a business that was never checked', () => {
    const r = explainScore(lead({ phone: '+92300' } as Partial<Lead>))
    expect(r.checked).toBe(false)
    expect(r.score).toBe(0)
  })

  it('scores a business with no website and no online ordering high', () => {
    const r = explainScore(audited({ websiteExists: 'not_detected', bookingDetected: 'not_detected', orderingDetected: 'not_detected' }, { phone: '+92300' } as Partial<Lead>))
    expect(r.checked).toBe(true)
    expect(r.score).toBeGreaterThanOrEqual(85)
  })

  it('scores a healthy website low', () => {
    const r = explainScore(audited(
      { websiteExists: 'detected', auditScore: 95, bookingDetected: 'detected', orderingDetected: 'detected', mobileIndicator: 'detected', httpsEnabled: 'detected' },
      { websiteUrl: 'https://x.pk', socialLinks: { instagram: 'x' } } as Partial<Lead>,
    ))
    expect(r.score).toBeLessThan(30)
  })

  it('leaves unknown criteria out instead of counting them as zero', () => {
    const r = explainScore(audited({ websiteExists: 'not_detected' }))
    const busy = r.lines.find((l) => l.id === 'busyBusiness')!
    expect(busy.value).toBeNull()
    expect(busy.points).toBe(0)
  })

  it('drops a criterion that is switched off', () => {
    const cfg: ScoringConfig = { ...DEFAULT_SCORING, criteria: { ...DEFAULT_SCORING.criteria, noWebsite: { enabled: false, weight: 8 } } }
    const r = explainScore(audited({ websiteExists: 'not_detected' }), cfg)
    expect(r.lines.some((l) => l.id === 'noWebsite')).toBe(false)
  })

  it('raises businesses of a target type', () => {
    const base = audited({ websiteExists: 'detected', auditScore: 60 }, { websiteUrl: 'https://x.pk' } as Partial<Lead>)
    const cfg = (types: string[]): ScoringConfig => ({ ...DEFAULT_SCORING, priorityCategories: types })
    expect(explainScore(base, cfg(['restaurant'])).score).toBeGreaterThan(explainScore(base, cfg(['clinic'])).score)
  })

  it('shares add up to the score', () => {
    const r = explainScore(audited({ websiteExists: 'not_detected', bookingDetected: 'not_detected' }, { phone: '1' } as Partial<Lead>))
    const sum = r.lines.reduce((n, l) => n + l.points, 0)
    expect(Math.abs(sum - r.score)).toBeLessThanOrEqual(r.lines.length) // rounding per line
  })
})

describe('normalizeScoring', () => {
  it('fills missing criteria with defaults and clamps weights', () => {
    const c = normalizeScoring({ criteria: { noWebsite: { enabled: true, weight: 99 } } })
    expect(c.criteria.noWebsite.weight).toBe(10)
    expect(c.criteria.reachable).toEqual(DEFAULT_SCORING.criteria.reachable)
  })
  it('survives garbage', () => {
    expect(normalizeScoring('nope')).toEqual(DEFAULT_SCORING)
  })
})
