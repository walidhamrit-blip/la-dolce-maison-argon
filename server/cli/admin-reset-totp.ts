/**
 * npm run admin:reset-totp — récupération si le téléphone est perdu.
 *
 * Procédure : recharge le mot de passe, puis réenrôle immédiatement un nouveau
 * secret TOTP. L'ancien secret et les anciens codes de secours sont invalidés.
 * Aucune session existante ne reste valide.
 */
import { loadConfig } from '../config.ts';
import { openMigratedDb } from '../db/sqlite.ts';
import { createInterface } from 'node:readline';
import { verifyPassword } from '../auth/password.ts';
import { createSecret, provisioningUri, verifyTotp, generateRecoveryCodes } from '../auth/totp.ts';
import {
  findByEmail,
  saveTotpSecret,
  readTotpSecret,
  getTotp,
  confirmTotp,
  replaceRecoveryCodes,
  deleteTotp, confirmTotpStatements, replaceRecoveryCodesStatements } from '../repositories/admin.ts';
import { revokeAllSessions } from '../auth/sessions.ts';
import { auditActor } from '../services/audit-helpers.ts';

function readSecret(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error("Ce terminal n'est pas interactif : lancez la commande directement dans votre terminal."));
      return;
    }
    process.stdout.write(prompt);
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\u0003') {
          cleanup();
          reject(new Error('Interruption.'));
          return;
        }
        if (char === '\r' || char === '\n') {
          cleanup();
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (char === '\u007f' || char === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1);
            process.stdout.write('\b \b');
          }
          continue;
        }
        if (char >= ' ') {
          value += char;
          process.stdout.write('*');
        }
      }
    };
    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(wasRaw ?? false);
      stdin.pause();
    };
    stdin.on('data', onData);
  });
}

/**
 * Lit une ligne au clavier. Refuse un flux non interactif : sans cela, la
 * commande se terminerait avec succès sans jamais créer de compte.
 */
function readLine(prompt: string): Promise<string> {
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
    console.log('\nRéinitialisation de la double authentification.');
    console.log('Le mot de passe est exigé : cette commande ne doit pas suffire à elle seule.\n');

    const email = (await readLine('E-mail du compte : ')).toLowerCase();
    const admin = await findByEmail(db, email);
    if (!admin) {
      console.error('Compte introuvable.');
      process.exitCode = 1;
      return;
    }
    const password = await readSecret('Mot de passe actuel (masqué) : ');
    if (!(await verifyPassword(password, admin.password_hash))) {
      console.error('\nMot de passe incorrect.');
      process.exitCode = 1;
      return;
    }

    await deleteTotp(db, admin.id);
    await revokeAllSessions(db, admin.id);

    const secret = createSecret();
    const base32 = secret.base32;
    await saveTotpSecret(db, admin.id, base32, config.appSecret);
    console.log('\nNouveau secret — ajoutez ce compte dans votre application :');
    console.log('\n   URI : ' + provisioningUri(base32, admin.email));
    console.log('   Secret : ' + base32 + '\n');

    const code = await readLine('Code à 6 chiffres : ');
    const stored = await readTotpSecret(db, admin.id, config.appSecret);
    const row = await getTotp(db, admin.id);
    if (!stored || !row) throw new Error('Secret introuvable.');
    const result = verifyTotp(stored, admin.email, code, 0);
    if (!result.ok) {
      console.error('\nCode refusé. Relancez la commande.');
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
      action: 'admin.totp_reset',
      entityType: 'admin_user',
      entityId: admin.id,
      summary: 'Double authentification réinitialisée localement ; sessions révoquées.',
    });

    console.log('\nDouble authentification réinitialisée.\n');
    console.log('Nouveaux codes de secours (affichés une seule fois) :');
    for (const c of codes) console.log('   ' + c);
    console.log('\nToutes les sessions ont été révoquées.');
  } finally {
    db.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
