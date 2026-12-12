# Phase 1 — Fondations locales : rapport détaillé

**Statut : terminée, en attente de validation avant la Phase 2.**
**Périmètre respecté : environnement local uniquement.** Aucune connexion à une base ou à un service distant, aucun déploiement, aucune modification DNS, aucun abonnement, aucune dépense. La PR #3 est restée intacte (ni fusionnée, ni modifiée, ni fermée). La production n'a pas été touchée.

- Date : 12 décembre 2026
- Branche : `arena/7530e878-la-dolce-maison-argon`
- Base de départ : `da55c32559075f35f507cefa66d83686557faad9` (`main`)
- Budget engagé : **0 USD**
- Plan de référence : [BACKOFFICE-01-AUDIT-ET-PLAN.md](BACKOFFICE-01-AUDIT-ET-PLAN.md)

---

## 1. Décision technique : SQLite retenu, avec interface prête pour PostgreSQL

Le propriétaire a demandé de **comparer PGlite et SQLite avant de choisir**. La comparaison a été faite par mesure réelle, sur ce poste, avec Node 22.22.3.

### 1.1 Protocole

Deux bancs d'essai identiques exécutés en local :

- création de 30 tables, 4 000 insertions (moitié en transaction, moitié en insertion individuelle), agrégation, mise à jour massive, transaction annulée, vérification de clé étrangère ;
- mesure du démarrage, de la taille des données, de la sauvegarde et de la restauration ;
- PGlite 0.6.3 installé dans un dossier isolé hors dépôt ; SQLite via `node:sqlite` (aucune dépendance).

### 1.2 Résultats mesurés

| Critère | PGlite (PostgreSQL WASM) | SQLite (`node:sqlite`) | Écart |
|---|---|---|---|
| Démarrage du moteur | **2 609 ms** | **0,2 ms** | ~13 000× plus rapide |
| Création de 30 tables | 89 ms | 21 ms | 4× |
| 2 000 insertions en transaction | 562 ms | **17 ms** | 33× |
| 2 000 insertions individuelles | 536 ms | 417 ms | proche |
| Agrégation (`GROUP BY`) | 4,9 ms | 0,8 ms | 6× |
| Mise à jour de 2 000 lignes | 58 ms | 4 ms | 14× |
| Petite transaction | 2 ms | 6 ms | comparable |
| Clés étrangères appliquées | oui | oui | — |
| Sauvegarde testée | `dumpDataDir` : 4,6 Mo gzip, **577 ms** | `backup()` : **3 ms**, restauration vérifiée | 190× |
| Taille des données (30 tables vides) | **41,6 Mo** | **0,7 Mo** | 59× |
| Dépendance / paquet | **27 Mo** supplémentaires | **0 Mo** (intégré) | — |
| Commande du dépôt | +1 dépendance + verrou npm | aucune | — |

### 1.3 Analyse

PGlite apporte le dialecte PostgreSQL, ce qui faciliterait une reprise ultérieure de la migration SQL préparée. Mais :

1. **27 Mo et ~2,6 s de démarrage** pour chaque ouverture de base locale, sur un projet dont la cible finale est un hébergement gratuit à faible trafic.
2. Le schéma PostgreSQL préparé dans la PR #3 suppose un projet Supabase distinct (Auth, rôles, RLS, MCP, vérifications à opérer sur une préproduction autorisée). **Il devra de toute façon être réécrit et validé lors de l'autorisation d'une base distante**, quelle que soit la base locale choisie.
3. Le travail de la Phase 1 porte sur le **socle applicatif** (contrôle d'accès, validation, audit, sauvegarde), pas sur la portabilité.

### 1.4 Décision retenue

**SQLite via `node:sqlite`, derrière une interface étroite** (`Db` dans `server/db.ts` : `query`, `get`, `run`, `transaction`, `exec`).

- **Zéro dépendance** ajoutée, conforme à l'exigence de solutions gratuites.
- **Interface conçue pour être remplacée** : un adaptateur PostgreSQL pourra être ajouté plus tard sans toucher au métier (routes, validation, audit, sauvegarde).
- **Limite assumée et documentée** : `node:sqlite` est marqué **expérimental** par Node 22. Il fonctionne sans avertissement bloquant ici ; la version de Node sera figée dans la documentation d'exploitation, et la migration PostgreSQL restera une décision distincte soumise à autorisation.
- Le moteur est affiché dans `/api/health` (`engine: "sqlite"`) et dans le rapport : **rien n'est présenté comme PostgreSQL**.

**Ce qu'il faudra refaire lors de la phase distante (hors périmètre) :** un second jeu de migrations PostgreSQL, l'adaptation des types (`INTEGER` → `BIGINT`, `TEXT` horodaté → `TIMESTAMPTZ`), les rôles/RLS, et la validation réelle sur une base autorisée.

---

## 2. Ce qui a été construit

### 2.1 Socle serveur local (`server/`)

| Fichier | Rôle |
|---|---|
| `config.ts` | Chargement strict de la configuration. **Échec fermé** si `APP_SECRET` manque ou fait moins de 32 caractères. Aucune valeur secrète par défaut. |
| `db.ts` | Adaptateur SQLite : WAL, clés étrangères, transactions exclusives, identifiants SQL contrôlés. |
| `migrations.ts` + `migrations/*.sql` | Exécuteur de migrations transactionnel, idempotent, versionné. |
| `http/router.ts` | Micro-routeur exact (méthode + segments), sans expression régulière dynamique. |
| `http/security.ts` | En-têtes de sécurité, CORS explicite (jamais `*`), contrôle d'origine/CSRF. |
| `http/validate.ts` | Validation stricte : types, longueurs, motifs, champs inconnus refusés. |
| `http/rate-limit.ts` | Limitation de débit locale, à fenêtre glissante. |
| `logger.ts` | Journalisation JSON expurgée : cookie, autorisation, jeton, secret, mot de passe ne peuvent pas être journalisés, même sur demande explicite. |
| `repositories/audit.ts` | Journal d'audit append-only, champs sensibles automatiquement masqués. |
| `repositories/settings.ts` | Réglages versionnés (concurrence optimiste) et jetons de thème. |
| `services/backup.ts` | Sauvegarde locale + manifeste SHA-256 + vérification. |
| `routes/system.ts` | `/api/health`, `/api/phase`, `/api/settings/public`, `/api/theme`, `/api/backups`, `/api/audit`. |
| `app.ts` | Assemblage : protections, lecture du corps bornée, erreurs JSON uniformes, `X-Request-Id`. |
| `server.ts` | Point d'entrée `npm run dev:server`. |

**Ce que le serveur refuse par principe :**

- toute requête hors `/api/` (aucun repli HTML, **aucune confusion avec la boutique**) ;
- toute écriture sans `Origin`/`Referer` valide ;
- tout corps non JSON ou trop volumineux ;
- tout champ inconnu dans une mise à jour ;
- toute route non déclarée (404 JSON) et toute méthode non prévue (405 JSON) ;
- de démarrer sans secret valide.

### 2.2 Base de données locale (`data/`, ignoré par Git)

| Migration | Contenu |
|---|---|
| `001_socle` | `settings` (une ligne, devise USD/échelle 2 par défaut, `orders_enabled = 0`), `theme_tokens` (**les 10 couleurs exactes du design actuel**), `schema_migrations`, `audit_events` (triggers `UPDATE`/`DELETE` interdits). |
| `002_media` | `media` (inventaire des fichiers, hors base). |

**Aucun produit, aucune commande, aucun client, aucune donnée commerciale inventée.**
Les valeurs vides (téléphone, e-mail, adresse, tagline) restent vides jusqu'à validation du propriétaire.

### 2.3 Scripts npm ajoutés

| Commande | Effet |
|---|---|
| `npm run dev:server` | Serveur d'administration local sur `0.0.0.0:8787`. |
| `npm run dev:all` | Serveur + boutique Vite, arrêt commun. |
| `npm run db:migrate` | Applique les migrations manquantes. |
| `npm run db:seed` | Jeu de **démonstration** idempotent, ne modifie jamais une valeur éditée. |
| `npm run db:stats` | État local, lecture seule. |
| `npm run backup` | Sauvegarde locale vérifiée (manifeste + SHA-256). |
| `npm run secret` | Génère un `APP_SECRET` (n'écrit rien). |
| `npm run typecheck:server` | TypeScript strict du serveur. |
| `npm test` / `test:unit` / `test:api` | Tests (voir §4). |

### 2.4 Fichiers de configuration

- **`.gitignore`** créé : `node_modules/`, `dist/`, `.env*` (sauf `.env.example`), `data/`, `*.db*`, `*.sqlite`, sauvegardes, artefacts de prévisualisation, `*.log`.
- **`.env.example`** : valeurs attendues, sans secret réel. Le fichier `.env` local est ignoré par Git.
- **`tsconfig.server.json`** : vérification TypeScript stricte du serveur, séparée du frontend.
- **`vite.config.ts`** : proxy local `/api` → serveur d'administration, **même origine** pour le navigateur. Les deux erreurs de lint d'origine ont été corrigées (commentaire TypeScript et bloc vide).

---

## 3. Préservation de la boutique

### 3.1 Principe

La vitrine conserve **exactement** son comportement. Le seul fichier modifié est `src/App.tsx`, uniquement pour corriger les **deux erreurs de lint préexistantes**, sans aucun changement fonctionnel.

### 3.2 Différence exacte (`git diff src/App.tsx`)

```diff
-  useEffect(()=>{ if(quick) setQuickSize('100'); },[quick]);
+  const openQuick=(p:Product)=>{ setQuickSize('100'); setQuick(p); };
...
-  const toggleWish=(id:number)=>{ setWish(prev=>{ const n=new Set(prev); n.has(id)?n.delete(id):n.add(id); return n; }); };
+  const toggleWish=(id:number)=>{ setWish(prev=>{ const n=new Set(prev); if(n.has(id)) n.delete(id); else n.add(id); return n; }); };
...
-  onClick={()=>setQuick(PRODUCTS[0])}
+  onClick={()=>openQuick(PRODUCTS[0])}
-  onClick={()=>setQuick(p)}  (carte produit)
+  onClick={()=>openQuick(p)}
-  onClick={()=>setQuick(p)}  (titre produit)
+  onClick={()=>openQuick(p)}
```

**Comportement préservé à l'identique :** l'aperçu rapide s'ouvre toujours sur **100 ml**, à chaque ouverture, depuis les trois points d'entrée. La différence est qu'il n'y a plus de `setState` dans un effet (ce que la règle React déconseille et signalait comme erreur). Le panier, les favoris, le quiz, la recherche, les filtres, les témoignages, les animations et le RTL sont **inchangés**.

### 3.3 Vérifications de non-régression

| Contrôle | Résultat |
|---|---|
| `npm run build` | **Réussi** — 2 142 modules, JS **425,26 Ko** (contre 425,28 Ko avant), CSS **52,17 Ko** (contre 52,08 Ko : 0,09 Ko d'écart) |
| `npm run lint` | **0 erreur, 0 avertissement** (contre 4 erreurs au départ) |
| `GET /` (Vite) | 200, titre bilingue présent : « La Dolce Maison — Parfumerie de Tripoli \| عطور طرابلس الفاخرة » |
| 10 images | **Toutes servies en 200** avec `content-type: image/jpeg` |
| Proxy `/api` sur la même origine | 200, aucun `localhost` dans `src/App.tsx` |
| `src/App.tsx` — absence de `fetch` | Vérifié : la vitrine reste statique, aucune requête réseau ajoutée |

**Limite déclarée :** aucun navigateur automatisé n'étant installé dans cet environnement, les interactions ont été vérifiées par lecture du diff et par tests HTTP, **pas par clic réel**. Une recette visuelle manuelle (EN/AR, mobile/desktop) reste recommandée avant la Phase 3.

---

## 4. Tests : 51 réussis, 0 échec

Commande : `npm test` — exécution en 3,6 s environ.

### 4.1 Configuration (6 tests)

Secret absent → refus ; secret trop court → refus ; configuration valide → replis sûrs (commandes désactivées, hôte, port, dossier) ; port invalide → refus ; origine invalide → refus ; `ORDERS_ENABLED` ne s'active que sur la valeur exacte `true`.

### 4.2 Base de données (11 tests)

Migrations appliquées une seule fois et **réexécution sans effet** ; les 10 jetons de thème correspondent **exactement** au design actuel (`#C6A15B`, `#1C1611`, `#FBF7F0`, `#2A0E14`…) ; réglages vides et sans données inventées ; **contrôle de version** (une seconde écriture concurrente échoue et ne modifie rien) ; champs inconnus ignorés par la liste blanche ; journal d'audit **en écriture seule** (`UPDATE` et `DELETE` refusés par déclencheur) ; masquage automatique de `passwordHash` et `token` ; contraintes `CHECK` (langue, échelle de devise) ; **transaction annulée sans trace** ; identifiants SQL dangereux refusés.

### 4.3 Validation (8 tests)

Types non texte refusés ; bornes de longueur ; couleurs **uniquement** `#RRGGBB` (injection CSS refusée) ; slug strict ; entiers bornés et sans décimale ; champs inconnus ; e-mail ; échappement des jokers de recherche.

### 4.4 Sauvegarde (4 tests)

Manifeste cohérent (empreinte 64 caractères, comptages, jetons) ; **altération d'un octet détectée** par SHA-256 ; manifeste absent signalé ; sauvegarde confinée au dossier de données.

### 4.5 Sécurité HTTP (11 tests)

En-têtes complets sur chaque réponse (CSP `default-src 'none'`, `frame-ancestors 'none'`, `nosniff`, `DENY`, `no-referrer`, `permissions-policy`, `no-store`, `X-Request-Id`) ; CORS **jamais `*`**, origine inconnue sans en-tête ; `OPTIONS` → 204 ; méthode non prévue → 405 JSON avec `Allow` ; corps trop volumineux borné ; **limitation de débit** (3 requêtes puis 429) ; **journaux sans cookie ni jeton** ; erreurs sans pile ni chemin de fichier. Plus le test unitaire du limiteur (fenêtre, indépendance des clés, expiration).

### 4.6 API système (7 tests)

`/api/health` déclare la Phase 1 locale et `orders_enabled: false` ; `/api/phase` liste **toutes** les fonctionnalités à `false` ; `/api/settings/public` expose les 10 jetons mais **ni version ni `updated_by`** ; routes inexistantes → 404 JSON ; hors `/api` → 404 (aucun repli HTML) ; sauvegarde et audit déclarés désactivés ; **aucun secret** dans les réponses.

### 4.7 Non-régression boutique (5 tests)

Titre bilingue ; **10 images** servies ; proxy `/api` fonctionnel en même origine ; `src/App.tsx` sans `localhost`, sans `127.0.0.1` et sans `fetch(` ; un chemin API inconnu renvoie du **JSON, pas du HTML**.

---

## 5. Sécurité : ce qui est en place et ce qui ne l'est pas encore

### 5.1 En place

- **Aucun accès non authentifié à des données sensibles** : la seule API existante est publique et en lecture seule ; `/api/audit` et `/api/backups` répondent explicitement `enabled: false`.
- **Écritures impossibles** : aucune route d'écriture n'existe encore, et les écritures exigeraient de toute façon une origine valide et un corps JSON.
- **Journal d'audit inviolable** au niveau de la base (triggers), avec masquage automatique des champs sensibles.
- **Journaux serveur expurgés** : cookie, autorisation, jeton, secret et mot de passe sont filtrés à l'écriture.
- **Configuration à échec fermé** : pas de démarrage sans `APP_SECRET`.
- **En-têtes HTTP** complets, CORS explicite, limitation de débit, taille de corps bornée, erreurs sans fuite.
- **`.gitignore`** en place : `.env`, `data/`, sauvegardes et bases ne peuvent plus être commités accidentellement.
- **Aucun secret versionné** : vérifié, `.env` est ignoré.

### 5.2 Pas encore en place — annoncé, pas promis

| Sujet | Phase |
|---|---|
| Authentification, 2FA TOTP, sessions, rôles, permissions par route | **Phase 2** |
| Toutes les écritures administratives (produits, commandes, contenus, thème) | **Phases 3 à 6** |
| Envoi de médias (validation de type réel, redimensionnement) | Phase 3 |
| Consultation du journal d'audit dans l'interface | Phase 2 |
| Sauvegarde programmable et test de restauration complet | Phase 7 (sauvegarde manuelle déjà fonctionnelle) |
| Retrait des scripts d'outillage de `index.html` (rrweb, télémétrie, éditeur DOM) | **Phase 2**, car ils doivent disparaître avant toute manipulation de données réelles |
| Aucun rate-limiter partagé (mémoire locale uniquement) | Hébergement distant — décision distincte |

### 5.3 Ce qui n'a **pas** été fait, volontairement

- Aucune modification de `index.html` ni des scripts d'outillage : décision D5 à confirmer.
- Aucune neutralisation des trois faux succès (checkout, newsletter, réservation) : décision D4 à confirmer.
- Aucune activation de commande ou de paiement : `orders_enabled = 0`, variable `ORDERS_ENABLED=false`.
- Aucun module de stock.
- Aucun changement de `vercel.json`, aucune action sur Vercel, Cloudflare, DNS ou GitHub distant.

---

## 6. Sauvegarde et restauration

| Contrôle | Résultat |
|---|---|
| `npm run backup` | Sauvegarde créée dans `data/backups/<horodatage>/` : `shop.db` + `manifest.json` |
| Contenu du manifeste | 45 056 octets, SHA-256 `bfd71fec…`, schéma `002_media`, `settings=1`, `theme_tokens=10`, `media=1`, `schema_migrations=2`, `audit_events=1` |
| Vérification | `verifyBackup` → `{ ok: true, problems: [] }` |
| **Restauration réelle** | La copie a été ouverte indépendamment : tables présentes, réglages lisibles, jeton `gold = #C6A15B`, audit intact |
| Altération | Test automatisé : un octet modifié fait échouer la vérification |
| Emplacement | `data/` uniquement, **jamais dans Git** (ignoré) |

**Ce qui n'est pas encore couvert :** les médias (aucun fichier binaire importé en Phase 1), la restauration automatisée vers une cible temporaire, la planification et la rétention. Prévus en Phase 7.

---

## 7. Limites et points d'attention honnêtes

1. **`node:sqlite` est expérimental** dans Node 22. Il fonctionne sans incident ici ; la version de Node doit être figée en exploitation. C'est le compromis accepté pour zéro dépendance.
2. **Le schéma est minimal et volontairement incomplet** : il ne contient pas encore produits, commandes, clients, contenus ni promotions. C'est conforme au découpage par phases ; ne pas présenter la base actuelle comme un back-office fonctionnel.
3. **Aucune interface d'administration n'existe encore.** La Phase 1 livre l'API système et les fondations, pas d'écrans `/admin`. La boutique est inchangée visuellement.
4. **Les scripts d'outillage sont toujours dans `index.html`.** Ils ne traitent aujourd'hui aucune donnée client (la vitrine est statique), mais doivent être retirés **avant** toute manipulation de données réelles.
5. **Les faux succès sont toujours présents.** Le bouton « Checkout » affiche encore « commande confirmée » sans rien enregistrer. C'est trompeur et doit être corrigé (décision D4).
6. **Le proxy Vite relaie `/api` mais aucune page `/admin` n'est servie par Vite** : le routeur de la SPA n'est pas encore configuré. Prévu en Phase 2.
7. **Aucun test de navigateur.** Aucune capture ni vérification par clic ; seulement du HTTP et de la lecture de diff.
8. **`.env` local contient un secret de développement** généré pendant cette phase. Il est ignoré par Git et n'a aucune valeur de production.
9. **`data/` a été supprimé en fin de phase** : la base se recrée automatiquement (`db:migrate`) et le jeu de démonstration se réapplique (`db:seed`). Aucune perte réelle.

---

## 8. Fichiers créés ou modifiés

### Créés (23)

```
.gitignore
.env.example
tsconfig.server.json
scripts/secret.mjs
scripts/dev-all.mjs
server/app.ts
server/server.ts
server/config.ts
server/db.ts
server/ids.ts
server/logger.ts
server/migrations.ts
server/migrations/001_socle.sql
server/migrations/002_media.sql
server/http/router.ts
server/http/security.ts
server/http/validate.ts
server/http/rate-limit.ts
server/repositories/audit.ts
server/repositories/settings.ts
server/routes/system.ts
server/services/backup.ts
server/cli/{migrate,seed,backup,stats}.ts
tests/helpers/app.mjs
tests/unit/{config,db,validate,backup,security}.test.mjs
tests/api/{system,security,storefront}.test.mjs
docs/BACKOFFICE-01-AUDIT-ET-PLAN.md
docs/BACKOFFICE-02-PHASE-1-RAPPORT.md (ce document)
```

### Modifiés (3)

| Fichier | Modification |
|---|---|
| `package.json` | **Scripts uniquement.** Aucune dépendance ajoutée ni retirée. |
| `src/App.tsx` | Suppression d'un état dans un effet (comportement identique), ternaire → `if/else`, point d'ouverture unique de l'aperçu. **3 insertions, 4 suppressions.** |
| `vite.config.ts` | Proxy `/api` local ; correction des 2 erreurs de lint existantes. |

### Inchangés

`src/lib/data.ts` (catalogue intégral), `src/index.css`, `src/main.tsx`, `index.html`, `public/**`, `vercel.json`, `package-lock.json`, `eslint.config.js`, `tsconfig*.json` (à l'exception du nouveau fichier serveur), `README.md`.

---

## 9. Contrôles finaux exécutés

| Commande | Résultat |
|---|---|
| `npm ci --ignore-scripts` | Réussi |
| `npm run build` | Réussi (2 142 modules, 4,29 s) |
| `npm run lint` | **0 erreur, 0 avertissement** |
| `npx tsc -p tsconfig.server.json` | Réussi (mode strict) |
| `npm test` | **51/51 réussis, 0 échec** |
| `npm run db:migrate` | `001_socle`, `002_media` |
| `npm run db:seed` | 1 modification (démonstration) |
| `npm run db:stats` | Commandes désactivées, audit lisible |
| `npm run backup` | Sauvegarde vérifiée, restauration testée |
| `npm run dev:all` | Serveur + boutique, proxy `/api`, arrêt commun |
| `git status` | Aucun fichier suivi modifié hors des 3 listés ; `data/` et `dist/` supprimés |

---

## 10. Points de décision avant la Phase 2

| # | Question | Proposition |
|---|---|---|
| P1 | Confirmer SQLite pour la Phase 2 ? | Oui ; l'interface `Db` permet un adaptateur PostgreSQL ultérieur |
| P2 | 2FA TOTP obligatoire dès la Phase 2 ? | Oui (implémentation locale, sans dépendance) |
| P3 | Retirer les scripts rrweb / télémétrie / éditeur DOM de `index.html` ? | Oui, avant toute donnée réelle |
| P4 | Neutraliser les trois faux succès ? | Oui, message honnête « service non activé » |
| P5 | Langue de l'interface d'administration ? | Français (interface) + arabe (contenus), à confirmer |
| P6 | Faut-il un compte **bilingue** FR/AR pour le panneau, ou FR/EN ? | À trancher avec le propriétaire |
| P7 | Pousser la branche sur GitHub ? | Non par défaut : le push pourrait créer une *preview* Vercel |
| P8 | Vérifier la configuration Vercel (promotion automatique en production) ? | Nécessaire avant tout push ou fusion |

**Aucune fusion, aucun déploiement, aucune migration distante, aucune activation de commandes ou de paiements n'a eu lieu.**
