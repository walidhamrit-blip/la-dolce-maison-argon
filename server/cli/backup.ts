/** npm run backup — sauvegarde locale vérifiée (base + manifeste). */
import { loadConfig } from '../config.ts';
import { openMigratedDb } from '../db/sqlite.ts';
import { createBackup, verifyBackup } from '../services/backup.ts';

const config = loadConfig();
const db = await openMigratedDb(`${config.dataDir}/shop.db`);
const { directory, manifest } = await createBackup(db, config.dataDir);
const check = verifyBackup(directory);
db.close();

if (!check.ok) {
  console.error(`Sauvegarde INVALIDE : ${check.problems.join(' ; ')}`);
  process.exitCode = 1;
} else {
  console.log(`Sauvegarde créée : ${directory}`);
  console.log(`  ${manifest.bytes} octets · SHA-256 ${manifest.sha256.slice(0, 16)}… · schéma ${manifest.schema_version}`);
  console.log(`  Tables : ${Object.entries(manifest.tables).map(([t, c]) => `${t}=${c}`).join(', ')}`);
  console.log('  Copiez ce dossier hors de l’ordinateur si nécessaire ; ne le versionnez jamais.');
}
