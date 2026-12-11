import tseslint from 'typescript-eslint';

const boundaryFiles = [
  'src/core/context.ts',
  'src/core/poll.ts',
  'src/core/resource.ts',
  'src/core/transport.ts',
  'src/data/*.factory.ts',
  'src/fixtures/test-identity.ts',
  'src/fixtures/test.fixture.ts',
];

function declaredNames(declaration) {
  if (declaration.type === 'VariableDeclaration') {
    return declaration.declarations
      .filter(({ id }) => id.type === 'Identifier')
      .map(({ id }) => id.name);
  }
  return declaration.id?.type === 'Identifier' ? [declaration.id.name] : [];
}

function parameterName(parameter) {
  if (parameter.type === 'Identifier') return parameter.name;
  if (parameter.type === 'AssignmentPattern') return parameterName(parameter.left);
  if (parameter.type === 'RestElement') return parameterName(parameter.argument);
  return undefined;
}

function callableParameters(declaration) {
  if (declaration.type === 'FunctionDeclaration') return declaration.params;
  if (
    declaration.type === 'VariableDeclaration' &&
    declaration.declarations.length === 1 &&
    ['ArrowFunctionExpression', 'FunctionExpression'].includes(
      declaration.declarations[0].init?.type,
    )
  ) {
    return declaration.declarations[0].init.params;
  }
  return [];
}

export const frameworkJsdocRule = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      summary:
        'Document this public boundary with a non-placeholder summary of at least four words.',
      tagType: 'Keep types in the TypeScript signature, not in JSDoc type tags.',
      param: 'Document each named @param at most once and match a parameter in the signature.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    const check = (node, parameters) => {
      const comment = sourceCode.getCommentsBefore(node).at(-1);
      const nearby =
        comment?.type === 'Block' &&
        comment.value.startsWith('*') &&
        node.loc.start.line - comment.loc.end.line <= 1;
      const lines = nearby
        ? comment.value.split('\n').map((line) =>
            line
              .trim()
              .replace(/^\*\s*/, '')
              .trim(),
          )
        : [];
      const tagStart = lines.findIndex((line) => line.startsWith('@'));
      const summary = lines
        .slice(0, tagStart < 0 ? undefined : tagStart)
        .join(' ')
        .trim();
      if (
        (summary.match(/[\p{L}\p{N}]+/gu) ?? []).length < 4 ||
        /\b(?:TODO|FIXME|TBD)\b/i.test(summary) ||
        /^(?:this is (?:a|an) (?:function|method|class|variable)|does the requested work)[.!]?$/i.test(
          summary,
        )
      ) {
        context.report({ node, messageId: 'summary' });
      }
      const names = new Set(parameters.map(parameterName).filter(Boolean));
      const documented = new Set();
      for (const line of lines) {
        if (/^@type\b|^@(?:param|arg|argument|returns?|throws?)\s*\{/.test(line)) {
          context.report({ loc: comment.loc, messageId: 'tagType' });
          continue;
        }
        if (!/^@(?:param|arg|argument)\b/.test(line)) continue;
        const name = line.match(
          /^@(?:param|arg|argument)\s+(?:\[([\w$]+)(?:=[^\]]+)?\]|([\w$]+))(?=\s|$)/,
        );
        const value = name?.[1] ?? name?.[2];
        if (!names.has(value) || documented.has(value)) {
          context.report({ loc: comment.loc, messageId: 'param' });
        } else {
          documented.add(value);
        }
      }
    };

    function checkDeclaration(declaration, commentTarget) {
      if (
        declaration.type === 'FunctionDeclaration' ||
        declaration.type === 'VariableDeclaration'
      ) {
        check(commentTarget, callableParameters(declaration));
      }
      if (declaration.type !== 'ClassDeclaration') return;
      check(commentTarget, []);
      for (const method of declaration.body.body) {
        if (
          method.type === 'MethodDefinition' &&
          method.kind === 'method' &&
          method.key.type !== 'PrivateIdentifier' &&
          method.accessibility !== 'private' &&
          method.accessibility !== 'protected' &&
          method.value.body
        ) {
          check(method, method.value.params);
        }
      }
    }

    return {
      'Program:exit'(program) {
        const named = new Map();
        const exported = new Set();
        for (const statement of program.body) {
          if (
            statement.type === 'ExportNamedDeclaration' ||
            statement.type === 'ExportDefaultDeclaration'
          ) {
            if (statement.declaration) {
              checkDeclaration(statement.declaration, statement);
            } else if (
              statement.type === 'ExportNamedDeclaration' &&
              !statement.source &&
              statement.exportKind !== 'type'
            ) {
              for (const specifier of statement.specifiers) {
                if (specifier.type === 'ExportSpecifier' && specifier.exportKind !== 'type') {
                  exported.add(specifier.local.name);
                }
              }
            }
            if (
              statement.type === 'ExportDefaultDeclaration' &&
              statement.declaration.type === 'Identifier'
            ) {
              exported.add(statement.declaration.name);
            }
          } else {
            for (const name of declaredNames(statement)) named.set(name, statement);
          }
        }
        const indirect = new Set([...exported].map((name) => named.get(name)).filter(Boolean));
        for (const declaration of indirect) checkDeclaration(declaration, declaration);
      },
    };
  },
};

export default {
  files: boundaryFiles,
  languageOptions: { parser: tseslint.parser },
  plugins: { 'qe-docs': { rules: { 'framework-boundary': frameworkJsdocRule } } },
  rules: { 'qe-docs/framework-boundary': 'error' },
};
