-- FinGence workspace v12: a backup a Superadmin can download, and what the live check asks. Requires workspace-v11-hardening.sql.
-- Functions only: no table changes and nothing is deleted.
--   - fingence_workspace_backup: one page of one table of the caller's own organization, for a Superadmin. Never a password
--     hash, a session or an invitation: after a restore people get a new invitation, and nobody's sign-in can leak with the file.
--     The first page of the first table is written to the audit trail as started; fingence_workspace_backup_done says it was finished.
--   - fingence_workspace_health: how full the storage is. Percentages only, for the server's own health check.
-- RLS stays forced with no policies; both functions are SECURITY DEFINER and executable by the service role only.
-- Written to be re-runnable, so an existing local store (scripts/dev-store.mjs) picks it up.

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
        ('saved_runs', 10, 'organization_id = $1', 'created_at, id', 'id')
    ) as t(name, page, mine, ordered, key) where t.name = p_table;
    if page is null then return jsonb_build_object('error', 'UNKNOWN_TABLE'); end if;
    -- The fingerprint is of every key the table has, in order, so the caller can tell that it read exactly those rows. One
    -- statement for the page and the fingerprint: they describe the same moment.
    execute format('select coalesce(jsonb_agg(to_jsonb(t) - ''password_hash''), ''[]''), (select md5(coalesce(string_agg(%5$I::text, '','' order by %3$s), '''')) from fingence_workspace.%1$I where %2$s) from (select * from fingence_workspace.%1$I where %2$s order by %3$s limit %4$s offset $2) t', p_table, mine, ordered, page, key)
        into found_rows, fingerprint using a.organization_id, p_offset;
    if p_table = 'organizations' and p_offset = 0 then perform fingence_workspace.log(a.organization_id, a.member_id, 'backup.started', null); end if;
    return jsonb_build_object('rows', found_rows, 'next', case when jsonb_array_length(found_rows) = page then p_offset + page end, 'key', key, 'fingerprint', fingerprint);
end $$;
revoke execute on function public.fingence_workspace_backup(text, text, int) from public, anon, authenticated;
grant execute on function public.fingence_workspace_backup(text, text, int) to service_role;

-- Every row and document was read and the file has its ending: only now does the audit trail say that a backup was downloaded.
create or replace function public.fingence_workspace_backup_done(p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found or a.role <> 'SUPERADMIN' then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    perform fingence_workspace.log(a.organization_id, a.member_id, 'backup.downloaded', null);
    return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.fingence_workspace_backup_done(text) from public, anon, authenticated;
grant execute on function public.fingence_workspace_backup_done(text) to service_role;

create or replace function public.fingence_workspace_health() returns jsonb
language sql stable security definer set search_path = '' as $$
    select jsonb_build_object('storagePercent', coalesce(max(greatest(
        100 * (u.v->>'filesBytes')::numeric / (u.v->>'filesCap')::numeric, 100 * (u.v->>'rowsBytes')::numeric / (u.v->>'rowsCap')::numeric)), 0)::int)
    from fingence_workspace.organizations o cross join lateral (select fingence_workspace.saved_usage(o.id) v) u
$$;
revoke execute on function public.fingence_workspace_health() from public, anon, authenticated;
grant execute on function public.fingence_workspace_health() to service_role;
