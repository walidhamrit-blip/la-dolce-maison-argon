/**
 * Vérification des jetons Cloudflare Access (RS256), indépendante du runtime.
 *
 * Access place un jeton signé dans `Cf-Access-Jwt-Assertion`. Le vérifier DANS
 * l'application ajoute une couche indépendante : même si une route était
 * exposée par erreur à l'extérieur d'Access, elle resterait fermée.
 *
 * Aucune bibliothèque : WebCrypto est disponible à l'identique dans Node 22 et
 * dans le runtime Workers, ce qui évite d'introduire une dépendance propre à un
 * seul environnement.
 */

/**
 * Clé JWK telle que publiee par Access. On la décrit structurellement plutôt
 * que de dépendre du type DOM `JsonWebKey`, absent de la configuration
 * TypeScript du serveur (lib ES2022 + types Node).
 */
export interface AccessJwk {
  kid?: string;
  kty?: string;
  alg?: string;
  n?: string;
  e?: string;
  [key: string]: unknown;
}

export interface JsonWebKeySet {
  keys: AccessJwk[];
}

export interface AccessIdentity {
  email?: string;
  sub?: string;
}

export type AccessResult =
  | { ok: true; identity: AccessIdentity }
  | { ok: false; reason: 'absent' | 'malformed' | 'algorithm' | 'key' | 'signature' | 'expired' | 'audience' | 'issuer' };

export interface VerifyAccessOptions {
  /** Domaine de l'équipe, ex. « mon-equipe.cloudflareaccess.com ». */
  teamDomain: string;
  /** AUD de l'application Access. */
  aud: string;
  /** JWKS déjà chargées (injectées en test) ; sinon récupérées à la volée. */
  jwks?: JsonWebKeySet;
  fetchImpl?: typeof fetch;
  now?: number;
  /** Tolérance d'horloge sur `exp`, en secondes. */
  clockToleranceSeconds?: number;
}

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeJson(segment: string): Record<string, unknown> | null {
  try {
    const text = new TextDecoder().decode(base64UrlToBytes(segment));
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function loadJwks(options: VerifyAccessOptions): Promise<JsonWebKeySet | null> {
  if (options.jwks) return options.jwks;
  const fetcher = options.fetchImpl ?? fetch;
  try {
    const response = await fetcher(`https://${options.teamDomain}/cdn-cgi/access/certs`);
    if (!response.ok) return null;
    return (await response.json()) as JsonWebKeySet;
  } catch {
    return null;
  }
}

/**
 * Vérifie un jeton Access. Refus par défaut : toute anomalie renvoie `ok: false`
 * avec une raison exploitable dans les journaux (jamais renvoyée au client).
 */
export async function verifyAccessJwt(token: string | undefined, options: VerifyAccessOptions): Promise<AccessResult> {
  if (!token) return { ok: false, reason: 'absent' };
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed' };

  const header = decodeJson(parts[0]);
  const payload = decodeJson(parts[1]);
  if (!header || !payload) return { ok: false, reason: 'malformed' };

  // Uniquement RS256 : accepter `none` ou HS256 serait une faille classique.
  if (header.alg !== 'RS256') return { ok: false, reason: 'algorithm' };

  const jwks = await loadJwks(options);
  if (!jwks || !Array.isArray(jwks.keys)) return { ok: false, reason: 'key' };
  const candidate =
    jwks.keys.find((key) => key.kid === header.kid) ??
    (jwks.keys.length === 1 ? jwks.keys[0] : undefined);
  if (!candidate) return { ok: false, reason: 'key' };

  let verified = false;
  try {
    // `importKey` est surchargé ; on sélectionne explicitement la variante JWK.
    // Le type DOM `JsonWebKey` n'existe pas dans la configuration TypeScript du
    // serveur (lib ES2022, types Node) : on décrit donc la signature utilisée.
    // `bind` est indispensable : detacher la methode perdrait `this`.
    const importJwk = crypto.subtle.importKey.bind(crypto.subtle) as unknown as (
      format: 'jwk',
      keyData: AccessJwk,
      algorithm: { name: string; hash: string },
      extractable: boolean,
      usages: string[],
    ) => Promise<Awaited<ReturnType<typeof crypto.subtle.importKey>>>;
    const key = await importJwk(
      'jwk',
      { ...candidate, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    verified = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      base64UrlToBytes(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
  } catch {
    return { ok: false, reason: 'signature' };
  }
  if (!verified) return { ok: false, reason: 'signature' };

  const now = options.now ?? Date.now();
  const tolerance = (options.clockToleranceSeconds ?? 60) * 1000;
  const exp = typeof payload.exp === 'number' ? payload.exp * 1000 : 0;
  if (!exp || exp + tolerance < now) return { ok: false, reason: 'expired' };

  // `aud` peut être une chaîne ou un tableau selon la configuration Access.
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audiences.includes(options.aud)) return { ok: false, reason: 'audience' };

  const expectedIssuer = `https://${options.teamDomain}`;
  if (typeof payload.iss !== 'string' || !payload.iss.startsWith(expectedIssuer)) {
    return { ok: false, reason: 'issuer' };
  }

  return {
    ok: true,
    identity: {
      email: typeof payload.email === 'string' ? payload.email : undefined,
      sub: typeof payload.sub === 'string' ? payload.sub : undefined,
    },
  };
}
