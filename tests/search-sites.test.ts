// Which sibling indexes the search merges: only those that load, made by the same Pagefind.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectOf } from '../lib/project-menu.ts';
import { mergeableIndexes, pagefindVersion, SIBLING_WEIGHT } from '../lib/search-sites.ts';

const site = (name: string) => ({ url: `https://example.org/${name}/` });

function fakeFetch(entries: Record<string, unknown>): typeof fetch {
	return (async (input: string | URL | Request, init?: RequestInit) => {
		const url = String(input);
		if (url.includes('/slow/')) {
			return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)));
		}
		if (url.includes('/broken/')) throw new TypeError('network');
		const entry = Object.entries(entries).find(([name]) => url.includes(`/${name}/`))?.[1];
		if (entry === undefined) return new Response('<html>not found</html>', { status: 404 });
		return new Response(typeof entry === 'string' ? entry : JSON.stringify(entry), { status: 200 });
	}) as typeof fetch;
}

describe('mergeableIndexes', () => {
	it('merges the indexes that load, with their own base URL and a lower weight', async () => {
		const merged = await mergeableIndexes([site('a'), site('b')], '1.5.2', fakeFetch({ a: { version: '1.5.0' }, b: { version: '1.5.2' } }));
		expect(merged).toEqual([
			{ bundlePath: 'https://example.org/a/pagefind/', baseUrl: 'https://example.org/a/', indexWeight: SIBLING_WEIGHT },
			{ bundlePath: 'https://example.org/b/pagefind/', baseUrl: 'https://example.org/b/', indexWeight: SIBLING_WEIGHT },
		]);
	});

	it('leaves out a site without an index, a failing or slow one, and another Pagefind release', async () => {
		const sites = [site('missing'), site('broken'), site('slow'), site('old'), site('garbled'), site('ok')];
		const entries = { old: { version: '1.4.0' }, garbled: 'not json', ok: { version: '1.5.1' } };
		const merged = await mergeableIndexes(sites, '1.5.2', fakeFetch(entries), 50);
		expect(merged.map((index) => index.baseUrl)).toEqual(['https://example.org/ok/']);
	});
});

describe('pagefindVersion', () => {
	it('finds the Pagefind installed above the site', () => {
		const root = mkdtempSync(join(tmpdir(), 'pagefind-'));
		mkdirSync(join(root, 'node_modules', 'pagefind'), { recursive: true });
		writeFileSync(join(root, 'node_modules', 'pagefind', 'package.json'), JSON.stringify({ version: '1.5.2' }));
		mkdirSync(join(root, 'docs'));
		expect(pagefindVersion(join(root, 'docs'))).toBe('1.5.2');
	});
});

describe('projectOf', () => {
	const entries = [
		{ title: 'mpiarray', href: 'https://max-models.github.io/mpiarray/' },
		{ title: 'Profiling catalogue', href: 'https://max-models.github.io/scope-profiler-catalog/' },
		{ title: 'scope-profiler', href: 'https://max-models.github.io/scope-profiler/' },
		{ title: 'here', href: 'https://max-models.github.io/here/', current: true },
	];
	it('names the project of a result from another site', () => {
		expect(projectOf('https://max-models.github.io/mpiarray/guides/halo-exchange/', entries)).toBe('mpiarray');
		expect(projectOf('https://max-models.github.io/scope-profiler-catalog/runs/', entries)).toBe('Profiling catalogue');
	});
	it('leaves the site’s own results and unknown addresses alone', () => {
		expect(projectOf('https://max-models.github.io/here/guides/', entries)).toBeUndefined();
		expect(projectOf('http://localhost:4321/here/guides/', entries)).toBeUndefined();
	});
});
