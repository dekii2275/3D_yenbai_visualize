import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['data/**', 'node_modules/**', '.venv/**'] },
  js.configs.recommended,
  {
    files: ['web/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: globals.browser,
    },
  },
  {
    files: ['scripts/**/*.cjs', '*.mjs'],
    languageOptions: { globals: globals.node },
  },
];
