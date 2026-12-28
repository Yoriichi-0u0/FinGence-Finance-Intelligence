-- FinGence workspace v22: what the team says about a payment. Requires workspace-v21-notices.sql.
--   - payment_comments: one row for each comment. It belongs to the payment, which the server names from the verified record (side, day, amount
--     and whose it is; lib/workspace/comments.ts), and not to a run: so it stands beside the same payment in tomorrow's papers and in another upload.
--     `normal` says that what looks unusual about it is normal. The app lets that settle a flag only where bank and books agree. Anyone may ask
--     again: the words stay, and so does who asked. No figure depends on a comment.
-- One new table and six functions the app calls. fingence_workspace_backup is replaced, only to add the table to its list. No existing row changes.
-- Apply it before the code. The code from before it keeps working with it. RLS is forced with no policies; the functions are SECURITY DEFINER and
-- for the service role only. Written to be re-runnable, so an existing local store (scripts/dev-store.mjs) picks it up.

create table if not exists fingence_workspace.payment_comments (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references fingence_workspace.organizations(id),
    business text not null check (length(business) between 1 and 64),
    record text not null check (record ~ '^(bank|books)\|' and length(record) between 10 and 240),
    -- The payment in words, as it was when this was said.
    title text not null check (length(title) between 3 and 300),
    said text not null check (length(said) between 2 and 500),
    normal boolean not null default false,
    member_id uuid references fingence_workspace.members(id) on delete set null,
    -- The run it was said in, to open it again while it is kept.
    run_id uuid references fingence_workspace.saved_runs(id) on delete set null,
    created_at timestamptz not null default now(),
    -- Someone did not take `normal` for an answer: it no longer counts, and the words stay.
    again_at timestamptz,
    again_by uuid references fingence_workspace.members(id) on delete set null
);
create index if not exists payment_comments_record on fingence_workspace.payment_comments (organization_id, business, record, created_at);
create index if not exists payment_comments_latest on fingence_workspace.payment_comments (organization_id, created_at desc);
alter table fingence_workspace.payment_comments enable row level security;
alter table fingence_workspace.payment_comments force row level security;
revoke all on fingence_workspace.payment_comments from public, anon, authenticated;

create or replace function fingence_workspace.comment_row(c fingence_workspace.payment_comments, p_member uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
    select jsonb_build_object('id', c.id, 'record', c.record, 'title', c.title, 'said', c.said, 'normal', c.normal, 'by', (select m.email from fingence_workspace.members m where m.id = c.member_id),
        'mine', coalesce(c.member_id = p_member, false), 'at', c.created_at,
        'again', case when c.again_at is not null then jsonb_build_object('by', (select m.email from fingence_workspace.members m where m.id = c.again_by), 'mine', coalesce(c.again_by = p_member, false), 'at', c.again_at) end)
$$;
revoke all on function fingence_workspace.comment_row(fingence_workspace.payment_comments, uuid) from public, anon, authenticated;
-- The newest thousand of one business. A person sees their own as theirs.
create or replace function fingence_workspace.comments_of(p_org uuid, p_member uuid, p_business text) returns jsonb
language sql stable security definer set search_path = '' as $$
    select coalesce(jsonb_agg(fingence_workspace.comment_row(x::fingence_workspace.payment_comments, p_member) order by x.created_at desc, x.id), '[]')
    from (select * from fingence_workspace.payment_comments t where t.organization_id = p_org and t.business = p_business order by t.created_at desc, t.id limit 1000) x
$$;
revoke all on function fingence_workspace.comments_of(uuid, uuid, text) from public, anon, authenticated;

-- What the team said about the payments of one business, for any active member.
create or replace function public.fingence_workspace_comments(p_token_hash text, p_business text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    return jsonb_build_object('comments', fingence_workspace.comments_of(a.organization_id, a.member_id, p_business));
end $$;
-- The same for work that has no session, such as the morning check.
create or replace function public.fingence_workspace_comments_for(p_org uuid, p_business text) returns jsonb
language sql stable security definer set search_path = '' as $$ select jsonb_build_object('comments', fingence_workspace.comments_of(p_org, null, p_business)) $$;

-- The last things the team said, about any business, each with the run it can be opened in.
create or replace function public.fingence_workspace_latest_comments(p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    return jsonb_build_object('latest', coalesce((select jsonb_agg(fingence_workspace.comment_row(x::fingence_workspace.payment_comments, a.member_id) || jsonb_build_object('run', x.run_id, 'business', x.business) order by x.created_at desc, x.id)
        from (select * from fingence_workspace.payment_comments t where t.organization_id = a.organization_id order by t.created_at desc, t.id limit 8) x), '[]'));
end $$;

-- Keeps one comment. The server has found the payment in the run, named it, and decided whether `normal` may be said about it.
create or replace function public.fingence_workspace_comment(p_token_hash text, p_business text, p_record text, p_title text, p_said text, p_normal boolean, p_run uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; words text := btrim(p_said);
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    if p_business is null or length(p_business) not between 1 and 64 or p_record is null or p_record !~ '^(bank|books)\|' or length(p_record) not between 10 and 240 or p_title is null or length(p_title) not between 3 and 300
        or words is null or length(words) not between 2 and 500 or p_normal is null then return jsonb_build_object('error', 'INVALID_INPUT'); end if;
    if not exists (select 1 from fingence_workspace.saved_runs r where r.id = p_run and r.organization_id = a.organization_id) then return jsonb_build_object('error', 'NOT_FOUND'); end if;
    perform pg_advisory_xact_lock(hashtextextended(a.organization_id::text || 'payment_comments', 0));
    -- Far more than people write; a stop for a loop.
    if (select count(*) from fingence_workspace.payment_comments x where x.organization_id = a.organization_id and x.business = p_business and x.record = p_record) >= 50
        or (select count(*) from fingence_workspace.payment_comments x where x.organization_id = a.organization_id and x.business = p_business) >= 1000 then return jsonb_build_object('error', 'TOO_MANY'); end if;
    -- The same words again within a minute are a second tap, not a second comment.
    if not exists (select 1 from fingence_workspace.payment_comments x where x.organization_id = a.organization_id and x.business = p_business and x.record = p_record and x.member_id = a.member_id and x.said = words and x.normal = p_normal and x.created_at > now() - interval '1 minute') then
        insert into fingence_workspace.payment_comments (organization_id, business, record, title, said, normal, member_id, run_id) values (a.organization_id, p_business, p_record, p_title, words, p_normal, a.member_id, p_run);
        -- Never the words: they can say anything.
        perform fingence_workspace.log(a.organization_id, a.member_id, case when p_normal then 'comment.normal' else 'comment.added' end, null);
    end if;
    return jsonb_build_object('comments', fingence_workspace.comments_of(a.organization_id, a.member_id, p_business));
end $$;

-- Removes a comment, words and all: your own, or anyone's for an Admin. One of somebody without access is anyone's to remove.
create or replace function public.fingence_workspace_uncomment(p_token_hash text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; c fingence_workspace.payment_comments;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    select * into c from fingence_workspace.payment_comments x where x.id = p_id and x.organization_id = a.organization_id for update;
    if not found then return jsonb_build_object('error', 'NOT_FOUND'); end if;
    if c.member_id is distinct from a.member_id and fingence_workspace.rank(a.role) < 2 and exists (select 1 from fingence_workspace.members m where m.id = c.member_id and m.active) then return jsonb_build_object('error', 'NOT_YOURS'); end if;
    delete from fingence_workspace.payment_comments x where x.id = c.id;
    perform fingence_workspace.log(a.organization_id, a.member_id, 'comment.removed', null);
    return jsonb_build_object('comments', fingence_workspace.comments_of(a.organization_id, a.member_id, c.business));
end $$;

-- Asks again about a payment that was called normal, for any active member: what was said stays, and nobody's reason counts any more until
-- someone gives one again. Whoever asked is named beside it.
create or replace function public.fingence_workspace_ask_again(p_token_hash text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; c fingence_workspace.payment_comments; changed int;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    select * into c from fingence_workspace.payment_comments x where x.id = p_id and x.organization_id = a.organization_id;
    if not found then return jsonb_build_object('error', 'NOT_FOUND'); end if;
    update fingence_workspace.payment_comments x set again_at = now(), again_by = a.member_id where x.organization_id = a.organization_id and x.business = c.business and x.record = c.record and x.normal and x.again_at is null;
    get diagnostics changed = row_count;
    if changed > 0 then perform fingence_workspace.log(a.organization_id, a.member_id, 'comment.again', null); end if;
    return jsonb_build_object('comments', fingence_workspace.comments_of(a.organization_id, a.member_id, c.business));
end $$;

-- As in v20, with the new table at the end of its list.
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
        ('fin_things', 200, 'organization_id = $1', 'created_at, id', 'id'),
        ('payment_comments', 500, 'organization_id = $1', 'created_at, id', 'id')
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
    foreach f in array array['fingence_workspace_comments(text, text)', 'fingence_workspace_comments_for(uuid, text)', 'fingence_workspace_latest_comments(text)', 'fingence_workspace_comment(text, text, text, text, text, boolean, uuid)', 'fingence_workspace_uncomment(text, uuid)', 'fingence_workspace_ask_again(text, uuid)',
        'fingence_workspace_backup(text, text, int)'] loop
        execute format('revoke execute on function public.%s from public, anon, authenticated', f);
        execute format('grant execute on function public.%s to service_role', f);
    end loop;
end $$;
