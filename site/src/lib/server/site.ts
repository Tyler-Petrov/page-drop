import { ROOT_DOMAIN } from '$app/env/public';
import * as site from '#lib/site.ts';

export { isAppPath, subdomainProblem, type Site } from '#lib/site.ts';

/** The apex domain from ROOT_DOMAIN, e.g. pagedrop.page, or localhost in development. */
export function rootDomain() {
	return ROOT_DOMAIN;
}

export function classifyHost(hostname: string) {
	return site.classifyHost(hostname, ROOT_DOMAIN);
}

export function accountOrigin(subdomain: string, requestUrl: URL) {
	return site.accountOrigin(subdomain, requestUrl, ROOT_DOMAIN);
}

/** The apex origin with the request's scheme and port, e.g. https://pagedrop.page. */
export function appOrigin(requestUrl: URL) {
	return `${requestUrl.protocol}//${ROOT_DOMAIN}${requestUrl.port ? `:${requestUrl.port}` : ''}`;
}
