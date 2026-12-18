ALTER TABLE finance_entries
ADD COLUMN book_kind TEXT NOT NULL DEFAULT 'organization'
CHECK (book_kind IN ('organization','personal','merchandise','aid')
  AND (book_kind='organization' OR (event_id IS NULL AND division_id IS NULL AND kind='general')));

ALTER TABLE finance_entries
ADD COLUMN personal_subject TEXT REFERENCES identities(subject)
CHECK ((book_kind='personal' AND personal_subject IS NOT NULL AND status='reconciled')
  OR (book_kind<>'personal' AND personal_subject IS NULL));

ALTER TABLE finance_export_audit
ADD COLUMN book_kind TEXT NOT NULL DEFAULT 'organization'
CHECK (book_kind IN ('organization','personal','merchandise','aid'));

CREATE INDEX finance_entry_kind_scope ON finance_entries(workspace_id,book_kind,event_id,id);

CREATE INDEX finance_personal_scope ON finance_entries(workspace_id,personal_subject,id)
WHERE book_kind='personal';
