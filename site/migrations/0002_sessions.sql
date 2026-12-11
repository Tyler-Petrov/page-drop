-- Dashboard sessions on account subdomains. pagedrop.page signs people in with
-- Clerk, then hands them to <subdomain>.pagedrop.page with a one-time ticket.
-- That host sets its own HttpOnly cookie, so Clerk never runs on an origin that
-- also serves published files. Only SHA-256 hashes are stored.
CREATE TABLE handoffs (
	ticket_hash TEXT PRIMARY KEY,
	clerk_user_id TEXT NOT NULL REFERENCES accounts (clerk_user_id) ON DELETE CASCADE,
	subdomain TEXT NOT NULL,
	expires_at INTEGER NOT NULL
);

CREATE TABLE sessions (
	id_hash TEXT PRIMARY KEY,
	clerk_user_id TEXT NOT NULL REFERENCES accounts (clerk_user_id) ON DELETE CASCADE,
	created_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL
);

CREATE INDEX sessions_user ON sessions (clerk_user_id);
