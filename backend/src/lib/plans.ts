/**
 * Plans, seats and account types.
 *
 * There are two kinds of account: a freelancer (one person) and an agency
 * (a team). The kind is not stored separately — it follows from the
 * workspace's plan, so an admin upgrading a freelancer to an agency plan is
 * the whole migration. Seat limits mirror public.workspace_seat_limit()
 * (migration 00017) so the API and the database agree.
 */

export const PLANS = ['free', 'starter', 'agency', 'pro', 'enterprise'] as const;
export type Plan = (typeof PLANS)[number];
export type AccountType = 'freelancer' | 'agency';

/** null = unlimited. */
export const SEAT_LIMITS: Record<Plan, number | null> = {
  free: 1,
  starter: 1,
  agency: 5,
  pro: 25,
  enterprise: null,
};

export const isPlan = (value: unknown): value is Plan =>
  typeof value === 'string' && (PLANS as readonly string[]).includes(value);

export const normalizePlan = (value: unknown): Plan => (isPlan(value) ? value : 'free');

export const seatLimitFor = (plan: unknown): number | null => SEAT_LIMITS[normalizePlan(plan)];

export const accountTypeFor = (plan: unknown): AccountType =>
  seatLimitFor(plan) === 1 ? 'freelancer' : 'agency';

/** The plan a brand-new workspace starts on for the account type picked at sign-up. */
export const defaultPlanFor = (accountType: AccountType | undefined): Plan =>
  accountType === 'agency' ? 'agency' : 'free';

// ── What each plan includes ───────────────────────────────────────────────
// The pricing page (src/pages/PricingPage.tsx) lists exactly these numbers.
// Change one, change the other.

export const PLAN_LABELS: Record<Plan, string> = {
  free: 'Freelancer',
  starter: 'Freelancer Pro',
  agency: 'Agency',
  pro: 'Agency Pro',
  enterprise: 'Enterprise',
};

export interface PlanLimits {
  /** New businesses a workspace may save per calendar month (UTC). null = unlimited. */
  businessesPerMonth: number | null;
  /** AI-written outreach emails and proposals. */
  aiWriting: boolean;
  /**
   * Outreach emails a workspace may send in any rolling 24 hours. Keeps one
   * account from using the shared sending domain as a bulk mailer.
   */
  emailsPerDay: number;
  /** Automatic follow-up emails after the first one (services/sequences.ts). */
  autoFollowUps: boolean;
  /** Replies from businesses caught in the app (services/replies.ts). */
  replyInbox: boolean;
  /** The Results page (funnel, money, by type and city). */
  analytics: boolean;
  /** Changing the lead score criteria (otherwise the default criteria apply). */
  customScoring: boolean;
  /** Saved searches a workspace may keep. */
  savedSearches: number;
}

// Shared by every paid plan; the free plan is the starter kit.
const PAID = { autoFollowUps: true, replyInbox: true, analytics: true, customScoring: true, savedSearches: 30 } as const;

export const PLAN_LIMITS: Record<Plan, PlanLimits> = {
  free: { businessesPerMonth: 50, aiWriting: false, emailsPerDay: 10, autoFollowUps: false, replyInbox: false, analytics: false, customScoring: false, savedSearches: 3 },
  starter: { businessesPerMonth: 500, aiWriting: true, emailsPerDay: 50, ...PAID },
  agency: { businessesPerMonth: 2000, aiWriting: true, emailsPerDay: 150, ...PAID },
  pro: { businessesPerMonth: 10000, aiWriting: true, emailsPerDay: 400, ...PAID },
  enterprise: { businessesPerMonth: null, aiWriting: true, emailsPerDay: 1000, ...PAID },
};

export const limitsFor = (plan: unknown): PlanLimits => PLAN_LIMITS[normalizePlan(plan)];

// ── Prices (PKR) ─────────────────────────────────────────────────────────
// Same numbers as the pricing page. Annual is billed as 12 months at the
// annual monthly rate. Freelancer is free and Enterprise is quoted, so
// neither can be renewed through the app.
export const RENEWABLE_PLANS = ['starter', 'agency', 'pro'] as const;
export type RenewablePlan = (typeof RENEWABLE_PLANS)[number];
export type BillingPeriod = 'monthly' | 'annual';

export const PLAN_PRICES: Record<RenewablePlan, { monthly: number; annualPerMonth: number }> = {
  starter: { monthly: 5000, annualPerMonth: 4500 },
  agency: { monthly: 13500, annualPerMonth: 11500 },
  pro: { monthly: 27500, annualPerMonth: 23000 },
};

export const isRenewablePlan = (value: unknown): value is RenewablePlan =>
  typeof value === 'string' && (RENEWABLE_PLANS as readonly string[]).includes(value);

/** The free Freelancer plan lasts this many days; then the workspace must pay to go on. */
export const FREE_TRIAL_DAYS = 14;
/** Workspaces made before the trial existed count their 14 days from this date. */
export const FREE_TRIAL_COUNTED_FROM = '2026-12-26T00:00:00.000Z';

/** Currency of every plan price, renewal request and payment. */
export const BILLING_CURRENCY = 'PKR';

/** What one period of a plan costs, in PKR. */
export const priceFor = (plan: RenewablePlan, period: BillingPeriod): number =>
  period === 'monthly' ? PLAN_PRICES[plan].monthly : PLAN_PRICES[plan].annualPerMonth * 12;

/** How a user pays: Easypaisa, to the one Easypaisa account the admin sets. */
export const PAYMENT_WALLETS = ['Easypaisa'] as const;
export type PaymentWallet = (typeof PAYMENT_WALLETS)[number];

/** The Easypaisa account that receives every payment, and an optional note for payers. */
export interface PaymentReceiver { number: string; title: string; note: string }
