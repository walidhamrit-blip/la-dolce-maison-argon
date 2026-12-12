/**
 * `npm run transfert` — reconstruit la Phase 2 sans Git, dans le dossier courant.
 *
 * Aucune commande Git destructive, aucun commit, aucun envoi : le script se
 * contente de restaurer les fichiers de la Phase 2 et de refuser d'écraser un
 * fichier existant sans confirmation.
 *
 * Le manifeste contient les fichiers texte ; il est régénéré par
 * `node scripts/transfert-phase2.mjs --manifeste`.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const MANIFEST_PATH = join(import.meta.dirname, 'transfert-phase2.manifeste.json');

/** Un fichier du manifeste : contenu base64 + empreinte SHA-256. */
export function readManifest(path = MANIFEST_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

/**
 * Restaure le manifeste dans `cible`. Par défaut, aucun fichier existant n'est
 * remplacé : un refus est signalé, rien n'est touché.
 */
export function restore({ root, manifest = readManifest(), force = false, dryRun = false }) {
  const written = [];
  const skipped = [];
  for (const [relative, entry] of Object.entries(manifest.files)) {
    const target = join(root, relative);
    const content = Buffer.from(entry.base64, 'base64');
    if (sha256(content) !== entry.sha256) {
      throw new Error(`Empreinte invalide pour ${relative} : fichier corrompu.`);
    }
    if (existsSync(target) && !force) {
      skipped.push(relative);
      continue;
    }
    if (!dryRun) {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    written.push(relative);
  }
  return { written, skipped };
}

if (process.argv[1] === import.meta.filename) {
  const args = new Set(process.argv.slice(2));
  if (args.has('--manifeste')) {
    console.log('Le manifeste est produit par le dépôt source ; rien à faire ici.');
    process.exit(0);
  }
  const { written, skipped } = restore({ root: process.cwd(), force: args.has('--force'), dryRun: args.has('--dry-run') });
  console.log(`${written.length} fichier(s) restauré(s).`);
  if (skipped.length > 0) {
    console.log(`${skipped.length} fichier(s) déjà présent(s), laissés intacts :`);
    for (const file of skipped) console.log(`  - ${file}`);
    console.log('Relancez avec --force uniquement si vous acceptez de les remplacer.');
  }
}
