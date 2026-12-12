# Phase 2 — Périmètre détaillé : authentification, rôles, journal d'audit

**Statut : autorisée et réalisée.** Voir le rapport [BACKOFFICE-06-PHASE-2-RAPPORT.md](BACKOFFICE-06-PHASE-2-RAPPORT.md).
Document du 12 décembre 2026. Suite de [BACKOFFICE-04-PHASE-1-VERIFICATION.md](BACKOFFICE-04-PHASE-1-VERIFICATION.md).

---

## 1. Décisions confirmées par le propriétaire

| # | Décision | Conséquence dans cette phase |
|---|---|---|
| 1 | SQLite pour le socle local, abstraction pour PostgreSQL | Aucun changement de moteur ; les nouvelles tables respectent l'interface `Db` existante |
| 2 | **2FA TOTP obligatoire** | Aucune session administrative sans second facteur validé sur l'appareil |
| 3 | Interface d'administration **français + arabe** | Traductions intégrées dès la première page, avec RTL complet |
| 4 | Retrait des scripts rrweb / télémétrie du build public | Traité en début de phase (détail §5) |
| 5 | Neutralisation des trois faux succès, **sans supprimer les interfaces** | Traité en §6 : les écrans restent, le message devient honnête |

---

## 2. Résultat de la vérification des dépendances (décision 4)

Vous avez demandé le retrait « après vérification de leurs dépendances ». Voici le résultat, mesuré sur le build actuel.

| Constat | Résultat |
|---|---|
| Trois scripts concernés | `data-arena-recording` (ligne 9), `data-arena-views` (ligne 31), `data-element-picker` (ligne 36) |
| Ressources externes chargées | `cdn.jsdelivr.net/npm/rrweb@2.0.0-alpha.4` et `designarena.ai/api/agon/page-views` |
| **Présents dans le build de production ?** | **Oui** : 30 occurrences d'`arena`, 5 de `rrweb`, 8 de `element-picker` dans `dist/index.html` |
| Références dans `src/` ? | **Aucune.** Le bundle applicatif ne dépend d'aucun de ces scripts |
| Dépendance npm ? | **Aucune.** Rien à retirer de `package.json` |
| `.vite-source-tags.js` | **Absent** ; le `try/catch` de `vite.config.ts` le neutralise déjà |
| Données collectées | Clics avec **80 caractères du texte de l'élément**, mouvements de souris, frappes clavier hors champs de saisie, identifiant visiteur en `localStorage`, enregistrement DOM complet (rrweb), stockage en `sessionStorage`, renvoi par `postMessage` **sans contrôle d'origine** |

**Conclusion : aucune dépendance fonctionnelle ne s'oppose au retrait.** Les trois blocs sont autonomes et n'alimentent aucun état de l'application.

**Risque à signaler :** ces scripts sont injectés par l'environnement de prévisualisation de l'outil de développement. Les retirer a deux conséquences : (a) le build et la production deviennent propres, ce qui est l'objectif ; (b) les capacités d'inspection visuelle de la prévisualisation (sélection d'éléments, édition de texte, enregistrement) peuvent cesser de fonctionner dans cet environnement. **Aucune conséquence sur la boutique ni sur ses utilisateurs.**

---

## 3. Objectif de la Phase 2

À la fin de cette phase, une personne disposant du compte propriétaire peut :

1. ouvrir `/admin` (français ou arabe), **se connecter par mot de passe puis code TOTP** ;
2. être bloquée après plusieurs échecs, voir ses sessions actives et les révoquer ;
3. consulter le tableau de bord (vide de données métier à ce stade, mais réel) ;
4. consulter le **journal d'audit** de toutes les actions sensibles.

**Ce que la Phase 2 ne fait pas** : aucun écran de gestion des produits, des commandes ou du thème. Ce sont les Phases 3 à 6. La Phase 2 rend le panneau **sûr et vide**, prêt à recevoir les modules.

---

## 4. Périmètre fonctionnel détaillé

### 4.1 Base de données — deux migrations additives

Migration `003_acces.sql` :

| Table | Rôle et contraintes |
|---|---|
| `admin_users` | Identifiant, nom affiché, e-mail **unique**, empreinte de mot de passe (scrypt), statut actif/inactif, dates, `version`. **Aucun mot de passe en clair.** |
| `admin_totp` | Secret TOTP chiffré, `confirmed_at`, compteur d'étape consommée (**anti-rejeu**), date de création. Un seul enregistrement actif par administrateur |
| `admin_recovery_codes` | Codes de secours **hachés** (jamais en clair), un par ligne, `used_at` |
| `sessions` | Empreinte du jeton (jamais le jeton), dates de création/expiration/dernière activité, adresse IP tronquée, agent utilisateur borné, `revoked_at`, **deux états : `pending_totp` puis `active`** |
| `login_attempts` | Historique des tentatives (succès/échec, motif, IP, horodatage) pour verrouillage et audit |
| `roles` | Rôles prédéfinis : `owner`, `manager`, `editor`, `viewer` (les trois derniers inactifs par défaut) |
| `permissions` | Liste des clés de permission |
| `role_permissions` | Association rôle ↔ permission |
| `admin_user_roles` | Association administrateur ↔ rôle, avec auteur et date |

Migration `004_audit_index.sql` : index de consultation du journal d'audit (lecture seule).

**Principes :** aucune suppression physique d'administrateur (désactivation seulement) ; suppression d'un administrateur impossible si c'est le dernier `owner` actif ; toutes les clés étrangères vérifiées.

### 4.2 Sécurité des secrets et des mots de passe

| Élément | Choix technique | Justification |
|---|---|---|
| Mot de passe | **scrypt** natif (`node:crypto`), N=2¹⁵, sel de 16 octets, 64 octets de sortie | Recommandé par OWASP, intégré à Node, aucune dépendance |
| Comparaison | `timingSafeEqual` | Pas de fuite par mesure de temps |
| Politique mot de passe | 12 caractères minimum, refus des mots de passe les plus courants (liste locale d'environ 200 entrées), pas d'exigence de caractères imposés | Une longueur suffisante vaut mieux que des règles arbitraires |
| Secret TOTP | 20 octets aléatoires, encodage Base32 ; **chiffré au repos** (AES-256-GCM, clé dérivée de `APP_SECRET` par HKDF) | Un accès en lecture à la base ne suffit pas à générer des codes |
| TOTP | RFC 6238, SHA-1, 6 chiffres, pas de 30 s, **fenêtre ±1 pas**, étape consommée enregistrée | Tolère une horloge légèrement décalée sans ouvrir la porte au rejeu |
| Codes de secours | 10 codes de 10 caractères, hachés (SHA-256 + sel), usage unique, affichés **une seule fois** | Récupération si le téléphone est perdu |
| Jeton de session | 32 octets aléatoires (`base64url`), **seule l'empreinte SHA-256 est stockée** | Une copie de la base ne permet pas de rejouer une session |
| Cookie | `HttpOnly`, `SameSite=Strict`, `Secure` hors localhost, `Path=/`, expiration absolue 8 h, inactivité 30 min | Inaccessible au JavaScript |

### 4.3 Deux facteurs réellement obligatoires

Séquence imposée : **mot de passe → session `pending_totp` → code TOTP → session `active`**.

- Une session `pending_totp` **ne donne accès à rien** : toute autre route répond 401, y compris `/api/admin/session`.
- Aucune option « se souvenir de cet appareil » tant qu'elle n'a pas été demandée explicitement.
- Enrôlement : QR code (généré localement, sans service externe) + secret en texte, **affiché une seule fois**, puis confirmation par un code valide avant activation.
- **Réinitialisation du 2FA** : hors interface, par commande locale exécutée sur le serveur (`npm run admin:reset-totp`), avec journal d'audit. Jamais par e-mail — aucun service d'envoi n'existe et aucun ne sera créé.
- Codes de secours : régénération possible depuis une session active, avec mot de passe redemandé.

### 4.4 Autorisations côté serveur

- Chaque route déclare une **permission requise** ; le middleware la vérifie **à chaque requête**, avec un contrôle en base (rôle actif, administrateur actif, session non révoquée).
- Refus par défaut : une route sans permission déclarée est refusée, pas ouverte.
- Rôles de la Phase 2 : `owner` (tout), `manager`, `editor`, `viewer`. Les trois derniers sont **créés mais non attribuables depuis l'interface** à ce stade.
- Protection contre l'auto-verrouillage : impossible de désactiver le dernier propriétaire actif.
- Tests automatisés : **matrice rôle × route**, y compris tentative d'élévation de privilèges.

### 4.5 Protections anti-abus

| Protection | Règle proposée |
|---|---|
| Verrouillage par compte | 5 échecs en 15 minutes → verrouillage temporaire 15 minutes, journalisé |
| Verrouillage par IP | 20 échecs en 15 minutes → 15 minutes |
| Défi TOTP | 5 codes erronés par session → session annulée, retour au mot de passe |
| Limitation générale | limiteur existant de la Phase 1 conservé |
| Messages d'erreur | **uniformes** : « identifiants invalides », jamais « ce compte n'existe pas » |
| Délai constant | vérification du mot de passe même si le compte n'existe pas (empreinte factice) pour éviter l'énumération |
| Journal | chaque échec, verrouillage, succès, révocation est audité |

### 4.6 Journal d'audit consultable

- Page `/admin/audit` : liste paginée, filtres par type d'entité et par action, date.
- Chaque entrée : qui, quoi, quand, entité, valeurs avant/après (champs sensibles déjà masqués par la Phase 1), identifiant de requête.
- **Lecture seule** : aucune action dans l'interface ne peut modifier ou supprimer une entrée. Les triggers de la Phase 1 l'interdisent déjà au niveau de la base.

### 4.7 Interface d'administration — français + arabe

Structure proposée, propre au panneau (indépendante du thème public) :

```
/admin/connexion       Mot de passe, puis code TOTP
/admin/enrolement      2FA : QR, secret, codes de secours (une seule fois)
/admin                 Tableau de bord (état du système, compteurs à zéro)
/admin/securite        Sessions actives, révocation, changement de mot de passe, codes de secours
/admin/audit           Journal d'audit
```

- Langue : **français et arabe**, sélecteur persistant ; RTL complet en arabe (police adaptée comme la vitrine).
- La langue de l'interface est **indépendante** de la langue du site public.
- Design : barre latérale, en-tête, contenu dense ; palette de la maison (or `#C6A15B`, encre `#1C1611`, crème `#FBF7F0`) reprise des jetons de la Phase 1.
- Responsive : utilisable sur téléphone (connexion) et confortable sur ordinateur (tableaux).
- Aucune police externe nouvelle : les polices déjà chargées par la boutique sont réutilisées.

### 4.8 Routage de la boutique

Le routeur `react-router-dom` est déjà installé mais inutilisé. Il sera activé pour :

- `/` → boutique actuelle, **rendu inchangé** ;
- `/admin/*` → panneau (chargé uniquement sur ces chemins) ;
- route inconnue → page 404 simple.

Le découpage sera fait en **composants séparés** pour que la vitrine ne charge pas le code d'administration inutilement en production (import paresseux).

---

## 5. Neutralisation des faux succès (décision 5)

**Principe : aucun écran supprimé, aucune mise en page cassée.** Seul le message devient honnête.

| Écran | Aujourd'hui | Après la Phase 2 |
|---|---|---|
| Panier / Checkout | Vide le panier et affiche « Shukran ! Votre commande est confirmée » | Message : « La commande en ligne n'est pas encore activée. Votre panier reste sur cet appareil. » Le bouton est conservé, désactivé avec explication ; le panier n'est **plus vidé** |
| Newsletter | Affiche « bienvenue, vérifiez votre boîte » | Message : « L'inscription sera disponible prochainement. » Le champ reste visible |
| Réservation de dégustation | Affiche « réservé » | Message : « La réservation en ligne arrive bientôt. » Le bouton reste visible |

- Textes **bilingues FR/AR**, dans les fichiers de traduction existants.
- Aucune régression : les trois sections restent visuellement en place, sans code mort.
- Un indicateur discret « démonstration » peut être ajouté si vous le souhaitez (à confirmer).

---

## 6. Fichiers prévus

### Nouveaux (~30)

```
server/auth/password.ts        scrypt + politique
server/auth/totp.ts            RFC 6238, Base32, QR local
server/auth/crypto.ts          AES-256-GCM, HKDF
server/auth/sessions.ts        création, validation, révocation
server/auth/lockout.ts         verrouillage progressif
server/auth/permissions.ts     matrice de permissions
server/auth/middleware.ts      vérification par requête
server/repositories/admin.ts
server/repositories/sessions.ts
server/routes/auth.ts
server/routes/admin.ts
server/routes/audit.ts
server/cli/admin-create.ts
server/cli/admin-reset-totp.ts
server/migrations/003_acces.sql
server/migrations/004_audit_index.sql
src/admin/main.tsx
src/admin/App.tsx
src/admin/i18n.ts               FR/AR
src/admin/api.ts                client fetch (URL relatives)
src/admin/pages/Login.tsx
src/admin/pages/Enroll.tsx
src/admin/pages/Dashboard.tsx
src/admin/pages/Security.tsx
src/admin/pages/Audit.tsx
src/admin/components/*          Layout, tables, formulaires
tests/unit/auth-*.test.mjs      (5 fichiers)
tests/api/auth.test.mjs
tests/api/admin-permissions.test.mjs
tests/api/faux-succes.test.mjs
```

### Modifiés

| Fichier | Modification |
|---|---|
| `src/main.tsx` | Routeur minimal : `/` boutique inchangée, `/admin/*` chargé à la demande |
| `src/App.tsx` | Trois messages honnêtes (§5) ; **aucune autre modification** |
| `src/lib/data.ts` | Textes ajoutés aux traductions existantes (clés nouvelles, aucune suppression) |
| `index.html` | Retrait des trois scripts d'outillage (§2) |
| `server/app.ts` | Montage des nouvelles routes |
| `server/config.ts` | Variables de session et de verrouillage |
| `server/migrations.ts` | Aucun changement de logique |
| `package.json` | Scripts CLI d'administration |
| `vite.config.ts` | Réécriture SPA pour `/admin/*` en développement |
| `.env.example` | Nouvelles variables documentées |
| `README.md`, `docs/` | Mise à jour |

### Dépendances

**Aucune dépendance npm prévue.** TOTP, QR code, chiffrement, hachage et sessions se font avec les modules natifs de Node et les bibliothèques déjà présentes (React, `react-router-dom`, Lucide). Si un QR code maison s'avère insuffisant, le secret en Base32 reste affiché en texte — aucune dépense, aucun service.

---

## 7. Tests prévus (objectif : ~85 au total)

| Domaine | Exemples de cas |
|---|---|
| Mots de passe | Hachage vérifiable, sel différent à chaque fois, politique de longueur, liste de mots de passe courants |
| TOTP | Code valide, code expiré, code décalé ±1 pas, **rejeu refusé**, secret chiffré/déchiffré |
| Sessions | Création, expiration absolue, expiration d'inactivité, révocation, session `pending_totp` sans accès |
| Connexion | Succès, échec, message uniforme, verrouillage après 5 échecs, délai constant |
| Codes de secours | Usage unique, code déjà utilisé refusé, régénération |
| Autorisations | **Matrice rôle × route** complète, route non déclarée refusée, dernier propriétaire protégé |
| Audit | Chaque action sensible crée une entrée, contenu expurgé, immuabilité |
| Anti-CSRF | Écriture sans origine refusée, origine inconnue refusée, cookie `SameSite` |
| Interface | Textes FR et AR présents, attribut `dir` correct, aucune fuite de secret dans le HTML |
| Faux succès | Aucun message de succès trompeur, panier **non vidé** |
| Non-régression | Les 51 tests de la Phase 1 restent au vert, build et lint inchangés |

---

## 8. Critères d'acceptation

1. `npm test` : tous les tests réussis, **les 51 de la Phase 1 inclus**.
2. `npm run lint` : 0 erreur, 0 avertissement.
3. `npm run build` : réussi ; la vitrine conserve son apparence et ses fonctionnalités.
4. `/admin` : connexion mot de passe + TOTP obligatoire, en français et en arabe, sur téléphone et ordinateur.
5. Toute route administrative sans session `active` répond 401 ; toute route sans permission répond 403.
6. Le build de production ne contient **plus** `rrweb`, `designarena` ni `element-picker`.
7. Aucun message de succès trompeur ne subsiste (checkout, newsletter, réservation).
8. Compte administrateur créé **localement**, mot de passe choisi par vous, jamais transmis par le chat ni commité.
9. Aucun service distant, aucune dépense, aucune fusion, aucun push.

---

## 9. Points à confirmer avant de commencer

| # | Question | Proposition par défaut si vous ne répondez pas |
|---|---|---|
| A | Durée de session : 8 h absolue / 30 min d'inactivité ? | Appliquer ces valeurs, modifiables ensuite |
| B | Verrouillage après 5 échecs, 15 minutes ? | Appliquer cette règle |
| C | Souhaitez-vous un bandeau « données de démonstration » sur la vitrine ? | Non (la vitrine reste visuellement identique) |
| D | Le panneau doit-il utiliser **les mêmes polices** que la vitrine (chargement externe Google) ou des polices locales ? | Réutiliser les polices existantes, sans nouveau chargement |
| E | Compte administrateur : je crée la commande, **vous** choisissez le mot de passe en local. Confirmez-vous ? | Oui, aucune création de compte sans votre intervention |
| F | Les scripts d'outillage peuvent-ils être retirés du build alors que cela dégradera l'inspection visuelle de la prévisualisation ? | Oui, priorité à la propreté du build public |

---

## 10. Ce qui reste hors périmètre de la Phase 2

Produits, catégories, marques, collections, prix, promotions ; commandes et clients ; contenus, menus, thème, bannières ; livraison ; sauvegarde planifiée et recette complète ; hébergement, base distante, déploiement. **Aucune activation de commande ni de paiement.**

**Aucun fichier ne sera modifié avant votre autorisation explicite.**
