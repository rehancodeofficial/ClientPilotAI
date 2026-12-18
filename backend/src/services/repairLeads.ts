/**
 * Fixes leads saved under older rules. Runs in the background at startup and
 * changes a row only where it is wrong, so running it again changes nothing.
 *
 *   • Category: every business once got the search's first category (a
 *     bookshop saved as a restaurant), and backup-search results stored the
 *     OSM key ("amenity") instead of its value ("fast_food"). Recomputed
 *     from the lead's own OSM tags; left alone when the tags say nothing.
 *   • City and address: "Karachi Division", Urdu-script city names and
 *     repeated parts ("…, Karachi Division, Karachi Division").
 *
 * Set LEAD_REPAIR=off to skip it.
 */
import { supabaseAdmin } from '../lib/supabase';
import { categoryFromTags, cleanPlace, isLatin } from './leadData';

const PAGE = 500;

interface Row {
  id: string;
  category: string | null;
  city: string | null;
  address: string | null;
  raw_osm_tags: Record<string, unknown> | null;
}

/** The changes one lead needs, or null when it is already right. */
export function repairFor(row: Row): Record<string, string> | null {
  const changes: Record<string, string> = {};
  const tags = row.raw_osm_tags || {};

  const category = categoryFromTags(tags);
  if (category && category !== row.category) changes.category = category;

  const address = cleanPlace(row.address);
  if (row.address && address && address !== row.address) changes.address = address;

  const cityRaw = row.city || '';
  let city = cleanPlace(cityRaw);
  if (city && !isLatin(city)) {
    // Urdu-script city only: take the last English part of the address
    // ("Korangi Road, Karachi" → "Karachi").
    const parts = (address || row.address || '').split(',').map((p) => p.trim()).filter((p) => p && isLatin(p));
    city = parts.length > 1 ? parts[parts.length - 1] : '';
  }
  if (city && city !== cityRaw) changes.city = city;

  return Object.keys(changes).length > 0 ? changes : null;
}

export async function repairLeads(): Promise<void> {
  if ((process.env.LEAD_REPAIR || '').toLowerCase() === 'off') return;
  let scanned = 0;
  let fixed = 0;
  let failed = 0;
  try {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabaseAdmin
        .from('leads')
        .select('id, category, city, address, raw_osm_tags')
        .order('id')
        .range(from, from + PAGE - 1);
      if (error) throw error;
      const rows = (data || []) as Row[];
      for (const row of rows) {
        scanned++;
        const changes = repairFor(row);
        if (!changes) continue;
        const { error: updateError } = await supabaseAdmin.from('leads').update(changes).eq('id', row.id);
        if (updateError) failed++;
        else fixed++;
      }
      if (rows.length < PAGE) break;
    }
    console.log(`[LeadRepair] Checked ${scanned} leads, fixed ${fixed}${failed ? `, ${failed} failed` : ''}.`);
  } catch (err) {
    console.warn('[LeadRepair] Stopped:', err instanceof Error ? err.message : err);
  }
}
