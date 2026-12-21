/**
 * The agency's profile: shown on report links sent to prospects, and used to mark
 * which suggested systems this agency actually builds (with its starting price).
 */
import { useEffect, useMemo, useState } from 'react'
import { Card, CardHeader, CardTitle, CardContent, Button, Input, Label } from '@/components/ui'
import { EMPTY_AGENCY, getAgency, saveAgency, type AgencyProfile, type AgencyService } from '@/api/agency'
import { allCatalogSystems } from '@/lib/industrySolutions'

const CURRENCIES = ['USD', 'EUR', 'GBP', 'PKR', 'INR', 'AED', 'SAR', 'CAD', 'AUD']

export function AgencyProfileCard() {
  const [agency, setAgency] = useState<AgencyProfile>(EMPTY_AGENCY)
  const [canEdit, setCanEdit] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [customName, setCustomName] = useState('')
  const systems = useMemo(allCatalogSystems, [])

  useEffect(() => {
    getAgency(true)
      .then((r) => { setAgency(r.agency); setCanEdit(r.canEdit) })
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load the agency profile'))
      .finally(() => setLoading(false))
  }, [])

  const set = <K extends keyof AgencyProfile>(key: K, value: AgencyProfile[K]) => { setAgency((a) => ({ ...a, [key]: value })); setSaved(false) }
  const offered = new Map(agency.services.map((s) => [s.id, s]))

  const toggle = (id: string, name: string) => {
    set('services', offered.has(id) ? agency.services.filter((s) => s.id !== id) : [...agency.services, { id, name, priceFrom: null }])
  }
  const setPrice = (id: string, raw: string) => {
    const n = raw.trim() === '' ? null : Math.max(0, Number(raw))
    set('services', agency.services.map((s) => (s.id === id ? { ...s, priceFrom: Number.isFinite(n) ? n : null } : s)))
  }
  const addCustom = () => {
    const name = customName.trim()
    if (!name) return
    set('services', [...agency.services, { id: `custom-${Date.now().toString(36)}`, name, priceFrom: null }])
    setCustomName('')
  }

  const save = async () => {
    setSaving(true); setError(null)
    try {
      const r = await saveAgency(agency)
      setAgency(r.agency); setSaved(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save') }
    finally { setSaving(false) }
  }

  const priceInput = (s: AgencyService) => (
    <input
      type="number" min={0} inputMode="numeric" placeholder="from"
      aria-label={`Starting price for ${s.name}`}
      value={s.priceFrom ?? ''} disabled={!canEdit}
      onChange={(e) => setPrice(s.id, e.target.value)}
      className="w-24 text-xs rounded-md border border-(--border-subtle) bg-(--surface) px-2 py-1.5 tabular-nums"
    />
  )

  const custom = agency.services.filter((s) => s.id.startsWith('custom-'))

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Agency profile and services</CardTitle>
        <p className="text-xs text-(--text-muted)">
          Shown on the report links you send, and used to mark which suggested systems you build.
          {!canEdit && !loading && ' Only the workspace owner can change it.'}
        </p>
      </CardHeader>
      <CardContent className="space-y-5">
        {loading ? (
          <div className="h-40 rounded-lg bg-(--surface-raised) animate-pulse" />
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><Label htmlFor="ag-name">Agency name</Label><Input id="ag-name" value={agency.displayName} disabled={!canEdit} onChange={(e) => set('displayName', e.target.value)} placeholder="e.g. Brightline Studio" /></div>
              <div><Label htmlFor="ag-tag">One-line description</Label><Input id="ag-tag" value={agency.tagline} disabled={!canEdit} onChange={(e) => set('tagline', e.target.value)} placeholder="Websites and software for local businesses" /></div>
              <div><Label htmlFor="ag-wa">WhatsApp number</Label><Input id="ag-wa" type="tel" value={agency.whatsapp} disabled={!canEdit} onChange={(e) => set('whatsapp', e.target.value)} placeholder="+92 300 1234567" /></div>
              <div><Label htmlFor="ag-web">Website</Label><Input id="ag-web" type="url" value={agency.website} disabled={!canEdit} onChange={(e) => set('website', e.target.value)} placeholder="https://" /></div>
              <div className="sm:col-span-2"><Label htmlFor="ag-book">Booking link (Calendly, Cal.com…)</Label><Input id="ag-book" type="url" value={agency.bookingUrl} disabled={!canEdit} onChange={(e) => set('bookingUrl', e.target.value)} placeholder="https://cal.com/your-name/intro" /></div>
            </div>

            <div>
              <div className="flex flex-wrap items-end justify-between gap-2 mb-2">
                <div>
                  <p className="text-sm font-semibold">What you build</p>
                  <p className="text-xs text-(--text-muted)">Tick the systems you offer. A starting price is optional and only shown to you.</p>
                </div>
                <label className="text-xs text-(--text-secondary) flex items-center gap-2">
                  Currency
                  <select value={agency.currency} disabled={!canEdit} onChange={(e) => set('currency', e.target.value)}
                    className="text-xs rounded-md border border-(--border-subtle) bg-(--surface) px-2 py-1.5">
                    {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
                  </select>
                </label>
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                {systems.map((sys) => {
                  const s = offered.get(sys.id)
                  return (
                    <li key={sys.id} className="flex items-center gap-2 min-h-10">
                      <label className="flex flex-1 min-w-0 items-center gap-2 text-sm cursor-pointer">
                        <input type="checkbox" checked={!!s} disabled={!canEdit} onChange={() => toggle(sys.id, sys.name)} className="h-4 w-4 accent-(--primary)" />
                        <span className="truncate">{sys.name}</span>
                      </label>
                      {s && priceInput(s)}
                    </li>
                  )
                })}
              </ul>
              {custom.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {custom.map((s) => (
                    <li key={s.id} className="flex items-center gap-2 min-h-10">
                      <span className="flex-1 min-w-0 truncate text-sm">{s.name}</span>
                      {priceInput(s)}
                      {canEdit && <button type="button" onClick={() => set('services', agency.services.filter((x) => x.id !== s.id))} className="text-xs text-red-600 dark:text-red-400 hover:underline cursor-pointer">Remove</button>}
                    </li>
                  ))}
                </ul>
              )}
              {canEdit && (
                <div className="mt-2 flex gap-2">
                  <Input value={customName} onChange={(e) => setCustomName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom() } }} placeholder="Another service, e.g. Logo design" className="flex-1" />
                  <Button type="button" variant="outline" size="sm" onClick={addCustom} disabled={!customName.trim()}>Add</Button>
                </div>
              )}
            </div>

            {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
            {canEdit && (
              <div className="flex items-center gap-3">
                <Button onClick={save} isLoading={saving}>Save profile</Button>
                {saved && <span className="text-xs text-(--text-muted)">Saved.</span>}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
