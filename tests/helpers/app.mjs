/**
 * Outils de test partagés.
 * Crée une application isolée (base en mémoire, dossier de données temporaire)
 * et démarre un serveur sur un port éphémère. Aucune base réelle n'est touchée.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../../server/app.ts';
import { loadConfig } from '../../server/config.ts';

export const TEST_SECRET = 'secret-de-test-suffisamment-long-pour-la-validation';

export function testConfig(overrides = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'ldm-test-'));
  const config = loadConfig({
    NODE_ENV: 'test',
    APP_SECRET: TEST_SECRET,
    DATA_DIR: dataDir,
    ALLOWED_ORIGINS: 'http://localhost:5173',
    LOG_LEVEL: 'error',
    ...overrides,
  });
  return { config, dataDir, cleanup: () => rmSync(dataDir, { recursive: true, force: true }) };
}

/**
 * Démarre l'application de test. `fetch` local vers 127.0.0.1 — jamais l'extérieur.
 */
export async function startTestApp(overrides = {}) {
  const { config, dataDir, cleanup } = testConfig(overrides);
  const app = await buildApp(config);
  const port = await app.listen(0);
  const base = `http://127.0.0.1:${port}`;

  async function request(path, { method = 'GET', body, headers = {}, origin = 'http://localhost:5173' } = {}) {
    const finalHeaders = { ...headers };
    if (origin !== null) finalHeaders.origin = origin;
    let payload;
    if (body !== undefined) {
      finalHeaders['content-type'] = 'application/json';
      payload = typeof body === 'string' ? body : JSON.stringify(body);
    }
    const response = await fetch(base + path, { method, headers: finalHeaders, body: payload });
    const text = await response.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { status: response.status, headers: response.headers, json, text };
  }

  return {
    app,
    base,
    request,
    dataDir,
    async close() {
      await new Promise((resolve) => app.server.close(resolve));
      app.db.close();
      cleanup();
    },
  };
}
