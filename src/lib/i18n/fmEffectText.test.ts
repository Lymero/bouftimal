import { describe, expect, it } from 'vitest';
import { fmEffectText } from './index';

describe('fmEffectText', () => {
	it("writes a weapon hit's neutral damage or steal in its forgemagie element, as the game does", () => {
		expect(fmEffectText('9 à 14 vol Neutre', 'fire', 'fr')).toBe('9 à 14 vol Feu');
		expect(fmEffectText('8 à 10 dommages Neutre', 'water', 'fr')).toBe('8 à 10 dommages Eau');
		expect(fmEffectText('9 to 14 Neutral steal', 'earth', 'en')).toBe('9 to 14 Earth steal');
		expect(fmEffectText('8 a 10 de daños neutrales', 'fire', 'es')).toBe('8 a 10 de daños de fuego');
		expect(fmEffectText('9 a 14 de robo neutral', 'air', 'es')).toBe('9 a 14 de robo de aire');
		expect(fmEffectText('8 a 10 de danos neutros', 'water', 'pt')).toBe('8 a 10 de danos de água');
		expect(fmEffectText('9 a 14 de roubo neutro', 'earth', 'pt')).toBe('9 a 14 de roubo de terra');
	});
	it('leaves other texts and hits without forgemagie as they are', () => {
		expect(fmEffectText('9 à 14 vol Neutre', undefined, 'fr')).toBe('9 à 14 vol Neutre');
		expect(fmEffectText('Repousse de 2 cases', 'fire', 'fr')).toBe('Repousse de 2 cases');
		expect(fmEffectText('11 à 15 dommages Feu', 'water', 'fr')).toBe('11 à 15 dommages Feu');
	});
});
