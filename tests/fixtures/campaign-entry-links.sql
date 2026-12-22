-- Load only in disposable PGlite after native scoped Team and Campaign register fixtures.
CREATE TABLE ayn_campaign_fixture.entry_source_links (
  workspace_id text NOT NULL,
  campaign_id text NOT NULL,
  entry_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('agenda','task')),
  agenda_id text,
  task_id text,
  source_ref text NOT NULL CHECK (source_ref ~ '^fixture-[a-z0-9-]{1,60}$'),
  version integer NOT NULL DEFAULT 1 CHECK (version=1),
  PRIMARY KEY(workspace_id,campaign_id,entry_id,kind),
  FOREIGN KEY(workspace_id,campaign_id,entry_id)
    REFERENCES ayn_campaign_fixture.entries(workspace_id,campaign_id,id),
  FOREIGN KEY(workspace_id,agenda_id) REFERENCES ayn_office.agenda_entries(workspace_id,id),
  FOREIGN KEY(task_id) REFERENCES ayn_office.team_tasks(id),
  CHECK ((kind='agenda' AND agenda_id IS NOT NULL AND task_id IS NULL) OR
         (kind='task' AND task_id IS NOT NULL AND agenda_id IS NULL))
);
ALTER TABLE ayn_campaign_fixture.entry_source_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ayn_campaign_fixture.entry_source_links FROM PUBLIC;
GRANT SELECT ON ayn_campaign_fixture.entry_source_links TO ayn_staging_iam_agenda;

-- Do not grant direct lookup of hidden source pointers even inside the fixture.
CREATE POLICY entry_source_links_visible ON ayn_campaign_fixture.entry_source_links
FOR SELECT TO ayn_staging_iam_agenda USING (
  EXISTS (
    SELECT 1 FROM ayn_office.staging_actor() a JOIN ayn_campaign_fixture.campaigns c
      ON c.workspace_id=a.workspace_id AND c.campaign_id=entry_source_links.campaign_id
    WHERE a.workspace_id=entry_source_links.workspace_id AND a.division_id IS NULL
      AND ((a.role IN ('owner','assistant') AND a.event_id IS NULL) OR
           (a.role='event_lead' AND a.event_id=c.event_id))
      AND (
        (entry_source_links.kind='agenda' AND a.role IN ('owner','assistant') AND EXISTS (
          SELECT 1 FROM ayn_office.agenda_entries g WHERE g.workspace_id=a.workspace_id
            AND g.id=entry_source_links.agenda_id AND g.visibility='office'
        )) OR (entry_source_links.kind='task' AND EXISTS (
          SELECT 1 FROM ayn_office.team_tasks t JOIN ayn_office.mandates m ON m.id=t.assignee_mandate_id
          WHERE t.id=entry_source_links.task_id AND m.workspace_id=a.workspace_id
            AND (m.event_id IS NULL OR m.event_id=c.event_id) AND ayn_office.staging_team_access(m.id,true)
        ))
      )
  )
);
