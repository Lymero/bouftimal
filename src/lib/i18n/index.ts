/**
 * i18n entry point: French (default), English, Spanish and Portuguese.
 *
 * `t`, `statLabels`… read the current language on each access, so templates update when it
 * changes. Game text (items, sets, spells) comes from DofusDB in every language: `tr` picks it.
 */
import { createSubscriber } from 'svelte/reactivity';
import type { I18nText, Lang } from '#lib/core/types.ts';
import type { SolveMsg } from '#lib/core/solve.ts';
import type { Element, MainElement } from '#lib/core/stats.ts';
import { frDict, type Dict } from './fr';
import { enDict } from './en';
import { esDict } from './es';
import { ptDict } from './pt';

export const LANGS: Lang[] = ['fr', 'en', 'es', 'pt'];
const DICTS: Record<Lang, Dict> = { fr: frDict, en: enDict, es: esDict, pt: ptDict };
const NUMBER_LOCALE: Record<Lang, string> = { fr: 'fr-FR', en: 'en-US', es: 'es-ES', pt: 'pt-BR' };
const STORAGE_KEY = 'lang';

const isLang = (s: unknown): s is Lang => typeof s === 'string' && (LANGS as string[]).includes(s);

/** The language a page's path names (`/en`, `/bouftimal/es`…); none on the root page. */
function pathLang(): Lang | undefined {
	const l = /\/([a-z]{2})\/?$/.exec(location.pathname)?.[1];
	return isLang(l) ? l : undefined;
}

/** The path of a language's page, from the current one (keeps a sub-folder the site is served from). */
export function langPath(l: Lang): string {
	return `${location.pathname.replace(/\/(?:[a-z]{2})?\/?$/, '')}/${l}`;
}

/**
 * Search engine and link preview robots (Googlebot, Bingbot…). They run the app with an English
 * browser, so the root page would be indexed in English: they get French, the main community's
 * language, like the page's own tags. The other languages have their own pages (`/en`…).
 */
const CRAWLER = /bot\b|bot\/|crawl|spider|slurp|google-|bingpreview|facebookexternalhit|embedly|quora link preview/i;
export const isCrawler = () => typeof navigator !== 'undefined' && CRAWLER.test(navigator.userAgent);

/**
 * The path's language, then (people only) the saved choice, then the link's, then the browser's,
 * then French.
 */
function initialLang(): Lang {
	if (typeof window === 'undefined') return 'fr';
	const fromPath = pathLang();
	if (fromPath) return fromPath;
	if (isCrawler()) return 'fr';
	try {
		const saved = localStorage.getItem(STORAGE_KEY);
		if (isLang(saved)) return saved;
	} catch {
		/* storage blocked */
	}
	const fromLink = /[#&]l=([a-z]{2})/.exec(location.hash)?.[1];
	if (isLang(fromLink)) return fromLink;
	for (const l of navigator.languages ?? [navigator.language]) {
		const code = l?.slice(0, 2).toLowerCase();
		if (isLang(code)) return code;
	}
	return 'fr';
}

let current: Lang = initialLang();
let notify = () => {};
const track = createSubscriber((update) => {
	notify = update;
	return () => (notify = () => {});
});
/**
 * The page's language and description follow the language shown (the title does too, in the
 * page), so a search engine never reads an English page with a French description: it would then
 * write its own snippet from the page's labels.
 */
function syncDocument(l: Lang): void {
	document.documentElement.lang = l;
	document.querySelector('meta[name="description"]')?.setAttribute('content', DICTS[l].t.seoDescription);
}
if (typeof document !== 'undefined') syncDocument(current);

export function getLang(): Lang {
	track();
	return current;
}

export function setLang(l: Lang): void {
	if (l === current) return;
	current = l;
	try {
		localStorage.setItem(STORAGE_KEY, l);
	} catch {
		/* storage blocked */
	}
	syncDocument(l);
	notify();
}

/** A view of one part of the current dictionary that follows language changes. */
function live<K extends keyof Dict>(part: K): Dict[K] {
	const pick = () => (track(), DICTS[current][part]) as object;
	return new Proxy({} as Dict[K], {
		get: (_, k) => Reflect.get(pick(), k),
		has: (_, k) => Reflect.has(pick(), k),
		ownKeys: () => Reflect.ownKeys(pick()),
		getOwnPropertyDescriptor: (_, k) => {
			const d = Reflect.getOwnPropertyDescriptor(pick(), k);
			return d && { ...d, configurable: true };
		}
	});
}

export const t = live('t');
export const statLabels = live('statLabels');
export const slotLabels = live('slotLabels');
export const classLabels = live('classLabels');
export const runeLabels = live('runeLabels');
export const elementLabels = live('elementLabels');
export const groupLabels = live('groupLabels');

/** Localized game text (item, set, spell names), falling back to French. */
export function tr(text: I18nText | undefined): string {
	if (!text) return '';
	return text[getLang()] ?? text.fr;
}

/** A spell's name; a weapon hit with elemental forgemagie says its element ("Masse (Feu)"). */
export function spellTitle(s: { name: I18nText; fm?: Element }): string {
	return s.fm ? `${tr(s.name)} (${elementLabels[s.fm]})` : tr(s.name);
}

/** Element words as the game's own effect texts write them (DofusDB), per language. */
const HIT_ELEMENT: Record<Lang, Record<MainElement, string>> = {
	fr: { fire: 'Feu', water: 'Eau', earth: 'Terre', air: 'Air' },
	en: { fire: 'Fire', water: 'Water', earth: 'Earth', air: 'Air' },
	es: { fire: 'fuego', water: 'agua', earth: 'tierra', air: 'aire' },
	pt: { fire: 'fogo', water: 'água', earth: 'terra', air: 'ar' }
};
/**
 * A weapon effect text ("9 à 14 vol Neutre") after elemental forgemagie: its neutral damage or
 * steal in the element instead ("9 à 14 vol Feu"). Other texts are returned as they are.
 */
export function fmEffectText(text: string, fm: MainElement | undefined, lang: Lang = getLang()): string {
	if (!fm || !/^\d/.test(text)) return text;
	const el = HIT_ELEMENT[lang][fm];
	switch (lang) {
		case 'fr':
			return text.replace(/\b(dommages|vol) Neutre\b/, `$1 ${el}`);
		case 'en':
			return text.replace(/\bNeutral (damage|steal)\b/, `${el} $1`);
		case 'es':
			return text.replace(/\b(daños|robo) neutral(es)?(?![\p{L}])/u, `$1 de ${el}`);
		case 'pt':
			return text.replace(/\b(danos|roubo) neutros?(?![\p{L}])/u, `$1 de ${el}`);
	}
}

/** A number written the way the current language does (1 234 / 1,234 / 1.234). */
export function fmtDate(iso: string): string {
	return new Date(iso).toLocaleDateString(NUMBER_LOCALE[getLang()], { day: 'numeric', month: 'long', year: 'numeric' });
}

export function fmtNum(n: number, opts?: Intl.NumberFormatOptions): string {
	return n.toLocaleString(NUMBER_LOCALE[getLang()], opts);
}

/** A solver progress or failure message, in the current language. */
export function solveMsgText(m: SolveMsg): string {
	const v = t.solveMsgs[m.key] as string | ((...a: number[]) => string);
	return typeof v === 'function' ? v(...(m.args ?? [])) : v;
}
