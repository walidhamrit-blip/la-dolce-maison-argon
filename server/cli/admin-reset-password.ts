/**
 * npm run admin:reset-password — réinitialise le mot de passe en local.
 * Saisie masquée, jamais en argument, jamais affichée, jamais journalisée en clair.
 * Révoque toutes les sessions existantes.
 */
import { loadConfig } from '../config.ts';
import { openDatabase } from '../db.ts';
import { createInterface } from 'node:readline';
import { checkPasswordPolicy, hashPassword } from '../auth/password.ts';
import { findByEmail, countActiveOwners } from '../repositories/admin.ts';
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
  const db = openDatabase(`${config.dataDir}/shop.db`);
  try {
    const email = (await readLine('E-mail du compte : ')).toLowerCase();
    const admin = findByEmail(db, email);
    if (!admin) {
      console.error('Compte introuvable.');
      process.exitCode = 1;
      return;
    }
    console.log(`Compte : ${admin.display_name} (${admin.email}) — propriétaires actifs : ${countActiveOwners(db)}`);

    const password = await readSecret('Nouveau mot de passe (masqué) : ');
    const policy = checkPasswordPolicy(password);
    if (!policy.ok) {
      console.error('\nMot de passe refusé :');
      for (const error of policy.errors) console.error(`  - ${error}`);
      process.exitCode = 1;
      return;
    }
    const confirm = await readSecret('Confirmez : ');
    if (password !== confirm) {
      console.error('\nLes saisies ne correspondent pas.');
      process.exitCode = 1;
      return;
    }
    const hash = await hashPassword(password);
    db.transaction(() => {
      db.run(`UPDATE admin_users SET password_hash = ?, failed_password = 0, locked_until = NULL, updated_at = ?, version = version + 1 WHERE id = ?`, [
        hash,
        new Date().toISOString(),
        admin.id,
      ]);
      revokeAllSessions(db, admin.id);
    });
    auditActor(db, {
      actorId: admin.id,
      action: 'admin.password_reset',
      entityType: 'admin_user',
      entityId: admin.id,
      summary: 'Mot de passe réinitialisé par commande locale ; toutes les sessions révoquées.',
    });
    console.log('\nMot de passe réinitialisé. Toutes les sessions ont été révoquées.');
    console.log('La double authentification reste active et inchangée.');
  } finally {
    db.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
