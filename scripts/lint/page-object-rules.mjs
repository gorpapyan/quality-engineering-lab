import ts from 'typescript';

const playwrightDeclarations = /[/\\](?:playwright-core|playwright)[/\\]types[/\\]/u;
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

function typeContext(context) {
  const { esTreeNodeToTSNodeMap, program } = context.sourceCode.parserServices ?? {};
  if (!esTreeNodeToTSNodeMap || !program)
    throw new Error('QE page-object lint requires TypeScript project services');
  const checker = program.getTypeChecker();
  return {
    type(node) {
      return checker.getTypeAtLocation(esTreeNodeToTSNodeMap.get(node));
    },
    method(node) {
      const declaration = checker.getResolvedSignature(
        esTreeNodeToTSNodeMap.get(node),
      )?.declaration;
      if (!declaration || !playwrightDeclarations.test(declaration.getSourceFile().fileName))
        return undefined;
      const owner = declaration.parent;
      if (!ts.isInterfaceDeclaration(owner) || !locatorRoots.has(owner.name.text)) return undefined;
      return declaration.name?.getText();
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

const rawAttributeSelector =
  /^(?:[a-z][a-z0-9-]*)?\[(?:data-[a-z][a-z0-9-]*|name|id)=(["'])[a-z0-9][a-z0-9_.:-]*\1\]$/iu;

const stableSelector = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      raw: 'Prefer role, label or test ID locators. Raw selectors must be static, single stable attribute contracts.',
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
        const type = typed.type(selector);
        if (typed.hasType(type, 'Locator')) return;
        if (!type.isStringLiteral() || !rawAttributeSelector.test(type.value))
          context.report({ node: selector, messageId: 'raw' });
      },
    };
  },
};

const pageObjectLint = {
  files: ['src/**/*.page.ts', 'src/**/*.component.ts'],
  plugins: {
    'qe-page': {
      rules: {
        'describe-locator': describeLocator,
        'safe-page-object': safePageObject,
        'stable-selector': stableSelector,
      },
    },
  },
  rules: {
    'qe-page/describe-locator': 'error',
    'qe-page/safe-page-object': 'error',
    'qe-page/stable-selector': 'error',
  },
};

export default pageObjectLint;
