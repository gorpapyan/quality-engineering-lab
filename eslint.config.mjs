import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import playwright from 'eslint-plugin-playwright';
import prettier from 'eslint-config-prettier';
import pageObjectLint from './scripts/lint/page-object-rules.mjs';
import frameworkJsdoc from './lint/framework-jsdoc.mjs';
import conventions from './scripts/lint/conventions.mjs';
import implementationBoundaries from './lint/implementation-boundaries.mjs';
import assertionGovernance from './lint/assertion-governance.mjs';

export default tseslint.config(
  {
    ignores: [
      'node_modules/**',
      'test-results/**',
      'playwright-report/**',
      'blob-report/**',
      '.qe/**',
    ],
  },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  {
    files: ['**/*.{js,mjs,cjs}'],
    rules: {
      'no-eval': 'error',
      'no-new-func': 'error',
      'no-debugger': 'error',
      'no-unreachable': 'error',
      'valid-typeof': 'error',
      'no-unused-vars': 'error',
    },
  },
  {
    files: ['**/*.ts'],
    extends: [eslint.configs.recommended, ...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: false }],
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unsafe-type-assertion': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      'no-eval': 'error',
      'no-new-func': 'error',
      'no-console': 'off',
    },
  },
  {
    ...playwright.configs['flat/recommended'],
    files: ['tests/**/*.spec.ts', 'tests/{api,contracts,ui,journeys,support}/**/*.ts'],
    rules: {
      ...playwright.configs['flat/recommended'].rules,
      'playwright/no-wait-for-timeout': 'error',
      'playwright/missing-playwright-await': 'error',
      'playwright/no-focused-test': 'error',
      'playwright/no-conditional-in-test': 'error',
      'playwright/no-skipped-test': 'error',
      'playwright/no-conditional-expect': 'error',
    },
  },
  {
    files: [
      'src/domains/**/*.{page,component}.ts',
      'src/workflows/**/*.ts',
      'src/fixtures/**/*.ts',
    ],
    plugins: { playwright },
    rules: {
      'playwright/missing-playwright-await': 'error',
      'playwright/no-wait-for-timeout': 'error',
      'playwright/no-element-handle': 'error',
      'playwright/no-networkidle': 'error',
      'playwright/no-page-pause': 'error',
      'playwright/no-wait-for-navigation': 'error',
    },
  },
  {
    // Agent protocol code is pure; capabilities belong to the trusted host.
    files: ['agents/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        'fetch',
        'WebSocket',
        'EventSource',
        'XMLHttpRequest',
        'process',
        'globalThis',
        'global',
      ],
    },
  },
  pageObjectLint,
  frameworkJsdoc,
  conventions,
  implementationBoundaries,
  assertionGovernance,
  prettier,
);
