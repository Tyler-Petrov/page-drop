import { error, redirect } from '@sveltejs/kit';
import { accountByUser } from '#lib/server/db.ts';
import { approve, parseAuthorize, withParams } from '#lib/server/oauth.ts';
import { accountOrigin, appOrigin } from '#lib/server/site.ts';
import type { Actions, PageServerLoad } from './$types';

const FIELDS = ['response_type', 'client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'resource', 'scope'];

/** Everyone who reaches this page is asked in their own words before an app gets access. */
const FRAME_HEADERS = { 'content-security-policy': "frame-ancestors 'none'", 'x-frame-options': 'DENY', 'cache-control': 'no-store' };

async function signedInAccount(locals: App.Locals, url: URL) {
	const here = `${url.pathname}${url.search}`;
	const { userId } = locals.auth();
	if (!userId) redirect(303, `/sign-in?next=${encodeURIComponent(here)}`);
	const account = await accountByUser(userId);
	if (!account) redirect(303, `/welcome?next=${encodeURIComponent(here)}`);
	return account;
}

export const load: PageServerLoad = async ({ locals, url, setHeaders }) => {
	setHeaders(FRAME_HEADERS);
	const parsed = await parseAuthorize(url.searchParams, url);
	if (!parsed.ok && 'show' in parsed) return { problem: parsed.show };
	if (!parsed.ok) redirect(303, parsed.redirect, { external: true });

	const account = await signedInAccount(locals, url);
	const { client, redirectUri } = parsed.request;
	const target = new URL(redirectUri);
	return {
		problem: null,
		clientName: client.client_name,
		returnsTo: target.protocol === 'http:' || target.protocol === 'https:' ? target.host : target.protocol.replace(/:$/, ''),
		address: accountOrigin(account.subdomain, url).replace(/^https?:\/\//, ''),
		status: account.status,
		fields: FIELDS.flatMap((name) => {
			const value = url.searchParams.get(name);
			return value === null ? [] : [{ name, value }];
		})
	};
};

async function decide(locals: App.Locals, request: Request, url: URL, allow: boolean) {
	const form = await request.formData();
	const params = new URLSearchParams();
	for (const name of FIELDS) {
		const value = form.get(name);
		if (typeof value === 'string') params.set(name, value);
	}
	const parsed = await parseAuthorize(params, url);
	if (!parsed.ok && 'show' in parsed) error(400, parsed.show);
	if (!parsed.ok) redirect(303, parsed.redirect, { external: true });

	const account = await signedInAccount(locals, new URL(`/oauth/authorize?${params}`, url));
	const target = allow
		? await approve(parsed.request, account.clerk_user_id, url)
		: withParams(parsed.request.redirectUri, {
				error: 'access_denied',
				error_description: 'The person declined.',
				state: parsed.request.state,
				iss: appOrigin(url)
			});
	redirect(303, target, { external: true });
}

export const actions: Actions = {
	allow: ({ locals, request, url }) => decide(locals, request, url, true),
	deny: ({ locals, request, url }) => decide(locals, request, url, false)
};
