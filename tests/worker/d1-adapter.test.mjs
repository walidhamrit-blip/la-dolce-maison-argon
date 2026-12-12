/** Adaptateur D1 : contrat Db cible (B3.1 Bloc A). */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { d1Adapter } from '../../worker/d1-adapter.ts';
import { applySqlFile, openLocalDb } from './helpers.mjs';

let env;
let db;

before(async () => {
  env = await openLocalDb('ldm-b3-adapter-');
  db = d1Adapter(env.db);
  await applySqlFile(env.db, `
    CREATE TABLE articles (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      price INTEGER NOT NULL CHECK (price >= 0)
    );
    CREATE TABLE notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      body TEXT NOT NULL
    );
    CREATE TRIGGER notes_readonly BEFORE UPDATE ON notes
    BEGIN SELECT RAISE(ABORT, 'notes est en ecriture seule'); END;
  `);
});

after(async () => {
  await env?.dispose();
});

describe('contrat', () => {
  test('engine vaut d1 et path est absent (contrat facultatif)', () => {
    assert.equal(db.engine, 'd1');
    assert.equal(db.path, undefined);
  });

  test('aucune transaction generique a callback n est exposee', () => {
    assert.equal(db.transaction, undefined);
    assert.equal(typeof db.batch, 'function');
  });

  test('close() se resout sans erreur', async () => {
    await db.close();
  });
});

describe('query / get', () => {
  test('query renvoie un tableau de lignes', async () => {
    await db.run('INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', [1, 'Rose', 1200]);
    const rows = await db.query('SELECT id, name FROM articles ORDER BY id');
    assert.equal(Array.isArray(rows), true);
    assert.deepEqual(rows, [{ id: 1, name: 'Rose' }]);
  });

  test('get renvoie la premiere ligne', async () => {
    const row = await db.get('SELECT name FROM articles WHERE id = ?', [1]);
    assert.deepEqual(row, { name: 'Rose' });
  });

  test('resultats vides : query renvoie [] et get renvoie undefined', async () => {
    assert.deepEqual(await db.query('SELECT * FROM articles WHERE id = ?', [999]), []);
    assert.equal(await db.get('SELECT * FROM articles WHERE id = ?', [999]), undefined);
  });
});

describe('parametres lies', () => {
  test('accepte string, number et null', async () => {
    await db.run('INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', [2, "L'orient", 0]);
    const row = await db.get('SELECT name, price FROM articles WHERE name = ?', ["L'orient"]);
    assert.deepEqual(row, { name: "L'orient", price: 0 });
  });

  test('une charge SQL dans un parametre reste une DONNEE', async () => {
    const charge = "x'); DROP TABLE articles; --";
    await db.run('INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', [3, charge, 10]);
    const row = await db.get('SELECT name FROM articles WHERE id = ?', [3]);
    assert.equal(row.name, charge);
    const still = await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='articles'");
    assert.ok(still, 'la table doit toujours exister');
  });

  test('un type de parametre non prevu est refuse avant la base', async () => {
    await assert.rejects(() => db.run('SELECT ?', [true]), TypeError);
    await assert.rejects(() => db.run('SELECT ?', [{ a: 1 }]), TypeError);
    await assert.rejects(() => db.run('SELECT ?', [Number.NaN]), TypeError);
  });

  test('un SQL vide est refuse', async () => {
    await assert.rejects(() => db.query('   '), TypeError);
  });
});

describe('run', () => {
  test('renvoie le nombre de lignes modifiees', async () => {
    const insert = await db.run('INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', [10, 'A', 5]);
    assert.deepEqual(insert, { changes: 1 });

    const update = await db.run('UPDATE articles SET price = ? WHERE id = ?', [7, 10]);
    assert.deepEqual(update, { changes: 1 });

    const noop = await db.run('UPDATE articles SET price = ? WHERE id = ?', [7, 999]);
    assert.deepEqual(noop, { changes: 0 });

    const del = await db.run('DELETE FROM articles WHERE id = ?', [10]);
    assert.deepEqual(del, { changes: 1 });
  });

  test('une erreur SQL est propagee telle quelle', async () => {
    await assert.rejects(() => db.query('SELECT * FROM table_absente'), /no such table/i);
    await assert.rejects(
      () => db.run('INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', [11, 'B', -1]),
      /CHECK|constraint/i
    );
  });

  test('le refus d un trigger remonte comme une erreur, pas comme changes 0', async () => {
    await db.run('INSERT INTO notes (body) VALUES (?)', ['note']);
    await assert.rejects(() => db.run('UPDATE notes SET body = ? WHERE id = 1', ['x']), /ecriture seule/);
  });
});

describe('batch', () => {
  test('un lot valide renvoie un resultat par instruction, dans l ordre', async () => {
    const results = await db.batch([
      { sql: 'INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', params: [20, 'C', 1] },
      { sql: 'INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', params: [21, 'D', 2] },
      { sql: 'UPDATE articles SET price = ? WHERE id = ?', params: [3, 21] },
      { sql: 'UPDATE articles SET price = ? WHERE id = ?', params: [3, 999] },
    ]);
    assert.deepEqual(results, [{ changes: 1 }, { changes: 1 }, { changes: 1 }, { changes: 0 }]);
  });

  test('un lot vide renvoie un tableau vide', async () => {
    assert.deepEqual(await db.batch([]), []);
  });

  test('rollback : si une instruction echoue, AUCUNE n est appliquee', async () => {
    const before = await db.query('SELECT COUNT(*) AS n FROM articles');
    const n = before[0].n;

    await assert.rejects(
      () =>
        db.batch([
          { sql: 'INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', params: [30, 'E', 1] },
          { sql: 'INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', params: [31, 'F', -5] },
          { sql: 'INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', params: [32, 'G', 1] },
        ]),
      /CHECK|constraint/i
    );

    const after = await db.query('SELECT COUNT(*) AS n FROM articles');
    assert.equal(after[0].n, n, 'aucune ligne ne doit subsister');
    assert.equal(await db.get('SELECT id FROM articles WHERE id = ?', [30]), undefined);
    assert.equal(await db.get('SELECT id FROM articles WHERE id = ?', [32]), undefined);
  });

  test('rollback : une violation de cle primaire annule aussi tout le lot', async () => {
    const n = (await db.query('SELECT COUNT(*) AS n FROM articles'))[0].n;
    await assert.rejects(
      () =>
        db.batch([
          { sql: 'INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', params: [40, 'H', 1] },
          { sql: 'INSERT INTO articles (id, name, price) VALUES (?, ?, ?)', params: [40, 'I', 1] },
        ]),
      /UNIQUE|constraint/i
    );
    assert.equal((await db.query('SELECT COUNT(*) AS n FROM articles'))[0].n, n);
  });

  test('un lot malforme est refuse', async () => {
    await assert.rejects(() => db.batch('pas un tableau'), TypeError);
    await assert.rejects(() => db.batch([{ params: [1] }]), TypeError);
  });
});
