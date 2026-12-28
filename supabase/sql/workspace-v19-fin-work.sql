-- FinGence workspace v19: what Fin did, and one switch that stops what it does by itself. Requires workspace-v18-fin-answers.sql.
--   - organizations.fin_paused_at and fin_paused_by: set while the team has paused Fin. It is apart from pausing the processing and from
--     turning the AI off: what a person clicks still works. The server asks before every AI call that nobody clicked for.
--   - ai_calls.by_itself and work_id: whether a call was started without a click, and which calls are one piece of work. Both are empty
--     for calls from before this version. Still metadata only.
-- Four new columns and two new functions. Three functions are replaced, each with one addition: the principal says whether Fin is paused,
-- a recorded call keeps the two new columns, and the Technical log shows who started it. No existing row changes.
-- Apply it before the code. The code from before it keeps working with it.
-- Written to be re-runnable, so an existing local store (scripts/dev-store.mjs) picks it up.

alter table fingence_workspace.organizations add column if not exists fin_paused_at timestamptz;
alter table fingence_workspace.organizations add column if not exists fin_paused_by uuid references fingence_workspace.members(id) on delete set null;
alter table fingence_workspace.ai_calls add column if not exists by_itself boolean;
alter table fingence_workspace.ai_calls add column if not exists work_id uuid;

-- As in v2, plus whether Fin is paused.
create or replace function public.fingence_workspace_principal(p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; o fingence_workspace.organizations;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return null; end if;
    select * into o from fingence_workspace.organizations where id = a.organization_id;
    update fingence_workspace.sessions set last_seen_at = now() where id = a.session_id and last_seen_at < now() - interval '1 minute';
    return jsonb_build_object('sessionId', a.session_id, 'memberId', a.member_id, 'email', a.email, 'role', a.role,
        'organization', jsonb_build_object('id', o.id, 'name', o.name),
        'processing', jsonb_build_object('paused', o.processing_paused, 'reason', o.paused_reason, 'since', o.paused_at),
        'ai', jsonb_build_object('enabled', o.ai_enabled, 'since', o.ai_changed_at),
        'fin', jsonb_build_object('paused', o.fin_paused_at is not null, 'since', o.fin_paused_at));
end $$;

-- As in v3, plus who started the call and which piece of work it belongs to.
create or replace function public.fingence_workspace_record_ai_call(p_call jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare org uuid; mem uuid; job uuid; new_id uuid;
begin
    org := (p_call->>'organizationId')::uuid; mem := (p_call->>'memberId')::uuid; job := (p_call->>'jobId')::uuid;
    if not exists (select 1 from fingence_workspace.organizations o where o.id = org) then return jsonb_build_object('error', 'UNKNOWN_ORGANIZATION'); end if;
    if mem is not null and not exists (select 1 from fingence_workspace.members m where m.id = mem and m.organization_id = org) then return jsonb_build_object('error', 'MEMBER_MISMATCH'); end if;
    if job is not null and not exists (select 1 from fingence_processing.jobs x where x.id = job and x.organization_id = org::text) then job := null; end if;
    delete from fingence_workspace.ai_calls where occurred_at < now() - interval '90 days';
    insert into fingence_workspace.ai_calls (organization_id, member_id, job_id, feature, provider, model, key_label, request_id, status, verdict, reason_code,
        input_tokens, output_tokens, estimated_usd, latency_ms, processing_id, by_itself, work_id)
    values (org, mem, job, p_call->>'feature', p_call->>'provider', p_call->>'model', p_call->>'keyLabel', p_call->>'requestId', p_call->>'status', p_call->>'verdict', p_call->>'reasonCode',
        (p_call->>'inputTokens')::int, (p_call->>'outputTokens')::int, (p_call->>'estimatedUsd')::numeric, (p_call->>'latencyMs')::int, p_call->>'processingId', (p_call->>'byItself')::boolean, (p_call->>'workId')::uuid)
    returning ai_calls.id into new_id;
    return jsonb_build_object('id', new_id);
end $$;

-- As in v3, plus who started each AI call.
create or replace function public.fingence_workspace_log(p_token_hash text, p_since timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; since timestamptz;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found or fingence_workspace.rank(a.role) < 2 then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    since := greatest(coalesce(p_since, now() - interval '7 days'), now() - interval '90 days');
    return jsonb_build_object(
        'since', since,
        -- Totals for the whole period, independent of the timeline's limits (200 runs, 1,000 AI calls).
        'totals', jsonb_build_object(
            'runs', (select count(*) from fingence_ingestion.runs r where r.organization_id = a.organization_id and r.created_at >= since),
            'serverRuns', (select count(*) from fingence_ingestion.runs r join fingence_processing.jobs j on j.ingestion_run_id = r.id where r.organization_id = a.organization_id and r.created_at >= since),
            'documents', (select count(*) from fingence_ingestion.documents d join fingence_ingestion.runs r on r.id = d.run_id where r.organization_id = a.organization_id and r.created_at >= since),
            'documentsByAi', (select count(*) from fingence_ingestion.documents d join fingence_ingestion.runs r on r.id = d.run_id where r.organization_id = a.organization_id and r.created_at >= since and d.method = 'AI_LAYOUT_PROPOSAL'),
            'failedJobs', (select count(*) from fingence_processing.jobs j where j.organization_id = a.organization_id::text and j.status = 'FAILED' and j.created_at >= since),
            'aiCalls', (select count(*) from fingence_workspace.ai_calls c where c.organization_id = a.organization_id and c.occurred_at >= since),
            'aiProblems', (select count(*) from fingence_workspace.ai_calls c where c.organization_id = a.organization_id and c.occurred_at >= since
                and (c.status <> 'OK' or coalesce(c.verdict, '') in ('WITHHELD', 'QUARANTINED'))),
            'tokens', (select coalesce(sum(coalesce(c.input_tokens, 0) + coalesce(c.output_tokens, 0)), 0) from fingence_workspace.ai_calls c where c.organization_id = a.organization_id and c.occurred_at >= since),
            'estimatedUsd', (select coalesce(sum(c.estimated_usd), 0) from fingence_workspace.ai_calls c where c.organization_id = a.organization_id and c.occurred_at >= since)),
        -- AI calls per day (Malaysia time), for the whole period.
        'daily', coalesce((select jsonb_agg(jsonb_build_object('day', x.day, 'ok', x.ok, 'problem', x.problem) order by x.day) from (
            select (c.occurred_at at time zone 'Asia/Kuching')::date as day,
                count(*) filter (where not (c.status <> 'OK' or coalesce(c.verdict, '') in ('WITHHELD', 'QUARANTINED'))) as ok,
                count(*) filter (where c.status <> 'OK' or coalesce(c.verdict, '') in ('WITHHELD', 'QUARANTINED')) as problem
            from fingence_workspace.ai_calls c where c.organization_id = a.organization_id and c.occurred_at >= since group by 1) x), '[]'),
        'limits', jsonb_build_object('runs', 200, 'aiCalls', 1000),
        'runs', coalesce((select jsonb_agg(x order by x->>'at' desc) from (
            select jsonb_build_object('id', r.id, 'at', r.created_at, 'by', m.email, 'source', case when j.id is null then 'BROWSER' else 'SERVER' end, 'jobId', j.id,
                'durationMs', case when j.finished_at is not null and j.started_at is not null then (extract(epoch from j.finished_at - j.started_at) * 1000)::int end,
                'outcome', j.outcome, 'flagged', j.flagged_count, 'processingId', r.processing_id, 'pipelineVersion', r.pipeline_version, 'scope', r.scope,
                -- A server job's stages (title, decision, how many checks failed); a run recorded from the browser has none stored.
                'stages', coalesce((select jsonb_agg(jsonb_build_object('title', s->>'title', 'decision', s->>'decision', 'failedChecks', coalesce(jsonb_array_length(s->'failedChecks'), 0)))
                    from jsonb_array_elements(coalesce(j.stages, '[]')) s), '[]'),
                'documents', coalesce((select jsonb_agg(jsonb_build_object('name', d.name, 'role', d.role, 'format', d.format, 'decision', d.decision, 'method', d.method,
                        'model', d.model, 'receiptMode', d.receipt_mode, 'inputTokens', d.input_tokens, 'outputTokens', d.output_tokens, 'estimatedUsd', d.estimated_usd,
                        'checks', jsonb_array_length(d.checks), 'failedChecks', (select count(*) from jsonb_array_elements(d.checks) c where (c->>'passed')::boolean is not true)) order by d.ordinal)
                    from fingence_ingestion.documents d where d.run_id = r.id), '[]')) x
            from fingence_ingestion.runs r
            left join fingence_workspace.members m on m.id = r.member_id
            left join fingence_processing.jobs j on j.ingestion_run_id = r.id
            where r.organization_id = a.organization_id and r.created_at >= since
            order by r.created_at desc limit 200) runs), '[]'),
        'failedJobs', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'at', j.created_at, 'by', m.email, 'error', j.error, 'documents', jsonb_array_length(j.inputs)) order by j.created_at desc)
            from fingence_processing.jobs j left join fingence_workspace.members m on m.id = j.member_id
            where j.organization_id = a.organization_id::text and j.status = 'FAILED' and j.created_at >= since), '[]'),
        'aiCalls', coalesce((select jsonb_agg(x order by x->>'at' desc) from (
            select jsonb_build_object('at', c.occurred_at, 'by', m.email, 'feature', c.feature, 'provider', c.provider, 'model', c.model, 'keyLabel', c.key_label,
                'requestId', c.request_id, 'status', c.status, 'verdict', c.verdict, 'reasonCode', c.reason_code, 'inputTokens', c.input_tokens, 'outputTokens', c.output_tokens,
                'estimatedUsd', c.estimated_usd, 'latencyMs', c.latency_ms, 'jobId', c.job_id, 'processingId', c.processing_id, 'byItself', c.by_itself) x
            from fingence_workspace.ai_calls c left join fingence_workspace.members m on m.id = c.member_id
            where c.organization_id = a.organization_id and c.occurred_at >= since
            order by c.occurred_at desc limit 1000) calls), '[]'));
end $$;

-- Whether this person may let Fin go on: whoever paused it, an Admin, or anyone once that person can no longer sign in.
create or replace function fingence_workspace.may_resume_fin(p_by uuid, p_member uuid, p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
    select p_by is not distinct from p_member or fingence_workspace.rank(p_role) >= 2 or not exists (select 1 from fingence_workspace.members m where m.id = p_by and m.active)
$$;
revoke all on function fingence_workspace.may_resume_fin(uuid, uuid, text) from public, anon, authenticated;

-- Any active member pauses what Fin does by itself. Pausing again changes nothing, so the first person's pause stays theirs.
create or replace function public.fingence_workspace_pause_fin(p_token_hash text, p_paused boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; o fingence_workspace.organizations;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    if p_paused is null then return jsonb_build_object('error', 'INVALID_INPUT'); end if;
    select * into o from fingence_workspace.organizations where id = a.organization_id for update;
    if p_paused = (o.fin_paused_at is not null) then return jsonb_build_object('paused', p_paused); end if;
    if not p_paused and not fingence_workspace.may_resume_fin(o.fin_paused_by, a.member_id, a.role) then return jsonb_build_object('error', 'NOT_YOURS'); end if;
    update fingence_workspace.organizations set fin_paused_at = case when p_paused then now() end, fin_paused_by = case when p_paused then a.member_id end where id = a.organization_id;
    perform fingence_workspace.log(a.organization_id, a.member_id, case when p_paused then 'fin.paused' else 'fin.resumed' end, a.organization_id);
    return jsonb_build_object('paused', p_paused);
end $$;

-- What the AI did for the team since a time (at most 90 days back), one row for each piece of work, for any active member. What a teammate asked
-- is only for an Admin and above, who see it on the Technical log too. The totals cover the same work as the list, also past its limit.
create or replace function public.fingence_workspace_fin_work(p_token_hash text, p_since timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; o fingence_workspace.organizations; since timestamptz;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    select * into o from fingence_workspace.organizations where id = a.organization_id;
    since := greatest(coalesce(p_since, now() - interval '30 days'), now() - interval '90 days');
    return (
        with work as (
            select c.work_id, min(c.occurred_at - make_interval(secs => c.latency_ms / 1000.0)) as started, max(c.occurred_at) as ended, count(*)::int as calls, bool_or(c.by_itself) as by_itself,
                (array_agg(c.feature order by c.occurred_at))[1] as feature, (array_agg(c.member_id order by c.occurred_at))[1] as member_id, max(c.processing_id) as processing_id,
                (array_agg(c.status order by c.occurred_at desc))[1] as status, (array_agg(c.verdict order by c.occurred_at desc))[1] as verdict,
                sum(c.estimated_usd) as usd, (count(*) filter (where c.estimated_usd is null and c.status = 'OK'))::int as unpriced
            from fingence_workspace.ai_calls c
            where c.organization_id = a.organization_id and c.occurred_at >= since and c.work_id is not null
                -- Refused by FinGence's own rules: no AI was asked.
                and c.reason_code is distinct from 'REFUSED_BEFORE_MODEL'
                and (fingence_workspace.rank(a.role) >= 2 or c.member_id = a.member_id or c.feature not in ('fin-assistant', 'finance-qa', 'finance-chat'))
            group by c.work_id
        )
        select jsonb_build_object('since', since, 'everyone', fingence_workspace.rank(a.role) >= 2, 'limit', 100,
            'paused', case when o.fin_paused_at is not null then jsonb_build_object('at', o.fin_paused_at, 'by', (select m.email from fingence_workspace.members m where m.id = o.fin_paused_by),
                'mine', o.fin_paused_by is not distinct from a.member_id, 'mayResume', fingence_workspace.may_resume_fin(o.fin_paused_by, a.member_id, a.role)) end,
            'totals', (select jsonb_build_object('byItself', jsonb_build_object('works', count(*) filter (where w.by_itself), 'usd', sum(w.usd) filter (where w.by_itself), 'unpriced', coalesce(sum(w.unpriced) filter (where w.by_itself), 0)),
                'asked', jsonb_build_object('works', count(*) filter (where not w.by_itself), 'usd', sum(w.usd) filter (where not w.by_itself), 'unpriced', coalesce(sum(w.unpriced) filter (where not w.by_itself), 0))) from work w),
            'works', coalesce((select jsonb_agg(jsonb_build_object('id', w.work_id, 'at', w.started, 'feature', w.feature, 'byItself', w.by_itself, 'by', m.email, 'mine', w.member_id is not distinct from a.member_id, 'calls', w.calls,
                    'seconds', round(extract(epoch from w.ended - w.started)::numeric, 1), 'usd', w.usd, 'unpriced', w.unpriced, 'status', w.status, 'verdict', w.verdict, 'business', r.business_name, 'period', r.period) order by w.started desc, w.work_id)
                -- The latest of everything, and the latest that started by itself: those are never pushed out by what people asked for.
                from (select x.*, row_number() over (order by x.started desc, x.work_id) as n, row_number() over (partition by x.by_itself order by x.started desc, x.work_id) as n_kind from work x) w
                left join fingence_workspace.members m on m.id = w.member_id
                left join lateral (select s.business_name, s.period from fingence_workspace.saved_runs s where s.organization_id = a.organization_id and s.processing_id = w.processing_id order by s.created_at desc limit 1) r on true
                where w.n <= 100 or (w.by_itself and w.n_kind <= 100)), '[]')));
end $$;

do $$ declare f text; begin
    foreach f in array array['fingence_workspace_principal(text)', 'fingence_workspace_record_ai_call(jsonb)', 'fingence_workspace_log(text, timestamptz)', 'fingence_workspace_pause_fin(text, boolean)', 'fingence_workspace_fin_work(text, timestamptz)'] loop
        execute format('revoke execute on function public.%s from public, anon, authenticated', f);
        execute format('grant execute on function public.%s to service_role', f);
    end loop;
end $$;
