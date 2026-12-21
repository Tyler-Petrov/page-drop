import assert from 'node:assert/strict';
import test from 'node:test';
import { pageMetadata } from './backend.ts';
import { applyOperation, MAX_STATE_BYTES, StateError } from './state.ts';

test('edits keep the page ID while different pages, owners and opt-ins have fresh IDs', () => {
	const original = pageMetadata('a', '');
	assert.ok(original.stateId);
	assert.deepEqual(pageMetadata('a', '', original), original);
	assert.notEqual(pageMetadata('a', '').stateId, original.stateId);
	assert.notEqual(pageMetadata('b', '', original).stateId, original.stateId);
	const disabled = pageMetadata('a', null, original);
	assert.deepEqual(disabled, { owner: 'a' });
	assert.notEqual(pageMetadata('a', '', disabled).stateId, original.stateId);
});

test('field operations preserve unrelated data and increment the latest value', () => {
	const initial = { items: [1, 'ok', false] };
	const increment = { op: 'increment', key: 'votes', initial: 3, value: 2 };
	const first = applyOperation(initial, increment);
	const second = applyOperation(first, increment);
	assert.deepEqual(first, { ...initial, votes: 5 });
	assert.deepEqual(second, { ...initial, votes: 7 });
	const set = applyOperation(second, { op: 'set', key: 'items', value: null });
	assert.deepEqual(applyOperation(set, { op: 'remove', key: 'votes' }), { items: null });
	assert.deepEqual(applyOperation({ votes: 0 }, increment), { votes: 2 });
});

test('reject malformed operations, unsafe keys, invalid numeric state and excessive nesting', () => {
	const invalid = [
		null, {}, { op: 'clear', key: 'votes' }, { op: 'set', key: 'v' },
		...['', '__proto__', 'constructor', 'prototype', 'x'.repeat(129)].map(key => ({ op: 'set', key, value: 1 })),
		{ op: 'increment', key: 'title', value: 1 },
		{ op: 'increment', key: 'n', value: '2' },
		{ op: 'increment', key: 'n', value: Number.MAX_VALUE },
		{ op: 'set', key: 'v', value: [Infinity] },
		{ op: 'set', key: 'v', value: JSON.parse('['.repeat(40) + '0' + ']'.repeat(40)) }
	];
	for (const operation of invalid) {
		assert.throws(() => applyOperation({ title: 'hi', n: Number.MAX_VALUE }, operation), StateError);
	}
});

test('the byte budget applies to the whole serialized document, including UTF-8', () => {
	const key = 'x';
	const value = 'a'.repeat(MAX_STATE_BYTES - 8);
	const full = applyOperation({}, { op: 'set', key, value });
	assert.throws(() => applyOperation(full, { op: 'set', key: 'y', value: 1 }), /16 KiB/);
	assert.throws(() => applyOperation({}, { op: 'set', key, value: '🌊'.repeat(4096) }), /16 KiB/);
});

test('the publisher declares bounded, case-sensitive names independently of page state', () => {
	const shared = 'game score-2 game';
	const page = pageMetadata('a', '');
	assert.deepEqual(pageMetadata('a', shared, page), { ...page, stateNames: 'game score-2' });
	assert.deepEqual(pageMetadata('a', '', pageMetadata('a', shared, page)), page);
	for (const bad of ['a b c d e f g h i', 'a/'.repeat(2), 'a'.repeat(65)]) {
		assert.throws(() => pageMetadata('a', bad), /data-states/);
	}
});
