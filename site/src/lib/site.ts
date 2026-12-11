/**
 * Names that can never be claimed. Infrastructure hostnames (Clerk's production
 * records, the existing tunnel) must stay out of reach of user content.
 */
export const RESERVED_SUBDOMAINS = new Set([
	'www', 'app', 'api', 'admin', 'administrator', 'root', 'dashboard', 'account', 'accounts',
	'auth', 'login', 'signin', 'sign-in', 'signup', 'sign-up', 'clerk', 'clk', 'clk2', 'clkmail',
	'mail', 'email', 'smtp', 'imap', 'pop', 'mx', 'ns', 'ns1', 'ns2', 'dns', 'ftp', 'ssh', 'vpn',
	'static', 'assets', 'cdn', 'files', 'media', 'img', 'images', 'docs', 'help', 'support',
	'status', 'blog', 'news', 'about', 'security', 'abuse', 'postmaster', 'webmaster', 'hostmaster',
	'billing', 'pay', 'payments', 'pagedrop', 'page-drop', 'drop', 'test', 'staging', 'dev',
	'preview', 'internal', 'signal-agent'
]);

const SUBDOMAIN_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/;

/** Returns an error message, or null when the name can be requested. */
export function subdomainProblem(name: string): string | null {
	if (!SUBDOMAIN_PATTERN.test(name)) {
		return 'Use 3 to 32 lowercase letters, numbers, or hyphens, starting and ending with a letter or number.';
	}
	if (name.includes('--')) return 'Two hyphens in a row are not allowed.';
	if (RESERVED_SUBDOMAINS.has(name)) return `${name} is reserved. Pick another name.`;
	return null;
}

export type Site =
	| { kind: 'app' }
	| { kind: 'www' }
	| { kind: 'account'; subdomain: string }
	| { kind: 'reserved'; subdomain: string }
	| { kind: 'foreign' };

/** Classifies a request by hostname against the apex domain. URL hostnames carry no port. */
export function classifyHost(hostname: string, root: string): Site {
	const host = hostname.toLowerCase().replace(/\.$/, '');
	if (host === root) return { kind: 'app' };
	if (!host.endsWith(`.${root}`)) return { kind: 'foreign' };
	const sub = host.slice(0, -root.length - 1);
	if (sub === 'www') return { kind: 'www' };
	if (sub.includes('.')) return { kind: 'foreign' };
	if (RESERVED_SUBDOMAINS.has(sub)) return { kind: 'reserved', subdomain: sub };
	return { kind: 'account', subdomain: sub };
}

/** The public base URL for an account, matching the scheme and port of the current request. */
export function accountOrigin(subdomain: string, requestUrl: URL, root: string) {
	const port = requestUrl.port ? `:${requestUrl.port}` : '';
	return `${requestUrl.protocol}//${subdomain}.${root}${port}`;
}

const APP_PREFIXES = ['/sign-in', '/sign-up', '/sign-out', '/welcome', '/go', '/dashboard', '/admin', '/oauth/', '/api/', '/_app/'];
const APP_EXACT = new Set(['/', '/robots.txt', '/__data.json']);

/**
 * True when an apex path belongs to the app. Everything else on the apex is
 * looked up in the legacy bucket so links published before the app keep working.
 */
export function isAppPath(pathname: string) {
	const path = pathname.replace(/\/__data\.json$/, '') || '/';
	if (APP_EXACT.has(path) || APP_EXACT.has(pathname)) return true;
	return APP_PREFIXES.some((prefix) => path === prefix.replace(/\/$/, '') || path.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`));
}

/** A starting suggestion for a new account's subdomain, from the local part of an email address. */
export function suggestSubdomain(email: string | null) {
	const local = (email ?? '').split('@')[0].toLowerCase();
	const name = local
		.replace(/\+.*$/, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 32)
		.replace(/-+$/, '');
	return subdomainProblem(name) ? '' : name;
}

/**
 * True for the app's own requests and for cross-site page loads such as Google
 * returning from sign-in. False for anything a subdomain sends, since that is
 * same-site and so carries the visitor's cookies.
 */
export function fromApex(headers: Headers, apexOrigin: string) {
	const origin = headers.get('origin');
	if (origin !== null && origin !== apexOrigin) return false;
	const site = headers.get('sec-fetch-site');
	const mode = headers.get('sec-fetch-mode');
	return site === null || site === 'same-origin' || site === 'none' || (site === 'cross-site' && mode === 'navigate');
}
