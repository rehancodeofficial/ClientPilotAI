/**
 * Profile and workspace-membership routes.
 *
 *   GET   /api/profile              the signed-in user's profile
 *   PATCH /api/profile              update own display name, timezone, avatar
 *   GET   /api/workspace            the user's workspace
 *   GET   /api/workspace/members    everyone in that workspace
 *
 * These exist because the frontend had no way to read a real identity: profiles
 * carried no email column and the browser (anon key) cannot query auth.users, so
 * SettingsPage displayed invented addresses and ProfilePage's save button
 * resolved a timer and reported success without writing anything.
 *
 * Email is deliberately NOT updatable here. Changing the address of record is an
 * auth-level operation that needs re-verification; doing it behind a profile
 * PATCH would let an account's identity change without confirming the new
 * mailbox.
 */

import { Router } from 'express';
import { z } from 'zod';
import { loadSequenceSettings } from '../services/sequences';
import { supabaseAdmin } from '../lib/supabase';
import crypto from 'crypto';
import { respondWithError } from '../lib/errors';
import { env } from '../lib/env';
import { accountTypeFor, seatLimitFor, limitsFor } from '../lib/plans';
import { planStatusFor, workspacePlan } from '../services/planUsage';
import { findUserByEmail, hashPassword, type CustomAuthMetadata } from '../services/auth';
import { sendEmail } from '../services/email';

const router = Router();

/** Columns added by migration 00015 — absent on an un-migrated database. */
const MIGRATION_HINT =
  'The profiles table is missing columns added by migration 00015. Apply ' +
  'supabase/migrations/00015_hardening_columns_indexes_rls.sql and retry.';

const isMissingColumn = (message: string | undefined): boolean =>
  !!message && /column .* does not exist/i.test(message);

const UpdateProfileSchema = z
  .object({
    full_name: z.string().trim().min(1).max(120).optional(),
    timezone: z.string().trim().max(64).optional(),
    avatar_url: z.string().trim().max(4 * 1024 * 1024).optional().or(z.literal('')),
    phone: z.string().trim().max(32).optional(),
    bio: z.string().trim().max(500).optional(),
    job_title: z.string().trim().max(100).optional(),
  })
  .strict();

/** Resolves the caller's profile, falling back to base columns if migration 00015 has not landed yet. */
async function loadProfile(userId: string) {
  const full = await supabaseAdmin
    .from('profiles')
    .select('id, workspace_id, full_name, email, role, avatar_url, timezone, created_at')
    .eq('id', userId)
    .maybeSingle();

  if (full.error && isMissingColumn(full.error.message)) {
    // Graceful backward compatibility with unmigrated schema
    const base = await supabaseAdmin
      .from('profiles')
      .select('id, workspace_id, full_name, role, created_at')
      .eq('id', userId)
      .maybeSingle();
    return base;
  }
  return full;
}

// ─── GET /api/profile ─────────────────────────────────────────────────────────

router.get('/', async (req, res) => {
  const user = req.user!;
  try {
    const { data, error } = await loadProfile(user.sub);

    if (error) {
      if (isMissingColumn(error.message)) {
        return res.status(500).json({ error: MIGRATION_HINT, code: 'MIGRATION_REQUIRED' });
      }
      throw error;
    }

    if (!data) {
      return res.status(404).json({ error: 'Profile not found', code: 'PROFILE_NOT_FOUND' });
    }

    // The token is the authority on the address; keep the stored copy aligned
    // so a profile created before 00015 backfills on first read.
    if (!(data as any).email && user.email) {
      try {
        await supabaseAdmin.from('profiles').update({ email: user.email }).eq('id', user.sub);
      } catch {
        // Ignored if column does not exist yet
      }
      (data as any).email = user.email;
    }

    res.json({ profile: data });
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/profile');
  }
});

// ─── PATCH /api/profile ───────────────────────────────────────────────────────

router.patch('/', async (req, res) => {
  const user = req.user!;

  const parsed = UpdateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Invalid profile fields',
      code: 'VALIDATION_FAILED',
      details: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }

  const updates: Record<string, unknown> = { ...parsed.data, updated_at: new Date().toISOString() };
  if (updates.avatar_url === '') updates.avatar_url = null;

  // `role` and `workspace_id` are intentionally not accepted: the schema is
  // strict, so a request trying to send them is rejected rather than ignored.
  if (Object.keys(parsed.data).length === 0) {
    return res.status(400).json({ error: 'No fields to update', code: 'EMPTY_UPDATE' });
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .update(updates)
      .eq('id', user.sub)
      .select('id, workspace_id, full_name, email, role, avatar_url, timezone, created_at')
      .maybeSingle();

    if (error) {
      if (isMissingColumn(error.message)) {
        return res.status(500).json({ error: MIGRATION_HINT, code: 'MIGRATION_REQUIRED' });
      }
      throw error;
    }
    if (!data) {
      return res.status(404).json({ error: 'Profile not found', code: 'PROFILE_NOT_FOUND' });
    }

    res.json({ profile: data });
  } catch (err: unknown) {
    respondWithError(res, err, 'PATCH /api/profile');
  }
});

export default router;

// ─── Workspace routes ─────────────────────────────────────────────────────────
//
//   GET    /api/workspace                 workspace + plan, seats, account type
//   PATCH  /api/workspace                 rename (owner only). The plan is NOT
//                                         settable here: plans are granted by an
//                                         admin via /api/admin/workspaces/:id/plan.
//   GET    /api/workspace/members         everyone in the workspace
//   POST   /api/workspace/members         owner adds a teammate (agency plans, within seats)
//   DELETE /api/workspace/members/:id     owner removes a teammate

export const workspaceRouter = Router();

async function loadWorkspaceForUser(userId: string) {
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('workspace_id')
    .eq('id', userId)
    .maybeSingle();

  if (!profile?.workspace_id) return null;

  const { data: workspace, error } = await supabaseAdmin
    .from('workspaces')
    .select('id, name, owner_id, plan, created_at')
    .eq('id', profile.workspace_id)
    .maybeSingle();

  if (error) throw error;
  return workspace;
}

async function countSeats(workspaceId: string): Promise<number> {
  const { count, error } = await supabaseAdmin
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId);
  if (error) throw error;
  return count ?? 0;
}

// ─── Agency profile ───────────────────────────────────────────────────────────
//   GET /api/workspace/agency   what the agency offers and how prospects reach it
//   PUT /api/workspace/agency   owner only
// Kept in workspaces.settings.agency (column from migration 00015, live).
// Service ids match the industry catalog (src/lib/industrySolutions.ts) so the lead
// panel can mark "you offer this"; custom services use any other id.
const agencySchema = z.object({
  displayName: z.string().trim().max(120).default(''),
  tagline: z.string().trim().max(200).default(''),
  whatsapp: z.string().trim().max(30).regex(/^[+\d\s()-]*$/, 'Use digits, spaces and + only').default(''),
  website: z.string().trim().max(200).url().or(z.literal('')).default(''),
  bookingUrl: z.string().trim().max(300).url().or(z.literal('')).default(''),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('USD'),
  services: z.array(z.object({
    id: z.string().trim().min(1).max(60),
    name: z.string().trim().min(1).max(120),
    priceFrom: z.number().nonnegative().max(10_000_000).nullable().default(null),
  })).max(60).default([]),
});
export type AgencyProfile = z.infer<typeof agencySchema>;

export async function loadAgencyProfile(workspaceId: string): Promise<AgencyProfile> {
  const { data } = await supabaseAdmin.from('workspaces').select('settings').eq('id', workspaceId).maybeSingle();
  const parsed = agencySchema.safeParse((data?.settings as Record<string, unknown> | null)?.agency ?? {});
  return parsed.success ? parsed.data : agencySchema.parse({});
}

workspaceRouter.get('/agency', async (req, res) => {
  try {
    const workspace = await loadWorkspaceForUser(req.user!.sub);
    if (!workspace) return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    res.json({ agency: await loadAgencyProfile(workspace.id), canEdit: workspace.owner_id === req.user!.sub });
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/workspace/agency');
  }
});

workspaceRouter.put('/agency', async (req, res) => {
  try {
    const workspace = await loadWorkspaceForUser(req.user!.sub);
    if (!workspace) return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    if (workspace.owner_id !== req.user!.sub) {
      return res.status(403).json({ error: 'Only the workspace owner can change the agency profile.', code: 'NOT_OWNER' });
    }
    const parsed = agencySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return res.status(400).json({ error: `${first.path.join('.') || 'profile'}: ${first.message}`, code: 'INVALID_AGENCY' });
    }
    // Read-modify-write of the settings object, keeping any other keys in it.
    const { data: row, error: readError } = await supabaseAdmin.from('workspaces').select('settings').eq('id', workspace.id).maybeSingle();
    if (readError) throw readError;
    const settings = { ...((row?.settings as Record<string, unknown>) || {}), agency: parsed.data };
    const { error } = await supabaseAdmin.from('workspaces').update({ settings }).eq('id', workspace.id);
    if (error) throw error;
    res.json({ agency: parsed.data, canEdit: true });
  } catch (err: unknown) {
    respondWithError(res, err, 'PUT /api/workspace/agency');
  }
});

// ─── Lead score criteria ─────────────────────────────────────────────────────
//   GET /api/workspace/scoring   the criteria and weights (null = app defaults)
//   PUT /api/workspace/scoring   owner only; null resets to defaults
// Kept in workspaces.settings.scoring. The score itself is computed in the app
// (src/lib/leadScore.ts) from these, so changing them re-ranks every lead at once.
const CRITERION_IDS = [
  'noWebsite', 'websiteProblems', 'missingBookingOrdering', 'notMobileOrSecure', 'noSocial',
  'reachable', 'busyBusiness', 'priorityCategory', 'youBuildIt',
] as const;
const scoringSchema = z.object({
  criteria: z.object(Object.fromEntries(CRITERION_IDS.map((id) => [id, z.object({
    enabled: z.boolean(),
    weight: z.number().int().min(0).max(10),
  })])) as Record<(typeof CRITERION_IDS)[number], z.ZodObject<{ enabled: z.ZodBoolean; weight: z.ZodNumber }>>),
  priorityCategories: z.array(z.string().trim().min(1).max(40)).max(30),
}).nullable();

workspaceRouter.get('/scoring', async (req, res) => {
  try {
    const workspace = await loadWorkspaceForUser(req.user!.sub);
    if (!workspace) return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    const { data } = await supabaseAdmin.from('workspaces').select('settings').eq('id', workspace.id).maybeSingle();
    const parsed = scoringSchema.safeParse((data?.settings as Record<string, unknown> | null)?.scoring ?? null);
    // Without the feature the default criteria apply, even if custom ones were saved before.
    const allowed = limitsFor(await workspacePlan(workspace.id)).customScoring;
    res.json({ scoring: allowed && parsed.success ? parsed.data : null, canEdit: allowed && workspace.owner_id === req.user!.sub, locked: !allowed });
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/workspace/scoring');
  }
});

workspaceRouter.put('/scoring', async (req, res) => {
  try {
    const workspace = await loadWorkspaceForUser(req.user!.sub);
    if (!workspace) return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    if (workspace.owner_id !== req.user!.sub) {
      return res.status(403).json({ error: 'Only the workspace owner can change how leads are scored.', code: 'NOT_OWNER' });
    }
    if (!limitsFor(await workspacePlan(workspace.id)).customScoring) {
      return res.status(403).json({ error: 'Your own scoring criteria are part of the paid plans. Upgrade to change them.', code: 'PLAN_FEATURE_LOCKED' });
    }
    const parsed = scoringSchema.safeParse(req.body?.scoring ?? null);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return res.status(400).json({ error: `${first.path.join('.') || 'scoring'}: ${first.message}`, code: 'INVALID_SCORING' });
    }
    const { data: row, error: readError } = await supabaseAdmin.from('workspaces').select('settings').eq('id', workspace.id).maybeSingle();
    if (readError) throw readError;
    const settings = { ...((row?.settings as Record<string, unknown>) || {}) };
    if (parsed.data) settings.scoring = parsed.data; else delete settings.scoring;
    const { error } = await supabaseAdmin.from('workspaces').update({ settings }).eq('id', workspace.id);
    if (error) throw error;
    res.json({ scoring: parsed.data, canEdit: true });
  } catch (err: unknown) {
    respondWithError(res, err, 'PUT /api/workspace/scoring');
  }
});

// ─── Saved searches (Find page) ──────────────────────────────────────────────
//   GET /api/workspace/saved-searches   any member
//   PUT /api/workspace/saved-searches   any member; replaces the list (max 30)
// Kept in workspaces.settings.savedSearches, shared by the team.
const savedSearchSchema = z.array(z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(80),
  place: z.string().trim().max(160),
  center: z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]),
  radius: z.number().min(0.5).max(50),
  types: z.array(z.string().trim().min(1).max(60)).max(30),
  custom: z.string().trim().max(80).default(''),
  createdAt: z.string().max(40),
  lastRunAt: z.string().max(40).nullable().default(null),
})).max(30);

workspaceRouter.get('/saved-searches', async (req, res) => {
  try {
    const workspace = await loadWorkspaceForUser(req.user!.sub);
    if (!workspace) return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    const { data } = await supabaseAdmin.from('workspaces').select('settings').eq('id', workspace.id).maybeSingle();
    const parsed = savedSearchSchema.safeParse((data?.settings as Record<string, unknown> | null)?.savedSearches ?? []);
    res.json({ searches: parsed.success ? parsed.data : [] });
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/workspace/saved-searches');
  }
});

workspaceRouter.put('/saved-searches', async (req, res) => {
  try {
    const workspace = await loadWorkspaceForUser(req.user!.sub);
    if (!workspace) return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    const parsed = savedSearchSchema.safeParse(req.body?.searches ?? null);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return res.status(400).json({ error: `${first.path.join('.') || 'searches'}: ${first.message}`, code: 'INVALID_SAVED_SEARCHES' });
    }
    const maxSearches = limitsFor(await workspacePlan(workspace.id)).savedSearches;
    if (parsed.data.length > maxSearches) {
      return res.status(403).json({ error: `Your plan keeps up to ${maxSearches} saved searches. Remove one or upgrade for more.`, code: 'PLAN_FEATURE_LOCKED' });
    }
    const { data: row, error: readError } = await supabaseAdmin.from('workspaces').select('settings').eq('id', workspace.id).maybeSingle();
    if (readError) throw readError;
    const settings = { ...((row?.settings as Record<string, unknown>) || {}), savedSearches: parsed.data };
    const { error } = await supabaseAdmin.from('workspaces').update({ settings }).eq('id', workspace.id);
    if (error) throw error;
    res.json({ searches: parsed.data });
  } catch (err: unknown) {
    respondWithError(res, err, 'PUT /api/workspace/saved-searches');
  }
});

// ─── Automatic follow-up defaults ────────────────────────────────────────────
//   GET /api/workspace/follow-up-sequence   any member
//   PUT /api/workspace/follow-up-sequence   owner only
workspaceRouter.get('/follow-up-sequence', async (req, res) => {
  try {
    const workspace = await loadWorkspaceForUser(req.user!.sub);
    if (!workspace) return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    res.json({ sequence: await loadSequenceSettings(workspace.id), canEdit: workspace.owner_id === req.user!.sub });
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/workspace/follow-up-sequence');
  }
});

const sequenceSettingsSchema = z.object({
  enabled: z.boolean(),
  days: z.array(z.number().int().min(1).max(60)).min(1).max(3)
    .refine((d) => d.every((x, i) => i === 0 || x > d[i - 1]), 'Each follow-up must come after the one before'),
});

workspaceRouter.put('/follow-up-sequence', async (req, res) => {
  try {
    const workspace = await loadWorkspaceForUser(req.user!.sub);
    if (!workspace) return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    if (workspace.owner_id !== req.user!.sub) {
      return res.status(403).json({ error: 'Only the workspace owner can change follow-up settings.', code: 'NOT_OWNER' });
    }
    if (!limitsFor(await workspacePlan(workspace.id)).autoFollowUps) {
      return res.status(403).json({ error: 'Automatic follow-ups are part of the paid plans. Upgrade to turn them on.', code: 'PLAN_FEATURE_LOCKED' });
    }
    const parsed = sequenceSettingsSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return res.status(400).json({ error: `${first.path.join('.') || 'settings'}: ${first.message}`, code: 'INVALID_SEQUENCE_SETTINGS' });
    }
    const { data: row, error: readError } = await supabaseAdmin.from('workspaces').select('settings').eq('id', workspace.id).maybeSingle();
    if (readError) throw readError;
    const settings = { ...((row?.settings as Record<string, unknown>) || {}), followUpSequence: parsed.data };
    const { error } = await supabaseAdmin.from('workspaces').update({ settings }).eq('id', workspace.id);
    if (error) throw error;
    res.json({ sequence: parsed.data, canEdit: true });
  } catch (err: unknown) {
    respondWithError(res, err, 'PUT /api/workspace/follow-up-sequence');
  }
});

/** The workspace's plan, what it includes and this month's usage. */
workspaceRouter.get('/plan', async (req, res) => {
  try {
    const workspace = await loadWorkspaceForUser(req.user!.sub);
    if (!workspace) return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    res.json(await planStatusFor(workspace.id));
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/workspace/plan');
  }
});

workspaceRouter.get('/', async (req, res) => {
  const user = req.user!;
  try {
    const workspace = await loadWorkspaceForUser(user.sub);
    if (!workspace) {
      return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    }

    const seatsUsed = await countSeats(workspace.id);
    res.json({
      workspace: {
        ...workspace,
        accountType: accountTypeFor(workspace.plan),
        seatLimit: seatLimitFor(workspace.plan),
        seatsUsed,
      },
      isOwner: workspace.owner_id === user.sub,
    });
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/workspace');
  }
});

workspaceRouter.patch('/', async (req, res) => {
  const user = req.user!;
  try {
    const workspace = await loadWorkspaceForUser(user.sub);
    if (!workspace) {
      return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    }
    if (workspace.owner_id !== user.sub) {
      return res.status(403).json({ error: 'Only the workspace owner can change workspace settings.', code: 'NOT_OWNER' });
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
    if (!name) {
      return res.status(400).json({ error: 'A workspace name is required.' });
    }

    const { data, error } = await supabaseAdmin
      .from('workspaces')
      .update({ name })
      .eq('id', workspace.id)
      .select('id, name, owner_id, plan, created_at')
      .maybeSingle();

    if (error) throw error;
    res.json({ workspace: data });
  } catch (err: unknown) {
    respondWithError(res, err, 'PATCH /api/workspace');
  }
});

/**
 * Workspace member list with real addresses.
 *
 * Served from the backend because the email lives on a row the anon client
 * cannot reach reliably, and because `last_sign_in_at` comes from auth.users,
 * which only the service role can read.
 */
workspaceRouter.get('/members', async (req, res) => {
  const user = req.user!;
  try {
    const workspace = await loadWorkspaceForUser(user.sub);
    if (!workspace) {
      return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    }

    const { data: members, error } = await supabaseAdmin
      .from('profiles')
      .select('id, full_name, email, role, created_at')
      .eq('workspace_id', workspace.id)
      .order('created_at', { ascending: true });

    if (error) {
      if (isMissingColumn(error.message)) {
        return res.status(500).json({ error: MIGRATION_HINT, code: 'MIGRATION_REQUIRED' });
      }
      throw error;
    }

    // Enrich with last sign-in, which lives on auth.users.
    const enriched = await Promise.all(
      (members ?? []).map(async (member) => {
        const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(member.id);
        return {
          ...member,
          email: member.email ?? authUser?.user?.email ?? null,
          last_sign_in_at: authUser?.user?.last_sign_in_at ?? null,
          is_owner: member.id === workspace.owner_id,
        };
      })
    );

    res.json({ members: enriched });
  } catch (err: unknown) {
    respondWithError(res, err, 'GET /api/workspace/members');
  }
});

const AddMemberSchema = z
  .object({
    fullName: z.string().trim().min(1, 'Name is required').max(100),
    email: z.string().trim().toLowerCase().email('Invalid email address').max(255),
    password: z.string().min(8, 'Temporary password must be at least 8 characters').max(128),
  })
  .strict();

/**
 * Adds a teammate to an agency workspace.
 *
 * The owner sets a temporary password and shares it; the teammate signs in at
 * /login and can change it from their profile. The account is created already
 * verified because the owner vouches for the address.
 *
 * The on-signup trigger gives every new auth user their own workspace, so the
 * new profile is moved into the agency's workspace and that empty workspace is
 * deleted.
 */
workspaceRouter.post('/members', async (req, res) => {
  const user = req.user!;
  if (user.is_demo) {
    return res.status(403).json({ error: 'Team members cannot be added in the demo.', code: 'DEMO' });
  }

  const parsed = AddMemberSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input', code: 'VALIDATION_FAILED' });
  }
  const { fullName, email, password } = parsed.data;

  try {
    const workspace = await loadWorkspaceForUser(user.sub);
    if (!workspace) {
      return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    }
    if (workspace.owner_id !== user.sub) {
      return res.status(403).json({ error: 'Only the workspace owner can add team members.', code: 'NOT_OWNER' });
    }
    if (accountTypeFor(workspace.plan) !== 'agency') {
      return res.status(403).json({
        error: 'Freelancer plans are for one person. Upgrade to an agency plan to add team members.',
        code: 'PLAN_SINGLE_SEAT',
      });
    }

    const limit = seatLimitFor(workspace.plan);
    const used = await countSeats(workspace.id);
    if (limit !== null && used >= limit) {
      return res.status(409).json({
        error: `All ${limit} seats on your ${workspace.plan} plan are in use. Remove a member or upgrade your plan.`,
        code: 'SEATS_EXCEEDED',
      });
    }

    const existing = await findUserByEmail(email);
    if (existing.user) {
      return res.status(409).json({ error: 'An account with this email already exists.', code: 'EMAIL_EXISTS' });
    }

    const customAuth: CustomAuthMetadata = {
      password_hash: await hashPassword(password),
      email_verified: true,
      is_active: true,
      full_name: fullName,
      role: 'user',
      account_type: 'agency',
      otp_hash: null,
      otp_consumed: true,
      welcome_email_sent: false,
    };

    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: crypto.randomBytes(32).toString('hex'),
      email_confirm: true,
      user_metadata: { full_name: fullName, account_type: 'agency', custom_auth: customAuth, invited_by: user.sub },
    });
    if (createError || !created?.user) {
      throw new Error(createError?.message || 'Could not create the team member account');
    }
    const memberId = created.user.id;

    // Move the profile the signup trigger created into this workspace.
    const { error: moveError } = await supabaseAdmin
      .from('profiles')
      .upsert(
        { id: memberId, workspace_id: workspace.id, role: 'user', full_name: fullName, email },
        { onConflict: 'id' }
      );
    if (moveError) {
      await supabaseAdmin.auth.admin.deleteUser(memberId);
      throw moveError;
    }

    // Drop the empty workspace the trigger made for them.
    await supabaseAdmin.from('workspaces').delete().eq('owner_id', memberId).neq('id', workspace.id);

    // Best effort: tell them they were added. The owner shares the password.
    try {
      await sendEmail({
        to: email,
        subject: `You've been added to ${workspace.name} on ClientPilot AI`,
        text: `Hi ${fullName},\n\nYou've been added to the ${workspace.name} workspace on ClientPilot AI. Sign in at ${env.frontendUrl || 'https://clientpilotai.rehanhussain.dev'}/login with this email and the temporary password your workspace owner gave you, then change it from your profile.\n`,
        html: `<p>Hi ${escapeHtml(fullName)},</p><p>You've been added to the <strong>${escapeHtml(workspace.name)}</strong> workspace on ClientPilot AI.</p><p>Sign in with this email and the temporary password your workspace owner gave you, then change it from your profile.</p>`,
      });
    } catch (mailErr) {
      console.warn('[Workspace] Member notification email failed (non-fatal):', mailErr instanceof Error ? mailErr.message : mailErr);
    }

    res.status(201).json({
      member: { id: memberId, full_name: fullName, email, role: 'user', created_at: new Date().toISOString(), last_sign_in_at: null, is_owner: false },
    });
  } catch (err: unknown) {
    respondWithError(res, err, 'POST /api/workspace/members');
  }
});

workspaceRouter.delete('/members/:id', async (req, res) => {
  const user = req.user!;
  const memberId = req.params.id;

  try {
    const workspace = await loadWorkspaceForUser(user.sub);
    if (!workspace) {
      return res.status(404).json({ error: 'No workspace found', code: 'NO_WORKSPACE' });
    }
    if (workspace.owner_id !== user.sub) {
      return res.status(403).json({ error: 'Only the workspace owner can remove team members.', code: 'NOT_OWNER' });
    }
    if (memberId === workspace.owner_id) {
      return res.status(400).json({ error: 'The workspace owner cannot be removed.', code: 'OWNER' });
    }

    const { data: member } = await supabaseAdmin
      .from('profiles')
      .select('id, role')
      .eq('id', memberId)
      .eq('workspace_id', workspace.id)
      .maybeSingle();
    if (!member) {
      return res.status(404).json({ error: 'Member not found in this workspace.' });
    }
    if (member.role === 'admin') {
      return res.status(403).json({ error: 'Platform admins cannot be removed here.' });
    }

    // Leads they were assigned to stay in the workspace (assigned_to is SET NULL).
    const { error } = await supabaseAdmin.auth.admin.deleteUser(memberId);
    if (error) throw error;

    res.json({ removed: memberId });
  } catch (err: unknown) {
    respondWithError(res, err, 'DELETE /api/workspace/members/:id');
  }
});

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
