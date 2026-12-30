import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { msw } from "msw/vite";
import { defineConfig } from "vitest/config";
import { noMocks } from "./no-mocks.ts";

export default defineConfig({
  plugins: [react(), tailwindcss(), msw(), noMocks()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": "http://localhost:8787" },
  },
  test: { environment: "jsdom", setupFiles: "./src/test-setup.ts" },
});
