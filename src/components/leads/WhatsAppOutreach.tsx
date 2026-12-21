/**
 * Reach a business on WhatsApp: most local businesses list a phone, far fewer an
 * email. Opens WhatsApp with the message filled in (nothing is sent by us), then
 * offers to move the business to Contacted.
 */
import { useMemo, useState } from 'react'
import type { Lead } from '@/types'
import { Button, Textarea } from '@/components/ui'
import { catalogFor, industrySolutionsFor } from '@/lib/industrySolutions'
import { parseWhatsAppNumber, whatsAppUrl } from '@/lib/whatsapp'
import { updateLeadStage } from '@/lib/apiClient'
import { useAppStore } from '@/store/useAppStore'
import { inDays, setFollowUp } from '@/api/followups'

function defaultMessage(lead: Lead, aiVariant?: string): string {
  if (aiVariant?.trim()) return aiVariant.trim()
  const websiteFix = lead.audit?.auditData?.solutions?.[0]
  const gap = industrySolutionsFor(lead).find((s) => s.state === 'gap')
  const label = catalogFor(lead.category).label
  const noSite = !!lead.audit && !(lead.websiteUrl || lead.website)
  const noticed = noSite
    ? `noticed you don't have a website yet, so people searching online can't find you or book with you`
    : websiteFix
    ? `noticed: ${websiteFix.detectedProblem.charAt(0).toLowerCase()}${websiteFix.detectedProblem.slice(1)}`
    : gap
      ? `noticed ${gap.evidence.charAt(0).toLowerCase()}${gap.evidence.slice(1).replace(/\.$/, '')}`
      : 'had a few ideas that could bring you more customers'
  return `Hi, is this ${lead.name}? I came across your ${label} online and ${noticed}. I help local businesses with exactly this. Could I send you a short free report on what I found?`
}

export function WhatsAppOutreach({ lead, aiVariant }: { lead: Lead; aiVariant?: string }) {
  const updateLeadStore = useAppStore((s) => s.updateLead)
  const [phone, setPhone] = useState(() => lead.contactPhone || lead.phone || '')
  const [message, setMessage] = useState(() => defaultMessage(lead, aiVariant))
  const [opened, setOpened] = useState(false)
  const [marking, setMarking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const parsed = useMemo(() => parseWhatsAppNumber(phone), [phone])
  const canMark = opened && (lead.pipelineStage === 'discovery' || lead.pipelineStage === 'qualified')

  const open = () => {
    if (!parsed.digits) return
    window.open(whatsAppUrl(parsed.digits, message), '_blank', 'noopener,noreferrer')
    setOpened(true)
  }

  const markContacted = async () => {
    setMarking(true); setError(null)
    try {
      await updateLeadStage(lead.id, 'contacted')
      updateLeadStore(lead.id, { pipelineStage: 'contacted' })
      if (!lead.followUp) {
        const followUp = await setFollowUp(lead.id, inDays(3), 'Follow up on the WhatsApp message')
        updateLeadStore(lead.id, { followUp: followUp ?? undefined })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the stage')
    } finally { setMarking(false) }
  }

  return (
    <section className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/20 p-3.5 space-y-3">
      <div>
        <p className="text-sm font-semibold text-(--text-primary)">Send on WhatsApp</p>
        <p className="text-xs text-(--text-muted)">Opens WhatsApp with this message filled in. You press send there.</p>
      </div>
      <div>
        <label htmlFor={`wa-phone-${lead.id}`} className="text-xs font-medium text-(--text-secondary) mb-1 block">WhatsApp number</label>
        <input
          id={`wa-phone-${lead.id}`}
          type="tel"
          value={phone}
          onChange={(e) => { setPhone(e.target.value); setOpened(false) }}
          placeholder="+92 300 1234567"
          className="w-full text-sm rounded-lg border border-(--border-subtle) bg-(--surface) px-3 py-2 outline-none focus:ring-2 focus:ring-(--primary)"
        />
        {parsed.needsCountryCode && (
          <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">Add the country code at the start, e.g. +92 for Pakistan, +971 for the UAE, +44 for the UK.</p>
        )}
        {phone.trim() && !parsed.digits && !parsed.needsCountryCode && (
          <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">This number looks too short or too long for WhatsApp.</p>
        )}
        {!phone.trim() && <p className="mt-1 text-xs text-(--text-muted)">No phone number on record. Type one if you have it.</p>}
      </div>
      <Textarea value={message} onChange={(e) => setMessage(e.target.value)} className="text-sm min-h-24" aria-label="WhatsApp message" />
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={open} disabled={!parsed.digits || !message.trim()} className="bg-emerald-600 hover:bg-emerald-700 text-white">
          Open WhatsApp
        </Button>
        {canMark && (
          <Button size="sm" variant="outline" onClick={markContacted} isLoading={marking}>Mark as contacted</Button>
        )}
        {opened && lead.pipelineStage === 'contacted' && <span className="text-xs text-(--text-muted)">Marked as contacted.</span>}
      </div>
    </section>
  )
}
