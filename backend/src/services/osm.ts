import axios, { AxiosError } from 'axios';

const DEFAULT_NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
/**
 * Overpass mirrors, raced against each other on every search.
 *
 * The list is deliberately long. Overpass is donated capacity: the main
 * instance answers "502 — all query workers are busy" for hours at a time, and
 * when it does, discovery falls through to the Nominatim backup, which carries
 * no `website`/`phone`/`email` tags at all. Every extra healthy mirror is one
 * more chance to keep the search on the path that *does* return contact data.
 */
const DEFAULT_OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.osm.ch/api/interpreter',
];
const DEFAULT_APP_URL = 'https://clientpilotai.rehanhussain.dev';
/**
 * Nominatim's usage policy requires a User-Agent that identifies the
 * application and gives a way to contact its operator. The previous value
 * pointed at "clientpilotai.internal", which does not resolve — the shape of
 * identifier operators block rather than rate-limit. Override both with
 * OSM_USER_AGENT / OSM_APP_URL in the environment.
 */
const DEFAULT_USER_AGENT = `ClientPilotAI/1.0 (+${DEFAULT_APP_URL}; info@clientpilotai.com)`;
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_RADIUS_METERS = 50_000;

const NOMINATIM_URL = process.env.NOMINATIM_URL || DEFAULT_NOMINATIM_URL;
const OVERPASS_URLS = process.env.OVERPASS_URL
  ? [process.env.OVERPASS_URL, ...DEFAULT_OVERPASS_URLS.filter(url => url !== process.env.OVERPASS_URL)]
  : DEFAULT_OVERPASS_URLS;
const USER_AGENT = process.env.OSM_USER_AGENT || DEFAULT_USER_AGENT;
const APP_REFERER = process.env.OSM_APP_URL || DEFAULT_APP_URL;
const REQUEST_TIMEOUT_MS = Number(process.env.OSM_REQUEST_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);

/**
 * Per-mirror timeout for the Overpass race.
 *
 * The mirrors are queried in parallel, so the whole round costs one timeout
 * rather than one per mirror. It matches the [timeout:25] the query itself
 * declares: cutting the socket at 15s abandoned mirrors that were still
 * legitimately working on the answer and pushed discovery onto the Nominatim
 * backup, which returns no contact tags.
 */
const MIRROR_TIMEOUT_MS = Number(process.env.OSM_MIRROR_TIMEOUT_MS || 40_000);

/**
 * Races of the mirror pool per search.
 *
 * One, because MIRROR_TIMEOUT_MS is now long enough to wait out a queued
 * mirror rather than abandoning it. A second round used to re-ask mirrors that
 * had just answered "busy", which rarely changes within a few seconds and
 * doubled the time before the Nominatim backup was even tried.
 */
const RETRY_ROUNDS = Math.max(1, Number(process.env.OSM_RETRY_ROUNDS || 1));

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Serialises Nominatim requests at no more than one per second.
 *
 * Nominatim's usage policy caps clients at 1 request/second and enforces it per
 * source IP. Discovery fires a geocode followed by one search per category
 * term, back to back — fine from a developer machine, but on shared hosting the
 * IP's budget is already partly spent by other tenants, so the burst comes back
 * 403/429 and the fallback produces nothing exactly when Overpass is down.
 */
const NOMINATIM_MIN_INTERVAL_MS = Number(process.env.NOMINATIM_MIN_INTERVAL_MS || 1100);
let nominatimChain: Promise<unknown> = Promise.resolve();

const throttleNominatim = <T>(task: () => Promise<T>): Promise<T> => {
  const result = nominatimChain.then(async () => {
    const value = await task();
    await delay(NOMINATIM_MIN_INTERVAL_MS);
    return value;
  });
  // Keep the chain alive even when a request rejects.
  nominatimChain = result.catch(() => undefined);
  return result;
};

// Simple in-memory cache with 1-hour TTL
interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const discoveryCache = new Map<string, CacheEntry<NearbyBusinessSearchResult>>();

const getFromCache = (key: string): NearbyBusinessSearchResult | null => {
  const entry = discoveryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    discoveryCache.delete(key);
    return null;
  }
  return entry.data;
};

const setInCache = (key: string, data: NearbyBusinessSearchResult): void => {
  // Simple eviction if map grows too large
  if (discoveryCache.size > 2000) {
    const now = Date.now();
    for (const [k, v] of discoveryCache.entries()) {
      if (now > v.expiresAt) discoveryCache.delete(k);
    }
  }
  discoveryCache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
};

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface GeocodeResult extends Coordinates {
  displayName: string;
  placeId?: number;
  osmType?: string;
  osmId?: number;
  boundingBox?: string[];
  /**
   * ISO country code of the searched location.
   *
   * Carried through discovery because the website resolver needs it to know
   * which country TLDs to try. OSM businesses almost never carry an
   * `addr:country` tag, so without this a London search only ever considered
   * `.com` and never `.co.uk` — the TLD most of its businesses actually use.
   */
  countryCode?: string;
}

export interface NormalizedBusiness {
  osmId: string;
  osmType: 'node' | 'way' | 'relation';
  name: string;
  category: string;
  type: string;
  latitude: number;
  longitude: number;
  address: string;
  city: string;
  area?: string;
  phone?: string;
  email?: string;
  website?: string;
  rawTags: Record<string, string>;
}

export interface NearbyBusinessSearchParams {
  lat: number;
  lng: number;
  radiusMeters?: number;
  categories?: string[];
  limit?: number;
  /** Look for businesses whose name contains this, instead of by category. */
  nameQuery?: string;
}

export interface NearbyBusinessSearchResult {
  businesses: NormalizedBusiness[];
  center: Coordinates;
  radiusMeters: number;
  categories: string[];
}

type OsmElementType = 'node' | 'way' | 'relation';

type OverpassElement = {
  type: OsmElementType;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  tags?: Record<string, string>;
};

type NominatimPlace = {
  place_id?: number;
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  display_name?: string;
  boundingbox?: string[];
  address?: Record<string, string>;
};

type OSMTagFilter = { key: string; value?: string; regex?: string };

const CATEGORY_FILTERS: Record<string, OSMTagFilter[]> = {
  restaurant: [{ key: 'amenity', value: 'restaurant' }, { key: 'amenity', value: 'fast_food' }],
  retail: [{ key: 'shop' }],
  salon: [{ key: 'shop', value: 'hairdresser' }, { key: 'shop', value: 'beauty' }, { key: 'amenity', value: 'beauty_salon' }],
  clinic: [{ key: 'amenity', value: 'clinic' }, { key: 'amenity', value: 'doctors' }, { key: 'healthcare' }],
  auto_service: [{ key: 'shop', value: 'car_repair' }, { key: 'amenity', value: 'car_wash' }, { key: 'shop', value: 'tyres' }],
  bakery: [{ key: 'shop', value: 'bakery' }],
  pharmacy: [{ key: 'amenity', value: 'pharmacy' }, { key: 'shop', value: 'chemist' }],
  tailor: [{ key: 'shop', value: 'tailor' }, { key: 'craft', value: 'tailor' }],
  cafe: [{ key: 'amenity', value: 'cafe' }],
  gym: [{ key: 'leisure', value: 'fitness_centre' }, { key: 'amenity', value: 'gym' }],
  electronics: [{ key: 'shop', value: 'electronics' }, { key: 'shop', value: 'computer' }, { key: 'shop', value: 'mobile_phone' }],
  jewellery: [{ key: 'shop', value: 'jewelry' }, { key: 'shop', value: 'jewellery' }],
  real_estate: [{ key: 'office', value: 'estate_agent' }],
  catering: [{ key: 'shop', value: 'caterer' }, { key: 'amenity', value: 'restaurant' }],
};

/**
 * Free-text search terms for the Nominatim fallback, per app category.
 *
 * Nominatim matches words, not OSM tag slugs: searching "salon" in Karachi
 * returns nothing while "hairdresser" returns a full page, and "auto_service"
 * returns one result where "car repair" returns ten. The fallback used to pass
 * the raw category slug straight through, so for most categories it silently
 * produced zero businesses — exactly when Overpass was down and it was the only
 * thing standing between the user and an empty search.
 */
const NOMINATIM_SEARCH_TERMS: Record<string, string[]> = {
  restaurant: ['restaurant', 'fast food'],
  retail: ['shop', 'store'],
  salon: ['hairdresser', 'beauty salon'],
  clinic: ['clinic', 'doctor'],
  auto_service: ['car repair', 'car wash'],
  bakery: ['bakery'],
  pharmacy: ['pharmacy', 'chemist'],
  tailor: ['tailor'],
  cafe: ['cafe', 'coffee shop'],
  gym: ['gym', 'fitness centre'],
  electronics: ['electronics shop', 'mobile phone shop'],
  jewellery: ['jewellery', 'jeweller'],
  real_estate: ['estate agent', 'real estate'],
  catering: ['caterer', 'catering'],
};

/** Expands app categories into terms Nominatim can match. */
const nominatimTermsFor = (categories: string[]): string[] => {
  if (categories.length === 0) {
    return ['restaurant', 'shop', 'cafe', 'clinic', 'bakery'];
  }
  const terms = categories.flatMap(
    (category) => NOMINATIM_SEARCH_TERMS[category.trim().toLowerCase()] ?? [category.replace(/_/g, ' ')]
  );
  return [...new Set(terms)];
};

const DEFAULT_BUSINESS_FILTERS: OSMTagFilter[] = [
  { key: 'shop' },
  { key: 'office' },
  { key: 'craft' },
  { key: 'healthcare' },
  { key: 'tourism', regex: 'hotel|guest_house|hostel|motel' },
  { key: 'amenity', regex: 'restaurant|cafe|fast_food|bar|pub|clinic|doctors|dentist|pharmacy|bank|fuel|car_wash|veterinary|marketplace|internet_cafe|childcare' },
  { key: 'leisure', regex: 'fitness_centre|sports_centre|dance' },
];

class OSMServiceError extends Error {
  constructor(message: string, public statusCode = 502) {
    super(message);
    this.name = 'OSMServiceError';
  }
}

export class OSMGeocodingError extends OSMServiceError {
  constructor(message: string, statusCode = 400) {
    super(message, statusCode);
    this.name = 'OSMGeocodingError';
  }
}

export class OSMOverpassError extends OSMServiceError {
  constructor(message: string, statusCode = 502) {
    super(message, statusCode);
    this.name = 'OSMOverpassError';
  }
}

const toFiniteNumber = (value: unknown): number | null => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const clampRadius = (radiusMeters?: number): number => {
  const radius = Number(radiusMeters || 5_000);
  if (!Number.isFinite(radius) || radius < 100) return 5_000;
  return Math.min(Math.round(radius), MAX_RADIUS_METERS);
};

const normalizeCategories = (categories?: string[]): string[] =>
  [...new Set((categories || []).map(c => c.trim()).filter(Boolean))];

const requestHeaders = () => ({
  'User-Agent': USER_AGENT,
  'Referer': APP_REFERER,
  'Accept': 'application/json',
});

const axiosMessage = (error: unknown): string => {
  if (axios.isAxiosError(error)) {
    const ax = error as AxiosError;
    const status = ax.response?.status ? `HTTP ${ax.response.status}` : 'network error';
    return `${status}: ${ax.message}`;
  }
  return error instanceof Error ? error.message : String(error);
};

export const geocodeLocation = async (location: string): Promise<GeocodeResult> => {
  const query = location.trim();
  if (!query) throw new OSMGeocodingError('Location is required for geocoding');

  try {
    const response = await throttleNominatim(() =>
      axios.get<NominatimPlace[]>(NOMINATIM_URL, {
        params: { q: query, format: 'jsonv2', limit: 1, addressdetails: 1, 'accept-language': 'en' },
        headers: requestHeaders(),
        timeout: REQUEST_TIMEOUT_MS,
      })
    );

    if (!Array.isArray(response.data)) {
      throw new OSMGeocodingError('Nominatim returned an invalid geocoding response', 502);
    }

    const place = response.data[0];
    if (!place) throw new OSMGeocodingError(`No coordinates found for location: ${query}`, 404);

    const lat = toFiniteNumber(place.lat);
    const lng = toFiniteNumber(place.lon);
    if (lat === null || lng === null) {
      throw new OSMGeocodingError('Nominatim response did not include valid coordinates', 502);
    }

    return {
      lat,
      lng,
      displayName: place.display_name || query,
      placeId: place.place_id,
      osmType: place.osm_type,
      osmId: place.osm_id,
      boundingBox: place.boundingbox,
      countryCode: place.address?.country_code?.toLowerCase(),
    };
  } catch (error) {
    if (error instanceof OSMGeocodingError) throw error;
    throw new OSMGeocodingError(`Geocoding failed: ${axiosMessage(error)}`, 502);
  }
};

/**
 * ISO country code for a coordinate, or null.
 *
 * Used for leads that carry no `addr:country` tag and were stored before
 * discovery began recording the searched country — the website resolver needs
 * a country to know which TLDs are worth trying. Goes through the same 1/s
 * throttle as every other Nominatim call.
 */
export const reverseGeocodeCountry = async (lat: number, lng: number): Promise<string | null> => {
  const url = NOMINATIM_URL.replace(/\/search\/?$/, '/reverse');
  try {
    const response = await throttleNominatim(() =>
      axios.get<{ address?: Record<string, string> }>(url, {
        // zoom=3 asks for country-level detail only, which is cheaper to answer.
        params: { lat, lon: lng, format: 'jsonv2', zoom: 3, addressdetails: 1, 'accept-language': 'en' },
        headers: requestHeaders(),
        timeout: REQUEST_TIMEOUT_MS,
      })
    );
    const code = response.data?.address?.country_code;
    return typeof code === 'string' && code.length === 2 ? code.toLowerCase() : null;
  } catch (error) {
    console.warn(`[OSM Nominatim] Reverse geocode failed for ${lat},${lng}: ${axiosMessage(error)}`);
    return null;
  }
};

const sanitizeOverpassValue = (val: string): string =>
  val.replace(/["\\;]/g, '').trim();

const tagFilterToOverpass = (filter: OSMTagFilter): string => {
  const safeKey = sanitizeOverpassValue(filter.key);
  if (filter.regex) {
    const safeRegex = filter.regex.replace(/["\\;]/g, '');
    return `["${safeKey}"~"^(${safeRegex})$",i]`;
  }
  if (filter.value) {
    const safeValue = sanitizeOverpassValue(filter.value);
    return `["${safeKey}"="${safeValue}"]`;
  }
  return `["${safeKey}"]`;
};

const filtersForCategories = (categories: string[]): OSMTagFilter[] => {
  if (categories.length === 0) return DEFAULT_BUSINESS_FILTERS;

  const filters = categories.flatMap(category => {
    const cleanCat = sanitizeOverpassValue(category);
    if (!cleanCat) return [];
    if (CATEGORY_FILTERS[cleanCat]) return CATEGORY_FILTERS[cleanCat];
    if (cleanCat.includes('=')) {
      const [key, value] = cleanCat.split('=').map(part => sanitizeOverpassValue(part));
      return key && value ? [{ key, value }] : [];
    }
    return [
      { key: 'shop', value: cleanCat },
      { key: 'amenity', value: cleanCat },
      { key: 'office', value: cleanCat },
    ];
  });

  const seen = new Set<string>();
  return filters.filter(filter => {
    const id = `${filter.key}:${filter.value || ''}:${filter.regex || ''}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
};

/**
 * Builds the Overpass query for one search.
 *
 * Uses `nwr` (node-way-relation) rather than repeating each tag filter once per
 * element type. The old form emitted three statements per filter, so a
 * multi-filter category produced a query with 18+ `around:` scans — expensive
 * enough on a loaded mirror to be dropped or time out, which is precisely how
 * searches ended up on the tagless Nominatim backup. `nwr` asks for the same
 * three types in a single scan.
 */
/** Tags that make a named place a business rather than a road or a park. */
const BUSINESS_KEYS = ['shop', 'amenity', 'office', 'craft', 'healthcare', 'leisure', 'tourism'];

/**
 * A user's typed name as a safe, case-insensitive Overpass pattern: letters,
 * digits and spaces kept, everything else matches any one character.
 */
export const nameToOverpassPattern = (name: string): string =>
  name
    .trim()
    .slice(0, 60)
    .replace(/[^\p{L}\p{N} ]/gu, '.')
    .replace(/\s+/g, ' ');

const buildOverpassQuery = (
  lat: number,
  lng: number,
  radiusMeters: number,
  categories: string[],
  limit = 50,
  nameQuery?: string
): string => {
  const around = `(around:${radiusMeters},${lat},${lng})`;
  const pattern = nameQuery ? nameToOverpassPattern(nameQuery) : '';
  const selectors = pattern
    ? BUSINESS_KEYS.flatMap((key) => [
        `  nwr["name"~"${pattern}",i]["${key}"]${around};`,
        `  nwr["name:en"~"${pattern}",i]["${key}"]${around};`,
      ])
    : filtersForCategories(categories).map((filter) => `  nwr${tagFilterToOverpass(filter)}${around};`);

  return `
[out:json][timeout:25];
(
${selectors.join('\n')}
);
out tags center ${limit};
`.trim();
};

const pickFirst = (tags: Record<string, string>, keys: string[]): string | undefined =>
  keys.map(key => tags[key]).find(value => typeof value === 'string' && value.trim().length > 0)?.trim();

const normalizeWebsite = (website?: string): string | undefined => {
  if (!website) return undefined;
  const trimmed = website.trim();
  if (!trimmed) return undefined;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
};

const normalizeCategory = (tags: Record<string, string>): { category: string; type: string } => {
  if (tags.shop) return { category: tags.shop, type: 'shop' };
  if (tags.amenity) return { category: tags.amenity, type: 'amenity' };
  if (tags.office) return { category: tags.office, type: 'office' };
  if (tags.leisure) return { category: tags.leisure, type: 'leisure' };
  if (tags.healthcare) return { category: tags.healthcare, type: 'healthcare' };
  if (tags.craft) return { category: tags.craft, type: 'craft' };
  if (tags.tourism) return { category: tags.tourism, type: 'tourism' };
  return { category: 'business', type: 'place' };
};

const buildAddress = (tags: Record<string, string>): string => {
  const explicit = pickFirst(tags, ['addr:full', 'addr:place']);
  if (explicit) return explicit;

  const streetLine = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ').trim();
  const parts = [streetLine, tags['addr:suburb'], tags['addr:neighbourhood'], tags['addr:city']].filter(Boolean);
  return parts.join(', ');
};

const normalizeBusiness = (element: OverpassElement): NormalizedBusiness | null => {
  const tags = element.tags || {};
  const name = pickFirst(tags, ['name:en', 'name', 'brand', 'operator']);
  const lat = toFiniteNumber(element.lat ?? element.center?.lat);
  const lng = toFiniteNumber(element.lon ?? element.center?.lon);

  if (!name || lat === null || lng === null) return null;

  const { category, type } = normalizeCategory(tags);
  return {
    osmId: `${element.type}:${element.id}`,
    osmType: element.type,
    name,
    category,
    type,
    latitude: lat,
    longitude: lng,
    address: buildAddress(tags),
    city:
      pickFirst(tags, ['addr:city:en', 'addr:city', 'addr:town', 'addr:village', 'addr:suburb', 'addr:district']) || '',
    area: pickFirst(tags, ['addr:suburb', 'addr:neighbourhood', 'addr:district']),
    phone: pickFirst(tags, ['phone', 'contact:phone', 'mobile', 'contact:mobile']),
    email: pickFirst(tags, ['email', 'contact:email', 'email:official']),
    website: normalizeWebsite(
      pickFirst(tags, ['website', 'contact:website', 'url', 'website:official', 'brand:website', 'operator:website'])
    ),
    rawTags: tags,
  };
};

export const searchNearbyBusinesses = async (
  params: NearbyBusinessSearchParams,
): Promise<NearbyBusinessSearchResult> => {
  const lat = toFiniteNumber(params.lat);
  const lng = toFiniteNumber(params.lng);
  if (lat === null || lng === null) throw new OSMOverpassError('Valid latitude and longitude are required', 400);

  const radiusMeters = clampRadius(params.radiusMeters);
  const categories = normalizeCategories(params.categories);
  const limit = Math.max(1, Math.min(params.limit || 50, 100));

  // 1. Check cache first
  const nameQuery = params.nameQuery?.trim() || undefined;

  // Name searches go to Nominatim, which is built for them; a name pattern
  // over every business tag is a slow query that busy Overpass mirrors drop.
  if (nameQuery) {
    const notes: string[] = [];
    const result = await searchNearbyBusinessesViaNominatim({ ...params, lat, lng }, notes);
    if (result.businesses.length > 0) return result;
    // Nominatim matches whole names well but skips generic words ("pizza");
    // one Overpass try with a lighter pattern query covers those.
    try {
      const pattern = nameToOverpassPattern(nameQuery);
      const around = `(around:${Math.min(radiusMeters, 10000)},${lat},${lng})`;
      const query = `[out:json][timeout:20];(${['amenity', 'shop', 'office', 'craft', 'healthcare']
        .map((key) => `nwr["name"~"${pattern}",i]["${key}"]${around};`)
        .join('')});out tags center ${limit};`;
      const response = await Promise.any(
        OVERPASS_URLS.map((endpoint) =>
          axios
            .post<{ elements?: OverpassElement[] }>(endpoint, `data=${encodeURIComponent(query)}`, {
              headers: { ...requestHeaders(), 'Content-Type': 'application/x-www-form-urlencoded' },
              timeout: MIRROR_TIMEOUT_MS,
            })
            .then((r) => {
              if (!Array.isArray(r.data?.elements) || r.data.elements.length === 0) throw new Error('empty');
              return r.data.elements;
            })
        )
      );
      const seen = new Set<string>();
      const businesses = response
        .map(normalizeBusiness)
        .filter((b): b is NormalizedBusiness => !!b && !seen.has(b.osmId) && !!seen.add(b.osmId))
        .slice(0, limit);
      if (businesses.length > 0) return { businesses, center: { lat, lng }, radiusMeters, categories };
    } catch {
      // fall through: report what Nominatim said
    }
    if (notes.some((n) => !n.startsWith('no matches'))) {
      throw new OSMOverpassError(`The name search is unavailable right now (${notes.join('; ')}). Try again shortly.`, 503);
    }
    return result;
  }
  const cacheKey = `${lat.toFixed(4)}:${lng.toFixed(4)}:${radiusMeters}:${categories.sort().join(',')}:${nameQuery?.toLowerCase() ?? ''}`;
  const cached = getFromCache(cacheKey);
  if (cached) {
    console.log(`[OSM Overpass] Cache hit for ${cacheKey} (${cached.businesses.length} leads)`);
    return cached;
  }

  const query = buildOverpassQuery(lat, lng, radiusMeters, categories, limit, nameQuery);
  const postData = `data=${encodeURIComponent(query)}`;

  /**
   * Queries every Overpass mirror at once and takes the first usable answer.
   *
   * The mirrors used to be tried one after another with a 30s timeout each, so
   * a single overloaded mirror delayed the next one and the worst case ran to
   * roughly three minutes before the fallback was even attempted — longer than
   * most proxies will hold a request open. Racing them means the search
   * succeeds whenever *any* mirror is healthy, in the time that mirror takes.
   */
  const askMirror = async (endpoint: string): Promise<NormalizedBusiness[]> => {
    const response = await axios.post<{ elements?: OverpassElement[] }>(endpoint, postData, {
      headers: {
        ...requestHeaders(),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      timeout: MIRROR_TIMEOUT_MS,
    });

    if (!response.data || !Array.isArray(response.data.elements)) {
      throw new OSMOverpassError(`Mirror ${endpoint} returned no element list`, 502);
    }

    const seen = new Set<string>();
    return response.data.elements
      .map(normalizeBusiness)
      .filter((business): business is NormalizedBusiness => Boolean(business))
      .filter(business => {
        if (seen.has(business.osmId)) return false;
        seen.add(business.osmId);
        return true;
      })
      .slice(0, limit);
  };

  const BACKOFF_DELAYS = [1000, 3000];
  let lastError: unknown;
  const mirrorFailureLogs: string[] = [];
  // True when at least one mirror sent an HTTP response this round, even an
  // error one. A second round helps against "busy" replies (429/502/504); it
  // only doubles the wait when every mirror was unreachable, so in that case
  // the fallback is reached immediately instead.
  let anyMirrorResponded = false;

  for (let round = 0; round < RETRY_ROUNDS; round++) {
    if (round > 0) {
      const waitMs = BACKOFF_DELAYS[round - 1] || 2000;
      console.warn(`[OSM Overpass] Starting retry round ${round + 1} after ${waitMs}ms backoff...`);
      await delay(waitMs);
    }

    const attempts = OVERPASS_URLS.map(async (endpoint) => {
      try {
        const businesses = await askMirror(endpoint);
        // An empty result is a legitimate answer, but it must not beat a mirror
        // that is still working on a real one, so treat it as a soft failure
        // and let the round fall through to the slower mirrors.
        if (businesses.length === 0) {
          anyMirrorResponded = true;
          throw new OSMOverpassError(`Mirror ${endpoint} returned 0 businesses`, 404);
        }
        return { endpoint, businesses };
      } catch (error) {
        let statusText = 'network error / timeout';
        let responseBodyPreview = 'no response';

        if (axios.isAxiosError(error)) {
          const status = error.response?.status;
          if (status) {
            statusText = `HTTP ${status}`;
            anyMirrorResponded = true;
          }
          if (error.response?.data) {
            const rawBody = typeof error.response.data === 'string'
              ? error.response.data
              : JSON.stringify(error.response.data);
            responseBodyPreview = rawBody.slice(0, 300).replace(/\s+/g, ' ');
          }

          // A 400 is a query syntax error: no mirror will accept it, and
          // retrying wastes the user's time.
          if (status === 400) {
            console.error(`[OSM Overpass] Mirror ${endpoint} returned 400 syntax error: ${responseBodyPreview}`);
            throw new OSMOverpassError(`Invalid Overpass query format: ${responseBodyPreview}`, 400);
          }
        } else if (error instanceof Error) {
          statusText = error.name;
          responseBodyPreview = error.message;
        }

        const logMsg = `Mirror [${endpoint}] failed (Round ${round + 1}): ${statusText} - Response body: "${responseBodyPreview}"`;
        console.warn(`[OSM Overpass] ${logMsg}`);
        mirrorFailureLogs.push(logMsg);
        lastError = error;
        throw error;
      }
    });

    try {
      const winner = await Promise.any(attempts);
      console.log(
        `[OSM Overpass] ${winner.businesses.length} businesses from ${winner.endpoint} (round ${round + 1}).`
      );
      const result: NearbyBusinessSearchResult = {
        businesses: winner.businesses,
        center: { lat, lng },
        radiusMeters,
        categories,
      };
      setInCache(cacheKey, result);
      return result;
    } catch (aggregate: unknown) {
      // Promise.any rejects only when every mirror failed. A query syntax error
      // is final, so surface it instead of retrying the whole round.
      const errors = aggregate instanceof AggregateError ? aggregate.errors : [aggregate];
      const syntaxError = errors.find(
        (err): err is OSMOverpassError => err instanceof OSMOverpassError && err.statusCode === 400
      );
      if (syntaxError) throw syntaxError;

      if (!anyMirrorResponded) {
        console.warn(
          '[OSM Overpass] No mirror answered at all; skipping further rounds and going straight to the fallback.'
        );
        break;
      }
    }
  }

  // Graceful fallback to Nominatim when Overpass mirrors are unavailable or rate-limited
  const fallbackNotes: string[] = [];
  try {
    console.warn('[OSM Overpass] Overpass mirrors exhausted; attempting fallback to Nominatim search...');
    const fallbackResult = await searchNearbyBusinessesViaNominatim(params, fallbackNotes);
    if (fallbackResult.businesses.length > 0) {
      console.log(`[OSM Nominatim] Fallback recovered ${fallbackResult.businesses.length} businesses.`);
      setInCache(cacheKey, fallbackResult);
      return fallbackResult;
    }
    console.warn(
      `[OSM Nominatim] Fallback matched nothing. ${fallbackNotes.join(' | ') || 'no diagnostics recorded'}`
    );
  } catch (fallbackError) {
    const reason = fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
    console.warn('[OSM Overpass] Nominatim fallback also failed:', reason);
    fallbackNotes.push(reason);
  }

  // Only a query-syntax failure is worth surfacing verbatim; the soft "mirror
  // returned 0 businesses" rejection must not reach the user as the headline.
  if (lastError instanceof OSMOverpassError && lastError.statusCode === 400) throw lastError;

  console.error('[OSM Overpass] All Overpass mirrors and retries failed:\n' + mirrorFailureLogs.join('\n'));
  // The fallback's reason is included deliberately: without it a blocked IP, a
  // rate limit and a genuinely empty area are indistinguishable from the
  // browser, which is what made the production failure hard to diagnose.
  const detail = fallbackNotes.length > 0 ? ` Backup search: ${fallbackNotes.join('; ')}.` : '';
  throw new OSMOverpassError(
    'OpenStreetMap\'s search servers are all busy right now, so no businesses could be fetched. ' +
      'This is an outage on their side, not a problem with your account — please try again in a few minutes.' +
      detail,
    503
  );
};

export const searchNearbyBusinessesViaNominatim = async (
  params: NearbyBusinessSearchParams,
  /** Optional sink for per-term outcomes, used to explain an empty result. */
  notes?: string[],
): Promise<NearbyBusinessSearchResult> => {
  const lat = toFiniteNumber(params.lat);
  const lng = toFiniteNumber(params.lng);
  if (lat === null || lng === null) throw new OSMOverpassError('Valid latitude and longitude are required', 400);

  const radiusMeters = clampRadius(params.radiusMeters);
  const categories = normalizeCategories(params.categories);
  const limit = Math.max(1, Math.min(params.limit || 100, 250));

  const latDelta = radiusMeters / 111000;
  const lngDelta = radiusMeters / (111000 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
  const minLng = lng - lngDelta;
  const maxLat = lat + latDelta;
  const maxLng = lng + lngDelta;
  const minLat = lat - latDelta;
  const viewbox = `${minLng.toFixed(5)},${maxLat.toFixed(5)},${maxLng.toFixed(5)},${minLat.toFixed(5)}`;

  const queryTerms = params.nameQuery?.trim() ? [params.nameQuery.trim()] : nominatimTermsFor(categories);
  const seen = new Set<string>();
  const businesses: NormalizedBusiness[] = [];

  for (const term of queryTerms.slice(0, 3)) {
    try {
      const response = await throttleNominatim(() => axios.get<Array<{
        place_id?: number;
        osm_type?: string;
        osm_id?: number;
        lat?: string;
        lon?: string;
        display_name?: string;
        name?: string;
        category?: string;
        type?: string;
        address?: Record<string, string>;
        extratags?: Record<string, string> | null;
        namedetails?: Record<string, string> | null;
      }>>(NOMINATIM_URL, {
        params: {
          q: term,
          viewbox,
          bounded: 1,
          format: 'jsonv2',
          addressdetails: 1,
          // `extratags` is what carries website/phone/email on this endpoint.
          // Without it Nominatim returns a name and a point and nothing else,
          // so every lead discovered while Overpass was busy looked like a
          // business with no website and no way to contact it — which is how
          // the fallback came to produce leads nobody could act on.
          extratags: 1,
          namedetails: 1,
          // Place names in English ("Karachi", not "کراچی ڈویژن").
          'accept-language': 'en',
          limit: Math.min(limit, 30),
        },
        headers: requestHeaders(),
        // Nominatim is the last line of defence; 8s was short enough to time
        // out under the same load that takes Overpass down.
        timeout: 15_000,
      }));

      if (Array.isArray(response.data)) {
        for (const place of response.data) {
          const pLat = toFiniteNumber(place.lat);
          const pLng = toFiniteNumber(place.lon);
          const pName =
            place.namedetails?.['name:en'] || place.name || place.display_name?.split(',')[0]?.trim();
          const osmId = `${place.osm_type || 'node'}:${place.osm_id || place.place_id}`;

          if (!pName || pLat === null || pLng === null || seen.has(osmId)) continue;
          seen.add(osmId);

          const addr = place.address || {};
          const street = [addr.house_number, addr.road].filter(Boolean).join(' ').trim();
          const city = addr.city || addr.town || addr.village || addr.county || '';
          const area = addr.suburb || addr.neighbourhood || addr.quarter;
          const address = [street, area, city].filter(Boolean).join(', ') || place.display_name || '';

          // Merge extratags into the tag bag so the rest of the pipeline —
          // enrichment, auditing, Wikidata lookup — sees the same shape it
          // gets from Overpass, rather than a special-cased poorer one.
          const extraTags = place.extratags || {};
          const tags: Record<string, string> = {
            name: pName,
            ...(place.category ? { [place.category]: place.type || '' } : {}),
            ...(addr.country_code ? { 'addr:country': addr.country_code.toUpperCase() } : {}),
            ...Object.fromEntries(
              Object.entries(extraTags).filter(
                ([, value]) => typeof value === 'string' && value.trim().length > 0
              )
            ),
          };

          businesses.push({
            osmId,
            osmType: (place.osm_type as 'node' | 'way' | 'relation') || 'node',
            name: pName,
            // Same shape as Overpass results: category is the tag's value
            // ("fast_food"), type its key ("amenity").
            category: place.type || term,
            type: place.category || term,
            latitude: pLat,
            longitude: pLng,
            address,
            city,
            area,
            phone: pickFirst(tags, ['phone', 'contact:phone', 'mobile', 'contact:mobile']),
            email: pickFirst(tags, ['email', 'contact:email', 'email:official']),
            website: normalizeWebsite(
              pickFirst(tags, ['website', 'contact:website', 'url', 'website:official', 'brand:website'])
            ),
            rawTags: tags,
          });

          if (businesses.length >= limit) break;
        }
      }
    } catch (error: unknown) {
      // Log and continue to the next term. Swallowing this silently made a
      // failing fallback indistinguishable from an area with no businesses.
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      const reason = status
        ? `HTTP ${status}`
        : error instanceof Error
          ? error.message
          : String(error);
      console.warn(`[OSM Nominatim] Term "${term}" failed: ${reason}`);
      notes?.push(`"${term}": ${reason}`);
    }
    if (businesses.length >= limit) break;
  }

  if (businesses.length === 0 && notes && notes.length === 0) {
    notes.push(`no matches for [${queryTerms.slice(0, 3).join(', ')}] inside the search area`);
  }

  return { businesses, center: { lat, lng }, radiusMeters, categories };
};

export const discoverBusinessesByLocation = async (params: {
  location: string;
  radiusMeters?: number;
  categories?: string[];
  limit?: number;
  nameQuery?: string;
}): Promise<NearbyBusinessSearchResult & { geocodedLocation: GeocodeResult }> => {
  const geocodedLocation = await geocodeLocation(params.location);
  const result = await searchNearbyBusinesses({
    lat: geocodedLocation.lat,
    lng: geocodedLocation.lng,
    radiusMeters: params.radiusMeters,
    categories: params.categories,
    limit: params.limit,
    nameQuery: params.nameQuery,
  });

  return { ...result, geocodedLocation };
};
