import { env } from 'cloudflare:workers';
import { adjustUsage } from './db.ts';

export { formatQuota, MAX_FILE_BYTES, quotaProblem, STORAGE_QUOTA_BYTES } from '#lib/quota.ts';

type Limiter = 'WRITE_LIMITER' | 'MCP_LIMITER' | 'AUTH_LIMITER' | 'BACKEND_LIMITER' | 'STATE_LIMITER';

/** True when the key is under its limit. The limits live in wrangler.jsonc. */
export async function allowed(limiter: Limiter, key: string) {
	const { success } = await env[limiter].limit({ key });
	return success;
}

export function clientIp(request: Request) {
	return request.headers.get('cf-connecting-ip') ?? 'local';
}

/**
 * Records a change after a write or delete succeeded: the size difference, and
 * files is 1 for a new file, -1 for a deleted one, 0 for a replace or edit.
 */
export function recordUsage(userId: string, bytes: number, files = 0) {
	return bytes === 0 && files === 0 ? Promise.resolve() : adjustUsage(userId, bytes, files);
}
