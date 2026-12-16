/**
 * Google Lighthouse via the free PageSpeed Insights API.
 *
 * Lighthouse loads the page in a real (emulated mobile) Chrome and measures
 * what a visitor experiences: how long the main content takes to appear, how
 * much the layout jumps, whether taps respond, plus accessibility, best
 * practices and SEO scores and a screenshot of the page as rendered.
 *
 * Free: works without a key on Google's shared quota; set PAGESPEED_API_KEY
 * (a free Google Cloud API key, no billing needed) for 25,000 runs a day.
 * Every number here is Google's measurement; when the call fails the audit
 * simply has no Lighthouse section — nothing is estimated in its place.
 */
import axios from 'axios';

export interface LighthouseResult {
  strategy: 'mobile';
  /** 0-100 per Lighthouse category; null when the category did not run. */
  scores: {
    performance: number | null;
    accessibility: number | null;
    bestPractices: number | null;
    seo: number | null;
  };
  metrics: {
    fcpMs: number | null;
    lcpMs: number | null;
    tbtMs: number | null;
    cls: number | null;
    speedIndexMs: number | null;
  };
  /** Titles of failed Lighthouse audits, per category, most important first. */
  failedAudits: {
    accessibility: string[];
    bestPractices: string[];
    seo: string[];
  };
  /** The page as Lighthouse rendered it on a phone (JPEG data URL). */
  screenshot: string | null;
  fetchedAt: string;
}

const ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
const TIMEOUT_MS = 60_000;

type LhAudit = { title?: string; score?: number | null; numericValue?: number; details?: { data?: string } };
type LhCategory = { score?: number | null; auditRefs?: Array<{ id: string; weight?: number }> };

function pct(score: number | null | undefined): number | null {
  return typeof score === 'number' ? Math.round(score * 100) : null;
}

function failed(category: LhCategory | undefined, audits: Record<string, LhAudit>): string[] {
  if (!category?.auditRefs) return [];
  return category.auditRefs
    .filter((ref) => (ref.weight ?? 0) > 0 && audits[ref.id]?.score === 0)
    .sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))
    .map((ref) => audits[ref.id]?.title)
    .filter((t): t is string => Boolean(t))
    .slice(0, 6);
}

export async function runLighthouse(url: string): Promise<LighthouseResult | null> {
  if (process.env.PAGESPEED_DISABLED === 'true') return null;
  try {
    const params = new URLSearchParams({ url, strategy: 'mobile' });
    for (const c of ['performance', 'accessibility', 'best-practices', 'seo']) params.append('category', c);
    if (process.env.PAGESPEED_API_KEY) params.set('key', process.env.PAGESPEED_API_KEY);

    const { data } = await axios.get(`${ENDPOINT}?${params}`, { timeout: TIMEOUT_MS });
    const lh = data?.lighthouseResult;
    if (!lh?.categories) return null;
    const audits: Record<string, LhAudit> = lh.audits || {};
    const num = (id: string) => (typeof audits[id]?.numericValue === 'number' ? audits[id].numericValue! : null);

    return {
      strategy: 'mobile',
      scores: {
        performance: pct(lh.categories.performance?.score),
        accessibility: pct(lh.categories.accessibility?.score),
        bestPractices: pct(lh.categories['best-practices']?.score),
        seo: pct(lh.categories.seo?.score),
      },
      metrics: {
        fcpMs: num('first-contentful-paint'),
        lcpMs: num('largest-contentful-paint'),
        tbtMs: num('total-blocking-time'),
        cls: num('cumulative-layout-shift'),
        speedIndexMs: num('speed-index'),
      },
      failedAudits: {
        accessibility: failed(lh.categories.accessibility, audits),
        bestPractices: failed(lh.categories['best-practices'], audits),
        seo: failed(lh.categories.seo, audits),
      },
      screenshot: audits['final-screenshot']?.details?.data ?? null,
      fetchedAt: new Date().toISOString(),
    };
  } catch (err) {
    const status = (err as { response?: { status?: number } })?.response?.status;
    console.warn(`[Lighthouse] skipped for ${url}: ${status ? `HTTP ${status}` : (err as Error)?.message}`);
    return null;
  }
}
