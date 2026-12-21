import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

test('only a live client script opts in and receives the page ID', async (t) => {
	// Exercise the same native HTMLRewriter as production without a deployed Worker.
	const source = readFileSync(new URL('../src/lib/backend.ts', import.meta.url), 'utf8');
	const worker = new Miniflare(convertV4MiniflareOptions({
		compatibilityDate: '2026-11-25',
		modules: [
			{ type: 'ESModule', path: 'index.js', contents: `
			import { stateDeclaration, stateScript } from './backend.js';
			export default {
				async fetch(request) {
					const html = await request.text();
					const declaration = await stateDeclaration(html);
					const served = stateScript(el => el.setAttribute('data-pagedrop-id', 'generation')).transform(new Response(html));
					return Response.json([declaration, await served.text()]);
				}
			};` },
			{ type: 'ESModule', path: 'backend.js', contents: stripTypeScriptTypes(source) }
		]
	}));
	t.after(() => worker.dispose());
	const inspect = async body => (await worker.dispatchFetch('http://local/', { method: 'POST', body })).json();
	const tag = '<script src="/_pagedrop/state.js"></script>';
	const inert = [
		'<!-- ' + tag + ' -->',
		'<textarea>' + tag + '</textarea>',
		"<p title='" + tag + "'></p>",
		'<template>' + tag + '</template>',
		'<svg>' + tag + '</svg>',
		'<svg><template/></svg>',
		'<math>' + tag + '</math>',
		'<script>const example = \'<script src="/_pagedrop/state.js">\';</script>',
		'<script data-src="/_pagedrop/state.js"></script>',
		'<script type="application/json" src="/_pagedrop/state.js"></script>',
		'<script src="/other" src="/_pagedrop/state.js"></script>',
		'<script src="https://another.example/_pagedrop/state.js"></script>'
	].join('');
	assert.deepEqual(await inspect(inert), [null, inert]);
	assert.equal((await inspect(tag))[0], '');
	const [names, served] = await inspect(inert + "<SCRIPT data-states='game' SRC='/_pagedrop/state.js'></SCRIPT>");
	assert.equal(names, 'game');
	assert.ok(served.startsWith(inert));
	assert.match(served, /data-pagedrop-id="generation"/);
});
