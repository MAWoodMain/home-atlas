import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: {
    alias: {
      "@home-atlas/shared": path.resolve(__dirname, "../shared/src/index.ts")
    }
  },
  server: {
    proxy: {
      "/api": {
        target: "http://localhost:8099",
        changeOrigin: true
      }
    }
  },
  build: {
    outDir: "dist",
    emptyOutDir: true
  }
});
