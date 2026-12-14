import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBuilds, encodeBuilds } from './buildLink';
import { dracoruneVariants } from './core/dracorune';
import { resolveItemStats } from './core/items';
import { resolveCombo } from './core/prepare';
import { defaultQuery } from './core/query';
import type { SolvedBuild } from './core/solve';
import { evaluateVariants } from './core/swaps';
import type { GameData, ItemSet, ItemVariant } from './core/types';
import { toBase64Url } from './share';

const data: GameData = JSON.parse(readFileSync('static/data/game.json', 'utf8'));

describe('builds in the share link', () => {
	const query = defaultQuery();
	const comete = data.spells.find((s) => s.name.fr === 'Comète')!;
	query.character.breedId = comete.breedId;
	query.combo = [{ spellId: comete.id, casts: 2 }];
	const ctx = { data, query, sets: new Map<number, ItemSet>(data.sets.map((s) => [s.id, s])), combo: resolveCombo(data, query) };
	const plain = (slot: string) => {
		const item = data.items.find((i) => i.slot === slot && i.level === 200 && dracoruneVariants(i, resolveItemStats(i, 'max')).length)!;
		return { item, key: String(item.id), stats: resolveItemStats(item, 'max') } as ItemVariant;
	};
	const hat = dracoruneVariants(plain('hat').item, plain('hat').stats)[0];
	const cloak = plain('cape');
	const withExo: ItemVariant = {
		...cloak,
		key: `${cloak.key}+exo:ap:1`,
		exo: { stat: 'ap', value: 1 },
		stats: { ...cloak.stats, ap: (cloak.stats.ap ?? 0) + 1 }
	};
	const allocation = { intelligence: 300, vitality: 100 };
	const ev = evaluateVariants(ctx, [hat, withExo], allocation);
	const build: SolvedBuild = { variants: [hat, withExo], allocation: ev.evaluation.allocation, ...ev };

	it('round-trips items, Dracorunes, exos and points, scored the same', () => {
		const r = decodeBuilds(encodeBuilds([build]), data, query)!;
		expect(r.fromLink).toBe(true);
		const b = r.builds[0];
		expect(b.variants.map((v) => v.key)).toEqual([hat.key, withExo.key]);
		expect(b.variants[0].rune).toEqual(hat.rune);
		expect(b.variants[1].exo).toEqual({ stat: 'ap', value: 1 });
		expect(b.allocation).toEqual(build.allocation);
		expect(b.score).toBeCloseTo(build.score, 6);
	});

	it('skips builds that no longer match the data, and unreadable text', () => {
		expect(decodeBuilds('not base64!', data, query)).toBeNull();
		expect(decodeBuilds(toBase64Url(JSON.stringify([{ i: [['99999999']], a: {} }])), data, query)).toBeNull();
		const bad = toBase64Url(
			JSON.stringify([
				{ i: [[`${cloak.key}:nope:fire:air`]], a: {} },
				JSON.parse(atob(encodeBuilds([build]).replace(/-/g, '+').replace(/_/g, '/')))[0]
			])
		);
		expect(decodeBuilds(bad, data, query)!.builds).toHaveLength(1);
	});
});
