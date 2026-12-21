-- 00021_billing_admin_tools.sql
--
-- Tables for manual plan renewal, the admin audit log and announcements.
--
--   billing_requests   a workspace asks to renew or upgrade and says how it paid
--   payments           a payment an administrator confirmed (one per approval)
--   platform_settings  platform-wide values set by administrators (payment instructions)
--   admin_audit_log    every administrator action, who did it and when
--   announcements      messages shown to every signed-in user
--
-- Plan expiry and reminder state live in workspaces.settings.billing (live
-- JSONB column from 00015) and bans in Supabase Auth, so neither needs a column.
--
-- Only the backend (service role) reads or writes these tables. RLS is on with
-- no policies, so the browser roles can do nothing with them.
--
-- Idempotent: safe to run twice. Reversible: see DOWN at the end.

CREATE TABLE IF NOT EXISTS public.billing_requests (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  requested_by  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  plan          TEXT NOT NULL CHECK (plan IN ('starter', 'agency', 'pro')),
  period        TEXT NOT NULL CHECK (period IN ('monthly', 'annual')),
  amount        NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
  currency      TEXT NOT NULL DEFAULT 'USD',
  method        TEXT NOT NULL,
  reference     TEXT NOT NULL,
  note          TEXT,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  reviewed_by   UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at   TIMESTAMPTZ,
  admin_note    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS billing_requests_workspace_idx ON public.billing_requests (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS billing_requests_status_idx ON public.billing_requests (status, created_at DESC);
-- One open request per workspace.
CREATE UNIQUE INDEX IF NOT EXISTS billing_requests_one_pending ON public.billing_requests (workspace_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS public.payments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  request_id    UUID UNIQUE REFERENCES public.billing_requests(id) ON DELETE SET NULL,
  plan          TEXT NOT NULL,
  period        TEXT NOT NULL,
  amount        NUMERIC(10, 2) NOT NULL,
  currency      TEXT NOT NULL DEFAULT 'USD',
  method        TEXT NOT NULL,
  reference     TEXT,
  period_start  TIMESTAMPTZ NOT NULL,
  period_end    TIMESTAMPTZ NOT NULL,
  recorded_by   UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS payments_workspace_idx ON public.payments (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.platform_settings (
  key         TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  updated_by  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.admin_audit_log (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id     UUID,
  admin_email  TEXT,
  action       TEXT NOT NULL,
  target_type  TEXT,
  target_id    TEXT,
  target_label TEXT,
  details      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS admin_audit_log_created_idx ON public.admin_audit_log (created_at DESC);

CREATE TABLE IF NOT EXISTS public.announcements (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title       TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  level       TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'success', 'warning')),
  audience    TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'free', 'paid')),
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  starts_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ends_at     TIMESTAMPTZ,
  created_by  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.billing_requests  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_log   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements     ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.billing_requests, public.payments, public.platform_settings,
              public.admin_audit_log, public.announcements FROM anon, authenticated;

-- ── DOWN (to undo; not run automatically) ────────────────────────────────
-- DROP TABLE IF EXISTS public.payments;
-- DROP TABLE IF EXISTS public.billing_requests;
-- DROP TABLE IF EXISTS public.platform_settings;
-- DROP TABLE IF EXISTS public.admin_audit_log;
-- DROP TABLE IF EXISTS public.announcements;
