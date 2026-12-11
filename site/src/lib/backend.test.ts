import assert from 'node:assert/strict';
import test from 'node:test';
import { extractServerCode, hostOnlyCookies, isHtml, secretNameProblem } from './backend.ts';

const handler = 'export default { fetch() { return new Response("ok"); } };';

test('finds the one pagedrop/server block in any quoting or case', () => {
	assert.equal(extractServerCode(`<p>hi</p><script type="pagedrop/server">\n${handler}\n</script>`), handler);
	assert.equal(extractServerCode(`<SCRIPT TYPE='PageDrop/Server'>${handler}</SCRIPT>`), handler);
	assert.equal(extractServerCode(`<script data-x="1" type=pagedrop/server>${handler}</script >`), handler);
	assert.equal(extractServerCode(`<script data-note="a > b" type="pagedrop/server">${handler}</script>`), handler);
});

test('script blocks inside HTML comments are not backends', () => {
	const block = `<script type="pagedrop/server">${handler}</script>`;
	assert.equal(extractServerCode(`<!-- example: ${block} -->`), null);
	assert.equal(extractServerCode(`<!-- old: ${block} -->${block}`), handler);
	// Comment markers inside the backend's own code are part of the code.
	const code = 'export default { fetch() { return new Response("<!-- note --> and <!-- open"); } };';
	assert.equal(extractServerCode(`<script type="pagedrop/server">${code}</script>`), code);
});

test('pages without a server block have no backend', () => {
	assert.equal(extractServerCode('<h1>Plain page</h1>'), null);
	assert.equal(extractServerCode(`<script>${handler}</script><script type="module">x()</script>`), null);
	// The type has to be the attribute, not text that contains it.
	assert.equal(extractServerCode(`<script data-type="pagedrop/server">${handler}</script>`), null);
	assert.equal(extractServerCode(`<script src="pagedrop/server"></script>`), null);
	assert.equal(extractServerCode(`<script data-note="x type=pagedrop/server" type="module">x()</script>`), null);
	assert.equal(extractServerCode(`<script type="module" type="pagedrop/server">x()</script>`), null);
});

test('two server blocks or an empty one are errors', () => {
	const block = `<script type="pagedrop/server">${handler}</script>`;
	assert.throws(() => extractServerCode(block + block), /only one .* this one has 2/);
	assert.throws(() => extractServerCode('<script type="pagedrop/server">  </script>'), /empty/);
});

test('only HTML pages have backends', () => {
	assert.equal(isHtml('text/html; charset=utf-8'), true);
	assert.equal(isHtml('TEXT/HTML'), true);
	assert.equal(isHtml('text/plain'), false);
	assert.equal(isHtml('text/html-template'), false);
	assert.equal(isHtml(undefined), false);
});

test('secret names look like environment variables', () => {
	for (const ok of ['WEBHOOK_URL', 'A', 'RESEND_API_KEY_2']) assert.equal(secretNameProblem(ok), null, ok);
	for (const bad of ['', 'webhook', '1KEY', 'MY-KEY', 'A'.repeat(65), 'KEY ']) assert.notEqual(secretNameProblem(bad), null, bad);
});

test('replies can set cookies only for their own host', () => {
	const headers = new Headers();
	headers.append('set-cookie', 'a=1; Path=/; HttpOnly');
	headers.append('set-cookie', '__session=x; Domain=.pagedrop.page; Path=/');
	headers.append('set-cookie', 'b=2;domain=pagedrop.page');
	headers.set('clear-site-data', '"cookies"');
	hostOnlyCookies(headers);
	assert.deepEqual(headers.getSetCookie(), ['a=1; Path=/; HttpOnly']);
	assert.equal(headers.has('clear-site-data'), false);
});
