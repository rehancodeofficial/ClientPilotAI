import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { getSavedSearches, putSavedSearches, type SavedSearch } from '@/api/savedSearches'
import { motion } from 'framer-motion'
import L from 'leaflet'
import { Button, Input } from '@/components/ui'
import { discoverLeads } from '@/lib/apiClient'
import { refreshPlan, usePlan, savedSearchLimit } from '@/lib/usePlan'
import { fetchLeads } from '@/api/businesses'
import { useAppStore } from '@/store/useAppStore'
import { cn, getCategoryLabel } from '@/lib/utils'
import type { Lead } from '@/types'
import { COUNTRY_PRESETS } from '@/data/countries'
import { addBaseMap } from '@/lib/baseMap'
import { ContactChips, contactLevel, contactsOf } from '@/components/leads/ContactChips'
import { SaveButton } from '@/components/leads/SaveButton'

// Fix Leaflet default marker icons (broken in Vite builds)
delete (L.Icon.Default.prototype as unknown as Record<string, unknown>)._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
})

// Custom colored circle markers for discovered businesses on the rectangular map
function makeLeadIcon(score: number): L.DivIcon {
  const color = score >= 80 ? '#4AC329' : score >= 50 ? '#f59e0b' : '#676864'
  return L.divIcon({
    className: '',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -18],
    html: `<div style="
      width:34px;height:34px;border-radius:10px;
      background:${color};border:2.5px solid #FFFFFF;
      box-shadow:0 4px 14px rgba(0,0,0,0.35);
      display:flex;align-items:center;justify-content:center;
      font-size:11px;font-weight:900;color:white;font-family:sans-serif;
      transform:rotate(-45deg);
    "><span style="transform:rotate(45deg)">${score}</span></div>`,
  })
}

const searchCenterIcon = L.divIcon({
  className: '',
  iconSize: [26, 26],
  iconAnchor: [13, 13],
  html: `<div style="
    width:26px;height:26px;border-radius:50%;
    background:#101010;border:3px solid #4AC329;
    box-shadow:0 0 0 4px rgba(74,195,41,0.25), 0 4px 12px rgba(0,0,0,0.4);
    display:flex;align-items:center;justify-content:center;
  "><div style="width:8px;height:8px;border-radius:50%;background:#4AC329"></div></div>`,
})



// ── Niche Presets ─────────────────────────────────────────────
interface NicheOption {
  value: string
  label: string
  /** SVG path data, 24×24, drawn as a stroke. */
  icon: string
}

const NICHE_OPTIONS: NicheOption[] = [
  { value: 'restaurant', label: 'Restaurants', icon: 'M3 2v7a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6a2 2 0 0 0 2 2h3zm0 0v7' },
  { value: 'cafe', label: 'Cafés & bakeries', icon: 'M17 8h1a4 4 0 1 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM6 2v2M10 2v2M14 2v2' },
  { value: 'salon', label: 'Salons & beauty', icon: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12' },
  { value: 'clinic', label: 'Clinics & dentists', icon: 'M12 6v12M6 12h12M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z' },
  { value: 'pharmacy', label: 'Pharmacies', icon: 'M10.5 20.5 3.5 13.5a4.95 4.95 0 1 1 7-7l7 7a4.95 4.95 0 1 1-7 7zM8.5 8.5l7 7' },
  { value: 'retail', label: 'Shops', icon: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0' },
  { value: 'gym', label: 'Gyms & fitness', icon: 'M6 6v12M18 6v12M3 9v6M21 9v6M6 12h12' },
  { value: 'auto_service', label: 'Auto services', icon: 'M5 17H3v-5l2-5h14l2 5v5h-2M7 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0zM13 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0zM3 12h18' },
  { value: 'real_estate', label: 'Real estate', icon: 'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z' },
  { value: 'tailor', label: 'Tailors & fashion', icon: 'M20.4 3.5 16 2a4 4 0 0 1-8 0L3.6 3.5a2 2 0 0 0-1.3 2.2l.6 3.5a1 1 0 0 0 1 .8H6v10a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V10h2.1a1 1 0 0 0 1-.8l.6-3.5a2 2 0 0 0-1.3-2.2z' },
  { value: 'jewellery', label: 'Jewellery', icon: 'M6 3h12l4 6-10 12L2 9zM2 9h20M12 21 8 9l4-6 4 6z' },
  { value: 'electronics', label: 'Electronics', icon: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2' },
  { value: 'catering', label: 'Catering & events', icon: 'M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1M2 21h20M7 8v3M12 8v3M17 8v3' },
  { value: 'other', label: 'Something else', icon: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35' },
]

/** Searched when no type is picked. */
const ALL_TYPES = ['restaurant', 'retail', 'salon', 'clinic', 'auto_service', 'cafe', 'gym', 'real_estate']

// ── Radius Options ────────────────────────────────────────────
const RADIUS_OPTIONS = [1, 3, 5, 10, 25]

// ── Score indicator ───────────────────────────────────────────
function ScoreBadge({ score }: { score: number }) {
  const tone =
    score >= 75 ? 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary)'
    : score >= 50 ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
    : 'bg-(--surface-raised) text-(--text-secondary)'
  return (
    <span title="Opportunity score: higher means more for you to fix and offer" className={cn('shrink-0 h-7 min-w-9 px-2 rounded-md text-sm font-semibold tabular-nums flex items-center justify-center', tone)}>
      {score}
    </span>
  )
}

/**
 * Escapes text interpolated into the Leaflet popup, which Leaflet takes as raw
 * HTML. Business names and addresses come from OpenStreetMap, so they are
 * arbitrary user-contributed strings and must not be trusted as markup.
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function escapeHtmlAttr(value: string): string {
  return escapeHtml(value).replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** The bare domain of a URL, for showing a website compactly on a card. */
function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url.replace(/^https?:\/\//i, '').replace(/^www\./, '').split('/')[0]
  }
}

// ── Lead Card Component ───────────────────────────────────────
function LeadCard({
  lead,
  index,
  onClick,
  isEnriching,
}: {
  lead: Lead
  index: number
  onClick: () => void
  isEnriching?: boolean
}) {
  const outdated = lead.websiteStatus === 'outdated'
  const likely = lead.websiteSource === 'domain_match'

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.03, 0.3), duration: 0.18 }}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={onClick}
        onKeyDown={(e) => e.key === 'Enter' && onClick()}
        className="rounded-lg border border-(--border-subtle) bg-(--surface) p-3.5 hover:border-(--primary)/40 hover:shadow-sm transition cursor-pointer space-y-2.5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-(--text-primary) truncate">{lead.name}</h3>
            <p className="text-xs text-(--text-muted) truncate mt-0.5">
              {[
                getCategoryLabel(lead.category),
                lead.distance != null
                  ? lead.distance < 1 ? `${Math.round(lead.distance * 1000)} m` : `${lead.distance.toFixed(1)} km`
                  : null,
                lead.address || null,
              ].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <SaveButton lead={lead} />
            <ScoreBadge score={lead.score} />
          </div>
        </div>
        <ContactChips lead={isEnriching ? lead : { ...lead, lastEnrichmentRunAt: lead.lastEnrichmentRunAt ?? 'done' }} compact />
        {(outdated || likely) && (
          <p className="text-xs text-(--text-muted)">
            {outdated ? 'Website looks outdated.' : 'Website matched by name — check it is theirs.'}
          </p>
        )}
      </div>
    </motion.div>
  )
}

// ── Rectangular Leaflet Map Component ─────────────────────────
interface RectangularMapPanelProps {
  center: [number, number]
  radius: number
  leads: Lead[]
  locationTitle: string
  onMapClick: (lat: number, lng: number) => void
  onLeadClick: (id: string) => void
}

function RectangularMapPanel({
  center,
  radius,
  leads,
  locationTitle,
  onMapClick,
  onLeadClick,
}: RectangularMapPanelProps) {
  const mapRef = useRef<L.Map | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const centerMarkerRef = useRef<L.Marker | null>(null)
  const rectRef = useRef<L.Rectangle | null>(null)
  const leadMarkersRef = useRef<L.Marker[]>([])

  // Initialize map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return
    const map = L.map(containerRef.current, {
      center,
      zoom: 13,
      zoomControl: false,
    })

    // Custom sleek zoom control on bottom right
    L.control.zoom({ position: 'bottomright' }).addTo(map)

    void addBaseMap(map)

    mapRef.current = map

    map.on('click', (e: L.LeafletMouseEvent) => {
      onMapClick(e.latlng.lat, e.latlng.lng)
    })

    return () => {
      map.remove()
      mapRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Draw RECTANGULAR boundary (not circle!) + center marker
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    centerMarkerRef.current?.remove()
    rectRef.current?.remove()

    centerMarkerRef.current = L.marker(center, { icon: searchCenterIcon })
      .addTo(map)
      .bindPopup(
        `<div style="font-family:sans-serif;font-size:12px;padding:2px">
          <strong style="color:#101010">Search centre</strong><br/>
          <span style="color:#666">${escapeHtml(locationTitle)}</span><br/>
          <small style="color:#3FA51F;font-weight:600">Click the map to move it</small>
        </div>`
      )

    // Calculate rectangular bounding box based on radius km
    const latDelta = radius / 111.0
    const lngDelta = radius / (111.0 * Math.cos((center[0] * Math.PI) / 180))
    const bounds = L.latLngBounds(
      [center[0] - latDelta, center[1] - lngDelta],
      [center[0] + latDelta, center[1] + lngDelta]
    )

    // Draw crisp rectangular scanning frame in Lime Green
    rectRef.current = L.rectangle(bounds, {
      color: '#4AC329',
      weight: 2,
      dashArray: '8, 6',
      fillColor: '#4AC329',
      fillOpacity: 0.05,
    }).addTo(map)

    // Fit the whole search area in view, whatever the radius and map size.
    map.flyToBounds(bounds, { padding: [28, 28], duration: 0.8 })
  }, [center, radius, locationTitle])

  // Update lead markers
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    leadMarkersRef.current.forEach((m) => m.remove())
    leadMarkersRef.current = []

    leads.forEach((lead) => {
      if (lead.latitude == null || lead.longitude == null) return
      const m = L.marker([lead.latitude, lead.longitude], { icon: makeLeadIcon(lead.score) })
        .addTo(map)
        .bindPopup(
          `<div style="min-width:180px;font-family:sans-serif;padding:3px">
            <div style="font-size:10px;font-weight:800;color:#4AC329;text-transform:uppercase">${escapeHtml(getCategoryLabel(lead.category))}</div>
            <strong style="font-size:13px;color:#101010;display:block;margin:2px 0">${escapeHtml(lead.name)}</strong>
            <div style="font-size:11px;color:#666">${escapeHtml(lead.address || '')}</div>
            <div style="margin-top:6px;display:flex;align-items:center;justify-content:space-between;gap:8px">
              <span style="font-size:10px;font-weight:700;color:${lead.score >= 80 ? '#4AC329' : '#f59e0b'}">Score: ${lead.score}/100</span>
              ${
                lead.websiteUrl || lead.website
                  ? `<a href="${escapeHtmlAttr(lead.websiteUrl || lead.website || '')}" target="_blank" rel="noopener noreferrer" style="font-size:10px;color:#4AC329;font-weight:700;text-decoration:none;max-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(domainOf(lead.websiteUrl || lead.website || ''))}</a>`
                  : '<span style="font-size:10px;color:#888">No website</span>'
              }
            </div>
            ${
              lead.contactEmail
                ? `<div style="font-size:10px;color:#666;margin-top:3px;font-family:monospace">${escapeHtml(lead.contactEmail)}</div>`
                : ''
            }
          </div>`
        )
      m.on('click', () => onLeadClick(lead.id))
      leadMarkersRef.current.push(m)
    })
  }, [leads, onLeadClick])

  return (
    <div className="relative w-full h-[55vh] min-h-80 lg:h-full lg:min-h-135 rounded-lg overflow-hidden border border-(--border-subtle) bg-(--surface)">
      {/* Top Floating Rectangular Map Pill */}
      <div className="absolute top-3 left-3 z-1000 max-w-[calc(100%-1.5rem)] flex items-center gap-2 h-8 px-3 rounded-full bg-white/95 text-[#1F2420] shadow-md text-xs font-medium">
        <span className="truncate max-w-56">{locationTitle}</span>
        <span className="text-[#6B716C] shrink-0">· {radius} km</span>
      </div>

      {leads.length > 0 && (
        <div className="absolute bottom-3 left-3 z-1000 flex items-center gap-2 h-8 px-3 rounded-full bg-white/95 text-[#1F2420] shadow-md text-xs font-medium">
          <span className="h-2 w-2 rounded-full bg-[#3FA51F]" />75+
          <span className="h-2 w-2 rounded-full bg-[#F59E0B] ml-1" />50–74
          <span className="h-2 w-2 rounded-full bg-[#8A8F8A] ml-1" />under 50
        </div>
      )}

      {/* Map Viewport Container */}
      <div ref={containerRef} className="w-full h-full" />
    </div>
  )
}

/** A short English place name ("Gulshan-e-Iqbal, Karachi") for a point. */
async function reverseGeocode(lat: number, lng: number): Promise<{ label: string; countryCode: string } | null> {
  try {
    const resp = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&zoom=14&accept-language=en`
    )
    if (!resp.ok) return null
    const data = (await resp.json()) as { address?: Record<string, string> }
    const a = data.address ?? {}
    const area = a.suburb || a.neighbourhood || a.quarter || a.city_district || a.town || a.village
    const city = a.city || a.town || a.county || a.state
    const label = [area, city].filter((v, i, all) => v && all.indexOf(v) === i).join(', ')
    return label ? { label, countryCode: (a.country_code || '').toUpperCase() } : null
  } catch {
    return null
  }
}

// ── Main Lead Discovery Page ──────────────────────────────────
type QuickFilter = 'contact' | 'outdated' | 'top'
const QUICK_FILTERS: Array<[QuickFilter, string]> = [
  ['contact', 'Can contact'],
  ['outdated', 'Outdated site'],
  ['top', 'Score 75+'],
]

type ContactField = 'phone' | 'email' | 'website'
type FieldWant = 'any' | 'has' | 'missing'
const CONTACT_FIELDS: Array<[ContactField, string]> = [
  ['phone', 'Phone'],
  ['email', 'Email'],
  ['website', 'Website'],
]
const NO_CONTACT_FILTER: Record<ContactField, FieldWant> = { phone: 'any', email: 'any', website: 'any' }

/**
 * Whether a business has a phone, email or website. "missing" only once the
 * background check has run: before that, an empty field means "not looked yet".
 */
function fieldState(lead: Lead, field: ContactField): 'has' | 'missing' | 'unknown' {
  const value = contactsOf(lead)[field]
  if (value) return 'has'
  return lead.lastEnrichmentRunAt ? 'missing' : 'unknown'
}

const PRESET_CITIES = [
  ...new Map(
    COUNTRY_PRESETS.flatMap((country) =>
      country.cities.map((city) => [city.label, { label: city.label, name: city.name, center: city.center }] as const)
    )
  ).values(),
]

function chip(on: boolean) {
  return cn(
    'shrink-0 whitespace-nowrap h-9 px-3.5 rounded-full text-sm font-medium border transition-colors cursor-pointer',
    on
      ? 'bg-(--text-primary) text-(--surface) border-(--text-primary)'
      : 'bg-(--surface) text-(--text-secondary) border-(--border-subtle) hover:border-(--border) hover:text-(--text-primary)'
  )
}

export function LeadDiscoveryPage() {
  const setSelectedLeadId = useAppStore((s) => s.setSelectedLeadId)
  const setDiscoveryResults = useAppStore((s) => s.setDiscoveryResults)
  const discoveryResults = useAppStore((s) => s.discoveryResults)

  // Where
  const [placeQuery, setPlaceQuery] = useState('')
  const [mapCenter, setMapCenter] = useState<[number, number]>([24.9215, 67.0979])
  const [locationText, setLocationText] = useState('Karachi, Gulshan-e-Iqbal')
  const [radius, setRadius] = useState(5)
  const [usingDeviceLocation, setUsingDeviceLocation] = useState(false)
  const [locating, setLocating] = useState(false)
  const [placeNote, setPlaceNote] = useState<string | null>(null)

  // What
  const [selectedTypes, setSelectedTypes] = useState<string[]>([])
  const toggleType = (value: string) =>
    setSelectedTypes((current) => (current.includes(value) ? current.filter((v) => v !== value) : [...current, value]))
  const wantsOther = selectedTypes.includes('other')
  const [hoveredType, setHoveredType] = useState<string | null>(null)
  const [customNicheText, setCustomNicheText] = useState('')
  const [nameQuery, setNameQuery] = useState('')
  /** The name the last search looked for, if it was a name search. */
  const [searchedName, setSearchedName] = useState<string | null>(null)

  // Results view
  const [quickFilters, setQuickFilters] = useState<QuickFilter[]>([])
  const [contactFilter, setContactFilter] = useState<Record<ContactField, FieldWant>>(NO_CONTACT_FILTER)
  const [sortBy, setSortBy] = useState<'score' | 'distance' | 'name'>('score')

  // Search run
  const [isRunning, setIsRunning] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [hasSearched, setHasSearched] = useState(false)
  const [discoveryError, setDiscoveryError] = useState<string | null>(null)
  const searchAbortRef = useRef<AbortController | null>(null)

  /**
   * Which leads the backend is still working on (website, contacts, audit),
   * and the token that restarts the watcher for each new search.
   */
  const [enrichingLeadIds, setEnrichingLeadIds] = useState<string[]>([])
  const [enrichTotal, setEnrichTotal] = useState(0)
  const [enrichmentRound, setEnrichmentRound] = useState(0)

  const whatText =
    selectedTypes.length === 0
      ? 'All types'
      : selectedTypes
          .map((v) => (v === 'other' ? customNicheText.trim() || 'something else' : NICHE_OPTIONS.find((n) => n.value === v)?.label ?? v))
          .join(', ')

  // ── Where: device location, typed place, map click ──
  const useDeviceLocation = useCallback((quiet: boolean) => {
    if (!('geolocation' in navigator)) {
      if (!quiet) setPlaceNote('This browser cannot share its location.')
      return
    }
    setLocating(true)
    setPlaceNote(null)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude
        const lng = pos.coords.longitude
        setMapCenter([lat, lng])
        setUsingDeviceLocation(true)
        setLocationText('My location')
        setLocating(false)
        const place = await reverseGeocode(lat, lng)
        if (place) setLocationText(place.label)
      },
      (err) => {
        setLocating(false)
        if (!quiet) {
          setPlaceNote(
            err.code === err.PERMISSION_DENIED
              ? 'Location is blocked for this site. Allow it in the browser, or type a place.'
              : 'Could not get your location. Type a place instead.'
          )
        }
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 5 * 60_000 }
    )
  }, [])

  useEffect(() => {
    useDeviceLocation(true)
  }, [useDeviceLocation])

  const goToPlace = async () => {
    const q = placeQuery.trim()
    if (!q) return
    setPlaceNote(null)
    const preset = PRESET_CITIES.find((c) => c.label.toLowerCase() === q.toLowerCase() || c.name.toLowerCase() === q.toLowerCase())
    if (preset) {
      setMapCenter(preset.center)
      setLocationText(preset.name)
      setUsingDeviceLocation(false)
      setPlaceQuery('')
      return
    }
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=1&accept-language=en`
      )
      const data = (await resp.json()) as { lat: string; lon: string; display_name: string }[]
      if (!data[0]) {
        setPlaceNote(`Could not find "${q}". Try a city or area name.`)
        return
      }
      setMapCenter([parseFloat(data[0].lat), parseFloat(data[0].lon)])
      setLocationText(data[0].display_name.split(',').slice(0, 2).join(',').trim())
      setUsingDeviceLocation(false)
      setPlaceQuery('')
    } catch {
      setPlaceNote('Place search is unavailable right now. Click the map to set the centre.')
    }
  }

  const handleMapClick = useCallback((lat: number, lng: number) => {
    setMapCenter([lat, lng])
    setUsingDeviceLocation(false)
    setLocationText(`${lat.toFixed(4)}, ${lng.toFixed(4)}`)
    void reverseGeocode(lat, lng).then((place) => place && setLocationText(place.label))
  }, [])

  const handleLeadClick = useCallback((id: string) => {
    setSelectedLeadId(id)
  }, [setSelectedLeadId])

  // ── Search ──
  useEffect(() => {
    if (!isRunning) return
    setElapsed(0)
    const started = Date.now()
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [isRunning])

  useEffect(() => () => searchAbortRef.current?.abort(), [])

  const handleDiscover = async (byName?: string) => {
    if (isRunning) return
    const name = byName?.trim() || ''
    if (!name && wantsOther && !customNicheText.trim()) {
      setDiscoveryError('Type the kind of business to look for.')
      return
    }
    const controller = new AbortController()
    searchAbortRef.current = controller
    setIsRunning(true)
    setDiscoveryError(null)
    setDiscoveryResults([])
    setEnrichingLeadIds([])
    setQuickFilters([])
    setContactFilter(NO_CONTACT_FILTER)
    setHasSearched(true)
    setSearchedName(name || null)

    const picked = selectedTypes.filter((v) => v !== 'other')
    if (wantsOther) picked.push(customNicheText.trim())
    const categories = picked.length > 0 ? picked : ALL_TYPES

    try {
      const result = await discoverLeads(
        name
          ? // A name is looked for across a wider area than a type.
            { location: locationText, lat: mapCenter[0], lng: mapCenter[1], categories: [], radiusKm: Math.max(radius, 10), name }
          : { location: locationText, lat: mapCenter[0], lng: mapCenter[1], categories, radiusKm: radius },
        controller.signal
      )
      const leads = result.leads || []
      setDiscoveryResults(leads)
      if (result.message) setDiscoveryError(result.message)
      refreshPlan()

      // Watch the leads the backend is still working on. Rows that came back
      // with no real id were never stored, so nothing will arrive for them.
      const pending = leads
        .filter((lead) => lead.id && !lead.id.startsWith('osm-') && !lead.lastEnrichmentRunAt)
        .map((lead) => lead.id)
      setEnrichingLeadIds(pending)
      setEnrichTotal(pending.length)
      setEnrichmentRound((round) => round + 1)
    } catch (err: unknown) {
      if ((err as Error)?.name === 'AbortError') {
        setDiscoveryError('Search stopped.')
        return
      }
      console.error('[Discover Leads Error]:', err)
      setDiscoveryError(err instanceof Error ? err.message : 'The search did not finish. Try again.')
    } finally {
      if (searchAbortRef.current === controller) searchAbortRef.current = null
      setIsRunning(false)
    }
  }

  const stopSearch = () => {
    searchAbortRef.current?.abort()
  }

  /**
   * Pulls in website and contact details as the backend finds them.
   *
   * The intervals widen because the work is queued a few leads at a time: the
   * first results land within seconds, a hundred leads take a couple of
   * minutes. Polling stops as soon as every lead has been processed, so a
   * small search settles after one or two requests.
   */
  useEffect(() => {
    if (enrichingLeadIds.length === 0) return

    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const schedule = [4_000, 8_000, 15_000, 25_000, 40_000, 60_000]
    let attempt = 0
    let watching = enrichingLeadIds

    const poll = async () => {
      try {
        const fresh = await fetchLeads({ ids: watching })
        if (cancelled) return

        const byId = new Map(fresh.map((lead) => [lead.id, lead]))
        const stillPending: string[] = []
        const { updateLead } = useAppStore.getState()

        for (const id of watching) {
          const latest = byId.get(id)
          if (!latest) continue

          updateLead(id, {
            phone: latest.phone,
            websiteStatus: latest.websiteStatus,
            websiteUrl: latest.websiteUrl,
            website: latest.website,
            websiteSource: latest.websiteSource,
            websiteReachable: latest.websiteReachable,
            contactEmail: latest.contactEmail,
            contactPhone: latest.contactPhone,
            contactSource: latest.contactSource,
            contactConfidence: latest.contactConfidence,
            socialLinks: latest.socialLinks,
            lastEnrichmentRunAt: latest.lastEnrichmentRunAt,
            score: latest.score,
            scoreBreakdown: latest.scoreBreakdown,
            aiAnalysis: latest.aiAnalysis,
            audit: latest.audit,
          })

          if (!latest.lastEnrichmentRunAt) stillPending.push(id)
        }

        if (cancelled) return
        watching = stillPending
        setEnrichingLeadIds(stillPending)
        if (stillPending.length === 0 || attempt >= schedule.length) {
          setEnrichingLeadIds([])
          return
        }
        timer = setTimeout(poll, schedule[attempt++])
      } catch (err: unknown) {
        // A failed refresh is not worth surfacing: the stored lead is intact
        // and the next attempt, or a page revisit, picks the details up.
        console.warn('[Discovery] Could not refresh enriched lead details:', err)
        if (!cancelled && attempt < schedule.length) {
          timer = setTimeout(poll, schedule[attempt++])
        }
      }
    }

    timer = setTimeout(poll, schedule[attempt++])
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // `enrichmentRound` restarts the watcher for each new search, including one
    // that happens to return the same leads as the last.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enrichmentRound])


  // ── Results ──
  const counts = useMemo(() => {
    const c = {
      contact: 0, outdated: 0, top: 0,
      phone: { has: 0, missing: 0 }, email: { has: 0, missing: 0 }, website: { has: 0, missing: 0 },
    }
    for (const l of discoveryResults) {
      if (contactLevel(l) === 'direct') c.contact++
      if (l.websiteStatus === 'outdated') c.outdated++
      if (l.score >= 75) c.top++
      for (const [field] of CONTACT_FIELDS) {
        const state = fieldState(l, field)
        if (state !== 'unknown') c[field][state]++
      }
    }
    return c
  }, [discoveryResults])

  const filtersActive = quickFilters.length > 0 || CONTACT_FIELDS.some(([f]) => contactFilter[f] !== 'any')
  const clearFilters = () => {
    setQuickFilters([])
    setContactFilter(NO_CONTACT_FILTER)
  }
  const toggleQuick = (value: QuickFilter) =>
    setQuickFilters((current) => (current.includes(value) ? current.filter((v) => v !== value) : [...current, value]))

  const filtered = useMemo(() => {
    return discoveryResults
      .filter((l) => {
        for (const q of quickFilters) {
          if (q === 'contact' && contactLevel(l) !== 'direct') return false
          if (q === 'outdated' && l.websiteStatus !== 'outdated') return false
          if (q === 'top' && l.score < 75) return false
        }
        for (const [field] of CONTACT_FIELDS) {
          const want = contactFilter[field]
          if (want !== 'any' && fieldState(l, field) !== want) return false
        }
        return true
      })
      .sort((a, b) => {
        if (sortBy === 'score') return b.score - a.score
        if (sortBy === 'distance') return (a.distance || 0) - (b.distance || 0)
        return a.name.localeCompare(b.name)
      })
  }, [discoveryResults, quickFilters, contactFilter, sortBy])

  const enrichDone = enrichTotal - enrichingLeadIds.length

  // ── Saved searches: a place, radius and types the team runs again later ──
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([])
  const [savedError, setSavedError] = useState<string | null>(null)
  const [runPending, setRunPending] = useState<string | null>(null)
  const searchLimit = savedSearchLimit(usePlan())
  useEffect(() => { getSavedSearches().then(setSavedSearches).catch(() => {}) }, [])

  const persistSearches = async (next: SavedSearch[]) => {
    const before = savedSearches
    setSavedSearches(next); setSavedError(null)
    try { setSavedSearches(await putSavedSearches(next)) }
    catch (e) { setSavedSearches(before); setSavedError(e instanceof Error ? e.message : 'Could not save the search') }
  }

  const saveCurrentSearch = () => {
    const typeLabels = selectedTypes.map((t) => (t === 'other' ? customNicheText.trim() : NICHE_OPTIONS.find((n) => n.value === t)?.label ?? t)).filter(Boolean)
    const suggested = `${typeLabels.length ? typeLabels.join(', ') : 'All businesses'} · ${locationText.split(',')[0]}`
    const name = window.prompt('Name this search', suggested.slice(0, 80))?.trim()
    if (!name) return
    if (savedSearches.length >= searchLimit) { setSavedError(searchLimit < 30 ? `Your plan keeps ${searchLimit} saved searches. Delete one or upgrade for up to 30.` : `You can keep up to ${searchLimit} saved searches. Delete one first.`); return }
    persistSearches([...savedSearches, {
      id: crypto.randomUUID(), name: name.slice(0, 80), place: locationText.slice(0, 160), center: mapCenter,
      radius, types: selectedTypes, custom: customNicheText.trim().slice(0, 80), createdAt: new Date().toISOString(), lastRunAt: null,
    }])
  }

  const runSavedSearch = (s: SavedSearch) => {
    if (isRunning) return
    setSelectedTypes(s.types); setCustomNicheText(s.custom)
    setMapCenter(s.center); setLocationText(s.place); setRadius(s.radius)
    setUsingDeviceLocation(false)
    setRunPending(s.id) // runs once the state above has applied
  }

  useEffect(() => {
    if (!runPending || isRunning) return
    const id = runPending
    setRunPending(null)
    handleDiscover()
    persistSearches(savedSearches.map((x) => (x.id === id ? { ...x, lastRunAt: new Date().toISOString() } : x)))
  }, [runPending]) // eslint-disable-line react-hooks/exhaustive-deps

  const deleteSavedSearch = (s: SavedSearch) => {
    if (confirm(`Delete the saved search "${s.name}"?`)) persistSearches(savedSearches.filter((x) => x.id !== s.id))
  }

  return (
    <div className="flex flex-col lg:h-full lg:overflow-hidden text-(--text-primary)">
      {/* ── Search controls ── */}
      <div className="px-4 sm:px-5 pt-4 pb-3 shrink-0 space-y-3 border-b border-(--border-subtle) bg-(--surface)">
        <div>
          <h2 className="text-lg sm:text-xl font-semibold tracking-tight">Find businesses</h2>
          <p className="text-xs sm:text-sm text-(--text-secondary) mt-0.5">
            Choose a place and a type of business. Listings come from OpenStreetMap and Google Maps; websites and contacts are checked after.
          </p>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto -mx-4 px-4 sm:-mx-5 sm:px-5 [scrollbar-width:none]">
          {savedSearches.map((ss) => (
            <span key={ss.id} className="shrink-0 inline-flex items-center rounded-md border border-(--border-subtle) bg-(--surface-raised) text-xs">
              <button type="button" onClick={() => runSavedSearch(ss)} disabled={isRunning}
                title={`${ss.place} · ${ss.radius} km${ss.lastRunAt ? ` · last run ${new Date(ss.lastRunAt).toLocaleDateString()}` : ''}`}
                className="pl-2.5 pr-1.5 py-1.5 font-medium hover:text-(--primary-deep) dark:hover:text-(--primary) cursor-pointer disabled:opacity-50">
                {ss.name}
              </button>
              <button type="button" onClick={() => deleteSavedSearch(ss)} aria-label={`Delete saved search ${ss.name}`}
                className="pr-2 pl-1 py-1.5 text-(--text-muted) hover:text-red-600 cursor-pointer">×</button>
            </span>
          ))}
          <button type="button" onClick={saveCurrentSearch}
            className="shrink-0 rounded-md border border-dashed border-(--border) px-2.5 py-1.5 text-xs font-medium text-(--text-secondary) hover:bg-(--surface-raised) cursor-pointer">
            + Save this search
          </button>
          {savedError && <span role="alert" className="shrink-0 text-xs text-red-600 dark:text-red-400">{savedError}</span>}
        </div>

        <div className="flex flex-col lg:flex-row gap-2.5 lg:items-center">
          {/* Where */}
          <div className="flex gap-2 flex-1 min-w-0">
            <div className="relative flex-1 min-w-0">
              <Input
                value={placeQuery}
                onChange={(e) => setPlaceQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && goToPlace()}
                list="find-places"
                placeholder="Type a city, area or address"
                aria-label="Place to search around"
                className="h-11 text-sm pr-16"
              />
              <datalist id="find-places">
                {PRESET_CITIES.map((c) => <option key={c.label} value={c.label} />)}
              </datalist>
              {placeQuery && (
                <button
                  onClick={goToPlace}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 px-3 rounded-md text-xs font-semibold bg-(--surface-raised) hover:bg-(--border-subtle) cursor-pointer"
                >
                  Go
                </button>
              )}
            </div>
            <button
              onClick={() => useDeviceLocation(false)}
              title="Search around my location"
              className={cn(
                'shrink-0 h-11 px-3 rounded-md border text-sm font-medium flex items-center gap-1.5 cursor-pointer transition-colors',
                usingDeviceLocation
                  ? 'border-(--primary) text-(--primary-deep) dark:text-(--primary) bg-(--primary-soft)'
                  : 'border-(--border) text-(--text-secondary) hover:text-(--text-primary)'
              )}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="7" />
              </svg>
              <span className="hidden sm:inline">{locating ? 'Locating…' : 'My location'}</span>
            </button>
          </div>

          {/* Radius */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-(--text-muted) shrink-0">Within</span>
            <div role="radiogroup" aria-label="Search radius" className="flex p-1 rounded-md bg-(--surface-raised) border border-(--border-subtle)">
              {RADIUS_OPTIONS.map((r) => (
                <button
                  key={r}
                  role="radio"
                  aria-checked={radius === r}
                  onClick={() => setRadius(r)}
                  className={cn(
                    'h-8 px-2.5 sm:px-3 rounded text-xs font-medium tabular-nums cursor-pointer transition-colors',
                    radius === r ? 'bg-(--surface) text-(--text-primary) shadow-sm' : 'text-(--text-secondary) hover:text-(--text-primary)'
                  )}
                >
                  {r} km
                </button>
              ))}
            </div>
          </div>

          {/* Go / stop */}
          {isRunning ? (
            <Button onClick={stopSearch} variant="outline" className="h-11 px-5 text-sm font-semibold lg:w-40">
              Stop search
            </Button>
          ) : (
            <Button onClick={() => handleDiscover()} className="h-11 px-5 text-sm font-semibold lg:w-40">
              Find businesses
            </Button>
          )}
        </div>

        {/* What */}
        <div className="flex items-center gap-2 overflow-x-auto -mx-4 px-4 sm:-mx-5 sm:px-5 pb-1 [scrollbar-width:none]">
          {NICHE_OPTIONS.map((niche) => {
            const on = selectedTypes.includes(niche.value)
            return (
              <button
                key={niche.value}
                onClick={() => toggleType(niche.value)}
                onMouseEnter={() => setHoveredType(niche.label)}
                onMouseLeave={() => setHoveredType(null)}
                onFocus={() => setHoveredType(niche.label)}
                onBlur={() => setHoveredType(null)}
                aria-pressed={on}
                aria-label={niche.label}
                title={niche.label}
                className={cn(
                  'shrink-0 h-11 w-11 rounded-xl border flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-(--primary) focus-visible:ring-offset-2 focus-visible:ring-offset-(--surface)',
                  on
                    ? 'bg-(--text-primary) text-(--surface) border-(--text-primary)'
                    : 'bg-(--surface) text-(--text-secondary) border-(--border-subtle) hover:border-(--border) hover:text-(--text-primary)'
                )}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={niche.icon} />
                </svg>
              </button>
            )
          })}
          <p className="shrink-0 pl-1 text-sm text-(--text-secondary) whitespace-nowrap">
            {hoveredType ? (
              <span className="font-medium text-(--text-primary)">{hoveredType}</span>
            ) : selectedTypes.length === 0 ? (
              <span className="text-(--text-muted)">Pick types, or search all</span>
            ) : (
              <>
                {whatText}
                <button onClick={() => setSelectedTypes([])} className="ml-2 text-xs font-medium text-(--text-muted) hover:text-(--text-primary) cursor-pointer">
                  Clear
                </button>
              </>
            )}
          </p>
          {wantsOther && (
            <Input
              autoFocus
              value={customNicheText}
              onChange={(e) => setCustomNicheText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleDiscover()}
              placeholder="e.g. bookshop, hardware, school"
              className="h-9 w-56 shrink-0 text-sm rounded-full"
            />
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (nameQuery.trim().length >= 2) handleDiscover(nameQuery)
          }}
          className="flex gap-2 sm:max-w-md"
        >
          <Input
            value={nameQuery}
            onChange={(e) => setNameQuery(e.target.value)}
            placeholder="Or find one business by name, e.g. Kababjees"
            aria-label="Business name"
            className="h-10 text-sm flex-1"
          />
          <Button type="submit" variant="outline" disabled={isRunning || nameQuery.trim().length < 2} className="h-10 px-4 text-sm shrink-0">
            Search name
          </Button>
        </form>

        {placeNote && <p role="status" className="text-xs text-amber-800 dark:text-amber-300">{placeNote}</p>}
      </div>

      {/* ── Map + side panel ── */}
      <div className="lg:flex-1 lg:min-h-0 flex flex-col lg:flex-row lg:overflow-hidden p-4 sm:p-5 gap-4 lg:gap-5">
        <div className="flex-1 min-w-0 lg:h-full">
          <RectangularMapPanel
            center={mapCenter}
            radius={radius}
            leads={filtered}
            locationTitle={locationText}
            onMapClick={handleMapClick}
            onLeadClick={handleLeadClick}
          />
        </div>

        <aside className="w-full lg:w-[400px] xl:w-[440px] shrink-0 flex flex-col min-h-0 lg:overflow-y-auto space-y-3 lg:pr-1 [&>*]:shrink-0">
          {/* Before the first search */}
          {!hasSearched && (
            <div className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4 space-y-3">
              <p className="text-sm font-semibold">Ready to search</p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-(--text-muted)">Where</dt><dd className="truncate">{locationText}</dd>
                <dt className="text-(--text-muted)">Within</dt><dd>{radius} km</dd>
                <dt className="text-(--text-muted)">What</dt><dd className="truncate">{whatText}</dd>
              </dl>
              <p className="text-xs text-(--text-muted)">Tip: click the map to move the search centre.</p>
            </div>
          )}

          {!hasSearched && (
            <div className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4">
              <p className="text-sm font-semibold mb-3">How it works</p>
              <ol className="space-y-3">
                {[
                  ['Find', 'Businesses in the area come from OpenStreetMap and Google Maps.'],
                  ['Check', 'We look for each one’s website, phone and email, and audit the site.'],
                  ['Save', 'Keep the ones worth your time. Missing contacts are crossed out.'],
                  ['Pitch', 'Open a saved business, press Analyse, and send outreach.'],
                ].map(([title, text], i) => (
                  <li key={title} className="flex gap-3">
                    <span className="h-6 w-6 shrink-0 rounded-full bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary) text-xs font-semibold flex items-center justify-center tabular-nums">
                      {i + 1}
                    </span>
                    <p className="text-sm text-(--text-secondary)">
                      <span className="font-medium text-(--text-primary)">{title}.</span> {text}
                    </p>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* Searching */}
          {isRunning && (
            <div className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4 space-y-3" aria-live="polite">
              <div className="flex items-center gap-3">
                <span className="h-5 w-5 rounded-full border-2 border-(--primary) border-t-transparent animate-spin shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold truncate">
                    {searchedName ? `Looking for “${searchedName}”` : `Searching ${whatText.toLowerCase()}`}
                  </p>
                  <p className="text-xs text-(--text-muted) truncate">
                    Within {searchedName ? Math.max(radius, 10) : radius} km of {locationText}
                  </p>
                </div>
                <span className="text-sm tabular-nums text-(--text-secondary)">{elapsed}s</span>
              </div>
              <div className="h-1.5 rounded-full bg-(--surface-raised) overflow-hidden">
                <div className="h-full w-1/3 rounded-full bg-(--primary) animate-[findbar_1.4s_ease-in-out_infinite]" />
              </div>
              <p className="text-xs text-(--text-muted)">
                {elapsed < 20 ? 'Reading OpenStreetMap and Google Maps for this area. Usually 5–30 seconds.' : 'OpenStreetMap is slow right now; still trying.'}
              </p>
            </div>
          )}

          {discoveryError && (
            <div role="alert" className="rounded-lg bg-amber-500/10 p-3.5 text-sm flex items-start gap-3">
              <p className="flex-1 text-amber-800 dark:text-amber-200">{discoveryError}</p>
              <button onClick={() => setDiscoveryError(null)} className="text-xs font-medium text-(--text-secondary) hover:text-(--text-primary) cursor-pointer">
                Dismiss
              </button>
            </div>
          )}

          {/* Results */}
          {hasSearched && !isRunning && discoveryResults.length > 0 && (
            <>
              {enrichingLeadIds.length > 0 && (
                <div className="rounded-lg border border-(--border-subtle) bg-(--surface) p-3.5 space-y-2" aria-live="polite">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-medium">Checking websites and contacts</span>
                    <span className="tabular-nums text-(--text-secondary)">{enrichDone} of {enrichTotal}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-(--surface-raised) overflow-hidden">
                    <div className="h-full rounded-full bg-(--primary) transition-[width] duration-500" style={{ width: `${enrichTotal ? Math.max(4, (enrichDone / enrichTotal) * 100) : 0}%` }} />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-(--text-muted)">Cards fill in as each one finishes.</p>
                    <button onClick={() => setEnrichingLeadIds([])} className="text-xs font-medium text-(--text-secondary) hover:text-(--text-primary) cursor-pointer">
                      Stop updating
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-baseline justify-between gap-3 px-0.5">
                <p className="text-sm">
                  <span className="font-semibold">{discoveryResults.length}</span>{' '}
                  <span className="text-(--text-secondary)">found near {locationText}</span>
                </p>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  aria-label="Sort"
                  className="h-8 px-2 text-xs rounded-md border border-(--border) bg-(--surface) text-(--text-primary) cursor-pointer"
                >
                  <option value="score">Best opportunity</option>
                  <option value="distance">Nearest</option>
                  <option value="name">Name A–Z</option>
                </select>
              </div>

              {/* Filters: contact details (has / missing each) + quick toggles */}
              <div className="rounded-lg border border-(--border-subtle) bg-(--surface) p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-(--text-secondary)">Contact details</p>
                  {filtersActive && (
                    <button onClick={clearFilters} className="text-xs font-medium text-(--primary) hover:underline cursor-pointer">
                      Clear
                    </button>
                  )}
                </div>
                {CONTACT_FIELDS.map(([field, label]) => (
                  <div key={field} className="flex items-center gap-2">
                    <span className="w-16 shrink-0 text-xs text-(--text-secondary)">{label}</span>
                    <div role="radiogroup" aria-label={label} className="flex flex-1 p-0.5 rounded-md bg-(--surface-raised) border border-(--border-subtle)">
                      {(['any', 'has', 'missing'] as const).map((want) => {
                        const on = contactFilter[field] === want
                        const count = want === 'any' ? null : counts[field][want]
                        return (
                          <button
                            key={want}
                            role="radio"
                            aria-checked={on}
                            onClick={() => setContactFilter((c) => ({ ...c, [field]: want }))}
                            className={cn(
                              'flex-1 h-7 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                              on
                                ? 'bg-(--surface) text-(--text-primary) shadow-sm border border-(--border)'
                                : 'text-(--text-muted) hover:text-(--text-primary)'
                            )}
                          >
                            {want === 'any' ? 'Any' : want === 'has' ? 'Has' : 'Missing'}
                            {count !== null && <span className="ml-1 tabular-nums opacity-70">{count}</span>}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
                <div className="flex gap-1.5 flex-wrap pt-2.5 border-t border-(--border-subtle)">
                  {QUICK_FILTERS.map(([value, label]) => (
                    <button
                      key={value}
                      onClick={() => toggleQuick(value)}
                      aria-pressed={quickFilters.includes(value)}
                      disabled={!quickFilters.includes(value) && counts[value] === 0}
                      className={cn(chip(quickFilters.includes(value)), 'h-7 px-3 text-xs disabled:opacity-40 disabled:cursor-default')}
                    >
                      {label} <span className="tabular-nums opacity-70">{counts[value]}</span>
                    </button>
                  ))}
                </div>
              </div>

              {filtersActive && (
                <p className="text-xs text-(--text-secondary) px-0.5">
                  Showing <span className="font-semibold text-(--text-primary)">{filtered.length}</span> of {discoveryResults.length}
                </p>
              )}

              {filtered.length === 0 ? (
                <div className="p-6 text-center rounded-lg border border-dashed border-(--border)">
                  <p className="text-sm font-medium">None match these filters.</p>
                  <button onClick={clearFilters} className="text-xs text-(--primary) font-medium mt-1 cursor-pointer">Clear filters</button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filtered.map((lead, idx) => (
                    <LeadCard
                      key={lead.id}
                      lead={lead}
                      index={idx}
                      isEnriching={enrichingLeadIds.includes(lead.id)}
                      onClick={() => handleLeadClick(lead.id)}
                    />
                  ))}
                </div>
              )}
            </>
          )}

          {hasSearched && !isRunning && discoveryResults.length === 0 && !discoveryError && (
            <div className="rounded-lg border border-dashed border-(--border) p-6 text-center space-y-1">
              <p className="text-sm font-medium">{searchedName ? `No business named “${searchedName}” nearby` : 'Nothing found here'}</p>
              <p className="text-xs text-(--text-muted)">
                {searchedName
                  ? 'Check the spelling, try part of the name, or move the map to where it is.'
                  : 'Try a wider radius or another business type.'}
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
