import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["node_modules/", "tools/out/"] },
  js.configs.recommended,
  {
    files: ["src/**/*.js"],
    languageOptions: {
      globals: { ...globals.browser, PIXI: "readonly", io: "readonly" },
    },
  },
  {
    files: ["test/**/*.js", "server.js", "eslint.config.js"],
    languageOptions: { globals: { ...globals.node, ...globals.jest } },
  },
  {
    // Scripts that run in Node and hand functions to a browser page, so they use both sets of names.
    files: ["tools/**/*.mjs"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      eqeqeq: "error",
      "no-implicit-coercion": "error",
      "prefer-const": "error",
    },
  },
];
