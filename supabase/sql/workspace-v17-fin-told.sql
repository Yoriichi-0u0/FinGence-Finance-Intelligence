-- FinGence workspace v17: what the team told Fin. Requires workspace-v14-team-memory.sql.
--   - fin_told: one goal, rules that code applies to every period, and notes that no rule fits. The rule is the AI's reading of the
--     sentence, checked by the server (lib/fin/watch.ts) before it is kept. It holds no figure of the books.
-- One new table and three functions. fingence_workspace_backup is replaced, only to add the table to its list.
-- Apply it before the code. RLS is forced with no policies; the functions are SECURITY DEFINER and for the service role only.
-- Written to be re-runnable, so an existing local store (scripts/dev-store.mjs) picks it up.

create table if not exists fingence_workspace.fin_told (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references fingence_workspace.organizations(id),
    member_id uuid references fingence_workspace.members(id) on delete set null,
    kind text not null check (kind in ('GOAL', 'RULE', 'NOTE')),
    said text not null check (length(said) between 3 and 300),
    rule jsonb check (jsonb_typeof(rule) = 'object' and pg_column_size(rule) < 2000),
    created_at timestamptz not null default now(),
    check ((kind = 'RULE') = (rule is not null))
);
-- One goal at a time for the team.
create unique index if not exists fin_told_goal on fingence_workspace.fin_told (organization_id) where kind = 'GOAL';
create index if not exists fin_told_org on fingence_workspace.fin_told (organization_id, created_at);
alter table fingence_workspace.fin_told enable row level security;
alter table fingence_workspace.fin_told force row level security;
revoke all on fingence_workspace.fin_told from public, anon, authenticated;

create or replace function fingence_workspace.told_of(p_org uuid, p_member uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'said', t.said, 'rule', t.rule, 'by', m.email, 'mine', t.member_id is not distinct from p_member, 'at', t.created_at) order by t.created_at, t.id), '[]')
    from fingence_workspace.fin_told t left join fingence_workspace.members m on m.id = t.member_id where t.organization_id = p_org
$$;
revoke all on function fingence_workspace.told_of(uuid, uuid) from public, anon, authenticated;

-- Everything the team told Fin, for any active member.
create or replace function public.fingence_workspace_told(p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    return jsonb_build_object('told', fingence_workspace.told_of(a.organization_id, a.member_id));
end $$;

-- Keeps one sentence. A new goal takes the place of the old one. The sentence itself is never written to the audit log.
create or replace function public.fingence_workspace_tell(p_token_hash text, p_kind text, p_said text, p_rule jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; words text := btrim(p_said);
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    if p_kind not in ('GOAL', 'RULE', 'NOTE') or words is null or length(words) not between 3 and 300 or (p_kind = 'RULE') <> (p_rule is not null) then return jsonb_build_object('error', 'INVALID_INPUT'); end if;
    -- One at a time for the team, so two people cannot pass the limit together.
    perform pg_advisory_xact_lock(hashtextextended(a.organization_id::text || 'fin_told', 0));
    if p_kind = 'GOAL' then delete from fingence_workspace.fin_told t where t.organization_id = a.organization_id and t.kind = 'GOAL';
    elsif (select count(*) from fingence_workspace.fin_told t where t.organization_id = a.organization_id and t.kind <> 'GOAL') >= 20 then return jsonb_build_object('error', 'TOO_MANY'); end if;
    insert into fingence_workspace.fin_told (organization_id, member_id, kind, said, rule) values (a.organization_id, a.member_id, p_kind, words, p_rule);
    perform fingence_workspace.log(a.organization_id, a.member_id, 'fin.told', null, jsonb_build_object('kind', p_kind));
    return jsonb_build_object('told', fingence_workspace.told_of(a.organization_id, a.member_id));
end $$;

-- Takes one back: your own, or anyone's for an Admin. What someone without access left behind, anyone may take back.
create or replace function public.fingence_workspace_untell(p_token_hash text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; t fingence_workspace.fin_told;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    select * into t from fingence_workspace.fin_told x where x.id = p_id and x.organization_id = a.organization_id for update;
    if not found then return jsonb_build_object('error', 'NOT_FOUND'); end if;
    if t.member_id is distinct from a.member_id and fingence_workspace.rank(a.role) < 2 and exists (select 1 from fingence_workspace.members m where m.id = t.member_id and m.active) then return jsonb_build_object('error', 'NOT_YOURS'); end if;
    delete from fingence_workspace.fin_told x where x.id = t.id;
    perform fingence_workspace.log(a.organization_id, a.member_id, 'fin.untold', null, jsonb_build_object('kind', t.kind));
    return jsonb_build_object('told', fingence_workspace.told_of(a.organization_id, a.member_id));
end $$;

-- As in v14, with the new table at the end of its list.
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
        ('fin_told', 500, 'organization_id = $1', 'created_at, id', 'id')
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
    foreach f in array array['fingence_workspace_told(text)', 'fingence_workspace_tell(text, text, text, jsonb)', 'fingence_workspace_untell(text, uuid)', 'fingence_workspace_backup(text, text, int)'] loop
        execute format('revoke execute on function public.%s from public, anon, authenticated', f);
        execute format('grant execute on function public.%s to service_role', f);
    end loop;
end $$;
