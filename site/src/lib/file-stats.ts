const DAY_MS = 86_400_000;

/** How many days the per-day average looks back over, at most. */
export const AVERAGE_WINDOW_DAYS = 30;

const utcDay = (time: number) => new Date(time).toISOString().slice(0, 10);

/** First day (UTC, inclusive) the dashboard needs counts from. */
export function statsStartDay(now: number) {
	return utcDay(now - (AVERAGE_WINDOW_DAYS - 1) * DAY_MS);
}

/**
 * New files per day, averaged over the last 30 days, or over the days since
 * sign-up for newer accounts, so a new account isn't diluted by days before it existed.
 */
export function fileStats(rows: { day: string; created: number }[], signedUpAt: number, now: number) {
	const sinceSignUp = Math.floor((Date.parse(utcDay(now)) - Date.parse(utcDay(signedUpAt))) / DAY_MS) + 1;
	const windowDays = Math.max(1, Math.min(AVERAGE_WINDOW_DAYS, sinceSignUp));
	const windowStart = utcDay(now - (windowDays - 1) * DAY_MS);
	const weekStart = utcDay(now - 6 * DAY_MS);
	let inWindow = 0;
	let lastWeek = 0;
	for (const row of rows) {
		if (row.day >= windowStart) inWindow += row.created;
		if (row.day >= weekStart) lastWeek += row.created;
	}
	return { perDay: inWindow / windowDays, windowDays, lastWeek };
}

/** "0", "0.3", "2.5", "12": one decimal under 10, whole numbers above. */
export function formatPerDay(value: number) {
	if (value === 0) return '0';
	if (value >= 10) return String(Math.round(value));
	return (Math.round(value * 10) / 10).toFixed(1).replace(/\.0$/, '');
}
