import js from '@eslint/js';
import globals from 'globals';

export default [
  // Third-party code.
  { ignores: ['js/photoswipe/'] },
  js.configs.recommended,
  { files: ['scripts/**', 'tests/**'], languageOptions: { globals: globals.node } },
  { files: ['tests/e2e/**'], languageOptions: { globals: globals.browser } },
  {
    files: ['js/*.js'],
    languageOptions: { sourceType: 'script', globals: globals.browser },
    // Style-only rules that the older scripts do not follow.
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
      'no-useless-assignment': 'off',
    },
  },
  { files: ['js/lightbox.js', 'js/mermaid.js'], languageOptions: { sourceType: 'module' } },
];
