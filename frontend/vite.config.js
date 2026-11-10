import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const configDirectory = path.dirname(fileURLToPath(import.meta.url));

// https://vitejs.dev/config/
export default defineConfig(({ command }) => {
  const envDir = process.env.BIDMI_TEST_VITE_ENV_DIR;
  if (command === "serve") {
    if (envDir) {
      const absoluteEnvDir = path.resolve(envDir);
      const name = path.basename(absoluteEnvDir);
      if (!name.startsWith("vite-empty-env") && !name.startsWith("bidmi-vite-test-env-")) {
        throw new Error("Local Vite must use the dedicated empty BID MI test env directory");
      }
      if (!fs.statSync(absoluteEnvDir, { throwIfNoEntry: false })?.isDirectory()
        || fs.readdirSync(absoluteEnvDir).length !== 0) {
        throw new Error("The isolated Vite env directory must exist and remain empty");
      }
    } else {
      const projectEnvFiles = fs.readdirSync(process.cwd()).filter((name) => /^\\.env(?:\\.|$)/.test(name));
      if (projectEnvFiles.length) {
        throw new Error("Vite serve is blocked while frontend env files exist; provide a verified empty BIDMI_TEST_VITE_ENV_DIR");
      }
    }
  }

  const localApiOrigin = (() => {
    const configured = process.env.BIDMI_LOCAL_API_ORIGIN;
    if (!configured) return "http://127.0.0.1:5000";
    let parsed;
    try { parsed = new URL(configured); } catch {
      throw new Error("BIDMI_LOCAL_API_ORIGIN must be an explicit local HTTP origin");
    }
    if (parsed.protocol !== "http:" || parsed.hostname !== "127.0.0.1" || !parsed.port
      || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
      throw new Error("BIDMI_LOCAL_API_ORIGIN must use http://127.0.0.1 with an explicit port and no path or credentials");
    }
    return parsed.origin;
  })();

  return {
  base: "/",
  envDir: envDir ? path.resolve(envDir) : undefined,
  plugins: [react()],
  define: { global: "window" },
  server: {
    proxy: {
      "/api": {
        target: localApiOrigin,
        changeOrigin: true,
      },
      "/uploads": {
        target: localApiOrigin,
        changeOrigin: true,
      },
      "/socket.io": {
        target: localApiOrigin,
        changeOrigin: true,
        ws: true,
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(configDirectory, "src"),
      "@components": path.resolve(configDirectory, "src/components"),
      "@config": path.resolve(configDirectory, "src/config"),
      "@constants": path.resolve(configDirectory, "src/constants"),
      "@helpers": path.resolve(configDirectory, "src/helpers"),
      "@hooks": path.resolve(configDirectory, "src/hooks"),
      "@layouts": path.resolve(configDirectory, "src/layouts"),
      "@navigation": path.resolve(configDirectory, "src/navigation"),
      "@redux": path.resolve(configDirectory, "src/redux"),
      "@services": path.resolve(configDirectory, "src/services"),
      "@utils": path.resolve(configDirectory, "src/utils"),
      "@views": path.resolve(configDirectory, "src/views"),
      "@contexts": path.resolve(configDirectory, "src/contexts"),
      "@contracts": path.resolve(configDirectory, "../shared/contracts"),
    },
  },
  };
});
