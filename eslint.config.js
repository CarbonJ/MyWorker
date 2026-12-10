import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    rules: {
      // These flag patterns the React Compiler can't optimise. The app doesn't
      // use the compiler, and the flagged code is correct React: "latest value"
      // refs updated during render, and state reset when an input changes.
      // Rewriting them would risk the editor and save paths for no gain, so
      // they are warnings; everything else is an error and fails the build.
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
      // Only affects hot reload during development
      'react-refresh/only-export-components': 'warn',
    },
  },
])
