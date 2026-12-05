import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

function localAppEntry(): Plugin {
  return {
    name: "lms-local-app-entry",
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        return html.replace(
          "<!-- LOCAL_APP_ENTRY -->",
          '<script>window.__LMS_CHATS_LOCAL_APP__ = true;</script><script type="module" src="/src/main.tsx"></script>',
        );
      },
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  base: './',
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [localAppEntry(), react(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        entryFileNames: "standalone/app.js",
        chunkFileNames: "standalone/chunks/[name]-[hash].js",
        assetFileNames: (assetInfo) =>
          assetInfo.name?.endsWith(".css")
            ? "standalone/app.css"
            : "standalone/assets/[name]-[hash][extname]",
      },
    },
  },
}));
