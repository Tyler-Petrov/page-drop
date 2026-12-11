import { CLERK_SECRET_KEY } from '$app/env/private';
import { PUBLIC_CLERK_PROXY_URL, PUBLIC_CLERK_PUBLISHABLE_KEY } from '$app/env/public';
import { clerkFrontendApiProxy } from '@clerk/backend/proxy';
import { fromApex } from '#lib/site.ts';

export const CLERK_PROXY_PATH = '/__clerk';

/**
 * Clerk's Frontend API answers credentialed requests from every subdomain of its
 * own domain, which would let JavaScript on any published page act as a signed-in
 * visitor. So in production, browsers reach Clerk only through pagedrop.page/__clerk
 * (PUBLIC_CLERK_PROXY_URL), and this refuses anything a subdomain could send.
 * Development uses Clerk's own domain directly, which pages can't reach.
 */
export function isClerkProxyPath(pathname: string) {
	return Boolean(PUBLIC_CLERK_PROXY_URL) && (pathname === CLERK_PROXY_PATH || pathname.startsWith(`${CLERK_PROXY_PATH}/`));
}

export function proxyClerk(request: Request, url: URL) {
	if (!fromApex(request.headers, url.origin)) return new Response('Clerk only answers pagedrop.page itself', { status: 403 });
	return clerkFrontendApiProxy(request, {
		proxyPath: CLERK_PROXY_PATH,
		publishableKey: PUBLIC_CLERK_PUBLISHABLE_KEY,
		secretKey: CLERK_SECRET_KEY,
		fapiUrl: 'https://frontend-api.clerk.dev'
	});
}
