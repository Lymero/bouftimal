import type { Handle } from '@sveltejs/kit/hooks';
import { asset, resolve as path } from '$app/paths';
import { SEO_LANGS, seoBody, seoHead } from '#lib/seo.ts';

/** Runs when the pages are prerendered: fills in the search engine and link preview tags of `app.html`. */
export const handle: Handle = ({ event, resolve }) => {
	const p = event.params as { lang?: string };
	const lang = SEO_LANGS.find((l) => l === p.lang);
	return resolve(event, {
		transformPageChunk: ({ html }) =>
			html
				.replace('%seo.lang%', lang ?? 'fr')
				.replace('%seo.head%', seoHead(lang, asset('manifest.webmanifest')))
				.replace(
					'%seo.body%',
					seoBody(lang, (l) => path('/[lang]', { lang: l }))
				)
	});
};
