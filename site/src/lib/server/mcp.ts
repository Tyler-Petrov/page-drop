import { env, waitUntil } from 'cloudflare:workers';
import { accountByAccessToken, insertUpload, touchGrant, type Account } from './db.ts';
import { randomSecret, sha256Hex } from './crypto.ts';
import { CORS_HEADERS, mcpUrl } from './oauth.ts';
import { accountOrigin, appOrigin, rootDomain } from './site.ts';
import { applyEdits } from '#lib/edits.ts';
import { allowed, formatQuota, MAX_FILE_BYTES, quotaProblem, recordUsage, STORAGE_QUOTA_BYTES } from './limits.ts';
import { encodeKey, keyProblem } from '#lib/keys.ts';
import { BackendError, extractServerCode, isHtml, MAX_BACKEND_PAGE_BYTES, ownerMetadata, secretNameProblem, SERVER_SCRIPT_TYPE } from '#lib/backend.ts';
import { backendsAvailable } from './backend.ts';
import { deleteSecret, SecretError, secretNames, setSecret } from './secrets.ts';

/**
 * A stateless MCP server over Streamable HTTP: every POST carries one JSON-RPC
 * message (or a batch) and gets a JSON reply. There are no sessions and no
 * server-initiated messages, so GET has no stream to open.
 */

const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const TOUCH_MS = 5 * 60 * 1000;
const UPLOAD_MS = 15 * 60 * 1000;
const MAX_READ_BYTES = 1024 * 1024;

type Json = Record<string, unknown>;
interface RpcMessage {
	jsonrpc?: string;
	id?: string | number | null;
	method?: string;
	params?: Json;
}

class ToolError extends Error {}

const keyProperty = {
	type: 'string',
	description: 'Path of the file at the address, without a leading slash or file extension, e.g. "q3-report" or "docs/setup". "index" is the home page.'
};

const TOOLS = [
	{
		name: 'publish',
		title: 'Publish a page',
		description:
			`Publishes text you provide (HTML, Markdown, CSV, JSON, SVG, plain text) as a public file and returns its link. Anyone with the link can open it. Fails if the key already exists unless replace is true. For files on disk, and for binary files such as PDFs, images, or video, use upload_link instead.\n\nAn HTML page can have a backend: one <script type="${SERVER_SCRIPT_TYPE}"> block holding a Worker module, e.g. export default { async fetch(request, env) { return Response.json({ ok: true }); } }. GET serves the page as written, and the block stays visible in its source. Any other method to the page's URL (POST, PUT, PATCH, DELETE, OPTIONS) runs the block, so the page's own script can call fetch(location.pathname, { method: 'POST', body }). env holds the account's secrets (see set_secret); never put a secret in the page itself. No cookies reach the backend.`,
		inputSchema: {
			type: 'object',
			properties: {
				key: keyProperty,
				content: { type: 'string', description: 'The full file content.' },
				content_type: { type: 'string', description: 'MIME type. Defaults to text/html; charset=utf-8.' },
				replace: { type: 'boolean', description: 'Overwrite an existing file at this key. Defaults to false.' }
			},
			required: ['key', 'content']
		},
		annotations: { title: 'Publish a page', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
	},
	{
		name: 'upload_link',
		title: 'Get an upload link',
		description:
			'Returns a one-time upload URL for publishing a file from disk, such as a PDF, image, video, or a large HTML file, plus the curl command to run in a shell. The link works once and expires in 15 minutes. Files up to 100 MB.',
		inputSchema: {
			type: 'object',
			properties: {
				key: keyProperty,
				content_type: { type: 'string', description: 'MIME type of the file, e.g. application/pdf, image/png, video/mp4, text/html; charset=utf-8.' },
				replace: { type: 'boolean', description: 'Overwrite an existing file at this key. Defaults to false.' }
			},
			required: ['key', 'content_type']
		},
		annotations: { title: 'Get an upload link', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
	},
	{
		name: 'edit',
		title: 'Edit a published page',
		description:
			'Changes a published text file in place with exact find-and-replace edits, without sending the whole file again. Each "old" must match exactly once unless "all" is true. Edits apply in order and only if every one matches; otherwise nothing changes. Use read first if you do not know the exact text.',
		inputSchema: {
			type: 'object',
			properties: {
				key: keyProperty,
				edits: {
					type: 'array',
					minItems: 1,
					items: {
						type: 'object',
						properties: {
							old: { type: 'string', description: 'Exact text to find.' },
							new: { type: 'string', description: 'Replacement text. Empty to delete.' },
							all: { type: 'boolean', description: 'Replace every match instead of requiring exactly one.' }
						},
						required: ['old', 'new']
					}
				}
			},
			required: ['key', 'edits']
		},
		annotations: { title: 'Edit a published page', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
	},
	{
		name: 'read',
		title: 'Read a published file',
		description: 'Returns the content of a published text file (up to 1 MB), or the type and size of a binary one.',
		inputSchema: { type: 'object', properties: { key: keyProperty }, required: ['key'] },
		annotations: { title: 'Read a published file', readOnlyHint: true, openWorldHint: false }
	},
	{
		name: 'list',
		title: 'List published files',
		description: 'Lists published files with their links, newest first within each page of results.',
		inputSchema: {
			type: 'object',
			properties: {
				prefix: { type: 'string', description: 'Only keys starting with this, e.g. "reports/".' },
				cursor: { type: 'string', description: 'The cursor from a previous list call, to get the next page.' }
			}
		},
		annotations: { title: 'List published files', readOnlyHint: true, openWorldHint: false }
	},
	{
		name: 'set_secret',
		title: 'Set a backend secret',
		description:
			'Stores a secret, such as an API key or webhook URL, that every page backend on this address reads as env.NAME. Setting an existing name replaces its value. The value is encrypted and can never be read back here, only used by backends.',
		inputSchema: {
			type: 'object',
			properties: {
				name: { type: 'string', description: 'Capital letters, digits and underscores, e.g. WEBHOOK_URL.' },
				value: { type: 'string', description: 'The secret value, up to 8 KB.' }
			},
			required: ['name', 'value']
		},
		annotations: { title: 'Set a backend secret', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }
	},
	{
		name: 'list_secrets',
		title: 'List backend secrets',
		description: 'Lists the names of the secrets page backends can read, with when each was last set. Values are never shown.',
		inputSchema: { type: 'object', properties: {} },
		annotations: { title: 'List backend secrets', readOnlyHint: true, openWorldHint: false }
	},
	{
		name: 'delete_secret',
		title: 'Delete a backend secret',
		description: 'Deletes one secret. Backends that read it get undefined from then on.',
		inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
		annotations: { title: 'Delete a backend secret', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }
	},
	{
		name: 'delete',
		title: 'Delete a published file',
		description: 'Deletes one published file. Its link stops working right away. This cannot be undone.',
		inputSchema: { type: 'object', properties: { key: keyProperty }, required: ['key'] },
		annotations: { title: 'Delete a published file', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true }
	}
];

const TEXT_TYPE = /^(text\/|application\/(json|xml|javascript|ld\+json|x-ndjson)|image\/svg\+xml)/;

function withCharset(type: string) {
	return /^text\//.test(type) && !/charset=/i.test(type) ? `${type}; charset=utf-8` : type;
}

function cleanKey(raw: unknown) {
	const key = typeof raw === 'string' ? raw.trim().replace(/^\/+/, '') : '';
	const problem = keyProblem(key);
	if (problem) throw new ToolError(problem);
	return key;
}

function contentType(raw: unknown, fallback: string) {
	const type = typeof raw === 'string' && raw.trim() ? raw.trim() : fallback;
	if (!/^[\w.+-]+\/[\w.+-]+(\s*;.*)?$/.test(type) || type.length > 200) throw new ToolError(`${type} is not a valid MIME type.`);
	return withCharset(type);
}

function requireActive(account: Account) {
	if (account.status !== 'active') throw new ToolError(`Publishing to ${account.subdomain}.${rootDomain()} is turned off for this account.`);
}

const WRITES = new Set(['publish', 'upload_link', 'edit', 'delete', 'set_secret', 'delete_secret']);

function secretName(raw: unknown) {
	const name = typeof raw === 'string' ? raw.trim() : '';
	const problem = secretNameProblem(name);
	if (problem) throw new ToolError(problem);
	return name;
}

/**
 * Checks an HTML page's server block before it is saved, and says what the
 * block will do once it is live. Empty for pages without one.
 */
function backendNote(account: Account, type: string, content: string, link: string, bytes: number, owner: string | undefined) {
	if (!isHtml(type)) return '';
	let code: string | null;
	try {
		code = extractServerCode(content);
	} catch (error) {
		if (error instanceof BackendError) throw new ToolError(error.message);
		throw error;
	}
	if (!code) return '';
	if (bytes > MAX_BACKEND_PAGE_BYTES) throw new ToolError('Pages with a backend can be at most 1 MB.');
	if (!backendsAvailable()) {
		return `\nThe page has a <script type="${SERVER_SCRIPT_TYPE}"> block, but page backends are not switched on for this server yet, so requests other than GET get a 503 until they are.`;
	}
	if (owner !== account.clerk_user_id) {
		return `\nThe page's <script type="${SERVER_SCRIPT_TYPE}"> block was published before this account owned it, so it won't run until the page is published again with publish or upload_link.`;
	}
	return `\nIts backend answers every request to ${link} other than GET and HEAD.`;
}

function checkQuota(account: Account, previousSize: number, nextSize: number) {
	const problem = quotaProblem(account.bytes_used, previousSize, nextSize);
	if (problem) throw new ToolError(problem);
}

function text(value: string) {
	return { content: [{ type: 'text', text: value }] };
}

async function callTool(name: string, args: Json, account: Account, url: URL) {
	requireActive(account);
	if (WRITES.has(name) && !(await allowed('WRITE_LIMITER', account.clerk_user_id))) {
		throw new ToolError('Too many changes in the last minute. Wait a minute and try again.');
	}
	const origin = accountOrigin(account.subdomain, url);
	const objectKey = (key: string) => `${account.subdomain}/${key}`;
	const link = (key: string) => `${origin}/${encodeKey(key)}`;

	switch (name) {
		case 'publish': {
			const key = cleanKey(args.key);
			if (typeof args.content !== 'string') throw new ToolError('content must be a string.');
			const body = new TextEncoder().encode(args.content);
			const type = contentType(args.content_type, 'text/html; charset=utf-8');
			const existing = await env.FILES.head(objectKey(key));
			const exists = `A file already exists at ${key}. Pass replace: true to overwrite it, or pick another key.`;
			if (existing && args.replace !== true) throw new ToolError(exists);
			checkQuota(account, existing?.size ?? 0, body.byteLength);
			const note = backendNote(account, type, args.content, link(key), body.byteLength, account.clerk_user_id);
			const object = await env.FILES.put(objectKey(key), body, {
				httpMetadata: { contentType: type },
				customMetadata: ownerMetadata(account.clerk_user_id),
				...(args.replace === true ? {} : { onlyIf: { etagDoesNotMatch: '*' } })
			});
			if (!object) throw new ToolError(exists);
			await recordUsage(account.clerk_user_id, body.byteLength - (existing?.size ?? 0), existing ? 0 : 1);
			return text(`Published ${link(key)}${note}`);
		}

		case 'upload_link': {
			const key = cleanKey(args.key);
			const type = contentType(args.content_type, '');
			const id = randomSecret('pdu_');
			await insertUpload({
				hash: await sha256Hex(id),
				userId: account.clerk_user_id,
				key,
				contentType: type,
				replace: args.replace === true,
				expiresAt: Date.now() + UPLOAD_MS
			});
			const uploadUrl = `${appOrigin(url)}/api/v1/uploads/${id}`;
			return text(
				[
					`Upload the file with:`,
					`curl --fail-with-body -T <path-to-file> -H 'content-type: ${type}' '${uploadUrl}'`,
					``,
					`It will be live at ${link(key)}`,
					`The upload URL works once and expires in 15 minutes. Files can be up to ${formatQuota(MAX_FILE_BYTES)}, and each address gets ${formatQuota(STORAGE_QUOTA_BYTES)} in total.`
				].join('\n')
			);
		}

		case 'edit': {
			const key = cleanKey(args.key);
			const object = await env.FILES.get(objectKey(key));
			if (!object) throw new ToolError(`No file at ${key}.`);
			const type = object.httpMetadata?.contentType ?? 'application/octet-stream';
			if (!TEXT_TYPE.test(type)) throw new ToolError(`${key} is ${type}, not text, so it can't be edited. Upload a new version instead.`);
			let after: string;
			try {
				after = applyEdits(await object.text(), args.edits);
			} catch (error) {
				throw new ToolError(error instanceof Error ? error.message : String(error));
			}
			const afterBytes = new TextEncoder().encode(after);
			checkQuota(account, object.size, afterBytes.byteLength);
			const note = backendNote(account, type, after, link(key), afterBytes.byteLength, object.customMetadata?.owner);
			const written = await env.FILES.put(objectKey(key), afterBytes, {
				httpMetadata: object.httpMetadata,
				// An edit keeps the owner stamp. Only a full publish or upload claims a page's backend.
				customMetadata: object.customMetadata,
				onlyIf: { etagMatches: object.etag }
			});
			if (!written) throw new ToolError(`${key} changed while editing. Read it again and retry.`);
			await recordUsage(account.clerk_user_id, afterBytes.byteLength - object.size);
			return text(`Updated ${link(key)}${note}`);
		}

		case 'read': {
			const key = cleanKey(args.key);
			const head = await env.FILES.head(objectKey(key));
			if (!head) throw new ToolError(`No file at ${key}.`);
			const type = head.httpMetadata?.contentType ?? 'application/octet-stream';
			if (!TEXT_TYPE.test(type) || head.size > MAX_READ_BYTES) {
				return text(`${link(key)} is ${type}, ${head.size} bytes. Only text files up to 1 MB can be read here.`);
			}
			const object = await env.FILES.get(objectKey(key));
			return text(object ? await object.text() : '');
		}

		case 'list': {
			const prefix = typeof args.prefix === 'string' ? args.prefix.replace(/^\/+/, '') : '';
			const page = await env.FILES.list({
				prefix: objectKey(prefix),
				limit: 200,
				cursor: typeof args.cursor === 'string' && args.cursor ? args.cursor : undefined,
				include: ['httpMetadata']
			});
			const strip = `${account.subdomain}/`.length;
			const lines = page.objects
				.sort((a, b) => b.uploaded.getTime() - a.uploaded.getTime())
				.map((o) => `${link(o.key.slice(strip))}  ${o.httpMetadata?.contentType?.split(';')[0] ?? 'unknown'}  ${o.size} bytes  ${o.uploaded.toISOString()}`);
			const header = `${origin} has ${lines.length}${page.truncated ? '+' : ''} file${lines.length === 1 ? '' : 's'}${prefix ? ` under ${prefix}` : ''}.`;
			const more = page.truncated ? `\nMore files: call list again with cursor "${page.cursor}".` : '';
			return text([header, ...lines].join('\n') + more);
		}

		case 'delete': {
			const key = cleanKey(args.key);
			const existing = await env.FILES.head(objectKey(key));
			if (!existing) throw new ToolError(`No file at ${key}.`);
			await env.FILES.delete(objectKey(key));
			await recordUsage(account.clerk_user_id, -existing.size, -1);
			return text(`Deleted ${key}. ${link(key)} no longer works.`);
		}

		case 'set_secret': {
			const name = secretName(args.name);
			if (typeof args.value !== 'string' || !args.value) throw new ToolError('value must be a non-empty string.');
			const replaced = await setSecret(account.clerk_user_id, name, args.value);
			return text(`${replaced ? 'Replaced' : 'Set'} ${name}. Page backends on ${origin} read it as env.${name}.`);
		}

		case 'list_secrets': {
			const rows = await secretNames(account.clerk_user_id);
			if (rows.length === 0) return text(`${origin} has no secrets. Add one with set_secret.`);
			return text(rows.map((row) => `${row.name}  set ${new Date(row.updated_at).toISOString()}`).join('\n'));
		}

		case 'delete_secret': {
			const name = secretName(args.name);
			const deleted = await deleteSecret(account.clerk_user_id, name);
			return text(deleted ? `Deleted ${name}.` : `There is no secret named ${name}.`);
		}

		default:
			throw new RpcError(-32602, `Unknown tool: ${name}`);
	}
}

class RpcError extends Error {
	constructor(
		readonly code: number,
		message: string
	) {
		super(message);
	}
}

async function handleMessage(message: RpcMessage, account: Account, url: URL) {
	const params = message.params ?? {};
	switch (message.method) {
		case 'initialize': {
			const requested = String(params.protocolVersion ?? '');
			const origin = accountOrigin(account.subdomain, url);
			return {
				protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
				capabilities: { tools: { listChanged: false } },
				serverInfo: { name: 'pagedrop', title: 'Page Drop', version: '1.0.0', websiteUrl: appOrigin(url) },
				instructions: `Page Drop publishes files to ${origin}. Everything published there is public to anyone with the link, so never publish secrets or private data unless the user asks. Use short, extensionless keys such as "q3-report"; the key "index" is the home page. After publishing, give the user the link. An HTML page can carry its own backend in a <script type="${SERVER_SCRIPT_TYPE}"> block; the publish tool explains how.`
			};
		}
		case 'ping':
			return {};
		case 'tools/list':
			return { tools: TOOLS };
		case 'tools/call': {
			const name = String(params.name ?? '');
			if (!TOOLS.some((tool) => tool.name === name)) throw new RpcError(-32602, `Unknown tool: ${name}`);
			try {
				return await callTool(name, (params.arguments as Json) ?? {}, account, url);
			} catch (error) {
				if (error instanceof ToolError || error instanceof SecretError) return { ...text(error.message), isError: true };
				throw error;
			}
		}
		case 'resources/list':
			return { resources: [] };
		case 'prompts/list':
			return { prompts: [] };
		default:
			throw new RpcError(-32601, `Method not found: ${message.method}`);
	}
}

function reply(body: unknown, status = 200, extra: Record<string, string> = {}) {
	return new Response(body === null ? null : JSON.stringify(body), {
		status,
		headers: { ...(body === null ? {} : { 'content-type': 'application/json' }), 'cache-control': 'no-store', ...CORS_HEADERS, ...extra }
	});
}

function unauthorized(url: URL, description: string) {
	const metadata = `${appOrigin(url)}/.well-known/oauth-protected-resource`;
	return reply({ jsonrpc: '2.0', id: null, error: { code: -32001, message: description } }, 401, {
		'www-authenticate': `Bearer resource_metadata="${metadata}", error="invalid_token", error_description="${description}"`
	});
}

async function authenticate(request: Request) {
	const match = /^Bearer\s+(pda_[0-9a-f]{64})$/.exec((request.headers.get('authorization') ?? '').trim());
	if (!match) return null;
	return accountByAccessToken(await sha256Hex(match[1]));
}

export async function handleMcp(request: Request, url: URL) {
	if (request.method === 'OPTIONS') return reply(null, 204);
	if (request.method !== 'POST') return reply({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Use POST.' } }, 405, { allow: 'POST, OPTIONS' });

	const account = await authenticate(request);
	if (!account) return unauthorized(url, `Sign in to Page Drop to connect ${mcpUrl(url)}.`);
	if (!(await allowed('MCP_LIMITER', account.clerk_user_id))) {
		return reply({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Too many requests. Wait a minute and try again.' } }, 429, { 'retry-after': '60' });
	}
	if (!account.grant_last_used_at || Date.now() - account.grant_last_used_at > TOUCH_MS) waitUntil(touchGrant(account.grant_id));

	let payload: unknown;
	try {
		payload = await request.json();
	} catch {
		return reply({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
	}

	const messages = (Array.isArray(payload) ? payload : [payload]) as RpcMessage[];
	const responses = [];
	for (const message of messages) {
		if (!message || typeof message !== 'object' || typeof message.method !== 'string') {
			// Responses from the client, or junk: nothing to answer.
			continue;
		}
		if (message.id === undefined || message.id === null) continue; // notification
		try {
			responses.push({ jsonrpc: '2.0', id: message.id, result: await handleMessage(message, account, url) });
		} catch (error) {
			const code = error instanceof RpcError ? error.code : -32603;
			const text = error instanceof RpcError ? error.message : 'Internal error';
			if (!(error instanceof RpcError)) console.error('mcp', message.method, error);
			responses.push({ jsonrpc: '2.0', id: message.id, error: { code, message: text } });
		}
	}

	if (responses.length === 0) return reply(null, 202);
	return reply(Array.isArray(payload) ? responses : responses[0]);
}
