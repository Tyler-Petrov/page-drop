-- Sign-up no longer needs approval: every account can publish right away, and
-- per-account storage quotas and rate limits protect the service instead.
-- Admins can still remove access from abusive accounts.
UPDATE accounts SET status = 'active', decided_at = requested_at WHERE status = 'pending';

-- Bytes stored in R2 under <subdomain>/, kept current on every write and delete
-- so the storage quota can be checked without listing the bucket.
ALTER TABLE accounts ADD COLUMN bytes_used INTEGER NOT NULL DEFAULT 0;
