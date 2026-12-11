import { env } from 'cloudflare:workers';

export type AccountStatus = 'pending' | 'active' | 'denied' | 'revoked';

export interface Account {
	clerk_user_id: string;
	email: string;
	name: string | null;
	subdomain: string;
	status: AccountStatus;
	note: string | null;
	requested_at: number;
	decided_at: number | null;
	bytes_used: number;
	file_count: number;
	secrets_version: number;
}

export interface Connection {
	id: string;
	client_name: string;
	created_at: number;
	last_used_at: number | null;
}

const db = () => env.DB;

export async function accountByUser(userId: string) {
	return db().prepare('SELECT * FROM accounts WHERE clerk_user_id = ?').bind(userId).first<Account>();
}

export type ServingAccount = Pick<Account, 'clerk_user_id' | 'email' | 'subdomain' | 'secrets_version' | 'requested_at'>;

/** Active account for a subdomain. Accounts whose access was removed serve nothing. */
export async function activeAccountBySubdomain(subdomain: string) {
	return db()
		.prepare("SELECT clerk_user_id, email, subdomain, secrets_version, requested_at FROM accounts WHERE subdomain = ? AND status = 'active'")
		.bind(subdomain)
		.first<ServingAccount>();
}

export async function subdomainTaken(subdomain: string, exceptUserId?: string) {
	const row = await db()
		.prepare('SELECT clerk_user_id FROM accounts WHERE subdomain = ?')
		.bind(subdomain)
		.first<{ clerk_user_id: string }>();
	return row !== null && row.clerk_user_id !== exceptUserId;
}

export async function createAccount(input: {
	userId: string;
	email: string;
	name: string | null;
	subdomain: string;
	note: string | null;
	status: AccountStatus;
}) {
	const now = Date.now();
	await db()
		.prepare(
			`INSERT INTO accounts (clerk_user_id, email, name, subdomain, status, note, requested_at, decided_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(input.userId, input.email, input.name, input.subdomain, input.status, input.note, now, input.status === 'active' ? now : null)
		.run();
}

export async function listAccounts() {
	const { results } = await db()
		.prepare(
			`SELECT * FROM accounts
			 ORDER BY requested_at DESC`
		)
		.all<Account>();
	return results;
}

export async function setStatus(userId: string, status: AccountStatus) {
	await db()
		.prepare('UPDATE accounts SET status = ?, decided_at = ? WHERE clerk_user_id = ?')
		.bind(status, Date.now(), userId)
		.run();
	// Removing access disconnects every app, so its tokens stop working immediately.
	if (status !== 'active') await deleteGrantsForUser(userId);
}

export async function deleteAccountRow(userId: string) {
	await db().batch([
		db().prepare('DELETE FROM sessions WHERE clerk_user_id = ?').bind(userId),
		db().prepare('DELETE FROM handoffs WHERE clerk_user_id = ?').bind(userId),
		db().prepare('DELETE FROM uploads WHERE clerk_user_id = ?').bind(userId),
		db().prepare('DELETE FROM file_days WHERE clerk_user_id = ?').bind(userId),
		db().prepare('DELETE FROM secrets WHERE clerk_user_id = ?').bind(userId),
		...grantDeletes(userId),
		db().prepare('DELETE FROM accounts WHERE clerk_user_id = ?').bind(userId)
	]);
}

// MCP OAuth --------------------------------------------------------------

export interface OAuthClient {
	client_id: string;
	client_name: string;
	redirect_uris: string[];
}

export async function insertClient(client: OAuthClient) {
	await db()
		.prepare('INSERT INTO oauth_clients (client_id, client_name, redirect_uris, created_at) VALUES (?, ?, ?, ?)')
		.bind(client.client_id, client.client_name, JSON.stringify(client.redirect_uris), Date.now())
		.run();
}

export async function clientById(clientId: string): Promise<OAuthClient | null> {
	const row = await db()
		.prepare('SELECT client_id, client_name, redirect_uris FROM oauth_clients WHERE client_id = ?')
		.bind(clientId)
		.first<{ client_id: string; client_name: string; redirect_uris: string }>();
	return row ? { ...row, redirect_uris: JSON.parse(row.redirect_uris) as string[] } : null;
}

/** The person's grant for a client, created the first time they allow it. */
export async function upsertGrant(userId: string, clientId: string) {
	const existing = await db()
		.prepare('SELECT id FROM grants WHERE clerk_user_id = ? AND client_id = ?')
		.bind(userId, clientId)
		.first<{ id: string }>();
	if (existing) return existing.id;
	const id = crypto.randomUUID();
	await db()
		.prepare('INSERT INTO grants (id, clerk_user_id, client_id, created_at) VALUES (?, ?, ?, ?)')
		.bind(id, userId, clientId, Date.now())
		.run();
	return id;
}

export async function insertCode(row: { hash: string; grantId: string; redirectUri: string; challenge: string; expiresAt: number }) {
	await db()
		.prepare('INSERT INTO oauth_codes (code_hash, grant_id, redirect_uri, code_challenge, expires_at) VALUES (?, ?, ?, ?, ?)')
		.bind(row.hash, row.grantId, row.redirectUri, row.challenge, row.expiresAt)
		.run();
}

/** Deletes and returns an authorization code with its grant's client, so each code works once. */
export async function takeCode(hash: string) {
	const code = await db()
		.prepare('DELETE FROM oauth_codes WHERE code_hash = ? RETURNING grant_id, redirect_uri, code_challenge, expires_at')
		.bind(hash)
		.first<{ grant_id: string; redirect_uri: string; code_challenge: string; expires_at: number }>();
	if (!code) return null;
	const grant = await db().prepare('SELECT client_id FROM grants WHERE id = ?').bind(code.grant_id).first<{ client_id: string }>();
	return grant ? { ...code, client_id: grant.client_id } : null;
}

export async function insertTokens(rows: { hash: string; grantId: string; kind: 'access' | 'refresh'; expiresAt: number }[]) {
	const now = Date.now();
	await db().batch([
		db().prepare('DELETE FROM oauth_tokens WHERE expires_at <= ?').bind(now),
		db().prepare('DELETE FROM oauth_codes WHERE expires_at <= ?').bind(now),
		db().prepare('DELETE FROM uploads WHERE expires_at <= ?').bind(now),
		...rows.map((row) =>
			db()
				.prepare('INSERT INTO oauth_tokens (token_hash, grant_id, kind, expires_at) VALUES (?, ?, ?, ?)')
				.bind(row.hash, row.grantId, row.kind, row.expiresAt)
		)
	]);
}

/** Deletes and returns a refresh token, so rotation leaves the old one unusable. */
export async function takeRefreshToken(hash: string) {
	const token = await db()
		.prepare("DELETE FROM oauth_tokens WHERE token_hash = ? AND kind = 'refresh' RETURNING grant_id, expires_at")
		.bind(hash)
		.first<{ grant_id: string; expires_at: number }>();
	if (!token) return null;
	const grant = await db().prepare('SELECT client_id FROM grants WHERE id = ?').bind(token.grant_id).first<{ client_id: string }>();
	return grant ? { ...token, client_id: grant.client_id } : null;
}

/** The account behind an unexpired access token. */
export async function accountByAccessToken(hash: string) {
	return db()
		.prepare(
			`SELECT a.*, g.id AS grant_id, g.last_used_at AS grant_last_used_at
			 FROM oauth_tokens t JOIN grants g ON g.id = t.grant_id JOIN accounts a ON a.clerk_user_id = g.clerk_user_id
			 WHERE t.token_hash = ? AND t.kind = 'access' AND t.expires_at > ?`
		)
		.bind(hash, Date.now())
		.first<Account & { grant_id: string; grant_last_used_at: number | null }>();
}

export async function touchGrant(id: string) {
	await db().prepare('UPDATE grants SET last_used_at = ? WHERE id = ?').bind(Date.now(), id).run();
}

export async function listConnections(userId: string) {
	const { results } = await db()
		.prepare(
			`SELECT g.id, c.client_name, g.created_at, g.last_used_at
			 FROM grants g JOIN oauth_clients c ON c.client_id = g.client_id
			 WHERE g.clerk_user_id = ? ORDER BY g.created_at DESC`
		)
		.bind(userId)
		.all<Connection>();
	return results;
}

function grantDeletes(userId: string, grantId?: string) {
	const scope = grantId ? 'id = ? AND clerk_user_id = ?' : 'clerk_user_id = ?';
	const args = grantId ? [grantId, userId] : [userId];
	return [
		db().prepare(`DELETE FROM oauth_tokens WHERE grant_id IN (SELECT id FROM grants WHERE ${scope})`).bind(...args),
		db().prepare(`DELETE FROM oauth_codes WHERE grant_id IN (SELECT id FROM grants WHERE ${scope})`).bind(...args),
		db().prepare(`DELETE FROM grants WHERE ${scope}`).bind(...args)
	];
}

export async function deleteGrant(userId: string, grantId: string) {
	await db().batch(grantDeletes(userId, grantId));
}

export async function deleteGrantsForUser(userId: string) {
	await db().batch(grantDeletes(userId));
}

export async function insertUpload(row: { hash: string; userId: string; key: string; contentType: string; replace: boolean; expiresAt: number }) {
	await db()
		.prepare('INSERT INTO uploads (id_hash, clerk_user_id, key, content_type, replace, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
		.bind(row.hash, row.userId, row.key, row.contentType, row.replace ? 1 : 0, row.expiresAt)
		.run();
}

/** Deletes and returns an upload link with its account, so each link works once. */
export async function takeUpload(hash: string) {
	const upload = await db()
		.prepare('DELETE FROM uploads WHERE id_hash = ? RETURNING clerk_user_id, key, content_type, replace, expires_at')
		.bind(hash)
		.first<{ clerk_user_id: string; key: string; content_type: string; replace: number; expires_at: number }>();
	if (!upload) return null;
	const account = await accountByUser(upload.clerk_user_id);
	return account ? { ...upload, account } : null;
}

/** UTC calendar day, as stored in file_days. */
export function utcDay(time: number) {
	return new Date(time).toISOString().slice(0, 10);
}

/** Applies a size and file-count change, and counts a new file toward today. */
export async function adjustUsage(userId: string, bytes: number, files: number) {
	const update = db()
		.prepare('UPDATE accounts SET bytes_used = MAX(0, bytes_used + ?), file_count = MAX(0, file_count + ?) WHERE clerk_user_id = ?')
		.bind(bytes, files, userId);
	if (files <= 0) {
		await update.run();
		return;
	}
	await db().batch([
		update,
		db()
			.prepare(
				`INSERT INTO file_days (clerk_user_id, day, created) VALUES (?, ?, ?)
				 ON CONFLICT (clerk_user_id, day) DO UPDATE SET created = created + excluded.created`
			)
			.bind(userId, utcDay(Date.now()), files)
	]);
}

/** New files per day since the given day (inclusive), oldest first. */
export async function filesCreatedSince(userId: string, day: string) {
	const { results } = await db()
		.prepare('SELECT day, created FROM file_days WHERE clerk_user_id = ? AND day >= ? ORDER BY day')
		.bind(userId, day)
		.all<{ day: string; created: number }>();
	return results;
}

