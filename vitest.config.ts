import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

const SPEED_TESTS = "tests/speed/**/*.test.{ts,tsx}";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    // Speed limits measure the code only when nothing else runs beside them, so
    // they are a second group, one file at a time.
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["tests/**/*.test.{ts,tsx}"],
          exclude: [...configDefaults.exclude, SPEED_TESTS],
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        test: {
          name: "speed",
          include: [SPEED_TESTS],
          fileParallelism: false,
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
});
