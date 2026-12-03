// `ref:` links and `snippet=` code blocks that read the source.
import { describe, expect, it } from 'vitest';
import { blockFrom, definitionRange, findDefinition, parseTarget, remarkSourceRefs } from '../lib/source-refs.ts';
import { resolveSource } from '../lib/source.ts';

const cpp = `#include <vector>

namespace demo
{
class Solver;

class Solver
{
 public:
  void solve();
};

void Solver::solve()
{
  for (auto k = 0; k < 4; k++)
  {
    step(k);
  }
  done();
}

template <typename T>
auto twice(T x) -> T
{
  return x + x;
}

void run(int n);
void run(int n)
{
  solve(n);
}
void run(double x) { go(x); }

struct Params
{
  int n;
};
}  // namespace demo
`.split('\n');

describe('parseTarget', () => {
	it('splits path, symbol and occurrence', () => {
		expect(parseTarget('a/b.cpp')).toEqual({ path: 'a/b.cpp', symbol: undefined, nth: 1 });
		expect(parseTarget('a/b.cpp#X::f')).toEqual({ path: 'a/b.cpp', symbol: 'X::f', nth: 1 });
		expect(parseTarget('a/b.cpp#run@2')).toEqual({ path: 'a/b.cpp', symbol: 'run', nth: 2 });
		expect(parseTarget('a/b.cpp#to_json(json& j, const C&').symbol).toBe('to_json(json& j, const C&');
	});
});

describe('findDefinition', () => {
	it('finds a definition, not a declaration, and a class not its forward declaration', () => {
		expect(findDefinition(cpp, 'Solver::solve')).toBe(12);
		expect(findDefinition(cpp, 'Solver')).toBe(6);
		expect(findDefinition(cpp, 'Params')).toBe(34);
	});
	it('takes a template header into account and picks overloads', () => {
		expect(findDefinition(cpp, 'twice')).toBe(22);
		expect(findDefinition(cpp, 'run')).toBe(28); // the declaration at 27 is skipped
		expect(findDefinition(cpp, 'run', 2)).toBe(32);
	});
	it('falls back to a declaration when there is no definition', () => {
		expect(findDefinition(['void only(int);'], 'only')).toBe(0);
	});
	it('fails for a symbol that is not there', () => {
		expect(() => findDefinition(cpp, 'missing')).toThrow(/not defined/);
		expect(() => findDefinition(cpp, 'solve')).not.toThrow(); // matches Solver::solve, as a call site would
		expect(() => findDefinition(cpp, 'run', 3)).toThrow();
	});
	it('ignores indented lines and comments', () => {
		expect(() => findDefinition(['  void f()', '// void g()', '#define h() 1'], 'f')).toThrow();
		expect(() => findDefinition(['// void g()'], 'g')).toThrow();
	});
	it('matches a symbol with an argument prefix as written', () => {
		const lines = ['void to_json(json& j, const A& a)', '{', '}', 'void to_json(json& j, const B& b)', '{', '}'];
		expect(findDefinition(lines, 'to_json(json& j, const B&')).toBe(3);
	});
});

describe('definitionRange and blockFrom', () => {
	it('spans the template header to the closing brace', () => {
		expect(definitionRange(cpp, 22)).toEqual({ first: 21, last: 25 });
		expect(definitionRange(cpp, 12)).toEqual({ first: 12, last: 19 });
	});
	it('handles a declaration and a one-liner', () => {
		expect(definitionRange(['void f(int);'], 0)).toEqual({ first: 0, last: 0 });
		expect(definitionRange(cpp, 32)).toEqual({ first: 32, last: 32 });
	});
	it('finds a block from a line of text', () => {
		const body = cpp.slice(12, 20);
		expect(blockFrom(body, 'for (auto k')).toEqual({ begin: 2, end: 5 });
		expect(blockFrom(body, 'nope')).toBeNull();
	});
});

describe('remarkSourceRefs', () => {
	const source = resolveSource({ url: 'https://github.com/o/r' }, 'o/r')!;
	const files: Record<string, string[]> = { '/repo/src/a.cpp': cpp };
	const run = (children: any[]) => {
		const tree = { type: 'root', children: [{ type: 'paragraph', children }] };
		const failures: string[] = [];
		remarkSourceRefs({
			root: '/repo',
			source,
			branch: 'devel',
			read: (path) => {
				if (!files[path]) throw new Error('ENOENT');
				return files[path];
			},
		})(tree, {
			fail: (message: string) => {
				failures.push(message);
				throw new Error(message);
			},
		});
		return { tree, failures };
	};

	it('turns a ref into a link to the line', () => {
		const { tree } = run([{ type: 'inlineCode', value: 'ref:src/a.cpp#Solver::solve' }]);
		expect(tree.children[0].children).toEqual([
			{
				type: 'link',
				url: 'https://github.com/o/r/blob/devel/src/a.cpp#L13',
				title: 'Solver::solve, in src/a.cpp:13',
				children: [{ type: 'inlineCode', value: 'a.cpp:13' }],
			},
		]);
	});
	it('links a file without a symbol and leaves other inline code alone', () => {
		const { tree } = run([
			{ type: 'inlineCode', value: 'ref:src/a.cpp' },
			{ type: 'inlineCode', value: 'solve()' },
		]);
		const [link, plain] = tree.children[0].children as any[];
		expect(link.url).toBe('https://github.com/o/r/blob/devel/src/a.cpp');
		expect(link.children[0].value).toBe('a.cpp');
		expect(plain).toEqual({ type: 'inlineCode', value: 'solve()' });
	});
	it('fails on a missing file or symbol', () => {
		expect(() => run([{ type: 'inlineCode', value: 'ref:src/b.cpp#x' }])).toThrow(/no such file: src\/b.cpp/);
		expect(() => run([{ type: 'inlineCode', value: 'ref:src/a.cpp#nothing' }])).toThrow(/"nothing" is not defined.*src\/a.cpp/);
	});

	const code = (meta: string) => ({ type: 'code', lang: 'cpp', meta, value: 'ignored' });
	const snippet = (meta: string) => run([code(meta)]).tree.children[0].children[0] as any;
	it('reads a snippet from the source and titles it', () => {
		const node = snippet('snippet="src/a.cpp#twice"');
		expect(node.value).toBe('template <typename T>\nauto twice(T x) -> T\n{\n  return x + x;\n}');
		expect(node.meta).toBe('title="src/a.cpp:22"');
	});
	it('keeps the other meta, and cuts with lines or from', () => {
		expect(snippet('snippet="src/a.cpp#Solver::solve" {1}').meta).toBe('title="src/a.cpp:13" {1}');
		const lines = snippet('snippet="src/a.cpp#Solver::solve" lines="1-2"');
		expect(lines.value).toBe('void Solver::solve()\n{');
		const from = snippet('snippet="src/a.cpp#Solver::solve" from="for (auto k"');
		expect(from.value).toBe('  for (auto k = 0; k < 4; k++)\n  {\n    step(k);\n  }');
		expect(from.meta).toBe('title="src/a.cpp:15"');
	});
	it('fails for a snippet without a symbol, with a missing from, or too long', () => {
		expect(() => snippet('snippet="src/a.cpp"')).toThrow(/needs #symbol/);
		expect(() => snippet('snippet="src/a.cpp#twice" from="nope"')).toThrow(/"nope" is not in twice/);
		files['/repo/src/long.cpp'] = ['void big()', '{', ...Array(90).fill('  x();'), '}'];
		expect(() => snippet('snippet="src/long.cpp#big"')).toThrow(/93 lines/);
	});
	it('does not touch other code blocks', () => {
		const node = snippet('title="x.cpp"');
		expect(node.value).toBe('ignored');
	});
});
