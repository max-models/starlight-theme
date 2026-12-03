// Source references and snippets for projects whose code is not Python: links to the definition of a
// function or class, and code blocks read from the source when the docs are built.
//
//   `ref:modules/pic/src/Pic.cpp#PICFunctions::oneLoop`
//       inline code; becomes a link "Pic.cpp:302" (the full path is its tooltip) to that line of the
//       source. The line is found by searching for the definition, so it cannot go stale, and a symbol
//       that is not found fails the build.
//
//   ```cpp snippet="modules/pic/src/Pic.cpp#PICFunctions::oneLoop"
//   ```
//       a code block whose content is the definition, read from the source (the block's own text is
//       ignored) and titled with its file and line. `lines="1-6"` keeps only those lines of it (1 is the
//       signature); `from="for (auto k"` keeps the block that starts at the first line containing the
//       text, which survives edits better than line numbers.
//
// `#symbol@2` selects the second match, for overloads. A symbol with an argument prefix, such as
// `to_json(json& j, const Collision&`, is matched as written. A symbol is a function, or a class, struct,
// union or enum, whose definition starts in column 0 (as formatted by clang-format, with namespaces not
// indented). Methods defined inside a class body are not found; refer to the class.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { blobUrl, type Source } from './source.ts';

interface Node {
	type: string;
	value?: string;
	meta?: string | null;
	url?: string;
	title?: string | null;
	children?: Node[];
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "path#symbol@n" into its parts. */
export function parseTarget(target: string): { path: string; symbol?: string; nth: number } {
	const match = /^([^#]+)(?:#([^@]+?)(?:@(\d+))?)?$/.exec(target);
	if (!match) throw new Error(`cannot read the source reference "${target}"`);
	return { path: match[1], symbol: match[2], nth: match[3] ? Number(match[3]) : 1 };
}

/** The 0-based index of the line where `symbol` is defined (declarations count only if there is no definition). */
export function findDefinition(lines: string[], symbol: string, nth = 1): number {
	const name = escapeRegExp(symbol);
	const asFunction = new RegExp(`(^|[\\s*&:>])${name}${symbol.includes('(') ? '' : '\\s*\\('}`);
	const asType = new RegExp(`^(template.*\\s)?(class|struct|enum class|enum|union)\\s+(\\[\\[.*\\]\\]\\s+)?${name}\\b`);
	const definitions: number[] = [];
	const declarations: number[] = [];
	lines.forEach((line, index) => {
		if (!line || /^\s/.test(line) || line.startsWith('//') || line.startsWith('#')) return;
		if (asType.test(line) || asFunction.test(line)) (line.trimEnd().endsWith(';') ? declarations : definitions).push(index);
	});
	const found = definitions.length ? definitions : declarations;
	if (found.length < nth) throw new Error(`"${symbol}" is not defined (looked for a definition starting in column 0)`);
	return found[nth - 1];
}

/** The first and last line of the definition that starts at `start`: its template header to its closing brace. */
export function definitionRange(lines: string[], start: number): { first: number; last: number } {
	let first = start;
	while (first > 0 && /^(template|requires|\[\[)/.test(lines[first - 1])) first--;
	let depth = 0;
	let sawBrace = false;
	let last = start;
	for (; last < lines.length; last++) {
		const line = lines[last];
		// a declaration ends at its ";" before any brace
		if (!sawBrace && /;\s*$/.test(line)) break;
		const opens = (line.match(/{/g) ?? []).length;
		const closes = (line.match(/}/g) ?? []).length;
		if (opens) sawBrace = true;
		depth += opens - closes;
		if (sawBrace && depth <= 0) break;
	}
	return { first, last: Math.min(last, lines.length - 1) };
}

/** The block that starts at the first of `lines` containing `text`, to its closing brace. */
export function blockFrom(lines: string[], text: string): { begin: number; end: number } | null {
	const begin = lines.findIndex((line) => line.includes(text));
	if (begin < 0) return null;
	let depth = 0;
	let sawBrace = false;
	let end = begin;
	for (; end < lines.length; end++) {
		const opens = (lines[end].match(/{/g) ?? []).length;
		if (opens) sawBrace = true;
		depth += opens - (lines[end].match(/}/g) ?? []).length;
		if (sawBrace && depth <= 0) break;
	}
	return { begin, end: Math.min(end, lines.length - 1) };
}

export interface SourceRefsOptions {
	/** The repository root, which the paths are relative to. */
	root: string;
	/** The forge and the branch the links point at. */
	source: Source;
	branch: string;
	/** Reads a file as lines; a parameter for the tests. */
	read?: (absolutePath: string) => string[];
}

const readLines = (path: string) => readFileSync(path, 'utf8').split('\n');

function walk(node: Node, visit: (node: Node) => void) {
	visit(node);
	for (const child of node.children ? [...node.children] : []) walk(child, visit);
}

export function remarkSourceRefs({ root, source, branch, read = readLines }: SourceRefsOptions) {
	const cache = new Map<string, string[]>();
	const lines = (path: string) => {
		if (!cache.has(path)) cache.set(path, read(resolve(root, path)));
		return cache.get(path)!;
	};
	return (tree: Node, file: { fail: (message: string, node?: Node) => never }) => {
		const fail = (message: string, node: Node) => file.fail(`source-refs: ${message}`, node);
		const open = (path: string, node: Node) => {
			try {
				return lines(path);
			} catch {
				return fail(`no such file: ${path}`, node);
			}
		};
		const locate = (path: string, symbol: string, nth: number, node: Node) => {
			try {
				return findDefinition(open(path, node), symbol, nth);
			} catch (error) {
				return fail(`${(error as Error).message} in ${path}`, node);
			}
		};
		walk(tree, (node) => {
			if (node.type === 'inlineCode' && node.value?.startsWith('ref:')) {
				const { path, symbol, nth } = parseTarget(node.value.slice(4));
				open(path, node);
				const line = symbol ? locate(path, symbol, nth, node) + 1 : undefined;
				const name = path.split('/').pop()!;
				const url = blobUrl(source, branch, path) + (line ? `#L${line}` : '');
				Object.assign(node, {
					type: 'link',
					url,
					title: symbol ? `${symbol}, in ${path}:${line}` : path,
					children: [{ type: 'inlineCode', value: line ? `${name}:${line}` : name }],
				});
				delete node.value;
			} else if (node.type === 'code' && node.meta && /snippet="/.test(node.meta)) {
				const target = /snippet="([^"]+)"/.exec(node.meta)![1];
				const { path, symbol, nth } = parseTarget(target);
				if (!symbol) return fail(`snippet "${target}" needs #symbol`, node);
				const all = open(path, node);
				const start = locate(path, symbol, nth, node);
				const { first, last } = definitionRange(all, start);
				let shown = all.slice(first, last + 1);
				let shownFrom = first + 1;
				const from = /from="([^"]+)"/.exec(node.meta);
				const range = /lines="(\d+)-(\d+)"/.exec(node.meta);
				if (from) {
					const block = blockFrom(shown, from[1]);
					if (!block) return fail(`"${from[1]}" is not in ${symbol} (${path})`, node);
					shownFrom = first + block.begin + 1;
					shown = shown.slice(block.begin, block.end + 1);
				} else if (range) {
					const offset = start - first; // the signature is line 1 of the snippet
					shown = shown.slice(offset + Number(range[1]) - 1, offset + Number(range[2]));
					shownFrom = start + Number(range[1]);
				}
				if (shown.length > 80) return fail(`snippet "${target}" has ${shown.length} lines; add lines="a-b" or from="..."`, node);
				node.value = shown.join('\n');
				node.meta = node.meta.replace(/snippet="[^"]+"/, `title="${path}:${shownFrom}"`).replace(/\s*(lines|from)="[^"]+"/g, '');
			}
		});
	};
}
