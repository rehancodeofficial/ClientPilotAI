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
import { supabaseAdmin } from '../lib/supabase';
import crypto from 'crypto';
import { respondWithError } from '../lib/errors';
import { env } from '../lib/env';
import { accountTypeFor, seatLimitFor } from '../lib/plans';
import { planStatusFor } from '../services/planUsage';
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
