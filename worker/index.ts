/**
 * Worker minimal B3.1 Preview.
 *
 * Il ne sert qu'a prouver que le runtime Workers, le binding D1 et l'adaptateur
 * fonctionnent ensemble. Aucune route metier, aucun secret, aucune donnee reelle.
 */
import { d1Adapter, type D1LikeDatabase } from './d1-adapter';

export interface Env {
  DB: D1LikeDatabase;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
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

    return new Response('Not found', { status: 404 });
  },
};
