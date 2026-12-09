// The home page's title, the "On this page" that only says "Overview", the page's breadcrumb.
import { describe, expect, it } from 'vitest';
import { breadcrumb, isApiPage, ledeOf, pageTitle, tocWorthShowing, withoutMembers } from '../lib/route-tweaks.ts';

describe('pageTitle', () => {
	it('names the home page once', () => {
		expect(pageTitle('freeofcharge', 'freeofcharge', 'freeofcharge | freeofcharge')).toBe('freeofcharge');
		expect(pageTitle('Quickstart', 'freeofcharge', 'Quickstart | freeofcharge')).toBe('Quickstart | freeofcharge');
	});
});

describe('tocWorthShowing', () => {
	const overview = { children: [] };
	it('drops a list of "Overview" alone', () => {
		expect(tocWorthShowing([overview])).toBe(false);
		expect(tocWorthShowing([])).toBe(false);
	});
	it('keeps a list with headings', () => {
		expect(tocWorthShowing([overview, { children: [] }])).toBe(true);
		expect(tocWorthShowing([{ children: [overview] }])).toBe(true);
	});
});

describe('API pages', () => {
	it('knows the module pages by their path', () => {
		expect(isApiPage('api/example_pkg')).toBe(true);
		expect(isApiPage('api/example_pkg/grid')).toBe(true);
		expect(isApiPage('guides/api-design')).toBe(false);
	});
	it('lists the classes and functions without their methods', () => {
		const method = { slug: 'pkg.Grid.step', children: [] };
		const items = [
			{ slug: '_top', children: [] },
			{ slug: 'pkg.Grid', children: [method] },
		];
		expect(withoutMembers(items)).toEqual([
			{ slug: '_top', children: [] },
			{ slug: 'pkg.Grid', children: [] },
		]);
		expect(items[1].children).toEqual([method]);
	});
});

describe('breadcrumb', () => {
	const link = (label: string, isCurrent = false) => ({ type: 'link' as const, label, href: `/${label}/`, isCurrent });
	const group = (label: string, entries: any[]) => ({ type: 'group' as const, label, entries });
	it('names the groups around the current page, outermost first', () => {
		const sidebar = [
			group('Getting started', [link('Installation')]),
			group('Examples', [link('Gallery'), group('Basics', [link('Sine waves', true)])]),
		];
		expect(breadcrumb(sidebar)).toEqual(['Examples', 'Basics']);
	});
	it('is empty for a page outside every group', () => {
		expect(breadcrumb([link('Home', true), group('Guides', [link('A')])])).toEqual([]);
	});
});

describe('ledeOf', () => {
	const body = "import X from 'x';\n\n<X />\n\nA notebook that **exercises** what the [converter](/c/) handles: math.\n";
	it('leaves out a description that the text opens with', () => {
		expect(ledeOf('A notebook that exercises what the converter handles: math.', body)).toBeUndefined();
		expect(ledeOf('A notebook that exercises what the converter…', body)).toBeUndefined();
	});
	it('leaves out the description of a page built in code', () => {
		expect(ledeOf('A uniform 1D grid.', undefined)).toBeUndefined();
		expect(ledeOf('A uniform 1D grid.', '')).toBeUndefined();
	});
	it('keeps a description of its own', () => {
		expect(ledeOf('Use the theme in a project.', 'In the project’s `docs/`:')).toBe('Use the theme in a project.');
		expect(ledeOf(undefined, 'Text')).toBeUndefined();
	});
});
