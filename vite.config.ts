import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // The worker's packages must be listed, or the dev server finds them late and
  // reloads the page on a cold start, which loses the typed input.
  optimizeDeps: {
    include: [
      "ajv",
      "ajv/dist/2020",
      "ajv/dist/compile/codegen",
      "ajv/dist/compile/util",
      "ajv/dist/compile/validate",
      "ajv-draft-04",
      "ajv-formats",
      "js-yaml",
      "papaparse",
    ],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/@codemirror")) {
            return "editor";
          }
          if (id.includes("node_modules")) {
            return "vendor";
          }
          return undefined;
        },
      },
    },
  },
  plugins: [
    react(),
    {
      name: "umami-page-visits",
      apply: "build",
      transformIndexHtml() {
        if (process.env.UMAMI !== "1") return;
        return [
          {
            tag: "script",
            injectTo: "head",
            attrs: {
              defer: true,
              src: "https://stats.codyssey.xyz/script.js",
              integrity:
                "sha384-+H+S8+IXyIdeFwBwUTznPUVuSEJt013iJV58K+BGWyDH6mYOXHjf8vcN8xS+4Atg",
              crossorigin: "anonymous",
              "data-website-id": "845d06b6-e548-47c7-8b1d-4fb7dd4e5669",
              "data-domains": "rectifier.codyssey.xyz",
              "data-exclude-search": "true",
              "data-exclude-hash": "true",
              "data-do-not-track": "true",
            },
          },
        ];
      },
    },
  ],
});
