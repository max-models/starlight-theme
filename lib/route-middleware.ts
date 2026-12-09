// Starlight route middleware of every site (added by the theme plugin):
// - the home page is titled with the site name alone, not "<site> | <site>";
// - a page whose "On this page" would list only "Overview" gets none, so its text and code take
//   the width the column would hold;
// - on the API pages it lists the classes and functions, not every method;
// - in the dev build, the hero and prev/next links of the frontmatter move from /<repo>/ into
//   /<repo>/dev/, see rebase.ts.
import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
import theme from 'virtual:starlight-theme/config';
import { rebase, rebaseFrontmatter } from './rebase.ts';
import { isApiPage, pageTitle, tocWorthShowing, withoutMembers } from './route-tweaks.ts';

export const onRequest = defineRouteMiddleware((context) => {
	const route = context.locals.starlightRoute;

	const title = route.head.find((entry) => entry.tag === 'title');
	if (title) title.content = pageTitle(route.entry.data.title, route.siteTitle, String(title.content ?? ''));

	if (route.toc && isApiPage(route.id)) route.toc.items = withoutMembers(route.toc.items);
	if (route.toc && !tocWorthShowing(route.toc.items)) route.toc = undefined;

	const versions = theme.versions;
	if (versions?.current !== 'dev') return;
	rebaseFrontmatter(route.entry.data as Record<string, any>, versions.stable, versions.dev);
	for (const link of [route.pagination.prev, route.pagination.next]) {
		if (link) link.href = rebase(link.href, versions.stable, versions.dev);
	}
});
