// The Starlight plugin: the look of the max-models sites (palette, header with a row of section
// links and the wave logo, the home page hero on a header picture with the latest release, a
// footer naming the project family, a "Cite" page, KaTeX styles, favicon, share image) and the
// settings the components read (repository, branch, nav links, versions, projects menu).
// `defineDocs` adds it for you; use it directly in a site that builds its own Astro config.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { StarlightPlugin } from '@astrojs/starlight/types';
import type { ViteUserConfig } from 'astro';
import type { Citation, License } from './citation.ts';
import { menuEntries, PROJECTS_URL, type MenuEntry, type Project } from './project-menu.ts';
import { projects as defaultProjects } from './projects.ts';
import { mergeableIndexes, pagefindVersion } from './search-sites.ts';
import type { ReleaseSource } from './release.ts';
import { githubRepository, resolveSource, type Source, type SourceOptions } from './source.ts';

export interface NavLink {
	label: string;
	/** Site-root path, e.g. "/getting-started/installation/" (the base path is added), or a full URL. */
	link: string;
	/** Path prefix that marks the link as current; defaults to the first segment of `link`. */
	section?: string;
	/** One line under the link in the home page's `<StartHere />` grid. */
	description?: string;
}

/** The stable and the development docs of one site, served side by side. */
export interface Versions {
	/** Which one this build is. */
	current: 'stable' | 'dev';
	/** Base path of the stable docs, e.g. "/simgeometry/". */
	stable: string;
	/** Base path of the development docs, e.g. "/simgeometry/dev/". */
	dev: string;
}

/** Where a notebook page offers to run the notebook. */
export type LaunchService = 'colab' | 'binder';

export interface ThemeOptions {
	/** GitHub repository as "owner/name": the projects menu, and the source links unless `source` is set. */
	repository: string;
	/**
	 * Where the source lives (the "Source on ..." and "View on ..." links, CITATION.cff): by default
	 * github.com/<repository>; another forge with `{ url }` (see `SourceOptions`), `false` for none.
	 */
	source?: SourceOptions | false;
	/** Branch for the notebook source links. Default "devel". */
	branch?: string;
	/** Links in the header, between the title and the search. */
	nav?: NavLink[];
	/** A stable/dev switch in the header and a notice on the dev pages. */
	versions?: Versions;
	/** "Open in Colab" / "Launch Binder" buttons on the notebook pages. Default none. */
	launch?: LaunchService[];
	/**
	 * The "Projects" menu of the header: by default the list at `projectsUrl`, loaded in the
	 * browser, with the theme's list as the fallback; a list of its own (no loading), or `false`
	 * to hide it.
	 */
	projects?: Project[] | false;
	/** The JSON list of projects the menu loads (default https://max-models.github.io/projects.json); `false` keeps the built-in one. */
	projectsUrl?: string | false;
	/**
	 * The latest release in the hero: from PyPI with `pypi` (the distribution name; GitHub when that
	 * fails), else from the GitHub releases of the source (when it is on github.com); `false` for no badge.
	 */
	release?: { pypi?: string } | false;
	/** The wave logo before the site title, when the site sets no Starlight `logo`. Default true. */
	logo?: boolean;
	/** How to cite the project: a "Cite" page and a link to it in the footer. */
	citation?: Citation;
	/** The project's license, in the footer. */
	license?: License;
	/** A share image of the site (`<base>/og.png`, the header picture with the title) for link previews. Default true. */
	shareImage?: boolean;
	/** The KaTeX macros of the site (`math.macros` of defineDocs), also for the formulas in Plotly figures. */
	math?: { macros?: Record<string, string> };
	/**
	 * The colours a first visit sees: `'light'` (the default, the paper palette) or `'auto'`, the
	 * reader's system setting. The theme menu still offers all three.
	 */
	colorScheme?: 'light' | 'auto';
	/**
	 * Search the other projects of the menu too: their Pagefind indexes merged into the site's own
	 * search, their results ranked below the site's and labelled with the project (components/
	 * Search.astro). Default true;
	 * only in a build, and only the indexes that load (see lib/search-sites.ts).
	 */
	searchProjects?: boolean;
}

/** What `virtual:starlight-theme/config` exports. */
export interface ThemeConfig {
	repository: string;
	/** The resolved source; null for no source links. */
	source: Source | null;
	/** "owner/name" when the source is on github.com (Colab and Binder buttons), else null. */
	github: string | null;
	branch: string;
	nav: (NavLink & { section: string })[];
	versions: Versions | null;
	launch: LaunchService[];
	projects: MenuEntry[];
	/** Where the header script loads the menu from; null for none. */
	projectsUrl: string | null;
	release: ReleaseSource | null;
	logo: boolean;
	citation: Citation | null;
	license: License | null;
	/** The owner's page of all projects, for the footer, e.g. https://max-models.github.io/. */
	family: { name: string; href: string };
	/** Title and description of the site, for the share image (set from the Starlight config). */
	site: { title: string; description: string };
	/** The KaTeX macros, for the formulas of PlotlyFigure (typeset with MathJax). */
	math: { macros: Record<string, string> };
	/** The colours of a first visit (components/ThemeProvider.astro). */
	colorScheme: 'light' | 'auto';
}

const VIRTUAL_ID = 'virtual:starlight-theme/config';

function sectionOf(link: string): string {
	if (/^[a-z]+:\/\//.test(link)) return link;
	const first = link.split('/').filter(Boolean)[0];
	return first ? `/${first}/` : '/';
}

function viteConfigModule(config: ThemeConfig): NonNullable<ViteUserConfig['plugins']>[number] {
	return {
		name: 'vite-plugin-starlight-theme-config',
		resolveId(id: string) {
			if (id === VIRTUAL_ID) return `\0${VIRTUAL_ID}`;
		},
		load(id: string) {
			if (id === `\0${VIRTUAL_ID}`) return `export default ${JSON.stringify(config)};`;
		},
	};
}

export function themeConfig(options: ThemeOptions): ThemeConfig {
	const [owner, repo] = options.repository.split('/');
	const source = resolveSource(options.source, options.repository);
	const github = githubRepository(source);
	return {
		repository: options.repository,
		source,
		github,
		branch: options.branch ?? 'devel',
		nav: (options.nav ?? []).map((link) => ({ ...link, section: link.section ?? sectionOf(link.link) })),
		versions: options.versions ?? null,
		launch: options.launch ?? [],
		projects: options.projects === false ? [] : menuEntries(options.projects ?? defaultProjects, owner, repo),
		projectsUrl: options.projects === undefined && options.projectsUrl !== false ? (options.projectsUrl ?? PROJECTS_URL) : null,
		release: options.release === false ? null : { github, pypi: options.release?.pypi ?? null },
		logo: options.logo ?? true,
		citation: options.citation ?? null,
		license: options.license ?? null,
		family: { name: `${owner} projects`, href: `https://${owner}.github.io/` },
		site: { title: '', description: '' },
		math: { macros: options.math?.macros ?? {} },
		colorScheme: options.colorScheme ?? 'light',
	};
}

export default function theme(options: ThemeOptions): StarlightPlugin {
	const config = themeConfig(options);
	return {
		name: '@max-models/starlight-theme',
		hooks: {
			async 'config:setup'({ config: starlight, astroConfig, command, updateConfig, addIntegration, addRouteMiddleware, logger }) {
				const title = typeof starlight.title === 'string' ? starlight.title : (Object.values(starlight.title ?? {})[0] ?? '');
				config.site = { title, description: starlight.description ?? '' };
				config.logo &&= starlight.logo === undefined;
				// link previews: the share image, as an absolute URL (needs Astro's `site`)
				const shareImage =
					options.shareImage !== false && astroConfig.site
						? new URL(`${astroConfig.base.replace(/\/?$/, '/')}og.png`, astroConfig.site).href
						: undefined;
				updateConfig({
					head: [
						...(shareImage
							? [
									{ tag: 'meta' as const, attrs: { property: 'og:image', content: shareImage } },
									{ tag: 'meta' as const, attrs: { property: 'og:image:width', content: '1200' } },
									{ tag: 'meta' as const, attrs: { property: 'og:image:height', content: '630' } },
									{ tag: 'meta' as const, attrs: { name: 'twitter:card', content: 'summary_large_image' } },
								]
							: []),
						...(starlight.head ?? []),
					],
					// the theme first, so a site's own customCss wins
					customCss: [
						'@max-models/starlight-theme/styles/math.css',
						'@max-models/starlight-theme/styles/theme.css',
						...(starlight.customCss ?? []),
					],
					// quiet code frames: hairline borders, no shadow, and shell commands in a plain
					// frame rather than a terminal window with three dots (the background is set in
					// styles/theme.css); a site's own settings win
					...(starlight.expressiveCode === false
						? {}
						: {
								expressiveCode: {
									defaultProps: { overridesByLang: { 'bash,console,sh,shell,shellscript,zsh': { frame: 'code' } } },
									styleOverrides: {
										borderRadius: '0.25rem',
										borderColor: 'var(--sl-color-hairline-light)',
										frames: {
											frameBoxShadowCssValue: 'none',
											editorActiveTabIndicatorTopColor: 'transparent',
											editorTabBarBorderBottomColor: 'var(--sl-color-hairline-light)',
										},
									},
									...(typeof starlight.expressiveCode === 'object' ? starlight.expressiveCode : {}),
								},
							}),
					components: {
						Header: '@max-models/starlight-theme/components/Header.astro',
						Banner: '@max-models/starlight-theme/components/Banner.astro',
						Hero: '@max-models/starlight-theme/components/Hero.astro',
						SiteTitle: '@max-models/starlight-theme/components/SiteTitle.astro',
						Footer: '@max-models/starlight-theme/components/Footer.astro',
						PageTitle: '@max-models/starlight-theme/components/PageTitle.astro',
						ThemeSelect: '@max-models/starlight-theme/components/ThemeSelect.astro',
						Search: '@max-models/starlight-theme/components/Search.astro',
						ThemeProvider: '@max-models/starlight-theme/components/ThemeProvider.astro',
						...starlight.components,
					},
				});
				// search across the projects: the sibling sites' indexes that load
				if (command === 'build' && options.searchProjects !== false && starlight.pagefind !== false) {
					const own = typeof starlight.pagefind === 'object' ? starlight.pagefind : {};
					const version = pagefindVersion(fileURLToPath(astroConfig.root));
					const siblings = config.projects.filter((entry) => !entry.current).map((entry) => ({ url: entry.href }));
					const merged = version && !own.mergeIndex ? await mergeableIndexes(siblings, version) : [];
					if (merged.length > 0) {
						updateConfig({ pagefind: { ...own, mergeIndex: merged } });
						logger.info(`search: ${merged.length} of ${siblings.length} other projects merged`);
					}
				}
				// the home page's title, no one-entry "On this page", and in the dev build the hero and
				// prev/next links of the frontmatter into /<repo>/dev/
				addRouteMiddleware({ entrypoint: '@max-models/starlight-theme/route-middleware' });
				addIntegration({
					name: '@max-models/starlight-theme/config',
					hooks: {
						'astro:config:setup'({ config: astro, injectRoute, updateConfig: updateAstroConfig }) {
							updateAstroConfig({ vite: { plugins: [viteConfigModule(config)] } });
							if (shareImage) {
								injectRoute({ pattern: '/og.png', entrypoint: '@max-models/starlight-theme/routes/og.png.ts', prerender: true });
							}
							if (config.citation) {
								injectRoute({ pattern: '/cite', entrypoint: '@max-models/starlight-theme/routes/cite.astro', prerender: true });
							}
							// the max-models favicon, unless the site has its own
							const own = new URL('favicon.svg', astro.publicDir);
							if (starlight.favicon === undefined && !existsSync(fileURLToPath(own))) {
								injectRoute({
									pattern: '/favicon.svg',
									entrypoint: '@max-models/starlight-theme/routes/favicon.svg.ts',
									prerender: true,
								});
							}
						},
					},
				});
			},
		},
	};
}
