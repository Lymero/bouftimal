import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildsFromLink, decodeBuilds, encodeBuilds, linkedBuilds } from './buildLink';
import { decodeLink, encodeLink } from './linkCodec';
import { dracoruneVariants } from './core/dracorune';
import { resolveItemStats } from './core/items';
import { plainVariant } from './core/passives';
import { withPct } from './core/pctOver';
import { resolveCombo } from './core/prepare';
import { defaultQuery } from './core/query';
import type { SolvedBuild } from './core/solve';
import { evaluateVariants } from './core/swaps';
import { transVariants } from './core/trans';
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

	it('round-trips through a compact link, scored the same', () => {
		const link = decodeLink(encodeLink(query, linkedBuilds([build])))!;
		const r = buildsFromLink(link.builds, data, link.query)!;
		expect(r.builds[0].variants.map((v) => v.key).sort()).toEqual([hat.key, withExo.key].sort());
		expect(r.builds[0].allocation).toEqual(build.allocation);
		expect(r.builds[0].score).toBeCloseTo(build.score, 6);
	});

	it('round-trips overs and passives, scored the same; refuses an impossible over', () => {
		const q = { ...query, pctPerItem: 3, maxPassives: true };
		const vulbis = plainVariant(
			data.items.find((i) => i.id === 6980)!,
			q
		);
		const variants = [withPct(hat, { spellDmgPct: 2, rangedDmgPct: 1 }), withPct(cloak, { rangedDmgPct: 3 }), vulbis];
		const belt = withPct(plain('belt'), { fireResPct: 3, airResPct: 2 });
		variants.push(belt);
		const b = { variants, allocation, ...evaluateVariants({ ...ctx, query: q }, variants, allocation) };
		const link = decodeLink(encodeLink(q, linkedBuilds([b])))!;
		const r = buildsFromLink(link.builds, data, link.query)!.builds[0];
		const byKey = (vs: ItemVariant[]) => [...vs].sort((x, y) => x.key.localeCompare(y.key));
		expect(byKey(r.variants)).toEqual(byKey(variants));
		expect(r.evaluation.total.finalDmgPct).toBe(10);
		expect(r.score).toBeCloseTo(b.score, 6);
		for (const key of [
			`${cloak.key}+pct:ap:1`,
			`${cloak.key}+pct:spellDmgPct:99`,
			'6980+pct:spellDmgPct:1',
			`${cloak.key}+pct:fireResPct:3:airResPct:3`,
			`${cloak.key}+pct:spellDmgPct:1:fireResPct:1`
		])
			expect(buildsFromLink([{ i: [[key]], a: {} }], data, q)).toBeNull();
	});

	it('round-trips trans runes, also on a Dracorune variant', () => {
		const [hatTrans] = transVariants(hat, () => true);
		const boots = plain('boots');
		const [bootsTrans] = transVariants(boots, () => true);
		const vs = [hatTrans, bootsTrans];
		const e = evaluateVariants(ctx, vs, allocation);
		const r = decodeBuilds(encodeBuilds([{ variants: vs, allocation: e.evaluation.allocation, ...e }]), data, query)!;
		expect(r.builds[0].variants.map((v) => v.key)).toEqual(vs.map((v) => v.key));
		expect(r.builds[0].variants[0].trans).toEqual(hatTrans.trans);
		expect(r.builds[0].variants[0].rune).toEqual(hat.rune);
		expect(r.builds[0].score).toBeCloseTo(e.score, 6);
		// a rune that no longer exists drops the build
		const bad = toBase64Url(JSON.stringify([{ i: [[`${boots.key}+trans:vitality:mega`]], a: {} }]));
		expect(decodeBuilds(bad, data, query)).toBeNull();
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
