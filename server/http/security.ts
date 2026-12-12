/**
 * En-têtes de sécurité et contrôles d'origine.
 * Toutes les réponses de l'API sont JSON, non cachées et non encadrables.
 */
import { HttpError } from '../config.ts';
import type { PortableRequest } from './context.ts';

const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export function securityHeaders(): Record<string, string> {
  return {
    'Content-Security-Policy': CONTENT_SECURITY_POLICY,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cache-Control': 'no-store, private',
    Vary: 'Origin',
    // HSTS n'a d'effet qu'en HTTPS ; sans danger en local, utile dès tout hébergement TLS.
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  };
}

/** L'environnement de prévisualisation sert l'application depuis une origine distante. */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

/**
 * Vérifie l'origine d'une requête qui écrit (`Origin` puis `Referer`).
 * - Origine absente des deux en-têtes : refus (fail-closed).
 * - Origine listée dans ALLOWED_ORIGINS : acceptée.
 * - Origine de même hôte (avec un port différent) : acceptée pour le développement local.
 */
export function assertAllowedOrigin(req: PortableRequest, allowedOrigins: string[]): void {
  const originHeader = headerValue(req.headers.origin);
  const refererHeader = headerValue(req.headers.referer);
  const source = originHeader ?? refererHeader;
  if (!source) {
    throw new HttpError(403, 'origin_required', "En-tête Origin (ou Referer) requis pour toute écriture.");
  }
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    throw new HttpError(403, 'origin_invalid', 'Origine invalide.');
  }
  const normalized = `${url.protocol}//${url.host}`;
  if (allowedOrigins.includes(normalized)) return;

  // Développement et prévisualisation : même nom d'hôte que la requête, port différent.
  const requestHost = (headerValue(req.headers['x-forwarded-host']) ?? headerValue(req.headers.host) ?? '').split(':')[0];
  if (requestHost && (url.hostname === requestHost || isLoopbackHost(url.hostname))) return;

  throw new HttpError(403, 'origin_denied', "Origine non autorisée pour cette opération.");
}

function headerValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

/** CORS explicite : jamais `*`, et seulement pour les origines autorisées. */
export function corsHeaders(req: PortableRequest, allowedOrigins: string[]): Record<string, string> {
  const origin = headerValue(req.headers.origin);
  if (!origin) return {};
  const normalized = (() => {
    try {
      const url = new URL(origin);
      return `${url.protocol}//${url.host}`;
    } catch {
      return undefined;
    }
  })();
  if (!normalized) return {};
  const requestHost = (headerValue(req.headers['x-forwarded-host']) ?? headerValue(req.headers.host) ?? '').split(':')[0];
  const sameHost = requestHost && new URL(origin).hostname === requestHost;
  if (!allowedOrigins.includes(normalized) && !sameHost && !isLoopbackHost(new URL(origin).hostname)) {
    return {};
  }
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-CSRF-Token, X-Request-Id',
    'Access-Control-Max-Age': '600',
  };
}
