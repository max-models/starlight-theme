// defineDocs and the theme plugin: what they make of the options and of DOCS_* variables.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Starlight and its plugins return their options, so the tests can look at them.
vi.mock('@astrojs/starlight', () => ({ default: (options: unknown) => ({ name: 'starlight', options }) }));
vi.mock('starlight-pydocs', () => ({
	default: (options: unknown) => ({ name: 'pydocs', options }),
	pydocsSidebarGroup: 'PYDOCS',
}));
vi.mock('starlight-links-validator', () => ({ default: (options: unknown) => ({ name: 'links', options }) }));

const { default: defineDocs } = await import('../lib/config.ts');
const { default: theme, themeConfig } = await import('../lib/plugin.ts');

type Any = Record<string, any>;

const minimal = {
	repo: 'simgeometry',
	title: 'simgeometry',
	description: 'Shapes.',
	nav: [{ label: 'API', link: '/api/simgeometry/', section: '/api/' }],
	sidebar: [{ label: 'Guides', items: [] }],
	crossref: false as const,
};

function build(options: Any = {}) {
	const config = defineDocs({ ...minimal, ...options }) as Any;
	const starlight = config.integrations[0].options as Any;
	const plugins = starlight.plugins as Any[];
	return {
		config,
		starlight,
		theme: plugins.find((plugin) => plugin.name === '@max-models/starlight-theme'),
		pydocs: plugins.find((plugin) => plugin.name === 'pydocs')?.options,
		links: plugins.find((plugin) => plugin.name === 'links')?.options,
	};
}

/** Run the theme plugin's hooks like Starlight and Astro would; return what they set up. */
function runTheme(
	plugin: Any,
	starlight: Any = {},
	publicDir = new URL('file:///nonexistent/public/'),
	astroConfig: Any = { site: undefined, base: '/' }
) {
	const result: Any = { routes: [], middleware: [] };
	plugin.hooks['config:setup']({
		config: starlight,
		astroConfig,
		updateConfig: (update: Any) => (result.starlight = update),
		addRouteMiddleware: (middleware: Any) => result.middleware.push(middleware),
		addIntegration: (integration: Any) =>
			integration.hooks['astro:config:setup']({
				config: { publicDir },
				injectRoute: (route: Any) => result.routes.push(route),
				updateConfig: (update: Any) => {
					const vite = update.vite.plugins[0];
					result.virtual = JSON.parse(vite.load(vite.resolveId('virtual:starlight-theme/config')).replace(/^export default |;$/g, ''));
				},
			}),
	});
	return result;
}

afterEach(() => {
	vi.unstubAllEnvs();
});

describe('defineDocs', () => {
	it('serves the site at <owner>.github.io/<repo>/', () => {
		const { config, starlight } = build({ owner: 'someone', branch: 'main' });
		expect(config.site).toBe('https://someone.github.io');
		expect(config.base).toBe('/simgeometry');
		expect(starlight.editLink.baseUrl).toBe('https://github.com/someone/simgeometry/edit/main/docs/');
		expect(starlight.social[0].href).toBe('https://github.com/someone/simgeometry');
	});

	it('links the sources to another forge, or to none', () => {
		const gitlab = build({ source: { url: 'https://gitlab.mpcdf.mpg.de/maxlin/resources' }, branch: 'main', pythonPackage: 'simgeometry' });
		expect(gitlab.starlight.social).toEqual([{ icon: 'gitlab', label: 'GitLab', href: 'https://gitlab.mpcdf.mpg.de/maxlin/resources' }]);
		expect(gitlab.starlight.editLink.baseUrl).toBe('https://gitlab.mpcdf.mpg.de/maxlin/resources/-/edit/main/docs/');
		expect(gitlab.pydocs.packages[0].sourceLink.template).toBe('https://gitlab.mpcdf.mpg.de/maxlin/resources/-/blob/{ref}/{path}#L{start}-{end}');
		const setup = runTheme(gitlab.theme);
		expect(setup.virtual.source).toEqual({ url: 'https://gitlab.mpcdf.mpg.de/maxlin/resources', host: 'gitlab', label: 'GitLab' });
		expect(setup.virtual.github).toBeNull();
		expect(setup.virtual.release).toEqual({ github: null, pypi: null });

		const none = build({ source: false, pythonPackage: 'simgeometry' });
		expect(none.starlight.social).toEqual([]);
		expect(none.starlight.editLink).toEqual({});
		expect(none.pydocs.packages[0].sourceLink).toBeUndefined();
		expect(runTheme(none.theme).virtual.source).toBeNull();
	});

	it('appends the API reference unless the sidebar places it', () => {
		const withPackage = build({ pythonPackage: 'simgeometry' });
		expect(withPackage.starlight.sidebar.at(-1)).toEqual({ label: 'API reference', collapsed: true, items: ['PYDOCS'] });
		expect(withPackage.pydocs.packages[0].sidebar).toEqual({ collapsed: true });
		expect(withPackage.pydocs.packages[0]).toMatchObject({ name: 'simgeometry', search: ['../src'] });

		const placed = build({ pythonPackage: 'simgeometry', sidebar: [{ label: 'Reference', items: [{ label: 'API', items: ['PYDOCS'] }] }] });
		expect(placed.starlight.sidebar).toHaveLength(1);

		const none = build();
		expect(none.starlight.sidebar).toEqual(minimal.sidebar);
		expect(none.pydocs).toBeUndefined();
	});

	it('adds the base path to redirect targets', () => {
		const { config } = build({
			astro: {
				redirects: {
					'/old/': '/new/',
					'/kept/': '/simgeometry/kept/',
					'/away/': 'https://example.org/',
					'/moved/': { status: 301, destination: '/moved-here/' },
				},
			},
		});
		expect(config.redirects).toEqual({
			'/old/': '/simgeometry/new/',
			'/kept/': '/simgeometry/kept/',
			'/away/': 'https://example.org/',
			'/moved/': { status: 301, destination: '/simgeometry/moved-here/' },
		});
	});

	it('merges the starlight and astro overrides, plugins appended', () => {
		const extra = { name: 'extra', hooks: {} };
		const { config, starlight } = build({
			starlight: { lastUpdated: false, plugins: [extra] },
			astro: { trailingSlash: 'always' },
			logo: { src: './logo.svg' },
		});
		expect(starlight.lastUpdated).toBe(false);
		expect(starlight.plugins.at(-1)).toBe(extra);
		expect(starlight.plugins[0].name).toBe('@max-models/starlight-theme');
		expect(starlight.logo).toEqual({ src: './logo.svg' });
		expect(config.trailingSlash).toBe('always');
	});

	it('checks the links unless DOCS_VALIDATE_LINKS=false', () => {
		expect(build().links.exclude).toContain('/simgeometry/api/**');
		vi.stubEnv('DOCS_VALIDATE_LINKS', 'false');
		expect(build().links).toBeUndefined();
	});

	it('passes the KaTeX macros', () => {
		const { config } = build({ math: { macros: { '\\vect': '\\boldsymbol{#1}' } } });
		const plugins = config.markdown.processor.options.rehypePlugins;
		expect(plugins[0][1]).toEqual({ macros: { '\\vect': '\\boldsymbol{#1}' } });
		expect(plugins).toHaveLength(1);
	});
});

describe('source references for non-Python projects', () => {
	const remarkPlugins = (options: Any = {}) => build(options).config.markdown.processor.options.remarkPlugins as any[];
	const sourceRefs = (plugins: any[]) => plugins.find((plugin) => Array.isArray(plugin) && plugin[1]?.source);

	it('are off by default', () => {
		expect(sourceRefs(remarkPlugins())).toBeUndefined();
	});

	it('are added by cpp, pointing at the site\'s repository and the folder above docs/', () => {
		const [, options] = sourceRefs(remarkPlugins({ cpp: true }));
		expect(options.source).toEqual({ url: 'https://github.com/max-models/simgeometry', host: 'github', label: 'GitHub' });
		expect(options.branch).toBe('devel');
		expect(options.root).toBe(join(process.cwd(), '..'));
	});

	it('take another root, and the forge of the source option', () => {
		const [, options] = sourceRefs(
			remarkPlugins({ cpp: { root: '../code' }, source: { url: 'https://gitlab.example.org/g/r' }, branch: 'main' })
		);
		expect(options.root).toBe(join(process.cwd(), '../code'));
		expect(options.source.host).toBe('gitlab');
		expect(options.branch).toBe('main');
	});

	it('come after the theme\'s plugins and before the site\'s own', () => {
		const own = () => () => {};
		const plugins = remarkPlugins({ cpp: true, remarkPlugins: [own] });
		expect(plugins.indexOf(own)).toBe(plugins.length - 1);
		expect(plugins.findIndex((plugin) => Array.isArray(plugin))).toBeLessThan(plugins.indexOf(own));
		expect(remarkPlugins({ remarkPlugins: [own] }).at(-1)).toBe(own);
	});
});

describe('stable and dev builds', () => {
	it('serves the dev build at <repo>/dev/ and moves its content links there', () => {
		vi.stubEnv('DOCS_CHANNEL', 'dev');
		const { config, theme: plugin, pydocs } = build({ pythonPackage: 'simgeometry', astro: { redirects: { '/a/': '/b/' } } });
		expect(config.base).toBe('/simgeometry/dev');
		expect(config.redirects['/a/']).toBe('/simgeometry/dev/b/');
		const rebase = config.markdown.processor.options.rehypePlugins[1];
		expect(rebase[1]).toEqual({ from: '/simgeometry/', to: '/simgeometry/dev/' });
		expect(pydocs.packages[0].sourceLink.ref).toBe('devel');
		const setup = runTheme(plugin);
		expect(setup.virtual.versions).toEqual({ current: 'dev', stable: '/simgeometry/', dev: '/simgeometry/dev/' });
		expect(setup.middleware).toEqual([{ entrypoint: '@max-models/starlight-theme/route-middleware' }]);
	});

	it('links the sources of the stable build to the release branch', () => {
		vi.stubEnv('DOCS_CHANNEL', 'stable');
		vi.stubEnv('DOCS_STABLE_BRANCH', 'release');
		const { config, theme: plugin, pydocs, starlight } = build({ pythonPackage: 'simgeometry' });
		expect(config.base).toBe('/simgeometry');
		expect(pydocs.packages[0].sourceLink.ref).toBe('release');
		expect(starlight.editLink.baseUrl).toContain('/edit/devel/'); // edits still go to devel
		const setup = runTheme(plugin);
		expect(setup.virtual.branch).toBe('release');
		expect(setup.virtual.versions.current).toBe('stable');
		// the middleware of every site (title, "On this page"); it rebases only in the dev build
		expect(setup.middleware).toEqual([{ entrypoint: '@max-models/starlight-theme/route-middleware' }]);
	});

	it('rejects an unknown channel', () => {
		vi.stubEnv('DOCS_CHANNEL', 'beta');
		expect(() => build()).toThrow(/DOCS_CHANNEL/);
	});
});

describe('pydocs overrides', () => {
	it('adds a site\'s member excludes to the tests', () => {
		const pydocs = (pydocs: Any) => build({ pythonPackage: 'cunumpy', pydocs }).pydocs.packages[0];
		expect(pydocs({ docstringStyle: 'numpy', members: { exclude: ['cunumpy.mpi.*'], private: true } })).toMatchObject({
			docstringStyle: 'numpy',
			members: { private: true, exclude: ['cunumpy.tests', 'cunumpy.tests.*', 'cunumpy.mpi.*'] },
		});
		expect(pydocs(undefined).members).toEqual({ exclude: ['cunumpy.tests', 'cunumpy.tests.*'] });
	});
});

describe('cross-references to sibling projects', () => {
	const inventories = (options: Any) => build({ pythonPackage: 'patchwork', repo: 'patchwork', ...options }).pydocs.inventories;

	it('adds the inventories of the projects named in crossref', () => {
		expect(inventories({ crossref: ['mpiarray', 'plasma-plots'] })).toEqual([
			'python',
			{ url: 'https://numpy.org/doc/stable/objects.inv' },
			{ url: 'https://max-models.github.io/mpiarray/api/mpiarray/objects.inv' },
			{ url: 'https://max-models.github.io/plasma-plots/api/plasma_plots/objects.inv' },
		]);
		expect(() => inventories({ crossref: ['nonexistent'] })).toThrow(/no project "nonexistent"/);
		expect(inventories({ crossref: false, inventories: ['python'] })).toEqual(['python']);
	});

	it('finds them in the dependencies of pyproject.toml by default', () => {
		const directory = mkdtempSync(join(tmpdir(), 'theme-'));
		const pyproject = join(directory, 'pyproject.toml');
		writeFileSync(pyproject, '[project]\nname = "patchwork"\ndependencies = ["maybempi>=0.1.2", "mpiarray@git+https://github.com/max-models/mpiarray@devel"]\n');
		expect(inventories({ crossref: undefined, pyproject, inventories: [] })).toEqual([
			{ url: 'https://max-models.github.io/maybempi/api/maybempi/objects.inv' },
			{ url: 'https://max-models.github.io/mpiarray/api/mpiarray/objects.inv' },
		]);
		expect(inventories({ crossref: undefined, pyproject: join(directory, 'missing.toml'), inventories: [] })).toEqual([]);
	});
});

describe('theme plugin', () => {
	it('fills the virtual config: nav sections, launch services, the projects menu', () => {
		const setup = runTheme(
			theme({
				repository: 'max-models/mpiarray',
				nav: [{ label: 'Guides', link: '/guides/intro/' }, { label: 'Home', link: 'https://example.org/' }],
				launch: ['colab'],
			})
		);
		expect(setup.virtual.branch).toBe('devel');
		expect(setup.virtual.nav.map((link: Any) => link.section)).toEqual(['/guides/', 'https://example.org/']);
		expect(setup.virtual.launch).toEqual(['colab']);
		expect(setup.virtual.versions).toBeNull();
		const current = setup.virtual.projects.filter((project: Any) => project.current);
		expect(current.map((project: Any) => project.href)).toEqual(['https://max-models.github.io/mpiarray/']);
		expect(themeConfig({ repository: 'a/b', projects: false }).projects).toEqual([]);
	});

	it('loads the menu from projects.json unless the site has its own list', () => {
		expect(themeConfig({ repository: 'a/b' }).projectsUrl).toBe('https://max-models.github.io/projects.json');
		expect(themeConfig({ repository: 'a/b', projectsUrl: 'https://example.org/p.json' }).projectsUrl).toBe('https://example.org/p.json');
		expect(themeConfig({ repository: 'a/b', projectsUrl: false }).projectsUrl).toBeNull();
		expect(themeConfig({ repository: 'a/b', projects: [{ repo: 'x', title: 'x' }] }).projectsUrl).toBeNull();
		expect(themeConfig({ repository: 'a/b', projects: false }).projectsUrl).toBeNull();
	});

	it('puts its CSS first and keeps the site components', () => {
		const setup = runTheme(theme({ repository: 'a/b' }), { customCss: ['./own.css'], components: { Header: './MyHeader.astro' } });
		expect(setup.starlight.customCss.at(-1)).toBe('./own.css');
		expect(setup.starlight.components.Header).toBe('./MyHeader.astro');
		expect(setup.starlight.components.Banner).toBe('@max-models/starlight-theme/components/Banner.astro');
	});

	it('serves the favicon unless the site has its own', () => {
		expect(runTheme(theme({ repository: 'a/b' })).routes).toEqual([
			{ pattern: '/favicon.svg', entrypoint: '@max-models/starlight-theme/routes/favicon.svg.ts', prerender: true },
		]);
		expect(runTheme(theme({ repository: 'a/b' }), { favicon: '/icon.png' }).routes).toEqual([]);
		const publicDir = mkdtempSync(join(tmpdir(), 'public-'));
		writeFileSync(join(publicDir, 'favicon.svg'), '<svg/>');
		expect(runTheme(theme({ repository: 'a/b' }), {}, new URL(`file://${publicDir}/`)).routes).toEqual([]);
	});

	it('serves a share image with its meta tags when the site has a URL', () => {
		const site = { site: 'https://max-models.github.io', base: '/simgeometry' };
		const setup = runTheme(theme({ repository: 'max-models/simgeometry' }), { title: 'simgeometry', description: 'Grids.' }, undefined, site);
		expect(setup.routes.map((route: Any) => route.pattern)).toContain('/og.png');
		expect(setup.starlight.head[0]).toEqual({
			tag: 'meta',
			attrs: { property: 'og:image', content: 'https://max-models.github.io/simgeometry/og.png' },
		});
		expect(setup.virtual.site).toEqual({ title: 'simgeometry', description: 'Grids.' });
		const without = runTheme(theme({ repository: 'a/b', shareImage: false }), {}, undefined, site);
		expect(without.routes.map((route: Any) => route.pattern)).not.toContain('/og.png');
		expect(without.starlight.head).toEqual([]);
	});

	it('adds the Cite page with a citation, the wave logo without a logo of the site, and the release source', () => {
		const citation = { text: 'Max (2026) x', bibtex: '@software{x}' };
		const setup = runTheme(theme({ repository: 'a/b', citation }));
		expect(setup.routes.map((route: Any) => route.pattern)).toContain('/cite');
		expect(setup.virtual.citation).toEqual(citation);
		expect(setup.virtual.logo).toBe(true);
		expect(setup.virtual.release).toEqual({ github: 'a/b', pypi: null });
		expect(setup.virtual.source).toEqual({ url: 'https://github.com/a/b', host: 'github', label: 'GitHub' });
		expect(setup.virtual.github).toBe('a/b');
		expect(setup.virtual.family).toEqual({ name: 'a projects', href: 'https://a.github.io/' });
		expect(runTheme(theme({ repository: 'a/b' }), { logo: { src: './logo.svg' } }).virtual.logo).toBe(false);
		expect(runTheme(theme({ repository: 'a/b', release: { pypi: 'c' } })).virtual.release).toEqual({ github: 'a/b', pypi: 'c' });
		expect(runTheme(theme({ repository: 'a/b', release: false })).virtual.release).toBeNull();
	});
});
