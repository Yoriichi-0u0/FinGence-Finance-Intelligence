-- FinGence workspace v16: room for monthly files. Requires ingestion-layer-v1, processing-jobs-v1 and workspace-v6-saved-runs.
-- One run may hold 30 documents instead of 20: twelve monthly bank statements, twelve ledgers, a bank history and room to spare.
--   - The same number in the four places that hold it: a verified run, the function that records it, a server job and a saved run.
--   - Nothing else changes: no table, no column, no row, no permission. Every stored run already fits.
-- The app's own number is MAX_RUN_DOCUMENTS in lib/document-ingestion/limits.ts. Apply this before the code that raises it;
-- code from before it keeps working. It is one transaction in the SQL editor and as a migration, and it can be applied again.

alter table fingence_ingestion.runs drop constraint if exists runs_document_count_check;
alter table fingence_ingestion.runs add constraint runs_document_count_check check (document_count between 1 and 30);

alter table fingence_processing.jobs drop constraint if exists jobs_inputs_check;
alter table fingence_processing.jobs add constraint jobs_inputs_check check (jsonb_typeof(inputs) = 'array' and jsonb_array_length(inputs) between 1 and 30);

alter table fingence_workspace.saved_runs drop constraint if exists saved_runs_documents_check;
alter table fingence_workspace.saved_runs add constraint saved_runs_documents_check check (jsonb_typeof(documents) = 'array' and jsonb_array_length(documents) between 1 and 30);

-- An old limit under another name would still refuse a run, only later and without a reason: stop here instead, with nothing changed.
do $$
declare left_over text;
begin
    select string_agg(c.conrelid::regclass::text || '.' || c.conname, ', ') into left_over from pg_constraint c
    where c.contype = 'c' and c.conrelid in ('fingence_ingestion.runs'::regclass, 'fingence_processing.jobs'::regclass, 'fingence_workspace.saved_runs'::regclass)
        and pg_get_constraintdef(c.oid) ~ '(document_count|jsonb_array_length\((inputs|documents)\)) <= 20\M';
    if left_over is not null then raise exception 'an old limit of 20 documents is still in place: %', left_over; end if;
end $$;

-- As in ingestion-layer-v1, with 30 for 20. Replacing it keeps its permissions: the service role only.
create or replace function public.fingence_ingestion_record_run(payload jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
    run_id uuid; doc jsonb; doc_ordinal bigint; doc_id uuid;
begin
    if jsonb_typeof(payload->'documents') <> 'array' or jsonb_array_length(payload->'documents') not between 1 and 30 then
        raise exception 'documents must be an array of 1 to 30';
    end if;
    insert into fingence_ingestion.runs (pipeline_version, processing_id, scope, client_hash, document_count)
    values (payload->>'pipelineVersion', payload->>'processingId', coalesce(payload->'scope', '{}'::jsonb), payload->>'clientHash', jsonb_array_length(payload->'documents'))
    returning id into run_id;
    for doc, doc_ordinal in select value, ordinality - 1 from jsonb_array_elements(payload->'documents') with ordinality loop
        if jsonb_typeof(coalesce(doc->'records', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(doc->'records', '[]'::jsonb)) > 5000 then
            raise exception 'records must be an array of at most 5000';
        end if;
        insert into fingence_ingestion.documents (run_id, ordinal, name, file_sha256, table_sha256, format, role, decision, reason, method,
            model, model_request_id, receipt_mode, input_tokens, output_tokens, estimated_usd, mapping, checks, disclosures, notes, canonical_sha256)
        values (run_id, doc_ordinal, doc->>'name', doc->>'fileSha256', doc->>'tableSha256', doc->>'format', doc->>'role', doc->>'decision', doc->>'reason', doc->>'method',
            doc->>'model', doc->>'modelRequestId', doc->>'receiptMode', (doc->>'inputTokens')::int, (doc->>'outputTokens')::int, (doc->>'estimatedUsd')::numeric,
            coalesce(doc->'mapping', '[]'), coalesce(doc->'checks', '[]'), coalesce(doc->'disclosures', '[]'), coalesce(doc->'notes', '[]'), doc->>'canonicalSha256')
        returning id into doc_id;
        insert into fingence_ingestion.records (document_id, ordinal, record_id, business_id, transaction_date, currency, signed_cents, reference, description, counterparty)
        select doc_id, r.ordinality - 1, r.value->>'recordId', r.value->>'businessId', (r.value->>'date')::date, r.value->>'currency', (r.value->>'signedCents')::bigint,
            r.value->>'reference', r.value->>'description', r.value->>'counterparty'
        from jsonb_array_elements(coalesce(doc->'records', '[]'::jsonb)) with ordinality as r;
    end loop;
    return run_id;
end $$;
