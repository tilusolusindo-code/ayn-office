-- Disposable PostgreSQL only. Apply after synthetic rows are seeded.
-- The runtime may see only synthetic rows in the caller's active office mandate,
-- never source coordinates or fixture mutations. Do not apply to staging/production.
BEGIN;
GRANT USAGE ON SCHEMA ayn_gis_fixture TO ayn_staging_iam_agenda;
GRANT SELECT(workspace_id,dataset_id,version_id,seq,actor_mandate_id,recorded_at,envelope,decision_ref)
  ON ayn_gis_fixture.boundary_version_events TO ayn_staging_iam_agenda;
GRANT SELECT(workspace_id,request_id,from_wib,until_wib,payload,processed_at)
  ON ayn_gis_fixture.geographic_replay_snapshots TO ayn_staging_iam_agenda;
GRANT SELECT(workspace_id,layer,release_id,screened)
  ON ayn_gis_fixture.area_aggregate_releases TO ayn_staging_iam_agenda;

ALTER TABLE ayn_gis_fixture.boundary_version_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE ayn_gis_fixture.geographic_replay_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE ayn_gis_fixture.area_aggregate_releases ENABLE ROW LEVEL SECURITY;

CREATE POLICY runtime_current_boundary ON ayn_gis_fixture.boundary_version_events FOR SELECT
  TO ayn_staging_iam_agenda USING (EXISTS(SELECT 1 FROM ayn_office.staging_actor() a
    WHERE a.workspace_id=boundary_version_events.workspace_id AND a.role IN ('owner','assistant')
      AND a.event_id IS NULL AND a.division_id IS NULL));
CREATE POLICY runtime_current_replay ON ayn_gis_fixture.geographic_replay_snapshots FOR SELECT
  TO ayn_staging_iam_agenda USING (EXISTS(SELECT 1 FROM ayn_office.staging_actor() a
    WHERE a.workspace_id=geographic_replay_snapshots.workspace_id AND a.role IN ('owner','assistant')
      AND a.event_id IS NULL AND a.division_id IS NULL));
CREATE POLICY runtime_current_separate_release ON ayn_gis_fixture.area_aggregate_releases FOR SELECT
  TO ayn_staging_iam_agenda USING (EXISTS(SELECT 1 FROM ayn_office.staging_actor() a
    WHERE a.workspace_id=area_aggregate_releases.workspace_id AND a.role IN ('owner','assistant')
      AND a.event_id IS NULL AND a.division_id IS NULL));
COMMIT;
