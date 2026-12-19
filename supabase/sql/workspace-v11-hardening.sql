-- FinGence workspace v11: tighter invitations, job reading and password upkeep. Requires workspace-v10-assistant-controls.sql
-- and processing-jobs-v1.sql. Functions only: no table changes and nothing is deleted.
--   - Turning an Admin off, or lowering their role, also ends the invitations they had sent and could no longer send.
--   - A pending invitation for a role at or above the caller's own cannot be replaced by the caller's.
--   - A server job can be read with a viewer: the person who sent it, or an Admin and above of the same organization.
--     The three-argument reader stays for the server itself and for the version of the app that is still running.
--   - A password hash can be replaced by a stronger hash of the same password, only while it is still the stored one.
--     This is not a password change: no session ends, and only the server, which has just checked the password, calls it.
-- Written to be re-runnable, so an existing local store (scripts/dev-store.mjs) picks it up.

-- As in workspace-v2-saic, plus: a pending invitation from above is not the caller's to replace.
create or replace function public.fingence_workspace_invite(p_token_hash text, p_email text, p_role text, p_code_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; inv uuid; expires timestamptz; e text := lower(trim(p_email));
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found or fingence_workspace.rank(a.role) < 2 then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    if fingence_workspace.rank(p_role) = 0 then return jsonb_build_object('error', 'INVALID_ROLE'); end if;
    if fingence_workspace.rank(p_role) >= fingence_workspace.rank(a.role) then return jsonb_build_object('error', 'ROLE_NOT_ALLOWED'); end if;
    if exists (select 1 from fingence_workspace.members where email = e) then return jsonb_build_object('error', 'ALREADY_MEMBER'); end if;
    if exists (select 1 from fingence_workspace.invitations i where i.organization_id = a.organization_id and i.email = e and i.state = 'PENDING' and i.expires_at > now()
        and fingence_workspace.rank(i.role) >= fingence_workspace.rank(a.role)) then return jsonb_build_object('error', 'ROLE_NOT_ALLOWED'); end if;
    update fingence_workspace.invitations set state = 'REVOKED' where organization_id = a.organization_id and email = e and state = 'PENDING';
    insert into fingence_workspace.invitations (organization_id, email, role, issuer, issued_by, code_hash, expires_at)
    values (a.organization_id, e, p_role, 'ADMIN', a.member_id, p_code_hash, now() + interval '72 hours') returning id, expires_at into inv, expires;
    perform fingence_workspace.log(a.organization_id, a.member_id, 'invitation.issued', inv, jsonb_build_object('role', p_role, 'email', e));
    return jsonb_build_object('invitationId', inv, 'expiresAt', expires);
end $$;

-- As in workspace-v2-saic, plus: the invitations this person had sent and may no longer send end with the change.
create or replace function public.fingence_workspace_update_member(p_token_hash text, p_member uuid, p_role text, p_active boolean, p_version int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; m fingence_workspace.members; ended int; revoked int;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found or fingence_workspace.rank(a.role) < 2 then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    perform pg_advisory_xact_lock(hashtextextended(a.organization_id::text, 0));
    select * into m from fingence_workspace.members where id = p_member and organization_id = a.organization_id for update;
    if not found then return jsonb_build_object('error', 'NOT_FOUND'); end if;
    if m.version <> p_version then return jsonb_build_object('error', 'STALE'); end if;
    if fingence_workspace.rank(p_role) = 0 then return jsonb_build_object('error', 'INVALID_ROLE'); end if;
    if m.id = a.member_id or fingence_workspace.rank(m.role) >= fingence_workspace.rank(a.role) or fingence_workspace.rank(p_role) >= fingence_workspace.rank(a.role) then
        return jsonb_build_object('error', 'ROLE_NOT_ALLOWED');
    end if;
    if m.role = p_role and m.active = p_active then return jsonb_build_object('ok', true, 'version', m.version); end if;
    update fingence_workspace.members set role = p_role, active = p_active, version = version + 1 where id = m.id;
    ended := fingence_workspace.end_sessions(m.id, 'ACCESS_CHANGED', a.member_id);
    update fingence_workspace.invitations i set state = 'REVOKED' where i.organization_id = a.organization_id and i.issued_by = m.id and i.state = 'PENDING'
        and (not p_active or fingence_workspace.rank(p_role) < 2 or fingence_workspace.rank(i.role) >= fingence_workspace.rank(p_role));
    get diagnostics revoked = row_count;
    perform fingence_workspace.log(a.organization_id, a.member_id, 'member.updated', m.id,
        jsonb_build_object('from', jsonb_build_object('role', m.role, 'active', m.active), 'to', jsonb_build_object('role', p_role, 'active', p_active), 'sessionsEnded', ended, 'invitationsRevoked', revoked));
    return jsonb_build_object('ok', true, 'version', m.version + 1, 'sessionsEnded', ended);
end $$;

-- One job, for a person: nothing unless they sent it, or are an active Admin or above of its organization.
create or replace function public.fingence_processing_get_job(org text, job uuid, detail boolean, viewer uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
    if not exists (
        select 1 from fingence_processing.jobs j join fingence_workspace.members m on m.id = viewer and m.active and m.organization_id::text = j.organization_id
        where j.id = job and j.organization_id = org and (j.member_id = m.id or fingence_workspace.rank(m.role) >= 2)
    ) then return null; end if;
    return public.fingence_processing_get_job(org, job, detail);
end $$;
revoke execute on function public.fingence_processing_get_job(text, uuid, boolean, uuid) from public, anon, authenticated;
grant execute on function public.fingence_processing_get_job(text, uuid, boolean, uuid) to service_role;

-- The same password under a stronger hash, right after it was checked. Not a password change, so nothing else happens.
create or replace function public.fingence_workspace_rehash_password(p_member uuid, p_current_hash text, p_new_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
    update fingence_workspace.members set password_hash = p_new_hash where id = p_member and password_hash = p_current_hash;
    return jsonb_build_object('rehashed', found);
end $$;
revoke execute on function public.fingence_workspace_rehash_password(uuid, text, text) from public, anon, authenticated;
grant execute on function public.fingence_workspace_rehash_password(uuid, text, text) to service_role;
