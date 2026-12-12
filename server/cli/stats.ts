/** npm run stats — état local, lecture seule. */
import { loadConfig } from '../config.ts';
import { openDatabase } from '../db.ts';
import { appliedMigrations } from '../migrations.ts';
import { getSettings } from '../repositories/settings.ts';

const config = loadConfig();
const db = openDatabase(`${config.dataDir}/shop.db`);
const settings = getSettings(db);
const audit = db.get<{ c: number }>(`SELECT count(*) AS c FROM audit_events`);

console.log(`Base locale : ${db.engine} (${config.dataDir}/shop.db)`);
console.log(`Migrations : ${appliedMigrations(db).join(', ')}`);
console.log(`Boutique : ${settings.shop_name} — devise ${settings.currency_code} (${settings.currency_scale} décimales)`);
console.log(`Commandes : ${settings.orders_enabled === 1 ? 'activées (inattendu en Phase 1)' : 'désactivées'}`);
console.log(`Entrées d’audit : ${audit?.c ?? 0}`);
db.close();
