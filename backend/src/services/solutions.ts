/**
 * Digital solutions to pitch, built only from what the audit observed.
 *
 * Every suggestion lists the audit findings that justify it (`findings`), so a
 * user can show the owner exactly why. No AI, no estimates: nothing here is
 * suggested unless a check on the business's own listing or website failed.
 * Prices and timelines are left to the agency, which knows its own rates.
 */
import type { BusinessAuditResult } from './audit';
import type { WebsiteAuditIssue, IssueSeverity } from './websiteAudit';

export interface SolutionFinding {
  /** Audit issue id, or a listing-level id such as "no-website". */
  id: string;
  title: string;
  detail: string;
  severity: IssueSeverity;
}

export interface DigitalSolution {
  id: string;
  service: string;
  category: string;
  /** One line: what the audit found, in the owner's terms. */
  detectedProblem: string;
  /** Why it matters — from the most serious finding. */
  reason: string;
  /** What the business gets; qualitative, never a promised number. */
  expectedBenefit: string;
  estimatedComplexity: 'Low' | 'Medium' | 'High';
  /** The concrete fixes, one per finding. */
  deliverables: string[];
  findings: SolutionFinding[];
  priority: number;
  /** Role that usually delivers it, for the scope summary. */
  role: string;
}

interface Package {
  id: string;
  service: string;
  category: string;
  benefit: string;
  role: string;
  /** Name when it depends on what was found; defaults to `service`. */
  title?: (issues: WebsiteAuditIssue[]) => string;
  benefitFor?: (issues: WebsiteAuditIssue[]) => string;
  /** Matches audit issue ids. */
  match: (issueId: string) => boolean;
  /** Complexity when only small fixes are needed vs. when a big one is. */
  complexity: (issues: WebsiteAuditIssue[]) => 'Low' | 'Medium' | 'High';
}

const SEVERITY_WEIGHT: Record<IssueSeverity, number> = { critical: 40, high: 20, medium: 8, low: 3 };
const has = (issues: WebsiteAuditIssue[], ...ids: string[]) => issues.some((i) => ids.includes(i.id));

// Order matters only for issue ownership: an issue belongs to the first
// package that matches it.
const PACKAGES: Package[] = [
  {
    id: 'site-repair',
    service: 'Get the website working again',
    category: 'Web Development',
    benefit: 'Customers who look the business up reach a working site instead of an error.',
    role: 'Web Developer',
    match: (id) => id === 'site-unreachable' || id === 'site-http-error',
    complexity: () => 'Medium',
  },
  {
    id: 'redesign',
    service: 'Mobile-friendly website redesign',
    category: 'Web Design',
    benefit: 'The site works on the phones most local customers use, and looks current.',
    role: 'UI/UX Designer',
    title: (issues) =>
      has(issues, 'design-outdated-markup', 'mobile-no-viewport', 'mobile-no-responsive-css', 'mobile-flash-content')
        ? 'Mobile-friendly website redesign'
        : 'Design polish',
    benefitFor: (issues) =>
      has(issues, 'design-outdated-markup', 'mobile-no-viewport', 'mobile-no-responsive-css', 'mobile-flash-content')
        ? 'The site works on the phones most local customers use, and looks current.'
        : 'A steadier, more consistent look that feels professional.',
    match: (id) =>
      ['design-outdated-markup', 'mobile-no-viewport', 'mobile-no-responsive-css', 'mobile-flash-content', 'mobile-zoom-disabled', 'design-no-navigation', 'design-too-many-fonts', 'design-layout-shift', 'lh-layout-shift'].includes(id),
    complexity: (issues) =>
      has(issues, 'design-outdated-markup', 'mobile-no-viewport', 'mobile-no-responsive-css', 'mobile-flash-content') ? 'High' : 'Low',
  },
  {
    id: 'security',
    service: 'SSL and security fixes',
    category: 'Security',
    benefit: 'No browser warnings, and the site is harder to hijack or deface.',
    role: 'Web Developer',
    match: (id) => id.startsWith('security-') || id === 'lh-best-practices',
    complexity: (issues) => (has(issues, 'security-no-https', 'security-cert-invalid') ? 'Medium' : 'Low'),
  },
  {
    id: 'speed',
    service: 'Speed optimisation',
    category: 'Performance',
    benefit: 'Pages open faster on mobile data, so fewer visitors leave before it loads.',
    role: 'Web Developer',
    match: (id) => id.startsWith('perf-') || id === 'lh-slow-lcp' || id === 'lh-slow-interaction',
    complexity: (issues) => (issues.length >= 4 || has(issues, 'lh-slow-lcp', 'perf-slow-load') ? 'Medium' : 'Low'),
  },
  {
    id: 'booking',
    service: 'Online booking',
    category: 'Web Development',
    benefit: 'Customers can book at any hour without calling.',
    role: 'Web Developer',
    match: (id) => id === 'conv-no-booking',
    complexity: () => 'Medium',
  },
  {
    id: 'ordering',
    service: 'Online ordering',
    category: 'E-commerce',
    benefit: 'Customers can order directly from the website.',
    role: 'Web Developer',
    match: (id) => id === 'conv-no-ordering',
    complexity: () => 'High',
  },
  {
    id: 'enquiries',
    service: 'Contact and enquiry setup (call, WhatsApp, form, map)',
    category: 'Conversion',
    benefit: 'Visitors can call, message or find the shop in one tap, so fewer enquiries are lost.',
    role: 'Web Developer',
    match: (id) => ['conv-no-contact-form', 'conv-no-cta', 'conv-no-click-to-call', 'mobile-no-tel-link', 'conv-no-map'].includes(id),
    complexity: () => 'Low',
  },
  {
    id: 'seo',
    service: 'Local SEO and Google visibility',
    category: 'SEO',
    benefit: 'Google can read and show the business correctly in local searches.',
    role: 'SEO Specialist',
    match: (id) => id.startsWith('seo-') || id === 'content-no-address' || id === 'content-no-hours',
    complexity: (issues) => (issues.length >= 5 || has(issues, 'seo-noindex') ? 'Medium' : 'Low'),
  },
  {
    id: 'content',
    service: 'Content refresh',
    category: 'Content',
    benefit: 'Visitors find the details they need and the site looks maintained.',
    role: 'Content Writer',
    match: (id) => ['content-thin', 'content-no-about', 'content-no-email', 'content-no-privacy', 'content-stale-copyright'].includes(id),
    complexity: () => 'Low',
  },
  {
    id: 'social',
    service: 'Social links and share previews',
    category: 'Social Media',
    benefit: 'Links shared on WhatsApp or Facebook show a proper preview and lead to active profiles.',
    role: 'Web Developer',
    match: (id) => ['content-no-social', 'seo-missing-og', 'design-no-share-image', 'design-no-favicon'].includes(id),
    complexity: () => 'Low',
  },
  {
    id: 'accessibility',
    service: 'Accessibility fixes',
    category: 'Accessibility',
    benefit: 'Easier to read and use for everyone, including older visitors.',
    role: 'Web Developer',
    match: (id) => id.startsWith('a11y-') || id === 'lh-low-accessibility',
    complexity: () => 'Low',
  },
  {
    id: 'analytics',
    service: 'Visitor analytics',
    category: 'Analytics',
    benefit: 'The owner can see how many people visit and where they come from.',
    role: 'Web Developer',
    match: (id) => id === 'conv-no-analytics',
    complexity: () => 'Low',
  },
];

function toFinding(i: WebsiteAuditIssue): SolutionFinding {
  return { id: i.id, title: i.title, detail: i.detail, severity: i.severity };
}

/** Suggestions for one business, most important first. */
export function buildSolutions(audit: BusinessAuditResult): DigitalSolution[] {
  const report = audit.auditData.websiteAudit;

  // No website on record: the only thing the audit can honestly support.
  if (audit.websiteExists !== 'detected') {
    return [
      {
        id: 'new-website',
        service: 'Business website',
        category: 'Web Development',
        detectedProblem: 'No website found for this business',
        reason:
          'No website is recorded in its public listing and none was found under its name, so people searching online cannot learn about it or contact it.',
        expectedBenefit: 'The business can be found online, with its services, location and contact details in one place.',
        estimatedComplexity: 'Medium',
        deliverables: [
          'A mobile-friendly website with services, location map, opening hours and contact details',
          'Click-to-call and WhatsApp buttons',
          'Basic local SEO so Google can show it in searches',
        ],
        findings: [
          {
            id: 'no-website',
            title: 'No website found',
            detail: 'Neither the OpenStreetMap listing nor a check of likely web addresses found a website.',
            severity: 'critical',
          },
        ],
        priority: 100,
        role: 'Web Developer',
      },
    ];
  }

  if (!report) return [];

  const owned = new Set<string>();
  const solutions: DigitalSolution[] = [];

  for (const pkg of PACKAGES) {
    const issues = report.issues.filter((i) => !owned.has(i.id) && pkg.match(i.id));
    if (!issues.length) continue;
    issues.forEach((i) => owned.add(i.id));

    const sorted = [...issues].sort((a, b) => SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity] || b.points - a.points);
    const top = sorted[0];
    const priority = sorted.reduce((sum, i) => sum + SEVERITY_WEIGHT[i.severity], 0);

    solutions.push({
      id: pkg.id,
      service: pkg.title?.(sorted) ?? pkg.service,
      category: pkg.category,
      detectedProblem:
        sorted.length === 1 ? top.title : `${top.title} (+${sorted.length - 1} more finding${sorted.length > 2 ? 's' : ''})`,
      reason:
        pkg.id === 'site-repair'
          ? `${top.detail} We tried three times. Open the site yourself before pitching — it may have been a short outage.`
          : top.detail,
      expectedBenefit: pkg.benefitFor?.(sorted) ?? pkg.benefit,
      estimatedComplexity: pkg.complexity(sorted),
      deliverables: [...new Set(sorted.map((i) => i.recommendation))],
      findings: sorted.map(toFinding),
      priority,
      role: pkg.role,
    });
  }

  return solutions.sort((a, b) => b.priority - a.priority);
}
