import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';
import { inferLeadCategory, isLatin, cleanPlace } from '../services/leadData';
import { lookupGooglePlace, googleMonthTag, GOOGLE_DATA_KEY } from '../services/googlePlaces';
import { geocodeLocation, searchNearbyBusinesses, reverseGeocodeCountry, OSMGeocodingError, OSMOverpassError, type GeocodeResult, type NearbyBusinessSearchResult } from '../services/osm';
import { searchGoogleBusinesses, mergeBusinesses, googleDiscoveryEnabled, GOOGLE_ID_PREFIX } from '../services/googleDiscovery';
import { enqueueAudits, countryCodeFor } from '../services/auditQueue';
import { scoreLead, generateOutreach, generateProposal } from '../services/openai';
import { getResolvedModel } from '../lib/aiConfig';
import { enrichLeadContact } from '../services/enrichment';
import { updateLead } from '../services/leadUpdate';
import { normalizeUrl, isPlatformHost } from '../services/websiteResolver';
import { isSafePublicUrl } from '../lib/security';
import { performDigitalAudit } from '../services/audit';
import { analyzeBusinessOpportunity } from '../services/opportunity';
import { benchmarkCompetitors } from '../services/competitors';
import { respondWithError, normalizeError } from '../lib/errors';
import { shareRouter } from './reports';
import { followUpsRouter, scheduleFollowUpIfNone } from './followups';
import { projectsRouter } from './projects';
import { replyAddressFor } from '../services/replies';
import { buildSequence, defaultFollowUpBody, loadSequenceSettings, SEQUENCE_KEY, type Sequence } from '../services/sequences';

/** Languages the outreach writer accepts (must match src/lib/outreachLanguage.ts). */
const OUTREACH_LANGUAGES = ['English', 'Roman Urdu', 'Urdu', 'Hindi', 'Arabic', 'Spanish', 'French', 'German', 'Portuguese', 'Turkish', 'Indonesian'];
import { isDoNotContact, unsubscribeUrl } from '../services/doNotContact';
import { evidenceForLead, senderNameFor } from '../services/evidence';
import { resend, sendEmail, getOutreachAddress, getOutreachEmailHtml } from '../services/email';
import { planStatusFor, workspacePlan, AI_WRITING_LOCKED_MESSAGE } from '../services/planUsage';
import { limitsFor, PLAN_LABELS } from '../lib/plans';


const router = Router();

const DiscoverSchema = z.object({
  location: z.string().trim().optional(),
  lat: z.coerce.number().optional(),
  lng: z.coerce.number().optional(),
  categories: z
    .array(z.string().trim().min(1, 'Category must not be empty'))
    .default([]),
  radiusMeters: z.coerce.number().min(100).max(50000).default(5000),
  /** Search by business name instead of by category. */
  name: z.string().trim().max(80).optional(),
});


// Share links for the public audit report: POST/DELETE /api/leads/:id/share.
router.use(shareRouter);
// Follow-up reminders and outcomes: POST /api/leads/:id/follow-up, /:id/outcome.
router.use(followUpsRouter);
// Client projects: /api/leads/:id/projects.
router.use(projectsRouter);

// GET /api/leads
//
// Query options (all optional; with none, every lead comes back in full, as before):
//   ids=<uuid>,<uuid>   only these leads (at most 100), e.g. the ones Find is watching
//   view=summary        leave out the website report (`audit_data`, `evidence`), which is
//                       several KB per lead; the detail panel loads it from GET /:id
//   page=<n>&size=<n>   one page (size 1-500); the total is sent in X-Total-Count
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FULL_LIST_SELECT = `
  *,
  lead_scores (*),
  outreach_messages (*),
  business_audits (*),
  opportunity_analysis (*)
`;
const SUMMARY_LIST_SELECT = `
  *,
  lead_scores (*),
  outreach_messages (*),
  business_audits (id, lead_id, workspace_id, website_exists, https_enabled, mobile_indicator,
    booking_detected, ordering_detected, contact_form_detected, social_presence_detected,
    digital_maturity_level, audit_score, created_at, updated_at),
  opportunity_analysis (*)
`;

router.get('/', async (req, res) => {
  const user = req.user!;

  try {
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('workspace_id')
      .eq('id', user.sub)
      .single();

    if (!profile?.workspace_id) return res.status(403).json({ error: 'No workspace found' });

    let ids: string[] | null = null;
    if (typeof req.query.ids === 'string') {
      ids = [...new Set(req.query.ids.split(',').map((v) => v.trim()).filter((v) => UUID_RE.test(v)))];
      if (ids.length > 100) {
        return res.status(400).json({ error: 'Ask for at most 100 leads by id.', code: 'TOO_MANY_IDS' });
      }
      if (ids.length === 0) return res.json([]);
    }
    const summary = req.query.view === 'summary';
    const paged = req.query.page !== undefined || req.query.size !== undefined;
    const size = Math.min(500, Math.max(1, Number(req.query.size) || 100));
    const page = Math.max(0, Math.floor(Number(req.query.page) || 0));

    const runQuery = (select: string) => {
      let q = supabaseAdmin
        .from('leads')
        .select(select, paged ? { count: 'exact' } : undefined)
        .eq('workspace_id', profile.workspace_id)
        .order('created_at', { ascending: false });
      if (ids) q = q.in('id', ids);
      if (paged) q = q.range(page * size, page * size + size - 1);
      return q;
    };

    let result = await runQuery(summary ? SUMMARY_LIST_SELECT : FULL_LIST_SELECT);
    if (result.error && summary) {
      // The live schema has lagged the migrations before; a missing audit column must not
      // take the whole list down, so fall back to the full shape.
      console.warn(`[GET /api/leads] summary select failed (${result.error.message}); using the full select`);
      result = await runQuery(FULL_LIST_SELECT);
    }
    const { data, error, count } = result;
    if (error) throw error;
    const leads = (data || []) as unknown as Array<{ id: string } & Record<string, unknown>>;

    const latestStageByLeadId = new Map<string, string>();
    if (leads.length > 0) {
      // Scoped by workspace, not by listing every lead id: hundreds of ids in one URL went
      // past the gateway's limit (a 500 on every refresh). An `ids` request is at most 100.
      let stageQuery = supabaseAdmin
        .from('pipeline_stages')
        .select('lead_id, stage, changed_at')
        .eq('workspace_id', profile.workspace_id)
        .order('changed_at', { ascending: false });
      if (ids || paged) stageQuery = stageQuery.in('lead_id', leads.map((l) => l.id));

      const { data: stageHistory, error: stageError } = await stageQuery;
      if (stageError) throw stageError;

      for (const stageRow of stageHistory || []) {
        if (!latestStageByLeadId.has(stageRow.lead_id)) {
          latestStageByLeadId.set(stageRow.lead_id, stageRow.stage);
        }
      }
    }

    if (paged && typeof count === 'number') {
      res.setHeader('X-Total-Count', String(count));
      res.setHeader('Access-Control-Expose-Headers', 'X-Total-Count');
    }
    res.json(leads.map((lead) => ({
      ...lead,
      pipeline_stage: latestStageByLeadId.get(lead.id) || 'discovery',
    })));
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/leads');
  }
});

/**
 * GET /api/leads/:id — one lead with everything the detail drawer renders.
 *
 * The frontend has always called this (`fetchLead` in src/api/businesses.ts) but
 * no such route existed, so the drawer's own fetch silently returned null and it
 * could only ever show what the list had already loaded.
 *
 * Declared before the parameterised POST routes but after `/discover`, so the
 * literal path is not captured by `:id`.
 */
router.get('/:id', async (req, res) => {
  const user = req.user!;
  try {
    const { id } = req.params;

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('workspace_id')
      .eq('id', user.sub)
      .maybeSingle();

    if (!profile?.workspace_id) {
      return res.status(403).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    }

    const { data: lead, error } = await supabaseAdmin
      .from('leads')
      .select(`
        *,
        lead_scores (*),
        outreach_messages (*),
        business_audits (*),
        opportunity_analysis (*),
        competitor_analysis (*)
      `)
      .eq('id', id)
      // Scoped by workspace as well as id: the service-role client bypasses RLS,
      // so without this a caller could read any lead by guessing its UUID.
      .eq('workspace_id', profile.workspace_id)
      .maybeSingle();

    if (error) throw error;
    if (!lead) {
      return res.status(404).json({ error: 'Lead not found', code: 'LEAD_NOT_FOUND' });
    }

    const { data: latestStage } = await supabaseAdmin
      .from('pipeline_stages')
      .select('stage')
      .eq('lead_id', id)
      .eq('workspace_id', profile.workspace_id)
      .order('changed_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    res.json({ ...lead, pipeline_stage: latestStage?.stage || 'discovery' });
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/leads/:id');
  }
});

// POST /api/leads/discover
router.post('/discover', async (req, res) => {
  try {
    const { location, lat, lng, categories, radiusMeters, name } = DiscoverSchema.parse(req.body);
    const nameQuery = name && name.length >= 2 ? name : undefined;
    const user = req.user!;

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('workspace_id')
      .eq('id', user.sub)
      .single();

    if (!profile?.workspace_id) return res.status(403).json({ error: 'No workspace found' });

    // Monthly business allowance of the workspace's plan. Businesses already
    // saved can be found again for free; only new ones count.
    const planStatus = await planStatusFor(profile.workspace_id);
    let remaining = planStatus.businesses.remaining; // null = unlimited

    // Where to search: the map point, or the typed place geocoded.
    let geocodedLocation: GeocodeResult | { lat: number; lng: number; displayName: string };
    if (lat !== undefined && lng !== undefined) {
      geocodedLocation = { lat, lng, displayName: location || `${lat.toFixed(5)}, ${lng.toFixed(5)}` };
    } else if (location) {
      geocodedLocation = await geocodeLocation(location);
    } else {
      return res.status(400).json({ error: 'Either location or coordinates (lat, lng) are required' });
    }
    const searchCategories = nameQuery ? [] : categories;

    // OpenStreetMap and Google side by side. Google fills the gaps OSM has in
    // many cities; if either one fails the other still answers.
    const [osmResult, googleResult] = await Promise.all([
      searchNearbyBusinesses({ lat: geocodedLocation.lat, lng: geocodedLocation.lng, radiusMeters, categories: searchCategories, limit: 100, nameQuery })
        .then((r): { ok: true; r: NearbyBusinessSearchResult } => ({ ok: true, r }))
        .catch((err: unknown): { ok: false; err: unknown } => ({ ok: false, err })),
      searchGoogleBusinesses({ lat: geocodedLocation.lat, lng: geocodedLocation.lng, radiusMeters, categories: searchCategories, nameQuery }),
    ]);
    if (!osmResult.ok && googleResult.businesses.length === 0) throw osmResult.err;
    if (googleResult.note && googleResult.note !== 'cached' && googleResult.note !== 'disabled') {
      console.warn(`[Leads Discover] Google: ${googleResult.note}`);
    }
    const osmBusinesses = osmResult.ok ? osmResult.r.businesses : [];
    const discovery = {
      businesses: mergeBusinesses(osmBusinesses, googleResult.businesses, 400),
      center: { lat: geocodedLocation.lat, lng: geocodedLocation.lng },
      radiusMeters: osmResult.ok ? osmResult.r.radiusMeters : radiusMeters,
      categories: osmResult.ok ? osmResult.r.categories : searchCategories,
      geocodedLocation,
    };
    const sources = {
      openStreetMap: osmBusinesses.length,
      google: discovery.businesses.filter((b) => b.osmId.startsWith(GOOGLE_ID_PREFIX)).length,
      googleEnabled: googleDiscoveryEnabled(),
    };

    if (discovery.businesses.length === 0) {
      return res.json({
        leads: [],
        count: 0,
        message: 'No businesses found for this location and filter.',
        geocodedLocation: discovery.geocodedLocation,
        radiusMeters: discovery.radiusMeters,
        categories: discovery.categories,
      });
    }

    /**
     * The country the search ran in, resolved once for the whole radius.
     *
     * A geocoded search gets it for free from Nominatim; a map-click search
     * has only coordinates, so it is looked up. Either way it is cheap next to
     * the business query, and without it the website resolver cannot tell a
     * `.co.uk` business from a `.com.pk` one.
     */
    const searchCountryCode =
      ('countryCode' in discovery.geocodedLocation
        ? (discovery.geocodedLocation as { countryCode?: string }).countryCode
        : undefined) || (await reverseGeocodeCountry(discovery.center.lat, discovery.center.lng));

    /**
     * Leads already stored for the places this search returned.
     *
     * Needed because discovery upserts, and the background pipeline writes
     * back to the same rows: a resolved website, a scraped email, the social
     * links kept beside the OSM tags. Without reading the existing row first,
     * searching the same area twice overwrote all of that with the bare OSM
     * payload — the second search silently undid the enrichment of the first.
     */
    const discoveredOsmIds = discovery.businesses.map((business) => business.osmId);
    const existingByOsmId = new Map<string, Record<string, unknown>>();

    for (let offset = 0; offset < discoveredOsmIds.length; offset += 100) {
      const { data: existingRows } = await supabaseAdmin
        .from('leads')
        .select('osm_id, phone, contact_phone, contact_email, contact_source, contact_confidence, website_url, website, has_website, raw_osm_tags, last_enrichment_run_at')
        .eq('workspace_id', profile.workspace_id)
        .in('osm_id', discoveredOsmIds.slice(offset, offset + 100));

      for (const row of existingRows || []) {
        if (typeof row.osm_id === 'string') existingByOsmId.set(row.osm_id, row);
      }
    }

    const newLeads = [];
    let skippedForLimit = 0;
    for (const business of discovery.businesses) {
      const existing = existingByOsmId.get(business.osmId);
      if (!existing && remaining !== null) {
        if (remaining <= 0) {
          skippedForLimit++;
          continue;
        }
        remaining--;
      }
      const category = inferLeadCategory(nameQuery ? [] : categories, business.category, business.type);
      const address = cleanPlace(
        business.address || [business.area, business.city].filter(Boolean).join(', ') || discovery.geocodedLocation.displayName
      );
      const searchCity =
        discovery.geocodedLocation.displayName.split(',').map((part) => part.trim()).find(isLatin) || '';
      const city = cleanPlace([business.city, business.area, searchCity].find((v) => v && isLatin(v)) || searchCity);

      // OSM wins over a stored value only when it actually has one.
      const websiteUrl =
        business.website || (existing?.website_url as string | null) || (existing?.website as string | null) || null;
      const phone = business.phone || (existing?.phone as string | null) || null;
      const hasWebsite = !!websiteUrl;

      // Keep whatever the pipeline added (socials, website provenance) while
      // refreshing the OSM keys from this search.
      const previousTags = (existing?.raw_osm_tags as Record<string, unknown>) || {};
      const preservedTags = Object.fromEntries(
        Object.entries(previousTags).filter(([key]) => key.startsWith('clientpilot:'))
      );

      // The country of the search, so the background pipeline knows which
      // country TLDs to consider when resolving this business's website.
      // OSM businesses rarely carry addr:country, and the whole radius shares
      // one country anyway.
      const countryCode =
        (typeof business.rawTags['addr:country'] === 'string'
          ? business.rawTags['addr:country']
          : null) || searchCountryCode;

      const leadData: Record<string, unknown> = {
        workspace_id: profile.workspace_id,
        business_name: business.name,
        category,
        address,
        city,
        lat: business.latitude,
        lng: business.longitude,
        phone,
        has_website: hasWebsite,
        website_url: websiteUrl,
        osm_id: business.osmId,
        source: business.osmId.startsWith(GOOGLE_ID_PREFIX) ? 'google' : 'osm',
        raw_osm_tags: {
          ...business.rawTags,
          ...preservedTags,
          ...(countryCode ? { 'clientpilot:country': countryCode.toLowerCase() } : {}),
          osm_type: business.osmType,
          osm_category: business.category,
          osm_business_type: business.type,
          // The Google listing found with it, in the shape Analyse stores, so
          // the business page shows it and Analyse does not pay to fetch it again.
          ...(business.google ? { [GOOGLE_DATA_KEY]: business.google } : {}),
        }
      };
      if (business.google) {
        if (business.google.website && websiteUrl === business.google.website) {
          (leadData.raw_osm_tags as Record<string, unknown>)['clientpilot:website_source'] = 'google';
        }
      }

      // An email tagged in OSM is as good as one scraped later; a value the
      // user entered by hand outranks both.
      if (business.email && existing?.contact_source !== 'manual') {
        leadData.contact_email = business.email;
        leadData.contact_source = 'osm_tag';
        leadData.contact_confidence = 1;
      }

      const { data: inserted, error: upsertError } = await supabaseAdmin
        .from('leads')
        .upsert(leadData, { onConflict: 'workspace_id,osm_id' })
        .select()
        .single();

      if (upsertError) {
        console.warn('[Leads Discover] Supabase upsert warning:', upsertError.message);
        // Fallback: still show lead to the user even if DB upsert had an issue
        newLeads.push({
          id: `osm-${business.osmId}`,
          ...leadData,
          created_at: new Date().toISOString(),
        });
      } else if (inserted) {
        newLeads.push(inserted);
        // Async AI scoring — does not block response
        scoreLeadAsync(inserted.id, business.name, category, address, hasWebsite).catch(console.error);
      }
    }

    // Audit every newly stored lead in the background. Discovery returns at
    // once; the website reports land a few seconds later and populate the
    // Market Intelligence, Zones and Evaluation views.
    const storedLeadIds = newLeads
      .map((lead) => lead.id as string)
      .filter((id) => typeof id === 'string' && !id.startsWith('osm-'));
    if (storedLeadIds.length > 0) {
      enqueueAudits(profile.workspace_id, storedLeadIds);
    }

    const limitMessage =
      skippedForLimit > 0
        ? `Your ${planStatus.name} plan includes ${planStatus.businesses.limit} new businesses a month and this month's are used up, so ${skippedForLimit} new ${skippedForLimit === 1 ? 'business was' : 'businesses were'} not saved. Businesses you already saved still show. The allowance resets on the 1st.`
        : undefined;

    res.json({
      leads: newLeads,
      count: newLeads.length,
      skippedForLimit,
      ...(limitMessage ? { message: limitMessage } : {}),
      auditsQueued: storedLeadIds.length,
      sources,
      geocodedLocation: discovery.geocodedLocation,
      radiusMeters: discovery.radiusMeters,
      categories: discovery.categories,
    });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid discovery request', details: err.issues });
    }
    if (err instanceof OSMGeocodingError || err instanceof OSMOverpassError) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    respondWithError(res, err, 'POST /api/leads/discover');
  }
});

// Helper for async scoring (fire-and-forget, does not block discovery response)
async function scoreLeadAsync(leadId: string, name: string, category: string, address: string, hasWebsite: boolean) {
  const score = await scoreLead(name, category, address, hasWebsite);
  if (score) {
    await supabaseAdmin.from('lead_scores').upsert({
      lead_id: leadId,
      overall_score: score.overall_score,
      digital_presence_gap: score.digital_presence_gap,
      category_fit: score.category_fit,
      review_activity: score.review_activity,
      market_density: score.market_density,
      competitor_presence: score.competitor_presence,
      ai_reasoning: score.ai_reasoning,
      model_used: getResolvedModel()
    }, { onConflict: 'lead_id' });
  }
}

// POST /api/leads/:id/score
router.post('/:id/score', async (req, res) => {
  try {
    const { id } = req.params;
    const user = req.user!;

    const { data: profile } = await supabaseAdmin.from('profiles').select('workspace_id').eq('id', user.sub).single();
    if (!profile?.workspace_id) return res.status(403).json({ error: 'No workspace found' });
    if (!limitsFor(await workspacePlan(profile.workspace_id)).aiWriting) {
      return res.status(403).json({ error: AI_WRITING_LOCKED_MESSAGE, code: 'PLAN_AI_WRITING' });
    }

    // Scoped to the caller's workspace: a lead id alone must never reach another tenant's data.
    const { data: lead } = await supabaseAdmin
      .from('leads')
      .select('*')
      .eq('id', id)
      .eq('workspace_id', profile.workspace_id)
      .maybeSingle();
    if (!lead) return res.status(404).json({ error: 'Lead not found in your workspace' });

    const score = await scoreLead(lead.business_name, lead.category, lead.address || '', lead.has_website);
    if (!score) return res.status(500).json({ error: 'Scoring failed — check server logs for [AI:ScoreLead] errors' });

    const { data: updated } = await supabaseAdmin.from('lead_scores').upsert({
      lead_id: id,
      ...score,
      model_used: getResolvedModel()
    }, { onConflict: 'lead_id' }).select().single();

    res.json(updated);
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/leads/:id/score');
  }
});

// POST /api/leads/:id/outreach
router.post('/:id/outreach', async (req, res) => {
  const { id } = req.params;
  const user = req.user!;

  console.log(`[Outreach:${id}] ── Request received (user=${user.sub}) ──`);

  try {
    // ── Step 1: Resolve workspace ──────────────────────────────────────
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('workspace_id')
      .eq('id', user.sub)
      .single();

    if (!profile?.workspace_id) {
      console.warn(`[Outreach:${id}] No workspace found for user ${user.sub}`);
      return res.status(403).json({ success: false, error: 'No workspace found' });
    }

    if (!limitsFor(await workspacePlan(profile.workspace_id)).aiWriting) {
      return res.status(403).json({ success: false, error: AI_WRITING_LOCKED_MESSAGE, code: 'PLAN_AI_WRITING' });
    }

    // ── Step 2: Fetch lead (scoped to workspace) ───────────────────────
    const { data: lead, error: leadErr } = await supabaseAdmin
      .from('leads')
      .select('*, lead_scores(*)')
      .eq('id', id)
      .eq('workspace_id', profile.workspace_id)
      .single();

    if (leadErr || !lead) {
      console.warn(`[Outreach:${id}] Lead not found. DB error: ${leadErr?.message ?? 'not in workspace'}`);
      return res.status(404).json({ success: false, error: 'Lead not found in your workspace' });
    }

    console.log(`[Outreach:${id}] Lead loaded: "${lead.business_name}" | Category: ${lead.category}`);

    // ── Step 3: Build AI reasoning context ────────────────────────────
    const reasoning =
      (lead.lead_scores as { ai_reasoning?: string }[])?.[0]?.ai_reasoning ||
      'This business lacks a modern digital presence and would benefit from our services.';

    console.log(`[Outreach:${id}] AI reasoning snippet: "${reasoning.slice(0, 100)}"`);
    console.log(`[Outreach:${id}] → Sending outreach prompt to the AI provider...`);

    // ── Step 4: Call the AI provider ───────────────────────────────────
    const evidence = await evidenceForLead(lead);
    const instructions = typeof req.body?.instructions === 'string' ? req.body.instructions.slice(0, 500) : undefined;
    // Items the user ticked under "What to pitch": the email offers only these.
    const pitch = Array.isArray(req.body?.pitch)
      ? (req.body.pitch as unknown[]).slice(0, 8).flatMap((p) => {
          const o = p as { service?: unknown; problem?: unknown };
          if (typeof o?.service !== 'string' || !o.service.trim()) return [];
          return [{ service: o.service.trim().slice(0, 120), problem: typeof o.problem === 'string' ? o.problem.trim().slice(0, 300) || undefined : undefined }];
        })
      : undefined;
    const outreach = await generateOutreach(lead.business_name, evidence, {
      senderName: await senderNameFor(user.sub),
      instructions,
      pitch,
      language: OUTREACH_LANGUAGES.includes(req.body?.language) ? req.body.language : undefined,
    });

    if ('error' in outreach) {
      console.error(`[Outreach:${id}] ❌ ${outreach.error}`);
      // 503: the AI service is busy or unreachable, so trying again later can work.
      return res.status(503).json({
        success: false,
        error: `Could not write the email right now. ${outreach.error}`,
        code: 'AI_UNAVAILABLE',
      });
    }

    console.log(`[Outreach:${id}] ✅ Provider returned outreach. Subject: "${outreach.subject}"`);

    const now = new Date().toISOString();

    // ── Step 5: Persist to outreach_messages (delete + insert) ────────
    // Note: outreach_messages has no UNIQUE(lead_id) constraint in the initial
    // schema (migration 00007 adds it). Use delete+insert to avoid duplicates
    // regardless of whether the migration has been applied yet.
    await supabaseAdmin.from('outreach_messages').delete().eq('lead_id', id);

    const { data: savedMsg, error: msgErr } = await supabaseAdmin
      .from('outreach_messages')
      .insert({
        lead_id: id,
        subject: outreach.subject,
        content: outreach.body,
        status: 'draft',
        generated_by_ai: true,
        updated_at: now,
      })
      .select()
      .single();

    if (msgErr) {
      console.warn(`[Outreach:${id}] ⚠️  outreach_messages insert failed: ${msgErr.message}`);
    } else {
      console.log(`[Outreach:${id}] ✅ outreach_messages saved to Supabase (id=${savedMsg?.id})`);
    }

    // ── Step 6: Mirror subject/body into leads table ───────────────────
    const { error: leadsUpdateErr } = await supabaseAdmin
      .from('leads')
      .update({
        outreach_subject: outreach.subject,
        outreach_body: outreach.body,
        outreach_status: 'draft',
        outreach_generated_at: now,
        last_ai_model: getResolvedModel(),
        updated_at: now,
      })
      .eq('id', id)
      .eq('workspace_id', profile.workspace_id);

    if (leadsUpdateErr) {
      console.warn(`[Outreach:${id}] ⚠️  leads table update failed: ${leadsUpdateErr.message}`);
    } else {
      console.log(`[Outreach:${id}] ✅ leads table updated with outreach fields`);
    }

    // ── Step 7: Return structured response ────────────────────────────
    console.log(`[Outreach:${id}] ── Complete. Sending success response. ──`);

    return res.json({
      success: true,
      leadId: id,
      outreachSubject: outreach.subject,
      outreachBody: outreach.body,
      followUp: outreach.follow_up,
      whatsappBody: outreach.whatsapp_body,
      model: getResolvedModel(),
      // Also return the raw DB row if the frontend needs it
      message: savedMsg ?? null,
    });
  } catch (err: unknown) {
    const { status, message, code } = normalizeError(err);
    console.error(`[Outreach:${id}] ❌ Unhandled exception:`, err);
    return res.status(status).json({ success: false, error: message, ...(code ? { code } : {}) });
  }
});

// PATCH /api/leads/:id/stage
/**
 * POST /api/leads/:id/save — { saved: boolean }
 *
 * Discovery stores every business it finds (the website and contact checks
 * need a row to write to), but only the ones the user saves belong on the
 * Saved list. The flag sits beside the pipeline's other `clientpilot:` keys
 * in raw_osm_tags, which discovery keeps when the same area is searched again.
 */
/**
 * POST /api/leads/:id/website — the user sets the business's website by hand,
 * for a site no automatic source knew about. It is kept over any found one;
 * the next Analyse audits it.
 */
router.post('/:id/website', async (req, res) => {
  try {
    const { id } = req.params;
    const raw = typeof req.body?.url === 'string' ? req.body.url.trim().slice(0, 300) : '';
    const url = raw ? normalizeUrl(raw) : '';
    if (!url || !isSafePublicUrl(url)) {
      return res.status(400).json({ error: 'Enter a public website address, e.g. example.com' });
    }
    if (isPlatformHost(url)) {
      return res.status(400).json({
        error: 'That is a social media or delivery page, not the business\'s own website.',
      });
    }

    const { data: profile } = await supabaseAdmin.from('profiles').select('workspace_id').eq('id', req.user!.sub).single();
    if (!profile?.workspace_id) return res.status(403).json({ error: 'No workspace found' });

    const { data: lead, error: readError } = await supabaseAdmin
      .from('leads')
      .select('id, raw_osm_tags')
      .eq('id', id)
      .eq('workspace_id', profile.workspace_id)
      .maybeSingle();
    if (readError) throw readError;
    if (!lead) return res.status(404).json({ error: 'Business not found' });

    const tags = { ...((lead.raw_osm_tags as Record<string, unknown>) || {}) };
    tags['clientpilot:website_source'] = 'manual';
    delete tags['clientpilot:website_reachable'];

    const { error } = await supabaseAdmin
      .from('leads')
      .update({ website_url: url, website: url, has_website: true, raw_osm_tags: tags })
      .eq('id', id)
      .eq('workspace_id', profile.workspace_id);
    if (error) throw error;

    res.json({ id, websiteUrl: url });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/leads/:id/website');
  }
});

router.post('/:id/save', async (req, res) => {
  try {
    const { id } = req.params;
    const saved = req.body?.saved !== false;
    const user = req.user!;

    const { data: profile } = await supabaseAdmin.from('profiles').select('workspace_id').eq('id', user.sub).single();
    if (!profile?.workspace_id) return res.status(403).json({ error: 'No workspace found' });

    const { data: lead, error: readError } = await supabaseAdmin
      .from('leads')
      .select('id, raw_osm_tags')
      .eq('id', id)
      .eq('workspace_id', profile.workspace_id)
      .maybeSingle();
    if (readError) throw readError;
    if (!lead) return res.status(404).json({ error: 'Business not found' });

    const tags = { ...((lead.raw_osm_tags as Record<string, unknown>) || {}) };
    if (saved) tags['clientpilot:saved_at'] = new Date().toISOString();
    else delete tags['clientpilot:saved_at'];

    const { error } = await supabaseAdmin
      .from('leads')
      .update({ raw_osm_tags: tags })
      .eq('id', id)
      .eq('workspace_id', profile.workspace_id);
    if (error) throw error;

    res.json({ id, savedAt: saved ? tags['clientpilot:saved_at'] : null });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/leads/:id/save');
  }
});

router.patch('/:id/stage', async (req, res) => {
  try {
    const { id } = req.params;
    const user = req.user!;
    const parsedStage = z.enum(['discovery', 'qualified', 'contacted', 'client']).safeParse(req.body?.stage);
    if (!parsedStage.success) {
      return res.status(400).json({ error: 'Stage must be discovery, qualified, contacted or client.', code: 'VALIDATION_FAILED' });
    }
    const stage = parsedStage.data;

    const { data: profile } = await supabaseAdmin.from('profiles').select('workspace_id').eq('id', user.sub).single();
    if (!profile?.workspace_id) {
      return res.status(403).json({ error: 'No workspace found' });
    }

    const { data: owned } = await supabaseAdmin
      .from('leads')
      .select('id')
      .eq('id', id)
      .eq('workspace_id', profile.workspace_id)
      .maybeSingle();
    if (!owned) return res.status(404).json({ error: 'Lead not found in your workspace' });

    const { data: history, error } = await supabaseAdmin.from('pipeline_stages').insert({
      lead_id: id,
      workspace_id: profile.workspace_id,
      stage,
      changed_by: user.sub
    }).select().single();

    if (error) throw error;
    res.json(history);
  } catch (err: unknown) {
    respondWithError(res, err, 'PATCH /api/leads/:id/stage');
  }
});

// POST /api/leads/:id/prepare — enrich contact info and auto-generate outreach + proposal
// Skips generation if both outreach and proposal already exist (unless force=true is passed)
router.post('/:id/prepare', async (req, res) => {
  const user = req.user!;
  try {
    const { id } = req.params;
    const force: boolean = req.body?.force === true;

    console.log(`[Prepare:${id}] ── Request received (force=${force}, user=${user.sub}) ──`);

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('workspace_id')
      .eq('id', user.sub)
      .single();

    if (!profile?.workspace_id) {
      return res.status(403).json({ error: 'No workspace found' });
    }

    // Fetch full lead with score
    const { data: lead, error: leadErr } = await supabaseAdmin
      .from('leads')
      .select('*, lead_scores(*)')
      .eq('id', id)
      .eq('workspace_id', profile.workspace_id)
      .single();

    if (leadErr || !lead) {
      console.warn(`[Prepare:${id}] Lead not found. DB error: ${leadErr?.message}`);
      return res.status(404).json({ error: 'Lead not found in your workspace' });
    }

    console.log(`[Prepare:${id}] Lead loaded: "${lead.business_name}" | Category: ${lead.category} | Has website: ${lead.has_website}`);

    const now = new Date().toISOString();
    const updates: Record<string, unknown> = {};
    let lastError: string | null = null;

    // ── Step 0: Google listing (website, phone, hours, rating) ────────────
    // Free-tier only: see services/googlePlaces.ts. The lead object is updated
    // in memory too, so the audit and the later writes use what Google found.
    try {
      const tags = (lead.raw_osm_tags as Record<string, unknown>) || {};
      const google = await lookupGooglePlace({
        name: lead.business_name,
        address: lead.address,
        city: lead.city,
        lat: lead.lat,
        lng: lead.lng,
        tags,
      });
      if (google.billed) {
        const googleTags: Record<string, unknown> = {
          ...tags,
          ...googleMonthTag(),
          [GOOGLE_DATA_KEY]:
            google.status === 'found'
              ? google.data
              : { checkedAt: new Date().toISOString(), notFound: true, reason: google.reason },
        };
        const googleUpdates: Record<string, unknown> = { raw_osm_tags: googleTags };
        if (google.status === 'found') {
          const g = google.data;
          if (g.website && !lead.website_url) {
            googleUpdates.website_url = g.website;
            googleUpdates.has_website = true;
            googleTags['clientpilot:website_source'] = 'google';
          }
          if (g.phone && !lead.phone) googleUpdates.phone = g.phone;
          // Rating and review count stay in the stored Google listing: leads has no columns for them.
        }
        const { error: gErr } = await supabaseAdmin.from('leads').update(googleUpdates).eq('id', id).eq('workspace_id', profile.workspace_id);
        if (gErr) console.warn(`[Prepare:${id}] Could not store Google data: ${gErr.message}`);
        Object.assign(lead, googleUpdates);
      }
      if (google.status === 'found') {
        console.log(`[Prepare:${id}] ✅ Google listing: website ${google.data.website ?? 'none'}, phone ${google.data.phone ?? 'none'}`);
      } else if (google.status !== 'disabled' && google.status !== 'cached') {
        console.log(`[Prepare:${id}] Google listing ${google.status}: ${google.reason ?? ''}`);
      }
    } catch (gErr) {
      console.warn(`[Prepare:${id}] Google lookup skipped:`, gErr instanceof Error ? gErr.message : gErr);
    }

    // Rating and review count for the audit and scores, from the stored Google
    // listing (in memory only: leads has no columns for them).
    {
      const listing = ((lead.raw_osm_tags as Record<string, unknown>) || {})[GOOGLE_DATA_KEY] as { rating?: number; reviewCount?: number } | undefined;
      if (lead.rating == null && typeof listing?.rating === 'number') lead.rating = listing.rating;
      if (lead.review_count == null && typeof listing?.reviewCount === 'number') lead.review_count = listing.reviewCount;
    }

    // ── Step 0b: Website & contacts — BEFORE the audit ──────────────────
    // The audit, the scores and the outreach all depend on whether the
    // business has a website. Running this after the audit meant a site found
    // here (e.g. kababjeesfriedchicken.com) still got audited as "no website".
    // ── Contact Enrichment ────────────────────────────────────────
    // Also re-run when no website is known yet: earlier checks ran before the
    // name-based website search existed, and a missing site is the single
    // fact that changes the audit and the pitch the most.
    const needsEnrichment = force || !lead.last_enrichment_run_at || !(lead.website_url || lead.website);

    if (needsEnrichment) {
      console.log(`[Prepare:${id}] → Starting contact enrichment (website: ${lead.website_url ?? 'none'})...`);
      try {
        const rawOsmTags = (lead.raw_osm_tags as Record<string, unknown>) || {};
        const enrichment = await enrichLeadContact({
          name: lead.business_name,
          websiteUrl: lead.website_url || lead.website,
          rawOsmTags,
          // From the business's map position when OSM has no country tag, so
          // .com.pk / .com.kw and "…kuwait.com" domains are tried.
          countryCode: await countryCodeFor(lead, rawOsmTags),
          city: lead.city,
          phone: lead.phone || lead.contact_phone,
        });

        const existingSource = lead.contact_source as string | null;
        const manuallyVerified = existingSource === 'manual';
        if (!manuallyVerified) {
          if (enrichment.email) {
            updates.contact_email = enrichment.email;
            updates.contact_source = enrichment.source;
            updates.contact_confidence = enrichment.confidence;
          } else if (!lead.contact_email) {
            updates.contact_email = null;
            updates.contact_source = 'none';
            updates.contact_confidence = 0;
          }
        }
        if (enrichment.phone) {
          if (!lead.contact_phone) updates.contact_phone = enrichment.phone;
          if (!lead.phone) updates.phone = enrichment.phone;
        }
        // Enrichment can discover a website the lead never had, via Wikidata
        // or a verified name-based domain. Both columns and the flag are kept
        // in step so every view agrees on whether this business has a site.
        if (enrichment.website) {
          updates.website = enrichment.website;
          if (!lead.website_url) updates.website_url = enrichment.website;
          updates.has_website = true;
        }
        if (Object.keys(enrichment.socialLinks).length > 0 || enrichment.websiteSource) {
          updates.raw_osm_tags = {
            ...rawOsmTags,
            ...(Object.keys(enrichment.socialLinks).length > 0
              ? { 'clientpilot:social': enrichment.socialLinks }
              : {}),
            // A website the user entered stays labelled as theirs.
            ...(enrichment.websiteSource && rawOsmTags['clientpilot:website_source'] !== 'manual'
              ? { 'clientpilot:website_source': enrichment.websiteSource }
              : {}),
            'clientpilot:website_reachable': enrichment.websiteReachable,
          };
        }
        updates.last_enrichment_run_at = now;
        console.log(
          `[Prepare:${id}] ✅ Enrichment done. Website: ${enrichment.website ?? 'none'}` +
            `${enrichment.websiteSource ? ` (${enrichment.websiteSource})` : ''}` +
            ` | Email: ${enrichment.email ?? 'not found'} | Source: ${enrichment.source}`
        );
        // Later steps read `lead`, so give them what was just found.
        for (const key of ['website', 'website_url', 'has_website', 'phone', 'contact_phone', 'contact_email', 'raw_osm_tags'] as const) {
          if (key in updates) (lead as Record<string, unknown>)[key] = updates[key];
        }
      } catch (enrichErr) {
        lastError = enrichErr instanceof Error ? enrichErr.message : 'Enrichment failed';
        console.error(`[Prepare:${id}] ❌ Enrichment error:`, enrichErr);
      }
    } else {
      console.log(`[Prepare:${id}] Skipping enrichment — already ran at ${lead.last_enrichment_run_at}`);
    }

    // ── Step 1: Run Digital Audit ─────────────────────────────────────────
    console.log(`[Prepare:${id}] → Running Digital Maturity Audit...`);
    let auditResult;
    try {
      auditResult = await performDigitalAudit(
        lead.business_name,
        lead.category,
        lead.website_url || lead.website,
        lead.phone || lead.contact_phone,
        lead.rating,
        lead.review_count,
        lead.raw_osm_tags as Record<string, unknown>,
        { lighthouse: true }
      );

      await supabaseAdmin.from('business_audits').upsert({
        workspace_id: profile.workspace_id,
        lead_id: id,
        website_exists: auditResult.websiteExists,
        https_enabled: auditResult.httpsEnabled,
        mobile_indicator: auditResult.mobileIndicator,
        booking_detected: auditResult.bookingDetected,
        ordering_detected: auditResult.orderingDetected,
        contact_form_detected: auditResult.contactFormDetected,
        social_presence_detected: auditResult.socialPresenceDetected,
        digital_maturity_level: auditResult.digitalMaturityLevel,
        audit_score: auditResult.auditScore,
        audit_data: auditResult.auditData,
        evidence: auditResult.evidence,
        updated_at: now,
      }, { onConflict: 'workspace_id,lead_id' });

      // Log outcome event
      await supabaseAdmin.from('outcome_events').insert({
        workspace_id: profile.workspace_id,
        lead_id: id,
        event_type: 'audited',
        source: 'system_pipeline',
        notes: `Digital audit completed (Maturity: Level ${auditResult.digitalMaturityLevel}, Score: ${auditResult.auditScore}/100)`,
      });
      console.log(`[Prepare:${id}] ✅ Digital Audit completed. Maturity: Level ${auditResult.digitalMaturityLevel}`);
    } catch (auditErr) {
      console.error(`[Prepare:${id}] ❌ Digital Audit error:`, auditErr);
    }

    // ── Step 2: Run Opportunity Analysis ──────────────────────────────────
    let opportunityResult;
    if (auditResult) {
      console.log(`[Prepare:${id}] → Running Opportunity Analysis & Scoring...`);
      try {
        opportunityResult = await analyzeBusinessOpportunity(
          {
            id: lead.id,
            name: lead.business_name,
            category: lead.category,
            address: lead.address || '',
            city: lead.city || 'Karachi',
            phone: lead.phone || lead.contact_phone,
            rating: lead.rating,
            reviewCount: lead.review_count,
            websiteUrl: lead.website_url || lead.website,
          },
          auditResult
        );

        await supabaseAdmin.from('opportunity_analysis').upsert({
          workspace_id: profile.workspace_id,
          lead_id: id,
          opportunity_score: opportunityResult.opportunityScore,
          confidence_score: opportunityResult.confidenceScore,
          digital_gap_score: opportunityResult.dimensions.digitalGap,
          category_fit_score: opportunityResult.dimensions.categoryFit,
          review_activity_score: opportunityResult.dimensions.reviewActivity,
          market_density_score: opportunityResult.dimensions.marketDensity,
          competitor_presence_score: opportunityResult.dimensions.competitorPresence,
          commercial_potential_score: opportunityResult.dimensions.commercialPotential,
          business_need_score: opportunityResult.dimensions.businessNeed,
          current_maturity_level: opportunityResult.currentMaturityLevel,
          target_maturity_level: opportunityResult.targetMaturityLevel,
          maturity_gap: opportunityResult.maturityGap,
          primary_opportunity: opportunityResult.primaryOpportunity,
          secondary_opportunities: opportunityResult.secondaryOpportunities,
          recommended_services: opportunityResult.recommendedServices,
          estimated_complexity: opportunityResult.estimatedScope.complexity,
          estimated_duration: opportunityResult.estimatedScope.duration,
          estimated_project_range: opportunityResult.estimatedScope.preliminaryInvestmentRange,
          reasoning: opportunityResult.reasoning,
          evidence: opportunityResult.evidence,
          recommended_next_action: opportunityResult.recommendedNextAction,
          updated_at: now,
        }, { onConflict: 'workspace_id,lead_id' });

        // Synchronize backward-compatible score
        await supabaseAdmin.from('lead_scores').upsert({
          lead_id: id,
          overall_score: opportunityResult.opportunityScore,
          digital_presence_gap: opportunityResult.dimensions.digitalGap,
          category_fit: opportunityResult.dimensions.categoryFit,
          review_activity: opportunityResult.dimensions.reviewActivity,
          market_density: opportunityResult.dimensions.marketDensity,
          competitor_presence: opportunityResult.dimensions.competitorPresence,
          ai_reasoning: opportunityResult.reasoning.join(' '),
          model_used: getResolvedModel(),
        }, { onConflict: 'lead_id' });

        console.log(`[Prepare:${id}] ✅ Opportunity Analysis completed. Score: ${opportunityResult.opportunityScore}/100 (Confidence: ${opportunityResult.confidenceScore}%)`);
      } catch (oppErr) {
        console.error(`[Prepare:${id}] ❌ Opportunity analysis error:`, oppErr);
      }
    }

    // ── Step 3: Run Competitor Benchmark ──────────────────────────────────
    let competitorResult;
    try {
      const { data: peers } = await supabaseAdmin
        .from('leads')
        .select('*')
        .eq('workspace_id', profile.workspace_id)
        .eq('category', lead.category);

      competitorResult = benchmarkCompetitors(
        {
          id: lead.id,
          name: lead.business_name,
          category: lead.category,
          websiteUrl: lead.website_url || lead.website,
          hasWebsite: lead.has_website,
          digitalMaturity: auditResult?.digitalMaturityLevel,
          bookingDetected: auditResult?.bookingDetected === 'detected',
          rating: lead.rating,
          reviewCount: lead.review_count,
        },
        (peers || []).map((p) => ({
          id: p.id,
          name: p.business_name,
          category: p.category,
          address: p.address,
          websiteUrl: p.website_url || p.website,
          hasWebsite: p.has_website,
          phone: p.phone || p.contact_phone,
          rating: p.rating,
          reviewCount: p.review_count,
        }))
      );

      await supabaseAdmin.from('competitor_analysis').upsert({
        workspace_id: profile.workspace_id,
        lead_id: id,
        competitor_data: competitorResult.competitors,
        competitive_gap: competitorResult.competitiveGaps,
        updated_at: now,
      }, { onConflict: 'workspace_id,lead_id' });
      console.log(`[Prepare:${id}] ✅ Competitor Benchmark completed.`);
    } catch (compErr) {
      console.error(`[Prepare:${id}] ❌ Competitor benchmark error:`, compErr);
    }

    // ── Step B: AI Content Generation ───────────────────────────────────
    const alreadyHasOutreach = !!lead.outreach_subject && !!lead.outreach_body;
    const alreadyHasProposal = !!lead.proposal_content;
    const plan = await workspacePlan(profile.workspace_id);
    const aiWritingAllowed = limitsFor(plan).aiWriting;
    if (!aiWritingAllowed) {
      console.log(`[Prepare:${id}] AI writing skipped: not included in the ${PLAN_LABELS[plan]} plan.`);
    }
    const needsGeneration = aiWritingAllowed && (force || !alreadyHasOutreach || !alreadyHasProposal);

    if (needsGeneration) {
      const aiReasoning = (lead.lead_scores as { ai_reasoning?: string }[])?.[0]?.ai_reasoning
        || 'This business lacks a modern digital presence and would benefit from our services.';

      console.log(`[Prepare:${id}] ── AI Generation ──`);
      console.log(`[Prepare:${id}] Needs outreach: ${force || !alreadyHasOutreach} | Needs proposal: ${force || !alreadyHasProposal}`);
      console.log(`[Prepare:${id}] AI reasoning snippet: "${aiReasoning.slice(0, 100)}"`);

      // ── Outreach generation ──────────────────────────────────────────
      if (force || !alreadyHasOutreach) {
        console.log(`[Prepare:${id}] → Requesting outreach from the AI provider...`);
        try {
          const outreach = await generateOutreach(lead.business_name, await evidenceForLead(lead), {
            senderName: await senderNameFor(user.sub),
          });
          if (!('error' in outreach)) {
            updates.outreach_subject = outreach.subject;
            updates.outreach_body = outreach.body;
            updates.outreach_status = 'draft';
            updates.outreach_generated_at = now;
            updates.last_ai_model = getResolvedModel();
            console.log(`[Prepare:${id}] ✅ Outreach generated. Subject: "${outreach.subject}"`);

            // Mirror into outreach_messages for dashboard compatibility
            const { error: omErr } = await supabaseAdmin.from('outreach_messages').upsert({
              lead_id: id,
              subject: outreach.subject,
              content: outreach.body,
              status: 'draft',
              generated_by_ai: true,
              updated_at: now,
            }, { onConflict: 'lead_id' });

            if (omErr) {
              console.warn(`[Prepare:${id}] ⚠️  outreach_messages DB write failed: ${omErr.message}`);
            } else {
              console.log(`[Prepare:${id}] ✅ outreach_messages saved to Supabase`);
            }
          } else {
            // The audit and contacts are saved; only the email draft is missing.
            const msg = `Everything else was saved, but the email draft could not be written: ${outreach.error} Try "Regenerate" in the Outreach tab in a minute.`;
            lastError = msg;
            console.error(`[Prepare:${id}] ❌ ${msg}`);
          }
        } catch (outreachErr) {
          lastError = outreachErr instanceof Error ? outreachErr.message : 'Outreach generation threw an exception';
          console.error(`[Prepare:${id}] ❌ Outreach exception:`, outreachErr);
        }
      }

      // ── Proposal generation ──────────────────────────────────────────
      if (force || !alreadyHasProposal) {
        console.log(`[Prepare:${id}] → Requesting proposal from the AI provider...`);
        try {
          const proposal = await generateProposal(lead.business_name, await evidenceForLead(lead), {
            senderName: await senderNameFor(user.sub),
          });
          if (proposal) {
            updates.proposal_content = proposal.content;
            updates.proposal_status = 'draft';
            updates.proposal_generated_at = now;
            console.log(`[Prepare:${id}] ✅ Proposal generated. Title: "${proposal.title}"`);

            // Upsert into proposals table for dashboard compatibility
            const { error: propErr } = await supabaseAdmin.from('proposals').upsert({
              lead_id: id,
              workspace_id: profile.workspace_id,
              title: proposal.title,
              content: proposal.content,
              status: 'draft',
              updated_at: now,
            }, { onConflict: 'workspace_id,lead_id' });

            if (propErr) {
              console.warn(`[Prepare:${id}] ⚠️  proposals DB write failed: ${propErr.message}`);
            } else {
              console.log(`[Prepare:${id}] ✅ proposals table saved to Supabase`);
            }
          } else {
            const msg =
              'Proposal generation returned nothing. The AI provider call failed or came back empty — ' +
              'see the [AI:Proposal] log entry for the provider\'s own error.';
            if (!lastError) lastError = msg;
            console.error(`[Prepare:${id}] ❌ ${msg}`);
          }
        } catch (proposalErr) {
          const msg = proposalErr instanceof Error ? proposalErr.message : 'Proposal generation threw an exception';
          if (!lastError) lastError = msg;
          console.error(`[Prepare:${id}] ❌ Proposal exception:`, proposalErr);
        }
      }

      console.log(`[Prepare:${id}] ── AI Generation complete. Final error state: ${lastError ?? 'none'} ──`);
    } else {
      console.log(`[Prepare:${id}] Skipping AI generation — content already exists. Pass force=true to regenerate.`);
    }

    if (lastError) updates.last_error = lastError;

    // ── Step C: Persist all updates ──────────────────────────────────────
    console.log(`[Prepare:${id}] Persisting ${Object.keys(updates).length} field(s) to leads table...`);

    const { data: updatedLead, error: updateErr } = await updateLead(
      id,
      profile.workspace_id,
      { ...updates, updated_at: now },
      '*, lead_scores(*), outreach_messages(*)'
    );

    if (updateErr) {
      console.error(`[Prepare:${id}] ❌ leads DB update failed: ${updateErr.message}`);
      throw updateErr;
    }

    console.log(`[Prepare:${id}] ✅ leads table updated. Sending response.`);

    // Fetch the latest proposal record for the response
    const { data: latestProposal } = await supabaseAdmin
      .from('proposals')
      .select('*')
      .eq('lead_id', id)
      .eq('workspace_id', profile.workspace_id)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    res.json({
      lead: updatedLead,
      proposal: latestProposal || null,
      audit: auditResult || null,
      opportunityAnalysis: opportunityResult || null,
      competitorAnalysis: competitorResult || null,
      error: lastError,
    });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/leads/:id/prepare');
  }
});

// POST /api/leads/:id/send-outreach — send the outreach email for real (Resend),
// then record it and advance the pipeline. Nothing is marked "sent" unless the
// provider accepted the message.
const SendOutreachSchema = z.object({
  subject: z.string().trim().min(1, 'Subject is required').max(200),
  body: z.string().trim().min(20, 'The message is too short to send').max(10000),
  recipient_email: z.string().trim().email('Enter a valid recipient email address'),
  // Automatic follow-ups: omitted = the workspace default; [] = none.
  follow_ups: z.array(z.object({
    afterDays: z.number().int().min(1).max(60),
    body: z.string().trim().min(10, 'A follow-up is too short').max(5000),
  })).max(3).optional(),
});

/** How long after a send the same business cannot be emailed again. */
const RESEND_COOLDOWN_MS = 10 * 60 * 1000;

router.post('/:id/send-outreach', async (req, res) => {
  const user = req.user!;
  try {
    const { id } = req.params;
    const parsed = SendOutreachSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid message', code: 'VALIDATION_FAILED' });
    }
    const { subject, body, recipient_email, follow_ups } = parsed.data;

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('workspace_id, full_name')
      .eq('id', user.sub)
      .single();

    if (!profile?.workspace_id) {
      return res.status(403).json({ error: 'No workspace found' });
    }

    if (user.is_demo) {
      return res.status(403).json({ error: 'The demo account cannot send email.', code: 'DEMO_READ_ONLY' });
    }

    // select('*') rather than named columns: the live schema can lag the
    // migrations, and a missing column must not turn into "lead not found".
    const { data: lead } = await supabaseAdmin
      .from('leads')
      .select('*')
      .eq('id', id)
      .eq('workspace_id', profile.workspace_id)
      .maybeSingle();
    if (!lead) return res.status(404).json({ error: 'Lead not found in your workspace' });

    // A double click or a retried request must not email the business twice.
    const lastSentMs = lead.outreach_sent_at ? Date.parse(lead.outreach_sent_at) : NaN;
    if (lead.outreach_status === 'sent' && Date.now() - lastSentMs < RESEND_COOLDOWN_MS) {
      return res.status(409).json({
        error: 'This email was sent a moment ago. Wait a few minutes before sending to this business again.',
        code: 'ALREADY_SENT',
      });
    }

    // Daily sending limit per workspace, by plan.
    const plan = await workspacePlan(profile.workspace_id);
    const dailyLimit = limitsFor(plan).emailsPerDay;
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count: sentToday, error: countErr } = await supabaseAdmin
      .from('leads')
      .select('id', { count: 'exact', head: true })
      .eq('workspace_id', profile.workspace_id)
      .gte('outreach_sent_at', since);
    if (countErr) {
      // Fail closed: without a count the limit cannot be enforced.
      console.error('[SendOutreach] Could not count recent sends:', countErr.message);
      return res.status(503).json({ error: 'Sending is paused for a moment. Please try again shortly.', code: 'SEND_LIMIT_UNKNOWN' });
    }
    if ((sentToday ?? 0) >= dailyLimit) {
      return res.status(429).json({
        error: `Your ${PLAN_LABELS[plan]} plan sends up to ${dailyLimit} emails a day. Try again tomorrow or upgrade.`,
        code: 'SEND_LIMIT_REACHED',
      });
    }

    const blocked = await isDoNotContact(profile.workspace_id, recipient_email);
    if (blocked) {
      const why = blocked.reason === 'unsubscribed' ? 'asked not to be emailed'
        : blocked.reason === 'bounced' ? 'bounced (the address does not exist)'
          : blocked.reason === 'complained' ? 'reported an earlier email as spam' : 'is on your do-not-contact list';
      return res.status(409).json({
        error: `${recipient_email} ${why}. Nothing was sent. You can manage this list in Settings.`,
        code: 'DO_NOT_CONTACT',
      });
    }

    if (!resend) {
      return res.status(503).json({
        error: 'Email sending is not configured on the server (RESEND_API_KEY). Nothing was sent.',
        code: 'EMAIL_NOT_CONFIGURED',
      });
    }

    const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(user.sub);
    const senderEmail = authUser?.user?.email ?? undefined;
    const senderName = (profile.full_name || authUser?.user?.user_metadata?.full_name || '').toString().replace(/[<>"]/g, '').trim();
    const fromAddress = getOutreachAddress();
    const from = senderName ? `${senderName} <${fromAddress}>` : fromAddress;

    const now = new Date().toISOString();
    const unsubUrl = unsubscribeUrl(profile.workspace_id, recipient_email);
    let providerId: string | undefined;
    try {
      const result = await sendEmail({
        to: recipient_email,
        subject,
        text: unsubUrl ? `${body}\n\n--\nNot interested? Don't email me again: ${unsubUrl}` : body,
        html: getOutreachEmailHtml(body, unsubUrl),
        from,
        // A per-business address when replies are set up, so the answer lands in the app.
        replyTo: (limitsFor(plan).replyInbox ? replyAddressFor(id) : undefined) ?? senderEmail,
        tags: [{ name: 'workspace', value: profile.workspace_id }],
        ...(unsubUrl ? { headers: { 'List-Unsubscribe': `<${unsubUrl}>` } } : {}),
      });
      providerId = result.id ?? undefined;
    } catch (sendErr) {
      await supabaseAdmin
        .from('outreach_messages')
        .update({ status: 'failed', updated_at: now })
        .eq('lead_id', id);
      const reason = sendErr instanceof Error ? sendErr.message : String(sendErr);
      return res.status(502).json({ error: `The email was not sent: ${reason}`, code: 'SEND_FAILED' });
    }

    const { data: updatedLead, error } = await supabaseAdmin
      .from('leads')
      .update({
        outreach_status: 'sent',
        outreach_sent_at: now,
        outreach_subject: subject,
        outreach_body: body,
        updated_at: now,
      })
      .eq('id', id)
      .eq('workspace_id', profile.workspace_id)
      .select()
      .single();
    if (error) throw error;

    const { error: sentMsgErr } = await supabaseAdmin
      .from('outreach_messages')
      .upsert({ lead_id: id, subject, content: body, status: 'sent', updated_at: now }, { onConflict: 'lead_id' });
    if (sentMsgErr) {
      // The email went out and the lead row says so; only the mirror row is behind.
      console.warn(`[Send:${id}] outreach_messages mirror failed: ${sentMsgErr.message}`);
    }

    await supabaseAdmin.from('pipeline_stages').insert({
      lead_id: id,
      workspace_id: profile.workspace_id,
      stage: 'contacted',
      changed_by: user.sub,
    });
    // Automatic follow-ups replace any earlier sequence for this business.
    let sequence: Sequence | null = null;
    try {
      // Automatic follow-ups are a paid feature: on the free plan none are scheduled.
      const steps = !limitsFor(plan).autoFollowUps ? [] : follow_ups ?? await (async () => {
        const settings = await loadSequenceSettings(profile.workspace_id);
        return settings.enabled
          ? settings.days.map((d, i) => ({ afterDays: d, body: defaultFollowUpBody(i, lead.business_name, senderName || undefined) }))
          : [];
      })();
      sequence = buildSequence({ recipient: recipient_email, subject, firstBody: body, firstSentAt: now, senderUserId: user.sub, steps });
      const { data: fresh } = await supabaseAdmin.from('leads').select('raw_osm_tags').eq('id', id).maybeSingle();
      const tags = { ...((fresh?.raw_osm_tags as Record<string, unknown>) || {}) };
      if (sequence) tags[SEQUENCE_KEY] = sequence;
      else if ((tags[SEQUENCE_KEY] as Sequence | undefined)?.status === 'active') tags[SEQUENCE_KEY] = { ...(tags[SEQUENCE_KEY] as Sequence), status: 'stopped', stopReason: 'replaced', nextAt: null };
      await supabaseAdmin.from('leads').update({ raw_osm_tags: tags }).eq('id', id);
    } catch (seqErr) {
      console.warn(`[Send:${id}] follow-ups not scheduled: ${seqErr instanceof Error ? seqErr.message : seqErr}`);
      sequence = null;
    }
    // With automatic follow-ups the reminder comes after the last one instead.
    if (!sequence) await scheduleFollowUpIfNone(id, profile.workspace_id, 3, 'email');

    res.json({ lead: updatedLead, sent_to: recipient_email, sent_at: now, provider_id: providerId ?? null, reply_to: senderEmail ?? null, sequence });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/leads/:id/send-outreach');
  }
});

// DELETE /api/leads/:id/outreach-draft — throw away the unsent email draft.
// A sent email is history and is left alone.
router.delete('/:id/outreach-draft', async (req, res) => {
  const user = req.user!;
  try {
    const { id } = req.params;
    const { data: profile } = await supabaseAdmin.from('profiles').select('workspace_id').eq('id', user.sub).single();
    if (!profile?.workspace_id) return res.status(403).json({ error: 'No workspace found' });

    const { data: lead } = await supabaseAdmin
      .from('leads')
      .select('*')
      .eq('id', id)
      .eq('workspace_id', profile.workspace_id)
      .maybeSingle();
    if (!lead) return res.status(404).json({ error: 'Lead not found in your workspace' });
    if (lead.outreach_status === 'sent') {
      return res.status(409).json({ error: 'This email was already sent, so there is no draft to discard.', code: 'ALREADY_SENT' });
    }

    const { error: delErr } = await supabaseAdmin.from('outreach_messages').delete().eq('lead_id', id).neq('status', 'sent');
    if (delErr) throw delErr;
    await updateLead(id, profile.workspace_id, {
      outreach_subject: null,
      outreach_body: null,
      updated_at: new Date().toISOString(),
    });
    res.json({ discarded: true });
  } catch (err: unknown) {
    respondWithError(res, err, 'DELETE /api/leads/:id/outreach-draft');
  }
});

// POST /api/leads/:id/save-draft — save edited outreach subject/body as a draft
router.post('/:id/save-draft', async (req, res) => {
  const user = req.user!;
  try {
    const { id } = req.params;
    const { subject, body } = req.body as { subject?: string; body?: string };

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('workspace_id')
      .eq('id', user.sub)
      .single();

    if (!profile?.workspace_id) {
      return res.status(403).json({ error: 'No workspace found' });
    }

    const now = new Date().toISOString();
    const updates: Record<string, unknown> = {
      outreach_status: 'draft',
      updated_at: now,
    };
    if (subject !== undefined) updates.outreach_subject = subject;
    if (body !== undefined) updates.outreach_body = body;

    const { data: updatedLead, error } = await supabaseAdmin
      .from('leads')
      .update(updates)
      .eq('id', id)
      .eq('workspace_id', profile.workspace_id)
      .select()
      .single();

    if (error) throw error;

    // Mirror into outreach_messages
    if (body !== undefined || subject !== undefined) {
      await supabaseAdmin.from('outreach_messages').upsert({
        lead_id: id,
        subject: subject,
        content: body,
        status: 'draft',
        updated_at: now,
      }, { onConflict: 'lead_id' });
    }

    res.json({ lead: updatedLead, saved_at: now });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/leads/:id/save-draft');
  }
});

export default router;
