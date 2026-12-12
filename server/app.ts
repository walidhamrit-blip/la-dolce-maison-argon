/**
 * Adaptateur Node du cœur HTTP.
 *
 * Tout ce qui est commun aux deux runtimes (protections, routage, erreurs) vit
 * dans `http/core.ts`. Ce fichier ne fait plus que le transport : lire le corps
 * de la requête `node:http`, fournir une vue portable de la requête, écrire la
 * réponse. Le Worker (`worker/app.ts`) fait exactement la même chose avec l'API
 * Fetch, et les deux partagent donc les mêmes règles de sécurité.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { HttpError, type AppConfig } from './config.ts';
import type { Db } from './db/contract.ts';
import { openSqliteDb } from './db/sqlite.ts';
import { createLogger, type Logger } from './logger.ts';
import type { Route } from './http/router.ts';
import { assertAllowedOrigin, corsHeaders, securityHeaders } from './http/security.ts';
import { createRateLimiter } from './http/rate-limit.ts';
import { createHttpCore, normalizeError } from './http/core.ts';
import { portableHeaders, type PortableRequest } from './http/context.ts';
import { appliedMigrations, migrate } from './migrations.ts';
import { getSettings } from './repositories/settings.ts';
import { systemRoutes } from './routes/system.ts';
import { authRoutes } from './routes/auth.ts';
import { adminRoutes } from './routes/admin.ts';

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
  // Le schéma est garanti à l'ouverture : l'exécuteur de migrations est
  // asynchrone, il ne peut plus être appelé en passant.
  await migrate(db);

  const routes: Route[] = [...systemRoutes(db), ...authRoutes(db, config), ...adminRoutes(db, config)];
  const core = createHttpCore({ routes, config, logger, limiter: createRateLimiter(config.apiRateLimitPerMinute) });

  const server = createServer(async (req, res) => {
    const requestId = randomUUID();
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const ip = (req.socket.remoteAddress ?? 'inconnue').replace(/^::ffff:/, '');
    const host = req.headers.host ?? 'localhost';

    // Vue portable : mêmes noms de champs que ce qu'attendent les routes.
    const portableReq: PortableRequest = {
      method,
      headers: {
        ...portableHeaders(req.headers),
        // L'adresse réellement vue par le serveur, comme en Worker.
        'x-forwarded-for': portableHeaders(req.headers)['x-forwarded-for'] ?? ip,
        host,
      },
      socket: { remoteAddress: ip },
      url,
    };

    let cookieHeader: string[] = [];
    const written: Record<string, string> = {};
    const portableRes = {
      setHeader(name: string, value: string | string[]) {
        if (name.toLowerCase() === 'set-cookie') {
          // Même sémantique que `ServerResponse.setHeader` : la dernière valeur gagne.
          cookieHeader = Array.isArray(value) ? value : [value];
          return;
        }
        written[name] = Array.isArray(value) ? value.join(', ') : value;
      },
    };

    const hasBody = Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding'] !== undefined;
    const isRead = method === 'GET' || method === 'HEAD';

    try {
      const bodyText = isRead || !hasBody ? undefined : await readRawBody(req, config.maxBodyBytes);
      const outcome = await core.handle({
        req: portableReq,
        res: portableRes,
        bodyText,
        hasBody,
        requestId,
        state: { db, config, logger, requestId },
      });
      const headers: Record<string, string | string[]> = { ...outcome.headers, ...written };
      if (cookieHeader.length > 0) headers['Set-Cookie'] = cookieHeader;
      res.writeHead(outcome.status, headers);
      res.end(outcome.body);
      logger.info('http', { requestId, method, path: url.pathname, status: outcome.status });
    } catch (error) {
      // Erreur de transport (corps illisible, trop volumineux) : on répond
      // malgré tout en JSON, avec les mêmes en-têtes que le cœur.
      const err = normalizeError(error);
      const payload = JSON.stringify({ error: err.code, message: err.message, ...(err.details ?? {}) });
      res.writeHead(err.status, {
        ...securityHeaders(),
        ...corsHeaders(portableReq, config.allowedOrigins),
        ...(err.headers ?? {}),
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': String(Buffer.byteLength(payload)),
        'X-Request-Id': requestId,
      });
      res.end(payload);
      if (err.status >= 500) logger.error('erreur interne', { requestId, message: err.message });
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
          void db.close();
          resolve();
        });
      });
    },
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

/**
 * Lit le corps brut, en refusant au-delà de la limite configurée.
 *
 * Le dépassement ne coupe PAS la socket : on cesse simplement de mémoriser et on
 * laisse le reste s'écouler, pour pouvoir répondre proprement en 413. Détruire la
 * requête ici supprimait la réponse (le client ne voyait qu'une erreur réseau).
 */
function readRawBody(req: IncomingMessage, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (tooLarge) return;
      if (size > maxBytes) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', () =>
      reject(Object.assign(new Error('Lecture du corps impossible.'), { status: 400, code: 'body_read_error' })),
    );
    req.on('end', () => {
      if (tooLarge) {
        reject(new HttpError(413, 'body_too_large', 'Corps de requête trop volumineux.'));
        return;
      }
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
  });
}

export { assertAllowedOrigin };
