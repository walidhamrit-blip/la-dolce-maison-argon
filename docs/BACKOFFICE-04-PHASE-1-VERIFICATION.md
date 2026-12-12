# Phase 1 — Éléments de vérification remis au propriétaire

Document de contrôle établi le 12 décembre 2026, avant démarrage de la Phase 2.
**Aucun push, aucune fusion, aucun déploiement, aucune base distante n'a eu lieu.**

---

## 1. État Git de la branche

```
Branche : arena/7530e878-la-dolce-maison-argon
Base    : da55c32559075f35f507cefa66d83686557faad9 (main)
```

### Fichiers suivis modifiés (4)

| Fichier | Lignes |
|---|---|
| `README.md` | +131 / −69 (remplace le README du modèle Vite) |
| `package.json` | +13 / −1 (scripts uniquement — aucune dépendance) |
| `src/App.tsx` | +10 / −7 (corrections de lint uniquement, comportement identique) |
| `vite.config.ts` | +13 / −2 (proxy local `/api`, 2 corrections de lint) |

Aucun autre fichier suivi n'est modifié. `package-lock.json`, `src/lib/data.ts`, `src/index.css`, `src/main.tsx`, `index.html`, `public/**`, `vercel.json` et `eslint.config.js` sont **inchangés** (vérifiable par Git).

### Fichiers nouveaux (37)

| Fichier | Lignes | Octets |
|---|---:|---:|
| `.env.example` | 27 | 907 |
| `.gitignore` | 29 | 413 |
| `tsconfig.server.json` | 18 | 441 |
| `docs/BACKOFFICE-01-AUDIT-ET-PLAN.md` | 491 | 44 659 |
| `docs/BACKOFFICE-02-PHASE-1-RAPPORT.md` | 345 | 21 544 |
| `scripts/dev-all.mjs` | 53 | 1 548 |
| `scripts/secret.mjs` | 4 | 170 |
| `server/app.ts` | 197 | 6 993 |
| `server/server.ts` | 40 | 1 412 |
| `server/config.ts` | 95 | 3 272 |
| `server/db.ts` | 125 | 4 103 |
| `server/ids.ts` | 33 | 1 150 |
| `server/logger.ts` | 46 | 1 750 |
| `server/migrations.ts` | 45 | 1 565 |
| `server/migrations/001_socle.sql` | 75 | 3 212 |
| `server/migrations/002_media.sql` | 12 | 414 |
| `server/http/router.ts` | 72 | 2 272 |
| `server/http/security.ts` | 95 | 3 823 |
| `server/http/validate.ts` | 145 | 5 198 |
| `server/http/rate-limit.ts` | 43 | 1 292 |
| `server/repositories/audit.ts` | 95 | 2 963 |
| `server/repositories/settings.ts` | 112 | 3 456 |
| `server/routes/system.ts` | 84 | 2 505 |
| `server/services/backup.ts` | 89 | 3 149 |
| `server/cli/migrate.ts` | 11 | 520 |
| `server/cli/seed.ts` | 60 | 2 346 |
| `server/cli/stats.ts` | 17 | 892 |
| `server/cli/backup.ts` | 20 | 941 |
| `tests/helpers/app.mjs` | 66 | 2 138 |
| `tests/unit/config.test.mjs` | 36 | 1 657 |
| `tests/unit/db.test.mjs` | 115 | 4 606 |
| `tests/unit/validate.test.mjs` | 59 | 2 361 |
| `tests/unit/backup.test.mjs` | 74 | 2 601 |
| `tests/unit/security.test.mjs` | 23 | 918 |
| `tests/api/system.test.mjs` | 73 | 2 731 |
| `tests/api/security.test.mjs` | 115 | 4 458 |
| `tests/api/storefront.test.mjs` | 134 | 4 464 |

**Total : 4 fichiers modifiés + 37 fichiers nouveaux.** Aucune dépendance ajoutée ou retirée.

---

## 2. Diff final complet

Le diff intégral (41 entrées, y compris les nouveaux fichiers) est fourni dans :

**`docs/BACKOFFICE-03-PHASE-1-DIFF.patch`** — 169 Ko, 3 658 lignes, format `git diff` standard.

Pour l'appliquer sur une copie propre de `main` :

```bash
git apply --check docs/BACKOFFICE-03-PHASE-1-DIFF.patch   # vérifie sans modifier
git apply docs/BACKOFFICE-03-PHASE-1-DIFF.patch           # applique
```

Le diff des 4 fichiers suivis est également reproduit intégralement ci-dessous pour lecture directe.

### 2.1 `package.json`

```diff
   "scripts": {
     "dev": "vite",
+    "dev:server": "node --env-file-if-exists=.env server/server.ts",
+    "dev:all": "node scripts/dev-all.mjs",
     "build": "tsc -b && vite build",
     "lint": "eslint .",
-    "preview": "vite preview"
+    "preview": "vite preview",
+    "typecheck:server": "tsc -p tsconfig.server.json",
+    "test": "node --test --test-concurrency=1 tests/unit/*.test.mjs tests/api/*.test.mjs",
+    "test:unit": "node --test tests/unit/*.test.mjs",
+    "test:api": "node --test tests/api/*.test.mjs",
+    "db:migrate": "node --env-file-if-exists=.env server/cli/migrate.ts",
+    "db:seed": "node --env-file-if-exists=.env server/cli/seed.ts",
+    "db:stats": "node --env-file-if-exists=.env server/cli/stats.ts",
+    "backup": "node --env-file-if-exists=.env server/cli/backup.ts",
+    "secret": "node scripts/secret.mjs"
   },
```

**Aucune ligne `dependencies` ou `devDependencies` n'est modifiée.** La section dépendances est identique à `main`.

### 2.2 `src/App.tsx` — uniquement des corrections de lint

```diff
-  useEffect(()=>{ if(quick) setQuickSize('100'); },[quick]);
+  const openQuick=(p:Product)=>{ setQuickSize('100'); setQuick(p); };
-  const toggleWish=…n.has(id)?n.delete(id):n.add(id)…
+  const toggleWish=…if(n.has(id)) n.delete(id); else n.add(id)…
-  onClick={()=>setQuick(PRODUCTS[0])}
+  onClick={()=>openQuick(PRODUCTS[0])}
-  onClick={()=>setQuick(p)}          (carte produit)
+  onClick={()=>openQuick(p)}
-  onClick={()=>setQuick(p)}          (titre produit)
+  onClick={()=>openQuick(p)}
```

**Comportement strictement identique** : l'aperçu rapide s'ouvre sur 100 ml à chaque ouverture, depuis les trois points d'entrée. La seule différence est qu'il n'y a plus de `setState` dans un effet, ce que la règle React `set-state-in-effect` interdisait. Aucun autre changement : panier, favoris, quiz, recherche, filtres, témoignages, animations et RTL sont intacts.

### 2.3 `vite.config.ts`

```diff
-    // @ts-ignore
+    // @ts-expect-error — fichier fourni uniquement par l'environnement de prévisualisation.
     const m = await import('./.vite-source-tags.js');
     plugins.push(m.sourceTags());
-  } catch {}
+  } catch {
+    // Absent hors prévisualisation : le build reste valide sans ce plugin.
+  }
+  const apiTarget = `http://127.0.0.1:${process.env.ADMIN_PORT ?? '8787'}`;
       proxy: {
+        '/api': { target: apiTarget, changeOrigin: false },
       },
```

Le proxy relaie `/api` depuis le serveur Vite (port 5173) vers le serveur d'administration local (port 8787). Le navigateur n'appelle **que des URL relatives** : aucun `localhost` n'apparaît dans le code client.

### 2.4 `README.md`

Réécriture complète du README du modèle Vite (qui ne documentait pas le projet) : démarrage, commandes, structure, consignes de sécurité, feuille de route. Aucune information technique n'y est modifiée par rapport au présent rapport — le fichier est consultable directement.

---

## 3. Résultats des 51 tests

Commande : `npm test` — **51 réussis, 0 échec, 0 ignoré**, 3 042 ms.

| Fichier | Tests | Résultat |
|---|---:|---|
| `tests/unit/config.test.mjs` | 6 | 6/6 |
| `tests/unit/db.test.mjs` | 10 | 10/10 |
| `tests/unit/validate.test.mjs` | 8 | 8/8 |
| `tests/unit/backup.test.mjs` | 4 | 4/4 |
| `tests/unit/security.test.mjs` | 2 | 2/2 |
| `tests/api/system.test.mjs` | 7 | 7/7 |
| `tests/api/security.test.mjs` | 9 | 9/9 |
| `tests/api/storefront.test.mjs` | 5 | 5/5 |
| **Total** | **51** | **51/51** |

### Liste nominative

**Configuration (6)** — `config.test.mjs`

1. refuse de démarrer sans APP_SECRET
2. refuse un APP_SECRET trop court
3. accepte une configuration valide et applique les replis sûrs
4. refuse un PORT invalide
5. refuse une origine invalide dans ALLOWED_ORIGINS
6. ORDERS_ENABLED ne peut être activé que par la valeur true

**Base de données (10)** — `db.test.mjs`

7. les migrations s'appliquent une seule fois
8. les identifiants de thème correspondent exactement au design actuel
9. les réglages démarrent vides et sans données inventées
10. le contrôle de version empêche l'écrasement concurrent
11. la liste blanche des réglages ignore les champs inconnus
12. le journal d'audit est en écriture seule
13. l'audit masque mot de passe, jeton et secret
14. les contraintes refusent une devise inconnue et une échelle hors bornes
15. une transaction annulée ne laisse aucune trace
16. les identifiants SQL dangereux sont refusés

**Validation (8)** — `validate.test.mjs`

17. requiredString refuse les types non texte et respecte les bornes
18. hexColor accepte uniquement les couleurs à 6 chiffres hexadécimaux
19. slug refuse majuscules et caractères spéciaux
20. integer borne les valeurs
21. assertAllowedKeys refuse les champs inconnus
22. optionalEmail valide un format raisonnable
23. escapeLike neutralise les jokers de recherche
24. optionalString tronque les vides sans inventer de valeur

**Sauvegarde (4)** — `backup.test.mjs`

25. une sauvegarde contient un manifeste et passe la vérification
26. toute altération du fichier est détectée
27. un manifeste absent est signalé
28. la sauvegarde ne quitte jamais le dossier de données

**Limiteur (2)** — `security.test.mjs`

29. le limiteur bloque au-delà de la limite dans la fenêtre
30. la fenêtre expire

**API système (7)** — `api/system.test.mjs`

31. GET /api/health répond et déclare la Phase 1 locale
32. GET /api/phase déclare toutes les fonctionnalités inactives
33. GET /api/settings/public expose le catalogue de thème actuel
34. les routes non prévues répondent 404 JSON
35. hors /api, le serveur ne sert jamais le site (pas de repli HTML)
36. les fonctionnalités désactivées le disent explicitement
37. aucune réponse ne contient de secret

**Sécurité HTTP (9)** — `api/security.test.mjs`

38. toutes les réponses portent les en-têtes de sécurité
39. CORS : une origine autorisée est renvoyée, une origine inconnue n'obtient aucun en-tête
40. OPTIONS répond 204 sans contenu
41. une méthode non prévue renvoie 405 JSON
42. un POST sans Content-Type JSON est refusé avant tout traitement
43. un corps trop volumineux est refusé (413)
44. la limitation de débit renvoie 429 au-delà du seuil
45. les journaux ne contiennent ni cookie ni jeton
46. une erreur interne ne divulgue pas la pile ni le chemin du fichier

**Non-régression boutique (5)** — `api/storefront.test.mjs`

47. la boutique répond et conserve son titre bilingue
48. les 10 images historiques sont servies
49. le proxy Vite expose l'API sur la même origine (aucun localhost côté navigateur)
50. le code source de la boutique n'appelle jamais localhost
51. le proxy ne laisse pas fuiter un chemin API inconnu en HTML

### Contrôles complémentaires

| Contrôle | Résultat |
|---|---|
| `npm run lint` | **0 erreur, 0 avertissement** (4 erreurs au départ) |
| `npm run build` | Réussi — JS 425,26 Ko, CSS 52,17 Ko |
| `npx tsc -p tsconfig.server.json` | Réussi (mode strict) |
| `npm run db:migrate` / `db:seed` / `db:backup` | Réussis, sauvegarde vérifiée et restaurée |
| `.env` ignoré par Git | Vérifié (`git check-ignore`) |
| `data/` ignoré par Git | Vérifié (`git check-ignore`) |

---

## 4. Ce que ce diff ne contient pas

- Aucune modification de `index.html` (scripts rrweb et télémétrie **toujours présents** — retrait prévu en Phase 2, après vérification des dépendances comme convenu).
- Aucune neutralisation des faux succès (checkout, newsletter, réservation) — prévue en Phase 2.
- Aucune interface d'administration, aucun écran de connexion.
- Aucun module de stock, aucune commande, aucun paiement.
- Aucun changement de `vercel.json`, aucune action GitHub, Vercel, Cloudflare ou DNS.
- Aucun secret réel : `.env.example` ne contient que des noms de variables.
