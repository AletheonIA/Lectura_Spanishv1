import { readFile } from "node:fs/promises";

export async function checkLocalTranslationService(runtimePath = new URL("../.local/runtime.json", import.meta.url)) {
  let runtime;
  try {
    runtime = JSON.parse(await readFile(runtimePath, "utf8"));
  } catch {
    return { ok: false, message: "Local translation service is not configured. Start `npm run dev:local` first." };
  }
  if (typeof runtime.url !== "string" || typeof runtime.serviceToken !== "string") {
    return { ok: false, message: "Local translation service runtime configuration is incomplete." };
  }
  try {
    const health = await fetch(`${runtime.url}/health`, { signal: AbortSignal.timeout(2_000) });
    if (!health.ok) return { ok: false, message: `Local translation service health check failed (HTTP ${health.status}).` };
    const lookup = await fetch(`${runtime.url}/v1/words/status`, {
      headers: { "content-type": "application/json", "x-service-token": runtime.serviceToken },
      signal: AbortSignal.timeout(2_000),
    });
    if (!lookup.ok) return { ok: false, message: `Local translation dictionary check failed (HTTP ${lookup.status}).` };
    const inventory = await lookup.json();
    if (!Number.isSafeInteger(inventory.forms) || inventory.forms < 1) return { ok: false, message: 'The local service is active, but the dictionary is empty. Run `npm run dictionary:grow` to populate supported reading vocabulary.' };
    return { ok: true, message: `Local translation service and dictionary are active (${inventory.forms.toLocaleString()} word forms).` };
  } catch {
    return { ok: false, message: "Local translation service is not active. Start `npm run dev:local` before starting the reader." };
  }
}

const invokedDirectly = process.argv[1] && new URL(import.meta.url).pathname.toLowerCase() === new URL(`file://${process.argv[1].replaceAll("\\", "/")}`).pathname.toLowerCase();
if (invokedDirectly) {
  const result = await checkLocalTranslationService();
  console.log(result.message);
  if (!result.ok) process.exitCode = 1;
}
