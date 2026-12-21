import { defineConfig } from "vite";

export default defineConfig({
  base: "/Atlas/",
  build: {
    target: "es2022",
    outDir: "dist",
    sourcemap: false
  }
});
