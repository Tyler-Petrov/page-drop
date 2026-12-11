export interface Edit {
	/** Exact text to find. */
	old: string;
	/** Replacement text. An empty string deletes the match. */
	new: string;
	/** Replace every match instead of requiring exactly one. */
	all?: boolean;
}

/**
 * Applies exact-text edits in order. Each edit must match exactly once (or at
 * least once with `all`), so a stale or ambiguous edit fails instead of
 * changing the wrong place. Throws with a message meant for the agent.
 */
export function applyEdits(source: string, edits: unknown): string {
	if (!Array.isArray(edits) || edits.length === 0) throw new Error('edits must be a non-empty array.');
	let output = source;
	edits.forEach((edit, index) => {
		const label = `Edit ${index + 1}`;
		if (!edit || typeof edit !== 'object') throw new Error(`${label} must be an object with old and new.`);
		const { old, new: value, all } = edit as Partial<Edit>;
		if (typeof old !== 'string' || old.length === 0) throw new Error(`${label} needs a non-empty "old" string.`);
		if (typeof value !== 'string') throw new Error(`${label} needs a "new" string.`);
		const matches = output.split(old).length - 1;
		if (matches === 0) throw new Error(`${label}: "old" was not found. Nothing was changed.`);
		if (!all && matches > 1) {
			throw new Error(`${label}: "old" matches ${matches} places. Add surrounding text so it matches once, or set all: true. Nothing was changed.`);
		}
		output = all ? output.split(old).join(value) : output.replace(old, () => value);
	});
	return output;
}
