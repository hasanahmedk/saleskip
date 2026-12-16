-- Dashboard analytics: the heavier, chart-oriented aggregates that sit below
-- the operational overview on /dashboard. Purely additive: one new
-- SECURITY DEFINER function, scoped to the caller's account (same pattern as
-- dashboard_overview in 059). No schema changes.
--
-- AI usage is billing-class (ai_usage_log is admin+ only under RLS), so the
-- function only returns it for admin/owner callers and null otherwise.

CREATE OR REPLACE FUNCTION public.dashboard_analytics(
  p_days INTEGER,
  p_tz TEXT DEFAULT 'UTC'
) RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  v_role TEXT;
  v_tz TEXT := 'UTC';
  v_now TIMESTAMPTZ := now();
  v_start TIMESTAMPTZ;
  v_prev_start TIMESTAMPTZ;
  v_prev_end TIMESTAMPTZ;
  v_unit TEXT;
  v_step INTERVAL;
  v_response JSONB;
  v_status JSONB;
  v_heatmap JSONB;
  v_deals JSONB;
  v_broadcasts JSONB;
  v_templates JSONB;
  v_contacts JSONB;
  v_ai JSONB := NULL;
BEGIN
  SELECT p.account_id, p.account_role::text INTO v_account, v_role
  FROM profiles p
  WHERE p.user_id = auth.uid();

  IF v_account IS NULL THEN
    RAISE EXCEPTION 'caller is not a member of an account' USING ERRCODE = '42501';
  END IF;

  IF p_days IS NULL OR p_days NOT IN (1, 7, 30, 90) THEN
    RAISE EXCEPTION 'p_days must be one of 1, 7, 30, 90' USING ERRCODE = '22023';
  END IF;

  IF p_tz IS NOT NULL THEN
    BEGIN
      PERFORM v_now AT TIME ZONE p_tz;
      v_tz := p_tz;
    EXCEPTION WHEN invalid_parameter_value THEN
      v_tz := 'UTC';
    END;
  END IF;

  v_start := (date_trunc('day', v_now AT TIME ZONE v_tz) - make_interval(days => p_days - 1)) AT TIME ZONE v_tz;
  v_prev_start := v_start - make_interval(days => p_days);
  v_prev_end := v_now - make_interval(days => p_days);
  v_unit := CASE WHEN p_days = 1 THEN 'hour' ELSE 'day' END;
  v_step := CASE WHEN p_days = 1 THEN interval '1 hour' ELSE interval '1 day' END;

  -- Response times: every customer "ask" (first message of a run) paired with
  -- the next human reply, plus the first reply (human or AI) per conversation.
  WITH msgs AS (
    SELECT m.id, m.conversation_id, m.sender_type, m.ai_generated, m.status, m.created_at
    FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    WHERE c.account_id = v_account
      AND m.created_at >= v_prev_start - interval '1 day'
  ),
  human AS (
    SELECT
      conversation_id,
      created_at,
      sender_type = 'customer' AS is_customer,
      lag(sender_type = 'customer') OVER (PARTITION BY conversation_id ORDER BY created_at, id) AS prev_customer
    FROM msgs
    WHERE sender_type = 'customer' OR (sender_type = 'agent' AND status <> 'failed')
  ),
  turns AS (
    SELECT
      h.created_at AS asked_at,
      extract(epoch FROM r.created_at - h.created_at) / 60.0 AS minutes
    FROM human h
    CROSS JOIN LATERAL (
      SELECT m2.created_at
      FROM messages m2
      WHERE m2.conversation_id = h.conversation_id
        AND m2.created_at > h.created_at
        AND m2.status <> 'failed'
        AND m2.sender_type = 'agent'
      ORDER BY m2.created_at, m2.id
      LIMIT 1
    ) r
    WHERE h.is_customer
      AND h.prev_customer IS NOT TRUE
      AND h.created_at >= v_prev_start
  ),
  first_asks AS (
    SELECT DISTINCT ON (c.id) c.id AS conversation_id, m.created_at AS asked_at
    FROM conversations c
    JOIN messages m ON m.conversation_id = c.id AND m.sender_type = 'customer'
    WHERE c.account_id = v_account
      AND c.created_at >= v_prev_start
    ORDER BY c.id, m.created_at, m.id
  ),
  firsts AS (
    SELECT
      fa.asked_at,
      extract(epoch FROM r.created_at - fa.asked_at) / 60.0 AS minutes
    FROM first_asks fa
    CROSS JOIN LATERAL (
      SELECT m2.created_at
      FROM messages m2
      WHERE m2.conversation_id = fa.conversation_id
        AND m2.created_at > fa.asked_at
        AND m2.status <> 'failed'
        AND (m2.sender_type = 'agent' OR m2.ai_generated)
      ORDER BY m2.created_at, m2.id
      LIMIT 1
    ) r
  ),
  buckets AS (
    SELECT b
    FROM generate_series(
      date_trunc(v_unit, v_start AT TIME ZONE v_tz),
      date_trunc(v_unit, v_now AT TIME ZONE v_tz),
      v_step
    ) AS b
  ),
  t_by AS (
    SELECT date_trunc(v_unit, asked_at AT TIME ZONE v_tz) AS b,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY minutes) AS med,
           count(*) AS n
    FROM turns WHERE asked_at >= v_start GROUP BY 1
  ),
  f_by AS (
    SELECT date_trunc(v_unit, asked_at AT TIME ZONE v_tz) AS b,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY minutes) AS med
    FROM firsts WHERE asked_at >= v_start GROUP BY 1
  )
  SELECT jsonb_build_object(
    'series', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        't', to_char(bk.b, 'YYYY-MM-DD"T"HH24:MI'),
        'median', t_by.med,
        'firstResponse', f_by.med,
        'replies', COALESCE(t_by.n, 0)
      ) ORDER BY bk.b)
      FROM buckets bk
      LEFT JOIN t_by ON t_by.b = bk.b
      LEFT JOIN f_by ON f_by.b = bk.b
    ), '[]'::jsonb),
    'median', (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY minutes) FROM turns WHERE asked_at >= v_start),
    'medianPrevious', (
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY minutes)
      FROM turns WHERE asked_at >= v_prev_start AND asked_at < v_prev_end
    ),
    'firstResponse', (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY minutes) FROM firsts WHERE asked_at >= v_start),
    'firstResponsePrevious', (
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY minutes)
      FROM firsts WHERE asked_at >= v_prev_start AND asked_at < v_prev_end
    )
  ) INTO v_response;

  -- Conversation status snapshot and open workload per assignee.
  SELECT jsonb_build_object(
    'open', count(*) FILTER (WHERE c.status = 'open'),
    'pending', count(*) FILTER (WHERE c.status = 'pending'),
    'closed', count(*) FILTER (WHERE c.status = 'closed'),
    'unassigned', count(*) FILTER (WHERE c.status <> 'closed' AND c.assigned_agent_id IS NULL)
  ) INTO v_status
  FROM conversations c
  WHERE c.account_id = v_account;

  v_status := v_status || jsonb_build_object('assignees', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'userId', a.user_id,
      'name', a.name,
      'open', a.open_n,
      'pending', a.pending_n
    ) ORDER BY a.open_n + a.pending_n DESC, a.name NULLS LAST)
    FROM (
      SELECT p.user_id, p.full_name AS name,
             count(c2.id) FILTER (WHERE c2.status = 'open') AS open_n,
             count(c2.id) FILTER (WHERE c2.status = 'pending') AS pending_n
      FROM profiles p
      LEFT JOIN conversations c2
        ON c2.assigned_agent_id = p.user_id AND c2.account_id = v_account AND c2.status <> 'closed'
      WHERE p.account_id = v_account
      GROUP BY p.user_id, p.full_name
    ) a
    WHERE a.open_n + a.pending_n > 0
  ), '[]'::jsonb));

  -- Inbound activity by weekday (0 = Monday) and hour, in the caller's zone.
  SELECT jsonb_build_object(
    'cells', COALESCE((
      SELECT jsonb_agg(jsonb_build_array(x.dow, x.hour, x.n) ORDER BY x.dow, x.hour)
      FROM (
        SELECT (extract(isodow FROM m.created_at AT TIME ZONE v_tz)::int - 1) AS dow,
               extract(hour FROM m.created_at AT TIME ZONE v_tz)::int AS hour,
               count(*) AS n
        FROM messages m
        JOIN conversations c ON c.id = m.conversation_id
        WHERE c.account_id = v_account
          AND m.sender_type = 'customer'
          AND m.created_at >= v_start
        GROUP BY 1, 2
      ) x
    ), '[]'::jsonb)
  ) INTO v_heatmap;

  -- Won / lost deal value over time.
  WITH buckets AS (
    SELECT b
    FROM generate_series(
      date_trunc(v_unit, v_start AT TIME ZONE v_tz),
      date_trunc(v_unit, v_now AT TIME ZONE v_tz),
      v_step
    ) AS b
  ),
  closed AS (
    SELECT date_trunc(v_unit, d.closed_at AT TIME ZONE v_tz) AS b,
           count(*) FILTER (WHERE d.status = 'won') AS won,
           count(*) FILTER (WHERE d.status = 'lost') AS lost,
           COALESCE(sum(d.value) FILTER (WHERE d.status = 'won'), 0) AS won_value,
           COALESCE(sum(d.value) FILTER (WHERE d.status = 'lost'), 0) AS lost_value
    FROM deals d
    WHERE d.account_id = v_account AND d.status IN ('won', 'lost') AND d.closed_at >= v_start
    GROUP BY 1
  )
  SELECT jsonb_build_object(
    'series', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        't', to_char(bk.b, 'YYYY-MM-DD"T"HH24:MI'),
        'won', COALESCE(cl.won, 0),
        'lost', COALESCE(cl.lost, 0),
        'wonValue', COALESCE(cl.won_value, 0),
        'lostValue', COALESCE(cl.lost_value, 0)
      ) ORDER BY bk.b)
      FROM buckets bk LEFT JOIN closed cl ON cl.b = bk.b
    ), '[]'::jsonb),
    'wonValuePrevious', (
      SELECT COALESCE(sum(value), 0) FROM deals
      WHERE account_id = v_account AND status = 'won'
        AND closed_at >= v_prev_start AND closed_at < v_prev_end
    ),
    'lostValue', (
      SELECT COALESCE(sum(value), 0) FROM deals
      WHERE account_id = v_account AND status = 'lost' AND closed_at >= v_start
    ),
    'lostValuePrevious', (
      SELECT COALESCE(sum(value), 0) FROM deals
      WHERE account_id = v_account AND status = 'lost'
        AND closed_at >= v_prev_start AND closed_at < v_prev_end
    )
  ) INTO v_deals;

  -- Broadcast funnel for the period plus the most recent campaigns.
  WITH bc AS (
    SELECT b.id, b.name, b.status,
           COALESCE(b.scheduled_at, b.created_at) AS at,
           b.total_recipients, b.sent_count, b.delivered_count, b.read_count,
           b.replied_count, b.failed_count
    FROM broadcasts b
    WHERE b.account_id = v_account
      AND b.status IN ('sending', 'sent', 'failed')
      AND COALESCE(b.scheduled_at, b.created_at) >= v_start
  )
  SELECT jsonb_build_object(
    'count', (SELECT count(*) FROM bc),
    'recipients', (SELECT COALESCE(sum(total_recipients), 0) FROM bc),
    'sent', (SELECT COALESCE(sum(sent_count), 0) FROM bc),
    'delivered', (SELECT COALESCE(sum(delivered_count), 0) FROM bc),
    'read', (SELECT COALESCE(sum(read_count), 0) FROM bc),
    'replied', (SELECT COALESCE(sum(replied_count), 0) FROM bc),
    'failed', (SELECT COALESCE(sum(failed_count), 0) FROM bc),
    'recent', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', r.name, 'at', r.at,
        'recipients', r.total_recipients, 'delivered', r.delivered_count,
        'read', r.read_count, 'replied', r.replied_count, 'failed', r.failed_count
      ) ORDER BY r.at DESC)
      FROM (SELECT * FROM bc ORDER BY at DESC LIMIT 5) r
    ), '[]'::jsonb)
  ) INTO v_broadcasts;

  -- Template performance from outbound template messages; delivered counts
  -- both delivered and read.
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'name', x.template_name,
    'sent', x.sent,
    'delivered', x.delivered,
    'read', x.read_n,
    'failed', x.failed
  ) ORDER BY x.sent DESC, x.template_name), '[]'::jsonb)
  INTO v_templates
  FROM (
    SELECT m.template_name,
           count(*) AS sent,
           count(*) FILTER (WHERE m.status IN ('delivered', 'read')) AS delivered,
           count(*) FILTER (WHERE m.status = 'read') AS read_n,
           count(*) FILTER (WHERE m.status = 'failed') AS failed
    FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    WHERE c.account_id = v_account
      AND m.sender_type <> 'customer'
      AND m.content_type = 'template'
      AND m.template_name IS NOT NULL
      AND m.created_at >= v_start
    GROUP BY m.template_name
    ORDER BY count(*) DESC, m.template_name
    LIMIT 6
  ) x;

  -- New contacts over time.
  WITH buckets AS (
    SELECT b
    FROM generate_series(
      date_trunc(v_unit, v_start AT TIME ZONE v_tz),
      date_trunc(v_unit, v_now AT TIME ZONE v_tz),
      v_step
    ) AS b
  ),
  nc AS (
    SELECT date_trunc(v_unit, created_at AT TIME ZONE v_tz) AS b, count(*) AS n
    FROM contacts
    WHERE account_id = v_account AND created_at >= v_start
    GROUP BY 1
  )
  SELECT jsonb_build_object(
    'series', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        't', to_char(bk.b, 'YYYY-MM-DD"T"HH24:MI'),
        'n', COALESCE(nc.n, 0)
      ) ORDER BY bk.b)
      FROM buckets bk LEFT JOIN nc ON nc.b = bk.b
    ), '[]'::jsonb),
    'total', (SELECT count(*) FROM contacts WHERE account_id = v_account),
    'previous', (
      SELECT count(*) FROM contacts
      WHERE account_id = v_account AND created_at >= v_prev_start AND created_at < v_prev_end
    )
  ) INTO v_contacts;

  -- AI usage (tokens only: the log stores no price). Admin/owner only.
  IF v_role IN ('owner', 'admin') THEN
    WITH buckets AS (
      SELECT b
      FROM generate_series(
        date_trunc(v_unit, v_start AT TIME ZONE v_tz),
        date_trunc(v_unit, v_now AT TIME ZONE v_tz),
        v_step
      ) AS b
    ),
    u AS (
      SELECT date_trunc(v_unit, created_at AT TIME ZONE v_tz) AS b,
             count(*) AS calls,
             COALESCE(sum(total_tokens), 0) AS tokens
      FROM ai_usage_log
      WHERE account_id = v_account AND created_at >= v_start
      GROUP BY 1
    )
    SELECT jsonb_build_object(
      'series', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          't', to_char(bk.b, 'YYYY-MM-DD"T"HH24:MI'),
          'calls', COALESCE(u.calls, 0),
          'tokens', COALESCE(u.tokens, 0)
        ) ORDER BY bk.b)
        FROM buckets bk LEFT JOIN u ON u.b = bk.b
      ), '[]'::jsonb),
      'calls', (SELECT count(*) FROM ai_usage_log WHERE account_id = v_account AND created_at >= v_start),
      'tokens', (SELECT COALESCE(sum(total_tokens), 0) FROM ai_usage_log WHERE account_id = v_account AND created_at >= v_start),
      'tokensPrevious', (
        SELECT COALESCE(sum(total_tokens), 0) FROM ai_usage_log
        WHERE account_id = v_account AND created_at >= v_prev_start AND created_at < v_prev_end
      ),
      'autoReplies', (
        SELECT count(*) FROM ai_usage_log
        WHERE account_id = v_account AND mode = 'auto_reply' AND created_at >= v_start
      ),
      'drafts', (
        SELECT count(*) FROM ai_usage_log
        WHERE account_id = v_account AND mode = 'draft' AND created_at >= v_start
      ),
      'byModel', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('model', x.model, 'calls', x.calls, 'tokens', x.tokens)
                         ORDER BY x.tokens DESC, x.model)
        FROM (
          SELECT model, count(*) AS calls, COALESCE(sum(total_tokens), 0) AS tokens
          FROM ai_usage_log
          WHERE account_id = v_account AND created_at >= v_start
          GROUP BY model ORDER BY sum(total_tokens) DESC NULLS LAST LIMIT 5
        ) x
      ), '[]'::jsonb)
    ) INTO v_ai;
  END IF;

  RETURN jsonb_build_object(
    'generatedAt', v_now,
    'timeZone', v_tz,
    'days', p_days,
    'unit', v_unit,
    'response', v_response,
    'status', v_status,
    'heatmap', v_heatmap,
    'deals', v_deals,
    'broadcasts', v_broadcasts,
    'templates', v_templates,
    'contacts', v_contacts,
    'ai', v_ai
  );
END;
$$;

ALTER FUNCTION public.dashboard_analytics(INTEGER, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.dashboard_analytics(INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dashboard_analytics(INTEGER, TEXT) TO authenticated;
