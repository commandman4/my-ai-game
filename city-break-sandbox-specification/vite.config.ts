import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load canonical /shaders/*.glsl files as raw strings during Vite builds (matches headless Node loader)
function glslRawPlugin() {
  return {
    name: "citybreak-glsl-raw",
    enforce: "pre" as const,
    load(id: string) {
      const clean = id.split("?")[0];
      if (clean.endsWith(".glsl") && fs.existsSync(clean)) {
        const src = fs.readFileSync(clean, "utf8");
        return `export default ${JSON.stringify(src)};`;
      }
      return null;
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  base: "./",
  plugins: [glslRawPlugin(), react(), tailwindcss(), viteSingleFile()],
  server: {
    allowedHosts: true,
  },
  preview: {
    allowedHosts: true,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
