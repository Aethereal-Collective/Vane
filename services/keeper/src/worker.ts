import { runKeeperCycle, type KeeperEnv } from "./keeper";

export default {
  async fetch(request: Request, env: KeeperEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json({ ok: true, service: "vane-keeper", dryRun: env.DRY_RUN !== "false" });
    }
    if (request.method === "POST" && url.pathname === "/run") {
      const result = await runKeeperCycle(env);
      return Response.json(result, {
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response("Not Found", { status: 404 });
  },

  async scheduled(_event: ScheduledEvent, env: KeeperEnv, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runKeeperCycle(env));
  },
};
