// `./lib/env` loads dotenv and validates configuration before any route or
// service module reads process.env.
import { env } from './lib/env';
import express from 'express';
import cors from 'cors';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import leadsRouter from './routes/leads';
import { publicReportsRouter } from './routes/reports';
import { publicUnsubscribeRouter, doNotContactRouter } from './routes/doNotContact';
import adminRouter from './routes/admin';
import proposalsRouter from './routes/proposals';
import messagesRouter from './routes/messages';
import auditsRouter from './routes/audits';
import authRouter from './routes/auth';
import profileRouter, { workspaceRouter } from './routes/profile';
import dashboardRouter from './routes/dashboard';
import webhooksRouter from './routes/webhooks';
import activityRouter from './routes/activity';
import { billingRouter, announcementsRouter } from './routes/billing';
import { authMiddleware, adminMiddleware } from './middleware/auth';
import { trialGuard } from './middleware/trial';
import { requireAi } from './middleware/requireAi';
import { supabaseAdmin } from './lib/supabase';
import { normalizeError } from './lib/errors';

export const app = express();

app.set('trust proxy', 1);

// Production safe request logging middleware (never logs auth headers or body secrets)
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    // Log route, method, status, duration - never secrets or authorization headers
    console.log(`[API] ${req.method} ${req.originalUrl || req.url} -> ${res.statusCode} (${duration}ms)`);
  });
  next();
});

// CORS: allow production custom domain + Vercel frontend + configured FRONTEND_URL + local development
const allowedOrigins = [
  'https://clientpilotai.rehanhussain.dev',
  'https://client-pilot-ai-psi.vercel.app',
  'http://localhost:5173',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  env.frontendUrl,
].filter(Boolean) as string[];

const isAllowedOrigin = (origin: string): boolean => {
  if (allowedOrigins.includes(origin)) return true;
  // Allow custom production domain with or without trailing slash
  if (/^https:\/\/clientpilotai\.rehanhussain\.dev\/?$/.test(origin)) return true;
  // Allow local development patterns
  if (/^http:\/\/localhost(:\d+)?$/.test(origin)) return true;
  if (/^http:\/\/127\.0\.0\.1(:\d+)?$/.test(origin)) return true;
  if (/^http:\/\/192\.168\.\d+\.\d+(:\d+)?$/.test(origin)) return true;
  // Allow Vercel deployments (production, preview, and branch builds)
  if (/^https:\/\/.*\.vercel\.app$/.test(origin)) return true;
  return false;
};

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (e.g. server-to-server, curl, health checks)
    if (!origin || isAllowedOrigin(origin)) {
      callback(null, true);
    } else {
      callback(null, false);
    }
  },
  credentials: true,
}));

// Body parsers. Only the Resend webhook keeps a raw copy of the body (its signature is
// computed over the exact bytes). Profile updates may carry an avatar as a data URL, so
// that route gets a larger limit; everything else is capped at 1 MB.
app.use('/api/webhooks/resend', express.json({
  limit: '1mb',
  verify: (req: any, _res, buf) => {
    req.rawBody = buf.toString('utf8');
  },
}));
app.use('/api/profile', express.json({ limit: '6mb' }));
app.use(express.json({ limit: '1mb' }));

// General API rate limiting: 300 requests per 15 min, keyed by the signed-in token when
// there is one (so a shared office IP doesn't lock out a whole team), else by IP.
// Public auth routes stay keyed by IP, so a made-up Authorization header can't buy a fresh
// bucket for password guessing.
const keyByTokenOrIp = (req: express.Request) => {
  const auth = req.headers.authorization || '';
  const isPublicAuth = req.originalUrl.startsWith('/api/auth/');
  return auth && !isPublicAuth ? `tok:${auth.slice(-32)}` : ipKeyGenerator(req.ip || '');
};
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: keyByTokenOrIp,
  skip: (req) => req.path === '/health',
  message: { error: 'Too many requests, please try again later.' },
});
app.use('/api/', apiLimiter);

// Expensive AI/Discovery endpoint rate limiting (30 requests per 10 min per IP)
const expensiveOpsLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Rate limit exceeded for heavy operations. Please wait a few moments.' },
});
app.use('/api/leads/discover', expensiveOpsLimiter);
app.use('/api/proposals/generate', expensiveOpsLimiter);
app.use('/api/leads/:id/prepare', expensiveOpsLimiter);
app.use('/api/leads/:id/score', expensiveOpsLimiter);
app.use('/api/audits/website', expensiveOpsLimiter);
app.use('/api/audits/run-all', expensiveOpsLimiter);

// Sending email: at most 40 sends per 10 minutes per signed-in token (the daily plan limit is
// enforced in the route). Keyed by the signed-in user, not the IP.
const sendLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: keyByTokenOrIp,
  message: { error: 'You are sending too fast. Wait a few minutes and try again.', code: 'SEND_RATE_LIMITED' },
});
app.use('/api/leads/:id/send-outreach', sendLimiter);

// Endpoints that cannot produce a meaningful result without an AI provider.
// Guarded here rather than inside each handler so the list stays auditable.
const aiDependentPaths = [
  '/api/leads/discover',
  '/api/leads/:id/score',
  '/api/leads/:id/outreach',
  '/api/leads/:id/prepare',
  '/api/proposals/generate',
];
for (const path of aiDependentPaths) {
  app.use(path, requireAi);
}

// ─── Health & Keep-Alive Checks ───────────────────────────────────────────────
// Lightweight keep-alive probe for external uptime monitors / Render keep-alive
app.get('/api/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

// Basic liveness probe: does NOT depend on external providers or DB
// The root is hit by Render's port probe and by people opening the API URL in
// a browser; answer it instead of logging a 404.
app.get('/', (_req, res) => {
  res.status(200).json({ service: 'client-pilot-ai-api', status: 'ok', health: '/health' });
});

app.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'client-pilot-ai-api',
  });
});

// Readiness probe: verifies internal service dependencies
app.get('/health/ready', async (_req, res) => {
  try {
    const { error } = await supabaseAdmin
      .from('profiles')
      .select('count', { count: 'exact', head: true });

    if (error) {
      console.error('[health/ready] database check failed:', error.message);
      return res.status(503).json({
        status: 'degraded',
        service: 'client-pilot-ai-api',
        database: 'unreachable',
      });
    }

    res.status(200).json({
      status: 'ready',
      service: 'client-pilot-ai-api',
      database: 'connected',
    });
  } catch (err: unknown) {
    console.error('[health/ready] database check threw:', err instanceof Error ? err.message : err);
    res.status(503).json({
      status: 'degraded',
      service: 'client-pilot-ai-api',
      database: 'error',
    });
  }
});

// ─── Public routes (no JWT required) ──────────────────────────────────────────
app.use('/api/auth', authRouter);
app.use('/api/webhooks/resend', webhooksRouter);

// Shared audit reports, opened by business owners from a link. 60 views per 15 min per IP.
const publicReportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});
app.use('/api/public/reports', publicReportLimiter, publicReportsRouter);
app.use('/api/public/unsubscribe', publicReportLimiter, publicUnsubscribeRouter);

// ─── Protected API Routes ──────────────────────────────────────────────────────
app.use('/api/profile', authMiddleware, profileRouter);
// After the 14-day free trial, a workspace that has not paid gets 402 TRIAL_ENDED
// here (middleware/trial.ts); profile, billing and announcements stay open.
app.use('/api/workspace', authMiddleware, trialGuard, doNotContactRouter, workspaceRouter);
app.use('/api/dashboard', authMiddleware, trialGuard, dashboardRouter);
app.use('/api/activity', authMiddleware, trialGuard, activityRouter);
app.use('/api/leads', authMiddleware, trialGuard, leadsRouter);
app.use('/api/proposals', authMiddleware, trialGuard, proposalsRouter);
app.use('/api/messages', authMiddleware, trialGuard, messagesRouter);
app.use('/api/audits', authMiddleware, trialGuard, auditsRouter);
app.use('/api/billing', authMiddleware, billingRouter);
app.use('/api/announcements', authMiddleware, announcementsRouter);
app.use('/api/admin', authMiddleware, adminMiddleware, adminRouter);

// ─── Centralized Error Handling Middleware ────────────────────────────────────
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[ErrorMiddleware]', err instanceof Error ? err.stack : err);

  const normalized = normalizeError(err);
  // An explicit `status` on the thrown value wins over the inferred one.
  const status = (err && typeof err === 'object' && 'status' in err && typeof (err as any).status === 'number')
    ? (err as any).status
    : normalized.status;

  res.status(status).json({
    error: normalized.message,
    ...(normalized.code ? { code: normalized.code } : {}),
  });
});

export const verifySupabaseConnection = async () => {
  try {
    const { error } = await supabaseAdmin.from('profiles').select('count', { count: 'exact', head: true });
    if (error) {
      console.error('[Supabase] Database connection check failed:', error.message);
    } else {
      console.log('[Supabase] Database connection check successful! Connectivity is working.');
    }
  } catch (err: unknown) {
    console.error('[Supabase] Database connection check threw an exception:', err instanceof Error ? err.message : String(err));
  }
};
