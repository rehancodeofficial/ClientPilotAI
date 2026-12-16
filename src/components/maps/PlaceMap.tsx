import { useEffect, useRef } from 'react'
import L from 'leaflet'
import { addBaseMap } from '@/lib/baseMap'

const pinIcon = L.divIcon({
  className: '',
  iconSize: [28, 28],
  iconAnchor: [14, 28],
  html: `<svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7z" fill="#3FA51F" stroke="#FFFFFF" stroke-width="1.5"/>
    <circle cx="12" cy="9" r="2.6" fill="#FFFFFF"/>
  </svg>`,
})

/**
 * A small map with one pin, in the same English base map as Find businesses.
 * Scroll-wheel zoom is off so the page scrolls past it.
 */
export function PlaceMap({ lat, lng, label }: { lat: number; lng: number; label: string }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markerRef = useRef<L.Marker | null>(null)

  useEffect(() => {
    if (!containerRef.current) return
    const map = L.map(containerRef.current, {
      center: [lat, lng],
      zoom: 16,
      scrollWheelZoom: false,
      attributionControl: true,
    })
    map.attributionControl.setPrefix(false)
    void addBaseMap(map)
    mapRef.current = map
    // The panel animates open; measure again once it has its final size.
    const timer = setTimeout(() => map.invalidateSize(), 250)
    return () => {
      clearTimeout(timer)
      map.remove()
      mapRef.current = null
      markerRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    markerRef.current?.remove()
    markerRef.current = L.marker([lat, lng], { icon: pinIcon, title: label, keyboard: false }).addTo(map)
    map.setView([lat, lng], map.getZoom())
  }, [lat, lng, label])

  return <div ref={containerRef} role="img" aria-label={`Map of ${label}`} className="absolute inset-0" />
}
