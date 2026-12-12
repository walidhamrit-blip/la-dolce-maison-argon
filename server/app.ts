/**
 * Assemble le serveur local : configuration, base, routes, protections.
 * Utilisable directement par les tests (écoute sur un port éphémère).
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { HttpError, type AppConfig } from './config.ts';
import type { Db } from './db/contract.ts';
import { openSqliteDb } from './db/sqlite.ts';
import { createLogger, type Logger } from './logger.ts';
import { createEngine, type Route } from './http/router.ts';
import { assertAllowedOrigin, corsHeaders, securityHeaders } from './http/security.ts';
import { createRateLimiter } from './http/rate-limit.ts';
import { systemRoutes } from './routes/system.ts';
import { authRoutes } from './routes/auth.ts';
import { adminRoutes } from './routes/admin.ts';
import { getSettings } from './repositories/settings.ts';
import { appliedMigrations, migrate } from './migrations.ts';

export interface App {
  server: Server;
  db: Db;
  config: AppConfig;
  logger: Logger;
  /** Démarre l'écoute ; renvoie le port réellement utilisé. */
  listen(port?: number): Promise<number>;
  close(): Promise<void>;
}

export async function buildApp(config: AppConfig, options: { db?: Db } = {}): Promise<App> {
  const logger = createLogger(config.logLevel);
  mkdirSync(config.dataDir, { recursive: true });
  const db = options.db ?? openSqliteDb(join(config.dataDir, 'shop.db'));
  // Le schema est garanti a l'ouverture : l'executeur de migrations est
  // desormais asynchrone, il ne peut donc plus etre appele en passant.
  await migrate(db);
  const routes: Route[] = [...systemRoutes(db), ...authRoutes(db, config), ...adminRoutes(db, config)];
  const engine = createEngine(routes);
  const limiter = createRateLimiter(config.apiRateLimitPerMinute);

  const server = createServer(async (req, res) => {
    const requestId = randomUUID();
    const send = (status: number, payload: unknown, extraHeaders: Record<string, string> = {}) => {
      const body = JSON.stringify(payload);
      res.writeHead(status, {
        ...securityHeaders(),
        ...corsHeaders(req, config.allowedOrigins),
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body).toString(),
        'X-Request-Id': requestId,
        ...extraHeaders,
      });
      res.end(body);
      logger.info('http', { requestId, method: req.method, path: safePath(req.url), status });
    };

    try {
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      const pathname = url.pathname;

      if (req.method === 'OPTIONS') {
        res.writeHead(204, { ...securityHeaders(), ...corsHeaders(req, config.allowedOrigins) });
        res.end();
        return;
      }

      if (!pathname.startsWith('/api/')) {
        throw new HttpError(404, 'not_found', 'Chemin inconnu. L’API vit sous /api/.');
      }

      const ip = (req.socket.remoteAddress ?? 'inconnue').replace(/^::ffff:/, '');
      if (!limiter.hit(`api:${ip}`)) {
        throw new HttpError(429, 'rate_limited', 'Trop de requêtes. Patientez une minute.');
      }

      const matched = engine.match(req.method ?? 'GET', pathname);
      if (!matched) throw new HttpError(404, 'not_found', 'Route inconnue.');

      const isWrite = matched.route.write === true || !['GET', 'HEAD'].includes(req.method ?? 'GET');
      if (isWrite) assertAllowedOrigin(req, config.allowedOrigins);
      const hasBody =
        Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding'] !== undefined;
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method ?? 'GET') && hasBody && !hasJsonContentType(req)) {
        throw new HttpError(415, 'content_type', 'Content-Type: application/json est requis.');
      }

      const body =
        (req.method === 'GET' || req.method === 'HEAD') ? undefined
        : hasBody ? await readJsonBody(req, config.maxBodyBytes)
        : undefined;
      const state = { db, config, logger, requestId };

      const result = await matched.route.handler({
        req,
        res,
        method: req.method ?? 'GET',
        pathname,
        search: url.searchParams,
        params: matched.params,
        body,
        requestId,
        state,
      });

      const status = req.method === 'POST' ? 201 : 200;
      send(status, result ?? {});
    } catch (error) {
      const err = normalizeError(error);
      if (err.status >= 500) {
        logger.error('erreur interne', { requestId, message: err.message });
      }
      send(err.status, { error: err.code, message: err.message, ...(err.details ?? {}) }, err.headers);
    }
  });

  return {
    server,
    db,
    config,
    logger,
    listen(port = config.port) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, config.host, () => {
          const address = server.address();
          resolve(typeof address === 'object' && address ? address.port : port);
        });
      });
    },
    close() {
      return new Promise((resolve) => {
        server.close(() => {
          db.close();
          resolve();
        });
      });
    },
  };
}

function safePath(rawUrl: string | undefined): string {
  if (!rawUrl) return '/';
  try {
    return new URL(rawUrl, 'http://localhost').pathname;
  } catch {
    return '/invalide';
  }
}

function hasJsonContentType(req: IncomingMessage): boolean {
  const header = req.headers['content-type'];
  return typeof header === 'string' && header.toLowerCase().startsWith('application/json');
}

function readJsonBody(req: IncomingMessage, maxBytes: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new HttpError(413, 'body_too_large', 'Corps de requête trop volumineux.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', () => reject(new HttpError(400, 'body_read_error', 'Lecture du corps impossible.')));
    req.on('end', () => {
      if (chunks.length === 0) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'invalid_json', 'JSON invalide.'));
      }
    });
  });
}

function normalizeError(error: unknown): {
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

/** Outils de diagnostic exposés au démarrage, jamais au navigateur. */
export async function describeStartup(config: AppConfig, db: Db): Promise<Record<string, unknown>> {
  const settings = await getSettings(db);
  return {
    env: config.env,
    engine: db.engine,
    data_dir: config.dataDir,
    migrations: await appliedMigrations(db),
    demo: true,
    orders_enabled: settings.orders_enabled === 1,
    data_dir_present: existsSync(config.dataDir),
  };
}
