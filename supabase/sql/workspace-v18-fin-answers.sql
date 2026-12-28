-- FinGence workspace v18: what Fin asked the team, and the answers. Requires workspace-v17-fin-told.sql.
--   - fin_answers: one row for each question of a business that was answered or skipped. The server words the question from the verified
--     record (lib/fin/asks.ts); the answer is a person's own words. Without an answer the row only says: do not ask again. No figure
--     and no open item depends on it.
-- One new table and four functions. fingence_workspace_backup is replaced, only to add the table to its list.
-- Apply it before the code. RLS is forced with no policies; the functions are SECURITY DEFINER and for the service role only.
-- Written to be re-runnable, so an existing local store (scripts/dev-store.mjs) picks it up.

create table if not exists fingence_workspace.fin_answers (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references fingence_workspace.organizations(id),
    business text not null check (length(business) between 1 and 64),
    kind text not null check (kind in ('PURPOSE', 'LARGER')),
    direction text not null check (direction in ('IN', 'OUT')),
    -- Who or what the question is about, as the server compares it: 'payee:…' or 'words:…'.
    subject text not null check (length(subject) between 1 and 160),
    question text not null check (length(question) between 3 and 400),
    answer text check (length(answer) between 2 and 300),
    -- Who said it last: the answer, the change, or that it need not be asked.
    member_id uuid references fingence_workspace.members(id) on delete set null,
    created_at timestamptz not null default now(),
    said_at timestamptz not null default now(),
    -- Nothing is asked twice, whoever is asked.
    unique (organization_id, business, kind, direction, subject)
);
create index if not exists fin_answers_org on fingence_workspace.fin_answers (organization_id, created_at);
alter table fingence_workspace.fin_answers enable row level security;
alter table fingence_workspace.fin_answers force row level security;
revoke all on fingence_workspace.fin_answers from public, anon, authenticated;

-- 'open': whoever said it can no longer sign in, or it was only skipped, so anyone may answer.
create or replace function fingence_workspace.answers_of(p_org uuid, p_member uuid, p_business text) returns jsonb
language sql stable security definer set search_path = '' as $$
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'direction', t.direction, 'subject', t.subject, 'question', t.question, 'answer', t.answer, 'by', m.email,
        'mine', t.member_id is not distinct from p_member, 'open', t.answer is null or m.id is null or not m.active, 'at', t.said_at) order by t.said_at desc, t.id), '[]')
    from fingence_workspace.fin_answers t left join fingence_workspace.members m on m.id = t.member_id where t.organization_id = p_org and t.business = p_business
$$;
revoke all on function fingence_workspace.answers_of(uuid, uuid, text) from public, anon, authenticated;

-- What the team said about one business, for any active member.
create or replace function public.fingence_workspace_answers(p_token_hash text, p_business text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    return jsonb_build_object('answers', fingence_workspace.answers_of(a.organization_id, a.member_id, p_business));
end $$;

-- Keeps the answer to a question that is still open, or, without an answer, that it was skipped. The first answer stays: a teammate who
-- answers a moment later is told, and nobody's words are lost. The words themselves are never written to the audit log.
create or replace function public.fingence_workspace_answer(p_token_hash text, p_business text, p_kind text, p_direction text, p_subject text, p_question text, p_answer text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; words text := nullif(btrim(p_answer), ''); t fingence_workspace.fin_answers;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    if p_business is null or p_kind is null or p_direction is null or p_subject is null or p_question is null or length(p_business) not between 1 and 64 or p_kind not in ('PURPOSE', 'LARGER') or p_direction not in ('IN', 'OUT')
        or length(p_subject) not between 1 and 160 or length(p_question) not between 3 and 400 or length(words) not between 2 and 300 then return jsonb_build_object('error', 'INVALID_INPUT'); end if;
    -- One at a time for the team, so two people cannot answer, or pass the limit, together.
    perform pg_advisory_xact_lock(hashtextextended(a.organization_id::text || 'fin_answers', 0));
    select * into t from fingence_workspace.fin_answers x where x.organization_id = a.organization_id and x.business = p_business and x.kind = p_kind and x.direction = p_direction and x.subject = p_subject for update;
    if not found then
        if (select count(*) from fingence_workspace.fin_answers x where x.organization_id = a.organization_id and x.business = p_business) >= 500 then return jsonb_build_object('error', 'TOO_MANY'); end if;
        insert into fingence_workspace.fin_answers (organization_id, business, kind, direction, subject, question, answer, member_id) values (a.organization_id, p_business, p_kind, p_direction, p_subject, p_question, words, a.member_id);
    elsif words is null then return jsonb_build_object('answers', fingence_workspace.answers_of(a.organization_id, a.member_id, p_business));
    elsif t.answer is not null then return jsonb_build_object('error', 'ALREADY_ANSWERED');
    else update fingence_workspace.fin_answers x set answer = words, question = p_question, member_id = a.member_id, said_at = now() where x.id = t.id;
    end if;
    perform fingence_workspace.log(a.organization_id, a.member_id, case when words is null then 'fin.skipped' else 'fin.answered' end, null, jsonb_build_object('kind', p_kind));
    return jsonb_build_object('answers', fingence_workspace.answers_of(a.organization_id, a.member_id, p_business));
end $$;

-- Changes an answer, or takes its words away: your own, or anyone's for an Admin. What was skipped, or was said by someone without access,
-- anyone may answer. Removing an answer deletes its words and keeps the row without them, so that its question is not asked again.
create or replace function public.fingence_workspace_change_answer(p_token_hash text, p_id uuid, p_answer text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; words text := nullif(btrim(p_answer), ''); t fingence_workspace.fin_answers;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    if length(words) not between 2 and 300 then return jsonb_build_object('error', 'INVALID_INPUT'); end if;
    select * into t from fingence_workspace.fin_answers x where x.id = p_id and x.organization_id = a.organization_id for update;
    if not found then return jsonb_build_object('error', 'NOT_FOUND'); end if;
    if t.answer is not null and t.member_id is distinct from a.member_id and fingence_workspace.rank(a.role) < 2 and exists (select 1 from fingence_workspace.members m where m.id = t.member_id and m.active) then return jsonb_build_object('error', 'NOT_YOURS'); end if;
    if words is distinct from t.answer then
        update fingence_workspace.fin_answers x set answer = words, member_id = a.member_id, said_at = now() where x.id = t.id;
        perform fingence_workspace.log(a.organization_id, a.member_id, case when words is null then 'fin.unanswered' else 'fin.answered' end, null, jsonb_build_object('kind', t.kind));
    end if;
    return jsonb_build_object('answers', fingence_workspace.answers_of(a.organization_id, a.member_id, t.business));
end $$;

-- As in v17, with the new table at the end of its list.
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
        ('fin_answers', 500, 'organization_id = $1', 'created_at, id', 'id')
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
    foreach f in array array['fingence_workspace_answers(text, text)', 'fingence_workspace_answer(text, text, text, text, text, text, text)', 'fingence_workspace_change_answer(text, uuid, text)', 'fingence_workspace_backup(text, text, int)'] loop
        execute format('revoke execute on function public.%s from public, anon, authenticated', f);
        execute format('grant execute on function public.%s to service_role', f);
    end loop;
end $$;
