/**
 * Item and spell pictures, loaded at runtime from DofusDB (nothing is stored in this repo).
 * Components fall back to the app's own line icons when a picture is missing or fails to load.
 */
const IMG = 'https://api.dofusdb.fr/img';

export const itemIconUrl = (iconId: number | undefined) => (iconId ? `${IMG}/items/${iconId}.png` : undefined);
export const spellIconUrl = (iconId: number | undefined) => (iconId ? `${IMG}/spells/sort_${iconId}.png` : undefined);
export const breedIconUrl = (breedId: number | undefined) => (breedId ? `${IMG}/breeds/symbol_${breedId}.png` : undefined);
