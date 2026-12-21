// ============================================================
// Core Domain Types
// ============================================================

export type PipelineStage = 'discovery' | 'qualified' | 'contacted' | 'client';

/** A project for a client (backend/src/routes/projects.ts). */
export interface ClientProject {
  id: string;
  name: string;
  status: 'planned' | 'in_progress' | 'delivered' | 'cancelled';
  value: number;
  paid: number;
  /** Monthly retainer, 0 if none. */
  monthly: number;
  currency: string;
  dueDate: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmailReply { id: string; from: string; fromName?: string; subject: string; text: string; at: string; auto: boolean }

export interface EmailSequence {
  status: 'active' | 'finished' | 'stopped';
  stopReason?: 'plan' | 'replied' | 'meeting_booked' | 'proposal_sent' | 'won' | 'lost' | 'client' | 'do_not_contact' | 'stopped_by_user' | 'replaced' | 'failed' | null;
  recipient: string;
  subject: string;
  firstSentAt: string;
  steps: { afterDays: number; body: string; sentAt?: string | null; error?: string | null }[];
  nextAt: string | null;
}

export interface LeadNote { id: string; text: string; at: string; by: string | null }

/** What happened after contact (backend/src/routes/followups.ts). */
export type OutcomeType = 'replied' | 'meeting_booked' | 'proposal_sent' | 'won' | 'lost';

export type WebsiteStatus = 'none' | 'outdated' | 'has_website';

export type ScoreBand = 'high' | 'medium' | 'low';

export type BusinessCategory =
  | 'restaurant'
  | 'retail'
  | 'salon'
  | 'clinic'
  | 'auto_service'
  | 'bakery'
  | 'pharmacy'
  | 'tailor'
  | 'cafe'
  | 'gym'
  | 'electronics'
  | 'jewellery'
  | 'real_estate'
  | 'catering';

// ============================================================
// Score Breakdown
// ============================================================

export interface ScoreBreakdown {
  digitalPresenceGap: number; // 0-10
  categoryFit: number; // 0-10
  reviewActivity: number; // 0-10
  marketDensity: number; // 0-10
  competitorPresence: number; // 0-10
}

// ============================================================
// Outreach Message
// ============================================================

export interface OutreachMessage {
  id?: string;
  subject: string;
  body: string;
  followUp?: string;       // Short follow-up email variant
  whatsappBody?: string;   // WhatsApp/short outreach variant
  generatedAt?: string;    // ISO date string
  createdAt?: string;
  status?: 'draft' | 'sent';
  variant?: number;        // 1 or 2 (for "regenerate" toggle)
}

export interface ProgressStep {
  id: string;
  label: string;
  status: 'pending' | 'active' | 'done' | 'error';
}

export interface GoogleListing {
  checkedAt: string;
  notFound?: boolean;
  reason?: string;
  name?: string;
  mapsUrl?: string;
  website?: string;
  phone?: string;
  hours?: string[];
  rating?: number;
  reviewCount?: number;
  businessStatus?: string;
}

// ============================================================
// Lead (core entity)
// ============================================================

export interface Lead {
  id: string;
  name: string;
  category: BusinessCategory;
  address: string;
  city: 'Karachi' | 'Lahore' | 'Islamabad' | 'Rawalpindi' | 'Faisalabad';
  phone?: string;
  rating?: number; // 1.0 - 5.0
  reviewCount?: number;
  websiteStatus: WebsiteStatus;
  websiteUrl?: string; // only if has_website or outdated
  score: number; // 0-100
  scoreBreakdown: ScoreBreakdown;
  pipelineStage: PipelineStage;
  /** When the user saved it to their list; discovered-only businesses have none. */
  savedAt?: string;
  /** Work sold to this business once it became a client. */
  projects?: ClientProject[];
  /** Email replies from the business, newest first (backend/src/services/replies.ts). */
  replies?: EmailReply[];
  /** Automatic follow-up emails after the first one (backend/src/services/sequences.ts). */
  sequence?: EmailSequence;
  /** Notes the team wrote about this business, newest first. */
  notes?: LeadNote[];
  /** Reminder to follow up, when one is set. */
  followUp?: { dueAt: string; note?: string; setAt?: string };
  /** The latest outcome recorded after contact. */
  outcome?: { type: OutcomeType; at: string };
  /** The public audit report link, when one has been made. */
  reportShare?: { token: string; createdAt: string; lastViewedAt?: string; views?: number };
  discoveredAt: string; // ISO date string
  distance?: number; // km from search center
  aiAnalysis: string; // GPT reasoning text
  outreachMessages: OutreachMessage[]; // Outreach message variants
  latitude?: number;
  longitude?: number;

  // --- Lead contact enrichment fields ---
  contactEmail?: string;
  contactPhone?: string;
  website?: string;
  contactSource?: 'osm_tag' | 'website_homepage' | 'website_contact_page' | 'none' | 'manual';
  contactConfidence?: number;
  /**
   * How the website was established. `osm_tag` was mapped by a human,
   * `wikidata` comes from an official-website claim, and `domain_match` is a
   * name-based domain the backend fetched and verified — a strong guess rather
   * than a record, which the UI labels as such.
   */
  websiteSource?: 'osm_tag' | 'wikidata' | 'domain_match' | 'google' | 'manual';
  /** The business's Google listing, looked up on Analyse. */
  google?: GoogleListing;
  /** False when the site did not answer, so its details could not be read. */
  websiteReachable?: boolean;
  socialLinks?: {
    facebook?: string;
    instagram?: string;
    linkedin?: string;
    twitter?: string;
  };

  // --- AI outreach draft fields ---
  outreachSubject?: string;
  outreachBody?: string;
  outreachStatus?: 'draft' | 'approved' | 'sent';
  outreachGeneratedAt?: string;
  outreachSentAt?: string;

  // --- AI proposal draft fields ---
  proposalContent?: string;
  proposalStatus?: 'draft' | 'submitted' | 'reviewed' | 'replied' | 'accepted' | 'rejected';
  proposalGeneratedAt?: string;

  // --- AI/enrichment metadata ---
  lastEnrichmentRunAt?: string;
  lastError?: string | null;
  isPreparing?: boolean;   // transient UI flag — not persisted

  // --- FYP Intelligence Engine fields ---
  audit?: DigitalAudit;
  opportunityAnalysis?: OpportunityAnalysis;
  competitorAnalysis?: CompetitorAnalysisResult;
  outcomeEvents?: OutcomeEvent[];
}



// ============================================================
// Discovery / Search
// ============================================================

// ============================================================
// Pipeline
// ============================================================

// ============================================================
// Dashboard Analytics
// ============================================================

export interface StatCard {
  label: string;
  value: number | string;
  trend: number; // percentage change vs last week, can be negative
  sparkline: number[]; // 7 data points
}

// ============================================================
// App State (zustand)
// ============================================================

export interface FilterState {
  scoreBand: ScoreBand | 'all';
  category: BusinessCategory | 'all';
  pipelineStage: PipelineStage | 'all';
  sortBy: 'score' | 'distance' | 'name' | 'discoveredAt';
  sortOrder: 'asc' | 'desc';
  searchQuery: string;
}

// ============================================================
// Notifications
// ============================================================

export type NotificationType = 'lead' | 'proposal' | 'pipeline' | 'outreach' | 'system';

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  timestamp: string; // ISO date string
  read: boolean;
  leadId?: string;
}

// ============================================================
// Digital Maturity & Evidence Engine Types (FYP Intelligence)
// ============================================================

export type DetectionStatus = 'detected' | 'not_detected' | 'unknown';

export type DigitalMaturityLevel = 0 | 1 | 2 | 3 | 4;

export type EvidenceSource =
  | 'osm'
  | 'website'
  | 'website_crawl'
  | 'competitor_analysis'
  | 'user_input'
  | 'ai_inference';

export interface EvidenceItem {
  id: string;
  type: string;
  description: string;
  source: EvidenceSource;
  confidence: number; // 0 - 100
  timestamp: string;
  isAiInference: boolean;
}

// ─── Website technical audit ──────────────────────────────────────────────────

export type WebsiteGrade = 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';

export type WebsiteAuditCategoryId =
  | 'performance'
  | 'seo'
  | 'security'
  | 'mobile'
  | 'accessibility'
  | 'content'
  | 'conversion'
  | 'design';

export type WebsiteIssueSeverity = 'critical' | 'high' | 'medium' | 'low';

export interface WebsiteAuditIssue {
  id: string;
  category: WebsiteAuditCategoryId;
  severity: WebsiteIssueSeverity;
  title: string;
  detail: string;
  recommendation: string;
  /** Points this issue deducted from its category. */
  points: number;
}

export interface WebsiteAuditCategoryScore {
  category: WebsiteAuditCategoryId;
  label: string;
  score: number;
  weight: number;
  grade: WebsiteGrade;
  checksPassed: number;
  checksTotal: number;
}

export interface WebsiteAuditMetrics {
  ttfbMs: number | null;
  loadMs: number | null;
  htmlBytes: number | null;
  wordCount: number;
  imageCount: number;
  imagesWithAlt: number;
  imagesLazyLoaded: number;
  scriptCount: number;
  blockingScriptCount: number;
  stylesheetCount: number;
  inlineStyleBytes: number;
  internalLinks: number;
  externalLinks: number;
  headingCounts: { h1: number; h2: number; h3: number };
  formCount: number;
  socialLinks: string[];
}

/**
 * The full technical report produced by the backend website audit engine.
 * Every field is an observation, never a model inference.
 */
export interface WebsiteAuditReport {
  url: string;
  finalUrl: string | null;
  reachable: boolean;
  /** Bot-protection service that blocked the automated check; the site is online. */
  blocked?: string | null;
  httpStatus: number | null;
  failureReason: string | null;
  score: number;
  grade: WebsiteGrade;
  verdict: string;
  categories: WebsiteAuditCategoryScore[];
  issues: WebsiteAuditIssue[];
  quickWins: WebsiteAuditIssue[];
  strengths: string[];
  metrics: WebsiteAuditMetrics;
  /** The address first requested, when it only redirected here by script. */
  redirectedFrom?: string | null;
  /** The HTML is filled in by JavaScript; content checks were not run. */
  clientRendered?: boolean;
  certificate?: CertificateInfo | null;
  lighthouse?: LighthouseResult | null;
  checks: Record<string, boolean | number | string | null>;
  technologies: string[];
  checkedAt: string;
  durationMs: number;
}

export interface CertificateInfo {
  valid: boolean;
  error: string | null;
  issuer: string | null;
  validTo: string | null;
  daysLeft: number | null;
}

/** Google Lighthouse (mobile) via PageSpeed Insights — Google's measurements. */
export interface LighthouseResult {
  strategy: 'mobile';
  scores: { performance: number | null; accessibility: number | null; bestPractices: number | null; seo: number | null };
  metrics: { fcpMs: number | null; lcpMs: number | null; tbtMs: number | null; cls: number | null; speedIndexMs: number | null };
  failedAudits: { accessibility: string[]; bestPractices: string[]; seo: string[] };
  screenshot: string | null;
  fetchedAt: string;
}

/** A service to pitch, with the audit findings that justify it. */
export interface DigitalSolution {
  id: string;
  service: string;
  category: string;
  detectedProblem: string;
  reason: string;
  expectedBenefit: string;
  estimatedComplexity: 'Low' | 'Medium' | 'High';
  deliverables: string[];
  findings: Array<{ id: string; title: string; detail: string; severity: WebsiteIssueSeverity }>;
  priority: number;
  role: string;
}

export interface DigitalAudit {
  /**
   * True when this came from the summary lead list, which leaves out `auditData` and
   * `evidence`; the detail panel loads the full row from GET /api/leads/:id.
   */
  summaryOnly?: boolean;
  id?: string;
  leadId: string;
  workspaceId: string;
  websiteExists: DetectionStatus;
  httpsEnabled: DetectionStatus;
  mobileIndicator: DetectionStatus;
  bookingDetected: DetectionStatus;
  orderingDetected: DetectionStatus;
  contactFormDetected: DetectionStatus;
  socialPresenceDetected: DetectionStatus;
  digitalMaturityLevel: DigitalMaturityLevel;
  auditScore: number; // 0 - 100
  auditData: {
    websiteScore: number; // 0 - 100
    discoverabilityScore: number; // 0 - 100
    engagementScore: number; // 0 - 100
    conversionScore: number; // 0 - 100
    informationScore: number; // 0 - 100
    detectedServices: string[];
    technicalDetails?: {
      sslValid?: boolean;
      hasResponsiveMeta?: boolean;
      hasContactForm?: boolean;
      socialLinksCount?: number;
      crawlStatus?: string;
    };
    /** Full technical website report; null when there is no reachable website. */
    websiteAudit?: WebsiteAuditReport | null;
    /** The website's own health score, independent of listing signals. */
    websiteHealthScore?: number | null;
    websiteGrade?: WebsiteGrade | null;
    /** What to pitch, built from failed checks only. */
    solutions?: DigitalSolution[];
  };
  evidence: EvidenceItem[];
  createdAt?: string;
  updatedAt?: string;
}

export interface RecommendedServiceItem {
  service: string;
  category: string;
  detectedProblem: string;
  reason: string;
  expectedBenefit: string;
  estimatedComplexity: 'Low' | 'Medium' | 'High';
  /** Present on analyses made since suggestions are built from audit facts. */
  deliverables?: string[];
  findings?: DigitalSolution['findings'];
}

export interface RecommendedNextAction {
  action: string;
  channel: 'email' | 'whatsapp' | 'call' | 'in_person';
  objective: string;
  rationale: string;
}

export interface OpportunityAnalysis {
  id?: string;
  leadId: string;
  workspaceId: string;
  opportunityScore: number; // 0 - 100
  confidenceScore: number; // 0 - 100%
  dimensions: {
    digitalGap: number; // 0 - 10
    categoryFit: number; // 0 - 10
    reviewActivity: number; // 0 - 10
    marketDensity: number; // 0 - 10
    competitorPresence: number; // 0 - 10
    commercialPotential: number; // 0 - 10
    businessNeed: number; // 0 - 10
    evidenceQuality: number; // 0 - 10
  };
  currentMaturityLevel: DigitalMaturityLevel;
  targetMaturityLevel: DigitalMaturityLevel;
  maturityGap: number;
  primaryOpportunity: string;
  secondaryOpportunities: string[];
  recommendedServices: RecommendedServiceItem[];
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
  createdAt?: string;
  updatedAt?: string;
}

export interface CompetitorPeer {
  id: string;
  name: string;
  address?: string;
  rating?: number;
  reviewCount?: number;
  websiteExists: boolean;
  bookingExists: boolean;
  orderingExists: boolean;
  digitalMaturity: DigitalMaturityLevel;
  distanceKm?: number;
}

export interface CompetitorAnalysisResult {
  id?: string;
  leadId: string;
  workspaceId: string;
  competitors: CompetitorPeer[];
  targetComparison: {
    targetMaturity: DigitalMaturityLevel;
    competitorAvgMaturity: number;
    targetHasBooking: boolean;
    competitorsWithBookingPct: number;
    targetHasWebsite: boolean;
    competitorsWithWebsitePct: number;
  };
  competitiveGaps: string[];
  summary: string;
  createdAt?: string;
}

export type OutcomeEventType =
  | 'discovered'
  | 'audited'
  | 'qualified'
  | 'contacted'
  | 'replied'
  | 'meeting_booked'
  | 'proposal_sent'
  | 'accepted'
  | 'rejected'
  | 'won'
  | 'lost';

export interface OutcomeEvent {
  id: string;
  leadId: string;
  workspaceId: string;
  eventType: OutcomeEventType;
  eventDate: string;
  source: 'user_action' | 'system_pipeline' | 'email_outreach';
  notes?: string;
  createdAt?: string;
}

export interface Proposal {
  id: string;
  leadId: string;
  workspaceId: string;
  title: string;
  content: string;
  status: 'draft' | 'submitted' | 'reviewed' | 'replied' | 'accepted' | 'rejected';
  createdAt: string;
  updatedAt: string;
  leads?: {
    business_name: string;
    category: string;
    address: string;
    city: string;
  };
}

export interface AppState {
  leads: Lead[];
  selectedLeadId: string | null;
  filters: FilterState;
  discoveryResults: Lead[];
  isDiscovering: boolean;
  sidebarCollapsed: boolean;
  darkMode: boolean;
  userRole: 'admin' | 'user' | null;
  userEmail: string | null;
  avatarUrl: string | null;
  workspaceName: string | null;
  proposals: Proposal[];
  notifications: Notification[];

  // Actions
  setLeads: (leads: Lead[]) => void;
  setSelectedLeadId: (id: string | null) => void;
  setFilters: (filters: Partial<FilterState>) => void;
  setDiscoveryResults: (leads: Lead[]) => void;
  setIsDiscovering: (val: boolean) => void;
  toggleSidebar: () => void;
  toggleDarkMode: () => void;
  setUserRole: (role: 'admin' | 'user' | null) => void;
  setUserEmail: (email: string | null) => void;
  setAvatarUrl: (url: string | null) => void;
  setWorkspaceName: (name: string | null) => void;
  updateLeadStage: (id: string, stage: PipelineStage) => void;
  updateLeadOutreach: (id: string, message: OutreachMessage) => void;
  updateLead: (id: string, updates: Partial<Lead>) => void;
  setProposals: (proposals: Proposal[]) => void;
  addProposal: (proposal: Proposal) => void;
  updateProposalStatus: (id: string, status: Proposal['status']) => void;
  deleteProposal: (id: string) => void;
  addNotification: (notification: Omit<Notification, 'id' | 'read' | 'timestamp'>) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  clearNotifications: () => void;
}

