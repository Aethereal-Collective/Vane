import path from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import {
  unknownVaultResponse,
  fetchLiveOnChainExposure,
  fetchLiveSafetyAlerts,
  fetchLiveVaultHistory,
  handleRiskGraphRequest,
} from "./src/lib/apiHandlers";
import { handleAgentAssistRequest } from "./src/lib/agentApiHandler";
import { handleVaneChatRequest } from "./src/lib/vaneChatBot";
import { GET as getMcp, POST as postMcp } from "./api/mcp";

function vaneApiPlugin(env: Record<string, string>): Plugin {
  return {
    name: "vane-api-middleware",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split("?")[0];
        const vault = new URL(req.url ?? "/", "http://localhost").searchParams.get("vault") || undefined;
        const badVault = url?.startsWith("/api/") ? unknownVaultResponse(vault) : null;
        if (badVault) {
          res.statusCode = badVault.status;
          res.setHeader("Content-Type", "application/json");
          res.end(await badVault.text());
          return;
        }
        if (url === "/api/v1/vault/exposure") {
          const out = await fetchLiveOnChainExposure(env, vault);
          res.statusCode = out.status;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(out.body, null, 2));
          return;
        }

        if (url === "/api/v1/vault/history") {
          const out = await fetchLiveVaultHistory(env, 30, vault);
          res.statusCode = out.status;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(out.body, null, 2));
          return;
        }

        if (url === "/api/v1/alerts/check") {
          const out = await fetchLiveSafetyAlerts(env, vault);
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

        if (url === "/api/chat" && req.method === "POST") {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const rawBody = Buffer.concat(chunks).toString("utf8");
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) {
            if (typeof v === "string") headers.set(k, v);
          }
          const webReq = new Request("http://localhost/api/chat", {
            method: "POST",
            headers,
            body: rawBody,
          });
          const webRes = await handleVaneChatRequest(webReq, env);
          res.statusCode = webRes.status;
          webRes.headers.forEach((v, k) => res.setHeader(k, v));
          if (webRes.body) {
            const reader = webRes.body.getReader();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              res.write(Buffer.from(value));
            }
          }
          res.end();
          return;
        }

        if (url === "/api/mcp" && (req.method === "GET" || req.method === "POST")) {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const webRes =
            req.method === "GET"
              ? await getMcp()
              : await postMcp(
                  new Request("http://localhost/api/mcp", {
                    method: "POST",
                    body: Buffer.concat(chunks).toString("utf8"),
                  })
                );
          res.statusCode = webRes.status;
          webRes.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(await webRes.text());
          return;
        }

        if (url === "/api/v1/agent/assist" && req.method === "POST") {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            const out = await handleAgentAssistRequest(parsed, env);
            res.statusCode = out.status;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify(out.body, null, 2));
          } catch {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Invalid JSON body" }));
          }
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
          },
        },
      },
    },
  };
});
