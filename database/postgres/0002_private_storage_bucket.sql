-- Run only against a dedicated AYN Office Supabase project, after verification.
BEGIN;
INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('ayn-office-private', 'ayn-office-private', false, 5242880, ARRAY['application/octet-stream'])
ON CONFLICT (id) DO NOTHING;

-- Fail instead of silently adopting an existing, differently configured bucket.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'ayn-office-private' AND name = 'ayn-office-private'
      AND public IS FALSE AND file_size_limit = 5242880
      AND allowed_mime_types = ARRAY['application/octet-stream']
  ) THEN
    RAISE EXCEPTION 'AYN Office bucket configuration mismatch';
  END IF;
END;
$$;
CREATE POLICY ayn_office_private_client_deny ON storage.objects
AS RESTRICTIVE FOR ALL TO anon, authenticated
USING (bucket_id <> 'ayn-office-private')
WITH CHECK (bucket_id <> 'ayn-office-private');

COMMIT;
