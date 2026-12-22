-- FinGence workspace v13: saved runs belong to the team. Requires workspace-v12-operations.sql.
-- Functions only: no table changes and nothing is deleted.
--   - fingence_workspace_history: scope 'all' is for every active member, not only Admins, so people see what was already done
--     before they start. Each document now carries its fingerprint, which tells a person that the same files were processed before.
--   - fingence_workspace_saved_run: every active member opens any run of their own organization.
-- This loosens who may read (the owner's decision of 20 December 2026). Deleting is unchanged: only a run's owner, or an Admin
-- and above (fingence_workspace_delete_run in v6). Another organization's run stays "not found".
-- Apply it before the code. Going back means running these two functions from workspace-v6-saved-runs.sql again.
-- Written to be re-runnable, so an existing local store (scripts/dev-store.mjs) picks it up.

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
                'confidence', r.confidence, 'filesKept', r.files_kept) order by r.processed_at desc)
            from fingence_workspace.saved_runs r left join fingence_workspace.members m on m.id = r.member_id
            where r.organization_id = a.organization_id and (p_scope = 'all' or r.member_id = a.member_id)), '[]'));
end $$;

create or replace function public.fingence_workspace_saved_run(p_token_hash text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; r fingence_workspace.saved_runs;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    select * into r from fingence_workspace.saved_runs s where s.id = p_id and s.organization_id = a.organization_id;
    if not found then return jsonb_build_object('error', 'NOT_FOUND'); end if;
    return jsonb_build_object('id', r.id, 'organizationId', r.organization_id, 'at', r.processed_at, 'processingId', r.processing_id, 'pipelineVersion', r.pipeline_version,
        'status', r.status, 'businessName', r.business_name, 'period', r.period, 'currency', r.currency,
        'documents', (select jsonb_agg(d || jsonb_build_object('objectKey', (select f.object_key from fingence_workspace.saved_files f where f.organization_id = r.organization_id and f.sha256 = d->>'sha256')) order by n)
            from jsonb_array_elements(r.documents) with ordinality as x(d, n)), 'confidence', r.confidence,
        'report', r.report, 'bundle', r.bundle, 'filesKept', r.files_kept);
end $$;

do $$ declare f text; begin
    foreach f in array array['fingence_workspace_history(text, text)', 'fingence_workspace_saved_run(text, uuid)'] loop
        execute format('revoke execute on function public.%s from public, anon, authenticated', f);
        execute format('grant execute on function public.%s to service_role', f);
    end loop;
end $$;
