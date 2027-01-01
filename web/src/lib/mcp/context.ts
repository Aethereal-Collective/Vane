import { resolveVaultParam } from "../apiHandlers.js";

export interface ToolContext {
  args: Record<string, unknown>;
  env: Record<string, string | undefined>;
  rpcUrl: string;
  /** The router from the environment, for reads that are not about one vault. */
  routerId: string;
  vaultParam: string | undefined;
  resolvedVault: ReturnType<typeof resolveVaultParam>;
  activeRouterId: string;
}
