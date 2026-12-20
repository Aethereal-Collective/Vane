import path from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import {
  fetchLiveOnChainExposure,
  fetchLiveSafetyAlerts,
  fetchLiveVaultHistory,
  handleRiskGraphRequest,
} from "./src/lib/apiHandlers";

function vaneApiPlugin(env: Record<string, string>): Plugin {
  return {
    name: "vane-api-middleware",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split("?")[0];
        if (url === "/api/v1/vault/exposure") {
          const out = await fetchLiveOnChainExposure(env);
          res.statusCode = out.status;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(out.body, null, 2));
          return;
        }

        if (url === "/api/v1/vault/history") {
          const out = await fetchLiveVaultHistory(env);
          res.statusCode = out.status;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(out.body, null, 2));
          return;
        }

        if (url === "/api/v1/alerts/check") {
          const out = await fetchLiveSafetyAlerts(env);
          res.statusCode = out.status;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(out.body, null, 2));
          return;
        }

        if (url === "/api/v1/agent/risk-graph") {
          const out = await handleRiskGraphRequest(
            req.headers["x-payment"] ? String(req.headers["x-payment"]) : null,
            env
          );
          res.statusCode = out.status;
          res.setHeader("Content-Type", "application/json");
          for (const [k, v] of Object.entries(out.headers)) {
            if (typeof v === "string") res.setHeader(k, v);
          }
          res.end(JSON.stringify(out.body, null, 2));
          return;
        }

        next();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react(), tailwindcss(), vaneApiPlugin(env)],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    define: {
      global: "globalThis",
    },
    build: {
      target: "es2022",
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes("node_modules")) return;
            if (id.includes("@stellar") || id.includes("@creit.tech")) {
              return "vendor-stellar";
            }
            if (id.includes("recharts") || id.includes("d3-")) {
              return "vendor-charts";
            }
            if (id.includes("/motion/") || id.includes("framer-motion")) {
              return "vendor-motion";
            }
            if (id.includes("lucide-react") || id.includes("@radix-ui")) {
              return "vendor-ui";
            }
          },
        },
      },
    },
  };
});
