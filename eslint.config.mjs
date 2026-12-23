// @ts-check Let TS check this config file

import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "build/**",
      "dist/**",
      "logs/**",
      "node_modules/**",
      "scripts/**",
      "addon/content/lib/chart.min.js",
      "services/telemetry/node_modules/**",
      "services/telemetry/.wrangler/**",
      "services/telemetry/worker-configuration.d.ts",
    ],
  },
  {
    extends: [eslint.configs.recommended, ...tseslint.configs.recommended],
    rules: {
      "no-restricted-globals": [
        "error",
        { message: "Use `Zotero.getMainWindow()` instead.", name: "window" },
        {
          message: "Use `Zotero.getMainWindow().document` instead.",
          name: "document",
        },
        {
          message: "Use `Zotero.getActiveZoteroPane()` instead.",
          name: "ZoteroPane",
        },
        "Zotero_Tabs",
      ],

      "@typescript-eslint/ban-ts-comment": [
        "warn",
        {
          "ts-expect-error": "allow-with-description",
          "ts-ignore": "allow-with-description",
          "ts-nocheck": "allow-with-description",
          "ts-check": "allow-with-description",
        },
      ],
      "@typescript-eslint/no-unused-vars": "off",
      "@typescript-eslint/no-explicit-any": [
        "off",
        {
          ignoreRestArgs: true,
        },
      ],
      "@typescript-eslint/no-non-null-assertion": "off",
    },
  },
  {
    files: ["tests/**/*.cjs", "services/**/test/**/*.mjs"],
    languageOptions: {
      globals: Object.fromEntries(
        "require module __dirname global process Buffer setTimeout clearTimeout setImmediate console URL Request fetch"
          .split(" ")
          .map((name) => [name, "readonly"]),
      ),
    },
    rules: {
      // Mock constructors expose their instances to test assertions.
      "@typescript-eslint/no-this-alias": [
        "error",
        { allowedNames: ["observer", "db"] },
      ],
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  {
    files: ["site/**/*.{js,mjs}"],
    languageOptions: {
      globals: Object.fromEntries(
        "window document localStorage sessionStorage navigator URL URLSearchParams fetch AbortController Promise console Event ResizeObserver MutationObserver IntersectionObserver TextEncoder TextDecoder setTimeout clearTimeout history location crypto"
          .split(" ")
          .map((name) => [name, "readonly"]),
      ),
    },
    rules: {
      "no-restricted-globals": "off",
    },
  },
  {
    files: [
      "src/dashboard/ai-client.mjs",
      "src/dashboard/insights.mjs",
      "src/modules/db/transfer.ts",
    ],
    rules: {
      // These boundaries deliberately sanitize errors. Retaining raw causes can
      // expose provider payloads, credentials or database details to callers.
      "preserve-caught-error": "off",
    },
  },
);
