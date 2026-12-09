// Search across the projects: the Pagefind indexes of the sibling sites, merged into the site's
// own search (Starlight's `pagefind.mergeIndex`). Pagefind gives up on the whole search when one
// merged index fails to load, so the build only merges the indexes that are there and were made
// by the same Pagefind as the site's own (tests/search-sites.test.ts).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface SearchSite {
	/** The site's address, ending in "/". */
	url: string;
}

export interface MergedIndex {
	bundlePath: string;
	baseUrl: string;
	indexWeight: number;
}

/** How much a sibling's results count against the site's own (Pagefind's indexWeight). */
export const SIBLING_WEIGHT = 0.25;

const minor = (version: string) => version.split('.').slice(0, 2).join('.');

/** The version of the Pagefind installed for the site at `root`, if it can be found. */
export function pagefindVersion(root: string): string | undefined {
	for (let dir = root; ; dir = dirname(dir)) {
		const file = join(dir, 'node_modules', 'pagefind', 'package.json');
		if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')).version;
		if (dirname(dir) === dir) return undefined;
	}
}

/**
 * The indexes of `sites` that can be merged: those whose `pagefind/pagefind-entry.json` loads and
 * names the same Pagefind release (major and minor) as `version`. A site that does not answer
 * within `timeout` ms is left out.
 */
export async function mergeableIndexes(
	sites: SearchSite[],
	version: string,
	fetchEntry: typeof fetch = fetch,
	timeout = 5000,
): Promise<MergedIndex[]> {
	const checked = await Promise.all(
		sites.map(async (site) => {
			const bundlePath = `${site.url}pagefind/`;
			try {
				const response = await fetchEntry(`${bundlePath}pagefind-entry.json`, { signal: AbortSignal.timeout(timeout) });
				if (!response.ok) return undefined;
				const entry = (await response.json()) as { version?: string };
				if (typeof entry.version !== 'string' || minor(entry.version) !== minor(version)) return undefined;
				return { bundlePath, baseUrl: site.url, indexWeight: SIBLING_WEIGHT };
			} catch {
				return undefined;
			}
		}),
	);
	return checked.filter((index): index is MergedIndex => index !== undefined);
}
