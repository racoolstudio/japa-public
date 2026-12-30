import type { RequestHandler } from './$types';
import { PUBLIC_PAGES } from '#lib/seo.ts';

/** the pages a search engine should list. Player profiles are public but not dumped here. */
export const GET: RequestHandler = ({ url }) => {
	const origin = url.origin.replace(/\/+$/, '');
	const urls = PUBLIC_PAGES.map((p) => `  <url><loc>${origin}${p.path === '/' ? '/' : p.path}</loc></url>`).join('\n');
	const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
	return new Response(body, {
		headers: {
			'content-type': 'application/xml; charset=utf-8',
			'cache-control': 'public, max-age=3600'
		}
	});
};
