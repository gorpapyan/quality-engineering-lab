import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';

type Edge = Readonly<{ from: string; to: string }>;
const root = fileURLToPath(new URL('../', import.meta.url));

function area(file: string): string {
  const parts = file.split('/');
  return parts[0] === 'src' ? parts.slice(0, 2).join('/') : (parts[0] ?? '');
}
const allowed: Readonly<Record<string, readonly string[]>> = {
  apps: ['apps'],
  agents: ['agents'],
  evals: ['evals', 'agents'],
  'src/core': ['src/core'],
  'src/ui': ['src/ui'],
  'src/domains': ['src/core', 'src/domains', 'src/ui'],
  'src/data': ['src/core', 'src/domains', 'src/data'],
  'src/fixtures': [
    'src/core',
    'src/domains',
    'src/data',
    'src/fixtures',
    'src/workflows',
    'src/adapters',
  ],
  'src/adapters': ['src/core', 'src/adapters'],
  'src/workflows': ['src/core', 'src/domains', 'src/workflows'],
  tests: [
    'src/core',
    'src/domains',
    'src/ui',
    'src/data',
    'src/fixtures',
    'src/adapters',
    'agents',
    'evals',
    'tests',
    'scripts',
    'contracts',
  ],
  infra: ['infra', 'apps', 'src/core'],
  scripts: ['scripts', 'evals', 'contracts', 'infra'],
};
export function violations(edges: readonly Edge[]): string[] {
  const problems: string[] = [];
  const graph = new Map<string, string[]>();
  for (const { from, to } of edges) {
    const a = area(from),
      b = area(to);
    if (
      a === 'tests' &&
      b === 'src/adapters' &&
      !from.startsWith('tests/framework/') &&
      !from.startsWith('tests/staging/')
    )
      problems.push(`Adapter dependency must be injected via fixtures: ${from} -> ${to}`);
    if (!(allowed[a] ?? []).includes(b)) problems.push(`Forbidden dependency: ${from} -> ${to}`);
    if (a === 'src/domains' && b === 'src/domains' && from.split('/')[2] !== to.split('/')[2]) {
      problems.push(`Cross-domain dependency: ${from} -> ${to}`);
    }
    const selectorPath = /^src\/(?:ui\/|domains\/[^/]+\/).*\.selectors\.ts$/u;
    const isSelector = selectorPath.test(to);
    if (selectorPath.test(from) && !isSelector) {
      problems.push(`Selector module must not depend on framework behavior: ${from} -> ${to}`);
    }
    const isUiOwner = /^src\/(?:ui\/|domains\/[^/]+\/).*\.(?:page|component|selectors)\.ts$/u.test(
      from,
    );
    const isUiSpec = /^tests\/(?:ui|journeys)\//u.test(from);
    if (isSelector && !isUiOwner && !isUiSpec) {
      problems.push(`Selector dependency outside the UI boundary: ${from} -> ${to}`);
    }
    const existing = graph.get(from) ?? [];
    existing.push(to);
    graph.set(from, existing);
  }
  const visiting = new Set<string>(),
    done = new Set<string>();
  function visit(file: string): void {
    if (visiting.has(file)) {
      problems.push(`Dependency cycle: ${file}`);
      return;
    }
    if (done.has(file)) return;
    visiting.add(file);
    for (const target of graph.get(file) ?? []) visit(target);
    visiting.delete(file);
    done.add(file);
  }
  for (const file of graph.keys()) visit(file);
  return problems;
}

async function collect(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const list: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) list.push(...(await collect(path)));
    else if (path.endsWith('.ts')) list.push(path);
  }
  return list;
}
export async function checkArchitecture(): Promise<string[]> {
  const dirs = ['src', 'apps', 'agents', 'evals', 'tests', 'scripts', 'infra'];
  const files = (await Promise.all(dirs.map((dir) => collect(join(root, dir))))).flat();
  const names = new Set(files);
  const edges: Edge[] = [];
  const problems: string[] = [];
  for (const file of files) {
    const source = ts.createSourceFile(
      file,
      await readFile(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    const from = relative(root, file).split(sep).join('/');
    function add(specifier: string): void {
      if (!specifier.startsWith('.')) return;
      const target = resolve(dirname(file), specifier.replace(/\.js$/u, '.ts'));
      if (!names.has(target)) {
        if (!target.endsWith('.json'))
          problems.push(`Unresolved local module: ${from} -> ${specifier}`);
        return;
      }
      edges.push({ from, to: relative(root, target).split(sep).join('/') });
    }
    function walk(node: ts.Node): void {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      )
        add(node.moduleSpecifier.text);
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteral(arg)) add(arg.text);
        else problems.push(`Nonliteral dynamic import: ${from}`);
      }
      ts.forEachChild(node, walk);
    }
    walk(source);
  }
  return [...problems, ...violations(edges)];
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = await checkArchitecture();
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  } else console.log('Architecture checks passed');
}
