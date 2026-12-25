-- What the law asks of a product that holds people's data and phones them.
--
--   1. Terms: which version of them each user agreed to, when, and the exact text.
--   2. Consent to AI calls: how it was given, not only when and by whom -- and a refusal that
--      sticks. "They ticked a box in our CRM" proves nothing.
--   3. Calling hours and how long recordings are kept, per organization.
--   4. Deleting an account, and deleting a whole workspace.
--   5. Deleting what was only marked as deleted, once it can no longer be restored.
--
-- Nothing here deletes anything by itself. The worker's daily jobs do, through the functions
-- below, and an existing organization keeps its recordings until an admin sets a limit.
--
-- **Every function in this file that changes data is for the service role only.** The initial
-- schema's default privileges grant EXECUTE on new functions to anon and authenticated, so each
-- one is revoked explicitly at the end. Do not add one without its REVOKE.

-- ---------------------------------------------------------------------------
-- 1. Terms.
-- ---------------------------------------------------------------------------
CREATE TABLE public.legal_texts (
  -- SHA-256 of the texts, so the same words are only kept once.
  id TEXT PRIMARY KEY,
  version DATE NOT NULL,
  terms TEXT NOT NULL,
  privacy TEXT NOT NULL,
  processing TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.legal_texts IS
  'Every wording of the terms, privacy policy and data processing agreement that was ever shown. Written by the API at startup.';

CREATE TABLE public.legal_acceptances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  version DATE NOT NULL,
  -- Unset for an agreement at signup, which happens in Supabase Auth: the version says which.
  text_id TEXT REFERENCES public.legal_texts (id),
  via TEXT NOT NULL CHECK (via IN ('signup', 'app')),
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, version)
);

ALTER TABLE public.legal_texts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legal_acceptances ENABLE ROW LEVEL SECURITY;

-- Read-only for the person themselves; rows arrive through the service role or the signup trigger.
CREATE POLICY legal_acceptances_select ON public.legal_acceptances FOR SELECT USING (
  user_id = (SELECT auth.uid())
);
CREATE POLICY mfa_required ON public.legal_acceptances AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.mfa_satisfied())) WITH CHECK ((SELECT public.mfa_satisfied()));

REVOKE ALL ON public.legal_texts, public.legal_acceptances FROM anon, authenticated;
GRANT SELECT ON public.legal_acceptances TO authenticated;
GRANT ALL ON public.legal_texts, public.legal_acceptances TO service_role;

-- Same function as 20260919010000_signup_timezone.sql, plus the last block: the version of the
-- terms that was ticked on the signup form. It is client-supplied like all signup metadata, but
-- it is the person's own statement about themselves, and the app asks again when it is missing.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  invite_token TEXT := NULLIF(NEW.raw_user_meta_data->>'invite_token', '');
  invite public.org_invites%ROWTYPE;
  invite_found BOOLEAN := FALSE;
  resolved_role_id UUID;
  resolved_org UUID;
  org_name TEXT;
  requested_tz TEXT := NULLIF(NEW.raw_user_meta_data->>'timezone', '');
BEGIN
  IF requested_tz IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = requested_tz)
  THEN
    requested_tz := NULL;
  END IF;

  IF invite_token IS NOT NULL
     AND invite_token ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  THEN
    SELECT * INTO invite
    FROM public.org_invites
    WHERE id = invite_token::UUID
      AND consumed_at IS NULL
      AND expires_at > NOW()
      AND lower(email) = lower(NEW.email)
    FOR UPDATE;
    invite_found := FOUND;
  END IF;

  IF invite_found THEN
    resolved_org := invite.organization_id;
    resolved_role_id := invite.role_id;
    UPDATE public.org_invites SET consumed_at = NOW() WHERE id = invite.id;
  ELSE
    org_name := COALESCE(
      NULLIF(NEW.raw_user_meta_data->>'organization_name', ''),
      NULLIF(NEW.raw_user_meta_data->>'full_name', '') || '''s workspace',
      NULLIF(split_part(NEW.email, '@', 1), '') || '''s workspace',
      'New workspace'
    );
    INSERT INTO public.organizations (name) VALUES (org_name) RETURNING id INTO resolved_org;
    resolved_role_id := public.seed_default_roles(resolved_org);
  END IF;

  INSERT INTO public.users (id, email, full_name, role_id, organization_id, timezone)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(
      NULLIF(NEW.raw_user_meta_data->>'full_name', ''),
      NULLIF(split_part(NEW.email, '@', 1), ''),
      'User'
    ),
    resolved_role_id,
    resolved_org,
    COALESCE(requested_tz, 'Asia/Kolkata')
  )
  ON CONFLICT (id) DO NOTHING;

  BEGIN
    INSERT INTO public.legal_acceptances (user_id, organization_id, version, via)
    SELECT NEW.id, resolved_org, (NEW.raw_user_meta_data->>'agreed_terms')::DATE, 'signup'
    WHERE NEW.raw_user_meta_data->>'agreed_terms' ~ '^\d{4}-\d{2}-\d{2}$';
  EXCEPTION WHEN OTHERS THEN
    -- A date that is none must not stop someone from signing up. The app asks them again.
    NULL;
  END;

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Consent to AI calls.
-- ---------------------------------------------------------------------------
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS ai_call_consent_source TEXT
    CHECK (ai_call_consent_source IN ('web_form', 'written', 'verbal', 'contract', 'other')),
  ADD COLUMN IF NOT EXISTS ai_call_consent_note TEXT
    CHECK (char_length(ai_call_consent_note) <= 500),
  -- They asked not to be called again. Cleared only by a new consent, which then needs a note.
  ADD COLUMN IF NOT EXISTS ai_call_opted_out_at TIMESTAMPTZ,
  -- Where they are, when their number does not say it. Decides when they may be called.
  ADD COLUMN IF NOT EXISTS timezone TEXT;

COMMENT ON COLUMN public.contacts.ai_call_consent_source IS
  'How consent to AI calls was given. A contact with consent but no source (recorded before this column existed) is not called until someone adds it.';

-- Kept in the database rather than only in the API: the RLS policies let the web app write
-- contacts directly, and a consent that anyone can record without saying how is no proof.
CREATE OR REPLACE FUNCTION public.guard_call_consent()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  had_consent BOOLEAN := FALSE;
  opted_out BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    had_consent := OLD.ai_call_consent;
    opted_out := OLD.ai_call_opted_out_at IS NOT NULL;
  END IF;

  IF NEW.timezone IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = NEW.timezone) THEN
    RAISE EXCEPTION '% is not a time zone', NEW.timezone USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.ai_call_consent AND NOT had_consent THEN
    IF NEW.ai_call_consent_source IS NULL THEN
      RAISE EXCEPTION 'Say how this contact agreed to AI calls' USING ERRCODE = 'check_violation';
    END IF;
    IF opted_out AND NULLIF(trim(NEW.ai_call_consent_note), '') IS NULL THEN
      RAISE EXCEPTION 'This contact asked not to be called again. Note when and how they agreed since then'
        USING ERRCODE = 'check_violation';
    END IF;
    NEW.ai_call_consent_at := NOW();
    -- The service role (lead forms) has no user of its own.
    NEW.ai_call_consent_recorded_by := auth.uid();
    NEW.ai_call_opted_out_at := NULL;
  ELSIF NOT NEW.ai_call_consent AND had_consent THEN
    -- What was recorded before stays in audit_log.
    NEW.ai_call_consent_at := NULL;
    NEW.ai_call_consent_recorded_by := NULL;
    NEW.ai_call_consent_source := NULL;
    NEW.ai_call_consent_note := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER contacts_guard_call_consent BEFORE INSERT OR UPDATE ON public.contacts
  FOR EACH ROW EXECUTE FUNCTION public.guard_call_consent();

-- ---------------------------------------------------------------------------
-- 3. Calling hours and retention.
-- ---------------------------------------------------------------------------
ALTER TABLE public.organizations
  -- Whole hours in the time zone of the person called. The outer limits are the strictest
  -- common ones (8:00 to 21:00), so no setting can go beyond them.
  ADD COLUMN IF NOT EXISTS ai_call_hours_start SMALLINT NOT NULL DEFAULT 9,
  ADD COLUMN IF NOT EXISTS ai_call_hours_end SMALLINT NOT NULL DEFAULT 20,
  -- Days until recording and transcript are deleted. NULL: kept, for organizations from before
  -- this existed, until an admin decides. Deleting their recordings unasked is not ours to do.
  ADD COLUMN IF NOT EXISTS call_retention_days INTEGER,
  ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMPTZ;

ALTER TABLE public.organizations
  ADD CONSTRAINT organizations_call_hours_check
    CHECK (ai_call_hours_start >= 8 AND ai_call_hours_end <= 21 AND ai_call_hours_start < ai_call_hours_end),
  ADD CONSTRAINT organizations_call_retention_check
    CHECK (call_retention_days IS NULL OR call_retention_days BETWEEN 7 AND 3650);

ALTER TABLE public.organizations ALTER COLUMN call_retention_days SET DEFAULT 180;

ALTER TABLE public.calls
  ADD COLUMN IF NOT EXISTS content_deleted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS calls_content_age_idx ON public.calls (created_at)
  WHERE content_deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 4. What has to be deleted outside of this database.
--
-- Files, call recordings, search vectors and sign-ins live in other systems, which can be down.
-- So the functions below note what is left to delete here, in the same transaction that deletes
-- the rows naming it, and the worker carries the notes out until each has succeeded.
-- ---------------------------------------------------------------------------
CREATE TABLE public.erasures (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN (
    'proposal_file', 'voice_document', 'voice_call', 'voice_assistant', 'vectors', 'auth_user'
  )),
  ref TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  UNIQUE (kind, ref)
);

ALTER TABLE public.erasures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.erasures FROM anon, authenticated;
GRANT ALL ON public.erasures TO service_role;

-- Until now, deleting a proposal or a document left its file in Storage for good. A trigger, so
-- that every way of deleting a row is covered, including cascades.
CREATE OR REPLACE FUNCTION public.note_deleted_file()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.file_url IS NOT NULL THEN
    INSERT INTO public.erasures (kind, ref) VALUES (TG_ARGV[0], OLD.file_url)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER proposals_note_deleted_file AFTER DELETE ON public.proposals
  FOR EACH ROW EXECUTE FUNCTION public.note_deleted_file('proposal_file');
CREATE TRIGGER voice_agent_documents_note_deleted_file AFTER DELETE ON public.voice_agent_documents
  FOR EACH ROW EXECUTE FUNCTION public.note_deleted_file('voice_document');

-- ---------------------------------------------------------------------------
-- 5. Deleting an account.
--
-- Half of the schema names a user (created_by, owner_id, performed_by), so the row has to stay.
-- What makes it a person goes: name, address, picture, tokens. The row could not outlive its
-- auth.users row while a cascading foreign key tied them together, so a trigger takes over.
-- ---------------------------------------------------------------------------
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS wants_daily_brief BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_id_fkey;

-- Same function as 20260905160000_dynamic_roles.sql section 8, plus three rules: a deleted
-- account stays deleted (and gives its role back while it goes), nobody but an admin changes is_active, and an organization that is
-- being deleted may lose its last admin.
CREATE OR REPLACE FUNCTION public.guard_user_role_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  old_grants_full BOOLEAN;
  new_grants_full BOOLEAN;
  full_access_count INTEGER;
BEGIN
  IF OLD.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'This account was deleted' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.role_id IS DISTINCT FROM OLD.role_id AND NEW.deleted_at IS NULL
     AND NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only an admin may change a role' USING ERRCODE = '42501';
  END IF;

  IF NEW.deleted_at IS NOT NULL AND auth.uid() IS NOT NULL THEN
    -- Only forget_user() sets it, and nobody is signed in there.
    RAISE EXCEPTION 'Accounts are deleted through Supabase Auth' USING ERRCODE = '42501';
  END IF;

  IF NEW.is_active IS DISTINCT FROM OLD.is_active
     AND auth.uid() IS NOT NULL AND NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only an admin may change who has access' USING ERRCODE = '42501';
  END IF;

  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
    RAISE EXCEPTION 'organization_id cannot be changed' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.organizations o
    WHERE o.id = OLD.organization_id AND o.deletion_requested_at IS NOT NULL
  ) THEN
    RETURN NEW;
  END IF;

  SELECT grants_full_access INTO old_grants_full FROM public.roles WHERE id = OLD.role_id;
  SELECT grants_full_access INTO new_grants_full FROM public.roles WHERE id = NEW.role_id;

  IF (old_grants_full AND NOT new_grants_full)
     OR (OLD.is_active AND NOT NEW.is_active AND old_grants_full) THEN
    SELECT COUNT(*) INTO full_access_count
    FROM public.users u
    JOIN public.roles r ON r.id = u.role_id
    WHERE r.organization_id = OLD.organization_id AND r.grants_full_access AND u.is_active;

    IF full_access_count <= 1 THEN
      IF old_grants_full AND NOT new_grants_full THEN
        RAISE EXCEPTION 'Cannot remove the last full-access user' USING ERRCODE = 'check_violation';
      ELSE
        RAISE EXCEPTION 'Cannot deactivate the last full-access user' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Same function as section 9 there, plus the exception for an organization being deleted.
CREATE OR REPLACE FUNCTION public.guard_role_deletion_or_demotion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  remaining_full_access INTEGER;
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.organizations o
    WHERE o.id = OLD.organization_id AND o.deletion_requested_at IS NOT NULL
  ) THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF TG_OP = 'DELETE' AND OLD.grants_full_access THEN
    SELECT COUNT(*) INTO remaining_full_access
    FROM public.users u
    JOIN public.roles r ON r.id = u.role_id
    WHERE r.organization_id = OLD.organization_id AND r.grants_full_access
      AND r.id <> OLD.id AND u.is_active;
    IF remaining_full_access = 0 THEN
      RAISE EXCEPTION 'Cannot delete the organization''s last full-access role'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.grants_full_access AND NOT NEW.grants_full_access THEN
    SELECT COUNT(*) INTO remaining_full_access
    FROM public.users u
    JOIN public.roles r ON r.id = u.role_id
    WHERE r.organization_id = OLD.organization_id AND r.grants_full_access
      AND r.id <> OLD.id AND u.is_active;
    IF remaining_full_access = 0 THEN
      RAISE EXCEPTION 'Cannot remove full access from the organization''s last full-access role'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

-- Takes a person out of public.users. What they owned goes to the longest-serving admin, as
-- work must not disappear with whoever did it. Events that came from their own Google Calendar
-- do not: those were never the team's business.
CREATE OR REPLACE FUNCTION public.forget_user(p_user UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  person public.users%ROWTYPE;
  heir UUID;
  heir_role UUID;
  closing BOOLEAN;
BEGIN
  SELECT * INTO person FROM public.users WHERE id = p_user FOR UPDATE;
  IF NOT FOUND OR person.deleted_at IS NOT NULL THEN
    RETURN;
  END IF;
  SELECT deletion_requested_at IS NOT NULL INTO closing
    FROM public.organizations WHERE id = person.organization_id;

  IF NOT closing THEN
    SELECT u.id, u.role_id INTO heir, heir_role
    FROM public.users u JOIN public.roles r ON r.id = u.role_id
    WHERE u.organization_id = person.organization_id AND u.id <> p_user
      AND u.is_active AND r.grants_full_access
    ORDER BY u.created_at, u.id LIMIT 1;
    IF heir IS NULL THEN
      RAISE EXCEPTION 'Cannot delete the last full-access user' USING ERRCODE = 'check_violation';
    END IF;

    DELETE FROM public.meetings WHERE owner_id = p_user AND lead_id IS NULL;
    UPDATE public.meetings SET owner_id = heir WHERE owner_id = p_user;
    UPDATE public.leads SET owner_id = heir WHERE owner_id = p_user;
    UPDATE public.opportunities SET owner_id = heir WHERE owner_id = p_user;
    UPDATE public.tasks SET owner_id = heir WHERE owner_id = p_user;
    UPDATE public.lead_capture_keys SET owner_id = heir WHERE owner_id = p_user;
  END IF;

  DELETE FROM public.notifications WHERE user_id = p_user;
  DELETE FROM public.legal_acceptances WHERE user_id = p_user;
  DELETE FROM public.org_invites WHERE lower(email) = lower(person.email);

  UPDATE public.users
  SET email = 'deleted-' || p_user || '@deleted.invalid',
      full_name = 'Deleted user',
      avatar_url = NULL,
      google_access_token = NULL,
      google_refresh_token = NULL,
      timezone = 'UTC',
      -- Not a right any more, as the row is inactive. Otherwise the role they had could never
      -- be deleted again.
      role_id = COALESCE(heir_role, role_id),
      is_active = FALSE,
      wants_daily_brief = FALSE,
      deleted_at = NOW()
  WHERE id = p_user;
END;
$$;

-- Runs in the transaction that removes the sign-in, whoever removes it: this app, or someone in
-- the Supabase dashboard. Raising here keeps the sign-in too, so the two never disagree.
CREATE OR REPLACE FUNCTION public.handle_deleted_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.forget_user(OLD.id);
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_deleted ON auth.users;
CREATE TRIGGER on_auth_user_deleted AFTER DELETE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_deleted_user();

-- ---------------------------------------------------------------------------
-- 6. Deleting a workspace, in two steps: everyone is locked out at once, and the worker empties
-- it right after, however long that takes.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.close_organization(p_org UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.organizations SET deletion_requested_at = COALESCE(deletion_requested_at, NOW())
    WHERE id = p_org;
  -- is_active is what current_org_id() and is_admin() look at, so this ends every access.
  UPDATE public.users SET is_active = FALSE WHERE organization_id = p_org AND deleted_at IS NULL;
  UPDATE public.lead_capture_keys SET is_active = FALSE WHERE organization_id = p_org;
  UPDATE public.voice_agents SET is_active = FALSE WHERE organization_id = p_org;
  DELETE FROM public.org_invites WHERE organization_id = p_org;
END;
$$;

CREATE OR REPLACE FUNCTION public.purge_organization(p_org UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
-- A large workspace takes longer than the API roles' default limit.
SET statement_timeout TO '10min'
AS $$
BEGIN
  -- Only after close_organization(): one wrong id here would be the worst bug this file can have.
  PERFORM 1 FROM public.organizations
    WHERE id = p_org AND deletion_requested_at IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.erasures (kind, ref)
    SELECT 'auth_user', id::TEXT FROM public.users
      WHERE organization_id = p_org AND deleted_at IS NULL
    UNION SELECT 'voice_call', provider_call_id FROM public.calls
      WHERE organization_id = p_org AND provider_call_id IS NOT NULL AND content_deleted_at IS NULL
    UNION SELECT 'voice_assistant', platform_assistant_id FROM public.voice_agents
      WHERE organization_id = p_org AND platform_assistant_id IS NOT NULL
    UNION SELECT 'vectors', p_org::TEXT
  ON CONFLICT DO NOTHING;

  -- Children before what they point to.
  DELETE FROM public.notifications WHERE organization_id = p_org;
  DELETE FROM public.calls WHERE organization_id = p_org;
  DELETE FROM public.voice_agent_documents WHERE organization_id = p_org;
  UPDATE public.voice_agents SET phone_number_id = NULL WHERE organization_id = p_org;
  DELETE FROM public.phone_numbers WHERE organization_id = p_org;
  DELETE FROM public.voice_agents WHERE organization_id = p_org;
  DELETE FROM public.lead_briefs WHERE organization_id = p_org;
  DELETE FROM public.company_research WHERE organization_id = p_org;
  DELETE FROM public.deal_health_snapshots WHERE organization_id = p_org;
  DELETE FROM public.ai_usage WHERE organization_id = p_org;
  DELETE FROM public.proposals WHERE organization_id = p_org;
  DELETE FROM public.activities WHERE organization_id = p_org;
  DELETE FROM public.tasks WHERE organization_id = p_org;
  DELETE FROM public.meetings WHERE organization_id = p_org;
  DELETE FROM public.lead_intelligence WHERE organization_id = p_org;
  DELETE FROM public.opportunities WHERE organization_id = p_org;
  DELETE FROM public.leads WHERE organization_id = p_org;
  DELETE FROM public.contacts WHERE organization_id = p_org;
  DELETE FROM public.companies WHERE organization_id = p_org;
  DELETE FROM public.marketing_channel_metrics WHERE organization_id = p_org;
  DELETE FROM public.lead_capture_keys WHERE organization_id = p_org;
  DELETE FROM public.org_invites WHERE organization_id = p_org;
  DELETE FROM public.legal_acceptances WHERE organization_id = p_org;
  -- After everything that writes to it when it is deleted.
  DELETE FROM public.audit_log WHERE organization_id = p_org;
  UPDATE public.organizations SET ai_calling_compliance_ack_by = NULL WHERE id = p_org;
  DELETE FROM public.users WHERE organization_id = p_org;
  DELETE FROM public.roles WHERE organization_id = p_org;
  -- Takes the subscription row along. billing_events stay without the organization: they are
  -- the record of payments, which tax law wants kept.
  DELETE FROM public.organizations WHERE id = p_org;
  RETURN TRUE;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Retention.
-- ---------------------------------------------------------------------------

-- Recordings and transcripts that are older than their organization keeps them. The summary, the
-- outcome and the notes on the lead stay. Returns how many calls it dealt with.
CREATE OR REPLACE FUNCTION public.expire_call_content(p_limit INTEGER DEFAULT 500)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  expired UUID[];
BEGIN
  SELECT array_agg(due.id) INTO expired FROM (
    SELECT c.id FROM public.calls c JOIN public.organizations o ON o.id = c.organization_id
    WHERE c.content_deleted_at IS NULL
      AND c.status NOT IN ('queued', 'ringing', 'in_progress')
      AND o.call_retention_days IS NOT NULL
      AND c.created_at < NOW() - make_interval(days => o.call_retention_days)
    ORDER BY c.created_at LIMIT p_limit
  ) due;
  IF expired IS NULL THEN
    RETURN 0;
  END IF;
  PERFORM public.erase_call_content(expired);
  RETURN cardinality(expired);
END;
$$;

CREATE OR REPLACE FUNCTION public.erase_call_content(p_calls UUID[])
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.erasures (kind, ref)
    SELECT 'voice_call', provider_call_id FROM public.calls
    WHERE id = ANY (p_calls) AND provider_call_id IS NOT NULL
  ON CONFLICT DO NOTHING;
  -- finalize_call() copies the link to the recording onto the lead's timeline.
  UPDATE public.activities a SET metadata = a.metadata - 'recording_url'
    FROM public.calls c
    WHERE c.id = ANY (p_calls) AND a.lead_id = c.lead_id
      AND a.metadata->>'call_id' = c.id::TEXT AND a.metadata ? 'recording_url';
  UPDATE public.calls SET recording_url = NULL, transcript = NULL, content_deleted_at = NOW()
    WHERE id = ANY (p_calls);
$$;

-- Records that were deleted longer ago than they can be restored. Until now "deleted" only ever
-- meant hidden, so a contact who asked to be forgotten was not. Goes from the leaves to the
-- root, and leaves a record alone while something that is still kept points to it.
CREATE OR REPLACE FUNCTION public.purge_deleted_records(p_days INTEGER DEFAULT 30, p_limit INTEGER DEFAULT 500)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET statement_timeout TO '5min'
AS $$
DECLARE
  cutoff TIMESTAMPTZ := NOW() - make_interval(days => GREATEST(p_days, 1));
  gone UUID[];
  gone_leads UUID[];
  gone_people UUID[];
  gone_calls UUID[];
  total INTEGER := 0;
BEGIN
  -- Leads, with the opportunities under them, and opportunities on their own.
  SELECT COALESCE(array_agg(id), '{}') INTO gone_leads FROM (
    SELECT id FROM public.leads WHERE deleted_at < cutoff ORDER BY deleted_at LIMIT p_limit) l;
  SELECT COALESCE(array_agg(id), '{}') INTO gone FROM (
    SELECT id FROM public.opportunities WHERE lead_id = ANY (gone_leads)
    UNION (SELECT id FROM public.opportunities WHERE deleted_at < cutoff ORDER BY deleted_at LIMIT p_limit)) o;
  -- People, unless a lead that is kept still names them, and companies that nothing needs.
  SELECT COALESCE(array_agg(id), '{}') INTO gone_people FROM (
    SELECT ct.id FROM public.contacts ct
    WHERE ct.deleted_at < cutoff AND NOT EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.primary_contact_id = ct.id AND NOT l.id = ANY (gone_leads))
    ORDER BY ct.deleted_at LIMIT p_limit) p;

  -- Calls stay as a record that a call was made, but no longer of whom or of what was said.
  SELECT COALESCE(array_agg(id), '{}') INTO gone_calls FROM public.calls
    WHERE contact_id = ANY (gone_people) OR lead_id = ANY (gone_leads);
  PERFORM public.erase_call_content(gone_calls);
  UPDATE public.calls SET
      contact_id = CASE WHEN contact_id = ANY (gone_people) THEN NULL ELSE contact_id END,
      lead_id = CASE WHEN lead_id = ANY (gone_leads) THEN NULL ELSE lead_id END,
      to_number = CASE WHEN contact_id = ANY (gone_people) AND direction = 'outbound' THEN 'deleted' ELSE to_number END,
      from_number = CASE WHEN contact_id = ANY (gone_people) AND direction = 'inbound' THEN 'deleted' ELSE from_number END,
      summary = CASE WHEN contact_id = ANY (gone_people) THEN NULL ELSE summary END,
      ai_summary = CASE WHEN contact_id = ANY (gone_people) THEN NULL ELSE ai_summary END,
      ai_action_items = CASE WHEN contact_id = ANY (gone_people) THEN '[]'::JSONB ELSE ai_action_items END,
      script_snapshot = CASE WHEN contact_id = ANY (gone_people) THEN NULL ELSE script_snapshot END
    WHERE id = ANY (gone_calls);

  DELETE FROM public.opportunities WHERE id = ANY (gone);
  total := total + cardinality(gone);
  DELETE FROM public.leads WHERE id = ANY (gone_leads);
  total := total + cardinality(gone_leads);
  DELETE FROM public.contacts WHERE id = ANY (gone_people);
  total := total + cardinality(gone_people);
  gone := gone || gone_leads || gone_people;

  WITH empty AS (
    DELETE FROM public.companies c WHERE c.id IN (
      SELECT co.id FROM public.companies co
      WHERE co.deleted_at < cutoff
        AND NOT EXISTS (SELECT 1 FROM public.leads l WHERE l.company_id = co.id)
        AND NOT EXISTS (SELECT 1 FROM public.contacts ct WHERE ct.company_id = co.id)
      ORDER BY co.deleted_at LIMIT p_limit)
    RETURNING c.id
  )
  SELECT gone || COALESCE(array_agg(id), '{}'), total + COUNT(*)::INTEGER INTO gone, total FROM empty;

  -- The history of a record holds everything that was in it, including the entries that the
  -- deletes above have just written.
  DELETE FROM public.audit_log WHERE record_id = ANY (gone);
  RETURN total;
END;
$$;

-- History and notifications that nobody needs any more.
CREATE OR REPLACE FUNCTION public.prune_history()
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
SET statement_timeout TO '5min'
AS $$
  DELETE FROM public.audit_log WHERE occurred_at < NOW() - INTERVAL '2 years';
  DELETE FROM public.notifications WHERE created_at < NOW() - INTERVAL '180 days';
  DELETE FROM public.org_invites WHERE expires_at < NOW() - INTERVAL '30 days';
$$;

-- ---------------------------------------------------------------------------
-- 8. Who may call what. See the note at the top.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION
  public.guard_call_consent(),
  public.note_deleted_file(),
  public.handle_deleted_user(),
  public.forget_user(UUID),
  public.close_organization(UUID),
  public.purge_organization(UUID),
  public.expire_call_content(INTEGER),
  public.erase_call_content(UUID[]),
  public.purge_deleted_records(INTEGER, INTEGER),
  public.prune_history()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.close_organization(UUID),
  public.purge_organization(UUID),
  public.expire_call_content(INTEGER),
  public.purge_deleted_records(INTEGER, INTEGER),
  public.prune_history()
TO service_role;
