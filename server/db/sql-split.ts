/**
 * Decoupage d'un fichier SQL en instructions individuelles — implementation
 * UNIQUE, partagee par l'executeur de migrations et par les tests.
 *
 * Pourquoi ce module existe : `D1Database.exec()` separe le SQL sur les retours
 * a la ligne, ce qui casse toute instruction multiligne (`incomplete input`).
 * On ne peut donc pas lui confier un fichier de migration. Ici, le decoupage
 * respecte les chaines '...', les commentaires `--` et les corps BEGIN ... END
 * des triggers, qui contiennent des points-virgules internes.
 */
export function splitStatements(sql: string): string[] {
  const chunks: string[] = [];
  let current = '';
  let inString = false;

  for (let i = 0; i < sql.length; i += 1) {
    const char = sql[i];
    if (char === "'") {
      inString = !inString;
      current += char;
      continue;
    }
    if (!inString && char === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i += 1;
      current += '\n';
      continue;
    }
    if (!inString && char === ';') {
      chunks.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim() !== '') chunks.push(current);

  const statements: string[] = [];
  let buffer: string | null = null;
  for (const chunk of chunks) {
    const candidate: string = (buffer ?? '') + chunk;
    const isTrigger = /^\s*CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(candidate);
    const isClosed = /\bEND\s*$/i.test(candidate.trim());
    if (isTrigger && !isClosed) {
      buffer = `${candidate};`;
      continue;
    }
    buffer = null;
    if (candidate.trim() !== '') statements.push(candidate.trim());
  }
  if (buffer && buffer.trim() !== '') statements.push(buffer.trim());
  return statements;
}
