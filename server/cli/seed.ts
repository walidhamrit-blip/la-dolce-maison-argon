/**
 * npm run db:seed — données de DÉMONSTRATION uniquement.
 * Idempotent : ne recrée pas ce qui existe déjà, ne modifie jamais une valeur
 * éditée par le propriétaire. Aucune donnée commerciale réelle n'est inventée :
 * adresse, téléphone et e-mail restent vides.
 */
import { loadConfig } from '../config.ts';
import { openMigratedDb } from '../db/sqlite.ts';
import { newId } from '../ids.ts';
import { getSettings, listThemeTokens } from '../repositories/settings.ts';
import { writeAudit } from '../repositories/audit.ts';

const config = loadConfig();
const db = await openMigratedDb(`${config.dataDir}/shop.db`);

const existing = await getSettings(db);
let changes = 0;

// Le nom et la devise existent déjà dans le catalogue actuel : on reprend la
// devise d'affichage « $ » sous sa forme USD, sans conversion ni invention de prix.
if (existing.tagline === '') {
  changes += (await db.run(`UPDATE settings SET tagline = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 1`, [
    'Maison de Parfum — Tripoli',
  ])).changes;
}

// Média de démonstration : référence l'image existante du catalogue, sans copie.
const demoMedia = db.get<{ id: string }>(`SELECT id FROM media WHERE storage_key = ?`, ['public/images/collection-oud.jpg']);
if (!demoMedia) {
  await db.run(
    `INSERT INTO media (id, original_name, storage_key, mime, bytes, sha256, uploaded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [newId(), 'collection-oud.jpg', 'public/images/collection-oud.jpg', 'image/jpeg', 32000, 'demo', 'seed:demo'],
  );
  changes += 1;
}

const tokens = await listThemeTokens(db);
for (const token of tokens) {
  if (!/^#[0-9A-Fa-f]{6}$/.test(token.value)) {
    throw new Error(`Jeton de thème invalide : ${token.key}`);
  }
}

if (changes > 0) {
  await writeAudit(db, {
    actorId: 'seed:demo',
    actorLabel: 'Jeu de démonstration',
    action: 'demo.seed',
    entityType: 'settings',
    entityId: '1',
    summary: 'Initialisation des données de démonstration (aucune donnée réelle).',
    after: { changes },
  });
}

console.log(`Jeu de démonstration : ${changes} modification(s).`);
console.log(`Jetons de thème : ${tokens.length} (${tokens.map((t) => t.key).join(', ')})`);
console.log(`Commandes autorisées : ${(await getSettings(db)).orders_enabled === 1 ? 'OUI — vérifier la configuration' : 'non (attendu)'}.`);
db.close();
