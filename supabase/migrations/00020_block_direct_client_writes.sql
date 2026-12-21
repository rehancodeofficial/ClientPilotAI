-- 00020_block_direct_client_writes.sql
--
-- SECURITY FIX. The app's login tokens are signed with the project's JWT
-- secret, so Supabase's REST API accepts them as "authenticated". With the RLS
-- policies in place, any signed-in user could call that API directly and:
--   • set their own profiles.role to 'admin' (full admin panel access), and
--   • set their own workspaces.plan to any plan (paid features for free).
-- Verified 2026-12-21 with a no-op write (same value) on a test user.
--
-- The web app never writes to the database directly: every write goes through
-- the backend, which uses the service role (unaffected by these REVOKEs). The
-- browser only reads, for realtime updates, so SELECT stays as it is.
--
-- Fix: take INSERT/UPDATE/DELETE away from the browser roles (anon,
-- authenticated) on every table in public, now and for tables made later.
-- RLS policies stay in place for reads.
--
-- Reversible: see the DOWN block at the end.

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLES FROM anon, authenticated;

-- Belt and braces for the two columns that grant power, in case a later
-- migration grants writes again: only the service role may change them.
CREATE OR REPLACE FUNCTION public.protect_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' AND current_user IN ('anon', 'authenticated') THEN
    IF TG_TABLE_NAME = 'profiles' AND (NEW.role IS DISTINCT FROM OLD.role OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id) THEN
      RAISE EXCEPTION 'role and workspace can only be changed by the server' USING ERRCODE = '42501';
    END IF;
    IF TG_TABLE_NAME = 'workspaces' AND (NEW.plan IS DISTINCT FROM OLD.plan OR NEW.owner_id IS DISTINCT FROM OLD.owner_id) THEN
      RAISE EXCEPTION 'plan and owner can only be changed by the server' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_privileged_columns ON public.profiles;
CREATE TRIGGER protect_privileged_columns BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_privileged_columns();

DROP TRIGGER IF EXISTS protect_privileged_columns ON public.workspaces;
CREATE TRIGGER protect_privileged_columns BEFORE UPDATE ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.protect_privileged_columns();

-- ── DOWN (to undo; not run automatically) ────────────────────────────────
-- DROP TRIGGER IF EXISTS protect_privileged_columns ON public.profiles;
-- DROP TRIGGER IF EXISTS protect_privileged_columns ON public.workspaces;
-- DROP FUNCTION IF EXISTS public.protect_privileged_columns();
-- GRANT INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
-- ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT INSERT, UPDATE, DELETE ON TABLES TO authenticated;
