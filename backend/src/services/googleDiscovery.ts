/**
 * Google Places (New) as a second source for Find businesses.
 *
 * OpenStreetMap is thin in many cities (most of Pakistan), so a search also asks
 * Google and merges what it finds, with the listing details (phone, website,
 * rating, reviews, opening hours) in the same call.
 *
 * Google returns at most 60 places per query, so the search area is split into
 * smaller squares wherever Google has more to give, until the per-search call
 * budget (GOOGLE_DISCOVERY_CALLS_PER_SEARCH, 12 by default) is spent.
 *
 * Billing: asking for phone/website makes each call a "Text Search Enterprise"
 * call, 1,000 free a month, each returning up to 20 places. Every call is
 * counted in platform_settings and searching stops at
 * GOOGLE_DISCOVERY_MONTHLY_LIMIT (950 by default), after which Find uses
 * OpenStreetMap alone. Results are cached for six hours per search.
 */
import axios from 'axios';
import { supabaseAdmin } from '../lib/supabase';
import type { NormalizedBusiness } from './osm';

const API_KEY = process.env.GOOGLE_PLACES_API_KEY || '';
const MONTHLY_LIMIT = Number(process.env.GOOGLE_DISCOVERY_MONTHLY_LIMIT || 950);
/** Most calls one search may make, across its terms, squares and pages. */
const CALLS_PER_SEARCH = Math.max(1, Number(process.env.GOOGLE_DISCOVERY_CALLS_PER_SEARCH || 12));
const SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
const FIELDS = [
  'places.id',
  'places.displayName',
  'places.location',
  'places.formattedAddress',
  'places.shortFormattedAddress',
  'places.primaryType',
  'places.types',
  'places.businessStatus',
  'places.googleMapsUri',
  'places.websiteUri',
  'places.nationalPhoneNumber',
  'places.internationalPhoneNumber',
  'places.rating',
  'places.userRatingCount',
  'places.regularOpeningHours.weekdayDescriptions',
  'nextPageToken',
].join(',');
const COUNTER_KEY = 'google_discovery_calls';
const CACHE_TTL_MS = 6 * 3600 * 1000;

export const GOOGLE_ID_PREFIX = 'google:';
export const GOOGLE_PLACE_ID_KEY = 'clientpilot:google_place_id';

/** The Google listing kept on a lead (shape matches googlePlaces.GooglePlaceData). */
export interface GoogleListing {
  placeId: string;
  name: string;
  mapsUrl?: string;
  website?: string;
  phone?: string;
  internationalPhone?: string;
  hours?: string[];
  rating?: number;
  reviewCount?: number;
  businessStatus?: string;
  distanceMeters: number;
  checkedAt: string;
}

/** A found business, with its Google listing when Google supplied it. */
export type FoundBusiness = NormalizedBusiness & { google?: GoogleListing };

export const googleDiscoveryEnabled = () => API_KEY.length > 0 && MONTHLY_LIMIT > 0;

/** What to type into Google for each of the app's categories. */
const SEARCH_TERMS: Record<string, string> = {
  restaurant: 'restaurants',
  retail: 'shops',
  salon: 'beauty salons',
  clinic: 'clinics',
  auto_service: 'car repair',
  bakery: 'bakeries',
  pharmacy: 'pharmacies',
  tailor: 'tailors',
  cafe: 'cafes',
  gym: 'gyms',
  electronics: 'electronics stores',
  jewellery: 'jewellery shops',
  real_estate: 'real estate agencies',
  catering: 'caterers',
};
const ALL_TYPES_TERMS = ['restaurants', 'shops', 'clinics'];

/** Google place types mapped onto the app's categories. */
const TYPE_TO_CATEGORY: Array<[RegExp, string]> = [
  [/cafe|coffee|tea_house/, 'cafe'],
  [/bakery|confectioner|dessert/, 'bakery'],
  [/restaurant|meal_|food_court|fast_food|pizza|barbecue|diner|sandwich/, 'restaurant'],
  [/hair|beauty|nail|spa|barber|salon/, 'salon'],
  [/pharmacy|drugstore/, 'pharmacy'],
  [/doctor|dentist|dental|hospital|clinic|medical|physiotherap|health/, 'clinic'],
  [/car_|auto|tire|gas_station/, 'auto_service'],
  [/gym|fitness|sports_club|yoga/, 'gym'],
  [/real_estate/, 'real_estate'],
  [/jewel/, 'jewellery'],
  [/electronics|cell_phone|computer|appliance/, 'electronics'],
  [/tailor|clothing|shoe_store/, 'tailor'],
  [/catering|wedding|banquet|event_venue/, 'catering'],
  [/store|shop|market|supermarket/, 'retail'],
];

export function categoryForGoogleTypes(primaryType?: string, types: string[] = []): string {
  for (const t of [primaryType, ...types].filter(Boolean) as string[]) {
    for (const [re, category] of TYPE_TO_CATEGORY) if (re.test(t)) return category;
  }
  return 'business';
}

type GooglePlace = {
  id: string;
  displayName?: { text?: string };
  location?: { latitude: number; longitude: number };
  formattedAddress?: string;
  shortFormattedAddress?: string;
  primaryType?: string;
  types?: string[];
  businessStatus?: string;
  googleMapsUri?: string;
  websiteUri?: string;
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  rating?: number;
  userRatingCount?: number;
  regularOpeningHours?: { weekdayDescriptions?: string[] };
};

const month = () => new Date().toISOString().slice(0, 7);

/** Calls made this month. */
export async function googleDiscoveryCallsThisMonth(): Promise<number> {
  const { data, error } = await supabaseAdmin.from('platform_settings').select('value').eq('key', COUNTER_KEY).maybeSingle();
  if (error) throw new Error(`could not read the Google search counter: ${error.message}`);
  const v = (data?.value || {}) as { month?: string; count?: number };
  return v.month === month() ? Number(v.count) || 0 : 0;
}

async function countCalls(n: number): Promise<void> {
  const used = await googleDiscoveryCallsThisMonth();
  const { error } = await supabaseAdmin.from('platform_settings').upsert({
    key: COUNTER_KEY,
    value: { month: month(), count: used + n },
    updated_at: new Date().toISOString(),
  });
  if (error) console.warn('[GoogleDiscovery] could not store the call counter:', error.message);
}

const cache = new Map<string, { at: number; businesses: FoundBusiness[] }>();

function toBusiness(p: GooglePlace): FoundBusiness | null {
  const name = p.displayName?.text?.trim();
  if (!p.id || !name || !p.location) return null;
  if (p.businessStatus && p.businessStatus !== 'OPERATIONAL') return null;
  const category = categoryForGoogleTypes(p.primaryType, p.types);
  const address = p.shortFormattedAddress || p.formattedAddress || '';
  const parts = (p.formattedAddress || '').split(',').map((s) => s.trim()).filter(Boolean);
  // "Street, Area, Karachi, Pakistan" → city is the part before the country.
  const city = parts.length >= 2 ? parts[parts.length - 2].replace(/\s*\d{4,}\s*$/, '') : '';
  return {
    osmId: `${GOOGLE_ID_PREFIX}${p.id}`,
    osmType: 'node',
    name,
    category,
    type: p.primaryType || 'business',
    latitude: p.location.latitude,
    longitude: p.location.longitude,
    address,
    city,
    phone: p.nationalPhoneNumber || p.internationalPhoneNumber,
    website: p.websiteUri,
    google: {
      placeId: p.id,
      name,
      mapsUrl: p.googleMapsUri,
      website: p.websiteUri,
      phone: p.nationalPhoneNumber,
      internationalPhone: p.internationalPhoneNumber,
      hours: p.regularOpeningHours?.weekdayDescriptions,
      rating: p.rating,
      reviewCount: p.userRatingCount,
      businessStatus: p.businessStatus,
      distanceMeters: 0,
      checkedAt: new Date().toISOString(),
    },
    rawTags: {
      name,
      [GOOGLE_PLACE_ID_KEY]: p.id,
      'clientpilot:source': 'google',
      ...(p.primaryType ? { 'google:type': p.primaryType } : {}),
      ...(p.googleMapsUri ? { 'google:maps_url': p.googleMapsUri } : {}),
    },
  };
}

/**
 * Businesses Google lists around a point. Never throws: on any problem it
 * returns what it has and a note, and Find carries on with OpenStreetMap.
 */
export async function searchGoogleBusinesses(params: {
  lat: number;
  lng: number;
  radiusMeters: number;
  categories?: string[];
  nameQuery?: string;
}): Promise<{ businesses: FoundBusiness[]; calls: number; note?: string }> {
  if (!googleDiscoveryEnabled()) return { businesses: [], calls: 0, note: 'disabled' };

  const radius = Math.min(Math.max(params.radiusMeters, 100), 50_000);
  const terms = params.nameQuery
    ? [params.nameQuery]
    : (params.categories?.length ? params.categories.map((c) => SEARCH_TERMS[c] || c.replace(/_/g, ' ')) : ALL_TYPES_TERMS).slice(0, 3);

  const key = JSON.stringify([params.lat.toFixed(3), params.lng.toFixed(3), radius, terms, CALLS_PER_SEARCH]);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return { businesses: hit.businesses, calls: 0, note: 'cached' };

  let used: number;
  try {
    used = await googleDiscoveryCallsThisMonth();
  } catch (err) {
    return { businesses: [], calls: 0, note: String(err) };
  }

  const byId = new Map<string, FoundBusiness>();
  let calls = 0;
  let note: string | undefined;
  const allowance = () => Math.min(CALLS_PER_SEARCH - calls, MONTHLY_LIMIT - used - calls);

  const post = async (body: Record<string, unknown>) => {
    calls++;
    const res = await axios.post<{ places?: GooglePlace[]; nextPageToken?: string }>(
      SEARCH_URL,
      { languageCode: 'en', pageSize: 20, ...body },
      { headers: { 'X-Goog-Api-Key': API_KEY, 'X-Goog-FieldMask': FIELDS }, timeout: 12_000 },
    );
    for (const p of res.data.places || []) {
      const b = toBusiness(p);
      if (b) byId.set(b.osmId, b);
    }
    return res.data.nextPageToken;
  };

  try {
    if (params.nameQuery) {
      if (allowance() > 0) {
        await post({
          textQuery: params.nameQuery,
          locationBias: { circle: { center: { latitude: params.lat, longitude: params.lng }, radius: Math.min(radius, 50_000) } },
        });
      } else note = `monthly Google search allowance (${MONTHLY_LIMIT}) used up`;
    } else {
      // Squares to search, as [south, west, north, east]. Starts with the whole
      // area; a square where Google has more than one page splits into four.
      const dLat = radius / 111_000;
      const dLng = radius / (111_000 * Math.max(0.1, Math.cos((params.lat * Math.PI) / 180)));
      const perTerm = Math.max(1, Math.floor(CALLS_PER_SEARCH / terms.length));
      for (const term of terms) {
        const termStart = calls;
        const queue: Array<[number, number, number, number]> = [
          [params.lat - dLat, params.lng - dLng, params.lat + dLat, params.lng + dLng],
        ];
        while (queue.length && calls - termStart < perTerm) {
          if (allowance() <= 0) { note = `monthly Google search allowance (${MONTHLY_LIMIT}) used up`; break; }
          const [s, w, n, e] = queue.shift()!;
          const rect = { locationRestriction: { rectangle: { low: { latitude: s, longitude: w }, high: { latitude: n, longitude: e } } } };
          let token = await post({ textQuery: term, ...rect });
          if (!token) continue;
          // Google has more here. A big square is split (better spread than
          // paging, which only goes 60 deep); a small one is paged instead.
          const sideMetres = (n - s) * 111_000;
          const left = perTerm - (calls - termStart);
          if (sideMetres > 1200 && left >= 4) {
            const mLat = (s + n) / 2;
            const mLng = (w + e) / 2;
            queue.push([s, w, mLat, mLng], [s, mLng, mLat, e], [mLat, w, n, mLng], [mLat, mLng, n, e]);
            continue;
          }
          for (let page = 1; page < 3 && token && calls - termStart < perTerm && allowance() > 0; page++) {
            token = await post({ textQuery: term, ...rect, pageToken: token });
          }
        }
        if (note) break;
      }
    }
  } catch (err) {
    const message = axios.isAxiosError(err)
      ? `HTTP ${err.response?.status ?? '?'}: ${(err.response?.data as { error?: { message?: string } })?.error?.message || err.message}`
      : String(err);
    note = message;
    console.warn('[GoogleDiscovery] search failed:', message);
  }

  if (calls > 0) await countCalls(calls);
  const businesses = [...byId.values()];
  if (!note) cache.set(key, { at: Date.now(), businesses });
  return { businesses, calls, note };
}

const words = (s: string) =>
  s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => w.length > 2);

function metres(a: NormalizedBusiness, b: NormalizedBusiness): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Same business: within 150 m and the names share a real word. */
export function isSamePlace(a: NormalizedBusiness, b: NormalizedBusiness): boolean {
  if (metres(a, b) > 150) return false;
  const wa = new Set(words(a.name));
  return words(b.name).some((w) => wa.has(w));
}

/**
 * OpenStreetMap results first, then Google's that are not already there.
 * An OSM business that Google also lists keeps the Google place id, so Analyse
 * can skip its own search.
 */
export function mergeBusinesses(osm: NormalizedBusiness[], google: FoundBusiness[], limit: number): FoundBusiness[] {
  const out: FoundBusiness[] = [...osm];
  const extra: FoundBusiness[] = [];
  for (const g of google) {
    const twin = out.find((o) => !o.osmId.startsWith(GOOGLE_ID_PREFIX) && isSamePlace(o, g));
    if (twin) {
      // Same place in both: keep the OSM row, fill its gaps from Google.
      twin.rawTags = { ...twin.rawTags, [GOOGLE_PLACE_ID_KEY]: g.rawTags[GOOGLE_PLACE_ID_KEY] };
      twin.phone = twin.phone || g.phone;
      twin.website = twin.website || g.website;
      twin.google = g.google;
      continue;
    }
    extra.push(g);
  }
  return [...out, ...extra].slice(0, limit);
}
