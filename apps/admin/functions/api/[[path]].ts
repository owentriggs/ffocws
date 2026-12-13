// Cloudflare Pages Function: forwards /api/* to the API Worker (API_URL in wrangler.jsonc).
// Keeping the API on this site's own origin means the staff sign-in cookie (ffocws_staff) belongs
// to this site only, and the browser sends it with every /api call.
// Local dev does the same with the Vite / Astro dev proxy to http://localhost:8787.

type Env = { API_URL?: string };

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (!env.API_URL) return Response.json({ error: 'api_url_not_set' }, { status: 503 });
  const url = new URL(request.url);
  const target = new URL(url.pathname.replace(/^\/api/, '') || '/', env.API_URL);
  target.search = url.search;
  return fetch(new Request(target, request));
};
