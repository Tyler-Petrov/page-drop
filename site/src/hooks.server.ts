import type { Handle } from '@sveltejs/kit/hooks';
import { env } from 'cloudflare:workers';
import { withClerkHandler } from 'svelte-clerk/server';
import { activeAccountBySubdomain } from '#lib/server/db.ts';
import { notFoundPage, placeholderPage, serveObject } from '#lib/server/serve.ts';
import { runBackend } from '#lib/server/backend.ts';
import { handleState } from '#lib/server/shared-state.ts';
import { classifyHost, isAppPath, rootDomain } from '#lib/server/site.ts';
import { keyFromPath } from '#lib/keys.ts';
import { handleMcp } from '#lib/server/mcp.ts';
import { authorizationServerMetadata, CORS_HEADERS, exchangeToken, oauthError, protectedResourceMetadata, registerClient } from '#lib/server/oauth.ts';
import { handleUpload, UPLOAD_PATH } from '#lib/server/uploads.ts';
import { allowed, clientIp } from '#lib/server/limits.ts';
import { isClerkProxyPath, proxyClerk } from '#lib/server/clerk-proxy.ts';

const FORM_TYPES = new Set(['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain', 'application/x-sveltekit-formdata']);
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * SvelteKit's own CSRF check is turned off (csrf.trustedOrigins: ['*'] in
 * vite.config.ts) because it runs before this hook and would block OAuth token
 * requests from MCP clients. This is the same rule, applied to everything except
 * the MCP, OAuth, and upload endpoints.
 */
function crossSiteForm(request: Request, url: URL) {
	if (!MUTATING.has(request.method)) return false;
	const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
	if (type && !FORM_TYPES.has(type)) return false;
	return request.headers.get('origin') !== url.origin;
}

function html(body: string, status: number) {
	return new Response(body, {
		status,
		headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
	});
}

function apexUrl(url: URL, path: string) {
	return `${url.protocol}//${rootDomain()}${url.port ? `:${url.port}` : ''}${path}`;
}

/**
 * An account subdomain serves only published files, the same to everyone, and
 * runs the backends those files carry. The dashboard lives on the apex, so
 * nothing here is signed in or personalized.
 */
async function serveAccountFile(subdomain: string, request: Request, url: URL) {
	const host = `${subdomain}.${rootDomain()}`;
	const account = await activeAccountBySubdomain(subdomain);
	if (!account) return html(notFoundPage('Nothing here', `${host} is not an active Page Drop address.`), 404);
	if (url.pathname === '/_pagedrop/state') return handleState(account, request, url);

	const key = keyFromPath(url.pathname);
	// GET and HEAD serve the file. Anything else goes to the page's own backend, if it has one.
	const reading = request.method === 'GET' || request.method === 'HEAD';
	const response = !key ? null : reading ? await serveObject(env.FILES, `${subdomain}/${key}`, request) : await runBackend(account, key, request);
	if (response) return response;
	// Until something is published as "index", the bare address says what it is instead of a 404.
	if (url.pathname === '/') return html(placeholderPage(host, apexUrl(url, '/')), 200);
	return html(notFoundPage('Not found', `No file at ${url.pathname} on ${host}.`), 404);
}

function withoutCookies(headers: Headers) {
	const copy = new Headers(headers);
	copy.delete('cookie');
	return copy;
}

function metadata(body: unknown) {
	return new Response(JSON.stringify(body), {
		headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300', ...CORS_HEADERS }
	});
}

/**
 * Endpoints for MCP clients: the server itself, OAuth discovery, client
 * registration, tokens, and upload links. They authenticate with bearer
 * tokens or PKCE, never cookies, so they skip Clerk and the CSRF check.
 */
async function serviceEndpoint(request: Request, url: URL): Promise<Response | null> {
	const path = url.pathname;
	if (path === '/mcp' || path === '/mcp/') return handleMcp(request, url);
	if (path === '/.well-known/oauth-protected-resource' || path === '/.well-known/oauth-protected-resource/mcp') {
		return metadata(protectedResourceMetadata(url));
	}
	if (path === '/.well-known/oauth-authorization-server' || path === '/.well-known/oauth-authorization-server/mcp') {
		return metadata(authorizationServerMetadata(url));
	}
	if (path === '/oauth/register' || path === '/oauth/token') {
		if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
		if (request.method !== 'POST') return oauthError(405, 'invalid_request', 'Use POST.');
		if (!(await allowed('AUTH_LIMITER', `${path}:${clientIp(request)}`))) {
			return oauthError(429, 'slow_down', 'Too many requests. Wait a minute and try again.');
		}
		return path === '/oauth/register' ? registerClient(request) : exchangeToken(request);
	}
	const upload = UPLOAD_PATH.exec(path);
	if (upload) return handleUpload(request, url, upload[1]);
	return null;
}

async function serveLegacyFile(request: Request, url: URL) {
	const key = keyFromPath(url.pathname);
	const response = key ? await serveObject(env.LEGACY, key, request) : null;
	return response ?? html(notFoundPage('Not found', `No file at ${url.pathname}.`), 404);
}

export const handle: Handle = async ({ event, resolve }) => {
	const { url, request } = event;
	const site = classifyHost(url.hostname);

	switch (site.kind) {
		case 'account':
			return serveAccountFile(site.subdomain, request, url);
		case 'www':
			return Response.redirect(apexUrl(url, `${url.pathname}${url.search}`), 301);
		case 'reserved':
			// Infrastructure hostnames that a wildcard route may still catch: pass through to their origin.
			// Clerk's cookie covers every subdomain, so it is dropped on the way.
			return fetch(new Request(request, { headers: withoutCookies(request.headers) }));
		case 'foreign':
			// workers.dev, preview URLs and anything unexpected get the app without legacy files.
			break;
		case 'app': {
			if (isClerkProxyPath(url.pathname)) return proxyClerk(request, url);
			const service = await serviceEndpoint(request, url);
			if (service) return service;
			if (!isAppPath(url.pathname)) return serveLegacyFile(request, url);
			break;
		}
	}

	if (crossSiteForm(request, url)) {
		return new Response(`Cross-site ${request.method} form submissions are forbidden`, { status: 403 });
	}

	// Clerk runs only on the apex. Session tokens minted for any other origin,
	// such as by JavaScript on someone's subdomain, are rejected.
	return withClerkHandler({
		authorizedParties: [url.origin],
		signInUrl: '/sign-in',
		signUpUrl: '/sign-up'
	})({ event, resolve });
};
