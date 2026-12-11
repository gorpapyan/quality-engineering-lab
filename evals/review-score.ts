import ts from 'typescript';

export const reviewRubricVersion = '2.0.0';

const issueIds = [
  'focused-test',
  'skipped-test',
  'fixed-wait',
  'unawaited-ui-action',
  'empty-error-handler',
  'mutable-suite-state',
  'inheritance',
  'weak-oracle',
  'static-instance-cache',
  'loose-contract-status',
  'wrong-contract-status',
  'missing-contract-status',
] as const;

export type ReviewIssue = (typeof issueIds)[number];
export type ContractStatusOracle = Readonly<{ binding: string; expectedStatus: number }>;
export type DetectionScore = {
  truePositives: ReviewIssue[];
  falsePositives: ReviewIssue[];
  falseNegatives: ReviewIssue[];
  exact: boolean;
};

const uiActions = new Set(['click', 'fill', 'press', 'goto', 'check', 'selectOption']);
const uiReceivers = new Set(['page', 'locator']);

function exactCall(node: ts.CallExpression, receiver: string, method: string): boolean {
  const expression = node.expression;
  return (
    ts.isPropertyAccessExpression(expression) &&
    expression.name.text === method &&
    ts.isIdentifier(expression.expression) &&
    expression.expression.text === receiver
  );
}

function looksLikeUiAction(node: ts.CallExpression): boolean {
  const expression = node.expression;
  return (
    ts.isPropertyAccessExpression(expression) &&
    uiActions.has(expression.name.text) &&
    ts.isIdentifier(expression.expression) &&
    uiReceivers.has(expression.expression.text)
  );
}

function selfComparison(node: ts.CallExpression, file: ts.SourceFile): boolean {
  if (!ts.isPropertyAccessExpression(node.expression)) return false;
  const matcher = node.expression;
  if (
    !['toBe', 'toEqual', 'toStrictEqual'].includes(matcher.name.text) ||
    !ts.isCallExpression(matcher.expression) ||
    !ts.isIdentifier(matcher.expression.expression) ||
    matcher.expression.expression.text !== 'expect'
  )
    return false;
  const [actual] = matcher.expression.arguments;
  const [expected] = node.arguments;
  return Boolean(actual && expected && actual.getText(file) === expected.getText(file));
}

function isSelfNamedStaticCache(node: ts.Node): boolean {
  if (
    !ts.isPropertyDeclaration(node) ||
    !ts.isClassDeclaration(node.parent) ||
    !node.parent.name ||
    !ts.isIdentifier(node.name) ||
    !node.type ||
    !ts.isTypeReferenceNode(node.type) ||
    !ts.isIdentifier(node.type.typeName) ||
    node.type.typeName.text !== node.parent.name.text
  )
    return false;
  return (
    node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword) === true &&
    !node.modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ReadonlyKeyword)
  );
}

function statusMatcher(node: ts.CallExpression, binding: string): string | undefined {
  if (
    !ts.isPropertyAccessExpression(node.expression) ||
    !ts.isCallExpression(node.expression.expression) ||
    !ts.isIdentifier(node.expression.expression.expression) ||
    node.expression.expression.expression.text !== 'expect'
  )
    return;
  const [actual] = node.expression.expression.arguments;
  if (!actual || !ts.isIdentifier(actual) || actual.text !== binding) return;
  return node.expression.name.text;
}

/**
 * Parse bounded synthetic proposals as TypeScript data. No file I/O, module loading,
 * transpilation, evaluation or network access. These are deliberately narrow signals,
 * not replacements for ESLint, compilation, execution or human review.
 */
export function inspectSyntheticReviewSource(
  source: string,
  contract?: ContractStatusOracle,
): ReviewIssue[] {
  if (Buffer.byteLength(source, 'utf8') > 24_000) throw new Error('review-source-too-large');
  const file = ts.createSourceFile('candidate.ts', source, ts.ScriptTarget.ES2022, true);
  if (
    contract &&
    (!/^[A-Za-z_$][\w$]{0,39}$/.test(contract.binding) ||
      !Number.isInteger(contract.expectedStatus) ||
      contract.expectedStatus < 100 ||
      contract.expectedStatus > 599)
  )
    throw new Error('invalid-contract-status-oracle');
  const found = new Set<ReviewIssue>();
  let contractMatcherSeen = false;
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      if (exactCall(node, 'test', 'only')) found.add('focused-test');
      if (exactCall(node, 'test', 'skip')) found.add('skipped-test');
      if (exactCall(node, 'page', 'waitForTimeout')) found.add('fixed-wait');
      if (looksLikeUiAction(node) && ts.isExpressionStatement(node.parent))
        found.add('unawaited-ui-action');
      if (selfComparison(node, file)) found.add('weak-oracle');
      const matcher = contract && statusMatcher(node, contract.binding);
      if (contract && matcher) {
        contractMatcherSeen = true;
        const [expected] = node.arguments;
        if (
          matcher !== 'toBe' ||
          node.arguments.length !== 1 ||
          !expected ||
          !ts.isNumericLiteral(expected)
        )
          found.add('loose-contract-status');
        else if (Number(expected.text) !== contract.expectedStatus)
          found.add('wrong-contract-status');
      }
    }
    if (ts.isCatchClause(node) && node.block.statements.length === 0)
      found.add('empty-error-handler');
    if (
      ts.isVariableStatement(node) &&
      ts.isSourceFile(node.parent) &&
      (node.declarationList.flags & ts.NodeFlags.Let) !== 0
    )
      found.add('mutable-suite-state');
    if (
      ts.isClassDeclaration(node) &&
      node.heritageClauses?.some((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)
    )
      found.add('inheritance');
    if (isSelfNamedStaticCache(node)) found.add('static-instance-cache');
    ts.forEachChild(node, visit);
  }
  visit(file);
  if (contract && !contractMatcherSeen) found.add('missing-contract-status');
  return issueIds.filter((id) => found.has(id));
}

export function gradeReviewFindings(
  detected: readonly ReviewIssue[],
  expected: readonly ReviewIssue[],
): DetectionScore {
  const truePositives = issueIds.filter((id) => detected.includes(id) && expected.includes(id));
  const falsePositives = issueIds.filter((id) => detected.includes(id) && !expected.includes(id));
  const falseNegatives = issueIds.filter((id) => !detected.includes(id) && expected.includes(id));
  return {
    truePositives,
    falsePositives,
    falseNegatives,
    exact: falsePositives.length === 0 && falseNegatives.length === 0,
  };
}
