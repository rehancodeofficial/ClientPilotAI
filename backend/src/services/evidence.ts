/**
 * Builds the fact sheet the AI writes from.
 *
 * Outreach emails and proposals used to be generated from just a business name,
 * a category and a guessed score, so the model filled the gaps with invented
 * detail. Everything it may say about a business now comes from here: the
 * listing data (OpenStreetMap) and the latest website audit we actually ran.
 */
import { supabaseAdmin } from '../lib/supabase';
import type { WebsiteAuditReport } from './websiteAudit';

const SIGNALS: Array<[column: string, label: string]> = [
  ['website_exists', 'Has a website'],
  ['https_enabled', 'Website uses HTTPS'],
  ['mobile_indicator', 'Website works on mobile'],
  ['booking_detected', 'Online booking'],
  ['ordering_detected', 'Online ordering'],
  ['contact_form_detected', 'Contact form'],
  ['social_presence_detected', 'Links to social media'],
];

export interface LeadFacts {
  businessName: string;
  category: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  websiteUrl: string | null;
  openingHours: string | null;
}

/** Plain-text evidence for the prompt. Never contains anything we did not observe. */
export async function buildEvidence(leadId: string, facts: LeadFacts, osmTags?: Record<string, unknown> | null): Promise<string> {
  const lines: string[] = [];
  lines.push(`Business name: ${facts.businessName}`);
  lines.push(`Category: ${facts.category}`);
  if (facts.address) lines.push(`Address: ${facts.address}`);
  if (facts.phone) lines.push(`Phone: ${facts.phone}`);
  if (facts.websiteUrl) lines.push(`Website: ${facts.websiteUrl}`);
  else lines.push('Website: none found in the public listing or by search');
  const hours = facts.openingHours ?? (typeof osmTags?.opening_hours === 'string' ? (osmTags.opening_hours as string) : null);
  if (hours) lines.push(`Opening hours (from listing): ${hours}`);

  const { data: audit } = await supabaseAdmin
    .from('business_audits')
    .select('*')
    .eq('lead_id', leadId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!audit) {
    lines.push('Website audit: not run yet — make no claims about the website beyond whether one exists.');
    return lines.join('\n');
  }

  const found: string[] = [];
  const missing: string[] = [];
  for (const [col, label] of SIGNALS) {
    const v = (audit as Record<string, unknown>)[col];
    if (v === 'detected' || v === true || v === 'yes') found.push(label);
    else if (v === 'not_detected' || v === false || v === 'no') missing.push(label);
  }
  if (found.length) lines.push(`Confirmed present: ${found.join(', ')}`);
  if (missing.length) lines.push(`Confirmed missing: ${missing.join(', ')}`);

  const report = (audit.audit_data as { websiteAudit?: WebsiteAuditReport | null } | null)?.websiteAudit;
  if (report) {
    if (report.blocked) {
      lines.push(
        `The business has a working website (${report.url}). Its firewall blocked our automated check, so nothing about its quality is known. ` +
          'Do not say the website is down, broken, unreachable or missing.'
      );
    } else if (!report.reachable) {
      lines.push(`Website could not be loaded during the audit${report.failureReason ? `: ${report.failureReason}` : ''}.`);
    } else {
      lines.push(`Website health score (our audit): ${report.score}/100, grade ${report.grade}`);
      const top = [...report.issues]
        .sort((a, b) => rank(a.severity) - rank(b.severity) || b.points - a.points)
        .slice(0, 6);
      if (top.length) {
        lines.push('Most important problems found on the website:');
        for (const i of top) lines.push(`- [${i.severity}] ${i.title} — observed: ${i.detail} — fix: ${i.recommendation}`);
      }
      if (report.strengths?.length) lines.push(`Things the website already does well: ${report.strengths.slice(0, 4).join('; ')}`);
    }
  }
  return lines.join('\n');
}

function rank(s: string): number {
  return ({ critical: 0, high: 1, medium: 2, low: 3 } as Record<string, number>)[s] ?? 4;
}

/** Rules every generation prompt carries. */
export const GROUNDING_RULES = `Strict rules:
- Use ONLY the facts listed under "Facts". Do not invent reviews, ratings, customer counts, revenue, traffic, rankings, competitors, awards, past clients, case studies or statistics.
- Do not claim to have visited the business or used its services.
- If a fact is not listed, do not mention it. Never guess a person's name — address the owner generically.
- Recommend only services that fix a problem listed under "Facts" (e.g. a missing booking system, a site that fails on mobile, no website at all).
- Do not quote prices or delivery times unless they are given.
- Plain, friendly, honest tone. No hype, no guarantees.`;

/** Convenience: evidence straight from a `leads` row. */
export async function evidenceForLead(lead: Record<string, any>): Promise<string> {
  return buildEvidence(
    lead.id,
    {
      businessName: lead.business_name,
      category: lead.category,
      address: lead.address ?? null,
      phone: lead.phone ?? null,
      email: lead.email ?? null,
      websiteUrl: lead.website_url ?? null,
      openingHours: null,
    },
    lead.raw_osm_tags ?? null
  );
}

/** The signed-in user's display name, used to sign outreach and proposals. */
export async function senderNameFor(userId: string): Promise<string | undefined> {
  const { data } = await supabaseAdmin.from('profiles').select('full_name').eq('id', userId).maybeSingle();
  const name = (data?.full_name ?? '').toString().trim();
  return name || undefined;
}
