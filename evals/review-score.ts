import ts from 'typescript';

export const reviewRubricVersion = '1.0.0';

const issueIds = [
  'focused-test',
  'skipped-test',
  'fixed-wait',
  'unawaited-ui-action',
  'empty-error-handler',
  'mutable-suite-state',
  'inheritance',
  'weak-oracle',
] as const;

export type ReviewIssue = (typeof issueIds)[number];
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

/**
 * Parse bounded synthetic proposals as TypeScript data. No file I/O, module loading,
 * transpilation, evaluation or network access. These are deliberately narrow signals,
 * not replacements for ESLint, compilation, execution or human review.
 */
export function inspectSyntheticReviewSource(source: string): ReviewIssue[] {
  if (Buffer.byteLength(source, 'utf8') > 24_000) throw new Error('review-source-too-large');
  const file = ts.createSourceFile('candidate.ts', source, ts.ScriptTarget.ES2022, true);
  const found = new Set<ReviewIssue>();
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      if (exactCall(node, 'test', 'only')) found.add('focused-test');
      if (exactCall(node, 'test', 'skip')) found.add('skipped-test');
      if (exactCall(node, 'page', 'waitForTimeout')) found.add('fixed-wait');
      if (looksLikeUiAction(node) && ts.isExpressionStatement(node.parent))
        found.add('unawaited-ui-action');
      if (selfComparison(node, file)) found.add('weak-oracle');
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
    ts.forEachChild(node, visit);
  }
  visit(file);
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
