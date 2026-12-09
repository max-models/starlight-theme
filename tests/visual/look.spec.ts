// The look of the example site: the home page, a docs page, the gallery, a notebook and the 404
// page, in both colour schemes, and the home and a docs page on a phone. The release line is
// removed (it comes from GitHub at build time, when GitHub answers) and the hero's tracer dots are
// stopped at their start.
import { expect, test, type Page } from '@playwright/test';

const pages = [
	{ name: 'home', path: '/starlight-theme/' },
	{ name: 'installation', path: '/starlight-theme/getting-started/installation/' },
	{ name: 'gallery', path: '/starlight-theme/examples/' },
	{ name: 'notebook', path: '/starlight-theme/tutorials/first-steps/' },
	{ name: 'not-found', path: '/starlight-theme/no-such-page/' },
];

async function open(page: Page, path: string, scheme: 'light' | 'dark') {
	await page.addInitScript((value) => localStorage.setItem('starlight-theme', value), scheme);
	await page.goto(path);
	await page.evaluate(async () => {
		await document.fonts.ready;
		document.querySelector('.hero .release')?.remove();
		const svg = document.querySelector<SVGSVGElement>('.hero .backdrop svg');
		svg?.pauseAnimations();
		svg?.setCurrentTime(0);
	});
}

for (const scheme of ['light', 'dark'] as const) {
	for (const { name, path } of pages) {
		test(`${name}, ${scheme}`, async ({ page }) => {
			await page.setViewportSize({ width: 1280, height: 900 });
			await open(page, path, scheme);
			await expect(page).toHaveScreenshot(`${name}-${scheme}.png`);
		});
	}
}

for (const { name, path } of pages.slice(0, 2)) {
	test(`${name}, phone`, async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await open(page, path, 'light');
		await expect(page).toHaveScreenshot(`${name}-phone.png`);
	});
}
