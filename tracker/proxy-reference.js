// Cloudflare Worker: fixed-destination read-only proxy for SpaceX's public Starship JSON.
// Deploy this Worker, then paste its HTTPS URL into the tracker's Feed URL field.
const SOURCE = 'https://sxcontent9668.azureedge.us/cms-assets/starship_tracker_public.json';
export default {
  async fetch(request, env, ctx) {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Accept', 'Cache-Control': 'public, max-age=10' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers });
    const url = new URL(request.url);
    if (url.pathname !== '/' && url.pathname !== '/telemetry') return new Response('Not found', { status: 404, headers });
    const cache = caches.default;
    const cacheKey = new Request(url.origin + '/telemetry', { method: 'GET' });
    let res = await cache.match(cacheKey);
    if (!res) {
      try {
        const upstream = await fetch(SOURCE, { headers: { Accept: 'application/json', 'User-Agent': 'StarshipFleetTracker/1.0 (public telemetry dashboard)' }, cf: { cacheTtl: 10, cacheEverything: true } });
        if (!upstream.ok) return new Response(JSON.stringify({ error: 'SpaceX upstream returned ' + upstream.status }), { status: 502, headers: { ...headers, 'Content-Type': 'application/json' } });
        // Runtime handles the gzip response automatically when reading body as text.
        const body = await upstream.text();
        JSON.parse(body); // Verify upstream data is valid JSON before publishing.
        res = new Response(body, { headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });
        ctx.waitUntil(cache.put(cacheKey, res.clone()));
      } catch (e) {
        return new Response(JSON.stringify({ error: 'SpaceX telemetry unavailable' }), { status: 502, headers: { ...headers, 'Content-Type': 'application/json' } });
      }
    }
    const output = new Response(res.body, res);
    for (const [k, v] of Object.entries(headers)) output.headers.set(k, v);
    return output;
  }
};
