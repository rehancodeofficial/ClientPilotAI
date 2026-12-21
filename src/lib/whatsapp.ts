/**
 * WhatsApp click-to-chat helpers. wa.me needs the number in international form
 * with no "+", spaces or leading zeros; a local number ("0300 1234567") can't be
 * turned into one without knowing the country, so it is reported as such rather
 * than guessed.
 */
export interface WhatsAppNumber {
  /** Digits for wa.me, when the number is international. */
  digits: string | null
  /** True when the number has no country code. */
  needsCountryCode: boolean
}

export function parseWhatsAppNumber(raw: string): WhatsAppNumber {
  const trimmed = raw.trim()
  if (!trimmed) return { digits: null, needsCountryCode: false }
  let digits = trimmed.replace(/[^\d+]/g, '')
  const international = digits.startsWith('+') || digits.startsWith('00')
  digits = digits.replace(/^\+/, '').replace(/^00/, '').replace(/\D/g, '')
  if (!international) return { digits: null, needsCountryCode: true }
  // E.164 allows 8-15 digits including the country code.
  return digits.length >= 8 && digits.length <= 15 ? { digits, needsCountryCode: false } : { digits: null, needsCountryCode: false }
}

export function whatsAppUrl(digits: string, text: string): string {
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}
