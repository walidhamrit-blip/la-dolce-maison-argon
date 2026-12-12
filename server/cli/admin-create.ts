/**
 * npm run admin:create — crée le compte propriétaire.
 *
 * Le mot de passe est SAISI PAR LE PROPRIÉTAIRE sur son propre terminal :
 *  - saisie masquée (aucun écho) ;
 *  - jamais en argument de commande (donc absent de l'historique shell) ;
 *  - jamais transmis à un service, jamais journalisé, jamais affiché ;
 *  - seule l'empreinte scrypt est enregistrée en base.
 */
import { createInterface } from 'node:readline';
import { loadConfig } from '../config.ts';
import { openMigratedDb } from '../db/sqlite.ts';
import { checkPasswordPolicy, hashPassword } from '../auth/password.ts';
import { createAdmin, findByEmail, countActiveOwners } from '../repositories/admin.ts';
import { auditActor } from '../services/audit-helpers.ts';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Lit une ligne sans l'afficher (saisie masquée). */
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
    const existingOwners = await countActiveOwners(db);
    if (existingOwners > 0) {
      console.error('Un compte propriétaire actif existe déjà.');
      console.error('Utilisez « npm run admin:reset-password » ou « npm run admin:reset-totp ».');
      process.exitCode = 1;
      return;
    }

    console.log('\nCréation du compte propriétaire — La Dolce Maison');
    console.log('Le mot de passe est saisi ici, masqué, et n’est enregistré que sous forme d’empreinte.\n');

    const email = await readLine('Adresse e-mail : ');
    if (!EMAIL.test(email)) {
      console.error('Adresse e-mail invalide.');
      process.exitCode = 1;
      return;
    }
    if (await findByEmail(db, email)) {
      console.error('Cette adresse est déjà utilisée.');
      process.exitCode = 1;
      return;
    }
    const displayName = (await readLine('Nom affiché : ')) || 'Propriétaire';

    const password = await readSecret('Mot de passe (saisie masquée) : ');
    const policy = checkPasswordPolicy(password);
    if (!policy.ok) {
      console.error('\nMot de passe refusé :');
      for (const error of policy.errors) console.error(`  - ${error}`);
      process.exitCode = 1;
      return;
    }
    const confirmation = await readSecret('Confirmez le mot de passe : ');
    if (password !== confirmation) {
      console.error('\nLes deux saisies ne correspondent pas.');
      process.exitCode = 1;
      return;
    }

    const hash = await hashPassword(password);
    const admin = await createAdmin(db, { email, displayName, passwordHash: hash }, ['owner']);
    await auditActor(db, {
      actorId: admin.id,
      actorLabel: displayName,
      action: 'admin.created',
      entityType: 'admin_user',
      entityId: admin.id,
      summary: 'Création du compte propriétaire (mot de passe saisi localement, empreinte scrypt).',
    });

    console.log('\nCompte créé.');
    console.log('Étape suivante obligatoire : npm run admin:enroll-totp');
    console.log('La double authentification doit être activée avant toute connexion.');
  } finally {
    db.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
