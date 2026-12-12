/**
 * Configuration du serveur local.
 * Aucune valeur secrète n'a de repli : si APP_SECRET manque en production, le démarrage échoue.
 */
export interface AppConfig {
  env: 'development' | 'test' | 'production';
  host: string;
  port: number;
  dataDir: string;
  appSecret: string;
  allowedOrigins: string[];
  apiRateLimitPerMinute: number;
  maxBodyBytes: number;
  ordersEnabled: boolean;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function readInteger(name: string, raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ConfigError(`${name} doit être un entier entre ${min} et ${max}.`);
  }
  return value;
}

function parseOrigins(raw: string | undefined, fallback: string[]): string[] {
  if (raw === undefined || raw === '') return fallback;
  const origins = raw.split(',').map((value) => value.trim()).filter(Boolean);
  for (const origin of origins) {
    const valid = (() => {
      try {
        return new URL(origin).origin === origin;
      } catch {
        return false;
      }
    })();
    if (!valid) {
      throw new ConfigError(`ALLOWED_ORIGINS contient une origine invalide : ${origin}`);
    }
  }
  return origins;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const rawEnv = env.NODE_ENV ?? 'development';
  if (rawEnv !== 'development' && rawEnv !== 'test' && rawEnv !== 'production') {
    throw new ConfigError('NODE_ENV doit valoir development, test ou production.');
  }
  const appSecret = env.APP_SECRET ?? '';
  if (appSecret.length < 32) {
    throw new ConfigError(
      'APP_SECRET est absent ou trop court (32 caractères minimum). Générez-le avec « npm run secret » et placez-le dans .env.',
    );
  }
  const origins = parseOrigins(env.ALLOWED_ORIGINS, ['http://localhost:5173', 'http://127.0.0.1:5173']);

  return {
    env: rawEnv,
    host: env.HOST && env.HOST.length > 0 ? env.HOST : '0.0.0.0',
    port: readInteger('PORT', env.PORT, 8787, 1, 65535),
    dataDir: env.DATA_DIR && env.DATA_DIR.length > 0 ? env.DATA_DIR : './data',
    appSecret,
    allowedOrigins: origins,
    apiRateLimitPerMinute: readInteger('API_RATE_LIMIT_PER_MINUTE', env.API_RATE_LIMIT_PER_MINUTE, 120, 1, 10_000),
    maxBodyBytes: readInteger('MAX_BODY_BYTES', env.MAX_BODY_BYTES, 1_048_576, 1_024, 50 * 1_048_576),
    ordersEnabled: (env.ORDERS_ENABLED ?? 'false') === 'true',
    logLevel: isLogLevel(env.LOG_LEVEL) ? env.LOG_LEVEL : 'info',
  };
}

function isLogLevel(value: string | undefined): value is AppConfig['logLevel'] {
  return value === 'debug' || value === 'info' || value === 'warn' || value === 'error';
}
