# La Dolce Maison — Back-office : audit et plan directeur

**Étape 1 — Audit et proposition. Document de décision uniquement.**

- **Statut initial :** audit soumis à validation. **Mise à jour :** plan validé le 12 décembre 2026 ; la Phase 1 a été réalisée en local uniquement — voir [BACKOFFICE-02-PHASE-1-RAPPORT.md](BACKOFFICE-02-PHASE-1-RAPPORT.md). Aucune dépendance ajoutée, aucun service créé, aucune migration distante, aucun déploiement, aucun push. La PR #3 n'a été ni modifiée, ni fusionnée, ni fermée.
- **Date de l'audit :** 12 décembre 2026.
- **Branche :** `arena/7530e878-la-dolce-maison-argon`, issue de `da55c32559075f35f507cefa66d83686557faad9` (`main`).
- **Budget engagé : 0 USD.** Ce document ne crée rien et n'engage rien.
- **Seul ajout de cette étape :** ce fichier de documentation.

---

## 1. Méthode suivie

1. **Inventaire du dépôt** : arborescence complète, historique Git, branches, PR ouvertes, réglages GitHub visibles, fichiers de configuration.
2. **Lecture intégrale du code** : `src/App.tsx` (~447 lignes, ~52 Ko), `src/lib/data.ts` (107 lignes, ~16,5 Ko), styles, point d'entrée, `index.html` (30 Ko dont ~690 lignes de scripts), configuration Vite/TypeScript/ESLint/Vercel.
3. **Vérifications exécutées localement** (pas seulement lues) : installation, build, lint, démarrage du serveur de développement, réponses HTTP, capacités du runtime Node.
4. **Revue de l'existant hors `main`** : lecture du contenu de la PR #3 (brouillon, branche `arena/cb0c780a…`) pour savoir ce qui a déjà été préparé, **sans toucher à cette branche**.
5. **Recoupement avec les décisions déjà prises** par le propriétaire dans les documents existants (audit initial, architecture phase 2, mission « sans stock »).

### Preuves d'exécution (12/12/2026)

| Contrôle | Commande | Résultat |
|---|---|---|
| Runtime | `node -v`, `npm -v` | Node **22.22.3**, npm **10.9.8** |
| Installation | `npm ci --ignore-scripts --no-audit --no-fund` | Réussie (~208 Mo de `node_modules`) |
| Build | `npm run build` | **Réussi** : 2 142 modules, JS 425,28 Ko (gzip 134,92 Ko), CSS 52,08 Ko, en 4,32 s |
| Lint | `npm run lint` | **Échec : 4 erreurs** (2 dans `src/App.tsx`, 2 dans `vite.config.ts`) — état d'origine, non corrigé |
| Serveur dev | `npm run dev` | Prêt en 268 ms ; `GET /` → 200 HTML ; `GET /images/hero-door.jpg` → 200 |
| Tests | `package.json` | **Aucun script de test**, aucun fichier de test, aucune CI (0 workflow GitHub Actions) |
| SQLite intégré | `node:sqlite` | **Fonctionne** (avertissement « expérimental ») |
| Exécution TS directe | `node fichier.ts` | **Fonctionne** (type stripping natif, sans dépendance) |
| Fichiers générés | `git status` | Aucun fichier **suivi** modifié ; seuls `dist/` et `node_modules/` non suivis apparaissent (artefacts de vérification, non commités) |

---

## 2. Audit de l'état actuel

### 2.1 Nature réelle du dépôt

C'est aujourd'hui une **vitrine React statique** (SPA Vite), pas une boutique :

| Élément | Réalité vérifiée |
|---|---|
| Frontend | React 19, TypeScript, Vite 7.3.6, Tailwind 4, Framer Motion 12, Lucide |
| Routage | `react-router-dom` est **installé mais jamais utilisé** (aucun import) — l'application est un mono-page unique |
| Backend / API | **Aucun** dans `main`. Pas de serveur, pas de route, pas de fonction d'hébergement |
| Base de données | **Aucune**. Pas de schéma exécuté, pas de fichier de données |
| Authentification | **Aucune** |
| Persistance | **Aucune** : aucun `fetch`, aucun `localStorage`/`sessionStorage` dans `src/` |
| Tests | **Aucun** |
| Sécurité serveur | Sans objet : rien n'est côté serveur |
| `.gitignore` | **Absent** (risque de commit accidentel de secrets, `.env`, `dist/`, `node_modules/`) |
| Hébergement | `vercel.json` minimal (`npm install --ignore-scripts`) ; dépôt **public** ; page d'accueil du dépôt : `la-dolce-maison-argon.vercel.app` |

### 2.2 Contenu et données

| Donnée | Volume / état |
|---|---|
| Produits | **8**, codés en dur dans `src/lib/data.ts` (id, nom EN/AR, description EN/AR, catégorie, prix, ancien prix, image, badge, note, avis, intensité, pyramide olfactive) |
| Catégories | **5** (`oriental`, `floral`, `fresh`, `woody`, `musk`) + « Toutes » |
| Collections | **4** cartes de présentation (`oriental`, `floral`, `fresh`, `woody` ; `musk` n'a pas de carte) |
| Marques | **Aucune notion de marque** dans le modèle |
| Devise | **Symbole `$` codé en dur** (`const fmt = n => \`$${n.toLocaleString()}\``) ; aucune devise de référence, aucun code ISO |
| Variantes | En réalité **deux tailles implicites** : 50 ml = 70 % du prix 100 ml, arrondi (`priceFor`) — prix jamais stockés séparément |
| Promotions | Uniquement **visuelles** : `oldPrice` affiché en barré + calcul d'un badge `-x %` à l'écran. Pas de règle de promotion, pas de dates |
| Livraison | Texte figé « offerte au-dessus de 150 $ » dans le bandeau et le panier ; aucun tarif, aucune zone |
| Avis | Champs `rating`/`reviews` factices ; 3 témoignages codés en dur |
| Textes d'interface | **63 clés** bilingues dans `T` + **~54 textes bilingues codés en dur** directement dans `App.tsx` (alternatives `ar ? … : …`) |
| Images | 10 fichiers JPG, **596 Ko** au total, largeurs 366–1024 px (faibles pour un usage plein écran ; qualité/ droits non vérifiés) |
| Couleurs | **10 couleurs hexadécimales distinctes**, 139 occurrences dans `App.tsx` (`#C6A15B` or, `#1C1611` noir chaud, `#FBF7F0` crème…). Aucun jeton centralisé |
| Polices | Google Fonts chargées à distance (`@import` dans `index.css`) : Cormorant Garamond, Jost, Amiri, Noto Naskh Arabic |

### 2.3 Flux « commerce » actuels — à ne pas confondre avec de vraies fonctions

| Écran | Comportement réel | Conséquence |
|---|---|---|
| Panier | En mémoire, pré-rempli au chargement avec 1 article (id 5) ; favoris pré-remplis (id 2) | Perdu au rechargement ; pas une vente |
| Bouton « Checkout » | Vide le panier et affiche « Shukran ! Votre commande est confirmée… » | **Faux succès** : aucune commande, aucun client, aucun enregistrement |
| Newsletter | Valide l'e-mail, affiche « bienvenue » | **Faux succès** |
| Réservation de dégustation | Bascule un état « réservé » | **Faux succès** |
| Recherche / filtres / tri par catégorie | Fonctionnent côté client | À préserver |
| Quiz d'orientation | 3 questions → produit recommandé | À préserver |
| Sélecteur de langue | Bascule EN/AR avec RTL complet | À préserver |
| Aperçu rapide, tailles, favoris, témoignages, atelier, collections horizontales, marquee | Fonctionnent côté client | À préserver |

### 2.4 Sécurité et confidentialité, à l'état actuel

| Constat | Gravité | Détail |
|---|---|---|
| Aucune autorisation serveur | **Critique pour un back-office** | Rien n'est protégé ; n'importe qui pourrait appeler une future API si elle n'est pas conçue avec contrôle |
| Scripts intégrés dans `index.html` | **Élevée** | Enregistreur rrweb chargé depuis un CDN + télémétrie `designarena.ai` + outil d'édition DOM (~657 lignes) écoutant des `postMessage` **sans contrôle d'origine** ; `arena:flush` renvoie les données à l'émetteur avec cible `*`. Inacceptables sur une page traitant des données clients |
| Aucun en-tête de sécurité | Élevée | Pas de CSP, HSTS, `nosniff`, `frame-ancestors`, `Referrer-Policy` |
| Pas de `.gitignore` | Moyenne | Commit accidentel de `.env`, sauvegardes, bases locales |
| Dépendances externes au chargement | Moyenne | CDN rrweb, Google Fonts, tuiles/cartes Google Maps (lien sortant seulement) |
| Aucun secret versionné | — | Vérifié : aucun `.env` ni clé dans le dépôt actuel |

### 2.5 Dette technique constatée

- `npm run lint` échoue (4 erreurs) : `setState` synchrone dans un effet (`App.tsx:38`), expression ternaire utilisée comme instruction (`App.tsx:48`), `@ts-ignore` au lieu de `@ts-expect-error` et bloc `catch {}` vide (`vite.config.ts`).
- `src/App.tsx` est un **monolithe** : 447 lignes, tout l'état applicatif, tous les écrans, styles inline Tailwind avec couleurs en dur.
- Fichiers morts : `src/App.css` (vide), `src/assets/react.svg`, `public/vite.svg`.
- `README.md` est encore celui du modèle Vite (aucune documentation projet).
- Pas de tests, pas de CI, pas de `.gitignore`, pas de script de démarrage combiné frontend/backend.
- `index.html` pèse 30 Ko dont ~93 % de scripts d'outillage sans rapport avec la boutique.
- Les textes bilingues sont dispersés entre `data.ts` et `App.tsx` : rendre le contenu éditable exigera d'abord de **recenser et centraliser** ces textes sans en perdre.

### 2.6 Ce qui existe déjà ailleurs (PR #3) — lecture seule, aucune action

La PR #3 (brouillon, branche `arena/cb0c780a…`, 41 fichiers, **+5 524 / −935**, non fusionnée) contient un travail préparatoire qu'il serait absurde de refaire :

- une **migration SQL PostgreSQL locale** (534 lignes, **non appliquée** à une base distante) : paramètres, profils, traductions, catégories, produits/variantes, médias, clients/adresses, commandes/lignes/événements, historique d'audit, rôles/permissions, factures (concept), **sans aucun module de stock** ;
- un **Worker Cloudflare minimal** (`/api/*` → 503, aucune route métier) et ses configurations locales ;
- des **en-têtes de sécurité** (CSP, HSTS, nosniff, Referrer-Policy, Permissions-Policy, anti-iframe) pour Vercel, Cloudflare et assets statiques ;
- une **couche catalogue TypeScript locale** (`src/lib/catalog/*`) avec validation et projection publique ;
- **~30 tests Node** (`node --test`) : catalogue, schéma SQL, en-têtes, images, absence de stock, responsive, HTTP Vite ;
- une documentation d'audit/architecture détaillée et une **liste d'exigences déjà arbitrée** : paiement à la livraison (COD) uniquement, pas de stock en V1, transitions de statut strictes, MFA, journal d'audit, sauvegardes testées, budget 0 USD.

**Décision de méthode :** ce plan **réutilise ces acquis conceptuels** (modèle de données, transitions, rôles, en-têtes) mais **ne dépend pas de la PR #3**. Aucune fusion, aucune modification, aucun push vers cette branche. Elle reste intacte et pourra être reprise plus tard par décision distincte.

⚠️ **Constat de risque vérifié :** le projet Vercel `la-dolce-maison-argon` est connecté au dépôt (commentaires automatiques sur la PR #3, déploiements de *preview*). La promotion automatique vers la production **n'est pas vérifiée**. Toute fusion vers `main` peut donc déclencher une mise en production — d'où l'interdiction de fusionner. De même, le simple **push de cette branche** peut créer une preview Vercel distante : à confirmer avec le propriétaire avant tout push.

### 2.7 Ce qui n'existe pas et ne doit pas être présenté comme existant

Gestion de stock (exclue par décision propriétaire), paiement en ligne, comptes clients, commandes réelles, livraison calculée, factures, administration, contenus dynamiques, thème sombre, gestion de marques, promotions réelles, sauvegardes, journal d'audit, API, base de données, tests automatisés, CI.

---

## 3. Périmètre du back-office demandé, confronté au réel

| Exigence du propriétaire | Existe aujourd'hui ? | Ce que le back-office devra créer |
|---|---|---|
| Produits, prix, devises, catégories, **marques**, collections | Produits/catégories/collections **codés en dur** ; marques **inexistantes** | CRUD complet en base, entité marque nouvelle (une seule marque réelle : « La Dolce Maison » par défaut), prix en unités mineures + devise, collections éditables |
| Promotions et réductions | Seulement un prix barré statique | Règles de promotion datées (pourcentage/montant), portée produit/catégorie/collection, calcul d'affichage côté serveur |
| Informations commerciales et livraison | Textes figés (« gratuit > 150 $ ») | Fiche boutique (nom, adresse, téléphone, horaires, e-mail), zones et tarifs de livraison, seuil de gratuité configurable |
| Commandes clients, coordonnées, statuts, suivi, recherche, historique, annulations | **Rien** (faux succès) | Enregistrement réel côté serveur, **création manuelle par l'administrateur** (téléphone/WhatsApp), statuts et transitions strictes, historique append-only, recherche, annulation motivée |
| Logo, couleurs, typographies, thèmes clair/sombre | Couleurs en dur (10 valeurs), pas de thème sombre | Jetons de thème éditables, logo, polices limitées, thème sombre **nouveau** (par défaut : identique à l'actuel) |
| Bannières, images, textes, sections d'accueil | Tout en dur | Gestionnaire de sections (activer/désactiver/réordonner), médias, textes bilingues |
| Menus, pied de page, contenu AR/EN | Menus générés depuis `T`, ~54 textes en dur | Menus et pied de page éditables ; contenus bilingues avec **repli visible**, sans perdre les 63 clés ni les ~54 textes existants |
| Authentification administrateur sécurisée | Aucune | Compte propriétaire unique créé hors bande, mot de passe fort (scrypt natif), **2FA TOTP**, sessions opaques hachées, verrouillage |
| Autorisations côté serveur | Aucune | Contrôle d'accès sur **chaque** requête, rôles/permissions, refus par défaut |
| Base de données persistante | Aucune | Base locale durable, migrations versionnées, sauvegardes |
| Sauvegarde et historique des modifications | Aucun | Exports + restauration testée, journal d'audit append-only (avant/après) |
| Protection contre les accès non autorisés | Aucune | En-têtes, CSRF/Origine, limitation de tentatives, cookies sûrs, validation stricte, pas de secret côté client |

---

## 4. Principes d'architecture proposés

### 4.1 Vue d'ensemble cible (locale d'abord)

```text
Navigateur
 ├─ Boutique React (design actuel préservé, données lues via une couche de dépôt)
 └─ Back-office React sous /admin (SPA protégée)
        │  HTTPS même origine, cookies HttpOnly + en-tête anti-CSRF
        ▼
Serveur Node (processus local unique en Phase 1, API REST JSON /api/…)
 ├─ Contrôle : sessions, permissions, validation, limitation de débit
 ├─ Métier : catalogue, commandes, contenus, thème, livraison, promotions
 └─ Base de données persistante (fichier local, migré vers PostgreSQL plus tard si autorisé)
        └─ Médias et sauvegardes : hors Git, dossier ignoré, hachés
```

**Points structurants :**

1. **Tout est contrôlé côté serveur.** Le panneau n'est qu'une interface : même un appel direct à l'API sans permission échoue. Aucun contrôle côté navigateur n'est présenté comme une sécurité.
2. **Aucun secret dans le client.** Pas de `VITE_*` sensible, pas de jeton en `localStorage`, pas de clé de base.
3. **Migration progressive, jamais destructive.** La boutique continue d'afficher le catalogue historique tant que la base n'est pas validée. Une couche de dépôt choisit la source (`base` ou `statique`) par configuration ; en cas d'erreur, **repli sur le statique** — le site ne peut pas « blanchir ».
4. **Aucune fonctionnalité existante retirée.** Les 63 clés de traduction, les 8 produits, 5 catégories, 4 collections, le quiz, le panier, les favoris, le RTL, les animations restent. Les modifications se font par extraction/adaptation, avec tests de non-régression.
5. **Politique sans stock respectée.** Aucune quantité, réservation ou décrément. L'approvisionnement reste manuel. Un produit publié reste visible.
6. **Zéro dépense.** Uniquement des briques gratuites : Node 22 intégré, base locale, bibliothèques déjà présentes (`react-router-dom` sera enfin utilisé), polices actuelles. Toute dépendance supplémentaire sera signalée et justifiée (gratuite, sans service).

### 4.2 Persistance : décision à valider (point le plus structurant)

| Option | Avantages | Inconvénients | Coût |
|---|---|---|---|
| **A. PostgreSQL local via PGlite** (WASM, déjà utilisé dans les tests de la PR #3) | **Même dialecte que la cible PostgreSQL/Supabase** ; la migration SQL préparée pourrait être reprise plus tard avec revue ; transactions/contraintes réelles | Dépendance supplémentaire (~gros paquet WASM) ; connexion unique ; démarrage plus lent ; installation à valider dans cet environnement | 0 USD |
| **B. SQLite via `node:sqlite`** (intégré à Node 22) | **Zéro dépendance** ; vérifié fonctionnel ici ; très fiable, fichier unique, transactions, sauvegarde par copie | API marquée expérimentale ; dialecte différent → écriture ultérieure d'un second jeu de migrations PostgreSQL | 0 USD |
| **C. Fichiers JSON + journal append-only** | Ultra simple, lisible, aucun binaire | Concurrence et intégrité à gérer manuellement ; pas de requêtes/index ; risque de corruption si l'écriture atomique est mal implémentée | 0 USD |

**Recommandation :** une **pré-étude technique courte (½ séance) en début de Phase 1** pour vérifier PGlite (persistance disque, démarrage, transactions, comportement dans cet environnement). Si elle passe → **option A** (continuité PostgreSQL, un seul jeu de migrations). Sinon → **option B** (zéro dépendance, robuste). Le code métier est isolé de la base par des dépôts, pour que ce choix reste réversible.

### 4.3 Modèle de données proposé (esquisse, à affiner en Phase 1)

Notation : `id` = identifiant opaque, horodatages UTC, montants en **unités mineures entières** avec code devise et échelle (jamais de flottant).

| Domaine | Tables principales |
|---|---|
| Socle | `schema_migrations`, `settings` (une ligne, versionnée), `audit_events` (append-only) |
| Accès | `admin_users`, `sessions` (jeton haché), `roles`, `permissions`, `role_permissions`, `admin_user_roles`, `login_attempts`/`rate_limit_buckets`, `totp_secrets` (chiffrés/hachés selon besoin) |
| Catalogue | `categories` + traductions, `brands` + traductions (nouveau), `collections` + traductions, `products` + traductions, `product_variants` (libellé, prix mineur, devise, échelle, actif), `product_categories`, `product_collections`, `media`, `product_media` |
| Promotions | `promotions` (type, portée, valeur, début/fin, actif, libellé bilingue) |
| Livraison | `shipping_zones` + traductions, `shipping_rates` (montant, devise, seuil de gratuité) |
| Ventes | `customers`, `customer_addresses`, `orders` (numéro, instantanés client/adresse, totaux, devise, statuts), `order_items` (instantanés prix/nom), `order_events` (append-only), `idempotency_keys` |
| Contenus | `content_keys` (identifiant stable, type, longueur max), `content_translations` (EN/AR, une ligne par langue), `content_revisions` (avant/après, auteur) |
| Apparence | dans `settings` : logo, jetons de couleur validés (hex uniquement), paire de polices autorisée, thème par défaut ; `home_sections` (clé, activé, ordre) ; `menu_items` + traductions |
| Exploitation | `backup_manifests` (fichier, date, taille, empreinte SHA-256), sauvegardes en fichiers hors Git |

Contraintes systématiques : clés étrangères, unicité (slug, numéro de commande), `version` pour l'édition concurrente, `created_at/updated_at/created_by`, **archivage au lieu de suppression** pour tout ce qui est référencé par une commande, et **aucune suppression physique de commande ou d'événement**.

### 4.4 Authentification et autorisations

- **Compte propriétaire unique**, créé par commande locale (hors interface publique), jamais par inscription publique.
- **Mot de passe** : scrypt natif (`node:crypto`, N=2¹⁵), sel aléatoire, comparaison à temps constant. Refus des mots de passe faibles et des mots de passe compromis connus (liste locale courte).
- **2FA TOTP** (RFC 6238, implémentable avec `node:crypto`, sans dépendance) : enrôlement par QR/secret, vérification, prévention du rejeu (étape déjà consommée), codes de secours hachés.
- **Sessions** : jeton aléatoire 256 bits, stocké **haché** en base, transmis par cookie `HttpOnly`, `SameSite=Strict`, `Secure` hors localhost, expiration absolue + inactivité, révocation immédiate possible ; jetons jamais journalisés.
- **Autorisations** : matrice de permissions (`orders.read`, `orders.status`, `catalog.write`, `content.write`, `theme.write`, `settings.write`, `admins.manage`, `backup.run`, `audit.read`…) vérifiée **à chaque requête** côté serveur ; refus par défaut ; rôle `owner` complet, rôles restreints optionnels (utile si un employé aide plus tard).
- **Protections** : contrôle d'`Origin`/`Referer`, en-tête anti-CSRF, `Content-Type: application/json` obligatoire en écriture, limitation de débit par IP+compte, verrouillage progressif, journalisation des échecs, en-têtes CSP/HSTS/nosniff/`frame-ancestors 'none'`, `Cache-Control: no-store` sur tout ce qui est authentifié.
- **Journal d'audit** : qui, quoi, quand, entité, valeurs avant/après, identifiant de requête ; table en écriture seule (UPDATE/DELETE interdits par déclencheur et privilèges).

### 4.5 API proposée (contrat cible, rien n'est encore créé)

| Groupe | Routes (indicatives) | Accès |
|---|---|---|
| Session | `POST /api/auth/login`, `/logout` ; `GET /api/auth/session` ; `POST /api/auth/totp/verify` ; `POST /api/auth/password` | Public limité / authentifié |
| Catalogue | `GET/POST/PATCH/DELETE /api/admin/products`, `/categories`, `/brands`, `/collections`, `/variants` | permission catalogue |
| Médias | `POST /api/admin/media`, `DELETE /api/admin/media/:id` | permission médias |
| Promotions | `/api/admin/promotions` | permission marketing |
| Livraison | `/api/admin/shipping/zones`, `/rates` | permission réglages |
| Commandes | `GET /api/admin/orders`, `GET /api/admin/orders/:id`, `POST /api/admin/orders` (saisie manuelle), `POST /:id/status`, `POST /:id/cancel` | permission commandes |
| Clients | `GET /api/admin/customers`, `GET /:id` | permission clients |
| Contenus | `/api/admin/content`, `/api/admin/content/:key`, `POST /publish`, `/revisions` | permission contenus |
| Apparence | `GET/PATCH /api/admin/theme`, `/home-sections`, `/menus` | permission apparence |
| Réglages | `GET/PATCH /api/admin/settings`, `/business` | permission réglages |
| Sécurité | `/api/admin/admins`, `/roles`, `GET /api/admin/audit` | owner |
| Sauvegarde | `POST /api/admin/backups`, `GET /backups` (téléchargement protégé) ; restauration **hors HTTP**, par commande locale uniquement | owner |
| Public (plus tard) | `GET /api/catalog` en lecture seule pour alimenter la boutique | public, cache contrôlé |

Règles communes : erreurs JSON uniformes (`400/401/403/404/409/422/429/503`), validation stricte de toutes les entrées, pagination bornée, aucune donnée personnelle dans les journaux, `no-store` sur l'authentifié.

### 4.6 Interface du panneau (structure proposée)

| Section | Contenu |
|---|---|
| **Tableau de bord** | Compteurs simples (produits publiés, commandes par statut), dernières activités issues du journal d'audit. **Pas de graphiques financiers** (hors périmètre validé) |
| **Catalogue** | Produits (fiche bilingue, variantes 50/100 ml et prix, images, catégories, collections, marque, statut brouillon/publié/archivé), Catégories, Marques, Collections, Médias |
| **Ventes** | Commandes (liste, recherche par numéro/téléphone/nom/date, détail, changement de statut, annulation motivée, création manuelle), Clients (fiche, historique) |
| **Marketing** | Promotions (règles datées, aperçu du prix affiché) |
| **Apparence** | Thème (logo, 10 jetons de couleur, paire de polices, thème clair/sombre par défaut), Page d'accueil (sections activables/réordonnables : héros, marquee, collections, boutique, atelier, maison, quiz, témoignages, visite, newsletter), Menus et pied de page |
| **Contenus** | Éditeur bilingue par clé (EN/AR), aperçu, brouillon/publié, historique des révisions |
| **Logistique** | Zones, tarifs, seuil de livraison offerte, informations commerciales (adresse, horaires, téléphone, e-mail) |
| **Sécurité** | Compte administrateur, 2FA, sessions actives, rôles, journal d'audit, sauvegardes |

Design du panneau : professionnel et dense (barre latérale, tableaux, formulaires), dans la palette de la maison (or `#C6A15B`, noir `#1C1611`, crème `#FBF7F0`), **indépendant du thème public**, entièrement bilingue FR/AR ou EN/AR (à préciser) et responsive.

### 4.7 Intégration avec la boutique existante (sans régression)

- Ajout d'une **couche de dépôt** : `loadCatalog()`, `loadContent()`, `loadTheme()` avec deux sources — `api` et `static` (le `data.ts` actuel, inchangé au départ). Configuration par défaut : `static` jusqu'à validation.
- Quand la source `api` est active et répond, les produits/collections/textes/thème viennent de la base ; sinon repli automatique sur le statique, avec un indicateur discret dans le panneau.
- **Thème par défaut = valeurs actuelles** : les 10 couleurs deviennent des jetons CSS (`--ldm-gold`, `--ldm-ink`, `--ldm-cream`…) dont les valeurs initiales sont **exactement** celles d'aujourd'hui. Tant que rien n'est modifié, le rendu est identique au pixel près.
- **Thème sombre** : nouveau, opt-in, avec jetons dédiés ; absent par défaut.
- Le panier, les favoris, le quiz et le checkout restent en l'état (checkout toujours non fonctionnel) tant que la Phase commandes n'est pas validée.

### 4.8 Commandes : règles proposées (héritées des décisions déjà documentées)

- **Paiement à la livraison uniquement.** Aucun paiement en ligne, aucun prestataire.
- **Création** : soit par l'administrateur (commande reçue par téléphone), soit plus tard par un formulaire public — **les deux restent désactivés** tant que la validation commerciale n'est pas donnée. Un interrupteur serveur `orders_enabled=false` (échec fermé) bloque toute création.
- **Transitions strictes** : `pending → confirmed | cancelled` ; `confirmed → preparing | cancelled` ; `preparing → shipped | cancelled` ; `shipped → delivered` ; `delivered` et `cancelled` terminaux.
- **Paiement suivi séparément de la livraison** (`unpaid/paid`), marquage manuel par l'administrateur après constatation, correction motivée et auditée, jamais automatique à la livraison.
- **Annulation** : motif obligatoire, impossible depuis `shipped`/`delivered`, impossible sur une commande payée sans procédure distincte ; historique conservé.
- **Numéro de commande** lisible et unique (ex. `LDM-2026-000123`), jamais utilisé comme secret.
- **Aucune facture PDF** à ce stade (mentions légales et règles fiscales non fournies).
- **Aucun stock**, conformément à la politique actuelle.

### 4.9 Sauvegarde et historique

- **Base** : export SQL/chiffré + copie du fichier ; **médias** : inventaire + empreintes ; **manifeste** horodaté avec SHA-256 de chaque fichier.
- **Emplacement** : dossier hors Git (ignoré), ou téléchargement par le propriétaire ; **jamais** dans le dépôt, jamais en clair dans une preview.
- **Restauration** : uniquement par commande locale, vers une cible temporaire, avec vérification d'intégrité (comptages, commandes, audits) ; jamais de restauration destructive automatique.
- **Test de restauration obligatoire** en Phase 7 et documenté (durée, date, perte observée).
- **Historique** : journal d'audit global + révisions de contenus + événements de commande, tous append-only.

### 4.10 Conformité avec les décisions déjà prises par le propriétaire

| Décision existante | Statut dans ce plan |
|---|---|
| V1 **sans stock** | Respectée : aucun module, aucune colonne de quantité, aucun contrôle de disponibilité |
| Pas de paiement en ligne | Respectée : COD uniquement, aucun prestataire |
| Pas de facture commerciale | Respectée : exclue |
| Pas de remboursements/retours partiels | Respectée : exclus |
| Pas de graphiques/analytique financière | Respectée : compteurs simples uniquement |
| Pas de compte client | Respectée : fiche client administrative seulement |
| Pas de dépense / abonnement | Respectée : uniquement des composants gratuits et locaux |
| Pas de migration distante | Respectée : base **locale** ; les migrations distantes resteront un acte séparé, explicitement autorisé |
| Pas de fusion PR #3 / déploiement | Respectée : PR #3 intacte, aucun push, aucun déploiement |

---

## 5. Plan de développement par étapes

Chaque phase se termine par une **porte de validation** : sans accord, on ne passe pas à la suivante. Les estimations sont en séances de travail (½ journée), pas en dates.

### Phase 0 — Audit et plan *(cette étape)*
**Livrable :** ce document. **Porte :** validation du propriétaire.

### Phase 1 — Fondations locales, base et socle serveur *(terminée le 12/12/2026 — voir [rapport](BACKOFFICE-02-PHASE-1-RAPPORT.md))*

*Résumé de livraison : socle serveur local (santé, configuration à échec fermé, validation, audit, sauvegarde vérifiée), 2 migrations SQL locales, 51 tests au vert, lint à 0 erreur, boutique inchangée. Décision de base : SQLite derrière une interface remplaçable.*
- Pré-étude et choix de la base (PGlite vs `node:sqlite`) avec preuve mesurée.
- `.gitignore` complet (`.env*`, `data/`, `*.sqlite`, `dist/`, `node_modules/`, sauvegardes).
- Serveur Node local (`server/`) : HTTP natif ou micro-routeur, `/api/health`, gestion d'erreurs JSON, validation d'entrées, journal de requêtes expurgé.
- Migrations v1 (socle, accès, catalogue, contenus, réglages) + exécuteur de migrations + jeu de **démonstration** clairement étiqueté (produits/clients fictifs uniquement).
- Adaptateur de configuration (`.env.local` non versionné, valeurs par défaut sûres) et échec fermé si config manquante ou invalide.
- Scripts npm : `dev:all` (serveur + Vite), `db:migrate`, `db:seed`, `test`.
- Correction des 4 erreurs de lint (sans changement de comportement).
- Neutralisation des **faux succès** (checkout, newsletter, réservation) → message honnête « service non actif » *si le propriétaire l'autorise (décision D4)*.
- **Tests :** migration sur base neuve et sur base existante, contraintes, démarrage, health, config invalide.
- **Critères d'acceptation :** `npm run build`, lint à 0 erreur, tests au vert, boutique identique visuellement, aucun secret versionné.

### Phase 2 — Authentification, rôles, journal d'audit *(estimation : 3–5 séances)*
- Commandes locales `admin:create`, `admin:reset` (hors bande) ; mot de passe scrypt ; création atomique.
- Connexion, déconnexion, session, 2FA TOTP, codes de secours, changement de mot de passe, révocation de sessions.
- Middleware d'autorisation (permissions par route), refus par défaut, contrôle d'`Origin` et en-tête anti-CSRF, limitation de tentative et verrouillage.
- Journal d'audit append-only + page de consultation.
- Interface `/admin` : connexion, 2FA, mise en page (barre latérale, responsive, AR/FR), tableau de bord vide.
- **Tests de sécurité :** accès sans session, session expirée/révoquée, mot de passe faux, TOTP rejoué, permission manquante, CSRF, verrouillage, absence de jeton dans les réponses/journaux, accès direct à chaque route par rôle.
- **Porte :** revue de sécurité avant d'exposer la moindre écriture.

### Phase 3 — Administration du catalogue *(estimation : 5–7 séances)*
- CRUD produits (bilingue), variantes/prix par devise, catégories, **marques**, collections, statut brouillon/publié/archivé, archivage non destructif.
- Médias : envoi validé (type réel, taille, dimensions, hachage, nom aléatoire), image principale, ordre, alt bilingue ; SVG refusé.
- Promotions : règles datées, calcul serveur du prix affiché, aperçu, aucune combinaison non prévue.
- API publique de lecture `/api/catalog` + couche de dépôt côté boutique avec **repli statique**.
- Interface catalogue : tableaux, recherche, filtres, formulaires bilingues, aperçu produit.
- **Non-régression :** les 8 produits, 5 catégories, 4 collections, filtres, recherche AR, aperçu rapide, panier, favoris et quiz fonctionnent à l'identique (source statique puis source base).
- **Porte :** comparaison visuelle avant/après (EN/AR, 320/768/1440 px) et validation du propriétaire.

### Phase 4 — Commandes et clients *(estimation : 5–7 séances)*
- Modèle commandes/clients/événements, numérotation, instantanés de prix, calcul serveur des totaux.
- Saisie manuelle par l'administrateur, derrière `orders_enabled=false`.
- Liste/recherche/filtres/pagination, détail, transitions autorisées, annulation motivée, paiement marqué séparément, historique visible.
- Fiche client et historique d'achats ; suppression = anonymisation contrôlée plus tard (décision).
- Export CSV/JSON des commandes (administrateur uniquement).
- **Tests :** totaux recalculés, transition interdite refusée, double transition, annulation, concurrence sur le numéro, permissions, absence de PII dans les journaux.
- **Porte :** aucune création publique ; recette avec données fictives uniquement.

### Phase 5 — Apparence, contenus bilingues, menus *(estimation : 5–7 séances)*
- Jetons de thème (10 couleurs actuelles par défaut), logo, paire de polices, thème clair/sombre (nouveau, opt-in).
- Sections d'accueil activables/réordonnables (héros, marquee, collections, boutique, atelier, maison, quiz, témoignages, visite, newsletter, pied de page).
- Gestionnaire de contenus : toutes les clés existantes (63) **plus** les ~54 textes en dur recensés, édition EN/AR, brouillon/publié, révisions, repli visible si traduction manquante.
- Menus et pied de page éditables (libellés bilingues, liens internes contrôlés).
- Aperçu avant publication ; publication atomique et auditée.
- **Tests :** aucune régression de rendu, aucun texte perdu, XSS impossible (texte brut échappé, couleurs validées par motif), RTL correct.
- **Porte :** validation du propriétaire sur un échantillon EN/AR.

### Phase 6 — Informations commerciales et livraison *(estimation : 2–4 séances)*
- Fiche boutique (adresse, horaires, téléphone, e-mail) — **valeurs vides** tant que non fournies.
- Zones et tarifs, seuil de livraison offerte, affichage conditionnel dans le panier ; messages d'indisponibilité si non configuré (jamais « gratuit » par défaut).
- Bandeau d'annonce éditable.
- **Tests :** tarif non configuré ≠ gratuit, affichage correct par zone, cohérence devise.
- **Porte :** validation des données commerciales par le propriétaire.

### Phase 7 — Sauvegardes, recette finale, documentation *(estimation : 3–5 séances)*
- Sauvegarde complète (base + médias + manifeste), planification locale, rétention.
- **Exercice de restauration réel** sur cible temporaire, documenté.
- Recette transversale : matrice de permissions, parcours complets, accessibilité, responsive, EN/AR, performances.
- Documentation d'exploitation (installation, comptes, sauvegarde, restauration, incidents).
- **Porte finale :** revue, puis décision distincte sur la mise en production et le passage éventuel à PostgreSQL hébergé — **hors de cette mission**.

### Récapitulatif

| Phase | Objet | Estimation | Livrable visible |
|---|---|---|---|
| 0 | Audit + plan | — | Ce document |
| 1 | Fondations + base | 3–5 séances | API santé, migrations, tests |
| 2 | Authentification + sécurité | 3–5 séances | `/admin` connexion + 2FA |
| 3 | Catalogue | 5–7 séances | Panneau produits complet |
| 4 | Commandes + clients | 5–7 séances | Gestion des commandes |
| 5 | Apparence + contenus | 5–7 séances | Édition du site sans code |
| 6 | Commercial + livraison | 2–4 séances | Réglages boutique |
| 7 | Sauvegardes + recette | 3–5 séances | Procédures + tests |

**Volume estimé à terme :** ~70–90 fichiers ajoutés, ~8 000–11 000 lignes (serveur, panneau, schéma, tests, documentation).

---

## 6. Tests et garanties prévus

| Niveau | Contenu | Outil |
|---|---|---|
| Unitaire | Validation d'entrées, calcul des prix, promotions, transitions de statut, mots de passe, TOTP, jetons | `node --test` (intégré) |
| Base | Migrations neuves et incrémentales, contraintes, unicité, transactions, concurrence | Base locale |
| API | Chaque route : succès, erreurs, permissions, pagination, `no-store` | `fetch` + serveur de test |
| Sécurité | Matrice de rôles × routes, CSRF, sessions expirées/révoquées, verrouillage, fuites de journaux | Automatisé |
| Non-régression boutique | Build, présence des sections, textes EN/AR, images, absence d'erreurs de démarrage | Tests structurels + HTTP |
| Manuel | Parcours EN/AR, RTL, 320/768/1440 px, claviers, lecteurs d'écran (bonne foi) | Recette assistée, limites déclarées |

**Limites honnêtes :** les tests automatisés ne remplacent pas une navigation réelle ; les interactions complexes (animations, scroll horizontal) seront vérifiées manuellement et partiellement, avec les limites documentées. Aucun test ne prouvera la sécurité d'un hébergement futur tant qu'il n'est pas autorisé et vérifié.

---

## 7. Risques et parades

| Risque | Gravité | Parade |
|---|---|---|
| Fusion ou push déclenchant une mise en production Vercel | **Élevée** | Aucune fusion ; aucun push sans accord ; vérifier les réglages du projet avant toute action distante |
| Scripts d'outillage (rrweb, télémétrie, éditeur DOM) présents dans `index.html` sur une page de données clients | **Élevée** | Retrait du build de production en Phase 1, avec accord du propriétaire (décision D5) ; les previews Arena peuvent les nécessiter |
| Faux succès (checkout/newsletter/réservation) donnant une fausse confiance | **Élevée** | Neutralisation en Phase 1 (D4), messages honnêtes |
| Confusion entre démonstration et vraie vente | Élevée | Bandeau « DONNÉES DE DÉMONSTRATION » dans le panneau, `orders_enabled=false`, jeux de données étiquetés |
| Perte de données locales (disque éphémère) | Moyenne | Sauvegardes exportables hors workspace, manifeste, restauration testée, documentée |
| Dérive de design lors du remplacement des données statiques | Moyenne | Jetons CSS aux valeurs actuelles, comparaison visuelle par phase, repli statique |
| Migration ultérieure SQLite/PGlite → PostgreSQL hébergé | Moyenne | Choix PGlite privilégié, dialecte PostgreSQL ; sinon seconde migration écrite et testée lors de l'autorisation |
| Dépendance WASM expérimentale | Moyenne | Pré-étude mesurée en Phase 1 avec solution de repli |
| Attaques (force brute, XSS, CSRF, injections) | Moyenne | Défenses décrites §4.4, tests dédiés, refus par défaut |
| Contenus/images non validés (droits, exactitude) | Moyenne | Le panneau ne publie rien par défaut ; le propriétaire valide chaque fiche |
| Données personnelles réelles avant validation | Élevée | Interdit jusqu'à décision : uniquement des données fictives en Phases 1–6 |

---

## 8. Décisions requises avant de commencer

| # | Question | Proposition par défaut |
|---|---|---|
| D1 | Moteur de base locale | **Tranché en Phase 1 : `node:sqlite`** après comparaison mesurée (voir rapport Phase 1, §1). PGlite écarté : +27 Mo et ~2,6 s de démarrage. |
| D2 | Devise affichée | **Conserver le `$` actuel** tant que les prix ne sont pas validés ; la devise devient un réglage modifiable (LYD proposé) ; **aucune conversion** |
| D3 | 2FA | **Obligatoire dès la Phase 2** (TOTP local, gratuit) |
| D4 | Faux succès | **Neutraliser** en Phase 1 (message « service non actif ») |
| D5 | Scripts d'outillage dans `index.html` | **Retirer du build de production** ; les conserver uniquement si l'environnement de preview l'exige (à confirmer) |
| D6 | Compte administrateur | **Un seul compte propriétaire**, créé localement par commande, mot de passe choisi par le propriétaire, jamais communiqué dans le chat ni commité |
| D7 | Données de démonstration | **Oui**, clonées depuis le catalogue actuel, étiquetées, remplaçables produit par produit |
| D8 | Création de commandes (même manuelle) | **Désactivée par défaut** (`orders_enabled=false`) jusqu'à validation commerciale |
| D9 | Langue de l'interface d'administration | **Français + arabe** (le propriétaire travaille en français, la boutique en AR/EN) — ou EN/AR, au choix |
| D10 | Polices supplémentaires | **Aucune** au départ : les polices actuelles restent ; l'ajout exigera un fichier local et une décision |
| D11 | Sauvegardes | Exports téléchargeables par le propriétaire + copie locale hors Git ; rétention à définir |
| D12 | Pusher cette branche | **Non par défaut** (risque de preview Vercel) ; le travail reste local jusqu'à accord |

---

## 9. Ce qui ne sera pas fait sans autorisation explicite

1. Aucune fusion, aucun déploiement en production, aucune modification des réglages Vercel/Cloudflare.
2. Aucune création de service distant, aucun compte, aucun abonnement, aucune dépense.
3. Aucune migration SQL distante, aucune connexion à une base distante.
4. Aucun paiement, aucune commande réelle, aucune donnée client réelle.
5. Aucun module de stock, aucune quantité, aucune réservation.
6. Aucune facture, aucun remboursement, aucun retour partiel.
7. Aucune modification de la PR #3 (ni fusion, ni fermeture, ni rebase).
8. Aucune suppression de fonctionnalité existante de la boutique.
9. Aucun secret dans le dépôt, dans les journaux ou dans le chat.

---

## 10. Annexes

### A. Inventaire des fichiers actuels

| Fichier | Rôle | État |
|---|---|---|
| `index.html` | Page unique, métadonnées, scripts d'outillage | 30 Ko, ~690 lignes de scripts à traiter |
| `src/App.tsx` | Toute la boutique | 447 lignes, 10 couleurs en dur, ~54 textes bilingues inline |
| `src/lib/data.ts` | Catalogue et traductions | 8 produits, 5 catégories, 4 collections, 3 témoignages, 63 clés |
| `src/index.css` | Styles, polices, animations | Polices distantes, jetons absents |
| `src/main.tsx` | Montage React | 10 lignes |
| `src/App.css`, `src/assets/react.svg`, `public/vite.svg` | Résidus du modèle | Morts |
| `public/images/*` | 10 images | 596 Ko, largeurs 366–1024 px |
| `vite.config.ts` | Build, plugin source-tags, `define` des `VITE_*` | 2 erreurs de lint ; expose tout `VITE_*` au client |
| `vercel.json` | Installation | Minimal |
| `README.md` | Modèle Vite | À réécrire |

### B. Correspondance design actuel → jetons de thème

| Jeton proposé | Valeur actuelle | Usage |
|---|---|---|
| `--ldm-gold` | `#C6A15B` | Accents, boutons, marquee |
| `--ldm-gold-deep` | `#B9975B` | Liens, étiquettes |
| `--ldm-gold-pale` | `#E9D9B8` | Textes dorés sur fond sombre |
| `--ldm-ink` | `#1C1611` | Texte principal, fonds foncés |
| `--ldm-cream` | `#FBF7F0` | Fond clair |
| `--ldm-cream-deep` | `#EFE6D6` | Dégradés |
| `--ldm-burgundy` | `#2A0E14` | Héros |
| `--ldm-ink-soft` | `#17110C` | Sections sombres |
| `--ldm-danger` | `#C0392B` | Favoris/erreurs |
| `--ldm-sale` | `#9A5B43` | Badges de réduction |

### C. État de la PR #3 (lecture seule)

- **Numéro :** 3 — **brouillon**, base `main`, tête `arena/cb0c780a…`, 41 fichiers, +5 524/−935.
- **Contenu utile :** schéma SQL PostgreSQL (sans stock), couche catalogue, en-têtes de sécurité, ~30 tests, documentation d'architecture.
- **Non vérifié :** absence de promotion automatique en production ; état réel du projet Vercel ; application ou non du schéma à une base distante.
- **Décision :** laissée intacte ; réutilisation **conceptuelle** uniquement ; aucune fusion.

---

## 11. Synthèse

La boutique actuelle est une **vitrine statique** réussie visuellement mais totalement dépourvue de socle : aucune base, aucune API, aucune authentification, aucun test, et trois faux succès qui laissent croire à des fonctionnalités inexistantes. Le back-office demandé est donc un **chantier de fondation**, pas une simple page d'administration.

Le plan proposé construit ce socle **localement, gratuitement, sans aucun déploiement ni migration distante**, en 7 phases courtes à portes de validation, en préservant strictement le design, les contenus bilingues, les 8 produits et la politique sans stock déjà arrêtée par le propriétaire.

**Prochaine action attendue : validation de ce plan et des décisions D1–D12 (au minimum D1, D2, D3, D7). Aucun fichier de code ne sera modifié avant cet accord.**
