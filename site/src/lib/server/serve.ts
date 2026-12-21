import { stateScript } from '#lib/backend.ts';

/**
 * Serves one R2 object as an HTTP response, with conditional requests and byte
 * ranges so browsers can seek in video and revalidate with ETags.
 */
export async function serveObject(bucket: R2Bucket, objectKey: string, request: Request): Promise<Response | null> {
	if (request.method !== 'GET' && request.method !== 'HEAD') {
		return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
	}

	const hasRange = request.headers.has('range');
	const object = await bucket.get(objectKey, {
		onlyIf: request.headers,
		...(hasRange ? { range: request.headers } : {})
	});
	if (object === null) return null;

	const headers = new Headers();
	object.writeHttpMetadata(headers);
	headers.set('etag', object.httpEtag);
	headers.set('last-modified', object.uploaded.toUTCString());
	headers.set('accept-ranges', 'bytes');
	headers.set('x-content-type-options', 'nosniff');
	if (!headers.has('cache-control')) headers.set('cache-control', 'public, max-age=60');

	// A precondition failed: R2 returns the object's metadata without a body.
	if (!('body' in object)) {
		const ifNoneMatch = request.headers.get('if-none-match');
		const ifModifiedSince = request.headers.get('if-modified-since');
		const status = ifNoneMatch || ifModifiedSince ? 304 : 412;
		return new Response(null, { status, headers });
	}

	// Tie even a delayed first subscription to the page that supplied the HTML.
	// Its ID is public, and changes when a deleted URL is reused.
	const id = object.customMetadata?.stateId;
	if (id && !hasRange) {
		headers.set('cache-control', 'no-store');
		headers.delete('accept-ranges');
		headers.delete('etag');
		headers.delete('last-modified');
		if (request.method === 'HEAD') return new Response(null, { headers });
		return stateScript(el => el.setAttribute('data-pagedrop-id', id)).transform(new Response(object.body, { headers }));
	}

	const range = object.range as { offset?: number; length?: number; suffix?: number } | undefined;
	if (hasRange && range) {
		const size = object.size;
		const offset = range.suffix !== undefined ? size - range.suffix : (range.offset ?? 0);
		const length = range.suffix !== undefined ? range.suffix : (range.length ?? size - offset);
		headers.set('content-range', `bytes ${offset}-${offset + length - 1}/${size}`);
		headers.set('content-length', String(length));
		return new Response(request.method === 'HEAD' ? null : object.body, { status: 206, headers });
	}

	headers.set('content-length', String(object.size));
	return new Response(request.method === 'HEAD' ? null : object.body, { status: 200, headers });
}

const escape = (value: string) =>
	value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function notFoundPage(rawTitle: string, rawDetail: string) {
	const title = escape(rawTitle);
	const detail = escape(rawDetail);
	const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>:root{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#131217;color:#ece6dc;font:16px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace}main{padding:24px;max-width:36rem}h1{font-size:20px;margin:0 0 8px;color:#ffb454}p{margin:0;color:#948d9c}a{color:#ece6dc}</style></head>
<body><main><h1>${title}</h1><p>${detail}</p></main></body></html>`;
	return html;
}

/** The bare address of an account with no "index" file yet. Everyone sees the same page. */
export function placeholderPage(rawHost: string, apexUrl: string) {
	const host = escape(rawHost);
	const apex = escape(apexUrl);
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${host}</title>
<style>:root{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#131217;color:#ece6dc;font:16px/1.6 system-ui,sans-serif}main{padding:24px;max-width:34rem}h1{margin:0 0 12px;font:500 clamp(22px,6vw,32px)/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:-.02em;color:#ffb454;overflow-wrap:anywhere}p{margin:0 0 20px;color:#948d9c}a{color:#ece6dc}</style></head>
<body><main><h1>${host}</h1><p>This is a Page Drop address. Pages here are shared by direct link, so ask whoever sent you here for the full URL.</p><p><a href="${apex}">Page Drop</a> lets coding agents publish pages to the web.</p></main></body></html>`;
}
