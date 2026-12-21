export const MAX_STATE_BYTES = 16 * 1024;
export const MAX_OPERATION_BYTES = MAX_STATE_BYTES + 1024;
export type Values = Record<string, unknown>;

export class StateError extends Error {}

function validNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

// Limit nesting before encoding or storing untrusted input. Values also need to
// survive structured cloning in the Worker and in each connected browser.
function validate(value: unknown, depth = 0) {
	if (depth > 32) throw new StateError('State values can be nested up to 32 levels.');
	if (typeof value === 'number' && !Number.isFinite(value)) throw new StateError('Numbers must be finite.');
	if (value && typeof value === 'object') {
		for (const child of Object.values(value)) validate(child, depth + 1);
	}
}

/** Each operation changes one top-level field. Never merge client-supplied objects into prototypes. */
export function applyOperation(values: Values, operation: unknown): Values {
	if (!operation || typeof operation !== 'object') throw new StateError('Expected a state operation.');
	const { op, key, value, initial = 0 } = operation as Values;
	if (typeof key !== 'string' || !key || key.length > 128 || ['__proto__', 'constructor', 'prototype'].includes(key)) {
		throw new StateError('Invalid state key.');
	}
	const next = { ...values };
	if (op === 'set' && value !== undefined) {
		validate(value);
		next[key] = value;
	} else if (op === 'remove') {
		delete next[key];
	} else if (op === 'increment') {
		const current = Object.hasOwn(values, key) ? values[key] : initial;
		if (!validNumber(current) || !validNumber(value) || !validNumber(current + value)) {
			throw new StateError('Increment requires finite numbers.');
		}
		next[key] = current + value;
	} else {
		throw new StateError('Invalid state operation.');
	}
	const encoded = JSON.stringify(next);
	if (new TextEncoder().encode(encoded).length > MAX_STATE_BYTES) throw new StateError('Shared state is limited to 16 KiB per page.');
	return next;
}
