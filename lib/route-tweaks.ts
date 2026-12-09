// Pure helpers of the route middleware and the page title (tests/route-tweaks.test.ts).

/** The `<title>` of a page: the site name alone on the page that bears it (the home page). */
export function pageTitle(title: string, siteTitle: string, current: string): string {
	return title.trim() === siteTitle.trim() ? siteTitle : current;
}

interface TocItem {
	children: TocItem[];
}

/** Whether "On this page" lists more than Starlight's "Overview" link to the top. */
export function tocWorthShowing(items: TocItem[]): boolean {
	return items.length > 1 || items.some((item) => item.children.length > 0);
}

/** Whether the page is one of the API reference's module pages (starlight-pydocs). */
export function isApiPage(id: string): boolean {
	return id === 'api' || id.startsWith('api/');
}

/**
 * The "On this page" of an API page: its classes and functions without their methods, which
 * made it hundreds of entries long; the methods stay a click away under their class.
 */
export function withoutMembers<T extends TocItem>(items: T[]): T[] {
	return items.map((item) => ({ ...item, children: [] }));
}

interface SidebarLink {
	type: 'link';
	label: string;
	href: string;
	isCurrent: boolean;
}
interface SidebarGroup {
	type: 'group';
	label: string;
	entries: SidebarEntry[];
}
type SidebarEntry = SidebarLink | SidebarGroup;

/**
 * The labels of the sidebar groups that hold the current page, outermost first, e.g.
 * `['Examples', 'Basics']`; empty for a page outside every group.
 */
export function breadcrumb(sidebar: SidebarEntry[]): string[] {
	for (const entry of sidebar) {
		if (entry.type === 'group' && containsCurrent(entry.entries)) return [entry.label, ...breadcrumb(entry.entries)];
	}
	return [];
}

function containsCurrent(entries: SidebarEntry[]): boolean {
	return entries.some((entry) => (entry.type === 'link' ? entry.isCurrent : containsCurrent(entry.entries)));
}

function plain(text: string): string {
	return text
		.replace(/\]\([^)]*\)/g, '')
		.replace(/[`*_[\]#>]/g, '')
		.replace(/…$/, '')
		.replace(/\s+/g, ' ')
		.trim()
		.toLowerCase();
}

/**
 * The lede under a page's title: its description, unless the text opens with it anyway (the
 * converted notebooks and gallery scripts take their description from their first paragraph) or
 * the page has no Markdown body (pages built in code with StarlightPage, such as the API
 * reference, which write their own summary).
 */
export function ledeOf(description: string | undefined, body: string | undefined): string | undefined {
	if (!description || !body?.trim()) return undefined;
	const start = plain(description).slice(0, 80);
	return start.length > 0 && plain(body.slice(0, 2000)).includes(start) ? undefined : description;
}
