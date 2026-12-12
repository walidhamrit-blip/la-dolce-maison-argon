/**
 * npm run admin:enroll-totp — enrôlement TOTP initial du propriétaire.
 *
 * Affiche un QR code dans le terminal (texte) et le secret Base32.
 * Le secret n'est affiché qu'une fois ; il est ensuite stocké chiffré.
 * Confirmation par un code à 6 chiffres pour prouver que l'application
 * d'authentification fonctionne réellement.
 */
import { loadConfig } from '../config.ts';
import { openMigratedDb } from '../db/sqlite.ts';
import { createSecret, provisioningUri, verifyTotp, generateRecoveryCodes } from '../auth/totp.ts';
import {
  findByEmail,
  saveTotpSecret,
  readTotpSecret,
  getTotp,
  confirmTotp,
  replaceRecoveryCodes,
  permissionsFor, confirmTotpStatements, replaceRecoveryCodesStatements } from '../repositories/admin.ts';
import { auditActor } from '../services/audit-helpers.ts';
import { createInterface } from 'node:readline';

/**
 * Lit une ligne au clavier. Refuse un flux non interactif : sans ce garde-fou,
 * la commande générait un nouveau secret puis échouait, laissant le compte
 * avec un secret TOTP que personne ne possède.
 */
function ask(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) {
    return Promise.reject(
      new Error("Ce terminal n'est pas interactif : lancez la commande directement dans votre terminal."),
    );
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve, reject) => {
    rl.on('close', () => reject(new Error('Saisie interrompue : aucun changement effectué.')));
    rl.question(prompt, (answer) => {
      rl.removeAllListeners('close');
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function main(): Promise<void> {
  const config = loadConfig();
  const db = await openMigratedDb(`${config.dataDir}/shop.db`);

  try {
    const email = (await ask('Adresse e-mail du compte : ')).toLowerCase();
    const admin = await findByEmail(db, email);
    if (!admin) {
      console.error('Compte introuvable.');
      process.exitCode = 1;
      return;
    }
    if (admin.is_active !== 1) {
      console.error('Ce compte est désactivé.');
      process.exitCode = 1;
      return;
    }
    // Une double authentification déjà confirmée ne doit pas être écrasée par
    // mégarde : il faut une commande explicite pour la réinitialiser.
    const existing = await getTotp(db, admin.id);
    if (existing?.confirmed_at) {
      console.error('La double authentification de ce compte est déjà active.');
      console.error('Pour la réinitialiser, utilisez « npm run admin:reset-totp ».');
      process.exitCode = 1;
      return;
    }

    const secret = createSecret();
    const base32 = secret.base32;
    await saveTotpSecret(db, admin.id, base32, config.appSecret);
    const uri = provisioningUri(base32, admin.email);

    console.log('\n1. Ajoutez ce compte à votre application d’authentification :');
    console.log('\n   URI : ' + uri + '\n');
    console.log('   Secret (saisie manuelle) : ' + base32 + '\n');
    console.log('   Le QR code est disponible dans le panneau web, à l’étape d’enrôlement.');
    console.log('\n2. Saisissez maintenant le code à 6 chiffres affiché par l’application.\n');

    const code = await ask('Code de vérification : ');
    const stored = await readTotpSecret(db, admin.id, config.appSecret);
    const row = await getTotp(db, admin.id);
    if (!stored || !row) throw new Error('Secret introuvable après enregistrement.');

    const result = verifyTotp(stored, admin.email, code, 0);
    if (!result.ok) {
      console.error('\nCode refusé. Relancez la commande pour recommencer l’enrôlement.');
      process.exitCode = 1;
      return;
    }

    const codes = generateRecoveryCodes(10);
    // Unite de travail atomique : confirmation TOTP + nouveaux codes, ou rien.
    await db.batch([
      ...confirmTotpStatements(admin.id, result.step),
      ...replaceRecoveryCodesStatements(admin.id, codes),
    ]);
    await auditActor(db, {
      actorId: admin.id,
      actorLabel: admin.display_name,
      action: 'auth.totp_confirmed',
      entityType: 'admin_user',
      entityId: admin.id,
      summary: 'Double authentification activée via la commande locale.',
    });

    console.log('\nDouble authentification activée.\n');
    console.log('Codes de secours — à conserver hors ligne, affichés UNE SEULE FOIS :\n');
    for (const c of codes) console.log('   ' + c);
    console.log('\nCes codes remplacent les précédents et ne seront plus jamais affichés.');
    console.log(
      `Permissions du compte : ${[...(await permissionsFor(db, admin.id))].sort().join(', ')}\n`,
    );
  } finally {
    db.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
