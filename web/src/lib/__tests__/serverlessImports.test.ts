import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { expect, it } from "vitest";

// Vercel runs api/ as plain Node modules, where a relative import without an extension crashes the route.
it("gives every relative import reachable from api/ a file extension", () => {
  const queue = (readdirSync(resolve("api"), { recursive: true }) as string[])
    .filter((f) => f.endsWith(".ts"))
    .map((f) => resolve("api", f));
  const seen = new Set<string>();
  const bad: string[] = [];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, clause, spec] of readFileSync(file, "utf8").matchAll(
      /^(?:import|export)\s([^;]*?)\sfrom\s+"(\.[^"]+)"/gm
    )) {
      if (clause.startsWith("type ")) continue;
      if (!spec.endsWith(".js")) bad.push(`${file}: ${spec}`);
      const target = join(dirname(file), spec.replace(/\.js$/, "") + ".ts");
      if (existsSync(target)) queue.push(target);
    }
  }
  expect(seen.size).toBeGreaterThan(8);
  expect(bad).toEqual([]);
});
