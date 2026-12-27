-- AI seats, shared voice agents, billed calls with limits, negotiation, and calls that start on
-- their own (after a form, or from a list).
--
-- New tables hang on `voice_agents`, `calls`, `users` or `organizations` with ON DELETE CASCADE,
-- so purge_organization() and purge_deleted_records() take them along without naming them.

-- ---------------------------------------------------------------------------
-- 1. AI seats: which people may use AI, and are billed for it.
-- ---------------------------------------------------------------------------
ALTER TABLE public.users
  ADD COLUMN has_ai_seat BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.organization_subscriptions
  -- How many people may hold an AI seat. NULL: no paid plan yet.
  ADD COLUMN ai_seats INTEGER CHECK (ai_seats IS NULL OR ai_seats >= 0);

COMMENT ON COLUMN public.users.has_ai_seat IS
  'May use the AI features and control voice agents. Counted and guarded by guard_ai_seat(); during the trial everyone may, whatever this says.';

-- Whoever paid for AI before seats existed paid for everyone.
UPDATE public.organization_subscriptions SET ai_seats = seats WHERE plan IN ('growth', 'scale');
UPDATE public.organization_subscriptions SET ai_seats = 0 WHERE plan = 'starter';
UPDATE public.users u SET has_ai_seat = TRUE
  FROM public.organization_subscriptions s
  WHERE s.organization_id = u.organization_id AND s.plan IN ('growth', 'scale') AND u.is_active;

-- The same rule as entitlements() in packages/billing: a paid plan wins over days left on trial.
CREATE FUNCTION public.on_trial(p_org UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organization_subscriptions s
    WHERE s.organization_id = p_org AND s.trial_ends_at > NOW()
      AND NOT (s.plan <> 'trial' AND (
        s.status IN ('active', 'past_due')
        OR (s.status = 'cancelled' AND s.current_period_end > NOW())))
  );
$$;

CREATE FUNCTION public.has_ai_seat(p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT u.has_ai_seat OR public.on_trial(u.organization_id)
      -- No subscription row at all means billing is not set up. Fail open, as the API does.
      OR NOT EXISTS (SELECT 1 FROM public.organization_subscriptions s WHERE s.organization_id = u.organization_id)
    FROM public.users u WHERE u.id = p_user AND u.is_active
  ), FALSE);
$$;

-- In the database, because the web app can write `users` directly: otherwise five paid seats
-- could be handed to ten people with one request.
CREATE FUNCTION public.guard_ai_seat()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  had BOOLEAN := FALSE;
  allowed INTEGER;
  taken INTEGER;
BEGIN
  IF TG_OP = 'UPDATE' THEN had := OLD.has_ai_seat; END IF;
  IF NOT NEW.is_active THEN
    NEW.has_ai_seat := FALSE;
    RETURN NEW;
  END IF;
  IF NEW.has_ai_seat = had THEN RETURN NEW; END IF;
  IF auth.uid() IS NOT NULL AND NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only an admin may change who has AI' USING ERRCODE = '42501';
  END IF;
  IF NOT NEW.has_ai_seat THEN RETURN NEW; END IF;

  -- Locked, so that two admins can't both give away the last seat.
  SELECT s.ai_seats INTO allowed FROM public.organization_subscriptions s
    WHERE s.organization_id = NEW.organization_id FOR UPDATE;
  IF NOT FOUND OR public.on_trial(NEW.organization_id) THEN RETURN NEW; END IF;
  SELECT COUNT(*) INTO taken FROM public.users
    WHERE organization_id = NEW.organization_id AND has_ai_seat AND is_active AND id <> NEW.id;
  IF taken >= COALESCE(allowed, 0) THEN
    RAISE EXCEPTION 'All % AI seats are taken. Add seats under Settings, Billing, or take one from someone first', COALESCE(allowed, 0)
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER users_guard_ai_seat BEFORE INSERT OR UPDATE OF has_ai_seat, is_active ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.guard_ai_seat();

-- After a payment event. Nobody chosen yet: admins first, then whoever joined first. More chosen
-- than paid for: the last to join lose theirs.
CREATE FUNCTION public.fit_ai_seats(p_org UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  allowed INTEGER;
  taken INTEGER;
BEGIN
  SELECT COALESCE(ai_seats, 0) INTO allowed FROM public.organization_subscriptions
    WHERE organization_id = p_org FOR UPDATE;
  IF NOT FOUND OR public.on_trial(p_org) THEN RETURN; END IF;
  SELECT COUNT(*) INTO taken FROM public.users
    WHERE organization_id = p_org AND has_ai_seat AND is_active;
  IF taken = 0 AND allowed > 0 THEN
    UPDATE public.users SET has_ai_seat = TRUE WHERE id IN (
      SELECT u.id FROM public.users u JOIN public.roles r ON r.id = u.role_id
      WHERE u.organization_id = p_org AND u.is_active
      ORDER BY r.grants_full_access DESC, u.created_at, u.id LIMIT 1);
    -- One at a time: the guard counts the rows as they were before a statement.
    WHILE (SELECT COUNT(*) FROM public.users WHERE organization_id = p_org AND has_ai_seat AND is_active) < allowed LOOP
      UPDATE public.users SET has_ai_seat = TRUE WHERE id IN (
        SELECT u.id FROM public.users u JOIN public.roles r ON r.id = u.role_id
        WHERE u.organization_id = p_org AND u.is_active AND NOT u.has_ai_seat
        ORDER BY r.grants_full_access DESC, u.created_at, u.id LIMIT 1);
      EXIT WHEN NOT FOUND;
    END LOOP;
  ELSIF taken > allowed THEN
    UPDATE public.users SET has_ai_seat = FALSE WHERE id IN (
      SELECT u.id FROM public.users u JOIN public.roles r ON r.id = u.role_id
      WHERE u.organization_id = p_org AND u.is_active AND u.has_ai_seat
      ORDER BY r.grants_full_access, u.created_at DESC, u.id LIMIT taken - allowed);
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Voice agents are shared with the people who control them.
-- ---------------------------------------------------------------------------
CREATE TABLE public.voice_agent_controllers (
  voice_agent_id UUID NOT NULL REFERENCES public.voice_agents (id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  organization_id UUID NOT NULL,
  added_by UUID REFERENCES public.users (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (voice_agent_id, user_id)
);
CREATE INDEX voice_agent_controllers_user_idx ON public.voice_agent_controllers (user_id);

CREATE FUNCTION public.set_controller_organization()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  SELECT a.organization_id INTO NEW.organization_id FROM public.voice_agents a WHERE a.id = NEW.voice_agent_id;
  IF NOT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = NEW.user_id AND u.organization_id = NEW.organization_id AND u.is_active
  ) THEN
    RAISE EXCEPTION 'This person is not in your workspace' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER voice_agent_controllers_set_org BEFORE INSERT OR UPDATE ON public.voice_agent_controllers
  FOR EACH ROW EXECUTE FUNCTION public.set_controller_organization();

-- A deleted account keeps its row without the person. What was shared with them ends.
CREATE FUNCTION public.end_sharing_with_deleted_user()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.voice_agent_controllers WHERE user_id = NEW.id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER users_end_sharing AFTER UPDATE OF deleted_at ON public.users
  FOR EACH ROW WHEN (NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL)
  EXECUTE FUNCTION public.end_sharing_with_deleted_user();

-- One permission instead of two: a role with voice_agents.write controls every agent, all other
-- people the ones shared with them.
INSERT INTO public.role_permissions (role_id, permission_id)
  SELECT rp.role_id, w.id FROM public.role_permissions rp
    JOIN public.permissions m ON m.id = rp.permission_id AND m.resource = 'voice_agents' AND m.action = 'manage'
    JOIN public.permissions w ON w.resource = 'voice_agents' AND w.action = 'write'
  ON CONFLICT DO NOTHING;
DELETE FROM public.role_permissions WHERE permission_id IN (
  SELECT id FROM public.permissions WHERE resource = 'voice_agents' AND action = 'manage');
DELETE FROM public.permissions WHERE resource = 'voice_agents' AND action = 'manage';
UPDATE public.permissions SET description = 'See the voice agents shared with them, and calls about their own leads'
  WHERE resource = 'voice_agents' AND action = 'read';
UPDATE public.permissions SET description = 'Control every voice agent, not only the ones shared with them (needs an AI seat)'
  WHERE resource = 'voice_agents' AND action = 'write';

CREATE FUNCTION public.can_see_agent(p_user UUID, p_agent UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.voice_agents a
    WHERE a.id = p_agent AND a.organization_id = public.current_org_id(p_user)
      AND (public.is_admin(p_user) OR public.has_permission(p_user, 'voice_agents', 'write')
        OR EXISTS (SELECT 1 FROM public.voice_agent_controllers c
                   WHERE c.voice_agent_id = a.id AND c.user_id = p_user)));
$$;

CREATE FUNCTION public.can_control_agent(p_user UUID, p_agent UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_ai_seat(p_user) AND public.can_see_agent(p_user, p_agent);
$$;

DROP POLICY voice_agents_select ON public.voice_agents;
CREATE POLICY voice_agents_select ON public.voice_agents FOR SELECT USING (
  deleted_at IS NULL
  AND organization_id = (SELECT public.current_org_id(auth.uid()))
  AND ((SELECT public.is_admin(auth.uid()))
    OR (SELECT public.has_permission(auth.uid(), 'voice_agents', 'write'))
    OR EXISTS (SELECT 1 FROM public.voice_agent_controllers c
               WHERE c.voice_agent_id = voice_agents.id AND c.user_id = (SELECT auth.uid())))
);
DROP POLICY voice_agents_insert ON public.voice_agents;
CREATE POLICY voice_agents_insert ON public.voice_agents FOR INSERT WITH CHECK (
  organization_id = (SELECT public.current_org_id(auth.uid()))
  AND (SELECT public.is_admin(auth.uid())) AND (SELECT public.has_ai_seat(auth.uid()))
);
DROP POLICY voice_agents_update ON public.voice_agents;
-- Admins without an AI seat may still set limits, numbers and prices; guard_agent_settings()
-- decides which columns.
CREATE POLICY voice_agents_update ON public.voice_agents FOR UPDATE
  USING (organization_id = (SELECT public.current_org_id(auth.uid()))
    AND ((SELECT public.is_admin(auth.uid())) OR public.can_control_agent(auth.uid(), id)))
  WITH CHECK (organization_id = (SELECT public.current_org_id(auth.uid()))
    AND ((SELECT public.is_admin(auth.uid())) OR public.can_control_agent(auth.uid(), id)));
DROP POLICY voice_agents_delete ON public.voice_agents;
CREATE POLICY voice_agents_delete ON public.voice_agents FOR DELETE USING (
  organization_id = (SELECT public.current_org_id(auth.uid())) AND (SELECT public.is_admin(auth.uid()))
);

DROP POLICY phone_numbers_insert ON public.phone_numbers;
CREATE POLICY phone_numbers_insert ON public.phone_numbers FOR INSERT WITH CHECK (
  organization_id = (SELECT public.current_org_id(auth.uid())) AND (SELECT public.is_admin(auth.uid()))
);
DROP POLICY phone_numbers_update ON public.phone_numbers;
CREATE POLICY phone_numbers_update ON public.phone_numbers FOR UPDATE
  USING (organization_id = (SELECT public.current_org_id(auth.uid())) AND (SELECT public.is_admin(auth.uid())))
  WITH CHECK (organization_id = (SELECT public.current_org_id(auth.uid())) AND (SELECT public.is_admin(auth.uid())));
DROP POLICY phone_numbers_delete ON public.phone_numbers;
CREATE POLICY phone_numbers_delete ON public.phone_numbers FOR DELETE USING (
  organization_id = (SELECT public.current_org_id(auth.uid())) AND (SELECT public.is_admin(auth.uid()))
);

DROP POLICY voice_agent_documents_select ON public.voice_agent_documents;
CREATE POLICY voice_agent_documents_select ON public.voice_agent_documents FOR SELECT USING (
  organization_id = (SELECT public.current_org_id(auth.uid())) AND public.can_see_agent(auth.uid(), voice_agent_id)
);
DROP POLICY voice_agent_documents_insert ON public.voice_agent_documents;
CREATE POLICY voice_agent_documents_insert ON public.voice_agent_documents FOR INSERT WITH CHECK (
  organization_id = (SELECT public.current_org_id(auth.uid())) AND public.can_control_agent(auth.uid(), voice_agent_id)
);
DROP POLICY voice_agent_documents_delete ON public.voice_agent_documents;
CREATE POLICY voice_agent_documents_delete ON public.voice_agent_documents FOR DELETE USING (
  organization_id = (SELECT public.current_org_id(auth.uid())) AND public.can_control_agent(auth.uid(), voice_agent_id)
);

DROP POLICY calls_select ON public.calls;
CREATE POLICY calls_select ON public.calls FOR SELECT USING (
  organization_id = (SELECT public.current_org_id(auth.uid()))
  AND ((SELECT public.is_admin(auth.uid()))
    OR (SELECT public.has_permission(auth.uid(), 'voice_agents', 'write'))
    OR EXISTS (SELECT 1 FROM public.leads l WHERE l.id = calls.lead_id AND l.owner_id = (SELECT auth.uid()))
    OR EXISTS (SELECT 1 FROM public.voice_agent_controllers c
               WHERE c.voice_agent_id = calls.voice_agent_id AND c.user_id = (SELECT auth.uid())))
);

ALTER TABLE public.voice_agent_controllers ENABLE ROW LEVEL SECURITY;
CREATE POLICY voice_agent_controllers_select ON public.voice_agent_controllers FOR SELECT USING (
  organization_id = (SELECT public.current_org_id(auth.uid()))
);
CREATE POLICY voice_agent_controllers_insert ON public.voice_agent_controllers FOR INSERT WITH CHECK (
  organization_id = (SELECT public.current_org_id(auth.uid())) AND (SELECT public.is_admin(auth.uid()))
);
CREATE POLICY voice_agent_controllers_delete ON public.voice_agent_controllers FOR DELETE USING (
  organization_id = (SELECT public.current_org_id(auth.uid())) AND (SELECT public.is_admin(auth.uid()))
);

-- ---------------------------------------------------------------------------
-- 3. What an admin sets on an agent: its number, its limit, how far it may go on a price.
-- ---------------------------------------------------------------------------
ALTER TABLE public.voice_agents
  -- Price list, lowest prices and what may be traded. Checked in the API (NegotiationRules);
  -- the agent itself is never told the lowest price, see services/negotiation.py.
  ADD COLUMN negotiation JSONB NOT NULL DEFAULT '{}'::JSONB,
  ADD COLUMN monthly_call_limit INTEGER CHECK (monthly_call_limit IS NULL OR monthly_call_limit >= 0),
  -- A person's phone that calls can be passed on to.
  ADD COLUMN handoff_number TEXT;

ALTER TABLE public.phone_numbers
  -- The number's id at the voice platform. NULL: calls to it do not reach us yet.
  ADD COLUMN platform_number_id TEXT;

CREATE FUNCTION public.guard_agent_settings()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF NOT public.is_admin(auth.uid()) AND (
    NEW.negotiation IS DISTINCT FROM OLD.negotiation
    OR NEW.monthly_call_limit IS DISTINCT FROM OLD.monthly_call_limit
    OR NEW.handoff_number IS DISTINCT FROM OLD.handoff_number
    OR NEW.phone_number_id IS DISTINCT FROM OLD.phone_number_id
    OR NEW.created_by IS DISTINCT FROM OLD.created_by
    OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
  ) THEN
    RAISE EXCEPTION 'Only an admin may change this' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_ai_seat(auth.uid()) AND (
    NEW.script IS DISTINCT FROM OLD.script
    OR NEW.data_access IS DISTINCT FROM OLD.data_access
    OR NEW.name IS DISTINCT FROM OLD.name
  ) THEN
    RAISE EXCEPTION 'Changing what an agent says needs an AI seat' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER voice_agents_guard_settings BEFORE UPDATE ON public.voice_agents
  FOR EACH ROW EXECUTE FUNCTION public.guard_agent_settings();

ALTER TABLE public.erasures DROP CONSTRAINT erasures_kind_check;
ALTER TABLE public.erasures ADD CONSTRAINT erasures_kind_check CHECK (kind IN (
  'proposal_file', 'voice_document', 'voice_call', 'voice_assistant', 'voice_number', 'vectors', 'auth_user'));

CREATE FUNCTION public.note_deleted_number()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.platform_number_id IS NOT NULL THEN
    INSERT INTO public.erasures (kind, ref) VALUES ('voice_number', OLD.platform_number_id) ON CONFLICT DO NOTHING;
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER phone_numbers_note_deleted AFTER DELETE ON public.phone_numbers
  FOR EACH ROW EXECUTE FUNCTION public.note_deleted_number();

-- ---------------------------------------------------------------------------
-- 4. Calls: limits per month, and what is billed.
-- ---------------------------------------------------------------------------
ALTER TABLE public.organizations
  -- Per calendar month (UTC). NULL: no limit.
  ADD COLUMN ai_calls_in_limit INTEGER CHECK (ai_calls_in_limit IS NULL OR ai_calls_in_limit >= 0),
  ADD COLUMN ai_calls_out_limit INTEGER CHECK (ai_calls_out_limit IS NULL OR ai_calls_out_limit >= 0);

ALTER TABLE public.calls
  -- Set once, when the call is over and its record is complete.
  ADD COLUMN finalized_at TIMESTAMPTZ;
UPDATE public.calls SET finalized_at = COALESCE(ended_at, updated_at) WHERE status IN ('completed', 'failed', 'no_consent_blocked');
CREATE INDEX calls_agent_month_idx ON public.calls (voice_agent_id, created_at);

CREATE TABLE public.call_usage (
  -- Not a foreign key: what was billed outlives the record of the call.
  call_id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  voice_agent_id UUID,
  direction public.call_direction NOT NULL,
  seconds INTEGER NOT NULL CHECK (seconds > 0),
  minutes INTEGER NOT NULL CHECK (minutes > 0),
  cents INTEGER NOT NULL CHECK (cents >= 0),
  -- During the trial nothing is billed.
  is_trial BOOLEAN NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reported_at TIMESTAMPTZ,
  report_error TEXT
);
CREATE INDEX call_usage_org_idx ON public.call_usage (organization_id, occurred_at);
CREATE INDEX call_usage_unreported_idx ON public.call_usage (occurred_at) WHERE reported_at IS NULL AND NOT is_trial;
ALTER TABLE public.call_usage ENABLE ROW LEVEL SECURITY;
CREATE POLICY call_usage_select ON public.call_usage FOR SELECT USING (
  organization_id = (SELECT public.current_org_id(auth.uid())) AND (SELECT public.is_admin(auth.uid()))
);

-- Starts a call if there is room for it, and writes its row in the same step, so that two calls
-- at once can't both take the last place. A call that never connected doesn't count.
CREATE FUNCTION public.open_call(
  p_agent UUID, p_direction public.call_direction, p_to TEXT, p_from TEXT,
  p_contact UUID DEFAULT NULL, p_lead UUID DEFAULT NULL, p_initiated_by UUID DEFAULT NULL,
  p_snapshot JSONB DEFAULT NULL, p_provider_call_id TEXT DEFAULT NULL, p_trial_minutes INTEGER DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  agent public.voice_agents%ROWTYPE;
  org public.organizations%ROWTYPE;
  opened public.calls%ROWTYPE;
  month_start TIMESTAMPTZ := date_trunc('month', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  cap INTEGER;
  used INTEGER;
BEGIN
  SELECT * INTO agent FROM public.voice_agents WHERE id = p_agent AND deleted_at IS NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('refused', 'agent'); END IF;
  SELECT * INTO org FROM public.organizations WHERE id = agent.organization_id FOR UPDATE;

  IF p_provider_call_id IS NOT NULL THEN
    SELECT * INTO opened FROM public.calls WHERE provider_call_id = p_provider_call_id;
    IF FOUND THEN RETURN jsonb_build_object('call', to_jsonb(opened)); END IF;
  END IF;

  IF p_trial_minutes IS NOT NULL AND public.on_trial(org.id) THEN
    SELECT COALESCE(SUM(minutes), 0) INTO used FROM public.call_usage WHERE organization_id = org.id AND is_trial;
    IF used >= p_trial_minutes THEN
      RETURN jsonb_build_object('refused', 'trial', 'used', used, 'limit', p_trial_minutes);
    END IF;
  END IF;

  cap := CASE p_direction WHEN 'inbound' THEN org.ai_calls_in_limit ELSE org.ai_calls_out_limit END;
  IF cap IS NOT NULL THEN
    SELECT COUNT(*) INTO used FROM public.calls
      WHERE organization_id = org.id AND direction = p_direction AND created_at >= month_start
        AND status NOT IN ('failed', 'no_consent_blocked');
    IF used >= cap THEN
      RETURN jsonb_build_object('refused', 'workspace', 'used', used, 'limit', cap);
    END IF;
  END IF;
  IF agent.monthly_call_limit IS NOT NULL THEN
    SELECT COUNT(*) INTO used FROM public.calls
      WHERE voice_agent_id = agent.id AND created_at >= month_start
        AND status NOT IN ('failed', 'no_consent_blocked');
    IF used >= agent.monthly_call_limit THEN
      RETURN jsonb_build_object('refused', 'agent_limit', 'used', used, 'limit', agent.monthly_call_limit);
    END IF;
  END IF;

  INSERT INTO public.calls (organization_id, voice_agent_id, contact_id, lead_id, direction, status,
      to_number, from_number, initiated_by, script_snapshot, provider_call_id)
    VALUES (org.id, agent.id, p_contact, p_lead, p_direction,
      CASE p_direction WHEN 'inbound' THEN 'in_progress' ELSE 'queued' END::public.call_status,
      p_to, p_from, p_initiated_by, p_snapshot, p_provider_call_id)
    RETURNING * INTO opened;
  RETURN jsonb_build_object('call', to_jsonb(opened));
END;
$$;

-- Ends a call exactly once, however often the platform reports it, and writes down what it
-- costs. TRUE for the one caller that should tell people about it.
CREATE FUNCTION public.close_call(p_call UUID, p_cents_per_minute INTEGER)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c public.calls%ROWTYPE;
  secs INTEGER;
BEGIN
  UPDATE public.calls SET finalized_at = NOW() WHERE id = p_call AND finalized_at IS NULL RETURNING * INTO c;
  IF NOT FOUND THEN RETURN FALSE; END IF;
  secs := COALESCE(c.duration_seconds, CEIL(EXTRACT(EPOCH FROM c.ended_at - c.started_at))::INTEGER, 0);
  IF secs > 0 AND c.status = 'completed' THEN
    INSERT INTO public.call_usage (call_id, organization_id, voice_agent_id, direction, seconds, minutes, cents, is_trial, occurred_at)
      VALUES (c.id, c.organization_id, c.voice_agent_id, c.direction, secs, CEIL(secs / 60.0)::INTEGER,
        CEIL(secs / 60.0)::INTEGER * p_cents_per_minute, public.on_trial(c.organization_id), COALESCE(c.ended_at, NOW()))
      ON CONFLICT DO NOTHING;
  END IF;
  RETURN TRUE;
END;
$$;

-- This month's calls for the billing page. Runs with the caller's own rights.
CREATE FUNCTION public.call_usage_this_month()
RETURNS TABLE (direction public.call_direction, calls BIGINT, minutes BIGINT, cents BIGINT, trial_minutes BIGINT)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public
AS $$
  SELECT u.direction, COUNT(*), SUM(u.minutes)::BIGINT,
    COALESCE(SUM(u.cents) FILTER (WHERE NOT u.is_trial), 0)::BIGINT,
    COALESCE(SUM(u.minutes) FILTER (WHERE u.is_trial), 0)::BIGINT
  FROM public.call_usage u
  WHERE u.occurred_at >= date_trunc('month', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
  GROUP BY u.direction;
$$;

-- ---------------------------------------------------------------------------
-- 5. Calls that wait for their time: after a form, or from a list.
-- ---------------------------------------------------------------------------
CREATE TABLE public.call_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  voice_agent_id UUID NOT NULL REFERENCES public.voice_agents (id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES public.contacts (id) ON DELETE CASCADE,
  lead_id UUID REFERENCES public.leads (id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('form', 'list')),
  note TEXT CHECK (char_length(note) <= 2000),
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'calling', 'done', 'skipped', 'cancelled')),
  due_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempts INTEGER NOT NULL DEFAULT 0,
  -- Why it was skipped, or put off, in words for the person who asked for the call.
  detail TEXT,
  call_id UUID REFERENCES public.calls (id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.users (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX call_queue_once_idx ON public.call_queue (voice_agent_id, contact_id) WHERE status IN ('waiting', 'calling');
CREATE INDEX call_queue_due_idx ON public.call_queue (due_at) WHERE status = 'waiting';
CREATE TRIGGER call_queue_set_org BEFORE INSERT ON public.call_queue
  FOR EACH ROW EXECUTE FUNCTION public.set_parent_organization('voice_agents', 'voice_agent_id');
CREATE TRIGGER call_queue_touch BEFORE UPDATE ON public.call_queue
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
ALTER TABLE public.call_queue ENABLE ROW LEVEL SECURITY;
CREATE POLICY call_queue_select ON public.call_queue FOR SELECT USING (
  organization_id = (SELECT public.current_org_id(auth.uid())) AND public.can_see_agent(auth.uid(), voice_agent_id)
);

-- Takes the calls that are due, a few at a time for each workspace, so that a long list of one
-- neither rings ten people at once nor keeps the others waiting.
CREATE FUNCTION public.claim_queued_calls(p_limit INTEGER DEFAULT 20, p_at_once INTEGER DEFAULT 3)
RETURNS SETOF public.call_queue
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- A claim that came to nothing (the server stopped in between) is offered again.
  UPDATE public.call_queue SET status = 'waiting'
    WHERE status = 'calling' AND call_id IS NULL AND updated_at < NOW() - INTERVAL '10 minutes';
  RETURN QUERY
  WITH ranked AS (
    SELECT q.id, ROW_NUMBER() OVER (PARTITION BY q.organization_id ORDER BY (q.reason = 'form') DESC, q.due_at, q.id)
        + (SELECT COUNT(*) FROM public.calls c WHERE c.organization_id = q.organization_id
             AND c.direction = 'outbound' AND c.status IN ('queued', 'ringing', 'in_progress')) AS place
    FROM public.call_queue q WHERE q.status = 'waiting' AND q.due_at <= NOW()
  ), due AS (
    SELECT q.id FROM public.call_queue q JOIN ranked r ON r.id = q.id
    WHERE r.place <= p_at_once AND q.status = 'waiting'
    ORDER BY (q.reason = 'form') DESC, q.due_at LIMIT p_limit
    FOR UPDATE OF q SKIP LOCKED
  )
  UPDATE public.call_queue q SET status = 'calling', attempts = q.attempts + 1
    FROM due WHERE q.id = due.id RETURNING q.*;
END;
$$;

ALTER TABLE public.lead_capture_keys
  -- Leads from this form who agreed to it are called by this agent.
  ADD COLUMN call_back_agent_id UUID REFERENCES public.voice_agents (id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- 6. What was offered and agreed on a call.
-- ---------------------------------------------------------------------------
CREATE TABLE public.call_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  call_id UUID NOT NULL REFERENCES public.calls (id) ON DELETE CASCADE,
  lead_id UUID REFERENCES public.leads (id) ON DELETE SET NULL,
  item TEXT NOT NULL,
  currency TEXT NOT NULL,
  list_price NUMERIC(14, 2) NOT NULL,
  their_offer NUMERIC(14, 2),
  our_offer NUMERIC(14, 2),
  in_return TEXT,
  result TEXT NOT NULL CHECK (result IN ('countered', 'agreed', 'referred')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX call_offers_call_idx ON public.call_offers (call_id, created_at);
CREATE TRIGGER call_offers_set_org BEFORE INSERT ON public.call_offers
  FOR EACH ROW EXECUTE FUNCTION public.set_parent_organization('calls', 'call_id');
ALTER TABLE public.call_offers ENABLE ROW LEVEL SECURITY;
CREATE POLICY call_offers_select ON public.call_offers FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.calls c WHERE c.id = call_offers.call_id)
);

-- ---------------------------------------------------------------------------
-- 7. Who is calling: contacts by the end of their number, however it was typed.
-- ---------------------------------------------------------------------------
ALTER TABLE public.contacts
  ADD COLUMN phone_key TEXT GENERATED ALWAYS AS (NULLIF(right(regexp_replace(phone, '\D', '', 'g'), 9), '')) STORED;
CREATE INDEX contacts_phone_key_idx ON public.contacts (organization_id, phone_key) WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 8. Two-factor sign-in and grants, as for every table.
-- ---------------------------------------------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['voice_agent_controllers', 'call_usage', 'call_queue', 'call_offers'] LOOP
    EXECUTE format('CREATE POLICY mfa_required ON public.%I AS RESTRICTIVE FOR ALL TO authenticated '
      'USING ((SELECT public.mfa_satisfied())) WITH CHECK ((SELECT public.mfa_satisfied()))', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END;
$$;
GRANT INSERT, DELETE ON public.voice_agent_controllers TO authenticated;

REVOKE ALL ON FUNCTION
  public.guard_ai_seat(), public.fit_ai_seats(UUID), public.set_controller_organization(),
  public.end_sharing_with_deleted_user(), public.guard_agent_settings(), public.note_deleted_number(),
  public.open_call(UUID, public.call_direction, TEXT, TEXT, UUID, UUID, UUID, JSONB, TEXT, INTEGER),
  public.close_call(UUID, INTEGER), public.claim_queued_calls(INTEGER, INTEGER),
  public.on_trial(UUID), public.has_ai_seat(UUID), public.can_see_agent(UUID, UUID), public.can_control_agent(UUID, UUID),
  public.call_usage_this_month()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.fit_ai_seats(UUID),
  public.open_call(UUID, public.call_direction, TEXT, TEXT, UUID, UUID, UUID, JSONB, TEXT, INTEGER),
  public.close_call(UUID, INTEGER), public.claim_queued_calls(INTEGER, INTEGER), public.on_trial(UUID)
TO service_role;
-- Used inside policies, which run as whoever is asking.
GRANT EXECUTE ON FUNCTION
  public.has_ai_seat(UUID), public.can_see_agent(UUID, UUID), public.can_control_agent(UUID, UUID),
  public.call_usage_this_month()
TO authenticated, service_role;
