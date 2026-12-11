import { env } from 'cloudflare:workers';
import { takeUpload } from './db.ts';
import { sha256Hex } from './crypto.ts';
import { accountOrigin } from './site.ts';
import { encodeKey } from '#lib/keys.ts';
import { ownerMetadata } from '#lib/backend.ts';
import { allowed, MAX_FILE_BYTES, quotaProblem, recordUsage } from './limits.ts';

export const UPLOAD_PATH = /^\/api\/v1\/uploads\/(pdu_[0-9a-f]{64})$/;

function message(status: number, text: string) {
	return new Response(`${text}\n`, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}

/**
 * PUT to a one-time link from the upload_link MCP tool. The link carries the
 * key, content type, and replace choice, so the body is just the file.
 */
export async function handleUpload(request: Request, url: URL, id: string) {
	if (request.method !== 'PUT' && request.method !== 'POST') {
		return new Response('Upload with PUT, for example curl -T <file> <this url>\n', { status: 405, headers: { allow: 'PUT, POST' } });
	}
	// The size has to be known up front to check the storage quota. curl -T always sends it.
	const declared = Number(request.headers.get('content-length') ?? NaN);
	if (!Number.isInteger(declared) || declared < 0) return message(411, 'Send a Content-Length header, for example with curl -T <file>.');
	if (declared > MAX_FILE_BYTES) return message(413, 'Files over 100 MB cannot be uploaded.');

	const upload = await takeUpload(await sha256Hex(id));
	if (!upload || upload.expires_at <= Date.now()) {
		return message(410, 'This upload link was already used or has expired. Ask the upload_link tool for a new one.');
	}
	const { account } = upload;
	if (account.status !== 'active') return message(403, 'Publishing is turned off for this account.');
	if (!(await allowed('WRITE_LIMITER', account.clerk_user_id))) return message(429, 'Too many changes in the last minute. Wait a minute and try again.');

	const objectKey = `${account.subdomain}/${upload.key}`;
	const existing = await env.FILES.head(objectKey);
	const exists = `A file already exists at ${upload.key}. Ask for a new upload link with replace: true to overwrite it.`;
	if (existing && !upload.replace) return message(412, exists);
	const problem = quotaProblem(account.bytes_used, existing?.size ?? 0, declared);
	if (problem) return message(413, problem);

	const object = await env.FILES.put(objectKey, request.body ?? new ArrayBuffer(0), {
		httpMetadata: { contentType: upload.content_type },
		customMetadata: ownerMetadata(account.clerk_user_id),
		...(upload.replace ? {} : { onlyIf: { etagDoesNotMatch: '*' } })
	});
	if (!object) return message(412, exists);
	await recordUsage(account.clerk_user_id, object.size - (existing?.size ?? 0), existing ? 0 : 1);
	return message(201, `Published ${accountOrigin(account.subdomain, url)}/${encodeKey(upload.key)} (${object.size} bytes)`);
}
