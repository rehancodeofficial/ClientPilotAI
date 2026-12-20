import type { BusinessAuditResult, DigitalMaturityLevel, EvidenceItem } from './audit';
import { buildSolutions, type DigitalSolution } from './solutions';

// ─── Output Schema ────────────────────────────────────────────────────────────

export type RecommendedService = DigitalSolution;

export interface RecommendedNextAction {
  action: string;
  channel: 'email' | 'whatsapp' | 'call' | 'in_person';
  objective: string;
  rationale: string;
}

export interface OpportunityAnalysisResult {
  opportunityScore: number;
  confidenceScore: number;
  dimensions: {
    digitalGap: number;
    categoryFit: number;
    reviewActivity: number;
    marketDensity: number;
    competitorPresence: number;
    commercialPotential: number;
    businessNeed: number;
    evidenceQuality: number;
  };
  currentMaturityLevel: DigitalMaturityLevel;
  targetMaturityLevel: DigitalMaturityLevel;
  maturityGap: number;
  primaryOpportunity: string;
  secondaryOpportunities: string[];
  recommendedServices: RecommendedService[];
  estimatedScope: {
    projectType: string;
    complexity: 'Low' | 'Medium' | 'High';
    duration: string;
    suggestedTeam: string[];
    preliminaryInvestmentRange: string;
  };
  reasoning: string[];
  evidence: EvidenceItem[];
  recommendedNextAction: RecommendedNextAction;
}

/**
 * Maps category to commercial viability and target maturity standard
 */
function getCategoryStandards(category: string): { categoryFit: number; targetMaturity: DigitalMaturityLevel } {
  const cat = category.toLowerCase();
  if (['clinic', 'doctors', 'dentist'].some((k) => cat.includes(k))) {
    return { categoryFit: 10, targetMaturity: 3 }; // High need for appointments
  }
  if (['restaurant', 'cafe', 'fast_food', 'bakery'].some((k) => cat.includes(k))) {
    return { categoryFit: 9, targetMaturity: 3 }; // Need for online menu/ordering
  }
  if (['salon', 'spa', 'gym', 'fitness_centre'].some((k) => cat.includes(k))) {
    return { categoryFit: 9, targetMaturity: 3 }; // Need for scheduling & packages
  }
  if (['retail', 'shop', 'electronics', 'jewellery'].some((k) => cat.includes(k))) {
    return { categoryFit: 8, targetMaturity: 3 }; // Catalog & delivery
  }
  if (['real_estate', 'auto_service'].some((k) => cat.includes(k))) {
    return { categoryFit: 8, targetMaturity: 2 }; // Inquiries & portfolio
  }
  return { categoryFit: 7, targetMaturity: 2 };
}

/**
 * Scores a business opportunity and lists what to pitch, from audit facts only.
 */
export async function analyzeBusinessOpportunity(
  lead: {
    id: string;
    name: string;
    category: string;
    address: string;
    city: string;
    phone?: string | null;
    rating?: number | null;
    reviewCount?: number | null;
    websiteUrl?: string | null;
  },
  audit: BusinessAuditResult,
  /** Optional: number of real competitors found in the same area (from competitors service) */
  nearbyCompetitorCount?: number | null
): Promise<OpportunityAnalysisResult> {
  const evidenceList: EvidenceItem[] = [...audit.evidence];

  // 1. Rule-Based Feature Extraction
  const { categoryFit, targetMaturity } = getCategoryStandards(lead.category);
  const currentMaturity = audit.digitalMaturityLevel;
  const maturityGap = Math.max(0, targetMaturity - currentMaturity);

  // Digital Gap Score (0-10)
  let digitalGap = 10;
  if (audit.websiteExists === 'detected') {
    if (audit.digitalMaturityLevel >= 4) digitalGap = 2;
    else if (audit.digitalMaturityLevel === 3) digitalGap = 4;
    else digitalGap = 7;
  } else {
    digitalGap = 10;
  }

  // Review Activity Score (0-10)
  const reviews = lead.reviewCount ?? 0;
  const reviewActivity = reviews >= 100 ? 10 : reviews >= 50 ? 8 : reviews >= 15 ? 6 : reviews > 0 ? 4 : 2;

  // Market Density (0-10)
  // Derived from actual nearby competitor count when available.
  // If no competitor data was provided, we use 5 (neutral) to avoid inflating scores.
  const marketDensity: number = nearbyCompetitorCount != null
    ? Math.min(10, Math.round(1 + (nearbyCompetitorCount / 5))) // 0 competitors → 1, 20+ → 5
    : 5; // neutral — unknown, not inflated

  // Competitor Presence (0-10)
  // High competitor density = high demand = higher opportunity for the service agency.
  // Derived from same count as market density.
  const competitorPresence: number = nearbyCompetitorCount != null
    ? Math.min(10, Math.round(2 + (nearbyCompetitorCount / 4)))
    : 5; // neutral — unknown

  // Business Need Score (0-10)
  const businessNeed = Math.min(10, Math.round(digitalGap * 0.6 + maturityGap * 2.0));

  // Commercial Potential (0-10)
  const commercialPotential = Math.min(10, Math.round(categoryFit * 0.5 + reviewActivity * 0.3 + (reviews > 30 ? 2 : 1)));

  // Evidence Quality Score (0-10)
  const hasDirectWebsite = audit.websiteExists === 'detected';
  const hasDirectPhone = !!lead.phone;
  const hasReviews = reviews > 0;
  let evidenceQuality = 4;
  if (hasDirectPhone) evidenceQuality += 2;
  if (hasReviews) evidenceQuality += 2;
  if (hasDirectWebsite) evidenceQuality += 2;

  // 2. Compute Deterministic Mathematical Opportunity Score (0-100)
  // Weighted equation:
  const rawOpportunityScore = Math.round(
    digitalGap * 3.0 +
    businessNeed * 2.0 +
    categoryFit * 1.5 +
    commercialPotential * 1.5 +
    competitorPresence * 1.0 +
    reviewActivity * 1.0
  );
  const opportunityScore = Math.min(100, Math.max(10, rawOpportunityScore));

  // 3. Compute Independent Confidence Score (0-100%)
  // Measures data completeness, source verification, and lack of unknown values
  let confidenceScore = 40; // baseline
  if (hasDirectPhone) confidenceScore += 20;
  if (hasReviews) confidenceScore += 15;
  if (hasDirectWebsite && audit.auditData.technicalDetails?.crawlStatus?.startsWith('http')) {
    confidenceScore += 25; // website crawl succeeded
  } else if (!lead.websiteUrl) {
    confidenceScore += 15; // validated absence from directory
  }
  confidenceScore = Math.min(95, Math.max(25, confidenceScore));

  // 4. What to pitch — built only from failed audit checks (./solutions).
  //    No AI here: an LLM given a handful of yes/no signals invents prices,
  //    timelines and problems the audit never saw.
  const solutions = buildSolutions(audit);
  const report = audit.auditData.websiteAudit;
  const roles = [...new Set(solutions.map((s) => s.role))];
  const complexity: 'Low' | 'Medium' | 'High' = solutions.some((s) => s.estimatedComplexity === 'High')
    ? 'High'
    : solutions.filter((s) => s.estimatedComplexity === 'Medium').length >= 2 || solutions.length >= 5
      ? 'Medium'
      : solutions.length
        ? solutions[0].estimatedComplexity
        : 'Low';

  const reasoning: string[] = [];
  if (audit.websiteExists !== 'detected') {
    reasoning.push('No website was found in the public listing or under the business name.');
  } else if (report && report.blocked) {
    reasoning.push(`The website is online but protected by ${report.blocked}, so it could not be checked automatically.`);
  } else if (report && !report.reachable) {
    reasoning.push(`The website on record does not load (${report.failureReason ?? 'request failed'}).`);
  } else if (report) {
    reasoning.push(`Website audit score ${report.score}/100 (grade ${report.grade}) from ${report.categories.reduce((n, c) => n + c.checksTotal, 0)} checks.`);
    const weakest = [...report.categories].filter((c) => c.checksTotal > 0).sort((x, y) => x.score - y.score).slice(0, 2);
    if (weakest.length) reasoning.push(`Weakest areas: ${weakest.map((c) => `${c.label} ${c.score}/100`).join(', ')}.`);
    const critical = report.issues.filter((i) => i.severity === 'critical').length;
    if (critical) reasoning.push(`${critical} critical problem${critical > 1 ? 's' : ''} found.`);
    if (report.lighthouse?.scores.performance != null) {
      reasoning.push(`Google Lighthouse (mobile): performance ${report.lighthouse.scores.performance}/100.`);
    }
  }
  reasoning.push(`Digital maturity is Level ${currentMaturity} of 4; businesses of this type usually need Level ${targetMaturity}.`);

  const recommendedNextAction: RecommendedNextAction = solutions.length
    ? {
        action: `Share the audit and offer: ${solutions[0].service.toLowerCase()}`,
        channel: lead.phone ? 'whatsapp' : 'email',
        objective: 'Show the owner the specific problems found and how they can be fixed',
        rationale: 'Every point comes from a direct check of their listing and website, so it can be verified.',
      }
    : {
        action: 'No clear problems found — call to ask about their plans',
        channel: lead.phone ? 'call' : 'email',
        objective: 'Learn what the business wants before pitching',
        rationale: 'The audit found nothing significant to fix.',
      };

  const synthesis = {
    primaryOpportunity: solutions[0]?.service ?? 'No significant gaps found',
    secondaryOpportunities: solutions.slice(1, 4).map((s) => s.service),
    recommendedServices: solutions,
    estimatedComplexity: complexity,
    estimatedDuration: 'Set by your team after a call',
    suggestedTeam: roles,
    preliminaryInvestmentRange: 'Quote after a scoping call',
    reasoning,
    recommendedNextAction,
  };

  return {
    opportunityScore,
    confidenceScore,
    dimensions: {
      digitalGap,
      categoryFit,
      reviewActivity,
      marketDensity,
      competitorPresence,
      commercialPotential,
      businessNeed,
      evidenceQuality,
    },
    currentMaturityLevel: currentMaturity,
    targetMaturityLevel: targetMaturity,
    maturityGap,
    primaryOpportunity: synthesis.primaryOpportunity,
    secondaryOpportunities: synthesis.secondaryOpportunities,
    recommendedServices: synthesis.recommendedServices,
    estimatedScope: {
      projectType: synthesis.primaryOpportunity,
      complexity: synthesis.estimatedComplexity,
      duration: synthesis.estimatedDuration,
      suggestedTeam: synthesis.suggestedTeam,
      preliminaryInvestmentRange: synthesis.preliminaryInvestmentRange,
    },
    reasoning: synthesis.reasoning,
    evidence: evidenceList,
    recommendedNextAction: synthesis.recommendedNextAction,
  };
}
