/**
 * AI Service — provider-agnostic chat completions
 *
 * Uses the OpenAI SDK pointed at the active provider's OpenAI-compatible chat
 * completions endpoint. Provider configuration and model selection live in
 * ../lib/aiConfig so there is a single source of truth for the API key, base
 * URL and model actually in use.
 *
 * All functions return a typed Result<T> or null so callers can surface
 * specific error messages cleanly.
 */

import { z } from 'zod';
import { GROUNDING_RULES } from './evidence';
import {
  createAiClient,
  getApiKey,
  getBaseUrl,
  getModelFallbacks,
  getProviderLabel,
  markModelBusy, markModelWorked,
  markModelRetired,
  getResolvedModel,
  hasApiKey,
} from '../lib/aiConfig';

// ─── Result type ──────────────────────────────────────────────────────────────

export type AIResult<T> =
  | { success: true; data: T; latencyMs: number; model: string }
  | { success: false; error: string; latencyMs: number; model: string };

// ─── Schemas ──────────────────────────────────────────────────────────────────

const ScoreSchema = z.object({
  overall_score: z.number().min(0).max(100),
  digital_presence_gap: z.number().min(0).max(10),
  category_fit: z.number().min(0).max(10),
  review_activity: z.number().min(0).max(10),
  market_density: z.number().min(0).max(10),
  competitor_presence: z.number().min(0).max(10),
  ai_reasoning: z.string(),
});

export type ScoreOutput = z.infer<typeof ScoreSchema>;

const OutreachResponseSchema = z.object({
  subject: z.string().min(1),
  body: z.string().min(1),
  follow_up: z.string(),
  whatsapp_body: z.string(),
});

export interface OutreachOutput {
  subject: string;
  body: string;
  follow_up: string;
  whatsapp_body: string;
}

const ProposalResponseSchema = z.object({
  title: z.string().min(1),
  content: z.string().min(1),
});

// ─── Error helpers ────────────────────────────────────────────────────────────

interface ApiErrorDetails {
  status: number | null;
  message: string;
}

/** Extracts the HTTP status and message from an OpenAI SDK / fetch error. */
function describeApiError(error: unknown): ApiErrorDetails {
  if (error && typeof error === 'object') {
    const candidate = error as { status?: unknown; message?: unknown };
    const status = typeof candidate.status === 'number' ? candidate.status : null;
    const message = typeof candidate.message === 'string' ? candidate.message : String(error);
    return { status, message };
  }
  return { status: null, message: String(error) };
}

/** Maps a provider failure to a safe, user-facing message (never echoes the key). */
function toUserFacingError({ status, message }: ApiErrorDetails): string {
  if (status === 401 || status === 403) {
    return `${getProviderLabel()} rejected the API key. Check that the key in backend/.env is valid and has not been revoked.`;
  }
  if (status === 402) {
    return `${getProviderLabel()} quota is exhausted. Wait for the quota to reset, or switch to a model with remaining capacity.`;
  }
  if (status === 404) {
    return `${getProviderLabel()} does not offer the configured model "${getResolvedModel()}". Set the model environment variable to one the provider lists.`;
  }
  if (status === 429) {
    return `${getProviderLabel()} rate limit reached. Please retry in a moment.`;
  }
  if (message.includes('401') || message.includes('Unauthorized') || message.includes('unauthorized')) {
    return `${getProviderLabel()} rejected the API key. Check that the key in backend/.env is valid and has not been revoked.`;
  }
  if (message.includes('402') || message.includes('quota')) {
    return `${getProviderLabel()} quota is exhausted. Wait for the quota to reset, or switch to a model with remaining capacity.`;
  }
  if (message.includes('429') || message.includes('rate limit')) {
    return `${getProviderLabel()} rate limit reached. Please retry in a moment.`;
  }
  return `${getProviderLabel()} API error: ${message}`;
}

/** True when the provider rejected `response_format` rather than the request itself. */
function isUnsupportedResponseFormat({ status, message }: ApiErrorDetails): boolean {
  const mentionsFormat = message.includes('response_format') || message.includes('json_object');
  return mentionsFormat && (status === 400 || status === 422 || status === null);
}

// ─── Shared helper ────────────────────────────────────────────────────────────

async function callAiProvider<T>(
  label: string,
  systemInstruction: string,
  userPrompt: string,
  schema: z.ZodSchema<T>
): Promise<AIResult<T>> {
  const startMs = Date.now();
  const model = getResolvedModel();

  if (!hasApiKey()) {
    return {
      success: false,
      error:
        'No AI provider key is set in backend/.env. Add GEMINI_API_KEY (or OPENAI_API_KEY).',
      latencyMs: 0,
      model,
    };
  }

  const messages = [
    {
      role: 'system' as const,
      content: `${systemInstruction}\nYou MUST respond with raw JSON only matching the schema.`,
    },
    { role: 'user' as const, content: userPrompt },
  ];

  const fallbacks = getModelFallbacks();

  console.log(
    `[AI:${label}] → Sending request to ${getProviderLabel()} (${getBaseUrl()}, model: ${model})`
  );

  try {
    const client = createAiClient(getApiKey());

    /** Sends one request, retrying without JSON mode if the model rejects it. */
    // Each model gets at most 20s, and the whole walk about 75s, so a hung
    // model cannot eat the time the next one needs.
    const send = async (candidate: string) => {
      const timeout = Math.max(5_000, Math.min(20_000, 75_000 - (Date.now() - startMs)));
      try {
        return await client.chat.completions.create({
          model: candidate,
          messages,
          temperature: 0.3,
          response_format: { type: 'json_object' },
        }, { timeout });
      } catch (firstError: unknown) {
        // Some models reject JSON mode; retry once without it.
        if (!isUnsupportedResponseFormat(describeApiError(firstError))) throw firstError;
        console.warn(`[AI:${label}] ⚠️  Model rejected response_format; retrying without JSON mode.`);
        return client.chat.completions.create({ model: candidate, messages, temperature: 0.3 }, { timeout });
      }
    };

    // Walk the fallback chain: a retired model answers 404 and an overloaded one
    // answers 503, neither of which says anything about the request itself.
    let response;
    let usedModel = model;
    let lastTransportError: unknown = null;

    for (const candidate of fallbacks) {
      try {
        response = await send(candidate);
        usedModel = candidate;
        markModelWorked(candidate);
        if (candidate !== model) {
          console.warn(`[AI:${label}] ↪︎ "${model}" unavailable; served by "${candidate}".`);
        }
        break;
      } catch (err: unknown) {
        const { status } = describeApiError(err);
        // No status: timed out or the connection dropped. Try the next model
        // while there is still time for an answer within about a minute.
        const timedOut = status === null && Date.now() - startMs < 70_000;
        if (status !== 404 && status !== 503 && status !== 429 && !timedOut) throw err;
        // A 404 means the id is retired, not busy: do not try it again later.
        if (status === 404) markModelRetired(candidate);
        // A 429/503 is temporary, so pause this model rather than retiring it.
        else markModelBusy(candidate);
        lastTransportError = err;
        console.warn(`[AI:${label}] ⚠️  "${candidate}" returned HTTP ${status}; trying the next model.`);
      }
    }

    if (!response) throw lastTransportError ?? new Error('No model in the fallback chain responded.');

    const latencyMs = Date.now() - startMs;
    const rawText = response.choices[0]?.message?.content || '';

    if (!rawText || rawText.trim() === '') {
      console.error(`[AI:${label}] ❌ Empty response from ${getProviderLabel()} (${latencyMs}ms)`);
      return {
        success: false,
        error: `${getProviderLabel()} returned an empty response.`,
        latencyMs,
        model,
      };
    }

    console.log(
      `[AI:${label}] ← Response received from "${usedModel}" (${latencyMs}ms, ${rawText.length} chars). Parsing...`
    );

    let parsed: unknown;
    try {
      parsed = JSON.parse(stripCodeFence(rawText));
    } catch (jsonErr) {
      console.error(`[AI:${label}] ❌ JSON parse failed. Raw: ${rawText.slice(0, 200)}`);
      return {
        success: false,
        error: `Failed to parse AI response as JSON: ${jsonErr instanceof Error ? jsonErr.message : String(jsonErr)}`,
        latencyMs,
        model,
      };
    }

    const validated = schema.safeParse(parsed);
    if (!validated.success) {
      const issues = validated.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      console.error(`[AI:${label}] ❌ Schema validation failed: ${issues}`);
      return {
        success: false,
        error: `AI response failed schema validation: ${issues}`,
        latencyMs,
        model,
      };
    }

    console.log(`[AI:${label}] ✅ Success (${latencyMs}ms)`);
    return { success: true, data: validated.data, latencyMs, model };
  } catch (err: unknown) {
    const latencyMs = Date.now() - startMs;
    const details = describeApiError(err);

    console.error(
      `[AI:${label}] ❌ Request failed (HTTP ${details.status ?? 'n/a'}, ${latencyMs}ms): ${details.message}`
    );
    return { success: false, error: toUserFacingError(details), latencyMs, model };
  }
}

/** Removes ```json fences some models wrap JSON responses in. */
function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith('```')) return trimmed;
  return trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
}
// ─── Public API functions ──────────────────────────────────────────────────────

export const scoreLead = async (
  businessName: string,
  category: string,
  address: string,
  hasWebsite: boolean
): Promise<ScoreOutput | null> => {
  const result = await callAiProvider(
    'ScoreLead',
    'You are a lead scoring engine. Output JSON only matching: {"overall_score": 0-100, "digital_presence_gap": 0-10, "category_fit": 0-10, "review_activity": 0-10, "market_density": 0-10, "competitor_presence": 0-10, "ai_reasoning": "..."}',
    `Estimate how likely this local business is to need web or digital services.

Facts (the only information available):
Business name: ${businessName}
Category: ${category}
Address: ${address || 'unknown'}
Has a website: ${hasWebsite ? 'yes' : 'no'}

You have NO data on reviews, nearby businesses or competitors, so set review_activity, market_density and competitor_presence to 0.
Base overall_score, digital_presence_gap and category_fit only on the facts above.
ai_reasoning: one or two sentences that mention only these facts — never invent ratings, reviews or numbers.`,
    ScoreSchema
  );

  if (!result.success) {
    console.error(`[AI:ScoreLead] Failed for "${businessName}": ${result.error}`);
    return null;
  }
  return result.data;
};

/**
 * Outreach email built only from audited facts.
 * `evidence` comes from buildEvidence(); `instructions` is optional extra guidance from the user.
 */
export const generateOutreach = async (
  businessName: string,
  evidence: string,
  opts: { senderName?: string; instructions?: string; pitch?: { service: string; problem?: string }[]; language?: string } = {}
): Promise<OutreachOutput | { error: string }> => {
  const language = opts.language && opts.language !== 'English'
    ? `\nWrite the subject, body, follow_up and whatsapp_body in ${opts.language}${opts.language === 'Roman Urdu' ? ' (Urdu written in English letters, the way people text in Pakistan)' : ''}. Keep the JSON keys in English.\n`
    : '';
  const pitch = opts.pitch?.length
    ? `\nThe sender picked exactly what to offer. Pitch ONLY these, in this order, one short line each; do not offer or mention any other service or problem:\n${opts.pitch.map((p, i) => `${i + 1}. ${p.service}${p.problem ? ` (problem: ${p.problem})` : ''}`).join('\n')}\n`
    : '';
  const result = await callAiProvider(
    'Outreach',
    `You write short, honest cold emails from a freelancer or small agency to a local business owner. Output JSON only: {"subject": "...", "body": "...", "follow_up": "...", "whatsapp_body": "..."}\n${GROUNDING_RULES}`,
    `Facts:
${evidence}

Write:
${pitch}1. subject — under 60 characters, specific to ${opts.pitch?.length ? 'the first picked item' : 'one real problem from the facts'}.
2. body — ${opts.pitch && opts.pitch.length > 2 ? '120 to 200' : '90 to 150'} words. ${opts.pitch?.length ? 'Cover each picked item' : 'Point out one or two real problems from the facts'}, say plainly what you would build or fix, and end with a low-pressure question. ${opts.senderName ? `Sign off as ${opts.senderName}.` : 'End without a signature name.'}
3. follow_up — a 40–70 word follow-up email for a week later.
4. whatsapp_body — under 300 characters${opts.pitch?.length ? ', about the picked items only' : ''}.
${language}${opts.instructions ? `\nExtra instructions from the sender: ${opts.instructions}` : ''}`,
    OutreachResponseSchema
  );

  if (!result.success) {
    console.error(`[AI:Outreach] Failed for "${businessName}": ${result.error}`);
    return { error: result.error };
  }
  return result.data;
};

/** Proposal whose scope is limited to problems the audit actually found. */
export const generateProposal = async (
  businessName: string,
  evidence: string,
  opts: { senderName?: string } = {}
): Promise<{ title: string; content: string } | null> => {
  const result = await callAiProvider(
    'Proposal',
    `You are a web and digital services consultant writing a proposal for a local business. Output JSON only: {"title": "...", "content": "..."}\n${GROUNDING_RULES}`,
    `Facts:
${evidence}

Write a proposal in markdown with these sections:
## What we found — only the problems listed in the facts, in plain words.
## What we recommend — one solution per problem (e.g. new mobile-friendly website, online booking, contact form, HTTPS, Google Business profile set-up). Explain the benefit to this business without numbers you were not given.
## Scope of work — a short checklist of deliverables.
## Timeline & price — write "To be agreed after a short call" (no figures).
## Next step — invite a 15-minute call.
${opts.senderName ? `Prepared by: ${opts.senderName}.` : ''}
title: e.g. "Website & online booking proposal for ${businessName}".`,
    ProposalResponseSchema
  );

  if (!result.success) {
    console.error(`[AI:Proposal] Failed for "${businessName}": ${result.error}`);
    return null;
  }
  return result.data;
};

export const testAiConnection = async (): Promise<AIResult<{ message: string }>> => {
  return callAiProvider(
    'ConnectivityTest',
    'You are a helpful assistant. Respond with JSON.',
    'Generate a 1-sentence friendly greeting for ClientPilot AI. Return JSON: {"message": "..."}',
    z.object({ message: z.string().min(1) })
  );
};
