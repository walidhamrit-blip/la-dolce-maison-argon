// Aucun endpoint métier ni authentification. Les routes API ne servent jamais la SPA.
// Le classement ne confère aucun accès : toutes les opérations restent indisponibles.
type ApiArea = 'root' | 'orders' | 'admin' | 'other';

function apiArea(pathname: string): ApiArea | null {
  if (pathname === '/api' || pathname === '/api/') return 'root';
  if (!pathname.startsWith('/api/')) return null;
  // Seules ces formes réservées sont reconnues ; aucune n'est opérationnelle.
  if (/^\/api\/orders(?:\/[^/]+)?\/?$/.test(pathname) || /^\/api\/checkout\/?$/.test(pathname)) return 'orders';
  if (/^\/api\/admin\/?$/.test(pathname)) return 'admin';
  return 'other';
}

function jsonError(message: string, status: number, headers?: Record<string, string>): Response {
  return Response.json({ error: message }, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self'; upgrade-insecure-requests",
      'Strict-Transport-Security': 'max-age=31536000',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'X-Frame-Options': 'DENY',
      ...headers,
    },
  });
}

export default {
  fetch(request: Request): Response {
    const area = apiArea(new URL(request.url).pathname);
    if (area === null || area === 'other') return jsonError('Chemin indisponible', 404);
    // Le seul chemin générique identifié ne prend en charge que GET ; aucun
    // chemin métier ou admin ne devient accessible quelle que soit la méthode.
    if (area === 'root' && request.method !== 'GET') {
      return jsonError('Méthode non autorisée', 405, { Allow: 'GET' });
    }
    return jsonError('API indisponible', 503);
  },
};
