import { defineConfig } from "vite";

export default defineConfig({
  // Serves assets/brand as /brand, both while developing and in the build.
  publicDir: "../assets",
  // The default cars live at the top of the repo, outside web/.
  server: { fs: { allow: [".."] } },
  // Three.js alone is over the usual 500 kB warning. All of it is under 150 kB zipped.
  build: { chunkSizeWarningLimit: 700 },
});
