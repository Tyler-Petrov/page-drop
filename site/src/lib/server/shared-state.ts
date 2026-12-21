import { env, waitUntil } from 'cloudflare:workers';
import { isHtml } from '#lib/backend.ts';
import { keyFromPath } from '#lib/keys.ts';
import { MAX_OPERATION_BYTES } from '#lib/state.ts';
import type { ServingAccount } from './db.ts';
import { allowed, clientIp } from './limits.ts';

function room(account: ServingAccount, id: string, name: string | null) {
	const scope = name === null ? ['page', id] : ['named', name];
	return env.PAGE_STATE.getByName(JSON.stringify([account.clerk_user_id, account.requested_at, account.subdomain, ...scope]));
}

function names(meta?: Record<string, string>) {
	return meta?.stateNames?.split(' ') ?? [];
}

/** Check the publisher's declaration for both MCP reads and public browser operations. */
async function resolveState(account: ServingAccount, key: string, name: string | null) {
	const file = await env.FILES.head(account.subdomain + '/' + key);
	const meta = file?.customMetadata;
	if (!meta?.stateId || meta.owner !== account.clerk_user_id || !isHtml(file?.httpMetadata?.contentType)) return null;
	const declared = names(meta);
	if (name !== null && !declared.includes(name)) return null;
	return { id: meta.stateId, stub: room(account, meta.stateId, name), declared };
}

export async function readState(account: ServingAccount, key: string, name: string | null) {
	const state = await resolveState(account, key, name);
	if (!state) return null;
	const response = await state.stub.fetch('https://state/' + state.id);
	if (!response.ok) throw new Error('Shared state read failed.');
	const snapshot = await response.json<{ version: number; values: Record<string, unknown> }>();
	return { key, name, namedStates: state.declared, version: snapshot.version, values: snapshot.values };
}

/**
 * An upload can spend a long time reading the request body after the initial
 * HEAD. Byte-identical replacements share an ETag, so recheck the R2 version
 * before carrying forward an existing state ID. The PUT still checks the ETag.
 */
export async function statePageChanged(previous: R2Object | null) {
	if (!previous?.customMetadata?.stateId) return false;
	return (await env.FILES.head(previous.key))?.version !== previous.version;
}

/** Removing a page clears its own document and disconnects its subscribers from named documents. */
export function retireState(account: ServingAccount, previous?: Record<string, string>, next?: Record<string, string>) {
	const id = previous?.stateId;
	if (!id || previous.owner !== account.clerk_user_id) return;
	const removed: (string | null)[] = names(previous).filter(name => !names(next).includes(name));
	if (id !== next?.stateId) removed.push(null);
	for (const name of removed) {
		waitUntil(room(account, id, name).fetch('https://state/' + id, {
			method: 'DELETE',
			headers: name === null ? {} : { 'x-named-state': '1' }
		}).then((response) => {
			if (!response.ok) console.error('Failed to retire page state', response.status);
		}));
	}
}

export async function handleState(account: ServingAccount, request: Request, url: URL) {
	const connect = request.method === 'GET' && request.headers.get('upgrade')?.toLowerCase() === 'websocket';
	if (!connect && request.method !== 'POST') return new Response('Use WebSocket or POST.', { status: 405 });
	if (request.headers.get('origin') !== url.origin) return new Response('Wrong origin.', { status: 403 });
	const path = url.searchParams.get('path');
	const key = path?.startsWith('/') && keyFromPath(path);
	if (!key) return new Response('Invalid page.', { status: 400 });
	if (!(await allowed('STATE_LIMITER', account.subdomain + ':' + clientIp(request)))) {
		return new Response('Too many shared state requests.', { status: 429, headers: { 'retry-after': '60' } });
	}
	const state = await resolveState(account, key, url.searchParams.get('name'));
	if (!state) return new Response('Shared state is not enabled on this page.', { status: 404 });
	const { stub, id } = state;
	const target = 'https://state/' + id;
	const expected = connect ? url.searchParams.get('id') : request.headers.get('x-pagedrop-state');
	if (expected !== id) return new Response('Page changed. Reload to reconnect.', { status: 409 });
	if (connect) return stub.fetch(target, { headers: { upgrade: 'websocket' } });
	const length = Number(request.headers.get('content-length') ?? NaN);
	if (!Number.isInteger(length) || length < 1 || length > MAX_OPERATION_BYTES) {
		return new Response('Send a state operation of at most 17 KiB.', { status: 413 });
	}
	return stub.fetch(target, { method: 'POST', body: request.body });
}
