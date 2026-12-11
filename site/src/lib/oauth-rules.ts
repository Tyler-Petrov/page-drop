const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const BLOCKED_SCHEMES = new Set(['javascript:', 'data:', 'file:', 'blob:', 'about:', 'vbscript:', 'ftp:', 'ws:', 'wss:']);

/**
 * Redirect URIs a client may register: https, http on a loopback address
 * (RFC 8252 native apps), or an app's own scheme such as cursor://.
 */
export function redirectUriProblem(uri: string): string | null {
	let parsed: URL;
	try {
		parsed = new URL(uri);
	} catch {
		return `${uri} is not a valid URL.`;
	}
	if (parsed.hash) return 'Redirect URIs cannot have a fragment.';
	if (BLOCKED_SCHEMES.has(parsed.protocol)) return `${parsed.protocol} redirect URIs are not allowed.`;
	if (parsed.protocol === 'http:' && !LOOPBACK.has(parsed.hostname)) return 'http redirect URIs must point at localhost.';
	return null;
}

/** Exact match, except that loopback redirects may use any port (RFC 8252 section 7.3). */
export function redirectUriMatches(registered: string, given: string) {
	if (registered === given) return true;
	try {
		const a = new URL(registered);
		const b = new URL(given);
		return (
			a.protocol === 'http:' &&
			b.protocol === 'http:' &&
			LOOPBACK.has(a.hostname) &&
			a.hostname === b.hostname &&
			a.pathname === b.pathname &&
			a.search === b.search
		);
	} catch {
		return false;
	}
}
