/**
 * Entrée du Worker Cloudflare.
 *
 * L'application réelle (routes d'authentification, d'administration et de
 * vitrine) est assemblée dans `app.ts` à partir des mêmes modules que le
 * serveur Node. `/health` reste disponible SANS configuration pour vérifier le
 * binding D1 : c'est un diagnostic, pas l'application.
 */
import { createWorkerApp } from './app.ts';
import { d1Adapter } from './d1-adapter.ts';
import type { WorkerEnv } from './config.ts';

export type { WorkerEnv };

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/health') {
      const db = d1Adapter(env.DB);
      const row = await db.get<{ ok: number }>('SELECT 1 AS ok');
      return Response.json({
        status: 'ok',
        engine: db.engine,
        db: row?.ok === 1,
        scope: 'b3.1-preview',
      });
    }

    // Toute autre requête passe par l'application partagée.
    try {
      return await createWorkerApp(env).fetch(request);
    } catch (error) {
      console.error(JSON.stringify({ level: 'error', msg: 'worker_boot_failed', error: String(error) }));
      return Response.json(
        { error: 'internal_error', message: 'Application indisponible. Aucune donnée n’a été modifiée.' },
        { status: 500 },
      );
    }
  },
};
