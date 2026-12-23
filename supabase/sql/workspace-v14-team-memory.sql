-- FinGence workspace v14: what the team and Fin remember about a run. Requires workspace-v13-team.sql.
--   - item_work: who is handling an open item, or finished it, with a short note. It never changes a figure or what FinGence
--     calls open: it only tells the team who is looking into what.
--   - fin_findings: what Fin found in a run, kept with the lookups behind it. Before it is shown again the server runs those
--     lookups once more and compares every figure (lib/server/agent/kept.ts), so an old figure is never shown.
-- Both belong to the documents (processing_id), so every copy of a run shares them, and both go with its last saved run.
-- Two new tables and their functions. fingence_workspace_backup is replaced, only to add the two tables to its list.
-- Apply it before the code. RLS is forced with no policies; the functions are SECURITY DEFINER and for the service role only.
-- Written to be re-runnable, so an existing local store (scripts/dev-store.mjs) picks it up.

create table if not exists fingence_workspace.item_work (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references fingence_workspace.organizations(id),
    member_id uuid references fingence_workspace.members(id) on delete set null,
    processing_id text not null check (processing_id ~ '^[0-9a-f]{8,64}$'),
    -- The record it is about: bank:<record ID>, or books:<entry ID> when only the books have it.
    item text not null check (item ~ '^(bank|books):' and length(item) between 6 and 80),
    state text not null check (state in ('TAKEN', 'DONE')),
    note text check (length(note) between 1 and 300),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (state <> 'DONE' or note is not null),
    unique (organization_id, processing_id, item)
);
create table if not exists fingence_workspace.fin_findings (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references fingence_workspace.organizations(id),
    -- Whose run started it; everyone in the team reads it.
    member_id uuid references fingence_workspace.members(id) on delete set null,
    processing_id text not null check (processing_id ~ '^[0-9a-f]{8,64}$'),
    kind text not null check (kind in ('REVIEW', 'MONTH_END')),
    content jsonb not null check (jsonb_typeof(content) = 'object' and pg_column_size(content) < 200000),
    created_at timestamptz not null default now(),
    unique (organization_id, processing_id, kind)
);
alter table fingence_workspace.item_work enable row level security;
alter table fingence_workspace.item_work force row level security;
alter table fingence_workspace.fin_findings enable row level security;
alter table fingence_workspace.fin_findings force row level security;
revoke all on fingence_workspace.item_work, fingence_workspace.fin_findings from public, anon, authenticated;

-- Everything the team is handling or has finished, for any active member.
create or replace function fingence_workspace.work_of(p_org uuid, p_member uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
    select coalesce(jsonb_agg(jsonb_build_object('processingId', w.processing_id, 'item', w.item, 'state', w.state, 'by', m.email, 'mine', w.member_id is not distinct from p_member,
        'gone', m.id is null or not m.active, 'note', w.note, 'at', w.updated_at) order by w.updated_at desc, w.id), '[]')
    from fingence_workspace.item_work w left join fingence_workspace.members m on m.id = w.member_id where w.organization_id = p_org
$$;
revoke all on function fingence_workspace.work_of(uuid, uuid) from public, anon, authenticated;

create or replace function public.fingence_workspace_work(p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    return jsonb_build_object('work', fingence_workspace.work_of(a.organization_id, a.member_id));
end $$;

-- One step on one item. Its row is locked first, so two people cannot both get it.
--   TAKE: a free one, or one whose holder has no access any more. TAKE_OVER: a teammate's, for an Admin and above.
--   GIVE_BACK: your own, or anyone's for an Admin. DONE: a free one or your own, with a note. REOPEN: your own, or anyone's for an Admin; it goes
--   back to the person who finished it, with their note.
create or replace function public.fingence_workspace_change_work(p_token_hash text, p_processing text, p_item text, p_action text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; w fingence_workspace.item_work; admin boolean; free boolean; held boolean; said text := nullif(btrim(p_note), '');
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    if not exists (select 1 from fingence_workspace.saved_runs r where r.organization_id = a.organization_id and r.processing_id = p_processing) then return jsonb_build_object('error', 'NOT_FOUND'); end if;
    if p_action not in ('TAKE', 'TAKE_OVER', 'GIVE_BACK', 'DONE', 'REOPEN') or (p_action = 'DONE' and (said is null or length(said) > 300)) then return jsonb_build_object('error', 'INVALID_INPUT'); end if;
    -- The lock covers an item nobody has yet, which has no row to lock.
    perform pg_advisory_xact_lock(hashtextextended(a.organization_id::text || p_processing || p_item, 0));
    select * into w from fingence_workspace.item_work x where x.organization_id = a.organization_id and x.processing_id = p_processing and x.item = p_item for update;
    admin := fingence_workspace.rank(a.role) >= 2;
    free := w.id is null or (w.state = 'TAKEN' and not exists (select 1 from fingence_workspace.members m where m.id = w.member_id and m.active));
    held := not free and w.member_id is distinct from a.member_id;
    -- Taking over what nobody has is a plain take, and is written down as one.
    if p_action = 'TAKE_OVER' and free then p_action := 'TAKE'; end if;
    if w.state = 'DONE' and p_action <> 'REOPEN' then return jsonb_build_object('error', 'ALREADY_DONE'); end if;
    if p_action = 'REOPEN' and w.state is distinct from 'DONE' then return jsonb_build_object('error', 'NOT_DONE'); end if;
    if held and not (admin and p_action in ('TAKE_OVER', 'GIVE_BACK', 'REOPEN')) then return jsonb_build_object('error', 'HELD_BY_ANOTHER'); end if;
    -- Where the run's verified records are stored, the item has to be one of them.
    if w.id is null and p_action <> 'GIVE_BACK'
        and exists (select 1 from fingence_ingestion.runs g where g.organization_id = a.organization_id and g.processing_id = p_processing)
        and not exists (select 1 from fingence_ingestion.runs g join fingence_ingestion.documents d on d.run_id = g.id join fingence_ingestion.records x on x.document_id = d.id
            where g.organization_id = a.organization_id and g.processing_id = p_processing and x.record_id = substr(p_item, position(':' in p_item) + 1)
                and d.role = case when p_item like 'bank:%' then 'BANK_STATEMENT' else 'GENERAL_LEDGER' end)
    then return jsonb_build_object('error', 'NOT_FOUND'); end if;
    -- Far more than one run leaves open; a stop for a loop that sends made-up items.
    if w.id is null and p_action <> 'GIVE_BACK' and (select count(*) from fingence_workspace.item_work x where x.organization_id = a.organization_id and x.processing_id = p_processing) >= 500 then return jsonb_build_object('error', 'TOO_MANY_ITEMS'); end if;
    -- Nobody has it, so there is nothing to give back and nothing to write down.
    if w.id is null and p_action = 'GIVE_BACK' then return jsonb_build_object('work', fingence_workspace.work_of(a.organization_id, a.member_id)); end if;
    if p_action = 'GIVE_BACK' then
        delete from fingence_workspace.item_work x where x.id = w.id;
    else
        insert into fingence_workspace.item_work (organization_id, member_id, processing_id, item, state, note)
        values (a.organization_id, a.member_id, p_processing, p_item, case when p_action = 'DONE' then 'DONE' else 'TAKEN' end, case when p_action = 'DONE' then said end)
        on conflict (organization_id, processing_id, item) do update set member_id = case when p_action = 'REOPEN' then item_work.member_id else excluded.member_id end, state = excluded.state, updated_at = now(),
            -- A note stays with the person who wrote it: whoever takes the item next starts without it.
            note = case when p_action = 'REOPEN' or item_work.member_id = excluded.member_id then coalesce(excluded.note, item_work.note) else excluded.note end;
    end if;
    -- Never the note: it can say anything.
    perform fingence_workspace.log(a.organization_id, a.member_id, 'item.' || lower(p_action), null, jsonb_build_object('processingId', p_processing, 'item', p_item));
    return jsonb_build_object('work', fingence_workspace.work_of(a.organization_id, a.member_id));
end $$;

-- What Fin found, kept by the server after the session was checked and every sentence passed. The newest replaces the last.
-- An incomplete one sends p_over, the time of the finding it was compared with: one that a teammate kept since then stays.
-- `kept` says whether this one was written.
drop function if exists public.fingence_workspace_save_finding(uuid, uuid, text, text, jsonb);
create or replace function public.fingence_workspace_save_finding(p_org uuid, p_member uuid, p_processing text, p_kind text, p_content jsonb, p_over timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare written int;
begin
    if not exists (select 1 from fingence_workspace.members m where m.id = p_member and m.organization_id = p_org and m.active) then return jsonb_build_object('error', 'MEMBER_MISMATCH'); end if;
    if not exists (select 1 from fingence_workspace.saved_runs r where r.organization_id = p_org and r.processing_id = p_processing) then return jsonb_build_object('error', 'NOT_FOUND'); end if;
    insert into fingence_workspace.fin_findings (organization_id, member_id, processing_id, kind, content) values (p_org, p_member, p_processing, p_kind, p_content)
    on conflict (organization_id, processing_id, kind) do update set member_id = excluded.member_id, content = excluded.content, created_at = now()
        where p_over is null or fin_findings.created_at = p_over;
    get diagnostics written = row_count;
    return jsonb_build_object('ok', true, 'kept', written > 0);
end $$;

-- What was kept for the documents of one saved run, for any active member of its organization.
create or replace function public.fingence_workspace_finding(p_token_hash text, p_run uuid, p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; f record;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    select x.content, x.created_at, m.email into f from fingence_workspace.saved_runs r
        join fingence_workspace.fin_findings x on x.organization_id = r.organization_id and x.processing_id = r.processing_id and x.kind = p_kind
        left join fingence_workspace.members m on m.id = x.member_id
        where r.id = p_run and r.organization_id = a.organization_id;
    if not found then return jsonb_build_object('error', 'NOT_FOUND'); end if;
    return jsonb_build_object('content', f.content, 'at', f.created_at, 'by', f.email);
end $$;

-- Both go with the last saved run of the same documents.
create or replace function fingence_workspace.forget_run() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if not exists (select 1 from fingence_workspace.saved_runs r where r.organization_id = old.organization_id and r.processing_id = old.processing_id) then
        delete from fingence_workspace.item_work w where w.organization_id = old.organization_id and w.processing_id = old.processing_id;
        delete from fingence_workspace.fin_findings f where f.organization_id = old.organization_id and f.processing_id = old.processing_id;
    end if;
    return null;
end $$;
revoke all on function fingence_workspace.forget_run() from public, anon, authenticated;
create or replace trigger saved_runs_forget after delete on fingence_workspace.saved_runs for each row execute function fingence_workspace.forget_run();

-- As in v12, with the two new tables at the end of its list.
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
        ('fin_findings', 5, 'organization_id = $1', 'created_at, id', 'id')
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
    foreach f in array array['fingence_workspace_work(text)', 'fingence_workspace_change_work(text, text, text, text, text)', 'fingence_workspace_save_finding(uuid, uuid, text, text, jsonb, timestamptz)',
        'fingence_workspace_finding(text, uuid, text)', 'fingence_workspace_backup(text, text, int)'] loop
        execute format('revoke execute on function public.%s from public, anon, authenticated', f);
        execute format('grant execute on function public.%s to service_role', f);
    end loop;
end $$;
