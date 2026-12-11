/**
 * Object key rules shared by the MCP tools and the dashboard: 1 to 1024 bytes, no leading slash, no backslashes or control
 * characters, and no empty, "." or ".." segments. Keys under _app/ and
 * _pagedrop/ are taken by the site's own assets and sign-in routes.
 */
export function keyProblem(key: string): string | null {
	if (!key || new TextEncoder().encode(key).length > 1024) return 'Keys must be 1 to 1024 bytes.';
	if (key.startsWith('/') || key.includes('\\') || /[\u0000-\u001f\u007f]/.test(key)) {
		return 'Keys cannot start with / or contain backslashes or control characters.';
	}
	if (key.split('/').some((part) => !part || part === '.' || part === '..')) {
		return 'Keys cannot contain empty, . or .. path segments.';
	}
	for (const reserved of ['_app', '_pagedrop']) {
		if (key === reserved || key.startsWith(`${reserved}/`)) return `Keys under ${reserved}/ are reserved.`;
	}
	return null;
}

/** Maps a request path on an account subdomain to an object key. "/" and "dir/" map to index keys. */
export function keyFromPath(pathname: string): string | null {
	let path: string;
	try {
		path = decodeURIComponent(pathname);
	} catch {
		return null;
	}
	path = path.replace(/^\/+/, '');
	if (path === '' || path.endsWith('/')) path += 'index';
	return keyProblem(path) ? null : path;
}

export function encodeKey(key: string) {
	return key.split('/').map(encodeURIComponent).join('/');
}
