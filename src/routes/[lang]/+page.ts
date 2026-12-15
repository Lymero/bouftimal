import { error } from '@sveltejs/kit';
import { LANGS } from '#lib/i18n/index.ts';
import type { EntryGenerator, PageLoad } from './$types';

// One page per language (/fr, /en, /es, /pt), for search engines; the app reads the language from the path.
export const entries: EntryGenerator = () => LANGS.map((lang) => ({ lang }));

export const load: PageLoad = ({ params }) => {
	if (!(LANGS as string[]).includes(params.lang)) error(404);
};
