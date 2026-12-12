# Transfert de la Phase 2 vers `arena/cb0c780a-la-dolce-maison-argon`

**Statut : diagnostic et plan. Aucune opération effectuée sur votre dépôt, aucun commit, aucun envoi.**
Document du 12 décembre 2026.

---

## 1. Réponse directe à votre question

> « `npm run` ne montre ni `admin:create` ni `admin:enroll-totp`. »

**C'est normal, et sans rapport avec une erreur de votre part : les commandes n'existent sur aucune branche distante.**

| Question | Réponse vérifiée |
|---|---|
| Branche contenant la Phase 2 | `arena/7530e878-la-dolce-maison-argon` — **locale uniquement, sur mon environnement** |
| Commit | **aucun** : mes 16 entrées sont encore à l'état de fichiers non suivis ou modifiés |
| Présente sur GitHub ? | **Non.** `git ls-remote` ne liste que `main`, `arena/69cfd536…` et `arena/cb0c780a…` |
| Sur votre branche `cb0c780a` ? | **Non.** Elle date du 9 décembre, la Phase 2 a été écrite ensuite |

Autrement dit : votre PC ne pouvait pas les voir. Rien n'a été perdu ni mal synchronisé.

> **Ceci explique aussi pourquoi votre `git status` est propre** : aucun de mes fichiers n'a jamais quitté mon environnement.

---

## 2. Relation entre les deux branches

| | Ma branche | Votre branche |
|---|---|---|
| Nom | `arena/7530e878-…` | `arena/cb0c780a-…` |
| Base | `da55c32` | `da55c32` **+ 6 commits** |
| Tête | `da55c32` (aucun commit) | `1e1c24e` |
| Contenu | Phase 1 + Phase 2, **non commité** | V1 Cloudflare, PR #3 (brouillon) |

**Votre branche contient mes commits de base et 6 commits de plus.** La Phase 2 n'a donc pas à être fusionnée : elle doit être **posée par-dessus** votre tête.

Vos 6 commits :

```
1e1c24e  Thème sombre + alignement RTL des titres
2e4bc0e  En-têtes de sécurité des assets Cloudflare
15592c7  En-têtes de sécurité + audit d'accès
ab9a89b  Configuration de prévisualisation Cloudflare isolée
6a86170  V1 sans stock : catalogue et garde-fous locaux
c5635ea  Audit initial + désactivation des transactions simulées
```

---

## 3. Ce que j'ai réellement mesuré

J'ai rejoué le transfert **deux fois** dans un répertoire temporaire, puis supprimé celui-ci. Rien n'a touché votre dépôt.

### 3.1 Sans conflit : 70 fichiers neufs

Tous les fichiers de la Phase 2 qui **n'existent pas** chez vous s'ajoutent sans discussion :

- `server/` — 37 fichiers (auth, routes, repositories, CLI, migrations 001→004) ;
- `src/admin/` — 4 fichiers (interface bilingue FR/AR) ;
- `tests/` — 14 fichiers (106 tests) ;
- `docs/BACKOFFICE-01…06` — 6 documents ;
- `scripts/` — outillage, `dev-all`, `secret`, plugin.

### 3.2 Fichiers en conflit : 7, de difficulté très inégale

| Fichier | Difficulté | Décision |
|---|---|---|
| `package.json` | moyenne | **Union** : scripts des deux, `wrangler` conservé, Vite 8 |
| `vite.config.ts` | **élevée** | Le nôtre branche `/api` vers le Worker ; le mien exige un proxy. Résolu et testé |
| `src/main.tsx` | faible | Votre thème conservé + route `/admin` ajoutée |
| `.env.example` | faible | Union des variables (Supabase + serveur local) |
| `.gitignore` | faible | Union (votre `.wrangler/` conservé) |
| `package-lock.json` | **nulle** | **On ne le fusionne pas : on le régénère** par `npm install` |
| `src/App.tsx` | **choix éditorial** | Voir §3.3 |

### 3.3 Découverte importante : votre branche a déjà fait le travail de la vitrine

J'allais fusionner mes 6 modifications d'`App.tsx`. Vérification faite, **votre branche neutralise déjà les trois faux succès**, et autrement :

| Écran | Votre version | Ma version |
|---|---|---|
| Newsletter | « Newsletter subscriptions are currently unavailable. » | toast d'indisponibilité |
| Commande | Bouton `disabled` + « Ordering is currently unavailable » | toast + panier conservé |
| Réservation | « Bookings are currently unavailable. » | toast |

**Ma version n'apporte donc rien côté vitrine.** La fusionner créerait un conflit de 6 blocs pour un résultat identique. **Recommandation : conserver votre `App.tsx` intégralement**, et laisser ma version de côté.

### 3.4 Le point qui aurait cassé le panneau

Votre `vite.config.ts` envoie **tout `/api`** au Worker Cloudflare, qui répond **503** et n'accepte que `localhost`.

Conséquence si on avait simplement copié mes fichiers : `/admin` se serait chargé, puis **chaque appel d'authentification aurait renvoyé 503**. Le panneau aurait paru cassé.

Un second piège, plus subtil : le middleware du Worker s'exécute **avant** le proxy Vite. J'ai dû faire coopérer les deux.

| Route | Votre branche avant | Après fusion |
|---|---|---|
| `/api/auth/*` | 503 (Worker) | **200 → serveur Node** |
| `/api/admin/*` | 503 (Worker) | **401/200 → serveur Node** |
| `/api/orders` | 503 (Worker) | **503 (Worker, inchangé)** |
| `/api/inconnue` | 404 JSON | **404 JSON (inchangé)** |

Vos deux tests de sécurité Cloudflare (`tests/vite-http.test.mjs`) **passent toujours**.

### 3.5 Ce que la fusion préserve de votre travail

J'ai vérifié fichier par fichier, pas seulement le résultat des tests :

| Élément | État |
|---|---|
| `worker/index.ts` | intact |
| `wrangler.jsonc`, `wrangler.preview.jsonc` | intacts |
| `public/_headers` | intact |
| `src/lib/theme.ts` (thème sombre) | intact |
| `src/lib/catalog/*` (catalogue V1) | intact |
| `docs/MISSION-10-SANS-STOCK.md` et vos 10 docs | intacts |
| `src/index.css` (palette sombre) | intact |
| `src/App.tsx` | **votre version** |
| Vos 12 tests | **66/66** |
| `wrangler` en devDependency | conservé |
| `typecheck:worker` | conservé |

### 3.6 Résultats mesurés de la fusion complète

| Contrôle | Résultat |
|---|---|
| Vos tests | **66 / 66** |
| Mes tests | **106 / 106** |
| Lint | 0 erreur |
| Build | vert — 467,76 Ko JS (148,94 Ko gzip) |
| Secrets dans les fichiers transférés | **aucun** |

Composants installés et testés ensemble : React 19, React Router 7.18, Vite 8.4, Wrangler 4.172.

**Un avertissement subsiste :** `@tailwindcss/vite` 4.2.1 déclare un *peer* `vite ^5 || ^6 || ^7`, alors que le panneau exige Vite 8. Le build et les 172 tests passent, mais **c'est un avertissement que je ne peux pas faire disparaître** : Vite 8 est requis par mes dépendances actuelles.

---

## 4. Risques identifiés

| # | Risque | Gravité | Réduction |
|---|---|---|---|
| 1 | Écraser votre travail en résolvant mal un conflit | **élevée** | Commit de sauvegarde avant, branche dédiée, `git diff` relu |
| 2 | Copier `.env` ou `data/` (secrets, base locale) | **élevée** | Vérifié absents des 70 fichiers ; `.gitignore` couvre `.env`, `data/`, `*.db` |
| 3 | `/api` mal routé → panneau en 503 | moyenne | Résolu et testé (§3.4) |
| 4 | Vérification serveur perdue (Vite 8 vs Vite 7) | moyenne | Mesuré : build + 172 tests verts ; à surveiller |
| 5 | `npm install` régénère un `package-lock.json` différent | faible | C'est attendu et souhaitable |
| 6 | Croire que la production servira `/admin` | **élevée** | **Faux** : le Worker refuse `/api/auth`. Le panneau est **local uniquement** |
| 7 | `allowedHosts` élargi à `true` | moyenne | Restreint à `localhost`, `127.0.0.1`, `.e2b.app` |

**Le risque n°6 mérite une phrase claire :** cette fusion rend le panneau utilisable **sur votre PC**, pas en ligne. Vos fichiers Cloudflare et Vercel n'exigent aucune modification, et je n'en propose aucune.

---

## 5. Méthode recommandée

### Option A — Script de transfert sans Git *(recommandée)*

J'ai ajouté `scripts/transfert-phase2.mjs` et son manifeste (`scripts/transfert-phase2.manifeste.json`, 748 Ko). Il restaure les **68 fichiers neufs**, vérifie l'empreinte SHA-256 de chacun, et **refuse d'écraser un fichier existant** sans `--force`.

```powershell
# Sur votre PC, dans C:\projets\La-Dolce-Maison-CLOUDFLARE
git checkout -b phase2-locale        # branche de travail : votre branche reste intacte
npm run transfert:simulation         # liste, ne modifie rien
npm run transfert                    # écrit les 68 fichiers neufs
```

**Pourquoi celle-ci :** elle ne touche ni à votre historique ni à vos 6 commits, ne peut pas écraser de fichier existant, et se vérifie par empreinte. Si quelque chose déplaît : `git checkout . && git clean -fd`.

Restent alors **6 fichiers à fusionner à la main** (§3.2). Je peux vous fournir les versions déjà fusionnées et testées de `package.json`, `vite.config.ts`, `src/main.tsx`, `.env.example` et `.gitignore` : c'est un copier-coller, sans réflexion.

```powershell
npm install           # régénère package-lock.json
npm run db:migrate    # crée data/ et les migrations 001→004
npm run admin:create
npm run admin:enroll-totp
npm run dev:all
```

### Option B — Patch Git

Je produis un fichier `.patch` unique (78 fichiers) que vous appliquez avec `git apply --3way`. Même résultat, mais Git pose des marqueurs de conflit dans les 7 fichiers : il faut les éditer dans un éditeur, ce qui est plus risqué que l'option A pour un résultat identique.

### Option C — Vous pousser un commit fourni

Je crée sur mon côté un commit unique et je vous pousse une branche dédiée (par exemple `phase2-pour-test`), issue de votre `1e1c24e`. Vous la récupérez par `git fetch`. C'est la méthode la plus rapide, mais elle suppose votre accord explicite pour un envoi vers GitHub — or vous m'avez demandé de ne rien pousser avant votre validation.

---

## 6. Ce que chaque option garantit

| Garantie | A | B | C |
|---|---|---|---|
| Aucun commit sur votre branche existante | ✅ | ✅ | ✅ |
| Votre historique intact | ✅ | ✅ | ✅ |
| Risque d'écraser un fichier | **nul** (refus par défaut) | moyen (marqueurs) | nul |
| Secrets/données exclus | ✅ | ✅ | ✅ |
| Vérifiable avant application | ✅ (`--dry-run`) | partiel | après coup |
| Suppose un envoi GitHub | **non** | non | **oui** |

---

## 7. Ce que je n'ai pas fait, conformément à vos consignes

- aucun commit, aucun `git add` conservé ;
- aucun envoi vers GitHub ;
- aucune modification de la PR #3 ;
- aucun déploiement, aucun réglage Vercel ou Cloudflare ;
- aucune donnée ni aucun secret déplacé.

J'ai ajouté deux fichiers à mon dépôt local : `scripts/transfert-phase2.mjs` et son manifeste. Les `npm run transfert` / `transfert:simulation` correspondants sont dans `package.json`.

---

## 8. Ce que j'attends de vous

1. **Quelle option** : A (script), B (patch) ou C (branche poussée) ?
2. Si option A : voulez-vous que je fournisse les **6 fichiers déjà fusionnés et testés** (copier-coller) ?
3. Confirmez-vous que `/admin` doit rester **local uniquement** à ce stade — donc aucune adaptation du Worker Cloudflare ?

Dès votre réponse, j'exécute l'option retenue et je vous fournis la procédure exacte, commande par commande, adaptée à PowerShell.
