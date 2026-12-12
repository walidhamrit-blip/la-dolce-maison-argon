/**
 * `npm run dev:all` — lance le serveur d'administration locale et la boutique Vite,
 * puis arrête les deux ensemble. Aucun accès réseau sortant.
 */
import { spawn } from 'node:child_process';

const children = [];
const stop = (signal = 'SIGTERM') => {
  for (const child of children) {
    if (child.exitCode === null) child.kill(signal);
  }
};

const start = (label, command, args) => {
  const child = spawn(command, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });
  const prefix = `[${label}] `;
  const forward = (stream, target) => {
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      for (const line of String(chunk).split('\n')) {
        if (line.trim().length > 0) target.write(prefix + line + '\n');
      }
    });
  };
  forward(child.stdout, process.stdout);
  forward(child.stderr, process.stderr);
  child.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      console.error(`${prefix}arrêt avec le code ${code}`);
      stop();
      process.exitCode = code;
    }
  });
  children.push(child);
  return child;
};

process.on('SIGINT', () => {
  stop('SIGINT');
  process.exit(0);
});
process.on('SIGTERM', () => {
  stop('SIGTERM');
  process.exit(0);
});

console.log('Serveur d’administration : http://localhost:8787/api/health');
console.log('Boutique : http://localhost:5173\n');
start('api', process.execPath, ['--env-file-if-exists=.env', 'server/server.ts']);
start('web', process.execPath, ['node_modules/vite/bin/vite.js', '--port', '5173']);
