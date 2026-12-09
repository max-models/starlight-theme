// Accessibility of the example site, checked with axe (WCAG 2.2 A and AA): contrast, names of
// links and buttons, landmarks, headings. Every page in both colour schemes, and the search dialog
// open. A failure lists each rule with the elements that break it.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const pages = [
	{ name: 'home', path: '/starlight-theme/' },
	{ name: 'installation', path: '/starlight-theme/getting-started/installation/' },
	{ name: 'gallery', path: '/starlight-theme/examples/' },
	{ name: 'gallery page', path: '/starlight-theme/examples/sine-waves/' },
	{ name: 'notebook', path: '/starlight-theme/tutorials/first-steps/' },
	{ name: 'API page', path: '/starlight-theme/api/example_pkg/schemes/' },
	{ name: 'not-found', path: '/starlight-theme/no-such-page/' },
];

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// Starlight's search button is named "Search" and shows the key hint "Ctrl K" next to that word,
// which it announces with aria-keyshortcuts instead; axe wants the hint in the name too. Its visible
// label is in the name (WCAG 2.5.3), so that one rule skips that one button.
const SEARCH_BUTTON = 'site-search button[data-open-modal]';

async function violations(page: Page, include?: string) {
	const all = new AxeBuilder({ page }).withTags(TAGS).disableRules(['label-content-name-mismatch']);
	const labels = new AxeBuilder({ page }).withRules(['label-content-name-mismatch']).exclude(SEARCH_BUTTON);
	if (include) {
		all.include(include);
		labels.include(include);
	}
	const found = [...(await all.analyze()).violations, ...(await labels.analyze()).violations];
	return found.map((rule) => ({
		rule: rule.id,
		help: rule.help,
		elements: rule.nodes.map((node) => `${node.target.join(' ')}: ${node.failureSummary?.split('\n').slice(1).join(' ').trim()}`),
	}));
}

for (const scheme of ['light', 'dark'] as const) {
	for (const { name, path } of pages) {
		test(`${name}, ${scheme}`, async ({ page }) => {
			await page.addInitScript((value) => localStorage.setItem('starlight-theme', value), scheme);
			await page.goto(path);
			await page.evaluate(() => document.fonts.ready);
			// Expressive Code makes a code block that scrolls focusable once the page is idle
			await page.waitForFunction(() =>
				[...document.querySelectorAll('.expressive-code pre')].every((pre) => pre.scrollWidth <= pre.clientWidth || pre.hasAttribute('tabindex')),
			);
			expect(await violations(page)).toEqual([]);
		});
	}

	test(`search, ${scheme}`, async ({ page }) => {
		await page.addInitScript((value) => localStorage.setItem('starlight-theme', value), scheme);
		await page.goto(pages[1].path);
		await page.click('site-search button[data-open-modal]');
		await page.fill('#starlight__search input', 'grid');
		await page.waitForSelector('.pagefind-ui__result-link');
		expect(await violations(page, 'dialog')).toEqual([]);
	});
}
