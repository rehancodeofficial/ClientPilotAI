import L from 'leaflet'

/**
 * The background map for Leaflet. Free, no API key, commercial use allowed:
 * OpenFreeMap vector tiles (OpenStreetMap data) drawn by MapLibre, in the
 * "liberty" style with a calmer palette with every label in English — the English name
 * where OpenStreetMap has one, else the Latin spelling, else the local name.
 *
 * The style carries its own OpenFreeMap / OpenMapTiles / OpenStreetMap credit.
 *
 * Falls back to the standard OpenStreetMap raster tiles when the browser
 * cannot draw vector maps (no WebGL) or OpenFreeMap is unreachable.
 */
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'
const ENGLISH_LABEL = ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']]

type StyleLayer = { id: string; minzoom?: number; layout?: Record<string, unknown>; paint?: Record<string, unknown> }
type Style = { layers: StyleLayer[] }

/**
 * A calmer, Google-like palette over the liberty style: light grey land,
 * white streets, soft-yellow main roads, clear blue water, green parks.
 * Matched by layer id; tunnel_/road_/bridge_ variants of a road share one colour.
 */
const PALETTE: Array<[match: (id: string) => boolean, paint: Record<string, unknown>]> = [
  [(id) => id === 'background', { 'background-color': '#F4F3F0' }],
  [(id) => id === 'landuse_residential', { 'fill-color': 'rgba(232,230,226,0.45)' }],
  [(id) => id === 'park', { 'fill-color': '#CDEBCB', 'fill-outline-color': '#CDEBCB' }],
  [(id) => id === 'park_outline', { 'line-color': 'rgba(0,0,0,0)' }],
  [(id) => id === 'landcover_grass' || id === 'landuse_pitch' || id === 'landuse_track', { 'fill-color': '#D7EED3' }],
  [(id) => id === 'landcover_wood', { 'fill-color': 'rgba(184,225,178,0.75)' }],
  [(id) => id === 'landuse_cemetery', { 'fill-color': '#DDEBD5' }],
  [(id) => id === 'landuse_hospital', { 'fill-color': '#FBE4E4' }],
  [(id) => id === 'landuse_school', { 'fill-color': '#EFEBDF' }],
  [(id) => id === 'water', { 'fill-color': '#A9D4F5' }],
  [(id) => id.startsWith('waterway_') && !id.endsWith('label'), { 'line-color': '#A9D4F5' }],
  [(id) => id === 'building', { 'fill-color': '#E6E3DE', 'fill-outline-color': '#D9D5CF' }],
  [(id) => id === 'building-3d', { 'fill-extrusion-color': '#E6E3DE' }],
  // Streets: white with a soft grey edge
  [(id) => /_(minor|service_track|street)$/.test(id), { 'line-color': '#FFFFFF' }],
  [(id) => /_(minor|service_track|street)_casing$/.test(id), { 'line-color': '#DCDAD5' }],
  [(id) => /_(secondary_tertiary|link)$/.test(id), { 'line-color': '#FFFFFF' }],
  [(id) => /_(secondary_tertiary|link)_casing$/.test(id), { 'line-color': '#D4D1CB' }],
  // Main roads and highways: soft yellow / amber
  [(id) => /_trunk_primary$/.test(id), { 'line-color': '#FFE7A3' }],
  [(id) => /_trunk_primary_casing$/.test(id), { 'line-color': '#EEC56A' }],
  [(id) => /_motorway(_link)?$/.test(id), { 'line-color': '#FBD27A' }],
  [(id) => /_motorway(_link)?_casing$/.test(id), { 'line-color': '#E3A93E' }],
  // Labels: Google-style greys
  [(id) => id.startsWith('highway-name') || id.startsWith('poi_r'), { 'text-color': '#5F6368', 'text-halo-color': '#FFFFFF' }],
  [(id) => id.startsWith('water_name') || id === 'waterway_line_label', { 'text-color': '#4A7FB5' }],
]

/**
 * Shops, cafés, clinics and other places appear from these zooms (the style's
 * own are 15–17, which left the map looking empty at street level). The tiles
 * carry places from zoom 14, so that is the earliest they can show.
 */
const POI_MINZOOM: Record<string, number> = { poi_r1: 14, poi_r7: 15, poi_r20: 16 }

let stylePromise: Promise<Style> | null = null

function englishStyle(): Promise<Style> {
  stylePromise ??= fetch(STYLE_URL)
    .then((r) => {
      if (!r.ok) throw new Error(`style ${r.status}`)
      return r.json() as Promise<Style>
    })
    .then((style) => {
      // Highway number shields draw as empty boxes over Pakistani road names.
      style.layers = style.layers.filter((l) => !/shield/.test(l.id))
      for (const layer of style.layers) {
        if (layer.layout && 'text-field' in layer.layout) layer.layout['text-field'] = ENGLISH_LABEL
        if (POI_MINZOOM[layer.id] !== undefined) layer.minzoom = POI_MINZOOM[layer.id]
        for (const [match, paint] of PALETTE) {
          if (match(layer.id)) layer.paint = { ...layer.paint, ...paint }
        }
      }
      return style
    })
    .catch((err) => {
      stylePromise = null // try again next time
      throw err
    })
  return stylePromise
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}

function addRasterFallback(map: L.Map) {
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    maxZoom: 19,
  }).addTo(map)
}

/** Adds the base map to a Leaflet map. Returns once a layer is on the map. */
export async function addBaseMap(map: L.Map): Promise<void> {
  if (!hasWebGL()) return addRasterFallback(map)
  try {
    const [style, plugin] = await Promise.all([
      englishStyle(),
      import('@maplibre/maplibre-gl-leaflet'),
      import('maplibre-gl/dist/maplibre-gl.css'),
    ])
    if (!(map as unknown as { _container?: HTMLElement })._container?.isConnected) return
    plugin.maplibreGL({ style: style as never }).addTo(map)
  } catch (err) {
    console.warn('Vector map unavailable, using raster tiles:', err)
    addRasterFallback(map)
  }
}
