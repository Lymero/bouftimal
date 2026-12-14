import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dracoruneVariants } from './core/dracorune';
import { evaluateBuild } from './core/evaluate';
import { resolveItemStats } from './core/items';
import { resolveCombo } from './core/prepare';
import { defaultQuery } from './core/query';
import { exactScore, type SolvedBuild } from './core/solve';
import type { GameData, ItemVariant } from './core/types';
import { runeValue, withoutRune } from './runeValue';

const data: GameData = JSON.parse(readFileSync('static/data/game.json', 'utf8'));

describe('rune value', () => {
	const query = defaultQuery();
	const comete = data.spells.find((s) => s.name.fr === 'Comète')!;
	query.character.breedId = comete.breedId;
	query.combo = [{ spellId: comete.id, casts: 1 }];
	query.targets = [];
	const sets = new Map(data.sets.map((s) => [s.id, s]));
	const combo = resolveCombo(data, query);
	const ev = (vs: ItemVariant[]) => evaluateBuild(vs, sets, query.character, {}, query.targets, combo, query.range);
	const build = (vs: ItemVariant[]): SolvedBuild => ({
		variants: vs,
		allocation: {},
		evaluation: ev(vs),
		score: exactScore(query, ev(vs))
	});
	// a level 200 hat with a rune, turned into the spell's element
	const hat = data.items.find((i) => i.slot === 'hat' && i.level === 200 && dracoruneVariants(i, resolveItemStats(i, 'max')).length)!;
	const base: ItemVariant = { item: hat, key: String(hat.id), stats: resolveItemStats(hat, 'max') };

	it('takes a rune off and keeps the exo', () => {
		const rune = dracoruneVariants(hat, base.stats)[0];
		const withExo = { ...rune, exo: { stat: 'ap' as const, value: 1 }, stats: { ...rune.stats, ap: (rune.stats.ap ?? 0) + 1 } };
		const plain = withoutRune(withExo, query);
		expect(plain.rune).toBeUndefined();
		expect(plain.stats.ap).toBe((base.stats.ap ?? 0) + 1);
		expect(plain.stats).toEqual({ ...base.stats, ap: (base.stats.ap ?? 0) + 1 });
	});

	it('scores each rune as the loss without it', () => {
		const runes = dracoruneVariants(hat, base.stats);
		const best = runes.map((r) => build([r])).sort((a, b) => b.score - a.score)[0];
		const value = runeValue(data, query, best);
		expect(value.runes).toHaveLength(1);
		expect(value.runes[0].gain).toBeCloseTo(best.score - build([base]).score, 6);
		expect(value.stripped.score).toBeCloseTo(build([base]).score, 6);
		expect(value.stripped.valid).toBe(true);
	});
});
