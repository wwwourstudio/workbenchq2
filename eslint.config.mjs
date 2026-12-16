import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';
import esbuild from 'esbuild';
import * as espree from 'espree';

function collectDisallowedQ15Shifts(code, filePath = '') {
  const loader = filePath.endsWith('.tsx')
    ? 'tsx'
    : filePath.endsWith('.ts')
      ? 'ts'
      : filePath.endsWith('.jsx')
        ? 'jsx'
        : 'js';
  const transformed = esbuild.transformSync(code, {
    loader,
    format: 'esm',
    target: 'esnext',
    jsx: 'transform',
  });
  const ast = espree.parse(transformed.code, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    loc: true,
  });
  const matches = [];
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'BinaryExpression' && node.operator === '>>') {
      const right = node.right;
      const isFifteen =
        (right && right.type === 'Literal' && (right.value === 15 || right.bigint === '15')) ||
        (right && right.type === 'BigIntLiteral' && right.bigint === '15');
      if (isFifteen) {
        matches.push({ loc: node.loc });
      }
    }
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'range' || key === 'parent') continue;
      const child = node[key];
      if (Array.isArray(child)) {
        for (const item of child) visit(item);
      } else if (child && typeof child === 'object' && typeof child.type === 'string') {
        visit(child);
      }
    }
  };
  visit(ast);
  return matches;
}

const tsAstShiftParser = {
  meta: { name: 'workbench-ts-shift-parser', version: '1.0.0' },
  parseForESLint(code, options) {
    const lines = code.split('\n');
    const lastLine = lines[lines.length - 1] ?? '';
    const program = {
      type: 'Program',
      body: [],
      sourceType: 'module',
      range: [0, code.length],
      loc: {
        start: { line: 1, column: 0 },
        end: { line: lines.length, column: lastLine.length },
      },
      tokens: [],
      comments: [],
    };
    const filePath = options?.filePath ?? '';
    return {
      ast: program,
      services: {
        q15ShiftViolations: collectDisallowedQ15Shifts(code, filePath),
      },
    };
  },
};

const noQ15RightShiftPlugin = {
  rules: {
    'no-q15-right-shift': {
      meta: {
        type: 'problem',
        docs: {
          description: 'Disallow inline >> 15 signed right shifts outside canonical engine/q15.ts.',
        },
        schema: [],
      },
      create(context) {
        return {
          Program(node) {
            const violations = context.sourceCode.parserServices?.q15ShiftViolations ?? [];
            for (const v of violations) {
              context.report({
                node,
                loc: v.loc,
                message: 'Do not re-implement Q15 scaling (`>> 15`) outside engine/q15.ts; import mulQ15/clampStepQ15/mulQ15Big instead.',
              });
            }
          },
        };
      },
    },
  },
};

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'rust/**/*', 'artifacts/**/*', 'lean/**/*', 'python/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.mjs'],
    ignores: ['src/engine/q15.ts', 'engine/q15.ts'],
    languageOptions: {
      parser: tsAstShiftParser,
      ecmaVersion: 'latest',
      sourceType: 'module',
    },
    plugins: {
      workbench: noQ15RightShiftPlugin,
    },
    rules: {
      'workbench/no-q15-right-shift': 'error',
    },
  },
];

