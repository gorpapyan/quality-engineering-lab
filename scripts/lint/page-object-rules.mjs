import { relative, resolve, sep } from 'node:path';

import ts from 'typescript';

const playwrightDeclarations = /[/\\](?:playwright-core|playwright)[/\\]types[/\\]/u;
const projectRoot = resolve(import.meta.dirname, '../..');
const selectorFiles = new Set([
  'src/ui/common.selectors.ts',
  'src/domains/catalog/catalog.selectors.ts',
  'src/domains/orders/buyer.selectors.ts',
]);

function isSelectorFile(fileName) {
  return selectorFiles.has(relative(projectRoot, fileName).split(sep).join('/'));
}

function bagEntries(initializer) {
  if (!initializer || !ts.isAsExpression(initializer) || initializer.type.getText() !== 'const')
    return undefined;
  const object = initializer.expression;
  if (!ts.isObjectLiteralExpression(object) || object.properties.length === 0) return undefined;
  const entries = new Map();
  for (const property of object.properties) {
    if (
      !ts.isPropertyAssignment(property) ||
      !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) ||
      !ts.isStringLiteral(property.initializer) ||
      !property.initializer.text.trim() ||
      entries.has(property.name.text)
    )
      return undefined;
    entries.set(property.name.text, property.initializer.text);
  }
  return entries;
}

function selectorValue(checker, expression) {
  if (
    !ts.isPropertyAccessExpression(expression) ||
    expression.questionDotToken ||
    !ts.isIdentifier(expression.expression)
  )
    return undefined;
  const imported = checker.getSymbolAtLocation(expression.expression);
  const ref = imported?.declarations?.[0];
  if (
    imported?.declarations?.length !== 1 ||
    !ref ||
    !ts.isImportSpecifier(ref) ||
    ref.isTypeOnly ||
    ref.parent.parent.isTypeOnly
  )
    return undefined;

  const importDeclaration = ref.parent.parent.parent;
  if (!ts.isImportDeclaration(importDeclaration)) return undefined;
  const module = checker.getSymbolAtLocation(importDeclaration.moduleSpecifier);
  const target = checker.getAliasedSymbol(imported).valueDeclaration;
  if (
    !target ||
    !ts.isVariableDeclaration(target) ||
    !ts.isVariableDeclarationList(target.parent) ||
    (target.parent.flags & ts.NodeFlags.Const) === 0 ||
    !isSelectorFile(target.getSourceFile().fileName) ||
    !module?.declarations?.some((declaration) => declaration === target.getSourceFile())
  )
    return undefined;

  const value = bagEntries(target.initializer)?.get(expression.name.text);
  const type = checker.getTypeAtLocation(expression);
  return value !== undefined && type.isStringLiteral() && type.value === value ? value : undefined;
}

const locatorRoots = new Set(['Page', 'Frame', 'FrameLocator', 'Locator']);
const locatorQueries = new Set([
  'and',
  'or',
  'describe',
  'filter',
  'first',
  'last',
  'nth',
  'locator',
  'frameLocator',
  'contentFrame',
  'owner',
  'getByAltText',
  'getByLabel',
  'getByPlaceholder',
  'getByRole',
  'getByTestId',
  'getByText',
  'getByTitle',
]);

function playwrightSignature(declaration) {
  if (!declaration || !playwrightDeclarations.test(declaration.getSourceFile().fileName))
    return undefined;
  const owner = declaration.parent;
  if (!ts.isInterfaceDeclaration(owner) || !locatorRoots.has(owner.name.text)) return undefined;
  return {
    name: declaration.name?.getText(),
    takesSelector: declaration.parameters[0]?.name.getText() === 'selector',
  };
}

function takesSelector(signature) {
  return signature?.takesSelector || signature?.name?.startsWith('getBy');
}

function typeContext(context) {
  const { esTreeNodeToTSNodeMap, program } = context.sourceCode.parserServices ?? {};
  if (!esTreeNodeToTSNodeMap || !program)
    throw new Error('QE page-object lint requires TypeScript project services');
  const checker = program.getTypeChecker();
  return {
    type(node) {
      return checker.getTypeAtLocation(esTreeNodeToTSNodeMap.get(node));
    },
    playwrightCall(node) {
      return playwrightSignature(
        checker.getResolvedSignature(esTreeNodeToTSNodeMap.get(node))?.declaration,
      );
    },
    isSelectorMethodValue(node, key) {
      const mapped = esTreeNodeToTSNodeMap.get(node);
      const sourceType = checker.getTypeAtLocation(mapped);
      const property = key === undefined ? undefined : sourceType.getProperty(key);
      const type =
        key === undefined
          ? sourceType
          : property && checker.getTypeOfSymbolAtLocation(property, mapped);
      return Boolean(
        type &&
        checker
          .getNonNullableType(type)
          .getCallSignatures()
          .some((signature) => {
            const call = playwrightSignature(signature.declaration);
            return takesSelector(call) || call?.name === 'filter';
          }),
      );
    },
    method(node) {
      return this.playwrightCall(node)?.name;
    },
    selectorValue(node) {
      return selectorValue(checker, esTreeNodeToTSNodeMap.get(node));
    },
    selectorModule(node) {
      const file = esTreeNodeToTSNodeMap.get(node);
      if (!isSelectorFile(file.fileName)) return true;
      return (
        file.statements.length > 0 &&
        file.statements.every(
          (statement) =>
            ts.isVariableStatement(statement) &&
            statement.modifiers?.some(
              (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
            ) &&
            (statement.declarationList.flags & ts.NodeFlags.Const) !== 0 &&
            statement.declarationList.declarations.every(
              (declaration) =>
                ts.isIdentifier(declaration.name) && Boolean(bagEntries(declaration.initializer)),
            ),
        )
      );
    },
    hasType(type, name, seen = new Set()) {
      if (!type || seen.has(type)) return false;
      seen.add(type);
      const symbol = type.getSymbol();
      if (
        symbol?.name === name &&
        symbol.declarations?.some((declaration) =>
          playwrightDeclarations.test(declaration.getSourceFile().fileName),
        )
      )
        return true;
      if (type.isUnionOrIntersection())
        return type.types.some((part) => this.hasType(part, name, seen));
      return (
        name === 'ElementHandle' &&
        (type.objectFlags & ts.ObjectFlags.Reference) !== 0 &&
        checker.getTypeArguments(type).some((part) => this.hasType(part, name, seen))
      );
    },
  };
}

function physicalDescription(node) {
  const argument = node.arguments[0];
  const value =
    argument?.type === 'Literal'
      ? argument.value
      : argument?.type === 'TemplateLiteral' && argument.expressions.length === 0
        ? argument.quasis[0]?.value.cooked
        : undefined;
  return (
    typeof value === 'string' &&
    value.length >= 3 &&
    value.length <= 100 &&
    value.trim() === value &&
    /\p{L}/u.test(value) &&
    !/[\r\n\t]/u.test(value)
  );
}

function nextInChain(node) {
  const member = node.parent;
  const call = member?.parent;
  return member?.type === 'MemberExpression' &&
    member.object === node &&
    call?.type === 'CallExpression' &&
    call.callee === member
    ? call
    : undefined;
}

const describeLocator = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      missing:
        "End each meaningful Playwright Locator construction with .describe('business label').",
      label: 'Use a static, human-readable locator description (3–100 characters).',
    },
  },
  create(context) {
    const typed = typeContext(context);
    return {
      CallExpression(node) {
        const method = typed.method(node);
        if (method === 'describe') {
          if (!physicalDescription(node)) context.report({ node, messageId: 'label' });
          return;
        }
        if (!locatorQueries.has(method) || !typed.hasType(typed.type(node), 'Locator')) return;
        const next = nextInChain(node);
        if (next && locatorQueries.has(typed.method(next))) return;
        context.report({ node, messageId: 'missing' });
      },
    };
  },
};

function getter(node) {
  return (node.type === 'MethodDefinition' || node.type === 'Property') && node.kind === 'get';
}

const safePageObject = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      getter:
        'Getter must only return state or compose lazy locators. Move work to an explicit method.',
      handle: 'Do not cache an ElementHandle in a page object; retain a lazy Locator instead.',
      readonly: 'Declare cached Locator fields readonly.',
    },
  },
  create(context) {
    const typed = typeContext(context);
    function checkGetter(node) {
      if (context.sourceCode.getAncestors(node).some(getter))
        context.report({ node, messageId: 'getter' });
    }
    function checkField(node, definition) {
      const type = typed.type(definition);
      if (typed.hasType(type, 'ElementHandle')) context.report({ node, messageId: 'handle' });
      else if (typed.hasType(type, 'Locator') && !node.readonly)
        context.report({ node, messageId: 'readonly' });
    }
    return {
      PropertyDefinition(node) {
        checkField(node, node.key);
      },
      TSParameterProperty(node) {
        checkField(
          node,
          node.parameter.type === 'AssignmentPattern' ? node.parameter.left : node.parameter,
        );
      },
      CallExpression(node) {
        if (!locatorQueries.has(typed.method(node))) checkGetter(node);
      },
      AwaitExpression: checkGetter,
      NewExpression: checkGetter,
      UpdateExpression: checkGetter,
      UnaryExpression(node) {
        if (node.operator === 'delete') checkGetter(node);
      },
      AssignmentExpression(node) {
        checkGetter(node);
        if (
          node.left.type === 'MemberExpression' &&
          node.left.object.type === 'ThisExpression' &&
          typed.hasType(typed.type(node.right), 'ElementHandle')
        )
          context.report({ node, messageId: 'handle' });
      },
      ReturnStatement(node) {
        if (
          node.argument &&
          (typed.type(node.argument).getProperty('then') ||
            typed.hasType(typed.type(node.argument), 'ElementHandle'))
        )
          checkGetter(node);
      },
    };
  },
};

function onlyLocators(typed, type) {
  return type.isUnion()
    ? type.types.every((part) => onlyLocators(typed, part))
    : typed.hasType(type, 'Locator');
}

const rawAttributeSelector =
  /^(?:[a-z][a-z0-9-]*)?\[(?:data-[a-z][a-z0-9-]*|name|id)=(["'])[a-z0-9][a-z0-9_.:-]*\1\]$/iu;

const stableSelector = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      raw: 'Prefer role, label or test ID locators. Raw selectors must be approved constants using one stable attribute contract.',
    },
  },
  create(context) {
    const typed = typeContext(context);
    return {
      CallExpression(node) {
        const method = typed.method(node);
        if (method !== 'locator' && method !== 'frameLocator') return;
        const selector = node.arguments[0];
        if (!selector || selector.type === 'SpreadElement') {
          context.report({ node, messageId: 'raw' });
          return;
        }
        if (method === 'locator' && onlyLocators(typed, typed.type(selector))) return;
        const value = typed.selectorValue(selector);
        if (value === undefined || !rawAttributeSelector.test(value))
          context.report({ node: selector, messageId: 'raw' });
      },
    };
  },
};

const centralizedSelector = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      source: 'Use a direct imported selector constant from an approved selector module.',
      extraction: 'Call typed Playwright selector methods directly; do not extract or bind them.',
      options:
        'Use explicit locator options without spreads, computed keys, or indirect selector values.',
      exact: 'Use exact: true for semantic string matching; do not rely on substring matches.',
      module:
        'Selector modules must contain only exported const bags of literal, nonempty strings.',
    },
  },
  create(context) {
    const typed = typeContext(context);
    function requireConstant(node, fallback) {
      if (!node || node.type === 'SpreadElement' || typed.selectorValue(node) === undefined)
        context.report({ node: node ?? fallback, messageId: 'source' });
    }
    function options(node, keys, requireExact = false, fallback = node) {
      if (!node) {
        if (requireExact) context.report({ node: fallback, messageId: 'exact' });
        return;
      }
      if (node.type !== 'ObjectExpression') {
        context.report({ node, messageId: 'options' });
        return;
      }
      const seen = new Set();
      let exact = false;
      for (const property of node.properties) {
        if (
          property.type !== 'Property' ||
          property.computed ||
          property.kind !== 'init' ||
          property.method
        ) {
          context.report({ node: property, messageId: 'options' });
          continue;
        }
        const key = property.key.type === 'Identifier' ? property.key.name : property.key.value;
        if (typeof key !== 'string' || seen.has(key)) {
          context.report({ node: property, messageId: 'options' });
          continue;
        }
        seen.add(key);
        if (keys.has(key)) requireConstant(property.value, property);
        if (key === 'exact')
          exact = property.value.type === 'Literal' && property.value.value === true;
      }
      if ((requireExact || (keys === accessibleName && seen.has('name'))) && !exact)
        context.report({ node, messageId: 'exact' });
    }
    const textFilters = new Set(['hasText', 'hasNotText']);
    const accessibleName = new Set(['name']);
    const noSelectorOptions = new Set();
    const exactTextMethods = new Set([
      'getByAltText',
      'getByLabel',
      'getByPlaceholder',
      'getByText',
      'getByTitle',
    ]);
    function checkDestructuredMethods(pattern, receiver) {
      if (pattern.type !== 'ObjectPattern' || !receiver) return;
      for (const property of pattern.properties) {
        if (property.type !== 'Property') continue;
        const key =
          property.key.type === 'Identifier' && !property.computed
            ? property.key.name
            : typed.type(property.key).isStringLiteral()
              ? typed.type(property.key).value
              : undefined;
        if (typeof key === 'string' && typed.isSelectorMethodValue(receiver, key))
          context.report({ node: property, messageId: 'extraction' });
      }
    }
    return {
      Program(node) {
        if (!typed.selectorModule(node)) context.report({ node, messageId: 'module' });
      },
      MemberExpression(node) {
        if (node.parent?.type === 'CallExpression' && node.parent.callee === node) return;
        if (typed.isSelectorMethodValue(node)) context.report({ node, messageId: 'extraction' });
      },
      VariableDeclarator(node) {
        checkDestructuredMethods(node.id, node.init);
      },
      AssignmentExpression(node) {
        checkDestructuredMethods(node.left, node.right);
      },
      CallExpression(node) {
        const method = typed.playwrightCall(node);
        if (!method) return;
        const [first, second] = node.arguments;
        if (takesSelector(method)) {
          if (!(
            method.name === 'locator' &&
            first &&
            first.type !== 'SpreadElement' &&
            onlyLocators(typed, typed.type(first))
          ))
            requireConstant(first, node);
        }
        if (method.name === 'getByRole') options(second, accessibleName);
        else if (method.name === 'locator') options(second, textFilters);
        else if (method.name === 'filter') options(first, textFilters);
        else if (exactTextMethods.has(method.name)) options(second, noSelectorOptions, true, node);
      },
    };
  },
};

const pagePlugin = {
  rules: {
    'describe-locator': describeLocator,
    'safe-page-object': safePageObject,
    'stable-selector': stableSelector,
    'centralized-selector': centralizedSelector,
  },
};

const pageObjectLint = {
  files: ['src/**/*.page.ts', 'src/**/*.component.ts'],
  plugins: { 'qe-page': pagePlugin },
  rules: {
    'qe-page/describe-locator': 'error',
    'qe-page/safe-page-object': 'error',
    'qe-page/stable-selector': 'error',
  },
};

const selectorLint = {
  files: ['src/**/*.ts', 'tests/ui/**/*.ts', 'tests/journeys/**/*.ts'],
  linterOptions: { noInlineConfig: true },
  plugins: { 'qe-page': pagePlugin },
  rules: { 'qe-page/centralized-selector': 'error' },
};

export default [pageObjectLint, selectorLint];
