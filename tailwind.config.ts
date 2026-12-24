import type { Config } from "tailwindcss";

const config = {
  content: ["./index.html", "./src/**/*.{ts,tsx}", "./tests/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        black: "rgb(var(--rgb-black) / <alpha-value>)",
        line: "rgb(var(--rgb-line) / <alpha-value>)",
        muted: "rgb(var(--rgb-muted) / <alpha-value>)",
        paper: "rgb(var(--rgb-paper) / <alpha-value>)",
        "red-accent": "rgb(var(--rgb-red) / <alpha-value>)",
        white: "rgb(var(--rgb-white) / <alpha-value>)",
      },
      fontFamily: {
        code: ["ui-monospace", "SFMono-Regular", "Consolas", "monospace"],
        sans: ["Prompt", "Trebuchet MS", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
} satisfies Config;

export default config;
