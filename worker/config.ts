/**
 * Configuration du Worker : elle vient des bindings Cloudflare, jamais de
 * `process.env` (absent du runtime). On réutilise `loadConfig` — la validation,
 * les bornes et les messages d'erreur restent donc les mêmes que côté Node.
 */
import { loadConfig, type AppConfig } from '../server/config.ts';
import type { D1LikeDatabase } from './d1-adapter.ts';

export interface WorkerEnv {
  DB: D1LikeDatabase;
  /** Secret chiffré (wrangler secret), jamais en clair dans le dépôt. */
  APP_SECRET?: string;
  ALLOWED_ORIGINS?: string;
  ENV_NAME?: string;
  API_RATE_LIMIT_PER_MINUTE?: string;
  MAX_BODY_BYTES?: string;
  LOG_LEVEL?: string;
  /** Domaine de l'équipe Access, ex. « mon-equipe.cloudflareaccess.com ». */
  ACCESS_TEAM_DOMAIN?: string;
  /** AUD de l'application Access : active la vérification des jetons. */
  ACCESS_AUD?: string;
}

export function workerConfig(env: WorkerEnv): AppConfig {
  return loadConfig({
    NODE_ENV: env.ENV_NAME ?? 'production',
    APP_SECRET: env.APP_SECRET ?? '',
    ALLOWED_ORIGINS: env.ALLOWED_ORIGINS ?? '',
    API_RATE_LIMIT_PER_MINUTE: env.API_RATE_LIMIT_PER_MINUTE,
    MAX_BODY_BYTES: env.MAX_BODY_BYTES,
    LOG_LEVEL: env.LOG_LEVEL,
    // Sans objet sur Workers (aucun système de fichiers) : valeurs neutralisées.
    DATA_DIR: '/tmp',
    HOST: '0.0.0.0',
    PORT: '8787',
    ORDERS_ENABLED: 'false',
  });
}
