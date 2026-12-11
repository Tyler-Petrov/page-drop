/** Storage per account. R2 storage is the cost that grows without bound, so it is capped. */
export const STORAGE_QUOTA_BYTES = 1024 * 1024 * 1024;
/** Largest single file. Workers accept request bodies up to 100 MB on the Free and Pro plans. */
export const MAX_FILE_BYTES = 100 * 1024 * 1024;

export function formatQuota(bytes: number) {
	return bytes >= 1024 ** 3 ? `${+(bytes / 1024 ** 3).toFixed(2)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
}

/**
 * Checks that replacing `previousSize` bytes with `nextSize` fits the account's
 * quota. Returns an error message, or null when it fits.
 */
export function quotaProblem(bytesUsed: number, previousSize: number, nextSize: number) {
	if (nextSize > MAX_FILE_BYTES) return `Files can be up to ${formatQuota(MAX_FILE_BYTES)}.`;
	const left = Math.max(0, STORAGE_QUOTA_BYTES - bytesUsed + previousSize);
	if (nextSize > left) {
		return `This file is ${size(nextSize)}, but only ${size(left)} of the ${formatQuota(STORAGE_QUOTA_BYTES)} each address gets is left. Delete some files first.`;
	}
	return null;
}

function size(bytes: number) {
	if (bytes < 1024) return `${bytes} bytes`;
	if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}
