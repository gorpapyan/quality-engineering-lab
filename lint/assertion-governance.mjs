import ts from 'typescript';

const playwrightTypes = /[/\\](?:playwright|playwright-core)[/\\]types[/\\]/u;
const snapshots = new Set([
  'allInnerTexts',
  'allTextContents',
  'ariaSnapshot',
  'count',
  'getAttribute',
  'innerHTML',
  'innerText',
  'inputValue',
  'isChecked',
  'isDisabled',
  'isEditable',
  'isEnabled',
  'isHidden',
  'isVisible',
  'textContent',
]);
const retryable = new Set(['LocatorAssertions', 'PageAssertions', 'APIResponseAssertions']);
const identityMatchers = new Set(['toBe', 'toEqual', 'toStrictEqual', 'toMatchObject']);
const numericMatchers = new Set([
  'toBeCloseTo',
  'toBeGreaterThan',
  'toBeGreaterThanOrEqual',
  'toBeLessThan',
  'toBeLessThanOrEqual',
]);
const scenarioInputName = /^(?:priceInCents|failedDeliveries)$/u;
const timeoutName = /(?:timeout|budget)(?:Ms|Millis|Milliseconds)?$/iu;

function owner(declaration) {
  if (!declaration || !playwrightTypes.test(declaration.getSourceFile().fileName)) return undefined;
  let parent = declaration.parent;
  while (
    ts.isPropertySignature(parent) ||
    ts.isTypeLiteralNode(parent) ||
    ts.isIntersectionTypeNode(parent) ||
    ts.isParenthesizedTypeNode(parent)
  )
    parent = parent.parent;
  if (ts.isInterfaceDeclaration(parent) || ts.isTypeAliasDeclaration(parent))
    return parent.name.text;
  return undefined;
}

function unwrap(node) {
  while (
    node &&
    (ts.isAwaitExpression(node) ||
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression(node))
  )
    node = node.expression;
  return node;
}

function member(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression))
    return node.argumentExpression.text;
  return undefined;
}

function receiver(node) {
  return ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)
    ? node.expression
    : undefined;
}

function propertyName(name) {
  if (!name) return undefined;
  if (ts.isComputedPropertyName(name)) return propertyName(name.expression);
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined;
}

function signatureName(declaration) {
  const parent = declaration?.parent;
  const property = parent && ts.isTypeLiteralNode(parent) ? parent.parent : parent;
  return propertyName(
    declaration?.name ?? (property && ts.isPropertySignature(property) ? property.name : undefined),
  );
}

function isNumberLiteral(node) {
  node = unwrap(node);
  return Boolean(
    node &&
    (ts.isNumericLiteral(node) ||
      (ts.isPrefixUnaryExpression(node) &&
        [ts.SyntaxKind.MinusToken, ts.SyntaxKind.PlusToken].includes(node.operator) &&
        ts.isNumericLiteral(node.operand))),
  );
}

const governance = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      snapshot:
        'Assert on the Locator with a web-first matcher. For text/attribute extraction validated as data, first await a web-first assertion on that same Locator.',
      locator: 'Use a Playwright web-first matcher directly on this Locator or Page.',
      tautology:
        'This assertion compares constants or the same observation; use an independent expectation.',
      weak: 'This matcher cannot establish the observed behavior. Assert the specific expected value or state.',
      soft: 'Business assertions must fail the test immediately; soft assertions are not allowed.',
      excluded: 'Business coverage may not be skipped, marked fixme, or expected to fail.',
      timeout: 'Use a named, reviewed timeout budget instead of an inline number.',
      threshold: 'Use a named expected value or policy budget for this numeric business assertion.',
      input: 'Name the arranged business input instead of passing an unexplained numeric literal.',
      swallowed:
        'Do not catch a business assertion failure unless the original failure is rethrown.',
    },
  },
  create(context) {
    const { program, esTreeNodeToTSNodeMap } = context.sourceCode.parserServices;
    const checker = program.getTypeChecker();
    const mapped = (node) => esTreeNodeToTSNodeMap.get(node);
    const symbol = (node) => checker.getSymbolAtLocation(node);
    const signature = (call) => checker.getResolvedSignature(call)?.declaration;
    const declaration = (node) => symbol(node)?.valueDeclaration;

    function constInitializer(node) {
      const value = declaration(node);
      return value &&
        ts.isVariableDeclaration(value) &&
        (value.parent.flags & ts.NodeFlags.Const) !== 0
        ? value.initializer
        : undefined;
    }

    function immutableAlias(node, depth = 0) {
      node = unwrap(node);
      if (!node || depth > 10 || !ts.isIdentifier(node)) return node;
      const init = constInitializer(node);
      return init ? immutableAlias(init, depth + 1) : node;
    }

    function sameValue(a, b, depth = 0) {
      a = immutableAlias(a);
      b = immutableAlias(b);
      if (!a || !b || depth > 10) return false;
      if (a === b) return true;
      if (ts.isIdentifier(a) && ts.isIdentifier(b))
        return Boolean(symbol(a) && symbol(a) === symbol(b));
      const aBase = receiver(a);
      const bBase = receiver(b);
      return Boolean(
        aBase &&
        bBase &&
        member(a) !== undefined &&
        member(a) === member(b) &&
        sameValue(aBase, bBase, depth + 1),
      );
    }

    function startOfAssertion(node, depth = 0) {
      node = immutableAlias(node);
      if (!node || depth > 10) return undefined;
      if (ts.isCallExpression(node)) {
        const declarationNode = signature(node);
        if (owner(declarationNode) === 'Expect') {
          const name = signatureName(declarationNode);
          if (name === undefined || name === 'poll')
            return { actual: node.arguments[0], poll: name === 'poll' };
        }
      }
      const base = receiver(node);
      return base ? startOfAssertion(base, depth + 1) : undefined;
    }

    function methodIs(node, name, role) {
      const property = symbol(ts.isPropertyAccessExpression(node) ? node.name : node);
      return (
        property?.declarations?.some(
          (item) => owner(item) === role && propertyName(item.name) === name,
        ) ??
        (member(node) === name &&
          checker
            .getTypeAtLocation(receiver(node) ?? node)
            .getProperty(name)
            ?.declarations?.some((item) => owner(item) === role))
      );
    }

    function simpleReturn(node) {
      if (!node) return undefined;
      if (ts.isArrowFunction(node) && !ts.isBlock(node.body)) return node.body;
      if (!(
        ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isArrowFunction(node)
      ))
        return undefined;
      const statement = node.body?.statements?.at(-1);
      return statement && ts.isReturnStatement(statement) ? statement.expression : undefined;
    }

    function readSnapshot(node, seen = new Set(), depth = 0) {
      node = immutableAlias(node);
      if (!node || seen.has(node) || depth > 14) return undefined;
      seen.add(node);
      const next = (item) => readSnapshot(item, seen, depth + 1);
      if (ts.isCallExpression(node)) {
        const method = signature(node);
        const name = signatureName(method);
        const base = receiver(node.expression);
        if (base && owner(method) === 'Locator' && snapshots.has(name))
          return { locator: base, read: node, name };
        if (ts.isIdentifier(node.expression)) {
          const implementation = declaration(node.expression);
          const body = simpleReturn(constInitializer(node.expression) ?? implementation);
          if (body) return next(body);
          if (
            ['Boolean', 'Number', 'String', 'parseFloat', 'parseInt'].includes(node.expression.text)
          )
            return next(node.arguments[0]);
        }
        // Scalar derivations (trim, length, map, etc.) retain snapshot provenance. Arguments
        // to a separate business observation, e.g. api.getOrder(extractedId), do not.
        return next(base);
      }
      if (ts.isBinaryExpression(node)) return next(node.left) ?? next(node.right);
      if (ts.isPrefixUnaryExpression(node)) return next(node.operand);
      if (ts.isObjectLiteralExpression(node)) {
        for (const property of node.properties) {
          if (ts.isPropertyAssignment(property) || ts.isSpreadAssignment(property)) {
            const value = next(
              ts.isPropertyAssignment(property) ? property.initializer : property.expression,
            );
            if (value) return value;
          }
          if (ts.isShorthandPropertyAssignment(property)) {
            const value = checker.getShorthandAssignmentValueSymbol(property)?.valueDeclaration;
            if (
              value &&
              ts.isVariableDeclaration(value) &&
              (value.parent.flags & ts.NodeFlags.Const) !== 0
            ) {
              const snapshot = next(value.initializer);
              if (snapshot) return snapshot;
            }
          }
        }
      }
      if (ts.isConditionalExpression(node)) return next(node.whenTrue) ?? next(node.whenFalse);
      if (ts.isArrayLiteralExpression(node) || ts.isTemplateExpression(node))
        return (
          ts.isArrayLiteralExpression(node)
            ? node.elements
            : node.templateSpans.map((item) => item.expression)
        )
          .map(next)
          .find(Boolean);
      return next(receiver(node));
    }

    function guardedExtraction(snapshot) {
      if (!['getAttribute', 'innerText', 'inputValue', 'textContent'].includes(snapshot.name))
        return false;
      let statement = snapshot.read;
      while (statement.parent && !ts.isBlock(statement.parent)) statement = statement.parent;
      const block = statement.parent;
      if (!block || !ts.isBlock(block)) return false;
      // A guard must directly precede extraction (apart from siblings in the same const statement).
      // Responsive selectors and guard ordering are intentionally lexical, not interprocedural.
      const previous = block.statements[block.statements.indexOf(statement) - 1];
      if (
        !previous ||
        !ts.isExpressionStatement(previous) ||
        !ts.isAwaitExpression(previous.expression)
      )
        return false;
      const call = unwrap(previous.expression);
      if (!call || !ts.isCallExpression(call) || owner(signature(call)) !== 'LocatorAssertions')
        return false;
      const guard = signatureName(signature(call));
      const validForRead =
        guard === 'toBeVisible' ||
        (snapshot.name === 'getAttribute' && guard === 'toHaveAttribute') ||
        (snapshot.name === 'inputValue' && guard === 'toHaveValue') ||
        (['innerText', 'textContent'].includes(snapshot.name) &&
          ['toHaveText', 'toContainText'].includes(guard));
      const chain = receiver(call.expression);
      if (!validForRead || !chain || member(chain) === 'not') return false;
      const assertion = startOfAssertion(receiver(call.expression));
      return sameValue(assertion?.actual, snapshot.locator);
    }

    function typeHas(node, targets) {
      if (!node) return false;
      const type = checker.getTypeAtLocation(node);
      return (type.isUnion() ? type.types : [type]).some((part) => {
        const typeSymbol = part.getSymbol();
        return (
          targets.includes(typeSymbol?.name) &&
          typeSymbol?.declarations?.some((item) =>
            playwrightTypes.test(item.getSourceFile().fileName),
          )
        );
      });
    }

    function literal(node) {
      node = immutableAlias(node);
      return Boolean(
        node &&
        (ts.isStringLiteralLike(node) ||
          isNumberLiteral(node) ||
          [
            ts.SyntaxKind.TrueKeyword,
            ts.SyntaxKind.FalseKeyword,
            ts.SyntaxKind.NullKeyword,
          ].includes(node.kind)),
      );
    }

    function checkMatchers(node, call, method, matcher) {
      const assertion = startOfAssertion(receiver(call.expression));
      if (!assertion || !assertion.actual) return;
      const actual = assertion.poll
        ? simpleReturn(immutableAlias(assertion.actual))
        : assertion.actual;
      const expected = call.arguments[0];
      const got = immutableAlias(actual);
      const wanted = immutableAlias(expected);
      const report = (messageId) => context.report({ node, messageId });
      // A catch surrounding the assertion must not convert a failure into a passing test.
      // A finally-only cleanup is fine; preserve explicit rethrow of the original exception.
      for (
        let child = call, parent = child.parent;
        parent;
        child = parent, parent = parent.parent
      ) {
        if (ts.isTryStatement(parent) && child === parent.tryBlock && parent.catchClause) {
          const clause = parent.catchClause;
          const statements = clause.block.statements;
          const thrown =
            statements.length === 1 && ts.isThrowStatement(statements[0])
              ? statements[0].expression
              : undefined;
          if (
            !thrown ||
            !clause.variableDeclaration ||
            !sameValue(thrown, clause.variableDeclaration.name)
          )
            report('swallowed');
        }
      }
      if (!retryable.has(owner(method)) && typeHas(actual, ['Locator', 'Page'])) report('locator');
      const snapshot = readSnapshot(actual);
      const snapshotExpected = readSnapshot(expected);
      if (
        (snapshot && !(matcher === 'toMatch' && guardedExtraction(snapshot))) ||
        (snapshotExpected && !guardedExtraction(snapshotExpected))
      )
        report('snapshot');
      if (
        literal(actual) ||
        (identityMatchers.has(matcher) && sameValue(actual, expected)) ||
        (got &&
          ts.isBinaryExpression(got) &&
          [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken].includes(
            got.operatorToken.kind,
          ) &&
          sameValue(got.left, got.right))
      )
        report('tautology');
      if (got && (matcher === 'toBeTruthy' || matcher === 'toBeFalsy')) report('weak');
      if (got && matcher === 'toBeDefined') {
        const type = checker.getTypeAtLocation(got);
        const defined = (type.isUnion() ? type.types : [type]).every(
          (part) =>
            !(
              part.flags &
              (ts.TypeFlags.Undefined |
                ts.TypeFlags.Void |
                ts.TypeFlags.Unknown |
                ts.TypeFlags.Any |
                ts.TypeFlags.TypeParameter)
            ),
        );
        if (defined) report('weak');
      }
      if (
        (matcher === 'toMatchObject' &&
          wanted &&
          ts.isObjectLiteralExpression(wanted) &&
          !wanted.properties.length) ||
        (matcher === 'toContain' &&
          wanted &&
          ts.isStringLiteralLike(wanted) &&
          wanted.text === '') ||
        (matcher === 'toMatch' &&
          wanted &&
          ts.isRegularExpressionLiteral(wanted) &&
          /^\/(?:\(\?:\)|\.\*)\/[a-z]*$/u.test(wanted.text))
      )
        report('weak');
      const statusLike =
        got &&
        (ts.isCallExpression(got)
          ? (member(got.expression) ?? propertyName(got.expression))
          : (member(got) ?? propertyName(got)));
      const exactHttpStatus =
        statusLike &&
        /status$/iu.test(statusLike) &&
        expected &&
        /^[1-5][0-9]{2}$/u.test(expected.getText().replaceAll('_', ''));
      if (
        expected &&
        isNumberLiteral(expected) &&
        (numericMatchers.has(matcher) ||
          (identityMatchers.has(matcher) &&
            !exactHttpStatus &&
            !/^[0-9]$/u.test(expected.getText())))
      )
        report('threshold');
    }

    return {
      CallExpression(node) {
        const call = mapped(node);
        const method = signature(call);
        const name = signatureName(method);
        const role = owner(method);
        const callee = immutableAlias(call.expression);
        const report = (messageId) => context.report({ node, messageId });
        if (
          ['TestType', 'TestInfo'].includes(role) &&
          ['skip', 'fixme', 'fail'].includes(name ?? (callee && member(callee)))
        )
          report('excluded');
        if (role === 'Expect' && name === 'configure') {
          const options = immutableAlias(call.arguments[0]);
          if (
            !options ||
            !ts.isObjectLiteralExpression(options) ||
            options.properties.some(
              (item) =>
                ts.isSpreadAssignment(item) ||
                (propertyName(item.name) === 'soft' &&
                  !(
                    ts.isPropertyAssignment(item) &&
                    unwrap(item.initializer).kind === ts.SyntaxKind.FalseKeyword
                  )),
            )
          )
            report('soft');
        }
        const base = receiver(call.expression);
        if (base && name && role && (retryable.has(role) || role === 'GenericAssertions'))
          checkMatchers(node, call, method, name);
        const parameters = method?.parameters ?? [];
        for (const [index, arg] of call.arguments.entries()) {
          const name = propertyName(parameters[index]?.name);
          if (name && timeoutName.test(name) && isNumberLiteral(arg)) report('timeout');
          if (name && scenarioInputName.test(name) && isNumberLiteral(arg)) report('input');
        }
      },
      VariableDeclarator(node) {
        const declaration = mapped(node);
        if (!declaration.initializer || !ts.isObjectBindingPattern(declaration.name)) return;
        const source = checker.getTypeAtLocation(declaration.initializer);
        if (
          source.getProperty('soft')?.declarations?.some((item) => owner(item) === 'Expect') &&
          declaration.name.elements.some(
            (item) => propertyName(item.propertyName ?? item.name) === 'soft',
          )
        )
          context.report({ node, messageId: 'soft' });
      },
      'MemberExpression:exit'(node) {
        const value = mapped(node);
        if (methodIs(value, 'soft', 'Expect')) context.report({ node, messageId: 'soft' });
      },
      Property(node) {
        const key = node.key.type === 'Identifier' ? node.key.name : node.key.value;
        if (key === 'timeout' && isNumberLiteral(mapped(node.value)))
          context.report({ node, messageId: 'timeout' });
      },
      AssignmentPattern(node) {
        if (
          node.left.type === 'Identifier' &&
          timeoutName.test(node.left.name) &&
          isNumberLiteral(mapped(node.right))
        )
          context.report({ node, messageId: 'timeout' });
      },
    };
  },
};

export default {
  files: ['tests/{api,contracts,ui,journeys,support}/**/*.ts'],
  linterOptions: { noInlineConfig: true },
  rules: {
    'playwright/prefer-web-first-assertions': 'error',
    'playwright/prefer-to-have-count': 'error',
    'playwright/expect-expect': 'error',
    'qe-assertions/governance': 'error',
  },
  plugins: { 'qe-assertions': { rules: { governance } } },
};
