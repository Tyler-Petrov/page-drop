-- One row per person who has asked for access. The row is created by the
-- request form, so every account has a verified Clerk identity behind it.
CREATE TABLE accounts (
	clerk_user_id TEXT PRIMARY KEY,
	email TEXT NOT NULL,
	name TEXT,
	subdomain TEXT NOT NULL UNIQUE,
	status TEXT NOT NULL CHECK (status IN ('pending', 'active', 'denied', 'revoked')),
	note TEXT,
	requested_at INTEGER NOT NULL,
	decided_at INTEGER
);

CREATE INDEX accounts_status ON accounts (status, requested_at);

-- CLI tokens. Only a SHA-256 hash is stored; the token is shown once.
CREATE TABLE tokens (
	id TEXT PRIMARY KEY,
	clerk_user_id TEXT NOT NULL REFERENCES accounts (clerk_user_id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	token_hash TEXT NOT NULL UNIQUE,
	hint TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	last_used_at INTEGER
);

CREATE INDEX tokens_user ON tokens (clerk_user_id);
