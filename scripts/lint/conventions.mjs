import { isBuiltin } from 'node:module';
import { relative, resolve, sep } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const kebab = '[a-z][a-z0-9]*(?:-[a-z0-9]+)*';
const fileName = new RegExp(`^${kebab}(?:\\.${kebab})?\\.ts$`, 'u');
const domainFile = new RegExp(
  `^${kebab}\\.(?:client|page|component|schema|selectors|endpoints?)\\.ts$`,
  'u',
);
const specFile = new RegExp(`^${kebab}\\.spec\\.ts$`, 'u');
const camelCase = /^[a-z][a-zA-Z0-9]*$/u;
const pascalCase = /^[A-Z][a-zA-Z0-9]*$/u;
const uppercase = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/u;

function fixedValue(node) {
  switch (node?.type) {
    case 'Literal':
      return node.regex === undefined;
    case 'TSAsExpression':
      return (
        node.typeAnnotation.type === 'TSTypeReference' &&
        node.typeAnnotation.typeName.type === 'Identifier' &&
        node.typeAnnotation.typeName.name === 'const' &&
        fixedValue(node.expression)
      );
    case 'TemplateLiteral':
      return node.expressions.length === 0;
    case 'UnaryExpression':
      return ['-', '+'].includes(node.operator) && fixedValue(node.argument);
    case 'ArrayExpression':
      return node.elements.every(fixedValue);
    case 'ObjectExpression':
      return node.properties.every(
        (property) =>
          property.type === 'Property' &&
          property.kind === 'init' &&
          !property.computed &&
          !property.method &&
          !property.shorthand &&
          fixedValue(property.value),
      );
    default:
      return false;
  }
}

const names = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      file: 'Use lower-kebab-case and the expected role suffix for this file.',
      type: 'Use PascalCase for locally declared types and classes.',
      value: 'Use camelCase for locally declared functions and variables.',
      fixed: 'Reserve UPPER_CASE for module-level const declarations with fixed literal values.',
    },
  },
  create(context) {
    const path = relative(root, context.filename).split(sep).join('/');
    const name = path.split('/').at(-1);
    function named(node, format, messageId) {
      if (node?.type === 'Identifier' && !format.test(node.name))
        context.report({ node, messageId });
    }
    function checkType(node) {
      named(node.id, pascalCase, 'type');
    }
    return {
      Program(node) {
        const expected = path.startsWith('tests/')
          ? specFile
          : path.startsWith('src/domains/')
            ? domainFile
            : fileName;
        const workflow = path.startsWith('src/workflows/') && !name.endsWith('.workflow.ts');
        const factory = path.startsWith('src/data/') && !name.endsWith('.factory.ts');
        const sharedUi = path.startsWith('src/ui/') && !name.endsWith('.selectors.ts');
        if (!expected.test(name) || workflow || factory || sharedUi)
          context.report({ node, loc: { line: 1, column: 0 }, messageId: 'file' });
      },
      ClassDeclaration: checkType,
      ClassExpression: checkType,
      TSTypeAliasDeclaration: checkType,
      TSInterfaceDeclaration: checkType,
      TSEnumDeclaration: checkType,
      FunctionDeclaration(node) {
        named(node.id, camelCase, 'value');
      },
      FunctionExpression(node) {
        named(node.id, camelCase, 'value');
      },
      VariableDeclarator(node) {
        if (node.id.type !== 'Identifier' || camelCase.test(node.id.name)) return;
        if (!uppercase.test(node.id.name)) {
          context.report({ node: node.id, messageId: 'value' });
          return;
        }
        const declaration = node.parent;
        const owner = declaration.parent;
        const top =
          owner.type === 'Program' ||
          (owner.parent?.type === 'Program' && owner.type === 'ExportNamedDeclaration');
        // Object/array initializers need an explicit readonly literal contract.
        const initializer = node.init;
        const immutable =
          initializer?.type !== 'ObjectExpression' && initializer?.type !== 'ArrayExpression';
        if (declaration.kind !== 'const' || !top || !immutable || !fixedValue(initializer))
          context.report({ node: node.id, messageId: 'fixed' });
      },
    };
  },
};

function importGroup(specifier) {
  if (isBuiltin(specifier)) return 0;
  if (specifier.startsWith('.') || specifier.startsWith('#')) return 2;
  return 1;
}

const imports = {
  meta: {
    type: 'layout',
    fixable: 'whitespace',
    schema: [],
    messages: {
      order: 'Group imports in this order: Node built-ins, third-party packages, local modules.',
      gap: 'Use one blank line between different import groups and none within a group.',
    },
  },
  create(context) {
    const source = context.sourceCode;
    return {
      Program(node) {
        let previous;
        let largest = -1;
        for (const item of node.body) {
          if (item.type !== 'ImportDeclaration' || item.specifiers.length === 0) {
            // A bare import may execute setup. Never move it or suggest crossing it.
            previous = undefined;
            largest = -1;
            continue;
          }
          const group = importGroup(item.source.value);
          if (group < largest) context.report({ node: item, messageId: 'order' });
          largest = Math.max(group, largest);
          if (previous) {
            const end = previous.range[1];
            const start = item.range[0];
            const gap = source.text.slice(end, start);
            if (/^\s*$/u.test(gap)) {
              const newline = gap.includes('\r\n') ? '\r\n' : '\n';
              const expected =
                importGroup(previous.source.value) === group ? newline : newline.repeat(2);
              if (gap !== expected)
                context.report({
                  node: item,
                  messageId: 'gap',
                  fix: (fixer) => fixer.replaceTextRange([end, start], expected),
                });
            }
          }
          previous = item;
        }
      },
    };
  },
};

export default {
  files: ['src/**/*.ts', 'tests/{api,contracts,ui,journeys}/**/*.spec.ts'],
  plugins: { 'qe-conventions': { rules: { names, imports } } },
  rules: { 'qe-conventions/names': 'error', 'qe-conventions/imports': 'error' },
};
