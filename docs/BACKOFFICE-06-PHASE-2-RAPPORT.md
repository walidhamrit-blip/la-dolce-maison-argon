# Phase 2 — Rapport : authentification, rôles, journal d'audit

**Statut : terminée, en attente de votre validation.**
Document du 12 décembre 2026. Suite de [BACKOFFICE-05-PHASE-2-PERIMETRE.md](BACKOFFICE-05-PHASE-2-PERIMETRE.md).

Tout a été réalisé **exclusivement en local** : aucune base distante, aucun service payant, aucun déploiement, aucun DNS, aucune modification de la PR #3.

---

## 1. Ce qui fonctionne maintenant

| # | Capacité | État | Preuve |
|---|---|---|---|
| 1 | Ouvrir `/admin` en français ou en arabe (RTL) | ✅ | `src/admin/i18n.ts`, `dir` calculé ; `/admin` répond 200 |
| 2 | Se connecter : mot de passe **puis** code TOTP | ✅ | 13 tests HTTP ; parcours réel validé avec un code calculé |
| 3 | Aucun accès aux données avant le second facteur | ✅ | le mot de passe seul renvoie `totp_required` et toute route admin répond 401 |
| 4 | Verrouillage après 5 échecs pendant 15 min | ✅ | test dédié : la 6ᵉ tentative, et le bon mot de passe, sont refusés en 429 |
| 5 | Codes de secours à usage unique | ✅ | 10 codes, hachés SHA-256, test de non-réutilisation |
| 6 | Voir et révoquer ses sessions | ✅ | révocation vérifiée : la session visée répond 401 ensuite |
| 7 | Journal d'audit en lecture seule | ✅ | actions `admin.created`, `auth.login`, `auth.totp_confirmed`… listées |
| 8 | Rôles appliqués côté serveur | ✅ | un `viewer` reçoit 403 sur la sécurité et l'audit |
| 9 | Scripts rrweb/télémétrie absents du build public | ✅ | **0 occurrence** dans `dist/` (index et bundles) |
| 10 | Trois faux succès neutralisés | ✅ | checkout, newsletter, réservation annoncent leur indisponibilité |

---

## 2. Sécurité — décisions et mesures

### 2.1 Aucune cryptographie artisanale (votre condition)

| Besoin | Solution retenue | Pourquoi |
|---|---|---|
| TOTP (RFC 6238) | **`otpauth@9.6.0`** | MIT, maintenue (novembre 2026), vérifiée contre les vecteurs officiels du RFC |
| QR code | **`qrcode@1.5.4`** | MIT, maintenue, génération **locale** (aucun service externe) |
| Mots de passe | **scrypt natif de Node** | recommandation OWASP, `N=32768 r=8 p=1`, sel aléatoire, comparaison à temps constant |
| Secret TOTP au repos | **AES-256-GCM** (module `crypto`) | chiffrement authentifié, clé dérivée de `APP_SECRET` |
| Jetons de session | 32 octets aléatoires, **seul le SHA-256 est stocké** | une copie de la base ne permet pas de rejouer une session |

`speakeasy` a été **écarté** : dernière publication en juin 2022. Aucune dépendance dont la maintenance est interrompue n'a été retenue.

### 2.2 Ce que le serveur refuse

- Mot de passe incorrect, compte inexistant : **message identique**, délai constant (une empreinte factice est vérifiée quand le compte n'existe pas).
- Session en attente de TOTP : **aucune** route `/api/admin/*` ni `/api/auth/session` ne répond.
- Code TOTP déjà utilisé : refusé (compteur d'étape en base), fenêtre ±1 pas seulement.
- Écriture sans en-tête anti-CSRF : **403**. Requête d'origine étrangère : refusée en amont.
- Anonyme sur une route protégée : **401** (et non 403), pour ne pas confondre absence de session et refus de droit.
- Rôle insuffisant : **403** explicite, sans révéler les permissions du compte.

### 2.3 Paramètres appliqués (décisions A et B)

| Règle | Valeur | Où |
|---|---|---|
| Durée absolue de session | **8 h** | `SESSION_RULES.absoluteMs` |
| Inactivité | **30 min** | `SESSION_RULES.idleMs` |
| Verrouillage compte | **5 échecs → 15 min** | `LOCKOUT` |
| Verrouillage IP | 20 échecs → 15 min | `LOCKOUT.ipMaxFailures` |
| Politique de mot de passe | 12–256 caractères, pas de mot courant, pas de répétition, pas de suite | `checkPasswordPolicy` |

---

## 3. Défauts réels trouvés et corrigés pendant les tests

Les tests ont mis au jour **cinq défauts qui n'auraient pas été visibles à l'œil** en usage normal. Ils sont tous corrigés et protégés par des tests de non-régression (`tests/unit/regressions.test.mjs`).

| # | Défaut | Gravité | Correction |
|---|---|---|---|
| 1 | `verifyPassword` était appelé **sans `await`** : la connexion acceptait donc **n'importe quel mot de passe** | **Critique** | `await` ajouté ; le handler de connexion est devenu `async` |
| 2 | Les **transactions imbriquées** levaient une erreur : la confirmation TOTP échouait **toujours** en 500 | **Critique** | transactions rendues réentrantes dans `server/db.ts` |
| 3 | La connexion par **code de secours** promouvait la session puis **effaçait ses cookies** : impossible de l'utiliser | Important | suppression de l'effacement indu ; test HTTP de bout en bout |
| 4 | `admin:enroll-totp` lancé hors terminal **écrasait le secret TOTP** avant d'échouer, verrouillant le compte | Important | garde-fou « terminal non interactif » + refus d'écraser un enrôlement déjà confirmé |
| 5 | Les **détails d'erreur** (`retryAfterSeconds`) étaient perdus ; un POST **sans corps** était refusé en 415 | Modéré | détails transmis + en-tête `Retry-After` ; corps vide toléré |

Deux défauts de sécurité plus discrets ont aussi été corrigés : le délai constant sur compte inconnu vérifie désormais réellement une empreinte, et les quatre commandes CLI retournent un **code de sortie non nul** lorsqu'elles n'ont rien fait.

**Ce que cela signifie pour vous :** ces défauts étaient présents dans le code que je venais d'écrire. Ils ont été trouvés parce que j'ai écrit des tests qui essaient de **casser** le système, pas seulement de le faire fonctionner. C'est le seul moyen fiable de vérifier une authentification.

---

## 4. Vérification effectuée

| Contrôle | Résultat |
|---|---|
| Tests automatisés | **106 / 106** (unitaires + API HTTP) |
| Types serveur (`tsc`) | 0 erreur |
| Lint | 0 erreur |
| Build de production | vert — 460,59 Ko JS (146,23 Ko gzip), 53,76 Ko CSS |
| Traces d'outillage dans `dist/` | **0** (rrweb, recording, element-picker, page-views : absentes) |
| Migrations | `001_socle`, `002_media`, `003_acces`, `004_audit_index` |
| Parcours réel en terminal | création du propriétaire → enrôlement TOTP avec un vrai code → connexion HTTP → tableau de bord |
| Masquage du mot de passe | vérifié au niveau du terminal : `ECHO` désactivé, aucune chaîne en clair dans la sortie |
| `/admin`, `/admin/securite`, `/admin/audit` | 200 (rafraîchissement direct compris) |
| Boutique | 200, inchangée ; les textes d'indisponibilité sont bien servis |

**Limite à signaler :** aucun navigateur automatisé n'est disponible ici. La vérification du panneau porte donc sur le **HTTP, les types, le lint et le build**, plus le module compilé effectivement servi. Un défaut purement visuel (alignement en arabe, par exemple) ne serait pas détecté par ces contrôles. **Le contrôle final de l'affichage vous revient**, en ouvrant `http://localhost:5173/admin`.

---

## 5. Comment l'utiliser

### 5.1 Démarrer

```bash
npm run dev:all
```

Boutique : `http://localhost:5173` — Panneau : `http://localhost:5173/admin`

### 5.2 Créer votre compte propriétaire (une seule fois)

```bash
npm run admin:create
```

Vous saisissez votre e-mail, votre nom et **votre mot de passe**, masqué. Il n'est jamais affiché, jamais transmis, jamais journalisé : seule une empreinte scrypt est enregistrée. Ce secret ne m'est pas accessible et n'apparaît nulle part dans ce rapport.

### 5.3 Activer la double authentification

```bash
npm run admin:enroll-totp
```

La commande affiche une URI et un secret à saisir dans votre application d'authentification (Google Authenticator, Aegis, 1Password…), puis vous demande le code à 6 chiffres. Elle termine en affichant **10 codes de secours, une seule fois** : conservez-les hors ligne.

> **La connexion au panneau est impossible avant cette étape.** C'est voulu.

### 5.4 En cas de problème

| Situation | Commande |
|---|---|
| Mot de passe oublié | `npm run admin:reset-password` (révoque toutes les sessions) |
| Téléphone perdu | `npm run admin:reset-totp` (exige le mot de passe actuel, révoque les sessions) |
| Codes de secours introuvables | régénérables depuis `/admin` → Sécurité |

Ces commandes ne fonctionnent que dans **votre terminal** : hors terminal interactif, elles refusent de s'exécuter et n'écrivent rien.

---

## 6. Ce que la Phase 2 ne fait pas

Pour être exact sur le périmètre :

- **aucun écran de produits, commandes, thème ou contenu** — ce sont les phases suivantes ;
- **aucune commande ni paiement réel** : le drapeau `orders_enabled` reste à `false` et le tableau de bord l'affiche ;
- **un seul rôle attribué pour l'instant** : le propriétaire. Les rôles `manager`, `editor`, `viewer` existent en base et sont appliqués par le serveur (vérifiés par test), mais aucun écran ne permet encore de les attribuer — ce sera la phase « administrateurs » ;
- **le panneau n'est pas exposé publiquement** : il n'existe qu'en local, comme convenu.

---

## 7. Prochaine étape proposée — Phase 3

**Catalogue et produits** : lecture des produits existants, modification des prix, des devises et des catégories, avec écriture en base et journal d'audit — sans toucher au code de la vitrine, qui continue d'afficher ses données actuelles tant que la lecture dynamique n'est pas activée.

Comme pour les phases précédentes, cette proposition suppose votre accord explicite avant tout développement.

---

## 8. État du dépôt

| Élément | État |
|---|---|
| Branche | `arena/7530e878-la-dolce-maison-argon` |
| PR #3 | **intacte, non fusionnée** |
| `dist/` et `data/` | non versionnés (recréables par `npm run build` et `npm run db:migrate`) |
| `.env` | gitignoré ; seul `.env.example` est versionné |
| Déploiement | **aucun** — tout reste local |
