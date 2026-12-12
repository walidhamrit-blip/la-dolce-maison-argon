import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { toolingScripts, shouldInjectTooling } from './scripts/tooling-plugin.ts'

// https://vite.dev/config/
export default defineConfig(async ({ mode }) => {
  const plugins = [react(), tailwindcss(), toolingScripts(shouldInjectTooling(mode))];
  try {
    // @ts-expect-error — fichier fourni uniquement par l'environnement de prévisualisation.
    const m = await import('./.vite-source-tags.js');
    plugins.push(m.sourceTags());
  } catch {
    // Absent hors prévisualisation : le build reste valide sans ce plugin.
  }

  const env = loadEnv(mode, process.cwd(), ['VITE_', 'NEXT_PUBLIC_']);
  const processEnvDefines: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    processEnvDefines[`process.env.${key}`] = JSON.stringify(value);
  }

  // Serveur d'administration local. Le navigateur n'appelle que /api/ (même origine) ;
  // c'est Vite qui relaie vers le processus Node. Les deux sont locaux.
  const apiTarget = `http://127.0.0.1:${process.env.ADMIN_PORT ?? '8787'}`;

  return {
    plugins,
    envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
    define: processEnvDefines,
    server: {
      host: true,
      allowedHosts: true as const,
      // /admin est une route de la SPA : elle doit renvoyer index.html après actualisation.
      historyApiFallback: true,
      proxy: {
        '/api': { target: apiTarget, changeOrigin: false, cookieDomainRewrite: 'localhost' },
      },
    },
  };
})
