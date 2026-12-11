import { env } from 'cloudflare:workers';
import { SECRETS_KEY } from '$app/env/private';
import { MAX_SECRET_BYTES, MAX_SECRETS } from '#lib/backend.ts';

/**
 * Per-account secrets for page backends. Values are encrypted with AES-GCM
 * under SECRETS_KEY (32 random bytes, base64), with the account and name as
 * associated data so a value can't be moved to another row. Nothing reads a
 * value back out except a backend's env.
 */

export class SecretError extends Error {}

let cachedKey: Promise<CryptoKey> | null = null;

function key() {
	if (!SECRETS_KEY) throw new SecretError('Secrets are not set up on this server yet (SECRETS_KEY is missing).');
	cachedKey ??= crypto.subtle.importKey('raw', Uint8Array.from(atob(SECRETS_KEY), (c) => c.charCodeAt(0)), 'AES-GCM', false, ['encrypt', 'decrypt']);
	return cachedKey;
}

const aad = (userId: string, name: string) => new TextEncoder().encode(`${userId}\n${name}`);

async function encrypt(userId: string, name: string, value: string) {
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const sealed = new Uint8Array(
		await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(userId, name) }, await key(), new TextEncoder().encode(value))
	);
	const bytes = new Uint8Array(iv.length + sealed.length);
	bytes.set(iv);
	bytes.set(sealed, iv.length);
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary);
}

async function decrypt(userId: string, name: string, stored: string) {
	const bytes = Uint8Array.from(atob(stored), (c) => c.charCodeAt(0));
	const plain = await crypto.subtle.decrypt(
		{ name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: aad(userId, name) },
		await key(),
		bytes.subarray(12)
	);
	return new TextDecoder().decode(plain);
}

const db = () => env.DB;
const bumpVersion = (userId: string) =>
	db().prepare('UPDATE accounts SET secrets_version = secrets_version + 1 WHERE clerk_user_id = ?').bind(userId);

export async function setSecret(userId: string, name: string, value: string) {
	if (new TextEncoder().encode(value).byteLength > MAX_SECRET_BYTES) throw new SecretError('Secret values can be at most 8 KB.');
	const existing = await db()
		.prepare('SELECT COUNT(*) AS count, SUM(name = ?) AS same FROM secrets WHERE clerk_user_id = ?')
		.bind(name, userId)
		.first<{ count: number; same: number | null }>();
	if (!existing?.same && (existing?.count ?? 0) >= MAX_SECRETS) {
		throw new SecretError(`Each account can have up to ${MAX_SECRETS} secrets. Delete one first.`);
	}
	await db().batch([
		db()
			.prepare(
				`INSERT INTO secrets (clerk_user_id, name, value, updated_at) VALUES (?, ?, ?, ?)
				 ON CONFLICT (clerk_user_id, name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
			)
			.bind(userId, name, await encrypt(userId, name, value), Date.now()),
		bumpVersion(userId)
	]);
	return Boolean(existing?.same);
}

/** True when a secret was deleted. */
export async function deleteSecret(userId: string, name: string) {
	const [deleted] = await db().batch([
		db().prepare('DELETE FROM secrets WHERE clerk_user_id = ? AND name = ?').bind(userId, name),
		bumpVersion(userId)
	]);
	return deleted.meta.changes > 0;
}

export async function secretNames(userId: string) {
	const { results } = await db()
		.prepare('SELECT name, updated_at FROM secrets WHERE clerk_user_id = ? ORDER BY name')
		.bind(userId)
		.all<{ name: string; updated_at: number }>();
	return results;
}

/** Every secret for an account, decrypted, as a backend's env. */
export async function secretEnv(userId: string) {
	const { results } = await db()
		.prepare('SELECT name, value FROM secrets WHERE clerk_user_id = ?')
		.bind(userId)
		.all<{ name: string; value: string }>();
	const values: Record<string, string> = {};
	for (const row of results) values[row.name] = await decrypt(userId, row.name, row.value);
	return values;
}
