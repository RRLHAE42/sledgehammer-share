// Shim: in this build every macro runs in the MCP server process and sends its
// generated Figma code to the bridge (the VS Code play button) as one "execute" call.
export const READ_TIMEOUT_MS = 10_000;
export const WRITE_TIMEOUT_MS = 30_000;

type Exec = (code: string, args: Record<string, unknown>, timeoutMs: number) => Promise<any>;
let executor: Exec | null = null;
export function setExecutor(fn: Exec) { executor = fn; }

export async function executePluginCode(code: string, args?: Record<string, unknown>, timeoutMs = WRITE_TIMEOUT_MS):
  Promise<{ success: boolean; result?: any; error?: string }> {
  if (!executor) return { success: false, error: "Sledgehammer executor not set" };
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args ?? {})) clean[k] = v === undefined ? null : v;
  try { return { success: true, result: await executor(code, clean, timeoutMs) }; }
  catch (err: any) { return { success: false, error: String(err && err.message ? err.message : err) }; }
}
