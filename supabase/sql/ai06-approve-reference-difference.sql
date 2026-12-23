-- A person may approve a suggested match when only the reference differs (#112, the owner's decision of 19 December 2026).
-- Requires ai06-unexplained-review-approval.sql. Functions only: no table changes, and no saved suggestion or decision is touched.
--   - fingence_gpt_website.approvable: the whole rule in one place, asked both when the page reads what it may offer and when
--     a decision is recorded. It works from the stored records and the stored reconciliation, not from what the model said.
--   - fingence_gpt_website.review: the installed function, with that rule in place of its two copies of the old one.
-- Two faults of the old rule go with it. Each made every real approval impossible, whatever the references:
--   - It asked the stored reconciliation for `origin` and `sources`, which a server job has never stored (jobResult). They are
--     still checked when present. What ties the records to the suggestion is the run: the job stores its result and its
--     documents, with their fingerprints, in one transaction.
--   - It compared the suggestion's fingerprint with the uploaded file's. For a PDF or a workbook the suggestion names the
--     table read from it, which is stored beside it as table_sha256. For a CSV file the two are the same.
-- A decision still changes no figure: the financial outcome stays UNRESOLVED and the accounting effect NONE.
-- Written to be re-runnable.
BEGIN;
CREATE OR REPLACE FUNCTION fingence_gpt_website.approvable(p_job uuid,p_run uuid,p_evidence jsonb,p_item jsonb) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 v jsonb=p_item->'verification';b record;l record;pr jsonb;same_reference boolean;counted bigint;
 -- Every check about the money, the dates, the two sources and the pair itself. None of these may be missing or false.
 always text[]=ARRAY['authoritativeRecordIds','pairTopology','uniqueSourceIdentities','distinctRoles','bankSourceIdentity','bankSourceFingerprint','bankTransactionIdentity','bankMonetaryBasis','bankDateBasis','ledgerSourceIdentity','ledgerSourceFingerprint','ledgerTransactionIdentity','ledgerMonetaryBasis','ledgerDateBasis','equalSignedCents','sameCurrency','sameDirection','dateWithinSevenDays','businessScope','authoritativeReferences','uniqueFinancialPartner','uniqueAssignment'];
BEGIN
 IF jsonb_typeof(v) IS DISTINCT FROM 'object' OR p_item->>'type' IS DISTINCT FROM 'SUGGESTION'
  OR EXISTS(SELECT 1 FROM unnest(always) k WHERE v->>k IS DISTINCT FROM 'true') THEN RETURN false; END IF;
 -- The same reference asks for everything it did before. A different one is the new case, under either verifier version.
 same_reference=v->>'referenceAgreement' IS NOT DISTINCT FROM 'true';
 IF same_reference THEN
  IF v->>'proposalPolicy' IS DISTINCT FROM 'website-unexplained/1' OR EXISTS(SELECT 1 FROM unnest(ARRAY['finalUnexplained','bankEligibility','ledgerEligibility']) k WHERE v->>k IS DISTINCT FROM 'true') THEN RETURN false; END IF;
 ELSIF v->>'referenceAgreement' IS DISTINCT FROM 'false' OR coalesce(v->>'proposalPolicy','') NOT IN ('website-unexplained/1','website-review-only/2') THEN RETURN false; END IF;

 SELECT count(*) INTO counted FROM fingence_ingestion.records q JOIN fingence_ingestion.documents d ON d.id=q.document_id WHERE d.run_id=p_run AND d.role='BANK_STATEMENT' AND q.record_id=p_item->>'bankId';
 IF counted<>1 THEN RETURN false; END IF;
 SELECT count(*) INTO counted FROM fingence_ingestion.records q JOIN fingence_ingestion.documents d ON d.id=q.document_id WHERE d.run_id=p_run AND d.role='GENERAL_LEDGER' AND q.record_id=p_item->>'ledgerId';
 IF counted<>1 THEN RETURN false; END IF;
 SELECT q.* INTO b FROM fingence_ingestion.records q JOIN fingence_ingestion.documents d ON d.id=q.document_id
  WHERE d.run_id=p_run AND d.role='BANK_STATEMENT' AND d.decision='AUTO_ACCEPTED' AND d.table_sha256=p_evidence->>'bankSha256' AND q.record_id=p_item->>'bankId';
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT q.* INTO l FROM fingence_ingestion.records q JOIN fingence_ingestion.documents d ON d.id=q.document_id
  WHERE d.run_id=p_run AND d.role='GENERAL_LEDGER' AND d.decision='AUTO_ACCEPTED' AND d.table_sha256=p_evidence->>'ledgerSha256' AND q.record_id=p_item->>'ledgerId';
 IF NOT FOUND THEN RETURN false; END IF;
 IF b.signed_cents=0 OR b.signed_cents<>l.signed_cents OR b.currency<>l.currency OR b.business_id<>l.business_id OR abs(b.transaction_date-l.transaction_date)>2
  OR nullif(btrim(normalize(b.reference)),'') IS NULL OR nullif(btrim(normalize(l.reference)),'') IS NULL
  OR (btrim(normalize(b.reference))=btrim(normalize(l.reference))) IS DISTINCT FROM same_reference
  -- The person decided on the references they were shown.
  OR p_item->>'bankReference' IS DISTINCT FROM b.reference OR p_item->>'ledgerReference' IS DISTINCT FROM l.reference THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM fingence_ingestion.records q JOIN fingence_ingestion.documents d ON d.id=q.document_id WHERE d.run_id=p_run
   AND ((d.role='BANK_STATEMENT' AND q.record_id<>b.record_id AND abs(q.transaction_date-l.transaction_date)<=2)
    OR (d.role='GENERAL_LEDGER' AND q.record_id<>l.record_id AND abs(q.transaction_date-b.transaction_date)<=2))
   AND q.currency=b.currency AND q.signed_cents=b.signed_cents) THEN RETURN false; END IF;

 SELECT reconciliation INTO pr FROM fingence_processing.results WHERE job_id=p_job;
 IF pr->>'version' IS DISTINCT FROM 'fingence-reconciliation-layer-v1' OR pr->'scope'->>'businessId' IS DISTINCT FROM b.business_id
  OR coalesce(pr->>'status','CHECKS_FAILED')='CHECKS_FAILED' OR pr ? 'origin' AND pr->>'origin' IS DISTINCT FROM 'DETERMINISTIC_RULES'
  OR pr ? 'sources' AND (pr->'sources'->'bank'->>'sha256' IS DISTINCT FROM p_evidence->>'bankSha256' OR pr->'sources'->'ledger'->>'sha256' IS DISTINCT FROM p_evidence->>'ledgerSha256')
  OR coalesce(jsonb_array_length(pr->'checks'),0)=0
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(pr->'checks') c WHERE c->>'passed' IS DISTINCT FROM 'true')
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(pr->'periods') p,jsonb_array_elements(p->'checks') c WHERE c->>'passed' IS DISTINCT FROM 'true')
  -- Neither record is part of a correcting entry, linked to another month, or in a group of several.
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(pr->'entries') x WHERE x->'sourceRecordIds' ?| ARRAY[b.record_id,l.record_id])
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(pr->'periods') p,jsonb_array_elements(p->'items') x WHERE x->'link'->>'recordId' IN (b.record_id,l.record_id))
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(pr->'periods') p,jsonb_array_elements(p->'items') x WHERE
   (x->>'bankRecordId'=b.record_id OR x->'ledgerRecordIds' ? l.record_id) AND
   (x->'link' IS DISTINCT FROM 'null'::jsonb OR x->'entryIds' IS DISTINCT FROM '[]'::jsonb OR jsonb_array_length(x->'ledgerRecordIds')>1))
  OR (SELECT count(*) FROM jsonb_array_elements(pr->'periods') p,jsonb_array_elements(p->'items') x WHERE x->>'bankRecordId'=b.record_id)<>1
  OR (SELECT count(*) FROM jsonb_array_elements(pr->'periods') p,jsonb_array_elements(p->'items') x WHERE x->'ledgerRecordIds' ? l.record_id)<>1 THEN RETURN false; END IF;
 -- Either the rules left both unexplained...
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(pr->'periods') p,jsonb_array_elements(p->'items') x WHERE
   (x->>'bankRecordId'=b.record_id OR x->'ledgerRecordIds' ? l.record_id) AND x->>'resolution' IS DISTINCT FROM 'UNEXPLAINED') THEN RETURN true; END IF;
 -- ...or, when only the reference differs, they matched exactly these two to each other by amount and date.
 RETURN NOT same_reference AND EXISTS(SELECT 1 FROM jsonb_array_elements(pr->'periods') p,jsonb_array_elements(p->'items') x WHERE
   x->>'bankRecordId'=b.record_id AND x->'ledgerRecordIds'=jsonb_build_array(l.record_id) AND x->>'resolution'='MATCHED_BY_AMOUNT' AND x->>'category'='REFERENCE_ONLY');
END $$;
ALTER FUNCTION fingence_gpt_website.approvable(uuid,uuid,jsonb,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION fingence_gpt_website.approvable(uuid,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role,fingence_ai06_website_runtime;

CREATE OR REPLACE FUNCTION fingence_gpt_website.review(p_token_hash text,p_job uuid,p_action text,p_payload jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 a record;j fingence_processing.jobs;e jsonb;r jsonb;i jsonb;v jsonb;prior fingence_gpt_website.reviews;
 rid uuid;ord integer;event text;counted bigint;
BEGIN
 -- website-gpt-review/1: approval records a human decision; financial outcome remains UNRESOLVED.
 IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' OR p_action IS NULL OR p_action NOT IN ('READ','APPROVE','REJECT') THEN RAISE EXCEPTION 'AI06 request denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO a FROM fingence_workspace.actor(p_token_hash);
 IF NOT FOUND OR a.role NOT IN ('FINANCE','ADMIN','SUPERADMIN') THEN RAISE EXCEPTION 'AI06 session denied' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM fingence_workspace.members m WHERE m.id=a.member_id AND m.organization_id=a.organization_id AND m.active AND m.role=a.role FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'AI06 membership denied' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM fingence_workspace.sessions s WHERE s.id=a.session_id AND s.ended_at IS NULL AND s.expires_at>clock_timestamp() FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'AI06 session ended' USING ERRCODE='42501'; END IF;
 -- Serializes every decision/replay for this job. Never held across model calls.
 SELECT * INTO j FROM fingence_processing.jobs WHERE id=p_job AND organization_id=a.organization_id::text AND member_id=a.member_id
  AND status='COMPLETED' AND outcome IN ('COMPLETED','COMPLETED_WITH_EXCEPTIONS') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'AI06 job denied' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM fingence_ingestion.runs WHERE id=j.ingestion_run_id AND organization_id=a.organization_id AND member_id=a.member_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'AI06 ingestion scope denied' USING ERRCODE='42501'; END IF;
 SELECT payload INTO e FROM fingence_gpt_website.evidence WHERE job_id=p_job AND organization_id=a.organization_id AND member_id=a.member_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'AI06 job denied' USING ERRCODE='42501'; END IF;
 r=e->'runs'->0;
 IF e->>'processingId' IS DISTINCT FROM j.processing_id OR r->>'outcome' IS DISTINCT FROM 'UNRESOLVED' THEN RAISE EXCEPTION 'AI06 review stale' USING ERRCODE='23505'; END IF;
 IF p_action='READ' THEN
  IF p_payload IS NOT NULL THEN RAISE EXCEPTION 'AI06 request denied' USING ERRCODE='42501'; END IF;
  SELECT jsonb_build_object('version','website-gpt-review/1','evidenceId',r->>'evidenceId','accountingEffect','NONE','items',coalesce(jsonb_agg(jsonb_build_object(
   'ordinal',(x->>'ordinal')::integer,'decision',coalesce(d.decision,'PENDING'),
   'canApprove',d.decision IS NULL AND fingence_gpt_website.approvable(p_job,j.ingestion_run_id,r,x)
    -- A source record is approved once by the same person, whichever run it came from (ai06_review_bank_once, ai06_review_ledger_once).
    AND NOT EXISTS(SELECT 1 FROM fingence_gpt_website.reviews o WHERE o.organization_id=a.organization_id AND o.member_id=a.member_id AND o.decision='APPROVE'
     AND (o.bank_sha256=r->>'bankSha256' AND o.bank_id=x->>'bankId' OR o.ledger_sha256=r->>'ledgerSha256' AND o.ledger_id=x->>'ledgerId')),'canReject',d.decision IS NULL) ORDER BY (x->>'ordinal')::integer),'[]')) INTO v
   FROM jsonb_array_elements(r->'items') x LEFT JOIN fingence_gpt_website.reviews d ON d.organization_id=a.organization_id AND d.member_id=a.member_id
    AND d.job_id=p_job AND d.evidence_id=r->>'evidenceId' AND d.ordinal=(x->>'ordinal')::integer WHERE x->>'type'='SUGGESTION';
  event='READ';
 ELSE
  IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' OR octet_length(p_payload::text)>1024
   OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_payload) k) IS DISTINCT FROM ARRAY['expectedEvidenceId','ordinal','requestId']
   OR p_payload->>'expectedEvidenceId' IS DISTINCT FROM r->>'evidenceId' THEN RAISE EXCEPTION 'AI06 review stale' USING ERRCODE='23505'; END IF;
  rid=(p_payload->>'requestId')::uuid;ord=(p_payload->>'ordinal')::integer;
  IF ord NOT BETWEEN 0 AND 99 THEN RAISE EXCEPTION 'AI06 request denied' USING ERRCODE='42501'; END IF;
  SELECT count(*) INTO counted FROM jsonb_array_elements(r->'items') x WHERE (x->>'ordinal')::integer=ord AND x->>'type'='SUGGESTION';
  IF counted<>1 THEN RAISE EXCEPTION 'AI06 request denied' USING ERRCODE='42501'; END IF;
  SELECT x INTO i FROM jsonb_array_elements(r->'items') x WHERE (x->>'ordinal')::integer=ord AND x->>'type'='SUGGESTION';
  SELECT * INTO prior FROM fingence_gpt_website.reviews WHERE organization_id=a.organization_id AND member_id=a.member_id AND request_id=rid;
  IF FOUND THEN
   IF prior.job_id<>p_job OR prior.evidence_id<>r->>'evidenceId' OR prior.ordinal<>ord OR prior.decision<>p_action THEN RAISE EXCEPTION 'AI06 review replay denied' USING ERRCODE='23505'; END IF;
   event='REPLAY';
  ELSE
   IF p_action='APPROVE' THEN
    IF NOT fingence_gpt_website.approvable(p_job,j.ingestion_run_id,r,i) THEN RAISE EXCEPTION 'AI06 review denied' USING ERRCODE='42501'; END IF;
   END IF;
   INSERT INTO fingence_gpt_website.reviews(organization_id,member_id,job_id,evidence_id,ordinal,request_id,decision,bank_sha256,ledger_sha256,bank_id,ledger_id)
    VALUES(a.organization_id,a.member_id,p_job,r->>'evidenceId',ord,rid,p_action,r->>'bankSha256',r->>'ledgerSha256',i->>'bankId',i->>'ledgerId');
   event=p_action;
  END IF;
  v=jsonb_build_object('version','website-gpt-review/1','ordinal',ord,'decision',p_action,'financialOutcome','UNRESOLVED','accountingEffect','NONE');
 END IF;
 INSERT INTO fingence_gpt_website.review_audit(organization_id,member_id,job_id,action,request_id,ordinal) VALUES(a.organization_id,a.member_id,p_job,event,rid,ord);
 RETURN jsonb_build_object('organizationId',a.organization_id,'memberId',a.member_id,'value',v);
END $$;
ALTER FUNCTION fingence_gpt_website.review(text,uuid,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION fingence_gpt_website.review(text,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION fingence_gpt_website.review(text,uuid,text,jsonb) TO fingence_ai06_website_runtime;
COMMIT;
