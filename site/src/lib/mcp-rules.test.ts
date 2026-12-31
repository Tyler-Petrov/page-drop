import assert from 'node:assert/strict';
import test from 'node:test';
import { designInstructions } from './design.ts';
import { applyEdits } from './edits.ts';
import { redirectUriMatches, redirectUriProblem } from './oauth-rules.ts';

test('edits apply in order and require exactly one match', () => {
	assert.equal(applyEdits('<h1>Q3</h1><p>draft</p>', [{ old: 'Q3', new: 'Q4' }, { old: 'draft', new: '' }]), '<h1>Q4</h1><p></p>');
	assert.equal(applyEdits('a-a-a', [{ old: 'a', new: 'b', all: true }]), 'b-b-b');
	assert.equal(applyEdits('cost $1', [{ old: '$1', new: '$$2' }]), 'cost $$2');
	assert.throws(() => applyEdits('a-a', [{ old: 'a', new: 'b' }]), /matches 2 places/);
	assert.throws(() => applyEdits('abc', [{ old: 'x', new: 'y' }]), /not found/);
	assert.throws(() => applyEdits('abc', []), /non-empty/);
	assert.throws(() => applyEdits('abc', [{ old: '', new: 'y' }]), /non-empty "old"/);
});

test('clients may register https, loopback http, and app-scheme redirects', () => {
	for (const ok of ['https://claude.ai/api/mcp/auth_callback', 'http://localhost:33418/callback', 'http://127.0.0.1:9000/cb', 'cursor://anysphere.cursor-mcp/oauth/callback']) {
		assert.equal(redirectUriProblem(ok), null, ok);
	}
	for (const bad of ['http://evil.example/cb', 'javascript:alert(1)', 'data:text/html,x', 'https://x.example/cb#frag', 'not a url']) {
		assert.notEqual(redirectUriProblem(bad), null, bad);
	}
});

test('loopback redirects match on any port, everything else exactly', () => {
	assert.equal(redirectUriMatches('http://localhost:1111/callback', 'http://localhost:2222/callback'), true);
	assert.equal(redirectUriMatches('http://localhost:1111/callback', 'http://127.0.0.1:1111/callback'), false);
	assert.equal(redirectUriMatches('http://localhost:1111/callback', 'http://localhost:1111/other'), false);
	assert.equal(redirectUriMatches('https://app.example/cb', 'https://app.example/cb'), true);
	assert.equal(redirectUriMatches('https://app.example/cb', 'https://app.example:444/cb'), false);
});

test('storage quota counts the file being replaced', async () => {
	const { quotaProblem, STORAGE_QUOTA_BYTES, MAX_FILE_BYTES } = await import('./quota.ts');
	assert.equal(quotaProblem(0, 0, 1000), null);
	assert.equal(quotaProblem(STORAGE_QUOTA_BYTES - 10, 0, 10), null);
	assert.match(quotaProblem(STORAGE_QUOTA_BYTES - 10, 0, 11) ?? '', /of the 1 GB/);
	assert.equal(quotaProblem(STORAGE_QUOTA_BYTES, 500, 400), null);
	assert.match(quotaProblem(0, 0, MAX_FILE_BYTES + 1) ?? '', /up to 100 MB/);
});

test('the setup prompt is short and names the server', async () => {
	const { setupPrompt } = await import('./setup-prompt.ts');
	const prompt = setupPrompt('https://pagedrop.page/mcp');
	for (const part of ['https://pagedrop.page/mcp', '"pagedrop"', 'OAuth sign-in', 'give me the link']) {
		assert.ok(prompt.includes(part), part);
	}
	assert.ok(prompt.split(/(?<=\.)\s/).length <= 2, 'two sentences at most');
});

test('a connection can point the agent at one local Markdown guide', () => {
	assert.equal(designInstructions(null), '');
	assert.match(designInstructions('./DESIGN.md')!, /"\.\/DESIGN\.md" relative to the project root/);
	assert.match(designInstructions('~/.config/pagedrop/DESIGN.md')!, /home directory/);
	assert.ok(designInstructions('docs/brand-v2.md'));
	for (const invalid of ['', '../DESIGN.md', 'docs/../../secret.md', '/etc/passwd', 'https://example.com/x.md', 'a.md, b.md', 'read this.md', 'x'.repeat(256) + '.md']) {
		assert.equal(designInstructions(invalid), null, invalid);
	}
});
