// Minimal bindings used by the starter; the translation service declares D1's local surface.
declare module 'cloudflare:workers' {
  export const env: { DB?: D1Database };
}
interface Fetcher {
  fetch(request: Request): Promise<Response>;
}
