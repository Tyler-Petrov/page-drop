import { MCP_URL } from '$app/env/private';
import { clientById, insertClient, insertCode, insertTokens, takeCode, takeRefreshToken, upsertGrant, type OAuthClient } from './db.ts';
import { pkceChallenge, randomSecret, sha256Hex } from './crypto.ts';
import { appOrigin } from './site.ts';
import { redirectUriProblem, redirectUriMatches } from '#lib/oauth-rules.ts';

export const SCOPE = 'pagedrop';
const CODE_MS = 10 * 60 * 1000;
const ACCESS_MS = 60 * 60 * 1000;
const REFRESH_MS = 60 * 24 * 60 * 60 * 1000;

export const CORS_HEADERS = {
	'access-control-allow-origin': '*',
	'access-control-allow-methods': 'GET, POST, OPTIONS',
	'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id, x-pagedrop-design',
	'access-control-expose-headers': 'www-authenticate, mcp-session-id'
};

export function mcpUrl(url: URL) {
	return MCP_URL || `${appOrigin(url)}/mcp`;
}

export function protectedResourceMetadata(url: URL) {
	return {
		resource: mcpUrl(url),
		authorization_servers: [appOrigin(url)],
		bearer_methods_supported: ['header'],
		scopes_supported: [SCOPE],
		resource_name: 'Page Drop'
	};
}

export function authorizationServerMetadata(url: URL) {
	const issuer = appOrigin(url);
	return {
		issuer,
		authorization_endpoint: `${issuer}/oauth/authorize`,
		token_endpoint: `${issuer}/oauth/token`,
		registration_endpoint: `${issuer}/oauth/register`,
		scopes_supported: [SCOPE],
		response_types_supported: ['code'],
		grant_types_supported: ['authorization_code', 'refresh_token'],
		code_challenge_methods_supported: ['S256'],
		token_endpoint_auth_methods_supported: ['none'],
		authorization_response_iss_parameter_supported: true
	};
}

export function oauthError(status: number, error: string, description: string) {
	return new Response(JSON.stringify({ error, error_description: description }), {
		status,
		headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS_HEADERS }
	});
}

function json(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS_HEADERS }
	});
}

/** RFC 7591 dynamic client registration. Every client is public and must use PKCE. */
export async function registerClient(request: Request) {
	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		return oauthError(400, 'invalid_client_metadata', 'Send the client metadata as JSON.');
	}
	const uris = body.redirect_uris;
	if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10 || !uris.every((uri) => typeof uri === 'string')) {
		return oauthError(400, 'invalid_redirect_uri', 'redirect_uris must be a list of 1 to 10 URLs.');
	}
	for (const uri of uris as string[]) {
		const problem = redirectUriProblem(uri);
		if (problem) return oauthError(400, 'invalid_redirect_uri', problem);
	}
	const name = typeof body.client_name === 'string' && body.client_name.trim() ? body.client_name.trim().slice(0, 100) : 'MCP client';
	const client: OAuthClient = { client_id: crypto.randomUUID(), client_name: name, redirect_uris: uris as string[] };
	await insertClient(client);
	return json(
		{
			...client,
			client_id_issued_at: Math.floor(Date.now() / 1000),
			grant_types: ['authorization_code', 'refresh_token'],
			response_types: ['code'],
			token_endpoint_auth_method: 'none',
			scope: SCOPE
		},
		201
	);
}

export interface AuthorizeRequest {
	client: OAuthClient;
	redirectUri: string;
	state: string | null;
	codeChallenge: string;
}

/**
 * Validates /oauth/authorize parameters. A bad client or redirect URI is shown
 * to the person; anything else goes back to the client as an OAuth error.
 */
export async function parseAuthorize(params: URLSearchParams, url: URL): Promise<
	| { ok: true; request: AuthorizeRequest }
	| { ok: false; show: string }
	| { ok: false; redirect: string }
> {
	const client = await clientById(params.get('client_id') ?? '');
	if (!client) return { ok: false, show: 'This app is not registered with Page Drop. Try connecting it again.' };
	const redirectUri = params.get('redirect_uri') ?? (client.redirect_uris.length === 1 ? client.redirect_uris[0] : '');
	if (!client.redirect_uris.some((registered) => redirectUriMatches(registered, redirectUri))) {
		return { ok: false, show: 'This app asked to send you somewhere it did not register. Nothing was shared.' };
	}
	const state = params.get('state');
	const fail = (error: string, description: string) => ({
		ok: false as const,
		redirect: withParams(redirectUri, { error, error_description: description, state, iss: appOrigin(url) })
	});
	if (params.get('response_type') !== 'code') return fail('unsupported_response_type', 'Only response_type=code is supported.');
	const codeChallenge = params.get('code_challenge') ?? '';
	if (params.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge)) {
		return fail('invalid_request', 'PKCE with code_challenge_method=S256 is required.');
	}
	const resource = params.get('resource');
	if (resource && resource.replace(/\/$/, '') !== mcpUrl(url)) return fail('invalid_target', `Unknown resource ${resource}.`);
	return { ok: true, request: { client, redirectUri, state, codeChallenge } };
}

export function withParams(base: string, params: Record<string, string | null>) {
	const target = new URL(base);
	for (const [name, value] of Object.entries(params)) if (value !== null) target.searchParams.set(name, value);
	return target.toString();
}

/** Records the approval and returns the client's redirect with a one-time code. */
export async function approve(request: AuthorizeRequest, userId: string, url: URL) {
	const grantId = await upsertGrant(userId, request.client.client_id);
	const code = randomSecret('pdc_');
	await insertCode({
		hash: await sha256Hex(code),
		grantId,
		redirectUri: request.redirectUri,
		challenge: request.codeChallenge,
		expiresAt: Date.now() + CODE_MS
	});
	return withParams(request.redirectUri, { code, state: request.state, iss: appOrigin(url) });
}

async function issueTokens(grantId: string) {
	const access = randomSecret('pda_');
	const refresh = randomSecret('pdr_');
	const now = Date.now();
	await insertTokens([
		{ hash: await sha256Hex(access), grantId, kind: 'access', expiresAt: now + ACCESS_MS },
		{ hash: await sha256Hex(refresh), grantId, kind: 'refresh', expiresAt: now + REFRESH_MS }
	]);
	return json({ access_token: access, token_type: 'Bearer', expires_in: ACCESS_MS / 1000, refresh_token: refresh, scope: SCOPE });
}

/** The token endpoint: authorization_code with PKCE, and rotating refresh tokens. */
export async function exchangeToken(request: Request) {
	let form: URLSearchParams;
	const type = request.headers.get('content-type') ?? '';
	try {
		form = type.includes('application/json')
			? new URLSearchParams((await request.json()) as Record<string, string>)
			: new URLSearchParams(await request.text());
	} catch {
		return oauthError(400, 'invalid_request', 'Send a form-encoded token request.');
	}
	const clientId = form.get('client_id') ?? '';

	if (form.get('grant_type') === 'authorization_code') {
		const code = await takeCode(await sha256Hex(form.get('code') ?? ''));
		if (!code || code.expires_at <= Date.now()) return oauthError(400, 'invalid_grant', 'The code is invalid, used, or expired.');
		if (code.client_id !== clientId) return oauthError(400, 'invalid_grant', 'The code was issued to a different client.');
		const redirectUri = form.get('redirect_uri');
		if (redirectUri !== null && redirectUri !== code.redirect_uri) return oauthError(400, 'invalid_grant', 'redirect_uri does not match.');
		if ((await pkceChallenge(form.get('code_verifier') ?? '')) !== code.code_challenge) {
			return oauthError(400, 'invalid_grant', 'code_verifier does not match the code challenge.');
		}
		return issueTokens(code.grant_id);
	}

	if (form.get('grant_type') === 'refresh_token') {
		const token = await takeRefreshToken(await sha256Hex(form.get('refresh_token') ?? ''));
		if (!token || token.expires_at <= Date.now()) return oauthError(400, 'invalid_grant', 'The refresh token is invalid or expired.');
		if (clientId && token.client_id !== clientId) return oauthError(400, 'invalid_grant', 'The refresh token belongs to a different client.');
		return issueTokens(token.grant_id);
	}

	return oauthError(400, 'unsupported_grant_type', 'Use authorization_code or refresh_token.');
}
