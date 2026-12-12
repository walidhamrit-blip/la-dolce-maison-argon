/** Journalisation structurée minimale, expurgée par construction. */
import type { AppConfig } from './config.ts';

type Level = 'debug' | 'info' | 'warn' | 'error';

const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface Logger {
  debug(message: string, fields?: Record<string, unknown>): void;
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

/** Ne journalise jamais d'en-tête d'authentification ni de cookie, quoi qu'il arrive. */
const FORBIDDEN_FIELDS = /cookie|authorization|token|secret|password|totp/i;

export function createLogger(level: Level): Logger {
  const threshold = ORDER[level];
  const emit = (entryLevel: Level, message: string, fields?: Record<string, unknown>) => {
    if (ORDER[entryLevel] < threshold) return;
    const safe: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields ?? {})) {
      if (FORBIDDEN_FIELDS.test(key)) continue;
      safe[key] = value;
    }
    const line = JSON.stringify({
      t: new Date().toISOString(),
      level: entryLevel,
      msg: message,
      ...safe,
    });
    if (entryLevel === 'error' || entryLevel === 'warn') console.error(line);
    else console.log(line);
  };
  return {
    debug: (message, fields) => emit('debug', message, fields),
    info: (message, fields) => emit('info', message, fields),
    warn: (message, fields) => emit('warn', message, fields),
    error: (message, fields) => emit('error', message, fields),
  };
}

export function loggerFromConfig(config: AppConfig): Logger {
  return createLogger(config.logLevel);
}
