import { env } from 'cloudflare:workers';
import { BackendError, extractServerCode, hostOnlyCookies, isHtml, MAX_BACKEND_PAGE_BYTES, SERVER_SCRIPT_TYPE } from '#lib/backend.ts';
import type { ServingAccount } from './db.ts';
import { allowed } from './limits.ts';
import { secretEnv } from './secrets.ts';

/**
 * Runs a page's <script type="pagedrop/server"> block for every request to the
 * page other than GET and HEAD. The block is loaded as a Dynamic Worker, kept
 * warm under an ID made of the file's etag and the account's secrets version,
 * so an edit or a secret change loads fresh code and env on the next request.
 */

const COMPATIBILITY_DATE = '2026-11-25';
// Per request. Workers Paid allows far more; a page backend should forward a
// form or call an API or two, not compute.
const LIMITS = { cpuMs: 50, subRequests: 20 };

function message(status: number, text: string, extra: Record<string, string> = {}) {
	return new Response(`${text}\n`, {
		status,
		headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...extra }
	});
}

/**
 * The Worker Loader binding. Dynamic Workers need Workers Paid, so the binding
 * is left out of wrangler.jsonc until the account has it, and backends answer
 * 503 until then. See "worker_loaders" in wrangler.jsonc.
 */
function loader() {
	return (env as { LOADER?: WorkerLoader }).LOADER;
}

export function backendsAvailable() {
	return loader() !== undefined;
}

/** The page's backend reply, or null when there is no file at the key. */
export async function runBackend(account: ServingAccount, key: string, request: Request): Promise<Response | null> {
	// Counted before the file is read, so floods of POSTs to any page cost one rate limit check each.
	if (!(await allowed('BACKEND_LIMITER', account.subdomain))) {
		return message(429, 'Too many requests to this address. Wait a minute and try again.', { 'retry-after': '60' });
	}
	const head = await env.FILES.head(`${account.subdomain}/${key}`);
	if (!head) return null;

	const noBackend = (detail = '') => message(405, `This page only answers GET and HEAD.${detail}`, { allow: 'GET, HEAD' });
	if (!isHtml(head.httpMetadata?.contentType)) return noBackend();
	if (head.size > MAX_BACKEND_PAGE_BYTES) return noBackend(' Pages over 1 MB cannot have a backend.');
	const object = await env.FILES.get(`${account.subdomain}/${key}`, { onlyIf: { etagMatches: head.etag } });
	if (!object || !('body' in object)) return message(409, 'This page changed while loading. Try again.');
	if (!isHtml(object.httpMetadata?.contentType)) return noBackend();
	let code: string | null;
	try {
		code = extractServerCode(await object.text());
	} catch (error) {
		if (error instanceof BackendError) return message(500, error.message);
		throw error;
	}
	if (!code) return noBackend();
	const workers = loader();
	if (!workers) return message(503, 'Page backends are not switched on for this server yet.');
	if (object.customMetadata?.owner !== account.clerk_user_id) {
		return message(403, "This page's backend was published by an earlier owner of this address. Publish it again to run it.");
	}

	// The account's creation time keeps a forgotten and re-created account from reusing a warm Worker.
	const id = `${account.clerk_user_id}@${account.requested_at}/${account.subdomain}/${key}@${object.etag}@${account.secrets_version}`;
	const worker = workers.get(id, async () => ({
		compatibilityDate: COMPATIBILITY_DATE,
		mainModule: 'page.js',
		modules: { 'page.js': code },
		env: await secretEnv(account.clerk_user_id),
		limits: LIMITS
	}));

	// Sign-in cookies for pagedrop.page are sent to every subdomain, so no cookies reach page code.
	const headers = new Headers(request.headers);
	headers.delete('cookie');

	let reply: Response;
	try {
		reply = await worker.getEntrypoint().fetch(new Request(request, { headers }));
	} catch (error) {
		// The message can contain a secret, such as a webhook URL that failed to parse, so it goes only to the logs.
		console.error('backend', id, error);
		return message(500, `This page's <script type="${SERVER_SCRIPT_TYPE}"> backend failed.`);
	}
	if (reply.status === 101) return message(501, 'Page backends cannot accept WebSocket connections.');

	const replyHeaders = new Headers(reply.headers);
	hostOnlyCookies(replyHeaders);
	replyHeaders.set('x-content-type-options', 'nosniff');
	if (!replyHeaders.has('cache-control')) replyHeaders.set('cache-control', 'no-store');
	return new Response(reply.body, { status: reply.status, statusText: reply.statusText, headers: replyHeaders });
}
