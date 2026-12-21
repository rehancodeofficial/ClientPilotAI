import { describe, expect, it } from 'vitest'
import { toCsv } from '../exportCsv'
import { parseWhatsAppNumber, whatsAppUrl } from '../whatsapp'
import { projectTotals } from '@/api/projects'
import type { ClientProject } from '@/types'

describe('toCsv', () => {
  it('quotes cells and escapes quotes', () => {
    expect(toCsv(['a'], [['say "hi"']])).toBe('"a"\r\n"say ""hi"""')
  })
  it('neutralises spreadsheet formulas', () => {
    for (const bad of ['=HYPERLINK("x")', '+1', '-2+3', '@SUM(A1)']) {
      expect(toCsv(['a'], [[bad]]).split('\r\n')[1].startsWith(`"'`)).toBe(true)
    }
  })
  it('leaves numbers alone, even negative ones', () => {
    expect(toCsv(['n'], [[-5]])).toBe('"n"\r\n"-5"')
  })
})

describe('WhatsApp numbers', () => {
  it('accepts international numbers', () => {
    expect(parseWhatsAppNumber('+92 300 1234567')).toEqual({ digits: '923001234567', needsCountryCode: false })
    expect(parseWhatsAppNumber('0092-300-1234567').digits).toBe('923001234567')
  })
  it('asks for a country code instead of guessing', () => {
    expect(parseWhatsAppNumber('0300 1234567')).toEqual({ digits: null, needsCountryCode: true })
  })
  it('rejects impossible lengths', () => {
    expect(parseWhatsAppNumber('+12').digits).toBeNull()
  })
  it('encodes the message', () => {
    expect(whatsAppUrl('92300', 'a b&c')).toBe('https://wa.me/92300?text=a%20b%26c')
  })
})

describe('projectTotals', () => {
  const p = (x: Partial<ClientProject>): ClientProject => ({ id: '1', name: 'p', status: 'in_progress', value: 0, paid: 0, monthly: 0, currency: 'PKR', dueDate: null, notes: '', createdAt: '', updatedAt: '', ...x })
  it('adds per currency, never across', () => {
    const t = projectTotals([p({ value: 100, paid: 40 }), p({ value: 50, paid: 60 }), p({ currency: 'USD', value: 10 })])
    expect(t.find((x) => x.currency === 'PKR')).toMatchObject({ value: 150, paid: 100, outstanding: 60 })
    expect(t.find((x) => x.currency === 'USD')).toMatchObject({ value: 10, outstanding: 10 })
  })
  it('skips cancelled projects', () => {
    expect(projectTotals([p({ status: 'cancelled', value: 100 })])).toEqual([])
  })
})
