/** Language for AI-written outreach. Remembered in this browser. */
import { useState } from 'react'

export const OUTREACH_LANGUAGES = ['English', 'Roman Urdu', 'Urdu', 'Hindi', 'Arabic', 'Spanish', 'French', 'German', 'Portuguese', 'Turkish', 'Indonesian'] as const
export type OutreachLanguage = (typeof OUTREACH_LANGUAGES)[number]

const KEY = 'cp_outreach_language'
const read = (): OutreachLanguage => {
  const v = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null
  return (OUTREACH_LANGUAGES as readonly string[]).includes(v ?? '') ? (v as OutreachLanguage) : 'English'
}

export function useOutreachLanguage(): [OutreachLanguage, (l: OutreachLanguage) => void] {
  const [lang, setLang] = useState(read)
  return [lang, (l) => { localStorage.setItem(KEY, l); setLang(l) }]
}
