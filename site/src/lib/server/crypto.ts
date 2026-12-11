export function hex(bytes: ArrayBuffer | Uint8Array) {
	return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 as hex. Codes, tickets, sessions, and tokens are stored only in this form. */
export async function sha256Hex(value: string) {
	return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}

/** 256 random bits as hex, with an optional recognizable prefix. */
export function randomSecret(prefix = '') {
	return prefix + hex(crypto.getRandomValues(new Uint8Array(32)));
}

/** PKCE S256: base64url(SHA-256(verifier)). */
export async function pkceChallenge(verifier: string) {
	const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
	let binary = '';
	for (const byte of digest) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
