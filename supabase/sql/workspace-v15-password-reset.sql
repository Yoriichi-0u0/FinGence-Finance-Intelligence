-- FinGence workspace v15: a way back in for someone who forgot their password. Requires workspace-v12-operations.sql.
-- It does not use or change anything of v13 and v14, so it can be applied before or after them.
--   - password_resets: one-time reset codes, made by someone above the person, for 24 hours. Only the SHA-256 of a code is kept.
--     Like sessions and invitations they are left out of a backup, so the backup's table list stays as it is.
--   - fingence_workspace_make_reset: an Admin for a Finance user, a Superadmin also for an Admin. A new code ends the last one.
--     The person's password keeps working until the code is used.
--   - fingence_workspace.recover_superadmin: a code for a Superadmin, who has nobody above them. Only the owner of the database runs
--     it, in the SQL editor, with the line that `node scripts/workspace-owner-code.mjs --reset <email>` prints. The app cannot: it is
--     not in the public schema, and the app's own key may not execute it. Such a code has no issuer.
--   - fingence_workspace_reset_password: the code, the person's own email and the new hash. It ends every session of theirs and
--     changes nothing else. Every refusal is the same one, so it never says whether an email has an account.
--   - A code ends for good when the access or role of the person, or of whoever made it, changes (their version no longer
--     matches), and when the person changes their password themselves (fingence_workspace_change_password, otherwise as in v7).
--   - fingence_workspace_redeem with an email: joining asks for it too, so that a password manager saves the email and not the
--     code. The two-argument one stays for the version of the app that is still running.
-- Apply it before the code: joining, the team page and the reset page call these functions. RLS is forced with no policies; the functions are SECURITY DEFINER and for the service role only, except the owner's.
-- Written to be re-runnable, so an existing local store (scripts/dev-store.mjs) picks it up.

create table if not exists fingence_workspace.password_resets (
    id uuid primary key default gen_random_uuid(),
    member_id uuid not null references fingence_workspace.members(id) on delete cascade,
    member_version int not null,
    -- Both empty when the owner of the database made the code.
    issued_by uuid references fingence_workspace.members(id) on delete cascade,
    issuer_version int,
    code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
    state text not null default 'PENDING' check (state in ('PENDING', 'USED', 'ENDED')),
    created_at timestamptz not null default now(),
    expires_at timestamptz not null
);
-- A local store may have this table from before the owner could make a code.
alter table fingence_workspace.password_resets alter column issued_by drop not null, alter column issuer_version drop not null;
alter table fingence_workspace.password_resets drop constraint if exists password_resets_issuer;
alter table fingence_workspace.password_resets add constraint password_resets_issuer check ((issued_by is null) = (issuer_version is null));
create unique index if not exists password_resets_one_pending on fingence_workspace.password_resets (member_id) where state = 'PENDING';
alter table fingence_workspace.password_resets enable row level security;
alter table fingence_workspace.password_resets force row level security;
revoke all on fingence_workspace.password_resets from public, anon, authenticated;

create or replace function public.fingence_workspace_make_reset(p_token_hash text, p_member uuid, p_code_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; m fingence_workspace.members; expires timestamptz;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found or fingence_workspace.rank(a.role) < 2 then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    select * into m from fingence_workspace.members where id = p_member and organization_id = a.organization_id for update;
    if not found then return jsonb_build_object('error', 'NOT_FOUND'); end if;
    if fingence_workspace.rank(m.role) >= fingence_workspace.rank(a.role) then return jsonb_build_object('error', 'ROLE_NOT_ALLOWED'); end if;
    if not m.active then return jsonb_build_object('error', 'ACCESS_OFF'); end if;
    update fingence_workspace.password_resets set state = 'ENDED' where member_id = m.id and state = 'PENDING';
    insert into fingence_workspace.password_resets (member_id, member_version, issued_by, issuer_version, code_hash, expires_at)
    values (m.id, m.version, a.member_id, (select i.version from fingence_workspace.members i where i.id = a.member_id), p_code_hash, now() + interval '24 hours') returning expires_at into expires;
    perform fingence_workspace.log(a.organization_id, a.member_id, 'member.reset_issued', m.id, jsonb_build_object('email', m.email));
    return jsonb_build_object('expiresAt', expires);
end $$;

-- Run by the owner of the database, never through the app. It raises instead of returning an error, so the SQL editor shows why.
create or replace function fingence_workspace.recover_superadmin(p_email text, p_code_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m fingence_workspace.members; expires timestamptz;
begin
    select * into m from fingence_workspace.members where email = lower(trim(p_email)) and role = 'SUPERADMIN' and active for update;
    if not found then raise exception 'No Superadmin with access has this email. Someone above them makes the code for anyone else, on the Team page.'; end if;
    update fingence_workspace.password_resets set state = 'ENDED' where member_id = m.id and state = 'PENDING';
    insert into fingence_workspace.password_resets (member_id, member_version, code_hash, expires_at)
    values (m.id, m.version, p_code_hash, now() + interval '24 hours') returning expires_at into expires;
    perform fingence_workspace.log(m.organization_id, null, 'member.reset_issued', m.id, jsonb_build_object('email', m.email, 'issuer', 'OWNER'));
    return jsonb_build_object('expiresAt', expires);
end $$;
revoke execute on function fingence_workspace.recover_superadmin(text, text) from public, anon, authenticated, service_role;

create or replace function public.fingence_workspace_reset_password(p_code_hash text, p_email text, p_password_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m fingence_workspace.members; r fingence_workspace.password_resets;
begin
    if p_password_hash is null or length(p_password_hash) not between 32 and 300 then return jsonb_build_object('error', 'INVALID_INPUT'); end if;
    -- The member's row is locked before the code's, as in every function that changes a member, so two of them cannot block each other.
    select * into m from fingence_workspace.members where id = (select x.member_id from fingence_workspace.password_resets x where x.code_hash = p_code_hash) for update;
    if not found or not m.active or m.email is distinct from lower(trim(p_email)) then return jsonb_build_object('error', 'RESET_UNAVAILABLE'); end if;
    select * into r from fingence_workspace.password_resets where code_hash = p_code_hash and state = 'PENDING' and expires_at > now() and member_version = m.version for update;
    if not found or (r.issued_by is not null and not exists (select 1 from fingence_workspace.members i where i.id = r.issued_by and i.active and i.version = r.issuer_version and fingence_workspace.rank(i.role) > fingence_workspace.rank(m.role)))
    then return jsonb_build_object('error', 'RESET_UNAVAILABLE'); end if;
    update fingence_workspace.password_resets set state = 'USED' where id = r.id;
    update fingence_workspace.members set password_hash = p_password_hash where id = m.id;
    perform fingence_workspace.end_sessions(m.id, 'PASSWORD_CHANGED', m.id);
    perform fingence_workspace.log(m.organization_id, m.id, 'member.password_reset', m.id);
    return jsonb_build_object('memberId', m.id);
end $$;

-- As in v7, plus: someone who changes their password has not forgotten it, so a code still lying in a message ends.
create or replace function public.fingence_workspace_change_password(p_token_hash text, p_current_hash text, p_new_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; changed int; ended int;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    if p_new_hash is null or length(p_new_hash) not between 32 and 300 or p_new_hash = p_current_hash then return jsonb_build_object('error', 'INVALID_INPUT'); end if;
    update fingence_workspace.members set password_hash = p_new_hash where id = a.member_id and password_hash = p_current_hash;
    get diagnostics changed = row_count;
    if changed = 0 then return jsonb_build_object('error', 'PASSWORD_CHANGED_ELSEWHERE'); end if;
    update fingence_workspace.password_resets set state = 'ENDED' where member_id = a.member_id and state = 'PENDING';
    with gone as (update fingence_workspace.sessions set ended_at = now(), end_reason = 'PASSWORD_CHANGED', ended_by = a.member_id
        where member_id = a.member_id and ended_at is null and id <> a.session_id returning 1)
    select count(*)::int into ended from gone;
    perform fingence_workspace.log(a.organization_id, a.member_id, 'member.password_changed', a.member_id);
    return jsonb_build_object('changed', true, 'otherSessionsEnded', ended);
end $$;

-- An invitation for another email is as unavailable as one that does not exist, so a wrong guess learns nothing.
create or replace function public.fingence_workspace_redeem(p_code_hash text, p_password_hash text, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
    if not exists (select 1 from fingence_workspace.invitations where code_hash = p_code_hash and email = lower(trim(p_email))) then return jsonb_build_object('error', 'INVITATION_UNAVAILABLE'); end if;
    return public.fingence_workspace_redeem(p_code_hash, p_password_hash);
end $$;

do $$ declare f text; begin
    foreach f in array array['fingence_workspace_make_reset(text, uuid, text)', 'fingence_workspace_reset_password(text, text, text)',
        'fingence_workspace_change_password(text, text, text)', 'fingence_workspace_redeem(text, text, text)'] loop
        execute format('revoke execute on function public.%s from public, anon, authenticated', f);
        execute format('grant execute on function public.%s to service_role', f);
    end loop;
end $$;
