/**
 * Cœur HTTP partagé Node / Workers.
 *
 * Il applique, dans l'ordre, les protections qui ne doivent JAMAIS dépendre du
 * runtime : refus des chemins hors API, limitation de débit, correspondance de
 * route, contrôle d'origine sur les écritures, exigence de JSON, lecture bornée
 * du corps, exécution du handler, traduction des erreurs.
 *
 * Les deux runtimes n'apportent que le transport : lire les octets, écrire la
 * réponse. Aucune règle de sécurité n'est dupliquée ailleurs.
 */
import { HttpError, type AppConfig } from '../config.ts';
import type { Logger } from '../logger.ts';
import { createEngine, type Route } from './router.ts';
import { assertAllowedOrigin, corsHeaders, securityHeaders } from './security.ts';
import { byteLength, clientAddress, type HttpOutcome, type PortableRequest, type PortableResponse } from './context.ts';

export interface RateLimiter {
  hit(key: string): boolean;
}

export interface HttpCore {
  handle(input: {
    req: PortableRequest;
    res: PortableResponse;
    bodyText?: string;
    hasBody: boolean;
    requestId: string;
    /** Contexte métier fourni par le runtime (base, configuration, journal). */
    state: unknown;
  }): Promise<HttpOutcome>;
}

export function createHttpCore(options: {
  routes: Route[];
  config: AppConfig;
  logger: Logger;
  limiter: RateLimiter;
}): HttpCore {
  const { config, logger, limiter } = options;
  const engine = createEngine(options.routes);

  return {
    async handle({ req, res, bodyText, hasBody, requestId, state }): Promise<HttpOutcome> {
      const method = req.method;
      const pathname = req.url.pathname;

      const finish = (status: number, payload: unknown, extra: Record<string, string | string[]> = {}): HttpOutcome => {
        const body = JSON.stringify(payload);
        return {
          status,
          body,
          headers: {
            ...securityHeaders(),
            ...corsHeaders(req, config.allowedOrigins),
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': String(byteLength(body)),
            'X-Request-Id': requestId,
            ...extra,
          },
        };
      };

      try {
        if (method === 'OPTIONS') {
          return {
            status: 204,
            body: '',
            headers: { ...securityHeaders(), ...corsHeaders(req, config.allowedOrigins), 'X-Request-Id': requestId },
          };
        }

        if (!pathname.startsWith('/api/')) {
          throw new HttpError(404, 'not_found', 'Chemin inconnu. L’API vit sous /api/.');
        }

        if (!limiter.hit(`api:${clientAddress(req)}`)) {
          throw new HttpError(429, 'rate_limited', 'Trop de requêtes. Patientez une minute.');
        }

        const matched = engine.match(method, pathname);
        if (!matched) throw new HttpError(404, 'not_found', 'Route inconnue.');

        const isWrite = matched.route.write === true || !['GET', 'HEAD'].includes(method);
        if (isWrite) assertAllowedOrigin(req, config.allowedOrigins);

        if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && hasBody) {
          const contentType = req.headers['content-type'];
          if (typeof contentType !== 'string' || !contentType.toLowerCase().startsWith('application/json')) {
            throw new HttpError(415, 'content_type', 'Content-Type: application/json est requis.');
          }
        }

        const body = method === 'GET' || method === 'HEAD' ? undefined : parseBody(bodyText, hasBody, config.maxBodyBytes);

        const result = await matched.route.handler({
          req,
          res,
          method,
          pathname,
          search: req.url.searchParams,
          params: matched.params,
          body,
          requestId,
          state,
        } as never);

        return finish(method === 'POST' ? 201 : 200, result ?? {});
      } catch (error) {
        const err = normalizeError(error);
        if (err.status >= 500) logger.error('erreur interne', { requestId, message: err.message });
        return finish(err.status, { error: err.code, message: err.message, ...(err.details ?? {}) }, err.headers ?? {});
      }
    },
  };
}

function parseBody(bodyText: string | undefined, hasBody: boolean, maxBytes: number): unknown {
  if (!hasBody || !bodyText) return undefined;
  if (byteLength(bodyText) > maxBytes) {
    throw new HttpError(413, 'body_too_large', 'Corps de requête trop volumineux.');
  }
  try {
    return JSON.parse(bodyText);
  } catch {
    throw new HttpError(400, 'invalid_json', 'JSON invalide.');
  }
}

export function normalizeError(error: unknown): {
  status: number;
  code: string;
  message: string;
  headers?: Record<string, string>;
  details?: unknown;
} {
  if (error instanceof HttpError) {
    const details =
      error.details && typeof error.details === 'object' ? (error.details as Record<string, unknown>) : undefined;
    // Le délai de verrouillage est exposé en en-tête standard en plus du corps.
    const headers =
      typeof details?.retryAfterSeconds === 'number'
        ? { 'Retry-After': String(Math.ceil(details.retryAfterSeconds)) }
        : undefined;
    return { status: error.status, code: error.code, message: error.message, details, headers };
  }
  if (error instanceof Error && (error as Error & { status?: number }).status === 405) {
    return { status: 405, code: 'method_not_allowed', message: 'Méthode non autorisée.', headers: { Allow: 'GET, POST' } };
  }
  return {
    status: 500,
    code: 'internal_error',
    message: 'Erreur interne. Aucune donnée n’a été modifiée.',
  };
}
