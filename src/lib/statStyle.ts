import type { StatKey } from '#lib/core/stats.ts';

const ELEMENT_OF: Partial<Record<StatKey, string>> = {
	strength: 'earth',
	earthDamage: 'earth',
	earthResPct: 'earth',
	earthRes: 'earth',
	intelligence: 'fire',
	fireDamage: 'fire',
	fireResPct: 'fire',
	fireRes: 'fire',
	chance: 'water',
	waterDamage: 'water',
	waterResPct: 'water',
	waterRes: 'water',
	agility: 'air',
	airDamage: 'air',
	airResPct: 'air',
	airRes: 'air',
	neutralDamage: 'neutral',
	neutralResPct: 'neutral',
	neutralRes: 'neutral'
};

/** The stats people look for first on an item. */
const KEY_STATS = new Set<StatKey>(['ap', 'mp', 'range', 'summons']);

/** CSS class colouring a stat by its Dofus element (see app.css). */
export function statClass(k: StatKey): string {
	const el = ELEMENT_OF[k];
	if (el) return `el-${el}`;
	return KEY_STATS.has(k) ? 'el-key' : '';
}
