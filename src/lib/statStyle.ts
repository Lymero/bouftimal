import type { StatKey } from '#lib/core/stats.ts';

/** The stats people look for first on an item: shown in bold. */
const KEY_STATS = new Set<StatKey>(['ap', 'mp', 'range', 'summons']);

/** CSS class for a stat name (see app.css). */
export function statClass(k: StatKey): string {
	return KEY_STATS.has(k) ? 'el-key' : '';
}

/** Totals summary: big tiles first, then every other stat in groups. */
export const TILE_STATS: StatKey[] = ['ap', 'mp', 'range', 'summons', 'vitality', 'crit'];

export const STAT_GROUPS: Array<{ group: 'characteristics' | 'damage' | 'resistances'; keys: StatKey[] }> = [
	{ group: 'characteristics', keys: ['strength', 'intelligence', 'chance', 'agility', 'wisdom', 'power'] },
	{
		group: 'damage',
		keys: [
			'damage',
			'critDamage',
			'neutralDamage',
			'earthDamage',
			'fireDamage',
			'waterDamage',
			'airDamage',
			'pushDamage',
			'spellDmgPct',
			'weaponDmgPct',
			'rangedDmgPct',
			'meleeDmgPct',
			'finalDmgPct',
			'weaponPower',
			'trapDamage',
			'trapPower',
			'heals'
		]
	},
	{
		group: 'resistances',
		keys: [
			'neutralResPct',
			'earthResPct',
			'fireResPct',
			'waterResPct',
			'airResPct',
			'neutralRes',
			'earthRes',
			'fireRes',
			'waterRes',
			'airRes',
			'critRes',
			'pushRes',
			'spellResPct',
			'weaponResPct',
			'rangedResPct',
			'meleeResPct',
			'reflect'
		]
	}
];
