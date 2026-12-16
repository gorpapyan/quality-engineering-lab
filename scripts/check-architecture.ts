import { readdir, readFile } from 'node:fs/promises';
import { isBuiltin } from 'node:module';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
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
    'src/workflows',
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
      (b === 'src/adapters' || b === 'src/workflows') &&
      !from.startsWith('tests/framework/') &&
      !(b === 'src/adapters' && from.startsWith('tests/staging/'))
    )
      problems.push(
        `Adapter or workflow dependency must be injected via fixtures: ${from} -> ${to}`,
      );
    if (!(allowed[a] ?? []).includes(b)) problems.push(`Forbidden dependency: ${from} -> ${to}`);
    if (a === 'src/domains' && b === 'src/domains' && from.split('/')[2] !== to.split('/')[2]) {
      problems.push(`Cross-domain dependency: ${from} -> ${to}`);
    }
    if (
      a === 'src/domains' &&
      from.endsWith('.client.ts') &&
      b === 'src/core' &&
      to !== 'src/core/transport.ts' &&
      to !== 'src/core/endpoint.ts'
    ) {
      problems.push(`Domain client must acquire requests through Transport: ${from} -> ${to}`);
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
    else if (/\.[cm]?[jt]sx?$/u.test(path)) list.push(path);
  }
  return list;
}
/** Resolve and classify actual source edges, including aliases and type-only references. */
export function inspectModuleSource(
  source: ts.SourceFile,
  projectRoot: string,
  files: ReadonlySet<string>,
  options: ts.CompilerOptions,
  cache?: ts.ModuleResolutionCache,
): { edges: Edge[]; problems: string[] } {
  const edges: Edge[] = [];
  const problems: string[] = [];
  const display = (file: string): string => relative(projectRoot, file).split(sep).join('/');
  const from = display(source.fileName);
  function add(specifier: string): void {
    if (isBuiltin(specifier)) {
      if (area(from) === 'agents' && specifier !== 'node:crypto' && specifier !== 'crypto') {
        problems.push(`Forbidden agent builtin: ${from} -> ${specifier}`);
      }
      return;
    }
    const resolved = ts.resolveModuleName(
      specifier,
      source.fileName,
      options,
      ts.sys,
      cache,
      undefined,
      ts.ModuleKind.ESNext,
    ).resolvedModule;
    if (!resolved) {
      problems.push(`Unresolved module: ${from} -> ${specifier}`);
      return;
    }
    const target = resolve(resolved.resolvedFileName);
    if (files.has(target)) {
      edges.push({ from, to: display(target) });
      return;
    }
    const path = display(target);
    if (resolved.isExternalLibraryImport && !specifier.startsWith('.') && !isAbsolute(specifier)) {
      if (area(from) === 'agents' && specifier !== 'zod') {
        problems.push(`Forbidden agent package: ${from} -> ${specifier}`);
      }
      return;
    }
    if (path === 'agents/prompts/manifest.json') {
      if (
        from === 'agents/prompts/registry.ts' ||
        from === 'tests/agents/prompt-registry.spec.ts'
      ) {
        edges.push({ from, to: path });
      } else problems.push(`Prompt manifest must be consumed through the registry: ${from}`);
      return;
    }
    if (path.startsWith('contracts/') && target.endsWith('.json')) {
      edges.push({ from, to: path });
      return;
    }
    problems.push(`Module outside the architecture inventory: ${from} -> ${specifier}`);
  }
  function walk(node: ts.Node): void {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    )
      add(node.moduleSpecifier.text);
    if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    )
      add(node.argument.literal.text);
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference))
      problems.push(`CommonJS import is not allowed: ${from}`);
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [specifier] = node.arguments;
      if (specifier && ts.isStringLiteralLike(specifier)) add(specifier.text);
      else problems.push(`Nonliteral dynamic import: ${from}`);
    }
    if (ts.isIdentifier(node) && (node.text === 'require' || node.text === 'createRequire')) {
      const parent = node.parent;
      if (
        (ts.isCallExpression(parent) && parent.expression === node) ||
        (ts.isImportSpecifier(parent) && (parent.propertyName ?? parent.name) === node) ||
        (ts.isVariableDeclaration(parent) && parent.initializer === node)
      )
        problems.push(`CommonJS loading is not allowed: ${from}`);
    }
    if (
      ts.isCallExpression(node) &&
      ((ts.isPropertyAccessExpression(node.expression) &&
        /^(?:require|createRequire)$/u.test(node.expression.name.text)) ||
        (ts.isElementAccessExpression(node.expression) &&
          ts.isStringLiteralLike(node.expression.argumentExpression) &&
          /^(?:require|createRequire)$/u.test(node.expression.argumentExpression.text)))
    )
      problems.push(`CommonJS loading is not allowed: ${from}`);
    ts.forEachChild(node, walk);
  }
  walk(source);
  return { edges, problems };
}

export async function checkArchitecture(): Promise<string[]> {
  const dirs = ['src', 'apps', 'agents', 'evals', 'tests', 'scripts', 'infra'];
  const files = (await Promise.all(dirs.map((dir) => collect(join(root, dir))))).flat();
  const names = new Set(files);
  const config = ts.readConfigFile(join(root, 'tsconfig.json'), (file) => ts.sys.readFile(file));
  if (config.error) return ['Unable to read architecture compiler options'];
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  if (parsed.errors.length) return ['Unable to parse architecture compiler options'];
  const cache = ts.createModuleResolutionCache(root, (name) => name, parsed.options);
  const edges: Edge[] = [];
  const problems: string[] = [];
  for (const file of files) {
    const source = ts.createSourceFile(
      file,
      await readFile(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    const inspected = inspectModuleSource(source, root, names, parsed.options, cache);
    edges.push(...inspected.edges);
    problems.push(...inspected.problems);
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
