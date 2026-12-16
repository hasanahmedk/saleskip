import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    // Agent worktrees live under .claude/worktrees/<id>/ — each a full
    // checkout with its own src and .next build output. Without these
    // globs a bare `eslint` run from the repo root lints every one of them
    // (thousands of files, several GB of RSS). `**/.next/**` also covers
    // nested build output; the root-anchored pattern above does not.
    ".claude/**",
    "**/.next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Vendored minified opus-recorder encoder worker (served statically).
    "public/opus/**",
  ]),
]);

export default eslintConfig;
