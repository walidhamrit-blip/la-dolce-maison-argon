/**
 * Micro-routeur : correspondance exacte par méthode et segments.
 * Aucune expression régulière construite à partir d'une entrée : les motifs
 * sont déclarés ici, typés et testés.
 */
import type { PortableRequest, PortableResponse } from './context.ts';

export interface RequestContext {
  /** Requête portable : aucune dépendance à `node:http`, donc utilisable en Worker. */
  req: PortableRequest;
  res: PortableResponse;
  method: string;
  pathname: string;
  search: URLSearchParams;
  params: Record<string, string>;
  body: unknown;
  requestId: string;
  /** État partagé de l'application (base, configuration, journal). */
  state: unknown;
}

export type Handler = (context: RequestContext) => Promise<unknown> | unknown;

export interface Route {
  method: string;
  pattern: string;
  handler: Handler;
  /** Si vrai, la route exige une origine valide (écritures). */
  write?: boolean;
}

export interface Engine {
  match(method: string, pathname: string): { route: Route; params: Record<string, string> } | undefined;
  routes: Route[];
}

export function createEngine(routes: Route[]): Engine {
  return {
    routes,
    match(method, pathname) {
      const segments = pathname.split('/').filter(Boolean);
      let pathMatched = false;
      let pathMatchedOtherMethod = false;
      for (const route of routes) {
        const patternSegments = route.pattern.split('/').filter(Boolean);
        if (patternSegments.length !== segments.length) continue;
        const params: Record<string, string> = {};
        let ok = true;
        for (let i = 0; i < patternSegments.length; i++) {
          const pattern = patternSegments[i];
          if (pattern.startsWith(':')) {
            params[pattern.slice(1)] = decodeURIComponent(segments[i]);
          } else if (pattern !== segments[i]) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        pathMatched = true;
        if (route.method === method || (method === 'HEAD' && route.method === 'GET')) {
          return { route, params };
        }
        pathMatchedOtherMethod = true;
      }
      if (pathMatched || pathMatchedOtherMethod) {
        const error = new Error('method_not_allowed') as Error & { status?: number };
        error.status = 405;
        throw error;
      }
      return undefined;
    },
  };
}
