/**
 * Limitation de débit en mémoire, à fenêtre glissante simple.
 * Suffisante pour un serveur local mono-processus ; un déploiement distant
 * nécessitera un limiteur partagé (jamais la mémoire d'une fonction serverless).
 */
export interface RateLimiter {
  /** Renvoie true si la requête est autorisée, false si la limite est atteinte. */
  hit(key: string): boolean;
  reset(): void;
}

export function createRateLimiter(limit: number, windowMs = 60_000): RateLimiter {
  const buckets = new Map<string, number[]>();
  let lastSweep = Date.now();

  const sweep = (now: number) => {
    if (now - lastSweep < windowMs) return;
    lastSweep = now;
    for (const [key, stamps] of buckets) {
      const recent = stamps.filter((stamp) => now - stamp < windowMs);
      if (recent.length === 0) buckets.delete(key);
      else buckets.set(key, recent);
    }
  };

  return {
    hit(key: string): boolean {
      const now = Date.now();
      sweep(now);
      const stamps = (buckets.get(key) ?? []).filter((stamp) => now - stamp < windowMs);
      if (stamps.length >= limit) {
        buckets.set(key, stamps);
        return false;
      }
      stamps.push(now);
      buckets.set(key, stamps);
      return true;
    },
    reset() {
      buckets.clear();
    },
  };
}
