/**
 * src/lib/apiClient.ts
 *
 * Backward-compatibility shim layer.
 * All real functionality lives in src/api/*.
 * Pages import from here so they don't need to be rewritten all at once.
 */

// ─── Re-exports from src/api/* ────────────────────────────────────────────────
export { discoverBusinesses as discoverLeads } from '@/api/businesses';
export { getProposals } from '@/api/proposals';

// ─── Imports ──────────────────────────────────────────────────────────────────
import { apiPost, apiPatch, apiDelete } from '@/api/client';
import { updateProposalStatus } from '@/api/proposals';

// ─── updateProposalStatusApi ──────────────────────────────────────────────────
export const updateProposalStatusApi = async (proposalId: string, status: any) => {
  return updateProposalStatus(proposalId, status as any);
};

// ─── saveProposalApi ──────────────────────────────────────────────────────────
export async function saveProposalApi(proposal: any) {
  return apiPost<any>('/proposals', {
    leadId: proposal.leadId,
    title: proposal.title,
    content: proposal.content,
    status: proposal.status ?? 'draft',
  });
}

// ─── deleteProposalApi ────────────────────────────────────────────────────────
export async function deleteProposalApi(proposalId: string) {
  return apiDelete<any>(`/proposals/${proposalId}`);
}

import { fetchLeads, mapDbLeadToLead } from '@/api/businesses';
import type { Lead } from '@/types';

// ─── Lead helpers ─────────────────────────────────────────────────────────────

/**
 * Loads every lead in the signed-in workspace.
 *
 * Delegates to `fetchLeads`, which applies the database→UI field mapping. This
 * previously read `result.leads` from a `GET /api/leads` response that is a bare
 * array, so the property was always undefined and the function fell back to a
 * 50-row invented dataset — on every authenticated page, in production.
 *
 * Errors now propagate. Callers render an error or empty state; substituting
 * fabricated businesses for a failed request is never the right answer.
 */
export async function getAllLeads(): Promise<Lead[]> {
  return fetchLeads({ summary: true });
}

export async function updateLeadStage(leadId: string, stage: string) {
  return apiPatch<any>(`/leads/${leadId}/stage`, { stage });
}

// ─── Outreach helpers ─────────────────────────────────────────────────────────
export async function generateOutreach(leadId: string, customPrompt?: string, pitch?: { service: string; problem?: string }[], language?: string) {
  const res = await apiPost<any>(`/leads/${leadId}/outreach`, { instructions: customPrompt, pitch: pitch?.length ? pitch : undefined, language: language && language !== 'English' ? language : undefined });
  return {
    ...res,
    subject: res.outreachSubject ?? '',
    body: res.outreachBody ?? '',
    generatedAt: new Date().toISOString(),
  };
}

/** Sends the outreach email for real (through Resend) and marks the lead contacted. */
export async function sendOutreach(leadId: string, message: any, recipientEmail: string, followUps?: { afterDays: number; body: string }[]) {
  return apiPost<any>(`/leads/${leadId}/send-outreach`, {
    subject: message.subject,
    body: message.body,
    recipient_email: recipientEmail,
    // undefined = workspace default; [] = no automatic follow-ups
    ...(followUps ? { follow_ups: followUps } : {}),
  });
}

/** Throws away the business's unsent email draft. */
export async function discardDraft(leadId: string) {
  return apiDelete<{ discarded: boolean }>(`/leads/${leadId}/outreach-draft`);
}

export async function saveDraft(leadId: string, draft: any) {
  return apiPost<any>(`/leads/${leadId}/save-draft`, {
    subject: draft.subject,
    body: draft.body,
  });
}

// ─── prepareLead ──────────────────────────────────────────────────────────────

interface PrepareResponse {
  lead: Record<string, unknown>;
  proposal: { title?: string | null; content?: string | null } | null;
  audit: unknown;
  opportunityAnalysis: unknown;
  competitorAnalysis: unknown;
  error: string | null;
}

/**
 * Runs the full preparation pipeline for a lead: audit, opportunity analysis,
 * competitor benchmark, outreach draft and proposal.
 *
 * This used to be a stub that returned the literal strings "Prepared Proposal"
 * and "Prepared proposal content" without calling the server at all, so the
 * drawer showed invented content and the real pipeline never ran. It now calls
 * `POST /api/leads/:id/prepare` and maps the response through the same database
 * to UI conversion the lead list uses.
 */
export async function prepareLead(leadId: string, force?: boolean, signal?: AbortSignal) {
  const result = await apiPost<PrepareResponse>(`/leads/${leadId}/prepare`, { force: Boolean(force) }, signal);

  return {
    lead: mapDbLeadToLead(result.lead as never),
    proposalTitle: result.proposal?.title ?? null,
    proposalContent: result.proposal?.content ?? null,
    partialError: result.error ?? null,
  };
}
