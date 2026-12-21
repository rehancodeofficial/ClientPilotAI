import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { supabaseAdmin } from '../lib/supabase';
import { env } from '../lib/env';
import {
  registerUser,
  verifyEmailOtp,
  resendEmailOtp,
  loginWithPassword,
  loginAdmin,
  requestPasswordReset,
  resetPasswordWithOtp,
  changeUserPassword, PasswordCheckError,
  findUserByEmail,
} from '../services/auth';
import { authMiddleware } from '../middleware/auth';
import { signInWithProvider, oauthConfig } from '../services/oauth';

/**
 * Network failures to Supabase surface from fetch as a bare "fetch failed".
 * Show people something they can act on instead.
 */
function friendlyError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network/i.test(message)) {
    console.error('[auth] upstream unreachable:', message, (err as any)?.cause?.code ?? '');
    return 'We could not reach our servers. Please try again in a minute.';
  }
  return message;
}

const router = Router();

// ─── Rate Limiters ─────────────────────────────────────────────────────────────

// Login & registration attempts: 15 per 15 mins per IP
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again in a few minutes.' },
});

// OTP verification attempts: 10 per 10 mins per IP
const otpLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many verification attempts. Please wait a few moments.' },
});

// OTP resend requests: 5 per 15 mins per IP
const resendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 6,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many resend requests. Please check your inbox or try again shortly.' },
});

// ─── Input Validation Schemas ──────────────────────────────────────────────────

const RegisterSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required').max(100),
  email: z.string().trim().email('Invalid email address').max(255),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  accountType: z.enum(['agency', 'freelancer']).optional(),
});

const VerifyEmailSchema = z.object({
  email: z.string().trim().email('Invalid email address'),
  otp: z.string().trim().regex(/^\d{6}$/, 'Verification code must be exactly 6 digits'),
});

const ResendOtpSchema = z.object({
  email: z.string().trim().email('Invalid email address'),
});

const LoginSchema = z.object({
  email: z.string().trim().min(1, 'Email is required'),
  password: z.string().min(1, 'Password is required'),
});

const AdminLoginSchema = z.object({
  email: z.string().trim().min(1, 'Admin email or username is required'),
  password: z.string().min(1, 'Admin password is required'),
});

const ForgotPasswordSchema = z.object({
  email: z.string().trim().email('Invalid email address'),
});

const ResetPasswordSchema = z.object({
  email: z.string().trim().email('Invalid email address'),
  otp: z.string().trim().regex(/^\d{6}$/, 'Reset code must be exactly 6 digits'),
  newPassword: z.string().min(6, 'New password must be at least 6 characters').max(128),
});

const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').optional(),
  newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

// ─── Endpoints ─────────────────────────────────────────────────────────────────

/**
 * POST /api/auth/register
 */
router.post('/register', authLimiter, async (req, res) => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Validation error',
      code: 'VALIDATION_FAILED',
      details: parsed.error.issues,
    });
  }

  try {
    const result = await registerUser(parsed.data);
    res.status(201).json({
      success: true,
      message: 'Registration initiated. Please check your email for your 6-digit verification code.',
      ...result,
    });
  } catch (err: unknown) {
    const message = friendlyError(err);
    const code = (err as any)?.code || 'REGISTRATION_FAILED';
    const status = code === 'EMAIL_EXISTS' ? 409 : 500;
    res.status(status).json({ error: message, code });
  }
});

/**
 * POST /api/auth/verify-email
 */
router.post('/verify-email', otpLimiter, async (req, res) => {
  const parsed = VerifyEmailSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Validation error',
      code: 'VALIDATION_FAILED',
    });
  }

  try {
    const result = await verifyEmailOtp(parsed.data);
    res.status(200).json({
      success: true,
      message: 'Email verified successfully. Welcome to ClientPilot AI!',
      ...result,
    });
  } catch (err: unknown) {
    const message = friendlyError(err);
    const code = (err as any)?.code || 'VERIFICATION_FAILED';
    const status = ['INVALID_OTP', 'OTP_EXPIRED', 'MAX_ATTEMPTS_EXCEEDED'].includes(code) ? 400 : 500;
    res.status(status).json({ error: message, code });
  }
});

/**
 * POST /api/auth/resend-otp
 */
router.post('/resend-otp', resendLimiter, async (req, res) => {
  const parsed = ResendOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Validation error',
      code: 'VALIDATION_FAILED',
    });
  }

  try {
    const result = await resendEmailOtp(parsed.data.email);
    res.status(200).json(result);
  } catch (err: unknown) {
    const message = friendlyError(err);
    const code = (err as any)?.code || 'RESEND_FAILED';
    const status = code === 'COOLDOWN_ACTIVE' ? 429 : 400;
    res.status(status).json({
      error: message,
      code,
      waitSeconds: (err as any)?.waitSeconds,
    });
  }
});

/**
 * POST /api/auth/admin-login
 * Direct Administrator Authentication (No signup required)
 */
router.post('/admin-login', authLimiter, async (req, res) => {
  const parsed = AdminLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Validation error',
      code: 'VALIDATION_FAILED',
    });
  }

  try {
    const result = await loginAdmin(parsed.data);
    res.status(200).json({
      success: true,
      message: 'Administrator authentication successful',
      ...result,
    });
  } catch (err: unknown) {
    const message = friendlyError(err);
    res.status(401).json({
      error: message || 'Invalid administrator credentials.',
      code: 'INVALID_CREDENTIALS',
    });
  }
});

/**
 * POST /api/auth/login
 */
router.post('/login', authLimiter, async (req, res) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Validation error',
      code: 'VALIDATION_FAILED',
    });
  }

  try {
    const result = await loginWithPassword(parsed.data);
    res.status(200).json({
      success: true,
      message: 'Sign in successful',
      ...result,
    });
  } catch (err: unknown) {
    const message = friendlyError(err);
    const code = (err as any)?.code || 'LOGIN_FAILED';
    const status = code === 'EMAIL_NOT_VERIFIED' || code === 'ACCOUNT_SUSPENDED' ? 403 : code === 'INVALID_CREDENTIALS' ? 401 : 500;
    res.status(status).json({
      error: message,
      code,
      email: (err as any)?.email,
    });
  }
});

const OAuthSchema = z.object({
  provider: z.enum(['google', 'apple']),
  credential: z.string().min(20).max(8192),
  fullName: z.string().trim().max(100).optional(),
  accountType: z.enum(['agency', 'freelancer']).optional(),
});

/**
 * GET /api/auth/oauth/config — which providers the server can verify.
 */
router.get('/oauth/config', (_req, res) => {
  res.json(oauthConfig());
});

/**
 * POST /api/auth/oauth — Sign in / sign up with Google or Apple.
 */
router.post('/oauth', authLimiter, async (req, res) => {
  const parsed = OAuthSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Validation error', code: 'VALIDATION_FAILED' });
  }
  try {
    const result = await signInWithProvider(parsed.data);
    res.status(200).json({ success: true, ...result });
  } catch (err: unknown) {
    const status = typeof (err as any)?.status === 'number' ? (err as any).status : 500;
    res.status(status).json({
      error: err instanceof Error ? err.message : 'Sign-in failed',
      code: (err as any)?.code || 'OAUTH_FAILED',
    });
  }
});

/**
 * POST /api/auth/logout
 */
router.post('/logout', (_req, res) => {
  // Stateless JWT invalidation on client
  res.status(200).json({ success: true, message: 'Logged out successfully' });
});

/**
 * GET /api/auth/me
 */
router.get('/me', authMiddleware, async (req, res) => {
  const user = req.user!;
  try {
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('id, workspace_id, full_name, email, role, avatar_url, timezone, created_at')
      .eq('id', user.sub)
      .maybeSingle();

    if (!profile) {
      if (user.role === 'admin' || (user as any).app_metadata?.role === 'admin') {
        return res.status(200).json({
          user: {
            id: user.sub,
            email: user.email || 'admin@clientpilot.ai',
            role: 'admin',
            fullName: 'System Administrator',
            workspaceId: user.demo_workspace_id || '00000000-0000-0000-0000-000000000001',
            avatarUrl: null,
          },
          profile: {
            id: user.sub,
            email: user.email || 'admin@clientpilot.ai',
            role: 'admin',
            full_name: 'System Administrator',
            workspace_id: user.demo_workspace_id || '00000000-0000-0000-0000-000000000001',
          },
        });
      }
      return res.status(404).json({ error: 'User profile not found', code: 'NOT_FOUND' });
    }

    res.status(200).json({
      user: {
        id: user.sub,
        email: user.email || profile.email,
        role: profile.role || user.role || 'user',
        fullName: profile.full_name,
        workspaceId: profile.workspace_id,
        avatarUrl: profile.avatar_url,
      },
      profile,
    });
  } catch (err: unknown) {
    const message = friendlyError(err);
    res.status(500).json({ error: message, code: 'INTERNAL_ERROR' });
  }
});

/**
 * POST /api/auth/forgot-password
 */
router.post('/forgot-password', authLimiter, async (req, res) => {
  const parsed = ForgotPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Validation error',
      code: 'VALIDATION_FAILED',
    });
  }

  try {
    const result = await requestPasswordReset(parsed.data.email);
    res.status(200).json(result);
  } catch (err: unknown) {
    const message = friendlyError(err);
    res.status(500).json({ error: message, code: 'RESET_REQUEST_FAILED' });
  }
});

/**
 * POST /api/auth/reset-password
 */
router.post('/reset-password', otpLimiter, async (req, res) => {
  const parsed = ResetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Validation error',
      code: 'VALIDATION_FAILED',
    });
  }

  try {
    const result = await resetPasswordWithOtp(parsed.data);
    res.status(200).json(result);
  } catch (err: unknown) {
    const message = friendlyError(err);
    const code = (err as any)?.code || 'PASSWORD_RESET_FAILED';
    const status = ['INVALID_RESET_CODE', 'CODE_EXPIRED', 'MAX_ATTEMPTS_EXCEEDED'].includes(code) ? 400 : 500;
    res.status(status).json({ error: message, code });
  }
});

/**
 * POST /api/auth/change-password (Authenticated)
 */
router.post('/change-password', authLimiter, authMiddleware, async (req, res) => {
  const parsed = ChangePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Validation error',
      code: 'VALIDATION_FAILED',
    });
  }

  const user = req.user!;
  if (user.is_demo) {
    return res.status(403).json({ error: 'The demo account cannot change its password.', code: 'DEMO_READ_ONLY' });
  }
  try {
    const result = await changeUserPassword(user.sub, parsed.data.newPassword, parsed.data.currentPassword);
    res.status(200).json(result);
  } catch (err: unknown) {
    // 400, not 401: a wrong current password must not sign the user out.
    if (err instanceof PasswordCheckError) return res.status(400).json({ error: err.message, code: err.code });
    const message = friendlyError(err);
    res.status(500).json({ error: message, code: 'PASSWORD_CHANGE_FAILED' });
  }
});

// ─── Demo Sign-In Route (Preserved for QA / evaluation) ─────────────────────────
export const DEMO_WORKSPACE_ID = '00000000-0000-0000-0000-000000000001';
const DEMO_TOKEN_TTL_SECONDS = 4 * 60 * 60; // 4 hours

// Demo sign-in hands out a token with no credential at all, so it is never
// allowed in production, whatever ENABLE_DEMO_AUTH says on the host.
const isDemoAuthEnabled = (): boolean =>
  !env.isProduction &&
  (process.env.ENABLE_DEMO_AUTH || '').trim().toLowerCase() === 'true';

router.post('/demo', async (_req, res) => {
  if (!isDemoAuthEnabled()) {
    return res.status(404).json({
      error: 'Demo sign-in is not enabled on this server.',
      code: 'DEMO_AUTH_DISABLED',
    });
  }

  // Demo sign-in issues a token with no credential, so it only ever grants the
  // standard "user" role. It used to honour `{ role: 'admin' }` from the request
  // body, which handed full admin access to anyone who asked.
  const jwtSecret = env.supabaseJwtSecret;
  if (!jwtSecret) {
    return res.status(500).json({
      error: 'Demo auth is not configured. SUPABASE_JWT_SECRET is missing.',
    });
  }

  const demoEmail = 'user@clientpilotai.com';
  const { profile } = await findUserByEmail(demoEmail);

  let userId = profile?.id;
  let workspaceId = profile?.workspace_id || DEMO_WORKSPACE_ID;

  if (!userId) {
    const { data: prof } = await supabaseAdmin
      .from('profiles')
      .select('id, email, role, workspace_id')
      .eq('role', 'user')
      .eq('workspace_id', DEMO_WORKSPACE_ID)
      .limit(1)
      .maybeSingle();

    if (prof) {
      userId = prof.id;
      workspaceId = prof.workspace_id || DEMO_WORKSPACE_ID;
    } else {
      userId = '00000000-0000-0000-0000-000000000003';
    }
  }

  const payload = {
    sub: userId,
    email: demoEmail,
    role: 'authenticated',
    app_metadata: { role: 'user' },
    user_metadata: { full_name: 'Demo User' },
    is_demo: true,
    demo_workspace_id: workspaceId,
    aud: 'authenticated',
    iss: 'demo.clientpilotai',
  };

  const token = jwt.sign(payload, jwtSecret, {
    expiresIn: DEMO_TOKEN_TTL_SECONDS,
  });

  return res.json({
    token,
    expiresIn: DEMO_TOKEN_TTL_SECONDS,
    role: 'user',
    workspaceId,
  });
});

export default router;
