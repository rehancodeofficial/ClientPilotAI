/**
 * Google Places API (New): the business's own Google listing — website,
 * phone, opening hours, rating and review count — for when OpenStreetMap
 * lacks them.
 *
 * Cost is kept at zero:
 *   • Text Search with only `places.id` in the field mask is the free
 *     "Essentials (IDs Only)" SKU, with no monthly cap.
 *   • Place Details with website and phone is an Enterprise SKU: 1,000 free
 *     calls a month, then billed. Every call is counted (one per business per
 *     calendar month, recorded on the lead) and stops at GOOGLE_PLACES_MONTHLY_LIMIT,
 *     950 by default, so the free allowance is never passed.
 *
 * Runs only when the user presses Analyse, never during bulk discovery.
 * Disabled unless GOOGLE_PLACES_API_KEY is set.
 */
import axios from 'axios';
import { supabaseAdmin } from '../lib/supabase';
import { GOOGLE_PLACE_ID_KEY } from './googleDiscovery';

const API_KEY = process.env.GOOGLE_PLACES_API_KEY || '';
const MONTHLY_LIMIT = Number(process.env.GOOGLE_PLACES_MONTHLY_LIMIT || 950);
const SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
const DETAILS_URL = 'https://places.googleapis.com/v1/places/';

/** Fields asked for in Place Details. Nothing beyond these: the SKU is billed by the costliest field. */
const DETAIL_FIELDS = [
  'id',
  'displayName',
  'location',
  'googleMapsUri',
  'websiteUri',
  'nationalPhoneNumber',
  'internationalPhoneNumber',
  'regularOpeningHours.weekdayDescriptions',
  'rating',
  'userRatingCount',
  'businessStatus',
].join(',');

/** Key on the lead's raw_osm_tags marking the month it was looked up ("2026-12"). */
export const GOOGLE_MONTH_KEY = 'clientpilot:google_month';
export const GOOGLE_DATA_KEY = 'clientpilot:google';

export interface GooglePlaceData {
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
  /** Metres between Google's pin and ours. */
  distanceMeters: number;
  checkedAt: string;
}

/** `billed` is true when Place Details was called, which counts against the free allowance. */
export type GoogleLookup =
  | { status: 'found'; data: GooglePlaceData; billed: true }
  | { status: 'not_found' | 'disabled' | 'limit_reached' | 'cached' | 'error'; reason?: string; billed: boolean };

export const googlePlacesEnabled = () => API_KEY.length > 0;

const currentMonth = () => new Date().toISOString().slice(0, 7);

/** Place Details calls made this month, counted from the leads they were made for. */
async function detailsCallsThisMonth(): Promise<number> {
  const { count, error } = await supabaseAdmin
    .from('leads')
    .select('id', { count: 'exact', head: true })
    .contains('raw_osm_tags', { [GOOGLE_MONTH_KEY]: currentMonth() });
  if (error) throw new Error(`could not count this month's Google lookups: ${error.message}`);
  return count ?? 0;
}

function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const letters = (s: string) =>
  s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => w.length > 2);

/** True when the two names share a real word ("Kababjees" ~ "Kababjees Gulshan"). */
function namesMatch(a: string, b: string): boolean {
  const wa = new Set(letters(a));
  return letters(b).some((w) => wa.has(w));
}

/**
 * Looks one business up on Google. Returns `cached` when it was already
 * looked up within the last 30 days (the stored data is used instead).
 */
export async function lookupGooglePlace(input: {
  name: string;
  address?: string | null;
  city?: string | null;
  lat?: number | null;
  lng?: number | null;
  tags?: Record<string, unknown> | null;
}): Promise<GoogleLookup> {
  if (!googlePlacesEnabled()) return { status: 'disabled', billed: false };

  const previous = input.tags?.[GOOGLE_DATA_KEY] as { checkedAt?: string } | undefined;
  if (previous?.checkedAt && Date.now() - Date.parse(previous.checkedAt) < 30 * 24 * 3600 * 1000) {
    return { status: 'cached', billed: false };
  }

  if ((await detailsCallsThisMonth()) >= MONTHLY_LIMIT) {
    return { status: 'limit_reached', reason: `the free monthly allowance (${MONTHLY_LIMIT}) is used up`, billed: false };
  }

  const haveCoords = typeof input.lat === 'number' && typeof input.lng === 'number';
  try {
    // 1. Free: find the place id, unless Find already got it from Google.
    const knownPlaceId = typeof input.tags?.[GOOGLE_PLACE_ID_KEY] === 'string' ? (input.tags[GOOGLE_PLACE_ID_KEY] as string) : '';
    const search = knownPlaceId ? null : await axios.post<{ places?: Array<{ id: string }> }>(
      SEARCH_URL,
      {
        textQuery: [input.name, input.address, input.city].filter(Boolean).join(', '),
        languageCode: 'en',
        maxResultCount: 1,
        ...(haveCoords
          ? { locationBias: { circle: { center: { latitude: input.lat, longitude: input.lng }, radius: 500 } } }
          : {}),
      },
      {
        headers: { 'X-Goog-Api-Key': API_KEY, 'X-Goog-FieldMask': 'places.id' },
        timeout: 10_000,
      }
    );
    const placeId = knownPlaceId || search?.data.places?.[0]?.id;
    if (!placeId) return { status: 'not_found', reason: 'no Google listing found', billed: false };

    // 2. Counted: the details.
    const details = await axios.get<{
      id: string;
      displayName?: { text?: string };
      location?: { latitude: number; longitude: number };
      googleMapsUri?: string;
      websiteUri?: string;
      nationalPhoneNumber?: string;
      internationalPhoneNumber?: string;
      regularOpeningHours?: { weekdayDescriptions?: string[] };
      rating?: number;
      userRatingCount?: number;
      businessStatus?: string;
    }>(`${DETAILS_URL}${encodeURIComponent(placeId)}`, {
      params: { languageCode: 'en' },
      headers: { 'X-Goog-Api-Key': API_KEY, 'X-Goog-FieldMask': DETAIL_FIELDS },
      timeout: 10_000,
    });

    const d = details.data;
    const name = d.displayName?.text || '';
    const distanceMeters =
      haveCoords && d.location
        ? Math.round(metresBetween({ lat: input.lat!, lng: input.lng! }, { lat: d.location.latitude, lng: d.location.longitude }))
        : 0;

    // A different business, or the same chain's branch across town, is not this one.
    if (!namesMatch(input.name, name) || distanceMeters > 1500) {
      return { status: 'not_found', reason: `closest Google match was "${name}" ${distanceMeters} m away`, billed: true };
    }

    return {
      status: 'found',
      billed: true,
      data: {
        placeId: d.id,
        name,
        mapsUrl: d.googleMapsUri,
        website: d.websiteUri,
        phone: d.nationalPhoneNumber,
        internationalPhone: d.internationalPhoneNumber,
        hours: d.regularOpeningHours?.weekdayDescriptions,
        rating: d.rating,
        reviewCount: d.userRatingCount,
        businessStatus: d.businessStatus,
        distanceMeters,
        checkedAt: new Date().toISOString(),
      },
    };
  } catch (err) {
    const status = axios.isAxiosError(err) ? err.response?.status : undefined;
    const message = axios.isAxiosError(err)
      ? (err.response?.data as { error?: { message?: string } })?.error?.message || err.message
      : String(err);
    // A failed Details call may still be billed; count it to stay on the safe side.
    const billed = axios.isAxiosError(err) && String(err.config?.url || '').startsWith(DETAILS_URL);
    return { status: 'error', reason: status ? `HTTP ${status}: ${message}` : message, billed };
  }
}

/** The month marker to store on the lead whenever Place Details was called (found or not). */
export const googleMonthTag = () => ({ [GOOGLE_MONTH_KEY]: currentMonth() });
