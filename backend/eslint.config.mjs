import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'logs', 'uploads'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.ts'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.node,
    },
    rules: {
      // No `any`: type it, or `unknown` and narrow (`axios.isAxiosError`, `instanceof Error`). Test doubles use `as never`.
      '@typescript-eslint/no-explicit-any': 'error',
      // `const { addedAt, ...rest } = x` to drop a field is fine.
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],
    },
  },
)
