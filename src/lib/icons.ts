/**
 * Item, spell and class pictures, served with the site from static/icons/ (WebP files that
 * `npm run fetch-icons` downloads from DofusDB). Components fall back to the app's own line icons
 * when a picture is missing or fails to load.
 */
import { asset } from '$app/paths';

const icon = (dir: string, id: number | undefined) => (id ? (asset as (file: string) => string)(`icons/${dir}/${id}.webp`) : undefined);

export const itemIconUrl = (iconId: number | undefined) => icon('items', iconId);
export const spellIconUrl = (iconId: number | undefined) => icon('spells', iconId);
export const breedIconUrl = (breedId: number | undefined) => icon('breeds', breedId);
