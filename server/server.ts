/**
 * Point d'entrée du serveur local d'administration.
 * Usage : npm run dev:server (ou server:start après build).
 * Aucun accès réseau sortant, aucun déploiement : écoute uniquement sur HOST:PORT.
 */
import { loadConfig, ConfigError } from './config.ts';
import { buildApp, describeStartup } from './app.ts';

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`[config] ${error.message}`);
      console.error('[config] Copiez .env.example vers .env puis générez APP_SECRET avec « npm run secret ».');
      process.exitCode = 1;
      return;
    }
    throw error;
  }

  const app = await buildApp(config);
  const port = await app.listen();
  const startup = await describeStartup(config, app.db);
  app.logger.info('serveur prêt', { port, ...startup });
  console.log(`\n  La Dolce Maison — administration locale (Phase 1)`);
  console.log(`  http://localhost:${port}/api/health`);
  console.log(`  Données de démonstration • commandes : ${startup.orders_enabled ? 'OUI (inattendu)' : 'non'}\n`);

  const shutdown = async (signal: string) => {
    app.logger.info('arrêt demandé', { signal });
    await app.close();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

void main();
