import { defineConfig } from "vite";

export default defineConfig({
  // The brand files and example cars live at the top of the repo, outside web/.
  server: { fs: { allow: [".."] } },
});
