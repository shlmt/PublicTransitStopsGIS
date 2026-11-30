import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import simpleSort from "eslint-plugin-simple-import-sort";
import prettierPlugin from "eslint-plugin-prettier";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
      "simple-import-sort": simpleSort,
      prettier: prettierPlugin,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": [
        "warn",
        { allowConstantExport: true },
      ],
      "simple-import-sort/imports": [
        "error",
        {
          groups: [
            // react first, as required in every file
            ["^react"],
            ["^\\u0000"],
            // external packages (exclude your @/ alias so scoped npm packages like @scope/pkg still match)
            ["^(?!@/)(?:@?\\w)"],
            // project absolute alias groups (match both @/... and plain folder names if used)
            ["^@/?lib(/.*|$)", "^lib(/.*|$)"],
            ["^@/?types(/.*|$)", "^types(/.*|$)"],
            ["^@/?(store|contexts)(/.*|$)", "^(store|contexts)(/.*|$)"],
            ["^@/?hooks(/.*|$)", "^hooks(/.*|$)"],
            ["^@/?utils(/.*|$)", "^utils(/.*|$)"],
            ["^@/?pages(/.*|$)", "^pages(/.*|$)"],
            ["^@/?components(/.*|$)", "^components(/.*|$)"],
            // styles and assets
            [
              "^.+\\.(css|scss|less|sass)$",
              "^@/?assets(/.*|$)",
              "^assets(/.*|$)",
              "^@/?styles(/.*|$)",
              "^styles(/.*|$)",
            ],
            // parent imports
            ["^\\.\\.(?!/?$)", "^\\.\\./?$"],
            // same-folder imports
            ["^\\./(?=.*/)(?!/?$)", "^\\.(?!/?$)"],
            ["^\\./?$"],
          ],
        },
      ],
      "simple-import-sort/exports": "error",
      "prefer-const": "error",
      "prettier/prettier": [
        "error",
        {
          singleQuote: true,
          semi: false,
          trailingComma: "es5",
          endOfLine: "lf",
        },
      ],
    },
  },
  {
    files: ["**/*.tsx"],
    rules: {
      "func-style": ["error", "expression", { allowArrowFunctions: true }],
    },
  },
);
