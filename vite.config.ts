import { defineConfig, loadEnv } from 'vite'
import type { Plugin } from 'vite'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import worker from './worker/index'

// Reconnaît les chemins qui pourraient devenir API après normalisation.
// La détection est volontairement plus large que le routage : seul le Worker
// reçoit la cible originale et décide si elle désigne réellement une route.
function mayBeApi(target: string): boolean {
  if (!target.startsWith('/')) return true; // forme de requête ambiguë : échec fermé
  let path = target.split('?', 1)[0];
  for (let depth = 0; depth < 16; depth++) {
    try {
      // La première variante utilise la même normalisation WHATWG que Request.
      // La seconde détecte aussi une éventuelle réduction de séparateurs en amont.
      const candidates = [path, path.replaceAll('\\', '/').replace(/\/{2,}/g, '/')];
      if (candidates.some(candidate => /^\/api(?:\/|$)/i.test(new URL(`http://vite-worker.invalid${candidate}`).pathname))) return true;
      const decoded = decodeURIComponent(path);
      if (decoded === path) return false;
      path = decoded;
    } catch {
      return true; // encodage ambigu : pas de fallback HTML
    }
  }
  return true; // profondeur excessive : pas de fallback HTML
}

function localHostAllowed(host: string | undefined): boolean {
  return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/i.test(host ?? '');
}

// Adaptateur local : toute décision API reste dans le vrai module Worker.
// Aucune connexion réseau n'est créée pour appeler le Worker depuis Vite.
function localWorkerApi(): Plugin {
  function handle(req: IncomingMessage, res: ServerResponse, next: () => void): void {
    // Vite accepte aussi par défaut les IP arbitraires et *.localhost : les
    // limiter ici aux seuls hôtes nécessaires, même pour les chemins API.
    if (!localHostAllowed(req.headers.host)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ error: 'Hôte non autorisé' }));
      return;
    }
    const target = req.url ?? '/';
    if (!mayBeApi(target)) return next();

    void (async () => {
      try {
        const headers = new Headers();
        for (const [name, value] of Object.entries(req.headers)) {
          if (Array.isArray(value)) value.forEach(item => headers.append(name, item));
          else if (value !== undefined) headers.set(name, value);
        }
        const method = req.method ?? 'GET';
        const init: RequestInit & { duplex?: 'half' } = { method, headers };
        if (method !== 'GET' && method !== 'HEAD') {
          init.body = Readable.toWeb(req) as unknown as ReadableStream<Uint8Array>;
          init.duplex = 'half';
        }
        // Origine synthétique locale : le chemin et la query sont conservés.
        const response = await worker.fetch(new Request(`http://vite-worker.invalid${target}`, init));
        res.statusCode = response.status;
        response.headers.forEach((value, name) => res.setHeader(name, value));
        if (method === 'HEAD' || response.body === null) return res.end();
        res.end(new Uint8Array(await response.arrayBuffer()));
      } catch {
        // Échec fermé de l'adaptateur : ne jamais renvoyer d'erreur interne ou HTML.
        if (res.headersSent) return res.destroy();
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.end(JSON.stringify({ error: 'API indisponible' }));
      }
    })();
  }
  return {
    name: 'local-worker-api',
    configureServer(server) {
      server.middlewares.use(handle);
      // Les upgrades WebSocket ne passent pas par les middlewares HTTP.
      server.httpServer?.prependListener('upgrade', (req, socket) => {
        if (!localHostAllowed(req.headers.host)) socket.destroy();
      });
    },
    configurePreviewServer(server) { server.middlewares.use(handle); },
  };
}

// https://vite.dev/config/
export default defineConfig(async ({ mode }) => {
  const plugins = [localWorkerApi(), react(), tailwindcss()];
  try {
    const optionalPlugin = './.vite-source-tags.js';
    const m = await import(optionalPlugin);
    plugins.push(m.sourceTags());
  } catch {
    // The optional preview plugin is not part of the production repository.
  }

  const env = loadEnv(mode, process.cwd(), ['VITE_', 'NEXT_PUBLIC_']);
  const processEnvDefines: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    processEnvDefines[`process.env.${key}`] = JSON.stringify(value);
  }

  return {
    plugins,
    envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
    define: processEnvDefines,
    server: {
      host: '127.0.0.1',
      allowedHosts: ['localhost'],
      cors: false,
    },
    preview: {
      host: '127.0.0.1',
      allowedHosts: ['localhost'],
      cors: false,
    },
  };
})
