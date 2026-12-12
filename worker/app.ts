/**
 * Application Worker : les MÊMES routes et le MÊME cœur HTTP que le serveur
 * Node, avec la base D1 et l'API Fetch comme transport.
 *
 * Ce qui change par rapport à Node :
 *   - la requête est un objet `Request` (en-têtes, URL, corps texte) ;
 *   - la réponse est construite avec `Headers`, les cookies ajoutés un par un ;
 *   - l'adresse cliente vient de `cf-connecting-ip` ;
 *   - une garde Cloudflare Access s'ajoute devant `/api/admin/*` si configurée.
 *
 * Ce qui ne change PAS : validation d'origine, CSRF, limitation de débit,
 * sessions, verrouillage, anti-rejeu, audit. Ils vivent dans le cœur partagé.
 */
import { randomUUID } from 'node:crypto';
import { createHttpCore } from '../server/http/core.ts';
import { portableHeaders, type PortableRequest } from '../server/http/context.ts';
import { createRateLimiter } from '../server/http/rate-limit.ts';
import { createLogger } from '../server/logger.ts';
import { systemRoutes } from '../server/routes/system.ts';
import { authRoutes } from '../server/routes/auth.ts';
import { adminRoutes } from '../server/routes/admin.ts';
import { verifyAccessJwt, type AccessResult } from '../server/auth/access.ts';
import { d1Adapter } from './d1-adapter.ts';
import { workerConfig, type WorkerEnv } from './config.ts';

export interface WorkerApp {
  fetch(request: Request): Promise<Response>;
}

/** Chemins d'administration protégés par la garde Access (défense en profondeur). */
function requiresAccess(pathname: string): boolean {
  return pathname.startsWith('/api/admin/');
}

export function createWorkerApp(env: WorkerEnv): WorkerApp {
  const config = workerConfig(env);
  const logger = createLogger(config.logLevel);
  const db = d1Adapter(env.DB);
  const routes = [...systemRoutes(db), ...authRoutes(db, config), ...adminRoutes(db, config)];
  const core = createHttpCore({ routes, config, logger, limiter: createRateLimiter(config.apiRateLimitPerMinute) });

  return {
    async fetch(request: Request): Promise<Response> {
      const requestId = randomUUID();
      const url = new URL(request.url);

      // Garde Access : active uniquement si ACCESS_AUD et le domaine sont posés.
      if (env.ACCESS_AUD && env.ACCESS_TEAM_DOMAIN && requiresAccess(url.pathname)) {
        const token = request.headers.get('cf-access-jwt-assertion') ?? undefined;
        const result: AccessResult = await verifyAccessJwt(token, {
          teamDomain: env.ACCESS_TEAM_DOMAIN,
          aud: env.ACCESS_AUD,
        });
        if (!result.ok) {
          // Raison journalisée, jamais renvoyée : pas d'indice à un attaquant.
          console.warn(JSON.stringify({ level: 'warn', msg: 'access_refuse', reason: result.reason, path: url.pathname }));
          return new Response(JSON.stringify({ error: 'access_required', message: 'Authentification Access requise.' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
          });
        }
      }

      const ip = request.headers.get('cf-connecting-ip') ?? 'inconnue';
      const portableReq: PortableRequest = {
        method: request.method,
        headers: { ...portableHeaders(Object.fromEntries(request.headers)), 'x-forwarded-for': ip },
        socket: { remoteAddress: ip },
        url,
      };

      const cookies: string[] = [];
      const portableRes = {
        setHeader(name: string, value: string | string[]) {
          if (name.toLowerCase() === 'set-cookie') {
            cookies.length = 0;
            cookies.push(...(Array.isArray(value) ? value : [value]));
          }
        },
      };

      const method = request.method.toUpperCase();
      const hasBody = method !== 'GET' && method !== 'HEAD';
      const bodyText = hasBody ? await request.text() : undefined;

      const outcome = await core.handle({
        req: portableReq,
        res: portableRes,
        bodyText,
        hasBody: hasBody && bodyText !== undefined && bodyText.length > 0,
        requestId,
        state: { db, config, logger, requestId },
      });

      const headers = new Headers();
      for (const [name, value] of Object.entries(outcome.headers)) {
        if (name.toLowerCase() === 'set-cookie') continue;
        headers.set(name, Array.isArray(value) ? value.join(', ') : value);
      }
      for (const cookie of cookies) headers.append('Set-Cookie', cookie);

      logger.info('http', { requestId, method, path: url.pathname, status: outcome.status });
      return new Response(outcome.body === '' ? null : outcome.body, { status: outcome.status, headers });
    },
  };
}
