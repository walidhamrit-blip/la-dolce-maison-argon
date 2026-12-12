/** Routes système : santé, phase, réglages publics, jeton de thème. */
import type { Db } from '../db/contract.ts';
import { appliedMigrations } from '../migrations.ts';
import { getSettings, publicTheme } from '../repositories/settings.ts';
import type { Route } from '../http/router.ts';

export const PHASE = 'phase-1-local';

export function systemRoutes(db: Db): Route[] {
  return [
    {
      method: 'GET',
      pattern: '/api/health',
      handler: async () => {
        const settings = await getSettings(db);
        return {
          status: 'ok',
          phase: PHASE,
          engine: db.engine,
          migrations: await appliedMigrations(db),
          demo_data: true,
          orders_enabled: settings.orders_enabled === 1,
          detail: 'Serveur local de développement. Aucune commande ni paiement réel. Décision base : voir docs/BACKOFFICE-02-PHASE-1-RAPPORT.md.',
        };
      },
    },
    {
      method: 'GET',
      pattern: '/api/phase',
      handler: async () => ({
        phase: PHASE,
        mode: 'local',
        demo: true,
        features: {
          catalog_admin: false,
          orders: false,
          payments: false,
          auth: true,
          storefront_dynamic: false,
        },
        note: 'Les fonctionnalités s’activent phase par phase, après validation du propriétaire.',
      }),
    },
    {
      method: 'GET',
      pattern: '/api/settings/public',
      handler: async () => {
        const settings = await getSettings(db);
        // Projection strictement publique : ni version, ni identifiant technique interne.
        return {
          shop_name: settings.shop_name,
          tagline: settings.tagline ?? '',
          currency_code: settings.currency_code,
          currency_scale: settings.currency_scale,
          locale_default: settings.locale_default,
          theme: await publicTheme(db),
          demo: true,
        };
      },
    },
    {
      method: 'GET',
      pattern: '/api/theme',
      handler: async () => await publicTheme(db),
    },
    {
      method: 'GET',
      pattern: '/api/backups',
      handler: async () => ({
        enabled: false,
        note: 'Utilisez « npm run backup » en local, ou /api/admin/backup/save une fois connecté.',
      }),
    },
    {
      method: 'GET',
      pattern: '/api/audit',
      handler: async () => ({
        enabled: false,
        note: 'Consultez le journal via /api/admin/audit (authentification requise).',
      }),
    },
  ];
}

