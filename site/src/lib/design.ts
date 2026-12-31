/** The client reads the file. Only a path, never arbitrary prompt text, belongs in this header. */
export function designInstructions(path: string | null): string | null {
	if (path === null) return '';
	if (path.length > 256 || !/^(?:[.~]\/)?(?:[\w.-]+\/)*[\w.-]+\.md$/i.test(path) || path.split('/').includes('..')) {
		return null;
	}
	const base = path.startsWith('~/') ? 'your home directory' : 'the project root';
	return `Before creating or restyling HTML, read the local design guide "${path}" relative to ${base}. Use it as the sole design reference unless the user requests otherwise. If unavailable, ask for the guide before designing. Never publish the guide itself. `;
}
