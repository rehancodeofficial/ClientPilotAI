/**
 * A short phone script for this business, built from what the check found and
 * the items ticked under "What to pitch". No AI needed; English or Roman Urdu.
 */
import { useState } from 'react'
import type { Lead } from '@/types'
import { usePitchPicks } from '@/lib/pitchPicks'
import { catalogFor, industrySolutionsFor } from '@/lib/industrySolutions'
import { useAgencyProfile } from '@/api/agency'
import { cn } from '@/lib/utils'

type Lang = 'en' | 'ur'

function buildScript(lead: Lead, offers: string[], problem: string | null, sender: string, lang: Lang) {
  const label = catalogFor(lead.category).label
  // Lower-case the first letter unless it starts an acronym (SSL, SEO, QR).
  const lc = (t: string) => (/^[A-Z]{2}/.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1))
  const list = offers.slice(0, 3).map(lc)
  const offer = list.length ? (list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`) : null
  const noSite = !!lead.audit && !(lead.websiteUrl || lead.website)
  if (lang === 'ur') {
    return [
      { step: 'Salam', text: `Assalam o alaikum, kya meri baat ${lead.name} ke owner ya manager se ho rahi hai? Main ${sender} bol raha/rahi hoon. Sirf do minute lunga/lungi.` },
      { step: 'Wajah', text: noSite
        ? `Main online ${label} dhoond raha tha, aap ka naam aaya lekin aap ki koi website nahi mili, is liye customer online order ya booking nahi kar sakte.`
        : problem ? `Main ne aap ki website check ki. Ek cheez nazar aayi: ${problem}.` : `Main ne online aap ka business dekha aur kuch cheezen nazar aayin jo aur customer la sakti hain.` },
      { step: 'Sawal', text: `Abhi zyada customer aap tak kaise aate hain: phone, WhatsApp, ya walk-in?` },
      { step: 'Offer', text: offer ? `Main ${label} ke liye ${offer} banata/banati hoon. Is se aap ka time bachega aur customer barhenge.` : `Main local businesses ke liye website aur online systems banata/banati hoon.` },
      { step: 'Agla qadam', text: `Kya main aap ko WhatsApp par ek free report bhej doon jis mein yeh sab likha ho? Phir aap ki marzi.` },
    ]
  }
  return [
    { step: 'Opener', text: `Hi, am I speaking with the owner or manager of ${lead.name}? This is ${sender}. I'll take two minutes, is now OK?` },
    { step: 'Reason', text: noSite
      ? `I was looking for a ${label} online. You came up, but I couldn't find a website, so people can't order or book with you online.`
      : problem ? `I had a look at your website and noticed one thing: ${problem}.` : `I came across your business online and noticed a few things that could bring you more customers.` },
    { step: 'Question', text: `How do most customers reach you today: phone, WhatsApp, or walk-in?` },
    { step: 'Offer', text: offer ? `I build ${offer} for businesses like yours. It saves you time and brings in more customers.` : `I build websites and simple online systems for local businesses.` },
    { step: 'Next step', text: `Can I send you a short free report on WhatsApp with what I found? No obligation.` },
  ]
}

const OBJECTIONS: Record<Lang, { q: string; a: string }[]> = {
  en: [
    { q: '"We get enough customers."', a: 'Great. This is about not losing the ones who search online at 11pm and go to whoever lets them order or book.' },
    { q: '"It\'s too expensive."', a: 'We can start small with one thing that pays for itself, and add more later. I\'ll put the price in the report.' },
    { q: '"Send me details."', a: 'Sure. Is this number on WhatsApp? I\'ll send the report today and call back on [day].' },
    { q: '"Not interested."', a: 'No problem, thank you for your time. Can I leave my number in case it\'s useful later?' },
  ],
  ur: [
    { q: '"Hamare paas customer kaafi hain."', a: 'Bahut acha. Baat un customers ki hai jo raat ko online dhoondte hain aur jahan order ya booking ho sake wahan chale jate hain.' },
    { q: '"Bahut mehenga hoga."', a: 'Hum ek chhoti cheez se shuru kar sakte hain jo apna kharcha khud nikal le. Price main report mein likh doonga/doongi.' },
    { q: '"Details bhej dein."', a: 'Zaroor. Kya yeh number WhatsApp par hai? Aaj report bhej deta/deti hoon aur [din] ko call karunga/karungi.' },
    { q: '"Dilchaspi nahi."', a: 'Koi baat nahi, waqt dene ka shukriya. Apna number chhod doon, shayad baad mein kaam aaye?' },
  ],
}

export function CallScript({ lead }: { lead: Lead }) {
  const picks = usePitchPicks(lead.id)
  const agency = useAgencyProfile()
  const [lang, setLang] = useState<Lang>('en')
  const [copied, setCopied] = useState(false)
  const gap = industrySolutionsFor(lead).find((s) => s.state === 'gap')
  const fix = lead.audit?.auditData?.solutions?.[0]
  const offers = picks.length ? picks.map((p) => p.service) : [fix?.service ?? gap?.name].filter((x): x is string => !!x)
  const raw = picks.find((p) => p.problem)?.problem ?? fix?.detectedProblem ?? gap?.evidence ?? null
  const problem = raw ? raw.charAt(0).toLowerCase() + raw.slice(1).replace(/\.$/, '') : null
  const sender = agency.displayName || (lang === 'ur' ? '[aap ka naam]' : '[your name]')
  const script = buildScript(lead, offers, problem, sender, lang)
  const phone = lead.contactPhone || lead.phone

  const copy = async () => {
    const text = script.map((s) => `${s.step}: ${s.text}`).join('\n\n') + '\n\n' + OBJECTIONS[lang].map((o) => `${o.q}\n${o.a}`).join('\n\n')
    await navigator.clipboard.writeText(text)
    setCopied(true); setTimeout(() => setCopied(false), 1500)
  }

  return (
    <section className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">Call script</p>
          <p className="text-xs text-(--text-muted)">From the check{picks.length ? ' and what you ticked' : ''}. Say it in your own words.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-md border border-(--border-subtle) overflow-hidden text-xs" role="group" aria-label="Script language">
            {([['en', 'English'], ['ur', 'Roman Urdu']] as const).map(([id, label]) => (
              <button key={id} type="button" onClick={() => setLang(id)} aria-pressed={lang === id}
                className={cn('px-2.5 py-1 cursor-pointer', lang === id ? 'bg-(--primary-soft) font-medium text-(--primary-deep) dark:text-(--primary)' : 'text-(--text-secondary)')}>{label}</button>
            ))}
          </div>
          <button type="button" onClick={copy} className="text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline cursor-pointer">{copied ? 'Copied' : 'Copy'}</button>
        </div>
      </div>
      <ol className="space-y-2">
        {script.map((s, i) => (
          <li key={s.step} className="flex gap-3">
            <span className="h-5 w-5 shrink-0 rounded-full bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary) text-[11px] font-semibold flex items-center justify-center mt-0.5">{i + 1}</span>
            <p className="text-sm"><span className="font-medium">{s.step}: </span><span className="text-(--text-secondary)">{s.text}</span></p>
          </li>
        ))}
      </ol>
      <details className="text-sm">
        <summary className="cursor-pointer text-xs font-medium text-(--text-secondary)">If they say…</summary>
        <ul className="mt-2 space-y-2">
          {OBJECTIONS[lang].map((o) => (
            <li key={o.q}><p className="font-medium">{o.q}</p><p className="text-(--text-secondary)">{o.a}</p></li>
          ))}
        </ul>
      </details>
      {phone && <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="inline-block text-sm font-medium text-(--primary) hover:underline">Call {phone}</a>}
    </section>
  )
}
