import { sanitizeQuery, type SolveQuery } from '#lib/core/query.ts';

/**
 * The old share-link format (`#q=`, the query as base64 JSON). New links use linkCodec.ts
 * (`#s=`); these are still read so that links already shared keep opening.
 *
 * Link format version. Links without it predate the 60 s default: their time limit of 20 s was
 * the old default, not a choice, so they get the current default.
 */
const VERSION = 2;
const OLD_DEFAULT_TIME = 20;

/** UTF-8 text as URL-safe base64 (no padding). */
export function toBase64Url(text: string): string {
	const bytes = new TextEncoder().encode(text);
	let bin = '';
	for (const b of bytes) bin += String.fromCharCode(b);
	return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Inverse of toBase64Url; throws on text that isn't base64. */
export function fromBase64Url(s: string): string {
	const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
	return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function encodeQuery(q: SolveQuery): string {
	return toBase64Url(JSON.stringify({ ...q, v: VERSION }));
}

export function decodeQuery(s: string): SolveQuery | null {
	try {
		const raw = JSON.parse(fromBase64Url(s));
		if (!raw.v && raw.timeLimit === OLD_DEFAULT_TIME) delete raw.timeLimit;
		delete raw.v;
		return sanitizeQuery(raw);
	} catch {
		return null;
	}
}
