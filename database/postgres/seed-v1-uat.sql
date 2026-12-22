-- Optional operator fixture, NOT a migration. Caller MUST run in one explicit
-- transaction with SET LOCAL ayn.uat_seed = 'ayn-v09-uat:synthetic'. Review
-- docs/V1_STAGING_UAT.md before use; this file does not commit.
SET LOCAL search_path = pg_catalog, ayn_office;
DO $fixture$
DECLARE
  ws CONSTANT text := 'ayn-v09-uat';
  owner_id text;
  owner_subject text;
  pa_id text;
  stamp bigint := epoch_seconds();
  local_date date := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jakarta')::date;
  agenda_start bigint := (extract(epoch from (CURRENT_TIMESTAMP + interval '10 minutes')) * 1000)::bigint;
  pora_start bigint := (extract(epoch from ((local_date + 1 + time '09:00') AT TIME ZONE 'Asia/Jakarta')) * 1000)::bigint;
  program_id CONSTANT text := '1d7c0000-3cfe-4ba7-a9cd-000000000010';
  upcoming_id CONSTANT text := '1d7c0000-3cfe-4ba7-a9cd-000000000011';
  completed_id CONSTANT text := '1d7c0000-3cfe-4ba7-a9cd-000000000012';
  gift_id CONSTANT text := '1d7c0000-3cfe-4ba7-a9cd-000000000050';
  task_id CONSTANT text := '1d7c0000-3cfe-4ba7-a9cd-000000000060';
  approval_id CONSTANT text := '1d7c0000-3cfe-4ba7-a9cd-000000000061';
BEGIN
  IF current_setting('ayn.uat_seed',true) IS DISTINCT FROM 'ayn-v09-uat:synthetic' THEN
    RAISE EXCEPTION 'Synthetic UAT fixture not enabled for this transaction';
  END IF;
  PERFORM 1 FROM workspaces w WHERE w.id=ws AND w.name='AYN Office UAT Synthetic' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Exact synthetic UAT workspace required; no writes performed';
  END IF;
  SELECT m.id,m.subject INTO STRICT owner_id,owner_subject
    FROM active_mandates m WHERE m.workspace_id=ws AND m.role='owner'
      AND m.parent_id IS NULL AND m.event_id IS NULL AND m.division_id IS NULL;
  -- Never invent a second login or re-use an arbitrary assistant. Only this
  -- reserved identity, pre-established separately for synthetic rehearsals.
  SELECT m.id INTO pa_id FROM active_mandates m
    WHERE m.workspace_id=ws AND m.parent_id=owner_id AND m.role='assistant'
      AND m.subject='ayn-v1-uat-pa' AND m.subject<>owner_subject;
  IF EXISTS (
    SELECT 1 FROM team_tasks t JOIN mandates a ON a.id=t.assignee_mandate_id
      WHERE t.id=task_id AND a.workspace_id<>ws
    UNION ALL
    SELECT 1 FROM approval_requests r JOIN mandates a ON a.id=r.requester_mandate_id
      WHERE r.id=approval_id AND a.workspace_id<>ws
  ) THEN
    RAISE EXCEPTION 'Global fixture ID already belongs to another workspace';
  END IF;

  INSERT INTO agenda_entries(workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by)
  VALUES
    (ws,'1d7c0000-3cfe-4ba7-a9cd-000000000001',owner_subject,'office','[UAT] Briefing pimpinan','Balai Kegiatan Utara',
      'Pertemuan fiktif untuk uji agenda dan peta.',agenda_start,agenda_start+1800000,'scheduled',1,stamp,stamp,owner_subject),
    (ws,'1d7c0000-3cfe-4ba7-a9cd-000000000002',owner_subject,'principal','[UAT] Tinjau agenda privat','Taman Kegiatan Selatan',
      'Agenda sintetis khusus pimpinan.',pora_start+3600000,pora_start+5400000,'scheduled',1,stamp,stamp,owner_subject)
  ON CONFLICT (workspace_id,id) DO NOTHING;

  INSERT INTO pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
  VALUES (ws,program_id,'[UAT] Program olahraga wilayah','Program contoh, bukan kegiatan resmi.',owner_id,owner_id,stamp,stamp)
  ON CONFLICT (workspace_id,id) DO NOTHING;

  INSERT INTO pora_events(workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,status,
    created_by_mandate_id,updated_by_mandate_id,created_at,updated_at,synthetic_location_id)
  VALUES
    (ws,upcoming_id,program_id,'[UAT] Koordinasi kegiatan wilayah','Latihan filter wilayah dan kepanitiaan.',
      'Balai Kegiatan Utara',pora_start,pora_start+7200000,'planned',owner_id,owner_id,stamp,stamp,'balai-utara'),
    (ws,completed_id,program_id,'[UAT] Evaluasi kegiatan sebelumnya','Contoh kegiatan selesai untuk laporan.',
      'Taman Kegiatan Selatan',pora_start-172800000,pora_start-165600000,'completed',owner_id,owner_id,stamp,stamp,'taman-selatan')
  ON CONFLICT (workspace_id,id) DO NOTHING;

  INSERT INTO pora_division_audit(workspace_id,event_id,division_id,version,actor_mandate_id,previous_name,name,occurred_at)
  SELECT ws,upcoming_id,'1d7c0000-3cfe-4ba7-a9cd-000000000013',1,owner_id,NULL,'[UAT] Logistik',stamp
  WHERE EXISTS (SELECT 1 FROM pora_events e WHERE e.workspace_id=ws AND e.id=upcoming_id AND e.status IN ('planned','active'))
  ON CONFLICT (workspace_id,event_id,division_id,version) DO NOTHING;

  INSERT INTO finance_entries(workspace_id,id,event_id,direction,amount_idr,occurred_on,memo,submitted_by,updated_by,updated_at,kind)
  VALUES
    (ws,'1d7c0000-3cfe-4ba7-a9cd-000000000020',NULL,'income',2400000,local_date,'[UAT] Alokasi simulasi',owner_id,owner_id,stamp,'general'),
    (ws,'1d7c0000-3cfe-4ba7-a9cd-000000000021',upcoming_id,'expense',180000,local_date,'[UAT] Logistik simulasi',owner_id,owner_id,stamp,'general'),
    (ws,'1d7c0000-3cfe-4ba7-a9cd-000000000022',upcoming_id,'expense',95000,local_date,'[UAT] Penggantian biaya latihan',owner_id,owner_id,stamp,'reimbursement')
  ON CONFLICT (workspace_id,id) DO NOTHING;

  INSERT INTO finance_budget_lines(workspace_id,id,event_id,label,quantity,unit_price_idr,submitted_by,updated_by,updated_at)
  VALUES (ws,'1d7c0000-3cfe-4ba7-a9cd-000000000023',upcoming_id,'[UAT] Perlengkapan kegiatan',8,175000,owner_id,owner_id,stamp)
  ON CONFLICT (workspace_id,id) DO NOTHING;

  INSERT INTO secretariat_letters(workspace_id,id,direction,reference,letter_date,counterparty,subject,summary,created_by,updated_by,updated_at)
  VALUES (ws,'1d7c0000-3cfe-4ba7-a9cd-000000000030','incoming','UAT-V1/SURAT/01',local_date::text,
    'Sekretariat Fiktif','[UAT] Undangan koordinasi','Surat sintetis untuk uji disposisi.',owner_id,owner_id,stamp)
  ON CONFLICT DO NOTHING;

  INSERT INTO secretariat_document_versions(workspace_id,id,version,kind,category,confidentiality,title,content,status,actor_mandate_id,created_at)
  VALUES
    (ws,'1d7c0000-3cfe-4ba7-a9cd-000000000031',1,'document','minutes','office','[UAT] Notula koordinasi',
      'Notula fiktif untuk uji versi dan ekspor PDF.', 'draft',owner_id,stamp),
    (ws,'1d7c0000-3cfe-4ba7-a9cd-000000000032',1,'template','proposal','office','[UAT] Template proposal',
      'Isi template sintetis. Tidak ada data pribadi.', 'draft',owner_id,stamp)
  ON CONFLICT (workspace_id,id,version) DO NOTHING;

  INSERT INTO commerce_demo_gifts(workspace_id,id,credits,remaining,actor_mandate_id,created_at)
  VALUES (ws,gift_id,50,50,owner_id,stamp)
  ON CONFLICT (workspace_id,id) DO NOTHING;
  INSERT INTO commerce_demo_orders(workspace_id,id,gift_id,items_json,total,actor_mandate_id,created_at)
  VALUES (ws,'1d7c0000-3cfe-4ba7-a9cd-000000000051',gift_id,'[{"sku":"badge","quantity":1,"unitCredits":15}]',15,owner_id,stamp)
  ON CONFLICT (workspace_id,id) DO NOTHING;

  IF pa_id IS NOT NULL THEN
    INSERT INTO pora_event_reports(workspace_id,event_id,results,evaluation,follow_up,author_mandate_id,updated_by,updated_at)
    VALUES (ws,completed_id,'[UAT] Simulasi pelaksanaan selesai.','Periksa kembali daftar perlengkapan.',
      'Siapkan notula sintetis untuk rapat berikutnya.',pa_id,pa_id,stamp)
    ON CONFLICT (workspace_id,event_id) DO NOTHING;
    INSERT INTO cms_draft_revisions(workspace_id,id,version,slug,title,content,status,actor_mandate_id,created_at)
    VALUES (ws,'1d7c0000-3cfe-4ba7-a9cd-000000000040',1,'uat-v1-koordinasi','[UAT] Pengumuman koordinasi',
      'Draf internal sintetis, tidak boleh dipublikasikan.', 'draft',pa_id,stamp)
    ON CONFLICT DO NOTHING;
    INSERT INTO team_tasks(id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,title,description,due_at,created_at)
    VALUES (task_id,pa_id,owner_id,owner_id,'[UAT] Cek perlengkapan kegiatan','Tugas delegasi sintetis.',stamp+14400,stamp)
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO approval_requests(id,requester_mandate_id,reviewer_mandate_id,title,description,updated_by_mandate_id,created_at,updated_at)
    VALUES (approval_id,pa_id,owner_id,'[UAT] Persetujuan notula','Keputusan administratif sintetis.',pa_id,stamp,stamp)
    ON CONFLICT (id) DO NOTHING;
  END IF;
END;
$fixture$;
