import { asset } from '$app/paths';
import type { GameData } from '#lib/core/types.ts';

let cache: Promise<GameData> | undefined;

/** The game data's URL, with its content hash so a data refresh is never served from a cache. */
export function dataUrl(): string {
	return `${(asset as (file: string) => string)('data/game.json')}?v=${__GAME_DATA_VERSION__}`;
}

export function loadGameData(): Promise<GameData> {
	cache ??= fetch(dataUrl()).then((r) => {
		if (!r.ok) throw new Error(`HTTP ${r.status}`);
		return r.json() as Promise<GameData>;
	});
	return cache;
}

export function normalizeSearch(s: string): string {
	return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}
