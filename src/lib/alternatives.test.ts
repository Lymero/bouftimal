import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { slotAlternatives } from './alternatives';
import { evaluateBuild } from './core/evaluate';
import { resolveItemStats } from './core/items';
import { resolveCombo } from './core/prepare';
import { defaultQuery } from './core/query';
import { exactScore, type SolvedBuild } from './core/solve';
import type { GameData, ItemVariant } from './core/types';

const data: GameData = JSON.parse(readFileSync('static/data/game.json', 'utf8'));

describe('slot alternatives', () => {
	it('lists the best other items for a slot, with exact score changes', () => {
		const query = defaultQuery();
		const comete = data.spells.find((s) => s.name.fr === 'Comète')!;
		query.character.breedId = comete.breedId;
		query.combo = [{ spellId: comete.id, casts: 1 }];
		query.targets = [];
		const pick = (slot: string) => data.items.find((i) => i.slot === slot && i.level === 200)!;
		const variants: ItemVariant[] = ['hat', 'cape', 'amulet', 'belt', 'boots'].map((slot) => {
			const item = pick(slot);
			return { item, key: String(item.id), stats: resolveItemStats(item, query.rollMode) };
		});
		const sets = new Map(data.sets.map((s) => [s.id, s]));
		const combo = resolveCombo(data, query);
		const ev = (vs: ItemVariant[]) => evaluateBuild(vs, sets, query.character, {}, query.targets, combo, query.range);
		const build: SolvedBuild = { variants, allocation: {}, evaluation: ev(variants), score: exactScore(query, ev(variants)) };

		const alts = slotAlternatives(data, query, build, variants[0]);
		expect(alts).toHaveLength(5);
		expect(alts.every((a) => a.item.slot === 'hat' && a.item.id !== variants[0].item.id)).toBe(true);
		for (let i = 1; i < alts.length; i++) expect(alts[i - 1].deltaScore).toBeGreaterThanOrEqual(alts[i].deltaScore);
		const a = alts[0];
		const swapped = [{ item: a.item, key: String(a.item.id), stats: resolveItemStats(a.item, query.rollMode) }, ...variants.slice(1)];
		expect(a.deltaScore).toBeCloseTo(exactScore(query, ev(swapped)) - build.score, 6);
	});
});
