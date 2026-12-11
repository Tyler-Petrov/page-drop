/**
 * The one thing a person copies to connect their agent. Agents know how their
 * own app adds MCP servers, so this only gives the URL and what to expect.
 */
export function setupPrompt(mcpUrl: string) {
	return `Add the Page Drop MCP server for me, named "pagedrop", at ${mcpUrl} (Streamable HTTP). Start the OAuth sign-in and give me the link.`;
}
