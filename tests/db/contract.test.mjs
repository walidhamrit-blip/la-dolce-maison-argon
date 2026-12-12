/**
 * Suite de conformite du contrat Db — la MEME suite tourne sur les deux moteurs.
 *
 * SQLite : adaptateur asynchrone au-dessus de `node:sqlite` (fichier temporaire).
 * D1     : adaptateur Workers, D1 local via `getPlatformProxy` (aucune base distante).
 *
 * Un test qui passe ici passe sur les deux : c'est la definition meme du contrat.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openSqliteDb } from '../../server/db/sqlite.ts';
import { d1Adapter } from '../../worker/d1-adapter.ts';
import { getPlatformProxy } from 'wrangler';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CONFIG_PATH = join(ROOT, 'wrangler.jsonc');

const SCHEMA = [
  `CREATE TABLE articles (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL,
     price INTEGER NOT NULL CHECK (price >= 0)
   )`,
  `CREATE TABLE notes (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     body TEXT NOT NULL
   )`,
  `CREATE TRIGGER notes_readonly BEFORE UPDATE ON notes
   BEGIN SELECT RAISE(ABORT, 'notes est en ecriture seule'); END`,
];

const ENGINES = [
  {
    name: 'sqlite',
    hasPath: true,
    async open() {
      const dir = mkdtempSync(join(tmpdir(), 'ldm-contract-sqlite-'));
      const db = openSqliteDb(join(dir, 'contract.db'));
      return { db, dispose: async () => { await db.close(); rmSync(dir, { recursive: true, force: true }); } };
    },
  },
  {
    name: 'd1',
    hasPath: false,
    async open() {
      const persist = mkdtempSync(join(tmpdir(), 'ldm-contract-d1-'));
      const proxy = await getPlatformProxy({ configPath: CONFIG_PATH, persist: { path: persist } });
      const db = d1Adapter(proxy.env.DB);
      return { db, dispose: async () => { await proxy.dispose(); rmSync(persist, { recursive: true, force: true }); } };
    },
  },
];

for (const engine of ENGINES) {
  describe(`contrat commun — ${engine.name}`, () => {
    let harness;
    let db;

    before(async () => {
      harness = await engine.open();
      db = harness.db;
      await db.batch(SCHEMA.map((sql) => ({ sql })));
    });

    after(async () => {
      await harness?.dispose();
    });

    test('identite du moteur', () => {
      assert.equal(db.engine, engine.name);
      if (engine.hasPath) assert.equal(typeof db.path, 'string');
      else assert.equal(db.path, undefined);
    });

    test('aucune transaction generique a callback', () => {
      assert.equal(db.transaction, undefined);
      assert.equal(typeof db.batch, 'function');
      assert.equal(typeof db.close, 'function');
    });

    test('query renvoie un tableau', async () => {
      await db.run('INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', [1, 'Rose', 1200]);
      const rows = await db.query('SELECT id, name FROM articles ORDER BY id');
      assert.deepEqual(rows, [{ id: 1, name: 'Rose' }]);
    });

    test('get renvoie la premiere ligne, undefined si aucune', async () => {
      assert.deepEqual(await db.get('SELECT name FROM articles WHERE id = ?', [1]), { name: 'Rose' });
      assert.equal(await db.get('SELECT name FROM articles WHERE id = ?', [999]), undefined);
    });

    test('resultats vides : query renvoie []', async () => {
      assert.deepEqual(await db.query('SELECT * FROM articles WHERE id = ?', [999]), []);
    });

    test('parametres string, number et null acceptes', async () => {
      await db.run('INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', [2, "L'orient", 0]);
      const row = await db.get('SELECT name, price FROM articles WHERE name = ?', ["L'orient"]);
      assert.deepEqual(row, { name: "L'orient", price: 0 });
    });

    test('une charge SQL en parametre reste une donnee', async () => {
      const charge = "x'); DROP TABLE articles; --";
      await db.run('INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', [3, charge, 10]);
      assert.deepEqual(await db.get('SELECT name FROM articles WHERE id = ?', [3]), { name: charge });
      assert.ok(await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='articles'"));
    });

    test('types de parametres non prevus refuses', async () => {
      await assert.rejects(() => db.run('SELECT ?', [true]), TypeError);
      await assert.rejects(() => db.run('SELECT ?', [{ a: 1 }]), TypeError);
      await assert.rejects(() => db.query('  '), TypeError);
    });

    test('run renvoie le nombre de lignes modifiees', async () => {
      assert.deepEqual(await db.run('INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', [10, 'A', 5]), { changes: 1 });
      assert.deepEqual(await db.run('UPDATE articles SET price = ? WHERE id = ?', [7, 10]), { changes: 1 });
      assert.deepEqual(await db.run('UPDATE articles SET price = ? WHERE id = ?', [7, 9999]), { changes: 0 });
      assert.deepEqual(await db.run('DELETE FROM articles WHERE id = ?', [10]), { changes: 1 });
    });

    test('erreur SQL propagee', async () => {
      await assert.rejects(() => db.query('SELECT * FROM table_absente'), /no such table/i);
      await assert.rejects(
        () => db.run('INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', [11, 'B', -1]),
        /CHECK|constraint/i
      );
    });

    test('le refus d un trigger est une erreur, pas un changes 0', async () => {
      await db.run('INSERT INTO notes (body) VALUES (?)', ['note']);
      await assert.rejects(() => db.run('UPDATE notes SET body = ? WHERE id = 1', ['x']), /criture seule/);
    });

    test('batch : un resultat par instruction, dans l ordre', async () => {
      const results = await db.batch([
        { sql: 'INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', params: [20, 'C', 1] },
        { sql: 'INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', params: [21, 'D', 2] },
        { sql: 'UPDATE articles SET price = ? WHERE id = ?', params: [3, 21] },
        { sql: 'UPDATE articles SET price = ? WHERE id = ?', params: [3, 9999] },
      ]);
      assert.deepEqual(results, [{ changes: 1 }, { changes: 1 }, { changes: 1 }, { changes: 0 }]);
    });

    test('batch vide renvoie []', async () => {
      assert.deepEqual(await db.batch([]), []);
    });

    test('batch : rollback integral sur violation de CHECK', async () => {
      const before = (await db.query('SELECT COUNT(*) AS n FROM articles'))[0].n;
      await assert.rejects(
        () =>
          db.batch([
            { sql: 'INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', params: [30, 'E', 1] },
            { sql: 'INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', params: [31, 'F', -5] },
            { sql: 'INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', params: [32, 'G', 1] },
          ]),
        /CHECK|constraint/i
      );
      assert.equal((await db.query('SELECT COUNT(*) AS n FROM articles'))[0].n, before);
      assert.equal(await db.get('SELECT id FROM articles WHERE id = ?', [30]), undefined);
      assert.equal(await db.get('SELECT id FROM articles WHERE id = ?', [32]), undefined);
    });

    test('batch : rollback integral sur cle primaire dupliquee', async () => {
      const before = (await db.query('SELECT COUNT(*) AS n FROM articles'))[0].n;
      await assert.rejects(
        () =>
          db.batch([
            { sql: 'INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', params: [40, 'H', 1] },
            { sql: 'INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', params: [40, 'I', 1] },
          ]),
        /UNIQUE|constraint/i
      );
      assert.equal((await db.query('SELECT COUNT(*) AS n FROM articles'))[0].n, before);
    });

    test('batch malforme refuse', async () => {
      await assert.rejects(() => db.batch('pas un tableau'), TypeError);
      await assert.rejects(() => db.batch([{ params: [1] }]), TypeError);
    });

    test('close() se resout', async () => {
      await db.close();
    });
  });
}
