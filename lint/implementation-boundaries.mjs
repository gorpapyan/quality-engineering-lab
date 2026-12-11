import { resolve } from 'node:path';

import ts from 'typescript';

const fixturePath = resolve(import.meta.dirname, '../src/fixtures/test.fixture.ts');
const playwrightTypes = /[/\\](?:playwright|playwright-core)[/\\]types[/\\]/u;
const unavailable = /^(?:@playwright\/test|playwright(?:-core)?)(?:\/|$)/u;
const assertionModule =
  /^(?:node:)?assert(?:\/strict)?$|^(?:chai|expect|vitest|@jest\/globals)(?:\/|$)/u;
const rawNetwork =
  /^(?:node:)?(?:https?|http2|net|tls|dgram)(?:\/|$)|^(?:undici|axios|node-fetch|got|ky|superagent)(?:\/|$)/u;

function setup(context) {
  const { program, esTreeNodeToTSNodeMap } = context.sourceCode.parserServices;
  const checker = program.getTypeChecker();
  const mapped = (node) => esTreeNodeToTSNodeMap.get(node);
  return { checker, mapped };
}

function resolvedSymbol(checker, node) {
  const symbol = checker.getSymbolAtLocation(node);
  return symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0
    ? checker.getAliasedSymbol(symbol)
    : symbol;
}

function declaredInPlaywright(declaration) {
  return Boolean(declaration && playwrightTypes.test(declaration.getSourceFile().fileName));
}

function ownerName(declaration) {
  const parent = declaration?.parent;
  if (!parent) return undefined;
  if (ts.isInterfaceDeclaration(parent)) return parent.name.text;
  if (ts.isTypeLiteralNode(parent) && ts.isTypeAliasDeclaration(parent.parent))
    return parent.parent.name.text;
  return undefined;
}

function moduleText(node) {
  if (node.type === 'ImportExpression')
    return node.source.type === 'Literal' ? node.source.value : undefined;
  return node.source?.value;
}

function isFixture(checker, callee) {
  while (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee))
    callee = callee.expression;
  if (!ts.isIdentifier(callee)) return false;
  const declaration = checker.getSymbolAtLocation(callee)?.declarations?.[0];
  if (
    !declaration ||
    !ts.isImportSpecifier(declaration) ||
    (declaration.propertyName ?? declaration.name).text !== 'test'
  )
    return false;
  const module = declaration.parent.parent.parent;
  if (!ts.isImportDeclaration(module)) return false;
  return (
    checker
      .getSymbolAtLocation(module.moduleSpecifier)
      ?.declarations?.some((item) => resolve(item.getSourceFile().fileName) === fixturePath) ===
      true &&
    resolvedSymbol(checker, callee)?.declarations?.some(
      (item) => resolve(item.getSourceFile().fileName) === fixturePath,
    ) === true
  );
}

const testFixture = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      import:
        'Import business-test runtime APIs from the checked-in test fixture rather than Playwright directly.',
      registration:
        'Register business tests using the named test export from src/fixtures/test.fixture.ts.',
    },
  },
  create(context) {
    const { checker, mapped } = setup(context);
    function checkModule(node) {
      const source = moduleText(node);
      if (
        node.importKind !== 'type' &&
        node.exportKind !== 'type' &&
        typeof source === 'string' &&
        unavailable.test(source) &&
        !(
          node.type === 'ImportDeclaration' &&
          node.specifiers.length > 0 &&
          node.specifiers.every((item) => item.importKind === 'type')
        )
      )
        context.report({ node, messageId: 'import' });
    }
    return {
      ImportDeclaration: checkModule,
      ImportExpression: checkModule,
      ExportNamedDeclaration: checkModule,
      ExportAllDeclaration: checkModule,
      CallExpression(node) {
        const call = mapped(node);
        const declaration = checker.getResolvedSignature(call)?.declaration;
        if (
          declaredInPlaywright(declaration) &&
          ownerName(declaration) === 'TestType' &&
          !isFixture(checker, call.expression)
        )
          context.report({ node, messageId: 'registration' });
      },
    };
  },
};

const clientTransport = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      module: 'Domain clients must use the fixture-provided Transport, not a raw HTTP dependency.',
      operation: 'Send domain requests using the injected Transport instead of a raw request API.',
    },
  },
  create(context) {
    const { checker, mapped } = setup(context);
    function checkModule(node) {
      const source = moduleText(node);
      if (typeof source === 'string' && (unavailable.test(source) || rawNetwork.test(source)))
        context.report({ node, messageId: 'module' });
    }
    return {
      ImportDeclaration: checkModule,
      ImportExpression: checkModule,
      ExportNamedDeclaration: checkModule,
      ExportAllDeclaration: checkModule,
      CallExpression(node) {
        const call = mapped(node);
        const declaration = checker.getResolvedSignature(call)?.declaration;
        const owner = ownerName(declaration);
        if (
          declaredInPlaywright(declaration) &&
          (owner === 'APIRequest' || owner === 'APIRequestContext')
        )
          context.report({ node, messageId: 'operation' });
      },
      ':matches(Identifier, MemberExpression)'(node) {
        // Inspect actual global declarations, not application methods named fetch.
        const item = mapped(node);
        if (
          node.type === 'Identifier' &&
          node.parent.type === 'MemberExpression' &&
          node.parent.property === node &&
          !node.parent.computed
        )
          return;
        const symbol =
          resolvedSymbol(checker, item) ??
          (ts.isPropertyAccessExpression(item)
            ? resolvedSymbol(checker, item.name)
            : ts.isElementAccessExpression(item) && ts.isStringLiteralLike(item.argumentExpression)
              ? checker.getTypeAtLocation(item.expression).getProperty(item.argumentExpression.text)
              : undefined);
        if (
          symbol &&
          /^(?:fetch|XMLHttpRequest|WebSocket|EventSource)$/u.test(symbol.name) &&
          symbol.declarations?.some((declaration) =>
            /[/\\](?:lib\.dom\.d\.ts|@types[/\\]node[/\\]web-globals[/\\]fetch\.d\.ts)$/u.test(
              declaration.getSourceFile().fileName,
            ),
          )
        )
          context.report({ node, messageId: 'operation' });
      },
    };
  },
};

const assertionsInTests = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      assertion:
        'Keep business assertions in the spec; helpers may return observations or validate their own invariants.',
    },
  },
  create(context) {
    const { checker, mapped } = setup(context);
    function checkModule(node) {
      const source = moduleText(node);
      if (typeof source === 'string' && assertionModule.test(source))
        context.report({ node, messageId: 'assertion' });
    }
    return {
      ImportDeclaration: checkModule,
      ImportExpression: checkModule,
      ExportNamedDeclaration: checkModule,
      ExportAllDeclaration: checkModule,
      ':matches(Identifier, MemberExpression)'(node) {
        const item = mapped(node);
        if (
          node.type === 'Identifier' &&
          node.parent.type === 'MemberExpression' &&
          node.parent.property === node &&
          !node.parent.computed
        )
          return;
        const symbol =
          resolvedSymbol(checker, item) ??
          (ts.isPropertyAccessExpression(item)
            ? resolvedSymbol(checker, item.name)
            : ts.isElementAccessExpression(item) && ts.isStringLiteralLike(item.argumentExpression)
              ? checker.getTypeAtLocation(item.expression).getProperty(item.argumentExpression.text)
              : undefined);
        if (symbol?.name === 'expect' && symbol.declarations?.some(declaredInPlaywright))
          context.report({ node, messageId: 'assertion' });
      },
    };
  },
};

const endpointFactoryPath = resolve(import.meta.dirname, '../src/core/endpoint.ts');

function staticEndpointString(checker, expression) {
  if (!expression) return false;
  if (ts.isStringLiteral(expression)) return Boolean(expression.text);
  if (!ts.isIdentifier(expression)) return false;
  const declaration = checker.getSymbolAtLocation(expression)?.valueDeclaration;
  if (
    !declaration ||
    !ts.isVariableDeclaration(declaration) ||
    (declaration.parent.flags & ts.NodeFlags.Const) === 0 ||
    !ts.isVariableStatement(declaration.parent.parent) ||
    !ts.isSourceFile(declaration.parent.parent.parent) ||
    declaration.getSourceFile() !== expression.getSourceFile()
  )
    return false;
  const initializer = declaration.initializer;
  return Boolean(
    initializer &&
    (ts.isStringLiteral(initializer) ||
      (ts.isAsExpression(initializer) &&
        initializer.type.getText() === 'const' &&
        ts.isStringLiteral(initializer.expression))),
  );
}

const endpointOwnership = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      owner: 'Only named domain endpoint modules may declare endpoint contracts.',
      declaration: 'Declare the endpoint with a direct call and static method and route strings.',
    },
  },
  create(context) {
    const { checker, mapped } = setup(context);
    const owner = /[/\\]src[/\\]domains[/\\][^/\\]+[/\\][^/\\]+\.endpoints\.ts$/u.test(
      context.filename,
    );
    if (resolve(context.filename) === endpointFactoryPath) return {};
    return {
      ':matches(Identifier, MemberExpression)'(node) {
        if (
          node.type === 'Identifier' &&
          node.parent.type === 'MemberExpression' &&
          node.parent.property === node &&
          !node.parent.computed
        )
          return;
        if (
          node.type === 'Identifier' &&
          node.parent.type === 'ImportSpecifier' &&
          node.parent.local !== node
        )
          return;
        const item = mapped(node);
        const symbol = resolvedSymbol(checker, item);
        if (
          symbol?.name !== 'defineEndpoint' ||
          !symbol.declarations?.some(
            (declaration) => resolve(declaration.getSourceFile().fileName) === endpointFactoryPath,
          )
        )
          return;
        if (!owner) {
          context.report({ node, messageId: 'owner' });
          return;
        }
        if (ts.isIdentifier(item) && ts.isImportSpecifier(item.parent)) return;
        const call = item.parent;
        if (
          !ts.isCallExpression(call) ||
          call.expression !== item ||
          call.arguments.length !== 2 ||
          call.arguments.some((argument) => !staticEndpointString(checker, argument))
        )
          context.report({ node, messageId: 'declaration' });
      },
    };
  },
};

const plugin = {
  rules: {
    'business-fixture': testFixture,
    'domain-transport': clientTransport,
    'assertions-in-specs': assertionsInTests,
    'endpoint-ownership': endpointOwnership,
  },
};

export default [
  {
    files: ['src/**/*.ts'],
    linterOptions: { noInlineConfig: true },
    plugins: { 'qe-boundary': plugin },
    rules: { 'qe-boundary/endpoint-ownership': 'error' },
  },
  {
    files: ['tests/{api,contracts,ui,journeys}/**/*.spec.ts'],
    linterOptions: { noInlineConfig: true },
    plugins: { 'qe-boundary': plugin },
    rules: { 'qe-boundary/business-fixture': 'error' },
  },
  {
    files: ['src/domains/**/*.client.ts'],
    linterOptions: { noInlineConfig: true },
    plugins: { 'qe-boundary': plugin },
    rules: { 'qe-boundary/domain-transport': 'error' },
  },
  {
    files: ['src/workflows/**/*.ts', 'src/domains/**/*.{page,component}.ts'],
    linterOptions: { noInlineConfig: true },
    plugins: { 'qe-boundary': plugin },
    rules: { 'qe-boundary/assertions-in-specs': 'error' },
  },
];
