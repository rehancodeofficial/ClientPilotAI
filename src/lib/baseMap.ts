import L from 'leaflet'
import { isStaleBuildError, reloadForNewVersion } from './newVersion'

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

/** MapLibre 5 draws with WebGL 2; without it the vector map cannot start. */
function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2')
  } catch {
    return false
  }
}

/**
 * The plain OpenStreetMap tiles, used only when the vector map cannot run.
 * Their labels are in the local language, so the map says why it fell back.
 */
function addRasterFallback(map: L.Map, reason: string) {
  console.warn('[map] Using basic map:', reason)
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    maxZoom: 19,
  }).addTo(map)
  const Note = L.Control.extend({
    onAdd() {
      const el = L.DomUtil.create('div')
      el.style.cssText =
        'max-width:260px;background:rgba(255,255,255,.95);color:#1F2420;font:12px/1.4 system-ui,sans-serif;padding:6px 10px;border-radius:8px;box-shadow:0 1px 4px rgba(0,0,0,.2)'
      el.textContent = `Basic map (local-language labels): ${reason}`
      L.DomEvent.disableClickPropagation(el)
      return el
    },
  })
  new Note({ position: 'bottomleft' }).addTo(map)
}

const isLive = (map: L.Map) => !!(map as unknown as { _container?: HTMLElement })._container?.isConnected

/** The slice of the MapLibre map used to fill in missing sprite icons. */
interface MissingImageSource {
  on(type: 'styleimagemissing', listener: (e: { id: string }) => void): void
  hasImage(id: string): boolean
  addImage(id: string, image: { width: number; height: number; data: Uint8Array }): void
}

/** Adds the base map to a Leaflet map. Returns once a layer is on the map. */
export async function addBaseMap(map: L.Map): Promise<void> {
  if (!hasWebGL2()) {
    return addRasterFallback(
      map,
      'this browser has WebGL 2 turned off. Turn on hardware acceleration in the browser settings and reload.'
    )
  }
  let style: Style
  let plugin: typeof import('@maplibre/maplibre-gl-leaflet')
  try {
    style = await englishStyle()
  } catch (err) {
    if (isLive(map)) addRasterFallback(map, `could not load the English map style from tiles.openfreemap.org (${(err as Error).message}). An ad or tracker blocker may be stopping it.`)
    return
  }
  try {
    ;[plugin] = await Promise.all([import('@maplibre/maplibre-gl-leaflet'), import('maplibre-gl/dist/maplibre-gl.css')])
  } catch (err) {
    // An open tab from before a deploy asks for map files that are gone:
    // reload into the new build instead of showing the basic map.
    if (isStaleBuildError(err) && reloadForNewVersion()) return
    if (isLive(map)) addRasterFallback(map, `the map code did not load (${(err as Error).message}). Reload the page.`)
    return
  }
  if (!isLive(map)) return
  try {
    const layer = plugin.maplibreGL({ style: style as never }).addTo(map)
    // The style names a few icons its sprite sheet lacks (sports_centre,
    // theme_park, swimming_pool…). Give each an empty image so the map
    // draws the label without an icon instead of warning in the console.
    const gl = (layer as unknown as { getMaplibreMap?: () => MissingImageSource }).getMaplibreMap?.()
    gl?.on('styleimagemissing', (e: { id: string }) => {
      if (!gl.hasImage(e.id)) gl.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) })
    })
  } catch (err) {
    addRasterFallback(map, `the vector map could not start (${(err as Error).message}).`)
  }
}
