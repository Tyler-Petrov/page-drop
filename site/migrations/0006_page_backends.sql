-- Secrets that page backends read as env.NAME. Values are AES-GCM encrypted
-- with the SECRETS_KEY Worker secret, and only names are ever shown back.
CREATE TABLE secrets (
	clerk_user_id TEXT NOT NULL REFERENCES accounts (clerk_user_id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	value TEXT NOT NULL, -- base64 of a 12-byte IV followed by the ciphertext
	updated_at INTEGER NOT NULL,
	PRIMARY KEY (clerk_user_id, name)
);

-- Bumped on every secret change, so warm page backends reload with new values.
ALTER TABLE accounts ADD COLUMN secrets_version INTEGER NOT NULL DEFAULT 0;
