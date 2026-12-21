/**
 * Page backends. An HTML page can carry its own server code in one
 * <script type="pagedrop/server"> block. Browsers don't run scripts of an
 * unknown type, so the page is served unchanged and anyone can read the
 * backend in its source. Requests to the page other than GET and HEAD run
 * that block as a Worker module, whose default export handles fetch.
 */

export const SERVER_SCRIPT_TYPE = 'pagedrop/server';

// An HTML comment, or a script element whose attribute values in quotes may contain ">".
// Matching both in one left-to-right scan skips scripts inside comments, as browsers do,
// and keeps "<!--" inside a script's own text as part of that script.
const COMMENT_OR_SCRIPT = /<!--[\s\S]*?(?:-->|$)|<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/script\s*>/gi;
// One attribute at a time, so "type=" inside another attribute's quoted value is never read as the type.
const ATTRIBUTE = /([^\s"'=<>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function scriptType(attributes: string) {
	for (const [, name, double, single, bare] of attributes.matchAll(ATTRIBUTE)) {
		// Browsers use the first of repeated attributes.
		if (name.toLowerCase() === 'type') return (double ?? single ?? bare ?? '').trim().toLowerCase();
	}
	return '';
}

export class BackendError extends Error {}

/**
 * The code of the page's server block, or null when it has none. Throws when
 * there is more than one, because only one can be the page's backend.
 */
export function extractServerCode(html: string): string | null {
	const blocks: string[] = [];
	for (const [, attributes, body] of html.matchAll(COMMENT_OR_SCRIPT)) {
		if (attributes === undefined) continue; // a comment
		if (scriptType(attributes) === SERVER_SCRIPT_TYPE) blocks.push(body);
	}
	if (blocks.length > 1) {
		throw new BackendError(`A page can have only one <script type="${SERVER_SCRIPT_TYPE}"> block; this one has ${blocks.length}.`);
	}
	if (blocks.length === 0) return null;
	const code = blocks[0].trim();
	if (!code) throw new BackendError(`The <script type="${SERVER_SCRIPT_TYPE}"> block is empty.`);
	return code;
}

export function isHtml(contentType: string | undefined) {
	return /^text\/html\s*(;|$)/i.test(contentType ?? '');
}

/** The Worker reads the whole page to find its backend, so pages with one stay small. */
export const MAX_BACKEND_PAGE_BYTES = 1024 * 1024;

// Use the Workers HTML parser so an example in text, an attribute or a
// template cannot grant public write access. Also used to stamp the served client.
export function stateScript(onScript: (element: Element) => void) {
	let templates = 0;
	return new HTMLRewriter()
		.on('template', { element(el) {
			if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml') return;
			templates++;
			el.onEndTag(() => { templates--; });
		} })
		.on('script[src]', { element(el) {
			if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml') return;
			if (templates || el.hasAttribute('nomodule') || el.getAttribute('src')?.trim() !== '/_pagedrop/state.js') return;
			const type = el.getAttribute('type')?.trim().toLowerCase() ?? '';
			if (['', 'module', 'text/javascript', 'application/javascript'].includes(type)) onScript(el);
		} });
}

export async function stateDeclaration(html: string | ArrayBuffer): Promise<string | null> {
	let declaration: string | null = null;
	const parser = stateScript(el => { declaration ??= el.getAttribute('data-states') ?? ''; });
	await parser.transform(new Response(html)).arrayBuffer();
	return declaration;
}

/** A fresh ID on first opt-in prevents a later page at a reused URL from inheriting data. */
export function pageMetadata(owner: string, declaration: string | null, previous?: Record<string, string>): Record<string, string> {
	if (declaration === null) return { owner };
	const names = [...new Set(declaration.split(/\s+/).filter(Boolean))];
	if (names.length > 8 || names.some(name => !/^[a-zA-Z0-9_-]{1,64}$/.test(name))) {
		throw new BackendError('data-states accepts up to 8 space-separated names of 1 to 64 letters, digits, underscores or hyphens.');
	}
	const stateId = previous?.owner === owner ? previous.stateId : undefined;
	const result = { owner, stateId: stateId || crypto.randomUUID() };
	return names.length ? { ...result, stateNames: names.join(' ') } : result;
}

/** Secret names look like environment variables: WEBHOOK_URL, RESEND_API_KEY. */
export const MAX_SECRETS = 50;
export const MAX_SECRET_BYTES = 8 * 1024;

export function secretNameProblem(name: string): string | null {
	if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(name)) {
		return 'Secret names use capital letters, digits and underscores, start with a letter, and are at most 64 characters, e.g. WEBHOOK_URL.';
	}
	return null;
}

/**
 * Cookies on the request are dropped before a backend sees it: sign-in cookies
 * for pagedrop.page cover every subdomain. Set-Cookie headers that name a
 * Domain are dropped from the reply, so a backend can only set cookies for its
 * own host, and so is Clear-Site-Data, whose "cookies" directive would clear
 * them for all of pagedrop.page.
 */
export function hostOnlyCookies(headers: Headers) {
	const kept = headers.getSetCookie().filter((cookie) => !/;\s*domain\s*=/i.test(cookie));
	headers.delete('set-cookie');
	for (const cookie of kept) headers.append('set-cookie', cookie);
	headers.delete('clear-site-data');
}
