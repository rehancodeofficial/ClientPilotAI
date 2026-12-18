/**
 * Shared rules for a lead's category and place names, used when a business is
 * saved from a search and by the one-off repair of rows saved under older rules.
 */

/** OSM tag values (shop=, amenity=, …) that map onto the app's own categories. */
export const OSM_TO_APP_CATEGORY: Record<string, string> = {
  restaurant: 'restaurant', fast_food: 'restaurant', food_court: 'restaurant', bbq: 'restaurant',
  cafe: 'cafe', ice_cream: 'cafe', coffee: 'cafe', tea: 'cafe',
  bakery: 'bakery', confectionery: 'bakery', pastry: 'bakery',
  hairdresser: 'salon', beauty: 'salon', cosmetics: 'salon', massage: 'salon', spa: 'salon', tattoo: 'salon',
  clinic: 'clinic', doctors: 'clinic', dentist: 'clinic', hospital: 'clinic', laboratory: 'clinic',
  physiotherapist: 'clinic', optometrist: 'clinic', veterinary: 'clinic', optician: 'clinic',
  pharmacy: 'pharmacy', chemist: 'pharmacy', medical_supply: 'pharmacy',
  car_repair: 'auto_service', car: 'auto_service', car_parts: 'auto_service', tyres: 'auto_service',
  car_wash: 'auto_service', motorcycle: 'auto_service', fuel: 'auto_service',
  fitness_centre: 'gym', sports_centre: 'gym', gym: 'gym', yoga: 'gym',
  estate_agent: 'real_estate',
  tailor: 'tailor', fabric: 'tailor', clothes: 'tailor', boutique: 'tailor', fashion: 'tailor',
  jewelry: 'jewellery', jewellery: 'jewellery', watches: 'jewellery',
  electronics: 'electronics', mobile_phone: 'electronics', computer: 'electronics', appliance: 'electronics',
  catering: 'catering', events_venue: 'catering', caterer: 'catering', wedding_hall: 'catering',
};

/** OSM keys whose value says what a place is, in order of preference. */
export const BUSINESS_TAG_KEYS = ['shop', 'amenity', 'office', 'leisure', 'healthcare', 'craft', 'tourism'];

/**
 * The business's own category, read from its OSM tags. A bookshop found while
 * searching "all types" is a bookshop, not a restaurant: the search's
 * category is used only when OSM says nothing and the search asked for one.
 */
export const inferLeadCategory = (requestedCategories: string[], osmCategory: string, osmType: string) => {
  const tag = (osmCategory || '').toLowerCase();
  if (OSM_TO_APP_CATEGORY[tag]) return OSM_TO_APP_CATEGORY[tag];
  if (tag && tag !== 'business' && tag !== 'yes' && !BUSINESS_TAG_KEYS.includes(tag)) return tag; // books, bank…
  if (requestedCategories.length === 1) return requestedCategories[0];
  return osmType === 'shop' ? 'retail' : 'business';
};

/** The category from a lead's stored OSM tags, or null when the tags say nothing. */
export const categoryFromTags = (tags: Record<string, unknown>): string | null => {
  for (const key of BUSINESS_TAG_KEYS) {
    const value = tags[key];
    if (typeof value === 'string' && value.trim() && value !== 'yes') {
      return inferLeadCategory([], value.trim(), key);
    }
  }
  return null;
};

/** True when a name is written in Latin script (so it reads in English). */
export const isLatin = (value: string) => !/[^\u0000-ɏḀ-ỿ\s\d.,'’()&\-–/#]/.test(value);

/**
 * A place string as people write it: "Karachi Division" → "Karachi", parts in
 * another script dropped when an English part exists, and repeats removed
 * ("Korangi Road, Karachi, Karachi" → "Korangi Road, Karachi").
 */
export const cleanPlace = (value: string | null | undefined): string => {
  if (!value) return '';
  const parts = value
    .split(',')
    .map((part) => part.trim().replace(/\s+Division$/i, '').replace(/\s+District$/i, ''))
    .filter(Boolean);
  const latin = parts.filter(isLatin);
  const kept = latin.length > 0 ? latin : parts;
  const seen = new Set<string>();
  return kept
    .filter((part) => {
      const key = part.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join(', ');
};
