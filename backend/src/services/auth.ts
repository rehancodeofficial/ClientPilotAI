import bcrypt from 'bcrypt';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { createClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '../lib/supabase';
import { env } from '../lib/env';
import { defaultPlanFor } from '../lib/plans';
import { sendEmail, getOtpEmailTemplate, getWelcomeEmailTemplate, getPasswordResetEmailTemplate } from './email';

const BCRYPT_ROUNDS = 12;
const OTP_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const MAX_VERIFICATION_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

export interface CustomAuthMetadata {
  password_hash: string;
  email_verified: boolean;
  is_active: boolean;
  full_name: string;
  role: 'admin' | 'user' | 'client';
  account_type?: 'agency' | 'freelancer';
  otp_hash?: string | null;
  otp_expires_at?: number | null;
  otp_attempts?: number;
  otp_last_sent_at?: number | null;
  otp_consumed?: boolean;
  welcome_email_sent?: boolean;
  reset_hash?: string | null;
  reset_expires_at?: number | null;
  reset_attempts?: number;
  reset_consumed?: boolean;
}

export function generateCryptoOtp(): string {
  // Generate cryptographically secure random integer between 0 and 999999
  const randomInt = crypto.randomInt(0, 1000000);
  return randomInt.toString().padStart(6, '0');
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export async function comparePassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export async function hashOtp(otp: string): Promise<string> {
  return bcrypt.hash(otp, 10);
}

export async function verifyOtpHash(otp: string, hash: string): Promise<boolean> {
  return bcrypt.compare(otp, hash);
}

export function createAuthSessionToken(user: { id: string; email: string; role: string; fullName?: string; workspaceId?: string }): {
  token: string;
  expiresIn: number;
} {
  const secret = env.supabaseJwtSecret;
  if (!secret) {
    throw new Error('Server misconfigured: SUPABASE_JWT_SECRET is missing');
  }

  const payload = {
    sub: user.id,
    email: user.email,
    role: 'authenticated',
    app_metadata: { role: user.role },
    user_metadata: { full_name: user.fullName || '' },
    workspace_id: user.workspaceId,
    aud: 'authenticated',
    iss: 'clientpilot-custom-auth',
  };

  const token = jwt.sign(payload, secret, {
    expiresIn: SESSION_TTL_SECONDS,
  });

  return { token, expiresIn: SESSION_TTL_SECONDS };
}

/**
 * Finds user by normalized email.
 */
export async function findUserByEmail(email: string) {
  const normalized = email.trim().toLowerCase();
  
  // 1. Check profiles table first (indexed and fast)
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('id, workspace_id, full_name, email, role')
    .eq('email', normalized)
    .maybeSingle();

  if (profile) {
    const { data: authData } = await supabaseAdmin.auth.admin.getUserById(profile.id);
    return {
      user: authData?.user || null,
      profile,
    };
  }

  // 2. Scan auth users if profile was not matched
  const { data: listData } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const authUser = listData?.users?.find((u) => u.email?.toLowerCase() === normalized);

  if (authUser) {
    const { data: prof } = await supabaseAdmin
      .from('profiles')
      .select('id, workspace_id, full_name, email, role')
      .eq('id', authUser.id)
      .maybeSingle();

    return {
      user: authUser,
      profile: prof || null,
    };
  }

  return { user: null, profile: null };
}

/**
 * Register a new user with pending verification and send OTP via Resend.
 */
export async function registerUser({
  fullName,
  email,
  password,
  accountType = 'agency',
}: {
  fullName: string;
  email: string;
  password: string;
  accountType?: 'agency' | 'freelancer';
}) {
  const normalizedEmail = email.trim().toLowerCase();
  const existing = await findUserByEmail(normalizedEmail);

  if (existing.user) {
    const customAuth = existing.user.user_metadata?.custom_auth as CustomAuthMetadata | undefined;
    if (customAuth?.email_verified) {
      const err = new Error('An account with this email address already exists.');
      (err as any).code = 'EMAIL_EXISTS';
      throw err;
    }

    // Pending unverified user — update password and dispatch a fresh OTP
    const otp = generateCryptoOtp();
    const otpHash = await hashOtp(otp);
    const passwordHash = await hashPassword(password);

    const updatedAuth: CustomAuthMetadata = {
      ...customAuth,
      password_hash: passwordHash,
      email_verified: false,
      is_active: false,
      full_name: fullName.trim(),
      role: 'user',
      account_type: accountType,
      otp_hash: otpHash,
      otp_expires_at: Date.now() + OTP_EXPIRY_MS,
      otp_attempts: 0,
      otp_last_sent_at: Date.now(),
      otp_consumed: false,
      welcome_email_sent: false,
    };

    await supabaseAdmin.auth.admin.updateUserById(existing.user.id, {
      user_metadata: {
        ...existing.user.user_metadata,
        full_name: fullName.trim(),
        custom_auth: updatedAuth,
      },
    });

    // Send OTP via Resend
    const { html, text } = getOtpEmailTemplate(otp, fullName);
    await sendEmail({
      to: normalizedEmail,
      subject: 'Verify your ClientPilot AI account',
      html,
      text,
    });

    return {
      userId: existing.user.id,
      email: normalizedEmail,
      verificationRequired: true,
      expiresIn: OTP_EXPIRY_MS / 1000,
    };
  }

  // Create new user in Supabase auth
  const otp = generateCryptoOtp();
  const otpHash = await hashOtp(otp);
  const passwordHash = await hashPassword(password);

  const initialAuth: CustomAuthMetadata = {
    password_hash: passwordHash,
    email_verified: false,
    is_active: false,
    full_name: fullName.trim(),
    role: 'user',
    account_type: accountType,
    otp_hash: otpHash,
    otp_expires_at: Date.now() + OTP_EXPIRY_MS,
    otp_attempts: 0,
    otp_last_sent_at: Date.now(),
    otp_consumed: false,
    welcome_email_sent: false,
  };

  const randomPassword = crypto.randomBytes(32).toString('hex');
  const { data: newUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
    email: normalizedEmail,
    password: randomPassword,
    email_confirm: true,
    user_metadata: {
      full_name: fullName.trim(),
      account_type: accountType,
      custom_auth: initialAuth,
    },
  });

  if (createError || !newUser?.user) {
    console.error('[Auth] Failed to create user:', createError);
    throw new Error(createError?.message || 'Could not create account');
  }

  // Send OTP via Resend
  const { html, text } = getOtpEmailTemplate(otp, fullName);
  await sendEmail({
    to: normalizedEmail,
    subject: 'Verify your ClientPilot AI account',
    html,
    text,
  });

  return {
    userId: newUser.user.id,
    email: normalizedEmail,
    verificationRequired: true,
    expiresIn: OTP_EXPIRY_MS / 1000,
  };
}

/**
 * Verify OTP and activate account. Idempotently dispatches welcome email.
 */
export async function verifyEmailOtp({
  email,
  otp,
}: {
  email: string;
  otp: string;
}) {
  const normalizedEmail = email.trim().toLowerCase();
  const { user, profile } = await findUserByEmail(normalizedEmail);

  if (!user) {
    const err = new Error('Invalid verification code or email.');
    (err as any).code = 'INVALID_OTP';
    throw err;
  }

  const customAuth = user.user_metadata?.custom_auth as CustomAuthMetadata | undefined;
  if (!customAuth) {
    const err = new Error('No pending verification found for this account.');
    (err as any).code = 'NO_CHALLENGE';
    throw err;
  }

  if (customAuth.email_verified && customAuth.is_active) {
    // Already verified: issue session directly
    const session = createAuthSessionToken({
      id: user.id,
      email: normalizedEmail,
      role: profile?.role || 'user',
      fullName: customAuth.full_name || profile?.full_name,
      workspaceId: profile?.workspace_id,
    });

    return {
      verified: true,
      alreadyVerified: true,
      token: session.token,
      expiresIn: session.expiresIn,
      user: {
        id: user.id,
        email: normalizedEmail,
        fullName: customAuth.full_name || profile?.full_name,
        role: profile?.role || 'user',
      },
    };
  }

  if (customAuth.otp_consumed) {
    const err = new Error('This verification code has already been used.');
    (err as any).code = 'OTP_ALREADY_USED';
    throw err;
  }

  if (!customAuth.otp_expires_at || Date.now() > customAuth.otp_expires_at) {
    const err = new Error('Verification code has expired. Please request a new one.');
    (err as any).code = 'OTP_EXPIRED';
    throw err;
  }

  const attempts = customAuth.otp_attempts || 0;
  if (attempts >= MAX_VERIFICATION_ATTEMPTS) {
    const err = new Error('Maximum verification attempts exceeded. Please request a new code.');
    (err as any).code = 'MAX_ATTEMPTS_EXCEEDED';
    throw err;
  }

  if (!customAuth.otp_hash) {
    const err = new Error('No active verification code found.');
    (err as any).code = 'NO_OTP';
    throw err;
  }

  const isMatch = await verifyOtpHash(otp.trim(), customAuth.otp_hash);
  if (!isMatch) {
    const nextAttempts = attempts + 1;
    await supabaseAdmin.auth.admin.updateUserById(user.id, {
      user_metadata: {
        ...user.user_metadata,
        custom_auth: {
          ...customAuth,
          otp_attempts: nextAttempts,
        },
      },
    });

    const err = new Error(
      nextAttempts >= MAX_VERIFICATION_ATTEMPTS
        ? 'Maximum attempts exceeded. Please request a new code.'
        : `Incorrect verification code. ${MAX_VERIFICATION_ATTEMPTS - nextAttempts} attempts remaining.`
    );
    (err as any).code = 'INVALID_OTP';
    throw err;
  }

  // Valid verification: activate account
  const updatedAuth: CustomAuthMetadata = {
    ...customAuth,
    email_verified: true,
    is_active: true,
    otp_consumed: true,
    otp_hash: null,
  };

  await supabaseAdmin.auth.admin.updateUserById(user.id, {
    user_metadata: {
      ...user.user_metadata,
      custom_auth: updatedAuth,
    },
  });

  // Ensure workspace exists
  let workspaceId = profile?.workspace_id;
  if (!workspaceId) {
    const { data: prof } = await supabaseAdmin
      .from('profiles')
      .select('workspace_id, role')
      .eq('id', user.id)
      .maybeSingle();

    workspaceId = prof?.workspace_id;
  }

  // First verification: put the new workspace on the plan matching the account
  // type chosen at sign-up. Only a workspace this user owns and that is still on
  // the default plan is touched, so an invited member or a plan an admin already
  // granted is never overwritten.
  if (workspaceId) {
    const targetPlan = defaultPlanFor(customAuth.account_type);
    if (targetPlan !== 'free') {
      const { error: planError } = await supabaseAdmin
        .from('workspaces')
        .update({ plan: targetPlan })
        .eq('id', workspaceId)
        .eq('owner_id', user.id)
        .eq('plan', 'free');
      if (planError) console.error('[Auth] Could not set initial plan (non-fatal):', planError.message);
    }
  }

  // Idempotent welcome email dispatch
  if (!customAuth.welcome_email_sent) {
    try {
      const { html, text } = getWelcomeEmailTemplate(customAuth.full_name);
      await sendEmail({
        to: normalizedEmail,
        subject: 'Welcome to ClientPilot AI!',
        html,
        text,
      });

      await supabaseAdmin.auth.admin.updateUserById(user.id, {
        user_metadata: {
          ...user.user_metadata,
          custom_auth: {
            ...updatedAuth,
            welcome_email_sent: true,
          },
        },
      });
    } catch (err) {
      console.error('[Auth] Welcome email send error (non-fatal):', err);
    }
  }

  const session = createAuthSessionToken({
    id: user.id,
    email: normalizedEmail,
    role: profile?.role || 'user',
    fullName: customAuth.full_name || profile?.full_name,
    workspaceId,
  });

  return {
    verified: true,
    token: session.token,
    expiresIn: session.expiresIn,
    user: {
      id: user.id,
      email: normalizedEmail,
      fullName: customAuth.full_name || profile?.full_name,
      role: profile?.role || 'user',
    },
  };
}

/**
 * Resend OTP with 60-second cooldown and rate limiting.
 */
export async function resendEmailOtp(email: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const { user } = await findUserByEmail(normalizedEmail);

  if (!user) {
    // Avoid user enumeration
    return { success: true, message: 'If an account exists, a new verification code has been sent.' };
  }

  const customAuth = user.user_metadata?.custom_auth as CustomAuthMetadata | undefined;
  if (!customAuth) {
    return { success: true, message: 'If an account exists, a new verification code has been sent.' };
  }

  if (customAuth.email_verified && customAuth.is_active) {
    const err = new Error('This account is already verified. Please sign in.');
    (err as any).code = 'ALREADY_VERIFIED';
    throw err;
  }

  const lastSent = customAuth.otp_last_sent_at || 0;
  const elapsed = Date.now() - lastSent;
  if (elapsed < RESEND_COOLDOWN_MS) {
    const waitSeconds = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
    const err = new Error(`Please wait ${waitSeconds}s before requesting a new code.`);
    (err as any).code = 'COOLDOWN_ACTIVE';
    (err as any).waitSeconds = waitSeconds;
    throw err;
  }

  const otp = generateCryptoOtp();
  const otpHash = await hashOtp(otp);

  await supabaseAdmin.auth.admin.updateUserById(user.id, {
    user_metadata: {
      ...user.user_metadata,
      custom_auth: {
        ...customAuth,
        otp_hash: otpHash,
        otp_expires_at: Date.now() + OTP_EXPIRY_MS,
        otp_attempts: 0,
        otp_last_sent_at: Date.now(),
        otp_consumed: false,
      },
    },
  });

  const { html, text } = getOtpEmailTemplate(otp, customAuth.full_name);
  await sendEmail({
    to: normalizedEmail,
    subject: 'Your new ClientPilot AI verification code',
    html,
    text,
  });

  return { success: true, message: 'A new 6-digit verification code has been sent.' };
}

/**
 * Optional built-in administrator, configured only through the environment.
 *
 * There is deliberately no fallback: when ADMIN_EMAIL or ADMIN_PASSWORD is not
 * set, the built-in account does not exist and administrators sign in with a
 * real account whose profile role is "admin" (see scripts/setup-admin.ts).
 * Earlier versions fell back to hard-coded passwords that were published in the
 * repository, which let anyone sign in as administrator.
 */
const ENV_ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const ENV_ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const MIN_ENV_ADMIN_PASSWORD_LENGTH = 12;

/** Constant-time string comparison, so response timing does not leak the password. */
function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function matchesEnvAdmin(email: string, password: string): boolean {
  if (!ENV_ADMIN_EMAIL || ENV_ADMIN_PASSWORD.length < MIN_ENV_ADMIN_PASSWORD_LENGTH) return false;
  // Evaluate both comparisons so a wrong email and a wrong password take the same time.
  const emailOk = safeEqual(email, ENV_ADMIN_EMAIL);
  const passwordOk = safeEqual(password, ENV_ADMIN_PASSWORD);
  return emailOk && passwordOk;
}

/**
 * The email of the administrator whose username (user_metadata.username) is
 * this, or null. Usernames are only for administrators; see
 * scripts/create-admin.ts, which sets them.
 */
async function adminEmailForUsername(username: string): Promise<string | null> {
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) return null;
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !data?.users?.length) return null;
    const match = data.users.find((u) => {
      const meta = u.user_metadata ?? {};
      return String(meta.username ?? '').toLowerCase() === username && (meta.custom_auth as CustomAuthMetadata | undefined)?.role === 'admin';
    });
    if (match?.email) return match.email.toLowerCase();
    if (data.users.length < 1000) return null;
  }
  return null;
}

/**
 * Accounts made in the Supabase dashboard (Authentication → Add user) have a
 * Supabase password and no ClientPilot password hash. Check that password
 * with Supabase itself; a throwaway client so no session is kept.
 */
async function supabasePasswordMatches(email: string | undefined, password: string): Promise<boolean> {
  if (!email) return false;
  const client = createClient(env.supabaseUrl, env.supabaseAnonKey || env.supabaseServiceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  try {
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error || !data.user) return false;
    await client.auth.signOut().catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

/**
 * Direct Administrator Authentication (No signup required)
 */
export async function loginAdmin({
  email,
  password,
}: {
  email: string;
  password: string;
}) {
  const normalized = email.trim().toLowerCase();

  if (!matchesEnvAdmin(normalized, password)) {
    // If not matching preconfigured admin credentials, try looking up admin user in db.
    // Administrators may sign in with a username (e.g. "Admin") instead of an email.
    const lookupEmail = normalized.includes('@') ? normalized : await adminEmailForUsername(normalized);
    const { user, profile } = lookupEmail ? await findUserByEmail(lookupEmail) : { user: null, profile: null };
    if (user) {
      const customAuth = user.user_metadata?.custom_auth as CustomAuthMetadata | undefined;
      {
        const valid = customAuth?.password_hash
          ? await comparePassword(password, customAuth.password_hash)
          : await supabasePasswordMatches(user.email, password);
        if (valid) {
          if (profile?.role !== 'admin' && customAuth?.role !== 'admin') {
            const err = new Error('Access denied. This portal is exclusively for System Administrators. Standard accounts must use the regular sign-in page.');
            (err as any).code = 'NOT_ADMIN';
            throw err;
          }
          const session = createAuthSessionToken({
            id: user.id,
            email: normalized,
            role: 'admin',
            fullName: profile?.full_name || customAuth?.full_name || 'System Administrator',
            workspaceId: profile?.workspace_id,
          });
          return {
            token: session.token,
            expiresIn: session.expiresIn,
            user: {
              id: user.id,
              email: normalized,
              fullName: profile?.full_name || customAuth?.full_name || 'System Administrator',
              role: 'admin',
              workspaceId: profile?.workspace_id,
            },
          };
        }
      }
    }
    const err = new Error('Invalid administrator credentials. Access restricted to authorized administrators.');
    (err as any).code = 'INVALID_CREDENTIALS';
    throw err;
  }

  // Pre-configured Admin Account (Guaranteed active, no signup required)
  const adminId = '00000000-0000-0000-0000-000000000002';
  const adminWorkspaceId = '00000000-0000-0000-0000-000000000001';

  try {
    // Ensure profile row exists for admin foreign keys
    await supabaseAdmin.from('profiles').upsert({
      id: adminId,
      email: ENV_ADMIN_EMAIL,
      role: 'admin',
      full_name: 'System Administrator',
      workspace_id: adminWorkspaceId,
    }, { onConflict: 'id' });
  } catch (dbErr) {
    console.warn('[AdminAuth] Profile upsert notice:', dbErr);
  }

  const session = createAuthSessionToken({
    id: adminId,
    email: ENV_ADMIN_EMAIL,
    role: 'admin',
    fullName: 'System Administrator',
    workspaceId: adminWorkspaceId,
  });

  return {
    token: session.token,
    expiresIn: session.expiresIn,
    user: {
      id: adminId,
      email: ENV_ADMIN_EMAIL,
      fullName: 'System Administrator',
      role: 'admin',
      workspaceId: adminWorkspaceId,
    },
  };
}

/**
 * Authenticate email and password, check verification, return session token.
 */
export async function loginWithPassword({
  email,
  password,
}: {
  email: string;
  password: string;
}) {
  const normalizedEmail = email.trim().toLowerCase();

  // The environment-configured administrator has no database row, so route it
  // through loginAdmin; every other account is checked against the database.
  if (ENV_ADMIN_EMAIL && normalizedEmail === ENV_ADMIN_EMAIL) {
    try {
      return await loginAdmin({ email, password });
    } catch {
      // Continue to check database user if custom admin exists
    }
  }

  const { user, profile } = await findUserByEmail(normalizedEmail);

  if (!user) {
    const err = new Error('Invalid email or password.');
    (err as any).code = 'INVALID_CREDENTIALS';
    throw err;
  }

  const bannedUntil = user.banned_until ? Date.parse(user.banned_until) : NaN;
  if (Number.isFinite(bannedUntil) && bannedUntil > Date.now()) {
    const reason = (user.app_metadata?.ban_reason as string) || null;
    const err = new Error(reason ? `This account has been suspended: ${reason}` : 'This account has been suspended. Contact support if you think this is a mistake.');
    (err as any).code = 'ACCOUNT_SUSPENDED';
    throw err;
  }

  const customAuth = user.user_metadata?.custom_auth as CustomAuthMetadata | undefined;
  if (!customAuth || !customAuth.password_hash) {
    // Made in the Supabase dashboard: Supabase holds the password.
    if (!(await supabasePasswordMatches(user.email, password))) {
      const err = new Error('Invalid email or password.');
      (err as any).code = 'INVALID_CREDENTIALS';
      throw err;
    }
    const fullName = profile?.full_name || (user.user_metadata?.full_name as string | undefined) || normalizedEmail.split('@')[0];
    const session = createAuthSessionToken({
      id: user.id,
      email: normalizedEmail,
      role: profile?.role || 'user',
      fullName,
      workspaceId: profile?.workspace_id,
    });
    return {
      token: session.token,
      expiresIn: session.expiresIn,
      user: { id: user.id, email: normalizedEmail, fullName, role: profile?.role || 'user', workspaceId: profile?.workspace_id },
    };
  }

  const validPassword = await comparePassword(password, customAuth.password_hash);
  if (!validPassword) {
    const err = new Error('Invalid email or password.');
    (err as any).code = 'INVALID_CREDENTIALS';
    throw err;
  }

  if (!customAuth.email_verified || !customAuth.is_active) {
    const err = new Error('Your email address has not been verified yet. Please verify your email.');
    (err as any).code = 'EMAIL_NOT_VERIFIED';
    (err as any).email = normalizedEmail;
    throw err;
  }

  const session = createAuthSessionToken({
    id: user.id,
    email: normalizedEmail,
    role: profile?.role || customAuth.role || 'user',
    fullName: profile?.full_name || customAuth.full_name,
    workspaceId: profile?.workspace_id,
  });

  return {
    token: session.token,
    expiresIn: session.expiresIn,
    user: {
      id: user.id,
      email: normalizedEmail,
      fullName: profile?.full_name || customAuth.full_name,
      role: profile?.role || customAuth.role || 'user',
      workspaceId: profile?.workspace_id,
    },
  };
}

/**
 * Request password reset OTP email.
 */
export async function requestPasswordReset(email: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const { user } = await findUserByEmail(normalizedEmail);

  if (!user) {
    // Prevent account enumeration
    return { success: true, message: 'If an account exists, password reset instructions have been sent.' };
  }

  const customAuth = user.user_metadata?.custom_auth as CustomAuthMetadata | undefined;
  if (!customAuth) {
    return { success: true, message: 'If an account exists, password reset instructions have been sent.' };
  }

  const resetCode = generateCryptoOtp();
  const resetHash = await hashOtp(resetCode);

  await supabaseAdmin.auth.admin.updateUserById(user.id, {
    user_metadata: {
      ...user.user_metadata,
      custom_auth: {
        ...customAuth,
        reset_hash: resetHash,
        reset_expires_at: Date.now() + OTP_EXPIRY_MS,
        reset_attempts: 0,
        reset_consumed: false,
      },
    },
  });

  const { html, text } = getPasswordResetEmailTemplate(resetCode, customAuth.full_name);
  await sendEmail({
    to: normalizedEmail,
    subject: 'Reset your ClientPilot AI password',
    html,
    text,
  });

  return { success: true, message: 'A 6-digit password reset code has been sent to your email.' };
}

/**
 * Reset password using OTP code.
 */
export async function resetPasswordWithOtp({
  email,
  otp,
  newPassword,
}: {
  email: string;
  otp: string;
  newPassword: string;
}) {
  const normalizedEmail = email.trim().toLowerCase();
  const { user } = await findUserByEmail(normalizedEmail);

  if (!user) {
    const err = new Error('Invalid or expired reset code.');
    (err as any).code = 'INVALID_RESET_CODE';
    throw err;
  }

  const customAuth = user.user_metadata?.custom_auth as CustomAuthMetadata | undefined;
  if (!customAuth || !customAuth.reset_hash) {
    const err = new Error('No password reset request found.');
    (err as any).code = 'NO_RESET_REQUEST';
    throw err;
  }

  if (customAuth.reset_consumed) {
    const err = new Error('This reset code has already been used.');
    (err as any).code = 'CODE_ALREADY_USED';
    throw err;
  }

  if (!customAuth.reset_expires_at || Date.now() > customAuth.reset_expires_at) {
    const err = new Error('Reset code has expired. Please request a new one.');
    (err as any).code = 'CODE_EXPIRED';
    throw err;
  }

  const attempts = customAuth.reset_attempts || 0;
  if (attempts >= MAX_VERIFICATION_ATTEMPTS) {
    const err = new Error('Maximum reset attempts exceeded. Please request a new reset code.');
    (err as any).code = 'MAX_ATTEMPTS_EXCEEDED';
    throw err;
  }

  const isMatch = await verifyOtpHash(otp.trim(), customAuth.reset_hash);
  if (!isMatch) {
    await supabaseAdmin.auth.admin.updateUserById(user.id, {
      user_metadata: {
        ...user.user_metadata,
        custom_auth: {
          ...customAuth,
          reset_attempts: attempts + 1,
        },
      },
    });
    const err = new Error('Invalid reset code.');
    (err as any).code = 'INVALID_RESET_CODE';
    throw err;
  }

  const newHash = await hashPassword(newPassword);

  await supabaseAdmin.auth.admin.updateUserById(user.id, {
    user_metadata: {
      ...user.user_metadata,
      custom_auth: {
        ...customAuth,
        password_hash: newHash,
        reset_consumed: true,
        reset_hash: null,
      },
    },
  });

  return { success: true, message: 'Password has been reset successfully. You can now log in.' };
}

/**
 * Change password for authenticated session.
 */
export class PasswordCheckError extends Error {
  constructor(message: string, public code: 'CURRENT_PASSWORD_REQUIRED' | 'WRONG_PASSWORD' | 'SAME_PASSWORD') { super(message); }
}

export async function changeUserPassword(userId: string, newPassword: string, currentPassword?: string) {
  const { data: authData, error } = await supabaseAdmin.auth.admin.getUserById(userId);
  if (error || !authData?.user) {
    throw new Error('User not found');
  }

  const customAuth = authData.user.user_metadata?.custom_auth as CustomAuthMetadata | undefined;
  // An account that has a password must prove it: a stolen session alone can't
  // lock the owner out. Accounts that only ever signed in with Google set a first one.
  if (customAuth?.password_hash) {
    if (!currentPassword) throw new PasswordCheckError('Enter your current password.', 'CURRENT_PASSWORD_REQUIRED');
    if (!(await comparePassword(currentPassword, customAuth.password_hash))) {
      throw new PasswordCheckError('Your current password is not correct.', 'WRONG_PASSWORD');
    }
    if (await comparePassword(newPassword, customAuth.password_hash)) {
      throw new PasswordCheckError('The new password is the same as the current one.', 'SAME_PASSWORD');
    }
  }
  const newHash = await hashPassword(newPassword);

  await supabaseAdmin.auth.admin.updateUserById(userId, {
    user_metadata: {
      ...authData.user.user_metadata,
      custom_auth: {
        ...(customAuth || {}),
        password_hash: newHash,
      },
    },
  });

  return { success: true, message: 'Password updated successfully' };
}
