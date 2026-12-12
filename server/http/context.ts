/**
 * Contexte HTTP portable.
 *
 * Pourquoi cette couche existe : les routes et leurs protections (origine,
 * CSRF, cookies, limitation de débit) étaient écrites contre `node:http`
 * (`IncomingMessage`, `ServerResponse`). Un Worker ne connaît que l'API Fetch.
 * Plutôt que d'écrire une seconde fois toute la logique de sécurité — ce qui
 * aurait créé deux applications à maintenir — on définit ici la surface
 * minimale réellement utilisée, et chaque runtime en fournit une implémentation :
 *
 *   - Node : `server/app.ts` adapte `IncomingMessage`/`ServerResponse` ;
 *   - Workers : `worker/app.ts` adapte `Request`/`Headers`.
 *
 * Le cœur (`http/core.ts`) ne connaît que ce fichier.
 */

/** Requête vue par le cœur : en-têtes normalisés, URL analysée, adresse cliente. */
export interface PortableRequest {
  method: string;
  /** En-têtes en minuscules, valeur unique (les doublons sont fusionnés). */
  headers: Record<string, string | undefined>;
  /** Adresse de la socket ; `remoteAddress` reste le nom attendu par les routes. */
  socket: { remoteAddress?: string };
  url: URL;
}

/** Réponse minimale : uniquement de quoi poser des cookies. */
export interface PortableResponse {
  setHeader(name: string, value: string | string[]): void;
}

/** Résultat neutre renvoyé au runtime, qui l'écrit comme il sait le faire. */
export interface HttpOutcome {
  status: number;
  /** Corps JSON déjà sérialisé (vide pour 204). */
  body: string;
  headers: Record<string, string | string[]>;
}

/**
 * Normalise des en-têtes de runtime : minuscules, première valeur conservée.
 * Node fournit `string | string[] | undefined`, Fetch fournit des `Headers`.
 */
export function portableHeaders(source: Record<string, string | string[] | undefined>): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(source)) {
    const first = Array.isArray(value) ? value[0] : value;
    out[name.toLowerCase()] = first ?? undefined;
  }
  return out;
}

/** Longueur en octets UTF-8, identique dans les deux runtimes. */
export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * Adresse cliente : `x-forwarded-for` (premier saut) puis la socket.
 * Sur Workers, l'adresse vient de `cf-connecting-ip`, injectée en amont.
 */
export function clientAddress(req: PortableRequest): string {
  const forwarded = req.headers['x-forwarded-for'];
  const raw = forwarded ? forwarded.split(',')[0].trim() : req.socket.remoteAddress;
  return (raw ?? 'inconnue').replace(/^::ffff:/, '');
}
