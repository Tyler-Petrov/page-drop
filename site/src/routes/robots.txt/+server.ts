export const GET = () =>
	new Response('User-agent: *\nDisallow: /dashboard\nDisallow: /admin\nDisallow: /api/\n', {
		headers: { 'content-type': 'text/plain; charset=utf-8' }
	});
