/**
 * What search engines and link previews (Discord, social networks) read: the page's <head> tags
 * and a short text shown until the app starts. The app renders in the browser only (no SSR), so
 * this is put into each prerendered page by `src/hooks.server.ts`.
 *
 * Pages: `/` picks the language (saved choice, link, browser) and is the x-default; `/fr`, `/en`,
 * `/es` and `/pt` always show their own language.
 */
import type { Lang } from '#lib/core/types.ts';
import { frDict } from './i18n/fr';
import { enDict } from './i18n/en';
import { esDict } from './i18n/es';
import { ptDict } from './i18n/pt';

export const SITE_URL = 'https://bouftimal.org';
export const SEO_LANGS: Lang[] = ['fr', 'en', 'es', 'pt'];
const TEXT = { fr: frDict.t, en: enDict.t, es: esDict.t, pt: ptDict.t };
const OG_LOCALE: Record<Lang, string> = { fr: 'fr_FR', en: 'en_US', es: 'es_ES', pt: 'pt_BR' };

/** The page's absolute URL: the site's root, or a language's page. */
export const pageUrl = (lang?: Lang) => (lang ? `${SITE_URL}/${lang}` : `${SITE_URL}/`);

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** `<head>` tags for a page; `lang` is undefined for the root page, which is French until the app starts. */
export function seoHead(lang: Lang | undefined, manifest: string): string {
	const l = lang ?? 'fr';
	const t = TEXT[l];
	const url = pageUrl(lang);
	const image = `${SITE_URL}/og/${l}.png`;
	const jsonLd = {
		'@context': 'https://schema.org',
		'@graph': [
			{ '@type': 'WebSite', '@id': `${SITE_URL}/#website`, name: 'Bouftimal', url: `${SITE_URL}/` },
			{
				'@type': 'WebApplication',
				name: 'Bouftimal',
				url,
				description: t.seoDescription,
				inLanguage: lang ?? SEO_LANGS,
				applicationCategory: 'GameApplication',
				operatingSystem: 'Any',
				browserRequirements: 'Requires JavaScript and WebAssembly',
				isAccessibleForFree: true,
				offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
				image,
				about: { '@type': 'VideoGame', name: 'Dofus' },
				isPartOf: { '@id': `${SITE_URL}/#website` }
			}
		]
	};
	return [
		`<title>${esc(t.seoTitle)}</title>`,
		`<meta name="description" content="${esc(t.seoDescription)}" />`,
		`<link rel="canonical" href="${url}" />`,
		...SEO_LANGS.map((x) => `<link rel="alternate" hreflang="${x}" href="${pageUrl(x)}" />`),
		`<link rel="alternate" hreflang="x-default" href="${pageUrl()}" />`,
		`<link rel="manifest" href="${manifest}" />`,
		`<meta name="theme-color" content="#131312" />`,
		// Bing Webmaster Tools site verification (keep it: removing it loses the verification)
		`<meta name="msvalidate.01" content="AFB9C0C6977C1457F6A0B78034E9D4AE" />`,
		`<meta property="og:type" content="website" />`,
		`<meta property="og:site_name" content="Bouftimal" />`,
		`<meta property="og:title" content="${esc(t.seoTitle)}" />`,
		`<meta property="og:description" content="${esc(t.seoDescription)}" />`,
		`<meta property="og:url" content="${url}" />`,
		`<meta property="og:image" content="${image}" />`,
		`<meta property="og:image:width" content="1200" />`,
		`<meta property="og:image:height" content="630" />`,
		`<meta property="og:image:alt" content="${esc(`Bouftimal · ${t.appSubtitle}`)}" />`,
		`<meta property="og:locale" content="${OG_LOCALE[l]}" />`,
		...SEO_LANGS.filter((x) => x !== l).map((x) => `<meta property="og:locale:alternate" content="${OG_LOCALE[x]}" />`),
		`<meta name="twitter:card" content="summary_large_image" />`,
		// JSON-LD is data, not a script: the Content-Security-Policy does not apply to it.
		`<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`
	].join('\n\t\t');
}

/**
 * The text shown until the app starts (removed by the layout once it does): what the site does,
 * for crawlers that don't run scripts, and links to the other languages. It only fades in when
 * the app is slow to start, so a normal visit doesn't flash it.
 */
export function seoBody(lang: Lang | undefined, href: (l: Lang) => string): string {
	const l = lang ?? 'fr';
	const t = TEXT[l];
	const links = SEO_LANGS.map(
		(x) => `<a href="${href(x)}" hreflang="${x}" lang="${x}"${x === lang ? ' aria-current="page"' : ''}>${x.toUpperCase()}</a>`
	).join(' · ');
	return `<div id="seo-intro">
			<style>
				#seo-intro { max-width: 640px; margin: 12vh auto 0; padding: 0 24px; font: 500 15px/1.5 system-ui, sans-serif; color: #9a9890; animation: seo-in 0.3s 0.8s both; }
				#seo-intro h1 { color: #ecebe7; font-size: 1.6rem; margin: 0 0 4px; }
				#seo-intro a { color: inherit; }
				@keyframes seo-in { from { opacity: 0; } }
			</style>
			<h1>Bouftimal</h1>
			<p>${esc(t.appSubtitle)}</p>
			<p>${esc(t.seoIntro)}</p>
			<ul>${t.seoPoints.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
			<p>${links}</p>
		</div>`;
}
