/*
 * ESLint (flat config). eslint-config-next 15 still ships an eslintrc-style config, so it is
 * loaded through FlatCompat. Rules are kept to what Next itself recommends plus TypeScript's
 * recommended set: the aim is a lint that CI can run, not a style debate — fix a real finding,
 * and disable a rule only with a reason on the line.
 */
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlatCompat } from '@eslint/eslintrc';

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

export default [
  {
    ignores: ['.next/**', 'node_modules/**', 'out/**', 'Sacco CBS/**', 'Sacco ERP/**', 'prisma/migrations/**', 'next-env.d.ts'],
  },
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    rules: {
      // Raw SQL and print templates build strings from many pieces; a stray unused variable is
      // worth a warning, not a red build.
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      // The query layer is deliberately untyped at its boundary (lib/db.ts normalise); `any`
      // there is by design, elsewhere it is a smell we flag but do not fail on.
      '@typescript-eslint/no-explicit-any': 'warn',
      // Print HTML is intentionally built as strings and rendered with dangerouslySetInnerHTML.
      'react/no-danger': 'off',
      // JSX copy uses plain apostrophes throughout ("a member's loan"); React escapes them fine.
      'react/no-unescaped-entities': 'off',
      // Print and export routes are opened with <a target="_blank"> on purpose — a full document
      // navigation in a new tab, not a client-side transition.
      '@next/next/no-html-link-for-pages': 'off',
    },
  },
];
