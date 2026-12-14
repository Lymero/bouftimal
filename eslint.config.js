// Lint rules: the recommended JavaScript, TypeScript and Svelte sets; formatting is Prettier's.
import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import ts from 'typescript-eslint';

export default ts.config(
	js.configs.recommended,
	...ts.configs.recommended,
	...svelte.configs.recommended,
	{
		languageOptions: { globals: { ...globals.browser, ...globals.node } },
		rules: {
			// the only links go to other sites (DofusBook), which resolve() is not for
			'svelte/no-navigation-without-resolve': ['error', { ignoreLinks: true }]
		}
	},
	{
		// a `let` read by a closure before its only assignment (solve.ts's outOfTime) stays a let
		files: ['**/*.ts', '**/*.js'],
		rules: { 'prefer-const': ['error', { ignoreReadBeforeAssign: true }] }
	},
	{
		files: ['**/*.svelte', '**/*.svelte.ts'],
		languageOptions: { parserOptions: { parser: ts.parser, extraFileExtensions: ['.svelte'] } }
	},
	{ ignores: ['build/', '.svelte-kit/', 'node_modules/', 'static/'] }
);
