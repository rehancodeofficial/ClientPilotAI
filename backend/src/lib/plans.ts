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
