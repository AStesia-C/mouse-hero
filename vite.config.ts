import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  base: process.env.BASE_PATH || "/",
  resolve: {
    alias: {
      "@": resolve(__dirname, "src"),
    },
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: "0.0.0.0",
    port: 5173,
  },
  optimizeDeps: {
    include: ["phaser"],
  },
  worker: {
    format: "es",
  },
  build: {
    target: "es2022",
    // Maps are generated for local debugging but never referenced from the bundle;
    // the deploy workflow deletes them before upload (research/03 §3.1).
    sourcemap: "hidden",
    // Phaser almost never changes between deploys; its own chunk stays cached.
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks: (id: string) => (id.includes("node_modules/phaser") ? "phaser" : undefined),
      },
    },
  },
});
