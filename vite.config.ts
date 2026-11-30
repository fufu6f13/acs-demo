import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  return {
    plugins: [react()],
    server: {
      proxy: {
        "/api/v1": {
          target: env.ACS_GO_URL || "http://localhost:8080",
          changeOrigin: true,
          secure: env.ACS_GO_TLS_INSECURE !== "true",
          ws: true,
        },
      },
    },
  };
});
