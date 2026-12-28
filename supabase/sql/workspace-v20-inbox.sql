-- FinGence workspace v20: the company inbox and the morning check. Requires workspace-v19-fin-work.sql.
--   - inboxes: whether the team's inbox is on, since when, and who turned it on. The papers themselves are not kept here: they are worked out from
--     the date (lib/inbox/company.ts), and a morning that finds something keeps its papers as a saved run.
--   - fin_mornings: one row for each set of papers Fin looked at, with what came of it. The same papers are looked at once, by whoever comes
--     first: after a weekend there is nothing new to look at, and what was said of Friday's papers stands.
--   - fin_things: what Fin said, at most three a morning. `key` names the record or the rule, once for the organization: nothing is said twice.
--   - saved_runs.by_fin: a run that Fin saved by itself, so it belongs to no person. Only an Admin deletes it.
-- Three new tables, one new column and seven functions the app calls. Five functions are replaced: plan_save, save_run and save_finding also take work without a
-- member, the history says whose a run is, and the backup knows the new tables. No existing row changes.
-- Apply it before the code. The code from before it keeps working with it. RLS is forced with no policies; the functions are SECURITY DEFINER and
-- for the service role only. Written to be re-runnable, so an existing local store (scripts/dev-store.mjs) picks it up.

alter table fingence_workspace.saved_runs add column if not exists by_fin boolean not null default false;

create table if not exists fingence_workspace.inboxes (
    organization_id uuid primary key references fingence_workspace.organizations(id),
    company text not null check (length(company) between 1 and 64),
    member_id uuid references fingence_workspace.members(id) on delete set null,
    started_at timestamptz not null default now(),
    -- Set while it is off. What Fin said before stays, so turning it on again says nothing twice.
    stopped_at timestamptz
);
create table if not exists fingence_workspace.fin_mornings (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references fingence_workspace.organizations(id),
    -- The day Fin looked, in Malaysia, where the team works, and the last day the papers hold.
    day date not null,
    through date not null,
    status text not null check (status in ('RUNNING', 'QUIET', 'FOUND', 'FAILED')),
    reason text check (reason ~ '^[A-Z0-9_]{1,64}$'),
    papers jsonb not null default '[]' check (jsonb_typeof(papers) = 'array' and jsonb_array_length(papers) <= 10),
    -- Everything open in those papers, and what was new but did not fit in three.
    still_open int check (still_open >= 0),
    more int not null default 0 check (more >= 0),
    -- From when on the next papers are news for the rules of the team: `through`, or earlier when a find of a rule did not fit.
    watch_since date,
    run_id uuid references fingence_workspace.saved_runs(id) on delete set null,
    -- Who clicked, or null when it began by itself.
    member_id uuid references fingence_workspace.members(id) on delete set null,
    by_itself boolean not null,
    started_at timestamptz not null default now(),
    finished_at timestamptz,
    unique (organization_id, through)
);
create table if not exists fingence_workspace.fin_things (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references fingence_workspace.organizations(id),
    morning_id uuid not null references fingence_workspace.fin_mornings(id) on delete cascade,
    place int not null check (place between 1 and 3),
    kind text not null check (kind in ('OPEN', 'WATCH')),
    key text not null check (length(key) between 3 and 200),
    -- The day of the record it is about; null for one about a whole month.
    about_day date,
    -- What was said: a title, the sentences and how it ends. Written by the server after every check. A teammate's own sentence is not copied
    -- here: `told` names it, so taking it back takes it from every card too.
    content jsonb not null check (jsonb_typeof(content) = 'object' and pg_column_size(content) < 20000),
    created_at timestamptz not null default now(),
    -- The morning it was no longer open in the papers.
    settled_on date,
    not_useful_at timestamptz,
    not_useful_by uuid references fingence_workspace.members(id) on delete set null,
    unique (organization_id, key)
);
create index if not exists fin_things_morning on fingence_workspace.fin_things (morning_id, place);
do $$ declare t text; begin
    foreach t in array array['inboxes', 'fin_mornings', 'fin_things'] loop
        execute format('alter table fingence_workspace.%I enable row level security', t);
        execute format('alter table fingence_workspace.%I force row level security', t);
        execute format('revoke all on fingence_workspace.%I from public, anon, authenticated', t);
    end loop;
end $$;

-- Why work that nobody clicked for may not go on for an organization, or null. For work that has no session, such as the morning check.
create or replace function fingence_workspace.fin_refused(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$
    select case when o.id is null then 'UNKNOWN_ORGANIZATION' when o.processing_paused then 'PROCESSING_PAUSED' when o.fin_paused_at is not null then 'FIN_PAUSED' end
    from (select p_org as wanted) w left join fingence_workspace.organizations o on o.id = w.wanted
$$;
revoke all on function fingence_workspace.fin_refused(uuid) from public, anon, authenticated;
create or replace function public.fingence_workspace_fin_may(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
    select jsonb_build_object('refused', coalesce(fingence_workspace.fin_refused(p_org), (select 'AI_OFF' from fingence_workspace.organizations o where o.id = p_org and not o.ai_enabled)))
$$;

-- A check that broke off without a word: ten minutes is longer than any request lives.
create or replace function fingence_workspace.cut_off(d fingence_workspace.fin_mornings) returns boolean
language sql stable set search_path = '' as $$ select d.status = 'RUNNING' and d.started_at <= now() - interval '10 minutes' $$;
revoke all on function fingence_workspace.cut_off(fingence_workspace.fin_mornings) from public, anon, authenticated;

-- The inbox and the last 31 mornings, newest first, for any active member.
create or replace function fingence_workspace.inbox_of(p_org uuid, p_member uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
    select jsonb_build_object(
        'inbox', (select jsonb_build_object('company', i.company, 'since', i.started_at, 'by', m.email, 'mine', i.member_id is not distinct from p_member) from fingence_workspace.inboxes i left join fingence_workspace.members m on m.id = i.member_id
            where i.organization_id = p_org and i.stopped_at is null),
        'mornings', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'day', d.day, 'status', case when fingence_workspace.cut_off(d) then 'FAILED' else d.status end, 'reason', case when fingence_workspace.cut_off(d) then 'CUT_OFF' else d.reason end, 'through', d.through, 'papers', d.papers, 'stillOpen', d.still_open, 'more', d.more, 'at', coalesce(d.finished_at, d.started_at),
                'run', d.run_id, 'byItself', d.by_itself, 'by', m.email, 'mine', d.member_id is not null and d.member_id = p_member,
                'things', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'content', (t.content - 'told') || jsonb_build_object('asked', (select jsonb_build_object('said', w.said, 'by', wm.email) from fingence_workspace.fin_told w left join fingence_workspace.members wm on wm.id = w.member_id where w.id::text = t.content->>'told' and w.organization_id = p_org)), 'settledOn', t.settled_on, 'notUseful', t.not_useful_at is not null) order by t.place) from fingence_workspace.fin_things t where t.morning_id = d.id), '[]')) order by d.through desc)
            from (select * from fingence_workspace.fin_mornings x where x.organization_id = p_org order by x.through desc limit 31) d left join fingence_workspace.members m on m.id = d.member_id), '[]'))
$$;
revoke all on function fingence_workspace.inbox_of(uuid, uuid) from public, anon, authenticated;
create or replace function public.fingence_workspace_inbox(p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    return fingence_workspace.inbox_of(a.organization_id, a.member_id);
end $$;

-- An Admin turns the inbox on or off. Doing it twice changes nothing.
create or replace function public.fingence_workspace_set_inbox(p_token_hash text, p_on boolean, p_company text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; was boolean;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found or fingence_workspace.rank(a.role) < 2 then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    if p_on is null or (p_on and (p_company is null or length(p_company) not between 1 and 64)) then return jsonb_build_object('error', 'INVALID_INPUT'); end if;
    perform pg_advisory_xact_lock(hashtextextended(a.organization_id::text || 'inbox', 0));
    was := exists (select 1 from fingence_workspace.inboxes i where i.organization_id = a.organization_id and i.stopped_at is null);
    if p_on and not was then
        insert into fingence_workspace.inboxes (organization_id, company, member_id) values (a.organization_id, p_company, a.member_id)
        on conflict (organization_id) do update set company = excluded.company, member_id = excluded.member_id, started_at = now(), stopped_at = null;
    elsif was and not p_on then update fingence_workspace.inboxes i set stopped_at = now() where i.organization_id = a.organization_id;
    end if;
    if p_on <> was then perform fingence_workspace.log(a.organization_id, a.member_id, case when p_on then 'inbox.on' else 'inbox.off' end, null); end if;
    return fingence_workspace.inbox_of(a.organization_id, a.member_id);
end $$;

-- Papers that were looked at, or that someone is at work on. One that broke off is free again.
create or replace function fingence_workspace.morning_taken(d fingence_workspace.fin_mornings) returns text
language sql stable set search_path = '' as $$
    select case when d.id is null or d.status = 'FAILED' or fingence_workspace.cut_off(d) then null when d.status <> 'RUNNING' then 'ALREADY_LOOKED' else 'BUSY' end
$$;
revoke all on function fingence_workspace.morning_taken(fingence_workspace.fin_mornings) from public, anon, authenticated;

-- The organizations that have not looked at these papers yet, for the daily check.
create or replace function public.fingence_workspace_mornings_due(p_through date) returns jsonb
language sql stable security definer set search_path = '' as $$
    select coalesce(jsonb_agg(i.organization_id order by i.organization_id), '[]') from fingence_workspace.inboxes i
        left join fingence_workspace.fin_mornings d on d.organization_id = i.organization_id and d.through = p_through
    where i.stopped_at is null and fingence_workspace.fin_refused(i.organization_id) is null and fingence_workspace.morning_taken(d) is null
$$;

-- Takes the papers up to a day, or says why not, with what the check needs to know. The server has already checked the session of whoever
-- clicked; without a member it began by itself, and then the team's pause holds.
create or replace function public.fingence_workspace_begin_morning(p_org uuid, p_member uuid, p_day date, p_through date, p_business text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d fingence_workspace.fin_mornings; refused text := fingence_workspace.fin_refused(p_org); taken text;
begin
    if p_member is not null and not exists (select 1 from fingence_workspace.members m where m.id = p_member and m.organization_id = p_org and m.active) then return jsonb_build_object('error', 'MEMBER_MISMATCH'); end if;
    if p_day is null or p_through is null or p_business is null then return jsonb_build_object('error', 'INVALID_INPUT'); end if;
    if refused is not null and not (p_member is not null and refused = 'FIN_PAUSED') then return jsonb_build_object('error', refused); end if;
    perform pg_advisory_xact_lock(hashtextextended(p_org::text || 'inbox', 0));
    if not exists (select 1 from fingence_workspace.inboxes i where i.organization_id = p_org and i.stopped_at is null) then return jsonb_build_object('error', 'INBOX_OFF'); end if;
    select * into d from fingence_workspace.fin_mornings x where x.organization_id = p_org and x.through = p_through;
    taken := fingence_workspace.morning_taken(d);
    if taken is not null then return jsonb_build_object('error', taken); end if;
    insert into fingence_workspace.fin_mornings (organization_id, day, through, status, member_id, by_itself) values (p_org, p_day, p_through, 'RUNNING', p_member, p_member is null)
    on conflict (organization_id, through) do update set status = 'RUNNING', day = excluded.day, reason = null, member_id = excluded.member_id, by_itself = excluded.by_itself, started_at = now(), finished_at = null
    returning * into d;
    return jsonb_build_object('id', d.id, 'startedAt', d.started_at, 'ai', (select o.ai_enabled from fingence_workspace.organizations o where o.id = p_org),
        'since', (select coalesce(x.watch_since, x.through) from fingence_workspace.fin_mornings x where x.organization_id = p_org and x.status in ('QUIET', 'FOUND') and x.through < p_through order by x.through desc limit 1),
        'said', coalesce((select jsonb_agg(jsonb_build_object('key', t.key, 'kind', t.kind, 'day', t.about_day, 'settled', t.settled_on is not null)) from fingence_workspace.fin_things t where t.organization_id = p_org), '[]'),
        'told', fingence_workspace.told_of(p_org, null), 'answers', fingence_workspace.answers_of(p_org, null, p_business));
end $$;

-- What came of a morning. Only whoever took it may finish it (p_started), so one that was given up and taken again is not written over.
create or replace function public.fingence_workspace_finish_morning(p_id uuid, p_started timestamptz, p_result jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d fingence_workspace.fin_mornings;
begin
    select * into d from fingence_workspace.fin_mornings x where x.id = p_id for update;
    if not found or d.status <> 'RUNNING' or d.started_at <> p_started then return jsonb_build_object('error', 'NOT_YOURS'); end if;
    if p_result->>'status' not in ('QUIET', 'FOUND', 'FAILED') then return jsonb_build_object('error', 'INVALID_INPUT'); end if;
    update fingence_workspace.fin_mornings x set status = p_result->>'status', reason = p_result->>'reason', watch_since = (p_result->>'watchSince')::date, papers = coalesce(p_result->'papers', '[]'),
        still_open = (p_result->>'stillOpen')::int, more = coalesce((p_result->>'more')::int, 0) + greatest(jsonb_array_length(coalesce(p_result->'things', '[]')) - 3, 0), run_id = (select r.id from fingence_workspace.saved_runs r where r.id = (p_result->>'run')::uuid and r.organization_id = d.organization_id), finished_at = now() where x.id = d.id;
    insert into fingence_workspace.fin_things (organization_id, morning_id, place, kind, key, about_day, content)
    select d.organization_id, d.id, n::int, t->>'kind', t->>'key', (t->>'day')::date,
        -- One card that is too long to keep loses its sentences, and never the whole morning.
        case when pg_column_size(t->'content') < 19000 then t->'content' else (t->'content') || '{"sentences": [], "by": null}' end from jsonb_array_elements(coalesce(p_result->'things', '[]')) with ordinality as x(t, n)
    -- Three is the most a morning says. Any beyond that count as `more`, and are news again the next time.
    where n <= 3 on conflict (organization_id, key) do nothing;
    -- A key that is there was said already. When that holds for all of them, this morning has nothing new.
    if p_result->>'status' = 'FOUND' and not exists (select 1 from fingence_workspace.fin_things t where t.morning_id = d.id) then update fingence_workspace.fin_mornings x set status = 'QUIET' where x.id = d.id; end if;
    update fingence_workspace.fin_things t set settled_on = d.day where t.organization_id = d.organization_id and t.settled_on is null and t.key in (select jsonb_array_elements_text(coalesce(p_result->'settled', '[]')));
    return jsonb_build_object('ok', true);
end $$;

-- Whether something Fin said was of use. Any active member says so, and may take it back. It changes no record and no other morning.
create or replace function public.fingence_workspace_thing_useful(p_token_hash text, p_id uuid, p_useful boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    if p_useful is null then return jsonb_build_object('error', 'INVALID_INPUT'); end if;
    update fingence_workspace.fin_things t set not_useful_at = case when not p_useful then now() end, not_useful_by = case when not p_useful then a.member_id end where t.id = p_id and t.organization_id = a.organization_id;
    if not found then return jsonb_build_object('error', 'NOT_FOUND'); end if;
    return fingence_workspace.inbox_of(a.organization_id, a.member_id);
end $$;

-- As in v6, and without a member for a run that Fin saves by itself.
create or replace function public.fingence_workspace_plan_save(p_org uuid, p_member uuid, p_files jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare usage jsonb; missing jsonb; needed bigint;
begin
    if p_member is not null and not exists (select 1 from fingence_workspace.members m where m.id = p_member and m.organization_id = p_org and m.active) then return jsonb_build_object('error', 'MEMBER_MISMATCH'); end if;
    usage := fingence_workspace.saved_usage(p_org);
    select coalesce(jsonb_agg(jsonb_build_object('sha256', f->>'sha256', 'key', gen_random_uuid())), '[]'), coalesce(sum((f->>'bytes')::bigint), 0) into missing, needed
    from jsonb_array_elements(p_files) f
    where not exists (select 1 from fingence_workspace.saved_files s where s.organization_id = p_org and s.sha256 = f->>'sha256');
    return jsonb_build_object('upload', missing, 'filesFit', (usage->>'filesBytes')::bigint + needed <= (usage->>'filesCap')::bigint,
        'rowsFit', (usage->>'rowsBytes')::bigint < (usage->>'rowsCap')::bigint);
end $$;

-- As in v6, and without a member for a run that Fin saves by itself, which is then marked as Fin's.
create or replace function public.fingence_workspace_save_run(p_org uuid, p_member uuid, p_run jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare kept boolean := coalesce((p_run->>'filesKept')::boolean, false); new_id uuid; usage jsonb;
begin
    if p_member is not null and not exists (select 1 from fingence_workspace.members m where m.id = p_member and m.organization_id = p_org and m.active) then return jsonb_build_object('error', 'MEMBER_MISMATCH'); end if;
    usage := fingence_workspace.saved_usage(p_org);
    if (usage->>'rowsBytes')::bigint >= (usage->>'rowsCap')::bigint then return jsonb_build_object('error', 'STORAGE_FULL'); end if;
    if kept then
        insert into fingence_workspace.saved_files (organization_id, sha256, bytes, content_type, object_key)
        select p_org, d->>'sha256', (d->>'bytes')::bigint, d->>'contentType', (d->>'objectKey')::uuid from jsonb_array_elements(p_run->'documents') d
        where d->>'objectKey' is not null
        on conflict (organization_id, sha256) do nothing;
        -- A document this save did not upload must still be stored (a concurrent delete may have removed it): if not, re-plan.
        if exists (select 1 from jsonb_array_elements(p_run->'documents') d
                   where not exists (select 1 from fingence_workspace.saved_files f where f.organization_id = p_org and f.sha256 = d->>'sha256')) then
            return jsonb_build_object('error', 'FILES_CHANGED');
        end if;
    end if;
    insert into fingence_workspace.saved_runs (organization_id, member_id, processed_at, processing_id, pipeline_version, status, business_id, business_name, period, currency,
        documents, confidence, report, bundle, files_kept, by_fin)
    values (p_org, p_member, (p_run->>'processedAt')::timestamptz, p_run->>'processingId', p_run->>'pipelineVersion', p_run->>'status', p_run->>'businessId', p_run->>'businessName',
        p_run->>'period', p_run->>'currency',
        (select coalesce(jsonb_agg((d - 'objectKey') || jsonb_build_object('stored', kept)), '[]') from jsonb_array_elements(p_run->'documents') d),
        -- A quarantined run has no report: JSON null becomes SQL NULL (the column takes an object or NULL).
        p_run->'confidence', nullif(p_run->'report', 'null'::jsonb), p_run->'bundle', kept, p_member is null)
    returning saved_runs.id into new_id;
    return jsonb_build_object('id', new_id, 'filesKept', kept);
end $$;

-- As in v13, plus whether Fin saved the run by itself.
create or replace function public.fingence_workspace_history(p_token_hash text, p_scope text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    return jsonb_build_object(
        'usage', fingence_workspace.saved_usage(a.organization_id),
        'runs', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'at', r.processed_at, 'by', m.email, 'mine', r.member_id is not distinct from a.member_id, 'processingId', r.processing_id,
                'status', r.status, 'businessId', r.business_id, 'businessName', r.business_name, 'period', r.period, 'currency', r.currency,
                'documents', (select jsonb_agg(jsonb_build_object('name', d->>'name', 'bytes', (d->>'bytes')::bigint, 'stored', (d->>'stored')::boolean, 'sha256', d->>'sha256') order by n) from jsonb_array_elements(r.documents) with ordinality as x(d, n)),
                'confidence', r.confidence, 'filesKept', r.files_kept, 'byFin', r.by_fin) order by r.processed_at desc)
            from fingence_workspace.saved_runs r left join fingence_workspace.members m on m.id = r.member_id
            where r.organization_id = a.organization_id and (p_scope = 'all' or r.member_id = a.member_id)), '[]'));
end $$;

-- As in v14, and without a member for what Fin found by itself.
create or replace function public.fingence_workspace_save_finding(p_org uuid, p_member uuid, p_processing text, p_kind text, p_content jsonb, p_over timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare written int;
begin
    if p_member is not null and not exists (select 1 from fingence_workspace.members m where m.id = p_member and m.organization_id = p_org and m.active) then return jsonb_build_object('error', 'MEMBER_MISMATCH'); end if;
    if not exists (select 1 from fingence_workspace.saved_runs r where r.organization_id = p_org and r.processing_id = p_processing) then return jsonb_build_object('error', 'NOT_FOUND'); end if;
    insert into fingence_workspace.fin_findings (organization_id, member_id, processing_id, kind, content) values (p_org, p_member, p_processing, p_kind, p_content)
    on conflict (organization_id, processing_id, kind) do update set member_id = excluded.member_id, content = excluded.content, created_at = now()
        where p_over is null or fin_findings.created_at = p_over;
    get diagnostics written = row_count;
    return jsonb_build_object('ok', true, 'kept', written > 0);
end $$;

-- As in v18, with the new tables at the end of its list.
create or replace function public.fingence_workspace_backup(p_token_hash text, p_table text, p_offset int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; page int; mine text; ordered text; key text; found_rows jsonb; fingerprint text;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found or a.role <> 'SUPERADMIN' then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    if p_offset is null or p_offset < 0 then return jsonb_build_object('error', 'INVALID_PAGE'); end if;
    -- The table names, their owner and their order are fixed here; the caller only picks one from this list.
    select t.page, t.mine, t.ordered, t.key into page, mine, ordered, key from (values
        ('organizations', 100, 'id = $1', 'id', 'id'),
        ('members', 100, 'organization_id = $1', 'created_at, id', 'id'),
        ('audit', 500, 'organization_id = $1', 'id', 'id'),
        ('preferences', 100, 'member_id in (select m.id from fingence_workspace.members m where m.organization_id = $1)', 'member_id', 'member_id'),
        ('assistant_settings', 100, 'member_id in (select m.id from fingence_workspace.members m where m.organization_id = $1)', 'member_id', 'member_id'),
        ('uat_results', 100, 'organization_id = $1', 'member_id', 'member_id'),
        ('ai_calls', 500, 'organization_id = $1', 'id', 'id'),
        ('saved_files', 500, 'organization_id = $1', 'sha256', 'sha256'),
        ('saved_runs', 10, 'organization_id = $1', 'created_at, id', 'id'),
        ('item_work', 500, 'organization_id = $1', 'created_at, id', 'id'),
        ('fin_findings', 5, 'organization_id = $1', 'created_at, id', 'id'),
        ('fin_told', 500, 'organization_id = $1', 'created_at, id', 'id'),
        ('fin_answers', 500, 'organization_id = $1', 'created_at, id', 'id'),
        ('inboxes', 100, 'organization_id = $1', 'organization_id', 'organization_id'),
        ('fin_mornings', 200, 'organization_id = $1', 'day, id', 'id'),
        ('fin_things', 200, 'organization_id = $1', 'created_at, id', 'id')
    ) as t(name, page, mine, ordered, key) where t.name = p_table;
    if page is null then return jsonb_build_object('error', 'UNKNOWN_TABLE'); end if;
    -- The fingerprint is of every key the table has, in order, so the caller can tell that it read exactly those rows. One
    -- statement for the page and the fingerprint: they describe the same moment.
    execute format('select coalesce(jsonb_agg(to_jsonb(t) - ''password_hash''), ''[]''), (select md5(coalesce(string_agg(%5$I::text, '','' order by %3$s), '''')) from fingence_workspace.%1$I where %2$s) from (select * from fingence_workspace.%1$I where %2$s order by %3$s limit %4$s offset $2) t', p_table, mine, ordered, page, key)
        into found_rows, fingerprint using a.organization_id, p_offset;
    if p_table = 'organizations' and p_offset = 0 then perform fingence_workspace.log(a.organization_id, a.member_id, 'backup.started', null); end if;
    return jsonb_build_object('rows', found_rows, 'next', case when jsonb_array_length(found_rows) = page then p_offset + page end, 'key', key, 'fingerprint', fingerprint);
end $$;

do $$ declare f text; begin
    foreach f in array array['fingence_workspace_fin_may(uuid)', 'fingence_workspace_inbox(text)', 'fingence_workspace_set_inbox(text, boolean, text)', 'fingence_workspace_mornings_due(date)', 'fingence_workspace_begin_morning(uuid, uuid, date, date, text)',
        'fingence_workspace_finish_morning(uuid, timestamptz, jsonb)', 'fingence_workspace_thing_useful(text, uuid, boolean)', 'fingence_workspace_plan_save(uuid, uuid, jsonb)', 'fingence_workspace_save_run(uuid, uuid, jsonb)',
        'fingence_workspace_history(text, text)', 'fingence_workspace_save_finding(uuid, uuid, text, text, jsonb, timestamptz)', 'fingence_workspace_backup(text, text, int)'] loop
        execute format('revoke execute on function public.%s from public, anon, authenticated', f);
        execute format('grant execute on function public.%s to service_role', f);
    end loop;
end $$;
