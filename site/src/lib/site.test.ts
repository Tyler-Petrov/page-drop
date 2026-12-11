import assert from 'node:assert/strict';
import test from 'node:test';
import { accountOrigin, classifyHost, fromApex, isAppPath, subdomainProblem, suggestSubdomain } from './site.ts';
import { keyFromPath, keyProblem } from './keys.ts';

test('classifies hosts against the apex domain', () => {
	assert.deepEqual(classifyHost('pagedrop.page', 'pagedrop.page'), { kind: 'app' });
	assert.deepEqual(classifyHost('PageDrop.Page.', 'pagedrop.page'), { kind: 'app' });
	assert.deepEqual(classifyHost('www.pagedrop.page', 'pagedrop.page'), { kind: 'www' });
	assert.deepEqual(classifyHost('tpetrov.pagedrop.page', 'pagedrop.page'), { kind: 'account', subdomain: 'tpetrov' });
	assert.deepEqual(classifyHost('signal-agent.pagedrop.page', 'pagedrop.page'), { kind: 'reserved', subdomain: 'signal-agent' });
	assert.deepEqual(classifyHost('clerk.pagedrop.page', 'pagedrop.page'), { kind: 'reserved', subdomain: 'clerk' });
	assert.deepEqual(classifyHost('a.b.pagedrop.page', 'pagedrop.page'), { kind: 'foreign' });
	assert.deepEqual(classifyHost('evilpagedrop.page', 'pagedrop.page'), { kind: 'foreign' });
	assert.deepEqual(classifyHost('pagedrop-page.example.workers.dev', 'pagedrop.page'), { kind: 'foreign' });
	assert.deepEqual(classifyHost('tester.localhost', 'localhost'), { kind: 'account', subdomain: 'tester' });
});

test('apex paths outside the app fall through to the legacy bucket', () => {
	for (const path of ['/', '/welcome', '/go', '/oauth/authorize', '/sign-out', '/sign-up/verify', '/sign-in', '/sign-in/sso-callback', '/dashboard', '/dashboard/__data.json', '/admin', '/api/v1/me', '/_app/immutable/x.js', '/robots.txt', '/__data.json']) {
		assert.equal(isAppPath(path), true, path);
	}
	for (const path of ['/pages/report', '/ads/clip.mp4', '/request', '/account-home', '/gone', '/welcomes', '/admin-notes', '/apix', '/dashboards', '/assets/a.png']) {
		assert.equal(isAppPath(path), false, path);
	}
});

test('subdomain names follow DNS label rules and skip reserved names', () => {
	assert.equal(subdomainProblem('tpetrov'), null);
	assert.equal(subdomainProblem('a-b-c'), null);
	for (const bad of ['ab', '-abc', 'abc-', 'ABC', 'a_b', 'a.b', 'xn--abc', 'x'.repeat(33)]) {
		assert.notEqual(subdomainProblem(bad), null, bad);
	}
	assert.match(subdomainProblem('admin') ?? '', /reserved/);
	assert.match(subdomainProblem('signal-agent') ?? '', /reserved/);
});

test('account origins keep the scheme and port of the request', () => {
	assert.equal(accountOrigin('tpetrov', new URL('https://pagedrop.page/dashboard'), 'pagedrop.page'), 'https://tpetrov.pagedrop.page');
	assert.equal(accountOrigin('tester', new URL('http://localhost:8799/x'), 'localhost'), 'http://tester.localhost:8799');
});

test('request paths map to object keys', () => {
	assert.equal(keyFromPath('/'), 'index');
	assert.equal(keyFromPath('/docs/'), 'docs/index');
	assert.equal(keyFromPath('/reports/q3'), 'reports/q3');
	assert.equal(keyFromPath('/a%20b'), 'a b');
	assert.equal(keyFromPath('/%E0%A4%A'), null);
	assert.equal(keyFromPath('/a//b'), null);
	assert.equal(keyFromPath('/_app/x'), null);
	assert.equal(keyFromPath('/_pagedrop/session'), null);
	assert.equal(keyProblem('_pagedrop'), 'Keys under _pagedrop/ are reserved.');
	assert.equal(keyProblem('my_pagedrop'), null);
	assert.equal(keyProblem('a/../b'), 'Keys cannot contain empty, . or .. path segments.');
	assert.equal(keyProblem('x'.repeat(1025)), 'Keys must be 1 to 1024 bytes.');
});

test('new accounts get a subdomain suggestion from their email', () => {
	assert.equal(suggestSubdomain('Tyler.Petrov+pd@gmail.com'), 'tyler-petrov');
	assert.equal(suggestSubdomain('jo@example.com'), '');
	assert.equal(suggestSubdomain('admin@example.com'), '');
	assert.equal(suggestSubdomain('__a__b__@example.com'), 'a-b');
	assert.equal(suggestSubdomain('x'.repeat(40) + '@example.com'), 'x'.repeat(32));
	assert.equal(suggestSubdomain(null), '');
});

test('only the apex and cross-site sign-in returns reach the Clerk proxy', () => {
	const apex = 'https://pagedrop.page';
	const from = (headers: Record<string, string>) => fromApex(new Headers(headers), apex);
	assert.equal(from({ origin: apex, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }), true);
	assert.equal(from({ 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'no-cors' }), true);
	assert.equal(from({ 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' }), true);
	assert.equal(from({}), true);
	// A published page on a subdomain, by fetch, form post, or link.
	assert.equal(from({ origin: 'https://hms.pagedrop.page', 'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'cors' }), false);
	assert.equal(from({ origin: 'https://hms.pagedrop.page', 'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'navigate' }), false);
	assert.equal(from({ 'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'navigate' }), false);
	assert.equal(from({ 'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'no-cors' }), false);
	assert.equal(from({ origin: 'https://evil.example', 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors' }), false);
});
