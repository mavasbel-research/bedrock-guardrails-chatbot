import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Dev server runs the front on 127.0.0.1:4021 and proxies /api to the local
// backend on 127.0.0.1:4020 (override the target with BACKEND_URL).
const backendUrl = process.env.BACKEND_URL ?? "http://127.0.0.1:4020";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "/",
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    host: "127.0.0.1",
    port: 4021,
    strictPort: true,
    proxy: {
      "/api": { target: backendUrl, changeOrigin: false },
    },
  },
});
