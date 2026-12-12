/**
 * Plug-in Vite : injecte les outils d'inspection (rrweb, télémétrie, sélecteur
 * d'éléments) UNIQUEMENT en développement et en prévisualisation.
 *
 * Décision propriétaire (Phase 2, point F) : ces scripts ne doivent jamais
 * figurer dans le build public. Ils restent utiles dans l'environnement de
 * travail, donc ils sont réinjectés à la volée par le serveur de développement,
 * jamais écrits dans `index.html` ni dans `dist/`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

const TOOLING_FILES = [
  'arena-recording.html',
  'arena-views.html',
  'arena-element-picker.html',
] as const;

function readTooling(root: string): string {
  return TOOLING_FILES.map((file) => readFileSync(join(root, 'scripts/tooling', file), 'utf8')).join('\n');
}

/**
 * @param enabled true en développement et en mode prévisualisation.
 */
export function toolingScripts(enabled: boolean, root = process.cwd()): Plugin {
  const blocks = enabled ? readTooling(root) : '';

  return {
    name: 'ldm-tooling-scripts',
    apply: () => enabled,
    transformIndexHtml(html) {
      if (!blocks) return html;
      // Injection juste avant </body>, sans modifier le reste du document.
      return html.replace('</body>', `${blocks}\n  </body>`);
    },
  };
}

/** Vrai si l'environnement doit recevoir les outils d'inspection. */
export function shouldInjectTooling(mode: string): boolean {
  if (process.env.LDM_TOOLING === 'off') return false;
  if (process.env.LDM_TOOLING === 'on') return true;
  return mode === 'development';
}
