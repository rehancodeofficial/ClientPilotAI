import { describe, expect, it } from 'vitest'
import type { Lead } from '@/types'
import { funnelBy, funnelCounts, funnelDepth, pct } from '../funnel'

const L = (extra: Record<string, unknown>) => ({ category: 'restaurant', city: 'Lahore', pipelineStage: 'discovery', audit: {}, ...extra }) as unknown as Lead

describe('funnel', () => {
  it('places each business at the furthest step it reached', () => {
    expect(funnelDepth(L({ audit: undefined }))).toBe(0)
    expect(funnelDepth(L({}))).toBe(1)
    expect(funnelDepth(L({ outreachStatus: 'sent' }))).toBe(2)
    expect(funnelDepth(L({ outcome: { type: 'lost' } }))).toBe(2)
    expect(funnelDepth(L({ outcome: { type: 'replied' } }))).toBe(3)
    expect(funnelDepth(L({ outcome: { type: 'proposal_sent' } }))).toBe(4)
    expect(funnelDepth(L({ pipelineStage: 'client' }))).toBe(5)
  })

  it('counts a business in every step up to its own', () => {
    const counts = funnelCounts([L({}), L({ outcome: { type: 'won' } }), L({ outreachStatus: 'sent' })])
    expect(counts).toEqual([3, 3, 2, 1, 1, 1])
  })

  it('groups by a key and sorts winners first', () => {
    const rows = funnelBy([L({ category: 'clinic' }), L({ outcome: { type: 'won' } }), L({ outcome: { type: 'lost' } })], (l) => l.category)
    expect(rows[0]).toMatchObject({ key: 'restaurant', saved: 2, contacted: 2, won: 1, lost: 1 })
    expect(rows[1]).toMatchObject({ key: 'clinic', contacted: 0 })
  })

  it('pct is null with nothing to divide by', () => {
    expect(pct(1, 0)).toBeNull()
    expect(pct(1, 3)).toBe(33)
  })
})
