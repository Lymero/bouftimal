/**
 * Draws the site's pictures from the mark (`static/favicon.svg`): the app icons of the web
 * manifest and the link preview cards (Open Graph, 1200×630, one per language). Run it after the
 * mark or the subtitle changes: `npx tsx scripts/site-images.ts`.
 */
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
import { frDict } from '../src/lib/i18n/fr.ts';
import { enDict } from '../src/lib/i18n/en.ts';
import { esDict } from '../src/lib/i18n/es.ts';
import { ptDict } from '../src/lib/i18n/pt.ts';

const BG = '#131312';
const mark = `data:image/svg+xml;base64,${readFileSync('static/favicon.svg').toString('base64')}`;
const font = (f: string) => `data:font/woff2;base64,${readFileSync(`node_modules/@fontsource-variable/${f}`).toString('base64')}`;
const fonts = `
	@font-face { font-family: Outfit; font-weight: 100 900; src: url(${font('outfit/files/outfit-latin-wght-normal.woff2')}); }
	@font-face { font-family: Nunito; font-weight: 200 1000; src: url(${font('nunito/files/nunito-latin-wght-normal.woff2')}); }
	@font-face { font-family: Nunito; font-weight: 200 1000; src: url(${font('nunito/files/nunito-latin-ext-wght-normal.woff2')}); unicode-range: U+0100-024F; }`;

const card = (subtitle: string) => `<!doctype html><html><head><style>${fonts}
	body { margin: 0; width: 1200px; height: 630px; background: ${BG}; color: #ecebe7; display: flex; align-items: center; gap: 56px; padding: 0 90px; box-sizing: border-box; font-family: Nunito; }
	img { width: 300px; height: 300px; flex: none; }
	h1 { font: 600 124px/1 Outfit; margin: 0 0 22px; letter-spacing: 0.01em; }
	h1 span { color: #9a9890; font-weight: 500; }
	p { font-size: 40px; font-weight: 600; line-height: 1.25; color: #c4c2bb; margin: 0 0 34px; }
	small { font: 500 30px Outfit; color: #c9b98f; letter-spacing: 0.02em; }
</style></head><body><img src="${mark}"><div><h1>Bouft<span>imal</span></h1><p>${subtitle}</p><small>bouftimal.org</small></div></body></html>`;

const icon = (size: number) => `<!doctype html><html><head><style>
	body { margin: 0; width: ${size}px; height: ${size}px; background: ${BG}; display: grid; place-items: center; }
	img { width: 88%; height: 88%; }
</style></head><body><img src="${mark}"></body></html>`;

// CHROMIUM_PATH: a Chromium other than the one Playwright installed.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const page = await browser.newPage({ deviceScaleFactor: 1 });
async function shot(html: string, width: number, height: number, path: string) {
	await page.setViewportSize({ width, height });
	await page.setContent(html, { waitUntil: 'load' });
	await page.evaluate(() => document.fonts.ready);
	await page.screenshot({ path });
	console.log(path);
}
for (const size of [192, 512]) await shot(icon(size), size, size, `static/icon-${size}.png`);
mkdirSync('static/og', { recursive: true });
const dicts = { fr: frDict, en: enDict, es: esDict, pt: ptDict };
for (const [lang, d] of Object.entries(dicts)) await shot(card(d.t.appSubtitle), 1200, 630, `static/og/${lang}.png`);
await browser.close();
