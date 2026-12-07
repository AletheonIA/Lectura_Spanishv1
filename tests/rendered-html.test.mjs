import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";

test("renders the reader and translation panel", async (t) => {
  // The production bundle imports Worker bindings at module scope. This Node
  // HTML check needs no bindings; real D1 behavior is covered by storage tests.
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "cloudflare:workers") {
        return nextResolve("data:text/javascript,export const env = {};", context);
      }
      return nextResolve(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  const response = await worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );

  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("content-type") ?? "",
    /^text\/html\b/i,
  );
  const html = await response.text();
  assert.match(html, /Lectura Spanish Reader/);
  assert.match(html, /El mensaje en la botella/);
  assert.match(html, /aria-label="Spanish reading text"/);
  assert.match(html, /aria-label="Collapse translation panel"/);
});
