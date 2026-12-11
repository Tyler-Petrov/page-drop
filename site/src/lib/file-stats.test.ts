import assert from 'node:assert/strict';
import test from 'node:test';
import { fileStats, formatPerDay, statsStartDay } from './file-stats.ts';

const at = (iso: string) => Date.parse(iso);

test('averages new files over the last 30 days for older accounts', () => {
	const now = at('2026-11-25T15:00:00Z');
	const rows = [
		{ day: '2026-10-26', created: 9 }, // day 31 back, outside the window
		{ day: '2026-10-27', created: 6 },
		{ day: '2026-11-19', created: 3 }, // day 7 back, inside the week
		{ day: '2026-11-25', created: 6 }
	];
	assert.equal(statsStartDay(now), '2026-10-27');
	assert.deepEqual(fileStats(rows, at('2026-01-01T00:00:00Z'), now), { perDay: 0.5, windowDays: 30, lastWeek: 9 });
});

test('averages over the days since sign-up for new accounts', () => {
	const now = at('2026-11-25T01:00:00Z');
	assert.deepEqual(fileStats([{ day: '2026-11-25', created: 4 }], at('2026-11-25T00:30:00Z'), now), { perDay: 4, windowDays: 1, lastWeek: 4 });
	assert.deepEqual(fileStats([{ day: '2026-11-24', created: 3 }], at('2026-11-23T23:00:00Z'), now), { perDay: 1, windowDays: 3, lastWeek: 3 });
	assert.deepEqual(fileStats([], at('2026-11-20T00:00:00Z'), now), { perDay: 0, windowDays: 6, lastWeek: 0 });
});

test('formats the per-day average', () => {
	assert.equal(formatPerDay(0), '0');
	assert.equal(formatPerDay(0.04), '0');
	assert.equal(formatPerDay(1 / 3), '0.3');
	assert.equal(formatPerDay(2), '2');
	assert.equal(formatPerDay(2.46), '2.5');
	assert.equal(formatPerDay(12.6), '13');
});
