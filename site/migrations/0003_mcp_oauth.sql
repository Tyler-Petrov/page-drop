-- pagedrop.page is the OAuth server for its own MCP endpoint at /mcp. MCP
-- clients register themselves (RFC 7591), the person approves them after
-- signing in with Clerk, and the client gets short-lived access tokens plus a
-- rotating refresh token. Only SHA-256 hashes of codes and tokens are stored.
CREATE TABLE oauth_clients (
	client_id TEXT PRIMARY KEY,
	client_name TEXT NOT NULL,
	redirect_uris TEXT NOT NULL, -- JSON array
	created_at INTEGER NOT NULL
);

-- One row per app a person has connected. Disconnecting deletes its tokens.
CREATE TABLE grants (
	id TEXT PRIMARY KEY,
	clerk_user_id TEXT NOT NULL REFERENCES accounts (clerk_user_id) ON DELETE CASCADE,
	client_id TEXT NOT NULL REFERENCES oauth_clients (client_id) ON DELETE CASCADE,
	created_at INTEGER NOT NULL,
	last_used_at INTEGER
);

CREATE INDEX grants_user ON grants (clerk_user_id);

CREATE TABLE oauth_codes (
	code_hash TEXT PRIMARY KEY,
	grant_id TEXT NOT NULL REFERENCES grants (id) ON DELETE CASCADE,
	redirect_uri TEXT NOT NULL,
	code_challenge TEXT NOT NULL,
	expires_at INTEGER NOT NULL
);

CREATE TABLE oauth_tokens (
	token_hash TEXT PRIMARY KEY,
	grant_id TEXT NOT NULL REFERENCES grants (id) ON DELETE CASCADE,
	kind TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
	expires_at INTEGER NOT NULL
);

CREATE INDEX oauth_tokens_grant ON oauth_tokens (grant_id);

-- One-time upload links the upload_link tool hands out for local files.
CREATE TABLE uploads (
	id_hash TEXT PRIMARY KEY,
	clerk_user_id TEXT NOT NULL REFERENCES accounts (clerk_user_id) ON DELETE CASCADE,
	key TEXT NOT NULL,
	content_type TEXT NOT NULL,
	replace INTEGER NOT NULL,
	expires_at INTEGER NOT NULL
);
