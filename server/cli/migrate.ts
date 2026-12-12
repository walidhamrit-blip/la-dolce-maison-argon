/** npm run db:migrate — applique les migrations locales (aucune base distante). */
import { loadConfig } from '../config.ts';
import { openDatabase } from '../db.ts';
import { appliedMigrations } from '../migrations.ts';

const config = loadConfig();
const db = openDatabase(`${config.dataDir}/shop.db`);
const version = appliedMigrations(db);
console.log(`Base : ${config.dataDir}/shop.db (${db.engine})`);
console.log(`Migrations appliquées : ${version.length === 0 ? 'aucune' : version.join(', ')}`);
db.close();
