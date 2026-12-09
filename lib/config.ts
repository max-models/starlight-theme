// The whole Astro config of a max-models docs site, from the few things that differ between them.
//
//     // docs/astro.config.mjs
//     import { defineDocs } from '@max-models/starlight-theme';
//     export default defineDocs({ repo: 'simgeometry', title: ..., description: ..., nav: [...], sidebar: [...] });
//
// The site is served at https://<owner>.github.io/<repo>/, with math, the theme, the API reference
// of a Python package and a link check. `starlight` and `astro` are merged over the result for
// anything that is particular to one site.
//
// DOCS_CHANNEL=stable|dev (set by the docs workflow when it builds both) serves the dev build at
// <repo>/dev/ and adds a stable/dev switch; the stable build links its sources to DOCS_STABLE_BRANCH.
import { dirname, relative, resolve, sep } from 'node:path';
import { unified, type UnifiedProcessorOptions } from '@astrojs/markdown-remark';
import starlight from '@astrojs/starlight';
import type { StarlightUserConfig } from '@astrojs/starlight/types';
import type { AstroUserConfig } from 'astro';
import rehypeKatex from 'rehype-katex';
import remarkMath from 'remark-math';
import starlightLinksValidator from 'starlight-links-validator';
import starlightPydocs, { pydocsSidebarGroup, type PydocsPackageInput, type PydocsUserConfig } from 'starlight-pydocs';
import { readCitation, readLicense } from './citation.ts';
import {
	cardModules,
	excluded,
	exportCards,
	findPython,
	gitRoot,
	linksNumerics,
	methodcardIntegration,
	numericsSidebar,
	type MethodcardConfig,
	type MethodcardOptions,
} from './methodcard.ts';
import theme, { type LaunchService, type NavLink, type Versions } from './plugin.ts';
import { dependencyProjects, inventoryUrl, projects as defaultProjects, type Project } from './projects.ts';
import { remarkDarkImages } from './dark-images.ts';
import { remarkSourceRefs } from './source-refs.ts';
import { rehypeRebase } from './rebase.ts';
import { blobUrl, editUrl, pydocsSourceLink, resolveSource, type SourceOptions } from './source.ts';

type Sidebar = NonNullable<StarlightUserConfig['sidebar']>;
type RehypePlugins = NonNullable<NonNullable<Parameters<typeof unified>[0]>['rehypePlugins']>;

export interface DocsOptions {
	/** Repository name: github.com/<owner>/<repo>, served at <owner>.github.io/<repo>/. */
	repo: string;
	/** GitHub user or organisation. Default "max-models". */
	owner?: string;
	/** Branch for "Edit page" and source links. Default "devel". */
	branch?: string;
	/**
	 * Where the source lives, for the source, edit, license and CITATION.cff links, the social icon
	 * and the API reference's source links: by default github.com/<owner>/<repo>; another forge with
	 * `{ url: 'https://gitlab.example.org/group/repo' }` (`host` "github" or "gitlab", guessed from
	 * the URL, and `label` for "Source on <label>"); `false` for no source links.
	 */
	source?: SourceOptions | false;
	title: string;
	description: string;
	/** Links in the header (see `NavLink`). */
	nav: NavLink[];
	/**
	 * Starlight's sidebar. With `pythonPackage`, an "API reference" group is appended unless the
	 * sidebar already places `pydocsSidebarGroup` itself.
	 */
	sidebar: Sidebar;
	/** The Python package documented under "API reference" (its directory name in ../src). */
	pythonPackage?: string;
	/** Overrides for that package's starlight-pydocs entry (search paths, members, ...). */
	pydocs?: Partial<PydocsPackageInput>;
	/**
	 * Method cards (the methodcard package): a "Numerics" section on each method's API page (the
	 * griffe extension) and a catalogue page at `<base>/numerics/`, linked from the sidebar; with
	 * `pages`, one page per module and a sidebar group, unless `sidebar` links to the pages
	 * (`/numerics/<module>/`) itself, where they belong. Needs `pythonPackage` and methodcard
	 * installed in the project's Python.
	 */
	methodcard?: boolean | MethodcardOptions;
	/**
	 * A project whose code is not Python (C++, Fortran, ...): `ref:` links to a definition in the source
	 * and `snippet=` code blocks read from it (see lib/source-refs.ts), checked when the docs are built.
	 * Paths are relative to `root`, by default the folder above docs/ (that of `pyproject`). Leave out
	 * `pythonPackage` for no API reference.
	 */
	cpp?: boolean | { root?: string };
	/** Remark plugins for every Markdown and MDX page, after the theme's own. */
	remarkPlugins?: UnifiedProcessorOptions['remarkPlugins'];
	/** Sphinx inventories for cross-references. Default Python and NumPy. */
	inventories?: PydocsUserConfig['inventories'];
	/**
	 * Sibling projects (repository names from `projects`) whose API reference the annotations link
	 * to. Default: those in the dependencies of `pyproject`; `false` for none.
	 */
	crossref?: string[] | false;
	/** The project's pyproject.toml, for `crossref`; CITATION.cff and LICENSE are read next to it. Default "../pyproject.toml" (from docs/). */
	pyproject?: string;
	/**
	 * The "Projects" menu of the header: by default the list at `projectsUrl`, loaded in the
	 * browser, with the theme's list as the fallback; a list of its own (no loading), or `false`
	 * to hide it.
	 */
	projects?: Project[] | false;
	/** The JSON list of projects the menu loads (default https://max-models.github.io/projects.json); `false` keeps the built-in one. */
	projectsUrl?: string | false;
	/** Buttons on the notebook pages that run the notebook in Colab or Binder. Default none. */
	launch?: LaunchService[];
	/** KaTeX settings: `macros` such as `{ '\\vec': '\\boldsymbol{#1}' }`, for every page. */
	math?: { macros?: Record<string, string> };
	/** Starlight's logo, e.g. `{ src: './src/assets/logo.svg' }`; the wave of the theme when unset, `false` for none. */
	logo?: StarlightUserConfig['logo'] | false;
	/**
	 * The latest release in the hero: from the GitHub releases, or from PyPI with `pypi` (the
	 * distribution, which may differ from the import name); `false` for no badge.
	 */
	release?: { pypi?: string } | false;
	/** The share image for link previews (`<base>/og.png`). Default true. */
	shareImage?: boolean;
	/** The colours of a first visit: `'light'` (default) or `'auto'`, the reader's system setting. */
	colorScheme?: 'light' | 'auto';
	/** `false` to search this site alone, not the other projects of the menu too (see the theme plugin). */
	searchProjects?: boolean;
	/** Merged over the Starlight config (plugins are appended to the theme's). */
	starlight?: Partial<StarlightUserConfig>;
	/**
	 * Merged over the Astro config, e.g. `redirects: { '/tutorials/': '/guides/' }` (site-root paths;
	 * the base path is added to the targets, which Astro does not do).
	 */
	astro?: AstroUserConfig;
}

function containsPlaceholder(items: unknown): boolean {
	if (!Array.isArray(items)) return false;
	return items.some(
		(item) => item === pydocsSidebarGroup || (typeof item === 'object' && item !== null && containsPlaceholder((item as { items?: unknown }).items))
	);
}

/** The stable and dev builds of the docs workflow, from DOCS_CHANNEL; undefined in a plain build. */
function versionsOf(repo: string): Versions | undefined {
	const channel = process.env.DOCS_CHANNEL;
	if (channel === undefined || channel === '') return undefined;
	if (channel !== 'stable' && channel !== 'dev') throw new Error(`DOCS_CHANNEL must be "stable" or "dev", not "${channel}"`);
	return { current: channel, stable: `/${repo}/`, dev: `/${repo}/dev/` };
}

/** The inventories of the sibling projects the site links to. */
function crossrefInventories(options: DocsOptions): { url: string }[] {
	if (options.crossref === false) return [];
	const known = options.projects || defaultProjects;
	const linked =
		options.crossref?.map((repo) => {
			const project = known.find((candidate) => candidate.repo === repo);
			if (!project) throw new Error(`crossref: no project "${repo}" in projects (${known.map((p) => p.repo).join(', ')})`);
			return project;
		}) ?? dependencyProjects(resolve(options.pyproject ?? '../pyproject.toml'), options.repo, known);
	return linked.flatMap((project) => {
		const url = inventoryUrl(project);
		return url ? [{ url }] : [];
	});
}

export default function defineDocs(options: DocsOptions): AstroUserConfig {
	const owner = options.owner ?? 'max-models';
	const branch = options.branch ?? 'devel';
	const versions = versionsOf(options.repo);
	const base = versions?.current === 'dev' ? `/${options.repo}/dev` : `/${options.repo}`;
	// the stable build shows the sources of the release it documents
	const sourceBranch = versions?.current === 'stable' ? (process.env.DOCS_STABLE_BRANCH || 'main') : branch;
	const source = resolveSource(options.source, `${owner}/${options.repo}`);
	const pkg = options.pythonPackage;
	const pyproject = resolve(options.pyproject ?? '../pyproject.toml');
	const root = dirname(pyproject);
	const methodcard = options.methodcard ? (options.methodcard === true ? {} : options.methodcard) : undefined;
	if (methodcard && !pkg) throw new Error('methodcard needs pythonPackage');

	const plugins: NonNullable<StarlightUserConfig['plugins']> = [
		theme({
			repository: `${owner}/${options.repo}`,
			source: options.source,
			branch: sourceBranch,
			nav: options.nav,
			versions,
			launch: options.launch,
			projects: options.projects,
			projectsUrl: options.projectsUrl,
			release: options.release,
			logo: options.logo !== false,
			citation: readCitation(root),
			license: readLicense(root, source, sourceBranch),
			shareImage: options.shareImage,
			math: options.math,
			colorScheme: options.colorScheme,
			searchProjects: options.searchProjects,
		}),
	];
	if (pkg) {
		const inventories = [
			...(options.inventories ?? ['python', { url: 'https://numpy.org/doc/stable/objects.inv' }]),
			...crossrefInventories(options),
		];
		plugins.push(
			starlightPydocs({
				packages: [
					{
						name: pkg,
						label: 'All modules',
						search: ['../src'],
						docstringStyle: 'google',
						sourceLink: pydocsSourceLink(source, sourceBranch, '..'),
						sidebar: { collapsed: true },
						...options.pydocs,
						// methodcard's griffe extension adds the "Numerics" sections, after the site's own
						...(methodcard
							? {
									extensions: [...(options.pydocs?.extensions ?? []), 'methodcard.griffe_extension'],
									extraRequirements: [...(options.pydocs?.extraRequirements ?? []), 'methodcard'],
								}
							: {}),
						// a site's own excludes add to the tests, rather than replace them
						members: {
							...options.pydocs?.members,
							exclude: [`${pkg}.tests`, `${pkg}.tests.*`, ...(options.pydocs?.members?.exclude ?? [])],
						},
					},
				],
				// The interpreter griffe runs in (set by `make docs-*`); falls back to uvx / python. With method
				// cards, griffe runs in the project's Python, which has methodcard (and griffe, its dependency):
				// pydocs would otherwise prefer uvx, with methodcard from PyPI in whatever version.
				runner: methodcard
					? { command: [findPython(), '-m', 'griffe'] }
					: process.env.DOCS_PYTHON
						? { python: process.env.DOCS_PYTHON }
						: undefined,
				inventories,
			})
		);
	}
	// DOCS_VALIDATE_LINKS=false for `astro dev`, where the check would run on every reload
	if (process.env.DOCS_VALIDATE_LINKS !== 'false') {
		// the API pages and the method-card catalogue are injected routes, unknown to the check
		const injected = methodcard ? [`${base}/numerics/`, `${base}/numerics/#*`, `${base}/numerics/**`] : [];
		plugins.push(starlightLinksValidator({ errorOnLocalLinks: false, exclude: [`${base}/api/**`, '/api/**', ...injected] }));
	}

	let numerics: MethodcardConfig | undefined;
	if (methodcard && pkg) {
		const search = options.pydocs?.search?.[0] ?? '../src';
		const cards = exportCards(pkg, search).filter((card) => !excluded(card.name, methodcard.exclude));
		numerics = {
			title: methodcard.title ?? 'Numerics',
			package: pkg,
			cards,
			macros: options.math?.macros ?? {},
			base,
			source: source ? blobUrl(source, sourceBranch, `${relative(gitRoot(root), resolve(search)).split(sep).join('/')}/`) : '',
			pages: methodcard.pages ?? false,
			index: methodcard.index ?? true,
			modules: cardModules(cards, methodcard.labels),
		};
	}
	// a sidebar that links to the card pages itself places them; else they get a group of their own
	const withNumerics: Sidebar = numerics && !linksNumerics(options.sidebar) ? [...options.sidebar, ...numericsSidebar(numerics)] : options.sidebar;
	const sidebar: Sidebar =
		pkg && !containsPlaceholder(options.sidebar)
			? [...withNumerics, { label: 'API reference', collapsed: true, items: [pydocsSidebarGroup] }]
			: withNumerics;
	const integrations = [...(options.astro?.integrations ?? [])];
	if (numerics) integrations.unshift(methodcardIntegration(numerics));

	const { plugins: extraPlugins = [], ...starlightOverrides } = options.starlight ?? {};

	// Astro adds the base path to a redirect's source but not to its target
	const withBase = (path: string) => (path.startsWith('/') && !path.startsWith(`${base}/`) ? `${base}${path}` : path);
	const redirects = Object.fromEntries(
		Object.entries(options.astro?.redirects ?? {}).map(([from, to]) => [
			from,
			typeof to === 'string' ? withBase(to) : { ...to, destination: withBase(to.destination) },
		])
	);

	const remarkPlugins: NonNullable<UnifiedProcessorOptions['remarkPlugins']> = [remarkMath, remarkDarkImages];
	if (options.cpp && source) {
		const sourceRoot = typeof options.cpp === 'object' && options.cpp.root ? resolve(options.cpp.root) : root;
		remarkPlugins.push([remarkSourceRefs, { root: sourceRoot, source, branch: sourceBranch }]);
	}
	remarkPlugins.push(...(options.remarkPlugins ?? []));

	const rehypePlugins: RehypePlugins = [[rehypeKatex, { macros: options.math?.macros ?? {} }]];
	// the dev build: content links to /<repo>/... into /<repo>/dev/ (before the link check)
	if (versions?.current === 'dev') rehypePlugins.push([rehypeRebase, { from: versions.stable, to: versions.dev }]);

	return {
		site: `https://${owner}.github.io`,
		base,
		markdown: {
			// the colours of the API reference's signatures (starlight-pydocs highlights them with
			// Shiki; the code blocks have Expressive Code's): GitHub's light theme has token colours
			// under 4.5:1 on the paper, its high-contrast variant none
			shikiConfig: { themes: { light: 'github-light-high-contrast', dark: 'github-dark' } },
			// $...$ and $$...$$ math in Markdown and MDX pages, rendered with KaTeX at build time
			processor: unified({
				// an image x.png with an x.dark.png next to it shows that in dark mode (lib/dark-images.ts)
				remarkPlugins,
				rehypePlugins,
			}),
		},
		...options.astro,
		redirects,
		integrations: [
			starlight({
				title: options.title,
				description: options.description,
				social: source ? [{ icon: source.host, label: source.label, href: source.url }] : [],
				...(options.logo ? { logo: options.logo } : {}),
				editLink: source ? { baseUrl: editUrl(source, branch, 'docs/') } : {},
				lastUpdated: true,
				sidebar,
				...starlightOverrides,
				plugins: [...plugins, ...extraPlugins],
			}),
			...integrations,
		],
	};
}
