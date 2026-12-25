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
  plugins: [react()],
});
