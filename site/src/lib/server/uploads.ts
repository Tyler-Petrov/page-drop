import { env } from 'cloudflare:workers';
import { takeUpload } from './db.ts';
import { sha256Hex } from './crypto.ts';
import { accountOrigin } from './site.ts';
import { encodeKey } from '#lib/keys.ts';
import { retireState, statePageChanged } from './shared-state.ts';
import { BackendError, isHtml, MAX_BACKEND_PAGE_BYTES, pageMetadata, stateDeclaration } from '#lib/backend.ts';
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

	if (existing?.customMetadata?.stateId && isHtml(upload.content_type) && declared > MAX_BACKEND_PAGE_BYTES) {
		return message(413, 'Cannot replace a shared page with HTML over 1 MiB. Remove the shared state script first to clear its state.');
	}
	// Only small HTML pages need inspection. Keep larger uploads and binary files streaming.
	const html = isHtml(upload.content_type) && declared <= MAX_BACKEND_PAGE_BYTES ? await request.arrayBuffer() : null;
	let customMetadata: Record<string, string>;
	try {
		customMetadata = pageMetadata(account.clerk_user_id, html && await stateDeclaration(html), existing?.customMetadata);
	} catch (error) {
		if (error instanceof BackendError) return message(400, error.message);
		throw error;
	}
	const conflict = `${upload.key} changed during the upload. Request a new link and retry.`;
	if (await statePageChanged(existing)) return message(412, conflict);
	const object = await env.FILES.put(objectKey, html ?? request.body ?? new ArrayBuffer(0), {
		httpMetadata: { contentType: upload.content_type },
		customMetadata,
		onlyIf: existing ? { etagMatches: existing.etag } : { etagDoesNotMatch: '*' }
	});
	if (!object) return message(412, existing ? conflict : exists);
	retireState(account, existing?.customMetadata, customMetadata);
	await recordUsage(account.clerk_user_id, object.size - (existing?.size ?? 0), existing ? 0 : 1);
	const note = isHtml(upload.content_type) && !html
		? ' Shared state is disabled for HTML over 1 MiB.'
		: customMetadata.stateId ? ' with public shared state' : '';
	return message(201, `Published ${accountOrigin(account.subdomain, url)}/${encodeKey(upload.key)} (${object.size} bytes)${note}`);
}
