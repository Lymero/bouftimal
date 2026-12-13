import { sanitizeQuery, type SolveQuery } from '#lib/core/query.ts';

/**
 * Link format version. Links without it predate the 60 s default: their time limit of 20 s was
 * the old default, not a choice, so they get the current default.
 */
const VERSION = 2;
const OLD_DEFAULT_TIME = 20;

export function encodeQuery(q: SolveQuery): string {
	const json = JSON.stringify({ ...q, v: VERSION });
	const bytes = new TextEncoder().encode(json);
	let bin = '';
	for (const b of bytes) bin += String.fromCharCode(b);
	return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeQuery(s: string): SolveQuery | null {
	try {
		const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
		const bin = atob(b64);
		const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
		const raw = JSON.parse(new TextDecoder().decode(bytes));
		if (!raw.v && raw.timeLimit === OLD_DEFAULT_TIME) delete raw.timeLimit;
		delete raw.v;
		return sanitizeQuery(raw);
	} catch {
		return null;
	}
}
