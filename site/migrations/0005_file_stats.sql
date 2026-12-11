-- The dashboard shows file stats instead of listing every file, so the counts
-- are kept current on each write and delete instead of listing the bucket.
ALTER TABLE accounts ADD COLUMN file_count INTEGER NOT NULL DEFAULT 0;

-- New files per account per UTC day, for the dashboard's per-day average.
-- Replacing or editing an existing file does not count as a new file.
CREATE TABLE file_days (
	clerk_user_id TEXT NOT NULL REFERENCES accounts (clerk_user_id) ON DELETE CASCADE,
	day TEXT NOT NULL,
	created INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (clerk_user_id, day)
);
