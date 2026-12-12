/** npm run db:migrate — applique les migrations locales (aucune base distante). */
import { loadConfig } from '../config.ts';
import { openSqliteDb } from '../db/sqlite.ts';
import { appliedMigrations, migrate } from '../migrations.ts';

const config = loadConfig();
const db = openSqliteDb(`${config.dataDir}/shop.db`);
// `migrate` renvoie uniquement ce qui vient d'etre applique ; la liste complete
// vient du journal, lu apres coup.
const applied = await migrate(db);
const version = await appliedMigrations(db);
console.log(`Base : ${config.dataDir}/shop.db (${db.engine})`);
console.log(`Nouvelles migrations : ${applied.length === 0 ? 'aucune' : applied.join(', ')}`);
console.log(`Migrations appliquées : ${version.length === 0 ? 'aucune' : version.join(', ')}`);
await db.close();
