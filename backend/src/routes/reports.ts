/**
 * Shareable audit reports: a public page the agency sends to a business owner.
 *
 *   POST   /api/leads/:id/share      (signed in) create or return the link
 *   DELETE /api/leads/:id/share      (signed in) turn the link off
 *   GET    /api/public/reports/:leadId/:token  (public)  the report, for the owner to read
 *
 * The page is `/r/<lead id>/<random token>` (no dot: the Vercel rewrite skips paths with one). The token, who shared it and when the
 * owner last opened it live in the lead's `raw_osm_tags` under `clientpilot:share`,
 * the same namespace Saved uses, so no migration is needed.
 *
 * The public response is built field by field: business name, place, the audit
 * findings and what to fix, and the agency's contact. Never contacts we found,
 * outreach, notes, scores or anything else from the workspace.
 */
import crypto from 'node:crypto';
import { Router } from 'express';
import { supabaseAdmin } from '../lib/supabase';
import { respondWithError } from '../lib/errors';
import { loadAgencyProfile } from './profile';

const SHARE_KEY = 'clientpilot:share';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Record a view at most this often, so a refresh loop can't hammer the row. */
const VIEW_WRITE_INTERVAL_MS = 10 * 60 * 1000;

interface ShareState {
  token: string;
  createdAt: string;
  sharedBy: string;
  lastViewedAt?: string;
  views?: number;
}

const readShare = (tags: unknown): ShareState | null => {
  const value = (tags as Record<string, unknown> | null)?.[SHARE_KEY];
  return value && typeof value === 'object' && typeof (value as ShareState).token === 'string' ? (value as ShareState) : null;
};

const reportUrl = (leadId: string, token: string) => {
  const base = (process.env.FRONTEND_URL || process.env.APP_BASE_URL || '').split(',')[0].trim().replace(/\/$/, '');
  return `${base}/r/${leadId}/${token}`;
};

async function workspaceOf(userId: string): Promise<string | null> {
  const { data } = await supabaseAdmin.from('profiles').select('workspace_id').eq('id', userId).maybeSingle();
  return data?.workspace_id ?? null;
}

// ─── Signed-in: create / revoke ───────────────────────────────────────────────
export const shareRouter = Router();

shareRouter.post('/:id/share', async (req, res) => {
  try {
    const { id } = req.params;
    const workspaceId = await workspaceOf(req.user!.sub);
    if (!workspaceId) return res.status(403).json({ error: 'No workspace found' });

    const { data: lead, error } = await supabaseAdmin
      .from('leads').select('id, raw_osm_tags').eq('id', id).eq('workspace_id', workspaceId).maybeSingle();
    if (error) throw error;
    if (!lead) return res.status(404).json({ error: 'Business not found' });

    const existing = readShare(lead.raw_osm_tags);
    if (existing) return res.json({ url: reportUrl(id, existing.token), ...publicShareInfo(existing) });

    const share: ShareState = {
      token: crypto.randomBytes(18).toString('base64url'),
      createdAt: new Date().toISOString(),
      sharedBy: req.user!.sub,
    };
    const tags = { ...((lead.raw_osm_tags as Record<string, unknown>) || {}), [SHARE_KEY]: share };
    const { error: writeError } = await supabaseAdmin
      .from('leads').update({ raw_osm_tags: tags }).eq('id', id).eq('workspace_id', workspaceId);
    if (writeError) throw writeError;

    res.status(201).json({ url: reportUrl(id, share.token), ...publicShareInfo(share) });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/leads/:id/share');
  }
});

shareRouter.delete('/:id/share', async (req, res) => {
  try {
    const { id } = req.params;
    const workspaceId = await workspaceOf(req.user!.sub);
    if (!workspaceId) return res.status(403).json({ error: 'No workspace found' });

    const { data: lead, error } = await supabaseAdmin
      .from('leads').select('id, raw_osm_tags').eq('id', id).eq('workspace_id', workspaceId).maybeSingle();
    if (error) throw error;
    if (!lead) return res.status(404).json({ error: 'Business not found' });

    const tags = { ...((lead.raw_osm_tags as Record<string, unknown>) || {}) };
    delete tags[SHARE_KEY];
    const { error: writeError } = await supabaseAdmin
      .from('leads').update({ raw_osm_tags: tags }).eq('id', id).eq('workspace_id', workspaceId);
    if (writeError) throw writeError;
    res.json({ ok: true });
  } catch (err: unknown) {
    respondWithError(res, err, 'DELETE /api/leads/:id/share');
  }
});

const publicShareInfo = (s: ShareState) => ({ createdAt: s.createdAt, lastViewedAt: s.lastViewedAt ?? null, views: s.views ?? 0 });

// ─── Public: the report ───────────────────────────────────────────────────────
export const publicReportsRouter = Router();

type Json = Record<string, any>;

publicReportsRouter.get('/:leadId/:token', async (req, res) => {
  const notFound = () => res.status(404).json({ error: 'This report link is not valid or was turned off.', code: 'REPORT_NOT_FOUND' });
  try {
    const { leadId, token } = req.params;
    if (!leadId || !token || !UUID_RE.test(leadId) || token.length > 64) return notFound();

    const { data: lead, error } = await supabaseAdmin
      .from('leads')
      .select('id, workspace_id, business_name, category, city, address, website_url, website, raw_osm_tags, business_audits (*)')
      .eq('id', leadId)
      .maybeSingle();
    if (error) throw error;
    const share = lead ? readShare(lead.raw_osm_tags) : null;
    if (!lead || !share) return notFound();
    const a = Buffer.from(share.token);
    const b = Buffer.from(token);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return notFound();

    const [{ data: sharer }, { data: workspace }, agencyProfile] = await Promise.all([
      supabaseAdmin.from('profiles').select('full_name, email').eq('id', share.sharedBy).maybeSingle(),
      supabaseAdmin.from('workspaces').select('name').eq('id', lead.workspace_id).maybeSingle(),
      loadAgencyProfile(lead.workspace_id),
    ]);

    const auditRow: Json | undefined = Array.isArray(lead.business_audits) ? lead.business_audits[0] : (lead.business_audits as Json | null) ?? undefined;
    const data: Json = auditRow?.audit_data ?? {};
    const report: Json | null = data.websiteAudit ?? null;

    // Count the view (throttled). A failed write never blocks the page.
    const last = share.lastViewedAt ? Date.parse(share.lastViewedAt) : 0;
    if (Date.now() - last > VIEW_WRITE_INTERVAL_MS) {
      const tags = { ...((lead.raw_osm_tags as Record<string, unknown>) || {}), [SHARE_KEY]: { ...share, lastViewedAt: new Date().toISOString(), views: (share.views ?? 0) + 1 } };
      supabaseAdmin.from('leads').update({ raw_osm_tags: tags }).eq('id', lead.id)
        .then(({ error: e }) => { if (e) console.warn(`[report:${lead.id}] could not record the view: ${e.message}`); });
    }

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.json({
      business: {
        name: lead.business_name,
        category: lead.category,
        city: lead.city,
        address: lead.address,
        website: lead.website_url || lead.website || null,
      },
      checkedAt: auditRow?.updated_at ?? auditRow?.created_at ?? null,
      audited: !!auditRow,
      detections: auditRow
        ? {
            websiteExists: auditRow.website_exists ?? 'unknown',
            httpsEnabled: auditRow.https_enabled ?? 'unknown',
            mobileIndicator: auditRow.mobile_indicator ?? 'unknown',
            bookingDetected: auditRow.booking_detected ?? 'unknown',
            orderingDetected: auditRow.ordering_detected ?? 'unknown',
            contactFormDetected: auditRow.contact_form_detected ?? 'unknown',
            socialPresenceDetected: auditRow.social_presence_detected ?? 'unknown',
          }
        : null,
      website: report
        ? {
            reachable: !!report.reachable,
            blocked: report.blocked ?? null,
            score: report.score ?? null,
            grade: report.grade ?? null,
            verdict: report.verdict ?? null,
            categories: (report.categories ?? []).map((c: Json) => ({ label: c.label, score: c.score, grade: c.grade })),
            issues: (report.issues ?? []).slice(0, 15).map((i: Json) => ({
              title: i.title, detail: i.detail, recommendation: i.recommendation, severity: i.severity,
            })),
            strengths: (report.strengths ?? []).slice(0, 8),
            lighthouse: report.lighthouse?.scores ?? null,
            certificateDaysLeft: report.certificate?.daysLeft ?? null,
          }
        : null,
      solutions: (data.solutions ?? []).slice(0, 6).map((s: Json) => ({
        service: s.service, detectedProblem: s.detectedProblem, expectedBenefit: s.expectedBenefit, deliverables: s.deliverables ?? [],
      })),
      agency: {
        name: agencyProfile.displayName || workspace?.name || null,
        tagline: agencyProfile.tagline || null,
        contactName: sharer?.full_name ?? null,
        email: sharer?.email ?? null,
        whatsapp: agencyProfile.whatsapp || null,
        website: agencyProfile.website || null,
        bookingUrl: agencyProfile.bookingUrl || null,
      },
    });
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/public/reports/:leadId/:token');
  }
});
