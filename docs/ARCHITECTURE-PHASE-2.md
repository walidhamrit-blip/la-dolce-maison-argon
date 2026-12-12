> **Mise à jour Mission 10 — sans stock :** ce document conserve ses constats et propositions historiques. Toutes les prescriptions de gestion, vérification, disponibilité calculée, réservation, décrément ou restitution de stock sont remplacées par la décision propriétaire : aucun module ni contrôle de stock en V1. Voir [MISSION-10-SANS-STOCK.md](MISSION-10-SANS-STOCK.md). Les autres protections restent à appliquer.

# La Dolce Maison — Proposition d’architecture, phase 2

**Statut : version révisée pour validation explicite, non implémentée.** Date de référence des tarifs : 9 décembre 2026. Le périmètre est Tripoli, Libye ; vente uniquement contre paiement à la livraison (COD). LYD est proposé initialement, pas imposé. Les prix, frais de livraison, coordonnées et mentions légales ne sont pas connus : rien n’est inventé. Ce document n’autorise ni création de service, ni dépense, ni déploiement en production. La PR existante reste un brouillon et la commande reste désactivée.

## 1. Résumé des décisions proposées

| Sujet | Proposition | Pourquoi / réserve |
|---|---|---|
| Interface | Conserver React 19, Vite, Tailwind, Framer Motion et les actifs existants ; remplacer progressivement les données statiques par API | Préserve le design ; catalogue historique à valider, sans conversion des prix |
| Hébergement | Vercel : build Vite statique + fonctions Node.js TypeScript dans `api/` | Même dépôt et chaîne GitHub → Vercel ; API sur même origine |
| Données | Supabase local pour le développement, puis **un seul projet Supabase Free** pour tests/préproduction | Aucun projet créé maintenant ; pas de backup automatique ni garantie de disponibilité sur Free ; production séparée uniquement après autorisation |
| Administration | SDK officiel Supabase Auth côté navigateur, TOTP obligatoire et vérification des jetons et permissions côté serveur | Choix simplifié sans BFF ni stockage personnalisé des tokens ; risque XSS des jetons explicité section 4 |
| Fichiers | Supabase Storage : images publiées séparées des PDF privés ; copies de sauvegarde indépendantes | Une sauvegarde Postgres ne contient pas les fichiers ; aucune garantie WORM native présumée |
| Anti-abus | WAF Vercel + limiteur partagé au niveau applicatif, initialement PostgreSQL isolé par clés TTL ; Redis managé en option si charge le justifie | Aucun état critique dans la mémoire des fonctions ; un limiteur Postgres seul ne protège pas contre une saturation DB |
| Facture | Instantané immuable puis PDF serveur avec rendu arabe/RTL ; stockage privé ; verrouillage de l’émission si configuration non validée | PDF existant jamais réécrit lors d’un changement de paiement ; l’outillage de rendu doit passer une preuve de faisabilité |
| Sauvegarde | Export manuel, chiffré et testé des données fictives de préproduction et des objets, selon une procédure documentée | Free ne fournit pas de sauvegarde automatique ; RPO/RTO non garantis |
| Environnements | Local fictif, un projet Free de préproduction ; aucune production créée à ce stade | Production ultérieure séparée et sous réserve d’une nouvelle autorisation |

**Budget autorisé maintenant : 0 USD.** Développement local avec données fictives ; le projet unique Supabase Free pour tests/préproduction est un choix futur, pas une création immédiate. Aucun service, abonnement, modification de plan ni dépense ne sera engagé à cette étape. Le plan Vercel existant et sa facturation ne sont pas inspectés ; ses conditions réservent Hobby à l’usage personnel ou non commercial. Cela doit être clarifié avec le propriétaire avant toute utilisation commerciale, sans passage automatique à Pro. Le coût de production est indéterminé et fera l’objet d’une décision distincte ; les tarifs payants ci-dessous sont informatifs, **non autorisés**.
### Critères de mise en vente

Checkout et émission de facture commerciale restent verrouillés par défaut. Ils ne seront activés qu’après validation explicite du catalogue, des variantes, du stock et de la devise ; d’au moins une zone et d’un tarif de livraison réel ; de l’identité et des champs de facturation requis **déterminés par le propriétaire avec son conseil** ; de la politique de confidentialité et de conservation ; de la sécurité, des tests de restauration, de la recette et de l’autorisation de mise en production. Une configuration manquante n’est jamais interprétée comme une livraison gratuite. Le catalogue et les témoignages hérités restent non vérifiés, signalés comme démonstration en attendant validation.

## 2. Architecture Vite + Vercel

```text
Navigateur (boutique / administration React existante)
  ├── pages / images publiques → Vercel CDN
  ├── Auth : SDK officiel → Supabase Auth (clé publiable uniquement)
  └── HTTPS même origine : /api/v1/* (Bearer pour administration)
        └── Vercel Functions Node.js (routeur + validation + auth + RBAC)
              ├── PostgreSQL Supabase (connexion poolée TLS, transactions)
              ├── Supabase Auth (vérification serveur de la session)
              ├── Storage public images / privé factures
              └── limites d’abus partagées, journaux expurgés
                    └── exports fictifs chiffrés, stockage local hors dépôt
```

- Conserver le build Vite ; ajouter ultérieurement une entrée `api/index.ts` avec routeur léger (Hono ou équivalent) et modules métier hors de `api/`. La documentation [Vercel Node](https://vercel.com/docs/concepts/functions/serverless-functions/runtimes/node-js) décrit une entrée regroupant plusieurs routes. Aucun nouveau framework serveur complet n’est nécessaire. Vérifier la compatibilité de la version Node, de la compilation et du comportement des réécritures dans une prévisualisation avant livraison.
- Ajouter une réécriture **spécifique** `/api/v1/*` vers la fonction, puis un fallback SPA pour les pages (par exemple `/suivi` et `/admin/*`). Tester que les assets et `/api` ne tombent jamais dans le fallback HTML, que les erreurs API restent JSON et que les routes profondes fonctionnent après actualisation. Séparer app cliente et code serveur ; les bundles Vite ne doivent pas importer les modules serveur.
- En local, exécuter un émulateur Vercel ou un serveur adaptateur pour les fonctions, avec proxy Vite `/api` vers lui. Dans le navigateur, utiliser exclusivement des URL relatives ; aucune référence à localhost dans le code client déployé. Pas de stockage durable sur le système de fichiers éphémère des fonctions.
- DB via pool transactionnel adapté au serverless, TLS avec vérification de certificat ; limites de connexions et timeouts, transactions courtes, driver compatible avec le mode transaction (pas d’état de session ni de prepared statements incompatibles). Migrations via connexion administrative distincte. Requêtes paramétrées et contrôle strict des privilèges ; aucune clé administrateur DB ou Storage dans le client. L’application n’utilise pas les API publiques Supabase pour exposer les tables métier : schéma privé non exposé, rôles DB minimaux, RLS comme défense supplémentaire, règles effectives vérifiées ; une clé de service contourne la RLS et ne remplace jamais l’autorisation applicative.
- `Cache-Control: no-store, private`, `Vary` approprié pour toute réponse authentifiée, suivi, session et facture ; jamais de cache CDN ou de données personnelles dans les logs. Catalogue public éventuellement mis en cache avec invalidation/version après publication, stock revalidé à la commande. En-têtes CSP sans scripts tiers non indispensables, `frame-ancestors` adapté au contexte, `nosniff`, politiques de référent et permissions. Tester la prévisualisation séparément sans affaiblir la production.
- Région de calcul et de DB à rapprocher après mesure depuis la Libye et analyse de résidence des données. Frankfurt est une **candidate**, pas une promesse de latence ni une obligation juridique. Chez Supabase, choisir une région exacte ; on ne peut pas la changer sans migration. Vérifier aussi localisation des logs, sauvegardes, CDN et sous-traitants, ainsi que la disponibilité et facturation depuis la Libye [Supabase régions](https://supabase.com/docs/guides/platform/regions). Aucun contrôle de conformité légale n’est présumé.

## 3. Comparaison PostgreSQL et budget

Sources officielles consultées le 09/12/2026 : [Supabase tarifs](https://supabase.com/pricing), [Neon plans](https://neon.com/docs/introduction/plans), [Render tarifs](https://render.com/pricing), [Render sauvegardes](https://render.com/docs/postgresql-backups), [Vercel tarifs](https://vercel.com/pricing) et [conditions Vercel](https://vercel.com/legal/terms). Tarifs publics en USD hors taxes, peuvent changer selon date, région, contrat et usage. Confirmer les montants, les moyens de paiement acceptés et les options avant tout achat.

| Solution | Offre gratuite / limites | Offre payante et exemple DB | Avantages | Limites et risques |
|---|---|---|---|---|
| **Supabase, recommandée** | 0 $ ; 2 projets actifs, 500 MB DB/projet, 1 GB objets, 5 GB egress ; mise en pause après une semaine d’inactivité ; pas de sauvegarde automatique incluse | Pro 25 $/organisation/mois avec crédit compute 10 $ couvrant une Micro ; Micro suivante ≈ 10 $/mois, donc 2 Micro ≈ 35 $ ; 8 GB disque/projet, 100 GB stockage, 250 GB egress inclus selon quotas d’organisation | Postgres, Auth TOTP et stockage intégrés ; backups quotidiens 7 jours ; moins de fournisseurs à gérer | Dépendance fournisseur ; ressources additionnelles facturées ; pas de haute disponibilité ou de restauration fine supposée ; Free inadapté aux ventes ; 7 jours de backup seul insuffisant si besoin plus strict |
| **Neon** | 0 $ ; 100 CU-heures/projet/mois, 1 GB/projet et 20 GB total, 5 GB egress/projet ; 6 h d’historique limité ; suspension si quota compute/egress atteint | Launch sans minimum : 0,106 $/CU-h + 0,35 $/GB-mois DB + 0,20 $/GB-mois historique ; exemple **20 CU-h + 1 GB DB + 1 GB historique = 2,67 $/mois** ; snapshots en plus à 0,09 $/GB-mois | Mise en veille, coût variable et branches pratiques pour données de test ; pooler serverless | Exemple faible charge non garanti ; réveil et arrêt sur quota gratuit ; Auth, stockage et exploitation à intégrer et chiffrer séparément ; branche de production ne doit jamais alimenter une preview avec des données réelles |
| **Render Postgres** | 0 $ temporaire, 1 GB ; expiration à 30 jours puis suppression après période de grâce si non mis à niveau ; pas de backup ni pooler managé | 0,1 CPU / 256 MB à 6 $/mois + stockage provisionné 0,30 $/GB-mois ; **1 GB = 6,30 $/mois** ; 1 GB RAM à 19 $ + stockage. Une instance de restauration et le trafic sont à ajouter | PostgreSQL managé, PITR inclus sur les bases payantes ; 3 jours avec workspace Hobby, 7 jours avec Pro ou supérieur | Petite instance 256 MB à tester, capacité inconnue ; trafic Vercel↔Render externe et facturable ; stockage ne diminue pas ; Auth et objets à ajouter ; gratuit non adapté à la production |

Ces exemples DB ne sont pas des comparaisons de paniers équivalents : Supabase inclut Auth et stockage dans des quotas, Neon et Render nécessitent des briques supplémentaires si l’on n’utilise pas leurs services dédiés. Pas d’affirmation de coût total pour ces alternatives sans devis d’Auth, de stockage, d’envoi et de sauvegarde comparables. Supabase facture au-delà des quotas : notamment disque 0,125 $/GB, egress 0,09 $/GB non caché et stockage 0,0213 $/GB-mois selon son tarif publié. Le cap de dépenses éventuel peut interrompre un service et ne couvre pas toutes les options ; ne pas le traiter comme une garantie de disponibilité ou un plafond universel. Le PITR Supabase est une option payante, annoncée à partir de **100 $/mois pour 7 jours** ; cette option n’est ni choisie ni autorisée et nécessite une décision RPO séparée [tarifs Supabase](https://supabase.com/pricing).

**Autres coûts :** Vercel Pro inclut 20 $ de crédit d’usage mais l’usage additionnel, builds, fonctions, trafic, sièges et services peuvent être facturés. Les conditions Vercel réservent Hobby à un usage personnel ou non commercial : le plan actuel n’a pas été inspecté. SMTP de production pour invitations/récupération : prix et disponibilité à confirmer ; le SMTP Supabase par défaut ne convient pas à la production. Sauvegarde objet externe : fournisseur et prix à chiffrer. Un éventuel service de limitation Redis, une protection anti-bot, un nom de domaine et les coûts de restauration ponctuels sont supplémentaires. À titre de comparaison seulement, [Upstash Redis](https://upstash.com/docs/redis/overall/billing) affiche Free 500 000 commandes/mois ; PAYG 0,20 $/100 000 commandes et 0,25 $/GB-mois, avec limites, stockage et éventuelles options à vérifier ; ce service n’est pas requis dans la proposition de base. Aucun budget n’est garanti : configurer alertes et seuils après validation, surveiller à la fois le risque d’interruption et celui de dépassement.

## 4. Authentification et autorisations administrateur

### Comparaison et choix

| Critère | BFF personnalisé initial | SDK officiel Supabase Auth + validation serveur **retenu** |
|---|---|---|
| Jetons | Réservés au serveur, cookie opaque HttpOnly dans le navigateur | Session fournisseur dans le navigateur, jetons accessibles à JavaScript ; `sessionStorage` réduit la persistance mais ne protège pas contre XSS |
| Complexité | Gestion dédiée de sessions, chiffrement/rotation des clés, refresh concurrents et révocation à construire/tester | `supabase-js` gère connexion, MFA et renouvellement ; API reçoit un Bearer et vérifie côté serveur ; moins de code et de secrets personnalisés |
| Risques | Plus faible exposition des jetons au JS, mais surface et erreurs d’implémentation du BFF, synchronisation et CSRF cookie | Exposition XSS accrue, donc CSP forte, pas de scripts tiers non nécessaires, dépendances contrôlées et tests ; une SPA compromise peut agir comme l’administrateur |
| Pertinence | Utile si l’on exige des jetons jamais lisibles par JS ; coût et complexité non justifiés initialement | Adapté à la SPA Vite existante et aux fonctions Vercel ; le serveur reste responsable de chaque autorisation |

**Choix final pour cette proposition :** `@supabase/supabase-js` officiel dans la SPA pour mot de passe, TOTP et session ; stockage explicite en `sessionStorage` par onglet, pas en `localStorage`, et aucune promesse de protection contre XSS. Le navigateur appelle directement **Supabase Auth** avec l’URL du projet et la clé publiable (ces valeurs sont publiques, jamais des clés secrètes), puis transmet le JWT dans `Authorization: Bearer` aux seules API administratives de même origine. Le serveur vérifie sur **chaque requête** l’identité et `aal2`, l’état actif de l’administrateur et ses permissions actuelles en DB. Aucune donnée métier n’est autorisée avant `aal2`, même avec un token `aal1` valide. Le projet Vite est une SPA, pas un framework SSR : ne pas prétendre que l’exemple Next.js s’applique tel quel.

- `@supabase/server` peut être évalué pour valider le Bearer dans les fonctions Vercel ; à défaut utiliser les fonctions officielles `supabase-js` et une validation JWT robuste. Un client associé à la requête doit être créé **par requête**, jamais partagé entre utilisateurs. `getClaims()` vérifie le jeton mais pas nécessairement la révocation ; `getUser()` interroge Auth pour les informations à jour, et doit être appelé quand la révocation de session doit être vérifiée. Ne jamais autoriser sur la base de `getSession()` seul. Si Auth ou la DB est indisponible, accès sensible refusé. Désactivation de l’admin ou retrait d’un rôle : contrôle DB frais à chaque requête, indépendamment de la validité du JWT. Tests requis pour confirmer les garanties exactes de déconnexion et révocation du SDK et du fournisseur, notamment un jeton encore valide. [Choix des SDK](https://supabase.com/docs/guides/auth/choosing-a-server-package), [guide avancé](https://supabase.com/docs/guides/auth/server-side/advanced-guide).
- **Sessions Free :** les réglages fournisseur de durée maximale, inactivité et session unique sont annoncés comme fonctionnalités Pro dans la [documentation des sessions](https://supabase.com/docs/guides/auth/sessions). Ne pas prétendre qu’ils sont activés sur Free. La session SPA reste dans l’onglet ; fermeture, logout explicite et refresh sont à tester. `sessionStorage` n’est pas une révocation côté fournisseur. Une politique stricte d’expiration et de révocation immédiate hors activation/désactivation du compte reste une **décision ouverte** ; si elle est exigée, concevoir puis tester séparément une métadonnée de session serveur ou revenir au BFF, sans upgrade automatique.
- Inscription publique désactivée ; premier propriétaire créé hors bande après accord, invitations autorisées seulement par rôle adéquat ; mot de passe + TOTP obligatoire, flux d’enrôlement/validation et authentification préalable limité au strict nécessaire. Procédure de perte du second facteur hors bande, preuve d’identité, révocation et audit à définir ; les codes de secours du tableau de bord Supabase ne sont pas ceux de l’application. SMTP par défaut réservé aux adresses autorisées et très limité ; local : boîte fictive ; un SMTP réel et ses coûts nécessitent validation avant préproduction étendue ou production [SMTP Supabase](https://supabase.com/docs/guides/auth/auth-smtp).
- Pas de cookie de session métier utilisé pour autoriser les mutations : un site tiers ne peut normalement pas lire le Bearer de l’application ; n’accepter ni JWT en paramètre d’URL ni mécanisme de secours par cookie. CORS et `Origin` stricts en défense complémentaire, erreurs `401/403`, `no-store` et pas de jetons dans logs. Si un cookie d’authentification est introduit ultérieurement, la protection CSRF devra être conçue et testée pour ce flux.
- Limitation des tentatives Supabase Auth et MFA, WAF et limites applicatives côté API ; comme Auth est directement accessible, le WAF de l’API Vercel ne le protège pas : configurer les protections Auth natives disponibles et une protection anti-bot si nécessaire après validation, puis tester les limites. Ne pas recopier à l’aveugle des en-têtes IP fournis par le client. Chaque rôle est vérifié au serveur ; la clé secrète Supabase ne doit jamais remplacer le contrôle d’accès. [Limites Auth](https://supabase.com/docs/guides/auth/rate-limits).
- Si l’exigence de jetons inaccessibles au JavaScript devient obligatoire, le BFF initial pourra être réévalué, avec cookie HttpOnly, CSRF, cycle de vie serveur et cryptage à tester. La documentation officielle précise que la stratégie habituelle SPA/SSR nécessite que le client JS puisse accéder aux jetons : ne pas présenter un cookie HttpOnly partagé avec le SDK navigateur comme une solution automatique [sessions Supabase](https://supabase.com/docs/guides/auth/sessions).
| Rôle proposé | Autorisations maximales proposées |
|---|---|
| `owner` | Toutes opérations, paramètres légaux, rôles, invitations, désactivation et exports |
| `manager` | Commandes, encaissements, factures, catalogue, contenu, livraison ; pas de rôles ni paramètres de sécurité |
| `fulfillment` | Consultation de commandes nécessaires à la livraison, statuts opérationnels et retours ; ni encaissement ni facturation |
| `catalog_editor` | Catalogue, médias et textes ; aucune donnée client ni commande |

Ces rôles sont des exemples à valider ; une table de permissions permet un contrôle précis. Contrôler lectures aussi bien qu’écritures ; pas d’accès direct public aux données clients.

## 5. Schéma conceptuel PostgreSQL proposé

Notation : `id` UUID primaire ; FK = clé étrangère ; `U` = unique ; `?` = nullable ; horodatages `timestamptz` UTC ; montants `bigint` en unités mineures avec `currency` ISO et `scale` sauvegardés. Les colonnes de maintenance `created_at`, `updated_at` et `created_by/updated_by` sont présentes quand pertinentes. Les détails ci-dessous constituent le contrat logique ; les migrations SQL, index et permissions seront écrits après validation. Les tables d’historique sont append-only via privilèges DB et contrôles serveur ; la conservation exacte reste à décider.

### 5.1 Paramètres, langues, contenu et livraison

| Table | Colonnes et contraintes essentielles |
|---|---|
| `shop_settings` | `id`, `shop_name`, `country_code` initial `LY`, `reference_city` initial `Tripoli`, `currency_code` initial proposé `LYD`, `currency_scale`, `default_locale?`, `logo_media_id?`, `sales_enabled=false`, `invoice_enabled=false`, `version` ; devise configurable avant vente, sans conversion automatique |
| `business_profile` | `shop_id` U/FK, `legal_name?`, `display_address?`, `phone?`, `email?`, `license_number?`, `tax_number?`, `commercial_terms?`, `legal_mentions?`, `invoice_required_fields_policy_version?`, `validated_at?`, `validated_by?` ; valeurs vides jusqu’à confirmation, aucune liste légale supposée |
| `locales` | `code` PK (BCP-47), `enabled`, `direction` (`ltr`/`rtl`), `display_name`, `sort_order` ; aucune langue définitivement imposée ; arabe et anglais hérités importables comme contenus à valider |
| `content_keys` | `id`, `key` U, `kind` (`plain_text`, `url` contrôlée…), `description`, `max_length`, `editable` ; inclut titres, boutons, menus, textes de panier/confirmation/suivi, pages et coordonnées publiques |
| `content_translations` | `content_key_id` FK, `locale_code` FK, `value`, `revision`, `published_at`, U(`content_key_id`,`locale_code`) ; texte brut par défaut ; liens validés par protocole et destination |
| `content_revisions` | `id`, `content_key_id`, `locale_code`, `previous_value`, `new_value`, `actor_id`, `created_at` ; conserver une version publiée et l’historique |
| `delivery_zones` | `id`, `code` U, `active=false`, `sort_order`, `conditions?` ; aucune zone créée par défaut |
| `delivery_zone_translations` | `zone_id`, `locale_code`, `name`, `description?`, U(zone,locale) |
| `delivery_rates` | `id`, `zone_id`, `currency_code`, `currency_scale`, `amount_minor >= 0`, `active`, `valid_from`, `valid_to?`, `conditions?`, `version` ; un tarif valide et non ambigu par zone et devise ; zéro uniquement si explicitement saisi |

Pas de HTML arbitraire : rendu React en texte échappé ; si plus tard du contenu riche est approuvé, sanitisation côté serveur et rendu selon une liste blanche, tests XSS et politiques CSP. Toute modification est validée, versionnée et auditée. Les traductions manquantes sont signalées, avec repli explicite contrôlé ; pas de clés brutes ou d’anciennes coordonnées inventées publiées par défaut.

### 5.2 Catalogue, médias et stocks

| Table | Colonnes et contraintes essentielles |
|---|---|
| `categories` | `id`, `slug` U, `parent_id?` FK, `sort_order`, `active`, `archived_at?` ; interdiction des cycles |
| `category_translations` | `category_id`, `locale_code`, `name`, `description?`, U(category,locale) |
| `products` | `id`, `legacy_id?` U, `slug` U, `status` (`draft`,`active`,`archived`), `verified_at?`, `sort_order`, `created_at`, `updated_at` ; jamais de suppression physique si référence historique |
| `product_translations` | `product_id`, `locale_code`, `name`, `description`, `notes?`, U(product,locale) |
| `product_categories` | `product_id`, `category_id`, `sort_order`, PK(product,category) |
| `product_variants` | `id`, `product_id`, `sku?` U, `label`, `attributes` JSON validé (par ex. volume), `active`, `price_minor?`, `currency_code?`, `currency_scale?`, `price_verified_at?` ; tarif distinct par variante, aucune règle 70 % automatique |
| `media` | `id`, `purpose` (`product`,`logo`,`content`), `bucket`, `object_key` U, `mime`, `bytes`, `sha256`, `width`, `height`, `status`, `uploaded_by` ; objet validé avant publication |
| `product_media` | `product_id`, `media_id`, `sort_order`, `alt_text` traduit ou séparé, U(product,media) |
| `inventory` | `variant_id` PK/FK, `on_hand >= 0`, `reserved >= 0`, `reserved <= on_hand`, `version`, `low_stock_threshold?` ; disponible = `on_hand - reserved` |
| `inventory_movements` | `id`, `variant_id`, `order_id?`, `kind` (`opening`,`adjustment`,`reserve`,`release`,`ship`,`return_restock`), `delta_on_hand`, `delta_reserved`, `reason`, `actor_id?`, `created_at`, `operation_key` U ; registre append-only, cohérent avec le solde |

Prix réels et stock réel manquants = variante non vendable ; variante désactivée/archivée conservée pour les historiques. Aucune quantité fictive importée. Pour éviter la double réservation, opérations SQL transactionnelles avec verrouillage des variantes en ordre stable et contraintes ; ne pas sur-vendre. Seules les images validées sont publiées.

### 5.3 Clients, commandes, paiements et factures

| Table | Colonnes et contraintes essentielles |
|---|---|
| `customers` | `id`, `name`, `phone`, `email?`, `created_at`, `updated_at` ; fiche facultative/administrative, aucun compte client obligatoire, déduplication non automatique sur téléphone |
| `customer_addresses` | `id`, `customer_id`, `recipient`, `phone`, `country_code`, `city`, `address_lines`, `delivery_notes?`, `created_at` ; données privées, politiques de conservation à valider |
| `orders` | `id`, `order_number` U lisible, `created_at`, `customer_id?`, instantané nom/téléphone/adresse/zone, `currency_code`, `currency_scale`, `subtotal_minor`, `shipping_minor`, `total_minor`, `payment_method` contraint à `COD`, `order_status`, `payment_status`, `version` ; `total = subtotal + shipping`, montants non négatifs |
| `order_items` | `id`, `order_id`, `variant_id?`, `product_name_snapshot`, `variant_label_snapshot`, `sku_snapshot?`, `quantity > 0`, `unit_price_minor >= 0`, `line_total_minor`, `currency_code`, `currency_scale` ; `line_total = quantity × unit_price`, instantanés immuables |
| `order_events` | `id`, `order_id`, `type`, `from_status?`, `to_status?`, `occurred_at`, `actor_kind`, `actor_admin_id?`, `reason?`, `metadata` strictement filtrée ; historique append-only, aucun secret de suivi |
| `order_tracking_credentials` | `id`, `order_id`, `token_hash` U, `created_at`, `revoked_at?`, `expires_at?`, `last_used_at?` ; jamais de jeton en clair en DB ou logs |
| `idempotency_keys` | `key_hash` U, `request_fingerprint`, `order_id?`, `state`, `created_at`, `expires_at` ; clé unique, réponse d’une création déjà validée liée à la même empreinte ; réutilisation avec données différentes = conflit |
| `cod_payment_events` | `id`, `order_id`, `kind` (`collected`,`reversal`,`refund`), `amount_minor > 0`, `currency_code`, `actor_id`, `occurred_at`, `reason?`, `operation_key` U ; solde calculé et audité ; pas d’intégration de paiement en ligne |
| `invoices` | `id`, `order_id`, `invoice_number` U, `type` (`invoice`,`correction`), `supersedes_id?`, `state` (`pending`,`issued`,`failed`), `issued_at?`, `locale`, `immutable_snapshot`, `pdf_media_id?`, `pdf_sha256?`, `template_version`, `issued_by` ; une facture initiale au plus par commande ; numérotation/règles d’avoirs à valider |
| `audit_events` | `id`, `actor_id?`, `actor_kind`, `action`, `entity_type`, `entity_id`, `occurred_at`, `request_id`, `metadata` limitée ; append-only, sans mots de passe, jetons ni contenu client complet |

`customers` et `customer_addresses` facilitent la gestion ; une commande garde un instantané autonome. La suppression d’un produit, d’une adresse ou d’un client ne doit pas altérer la commande ou la facture ; politique d’archivage/anonymisation compatible avec conservation légale **à valider**. Numéro de commande lisible unique, non utilisé comme secret. Le numéro de facture est attribué transactionnellement depuis une séquence/configuration contrôlée ; les trous et la politique de correction doivent être validés légalement, sans promettre des numéros continus.

**Devise et changement de devise :** utiliser une table de référence des devises et de leur échelle issue d’une source ISO actualisée (LYD : trois décimales à confirmer dans la référence retenue), pas de `float`. Chaque prix, commande, mouvement financier et facture garde devise et échelle. Changer la devise de la boutique n’altère jamais les commandes précédentes et ne convertit rien : les prix et tarifs doivent être saisis et validés à nouveau avant réactivation de la vente. Vérifier dépassements `bigint`, bornes et arrondis sans flottants. Aucun taux de change.

### 5.4 Administrateurs, sessions et règles techniques

| Table | Colonnes et contraintes essentielles |
|---|---|
| `admin_users` | `id`, `auth_subject` U, `display_name`, `email`, `active`, `disabled_at?`, `created_at`, `last_login_at?` ; pas de mot de passe applicatif |
| `roles` | `id`, `key` U, `name`, `system_role`, `active` |
| `permissions` | `key` PK ; ex. `orders.read`, `orders.status`, `payments.record`, `invoices.issue`, `products.write`, `content.write`, `settings.write`, `admins.manage` |
| `role_permissions` | `role_id`, `permission_key`, PK(role,permission) |
| `admin_user_roles` | `admin_id`, `role_id`, `granted_by`, `granted_at`, PK(admin,role) |
| Sessions | Gérées par Supabase Auth ; pas de table `admin_sessions` ni de stockage applicatif de refresh tokens dans l’option retenue. Une métadonnée de contrôle serveur éventuelle devra faire l’objet d’une décision et de tests séparés |
| `rate_limit_buckets` | `scope`, `key_hash`, `window_start`, `count`, `expires_at`, PK(scope,key_hash,window_start) ; mises à jour atomiques et nettoyage TTL, limites en amont également |
| Historique des migrations | `supabase_migrations.schema_migrations` géré par le CLI, fichiers SQL versionnés en Git ; vérification des versions et empreintes dans le processus CI, sans table concurrente fictive ni application automatique destructive |

Index : FK, `orders(created_at,id)`, `(order_status,created_at)`, `(payment_status,created_at)`, `order_items(order_id)`, `order_events(order_id,occurred_at,id)`, `inventory_movements(variant_id,created_at)` ; recherche administrateur par numéro et filtres, et index protégés pour téléphone/nom si validé. Pagination bornée. Numéros et clés uniques indexés ; contrôle des accès et des versions côté DB et API. Les données et clés temporaires reçoivent des durées de conservation approuvées, pas de purge silencieuse des événements ou factures.

## 6. Commande COD, états, stock et suivi

### Commande atomique

1. Le navigateur sélectionne une zone et soumet uniquement identifiants de variantes, quantités bornées, coordonnées, une clé d’idempotence aléatoire et un jeton de suivi aléatoire de 256 bits généré côté client (Web Crypto). Pas de prix fourni comme autorité. L’interface sauvegarde temporairement clé et jeton dans `sessionStorage` pour retransmettre **la même tentative** après timeout, puis affiche le jeton au client avec consigne de le conserver. Ce stockage expose le jeton à une XSS : CSP, absence de scripts tiers, nettoyage après affichage et tests sont essentiels ; jamais dans URL, referrer, analytics ou logs. Perte de l’onglet avant affichage : récupération séparée, non automatique, cf. ci-dessous.
2. En serveur, valider longueur/format, borne anti-abus, configuration complète et zone/tarif actifs ; vérifier fingerprint d’idempotence incluant hash du jeton sans données brutes. Dans une transaction DB, verrouiller variantes et stocks dans l’ordre stable, recalculer prix et livraison, refuser prix manquant, variante inactive, quantité excessive, devise incohérente ou stock insuffisant ; réserver le stock et écrire commande, lignes, historique, hash du jeton et clé d’idempotence ensemble. Répétition identique renvoie la même commande ; même clé et contenu différent renvoie `409` ; deux demandes concurrentes ne peuvent créer deux commandes.
3. Une confirmation n’est affichée qu’après succès serveur ; les prix et frais affichés auparavant restent indicatifs tant que la transaction n’est pas validée. Si le tarif ou prix a changé depuis l’affichage, renvoyer un conflit et demander une nouvelle confirmation explicite, sans commande cachée. Pas d’email ou SMS de confirmation promis sans service réellement configuré.

### Machine d’états proposée à valider

`new → awaiting_confirmation → confirmed → preparing → shipped → delivered` ; autoriser l’annulation depuis `new`, `awaiting_confirmation`, `confirmed`, `preparing`. Après expédition, une annulation directe est interdite : retour/refus traité via processus dédié avec motif ; `delivered → returned` uniquement après enregistrement du retour. Transitions exceptionnelles non prévues refusées et corrections administratives journalisées selon politique approuvée. Chaque transition vérifie permission et version optimiste et écrit un événement transactionnel avec acteur et date.

- Réservation à la création : `reserved += qty`. Annulation avant expédition : `reserved -= qty` une seule fois via `operation_key` unique. Expédition : `on_hand -= qty` et `reserved -= qty` une seule fois. Retour : pas de remise en stock automatique ; après réception et contrôle, mouvement `return_restock` explicite et idempotent. Un refus après expédition suit la même inspection. Gestion de retours partiels à préciser avant réalisation ; ne pas réintégrer deux fois.
- Paiement séparé (`unpaid`, `partially_collected`, `collected`, `partially_refunded`, `refunded` selon solde du registre). La livraison ne signifie pas que le COD est encaissé. Encaissement/reversement enregistrés avec acteur et idempotence ; contrôle des montants et interdiction d’un solde négatif ou supérieur au total sauf règle validée.
- Tableau de bord : compter par état courant, chiffre d’affaires livré **distinct** des encaissements confirmés ; montants à encaisser calculés sur la somme restant due, en excluant commandes annulées et en traitant les retours selon politique du propriétaire. Ne pas mélanger livré et encaissé ni compter des commandes non livrées comme revenu encaissé. Règles précises de retours et métriques financières à valider.

### Suivi client

`POST /api/v1/tracking` accepte numéro + jeton dans le corps HTTPS. Hash côté serveur, comparaison sûre, réponse uniforme pour numéro/jeton incorrect, contrôle de débit par IP et par numéro haché, `no-store`, pas d’identification des erreurs ni de données personnelles. Retourner numéro, date, statut, étapes effectivement franchies, prochaine étape si déterminée, devise/total et instantané de produits **sans nom, adresse, téléphone ni événements internes sensibles**. Pour accès facture client éventuel, même vérification mais document contenant ses propres données ; ne l’activer qu’après approbation. Le jeton est une donnée de type mot de passe : texte à copier/conserver, jamais dans une URL ou un code tiers. La perte du jeton exige une procédure de vérification hors bande et révocation/réémission par un administrateur autorisé ; la méthode et son coût éventuel restent à approuver. Pas de recherche par numéro seul.

## 7. API proposée

Toutes les routes sont versionnées, JSON sauf PDF ; schémas de validation stricts, limites de taille, UTF-8, erreurs uniformes (`400`, `401`, `403`, `404`, `409`, `422`, `429`, `503`), `request_id` sans donnée personnelle. Recherche d’ordre et filtres uniquement côté admin, pagination maximale ; mutations avec Bearer vérifié et `version`/clé d’idempotence selon le cas ; si une authentification par cookie est ajoutée, protection CSRF dédiée obligatoire. Le navigateur n’accède pas directement à la DB, à une clé service ou à un bucket privé.

| Méthode / route | Accès | Objet et garanties |
|---|---|---|
| `GET /api/v1/catalog`, `/categories`, `/content`, `/settings/public` | Public | Produits actifs et prix vérifiés uniquement, textes publiés, paramètres non sensibles ; aucune coordonnée non validée |
| `GET /api/v1/delivery/zones` | Public | Zones/tarifs actifs seulement, sans deviner ou créer de tarif |
| `POST /api/v1/orders` | Public limité | Commande COD avec transaction, anti-abus et idempotence ; jamais de total fourni accepté aveuglément |
| `POST /api/v1/tracking` | Public limité + jeton | Réponse minimale, non énumérable ; pas de PII ni cache |
| `POST /api/v1/tracking/invoice` | Jeton + politique activée | Flux PDF privé après vérification ; désactivé tant que non validé |
| Authentification et MFA | SDK navigateur ↔ Supabase Auth, hors `/api/v1` | Connexion, défi TOTP, refresh et logout gérés par le SDK ; chaque API admin vérifie le Bearer et le rôle serveur |
| `GET /api/v1/admin/dashboard` | `dashboard.read` | Agrégats selon définitions ci-dessus, permissions |
| `GET /api/v1/admin/orders`, `GET /admin/orders/:id` | `orders.read` | Recherche et détail protégés, PII minimale, pagination |
| `POST /api/v1/admin/orders/:id/status` | `orders.status` | Transition autorisée, version, historique et stock atomiques |
| `POST /api/v1/admin/orders/:id/payment-events` | `payments.record` | Événements COD, acteur, montant, raison et idempotence |
| `POST /api/v1/admin/orders/:id/invoices` ; `GET /admin/invoices/:id/pdf` | `invoices.issue` / `invoices.read` | Émission idempotente et téléchargement privé |
| `/api/v1/admin/products`, `/variants`, `/categories`, `/inventory` | permissions spécifiques catalogue/stock | CRUD contrôlé ; archivage au lieu de suppression des références historiques ; ajustement stock audité |
| `/api/v1/admin/media` | `media.write` | Upload limité, contrôle du contenu, publication contrôlée |
| `/api/v1/admin/customers` | `customers.read` | Informations et commandes, aucun accès à un rôle catalogue |
| `/api/v1/admin/content`, `/locales`, `/settings`, `/delivery-zones`, `/delivery-rates` | permissions spécifiques | Révisions, validation et publication ; paramètres incomplets clairement visibles |
| `/api/v1/admin/users`, `/roles`, `/audit` | `admins.manage` / `audit.read` | Invitations, désactivation, attributions, consultation audit ; réauthentification forte |

Les routes indiquées sont un contrat cible, pas des endpoints existants. Ajouter tests sur priorité des rewrites, autorisations de chaque méthode et absence de fuite entre sessions.

## 8. Images et factures PDF

**Images :** bucket distinct pour fichiers publics ; chargement uniquement par admin autorisé. Contrôler taille maximale (proposition 5 Mo), nombre de pixels, signature et décodage réel, formats JPEG/PNG/WebP autorisés, rejet SVG/scripts et polyglottes ; réencoder et retirer EXIF, nommer par identifiant aléatoire, vérifier les droits sur images existantes. Quarantaine privée jusqu’au contrôle, puis publication vers emplacement public à nom unique. Limiter l’upload au plafond de la plateforme ; pour fichiers au-delà, uploads directs signés uniquement si le contrôle de contenu avant publication reste assuré. CORS restrictive ; listing privé. Images publiques ne peuvent pas être rendues secrètes par URL obscure.

**Factures :** bucket privé séparé ; clé d’objet unique, jamais réutilisée. La route admin vérifie chaque téléchargement et transmet le flux `application/pdf`, `Content-Disposition: attachment`, `no-store`, sans URL signée durable. Pas de fichiers sur disque local comme stockage définitif. Snapshots incluent identité commerciale validée, client, produits, quantités, prix, totaux, devise/échelle, référence commande, COD et statut paiement **à l’émission**, langue et version de modèle. Une mise à jour ultérieure du paiement ne modifie pas le PDF ; le statut courant apparaît dans l’administration ou un justificatif distinct. Correction ou avoir par nouveau document lié, jamais écrasement silencieux.

**Atomicité PDF/DB :** l’émission commence par une transaction verrouillant la commande et réservant un numéro unique, en état `pending`, avec snapshot figé et clé d’idempotence ; rendu et écriture du fichier privé à clé déterministe unique puis contrôle hash/taille ; seconde transaction passe à `issued` seulement si l’objet est confirmé, avec événement d’audit. En cas de panne, reprise idempotente et réconciliation des `pending`/objets orphelins, sans double émission ni récupération d’un numéro pour une autre commande. Pas de téléchargement comme facture émise avant validation finale. Pas de suppression ou remplacement de l’objet émis par le compte de fonctionnement normal ; conservation indépendante protégée contre modification et restrictions d’accès ; l’immuabilité absolue dépend des droits fournisseur et d’une éventuelle offre WORM à valider.

**Moteur :** preuve de faisabilité **à réaliser seulement après validation de cette révision**, avant toute implémentation du système complet, proposée avec HTML/CSS imprimable, police arabe intégrable sous licence vérifiée et Chromium headless compatible Vercel (`playwright-core` + binaire compatible, versions figées). Vérifier shaping, bidi, alignement RTL, chiffres, retour à la ligne, pagination et impression en arabe, avec possibilité d’autres langues ; tester limites de taille des fonctions, mémoire, démarrage et timeout. Si incompatible ou trop coûteux, comparer moteur PDF alternatif gérant réellement Arabic shaping/RTL ; aucune émission avant ces essais. Aucune information fiscale inventée ; modèle d’essai explicitement marqué « démonstration — non commercial », documents finaux interdits sans validation des champs requis.

### Preuve de faisabilité PDF : protocole et critères de décision

**Statut : non commencée, aucun PDF généré.** Après validation explicite, réaliser d’abord une expérimentation locale isolée, sans Supabase distant ni service payant. Utiliser uniquement des exemples fictifs portant un filigrane « DÉMONSTRATION — NON COMMERCIAL » : texte arabe et mélange arabe/latin, quantités, totaux sans présenter de tarif commercial réel, adresses fictives clairement étiquetées ; aucun logo, numéro fiscal ou identité commerciale inventé. Tester une police arabe libre avec licence conservée et un modèle HTML imprimable, via Chromium headless ; épingler les versions et documenter les dépendances/licences. Ne pas créer de système de facturation ni exposer de route publique durant la preuve.

- Cas : une page A4 et plusieurs pages, colonnes de nombres, caractères arabes liés, voyelles, mots mixtes, longues chaînes, RTL/LTR et sauts de lignes ; comparer rendu écran et impression à un PDF de référence inspecté manuellement par une personne lisant l’arabe. Vérifier texte extractible, ordre de lecture/bidi, absence de glyphes manquants, pagination sans troncature et police embarquée ; conserver preuves et résultat des commandes réellement exécutées.
- Mesurer taille des dépendances, mémoire, temps de démarrage et génération en local, puis **seulement après autorisation séparée d’une prévisualisation** tester le même paquet sur Vercel et vérifier ses limites Node/fonctions actuelles, sans cible production ni dépenses. Local réussi ≠ compatibilité Vercel démontrée. Le résultat doit inclure mesures, versions et causes d’échec ; si impossible en prévisualisation gratuite ou non autorisée, la compatibilité reste inconnue et le système complet est bloqué.
- Critères d’acceptation : arabe lisible et correctement joint/ordonné, chiffres et colonnes corrects, A4 multipages sans texte manquant, caractères extractibles, résultats reproductibles, licences acceptables et faisabilité Vercel mesurée. En échec, comparer une autre bibliothèque ou un autre moteur avec prise en charge réelle du shaping/RTL, puis redemander validation. Une preuve réussie ne valide ni le contenu légal, ni l’émission d’une facture commerciale.

## 9. Sauvegarde, restauration et exploitation

- **Supabase Free n’inclut pas de sauvegardes automatiques** : aucune promesse de rétention, PITR, RPO ou RTO fournisseur. La préproduction ne contient que des données fictives et peut être indisponible ou mise en pause après inactivité ; elle ne constitue pas une sauvegarde. Des exports manuels pourront être faits après la création approuvée du projet, vers un stockage local sécurisé, chiffré, hors dépôt et à accès restreint, avec copie séparée des objets et manifeste horodaté ; aucun service supplémentaire n’est créé maintenant. Ne jamais verser un export dans Git, CI public ou stockage public.
- Exporter schéma, données et rôles selon le [guide Supabase CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore) ; capturer séparément les objets Storage, leurs métadonnées et checksums, configurations Auth/Storage, politiques, versions de migrations et réglages non secrets. Les exports ne contiennent pas forcément les configurations, clés ou mots de passe des rôles ; inventorier et conserver les secrets séparément hors dépôt. Les [backups DB n’incluent pas les objets](https://supabase.com/docs/guides/platform/backups). Ne pas supposer la cohérence parfaite entre DB et objets pendant des écritures : mettre les écritures en pause lors de l’export, identifier un point de référence et rapprocher métadonnées/objets et hashes, sinon signaler la limite.
- **Exercice local après validation** : ne restaurer que dans une cible jetable explicitement identifiée, pas le projet distant existant. Exporter un jeu fictif, restaurer schéma/données, droits et objets ; vérifier les comptes/tests Auth, permissions, migrations, lignes de commande, événements, stock et hashes fichiers. Tester une clé de déchiffrement perdue et une copie absente : échec clair. Documenter durée, date du dernier export et perte observable. Ne jamais utiliser `db reset --remote`, `--linked` ou `--db-url` vers une cible distante ; ne pas écraser des données importantes.
- Pour la future production, avant sa création : décider et financer seulement après nouvelle autorisation un dispositif de sauvegarde indépendante, chiffrée et vérifiée, les conditions de rétention, objectifs RPO/RTO et restauration ; les objectifs envisagés auparavant (24 h/4 h) restent des **cibles à discuter, non garanties**. Une restauration doit d’abord viser une cible isolée et faire l’objet d’un accord préalable ; pas de restauration destructive sur production. [Workflow local Supabase](https://supabase.com/docs/guides/local-development/cli-workflows).
- Surveiller quotas, indisponibilités, échecs d’export et accès. Aucun système ou sauvegarde réelle n’a été créé ni testé dans cette étape.

## 10. Environnements et variables

| Environnement | Données et services | Règles |
|---|---|---|
| Développement | PostgreSQL/Supabase local sous conteneur, stockage et Auth locaux, boîte mail locale ; données explicitement fictives | Secrets locaux non versionnés ; pas d’appel à la production ; compatible développement hors services payants une fois outils disponibles |
| Préproduction | **Un seul projet Supabase Free** futur, avec Auth et stockage du même projet ; uniquement données fictives | Création après validation de cette révision et autorisation de création ; toutes previews autorisées utilisent uniquement cette cible, jamais de PII ni clone de production |
| Production | Aucun projet ni ressource de production créée maintenant ; séparation future complète | Autorisation distincte nécessaire pour création, dépenses éventuelles, migrations, déploiement et mise en vente |

Un projet Free unique suffit au périmètre de test distant demandé ; il n’existe pas de deuxième projet distant tant que la production n’est pas explicitement autorisée. Vercel doit isoler les variables Development / Preview / Production ; aucune preview ne reçoit de valeur de production. Vérifier les protections d’accès aux previews, leur facturation et l’absence de création automatique de ressources avant tout push ou déploiement. Les tests locaux doivent être possibles sans provisionnement distant. Aucune donnée réelle en démonstration.

| Nom indicatif | Où / fonction | Sensibilité |
|---|---|---|
| `DATABASE_URL` | serveur runtime, URL poolée par environnement | secret |
| `DATABASE_MIGRATION_URL` | job de migration approuvé, accès séparé | secret ; jamais client ni runtime si inutile |
| `SUPABASE_URL` | serveur, point d’accès par environnement | non secret mais configuration interne |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | navigateur pour Supabase Auth | publiques par nature ; ne donnent aucune permission métier, distinctes par environnement |
| `SUPABASE_SECRET_KEY` | serveur uniquement si API d’administration Auth/Storage requises | secret privilégié, contourne RLS ; éviter son usage si possible |
| `RATE_LIMIT_HASH_KEY` | serveur ; HMAC des identifiants de limitation si retenu | secret séparé ; aucune clé de chiffrement BFF requise dans l’option retenue |
| `APP_ORIGIN` | serveur ; origine exacte, contrôles d’origine et liens | non secret, différent par environnement |
| `STORAGE_PUBLIC_BUCKET`, `STORAGE_PRIVATE_BUCKET` | serveur | noms non secrets, isolation par projet |
| `RATE_LIMIT_*` | serveur ; seuils et éventuellement URL/jeton Redis | seuils non secrets ; jeton/URL d’un Redis privé secrets |
| `SMTP_*` | configuration privée Supabase Auth / fournisseur SMTP | secrets dans gestionnaire fournisseur, pas dans Vite ; choix et coût en attente |
| `BACKUP_*` / clés de chiffrement | job indépendant, pas fonctions publiques | secrets hors dépôt, rotation et restauration documentées |
| `VITE_*` | uniquement valeurs explicitement publiques si réellement nécessaires | toujours exposées au navigateur, jamais de secrets |

Ne pas définir ces variables dès maintenant. Les noms sont un contrat envisagé et seront finalisés lors de l’implémentation. Les fonctions serveur peuvent utiliser d’autres variables selon les SDK retenus. Gestionnaire de secrets des plateformes, restriction d’accès, rotation après incident, absence dans logs/PR et contrôle automatisé de secrets avant commit.

## 11. Stratégie de tests et migration

### Tests requis avant vente

- **Unitaires :** montants entiers, devise/échelle, règles de prix/livraison, états et transitions invalides, solde COD et retours, contenu échappé, permissions. Cas limites et dépassements.
- **Intégration avec vrai PostgreSQL isolé :** création COD durable, prix côté serveur, zone absente refusée, stock insuffisant, deux acheteurs pour le dernier article, retrys/idempotence concurrents, rollback sur erreurs, mouvements de stock et annulations répétées, historique et acteur, paiement non lié à la livraison, retours/contrôle, snapshots immuables. Jeux de test identifiés, aucun serveur externe réel requis en CI.
- **Sécurité/API :** login, MFA et révocation, routes et permissions par rôle, CSRF, injection SQL, XSS, téléchargement privé et uploads malveillants, suivi sans jeton ou avec jeton d’autrui, énumération, brute force/limites partagées, absence de PII dans logs/cache, JWT expiré/révoqué, pas de secrets dans les bundles, `no-store`, séparation des environnements. Tester la défaillance du limiteur/fournisseur et l’échec fermé. Exécuter les audits de dépendances et des migrations ; aucun test intrusif contre un fournisseur sans autorisation.
- **PDF :** vérifier type et contenu issus du vrai moteur, snapshots, numéros uniques et tests d’échec/reprise ; inspection visuelle arabe/RTL, typographie, pagination, impression, accentuation ; intégrité/hash et impossibilité d’écrasement, état de paiement figé à l’émission.
- **Interface et persistance :** Playwright navigateur réel sur mobile et desktop, arabe/RTL et autre langue existante, achat COD, état indisponible, parcours de suivi privé, panneau protégé, modification d’un titre, actualisation et persistance, navigation profonde ; tests d’accessibilité de base. Tester également lenteur/échec réseau, retour arrière et double clic.
- **Système :** TypeScript, lint, build Vite/Node et tests à chaque PR ; simulation de montée de version et rollback *sans perte* sur DB jetable ; test de sauvegarde/restauration et contrôle manuel ; mesurer RPO/RTO. Vérifications Vercel de préproduction sous les limites autorisées ; tests de charge uniquement après accord. Aucun de ces tests futurs n’est déclaré réussi aujourd’hui.

### Matrice détaillée des tests de sécurité et cohérence

À exécuter avec PostgreSQL/Supabase **locaux isolés** et clients fictifs ; les contrôles qui dépendent de la plateforme distante seront répétés dans l’unique projet Free après autorisation. Pour chaque cas, vérifier code HTTP, état DB avant/après, événements attendus, logs expurgés et absence de données d’autrui. Les codes ci-dessous sont des cibles de contrat, pas des résultats constatés.

| Domaine et scénario | Résultat attendu / invariant |
|---|---|
| Commande : prix, total, frais ou mode de paiement manipulés ; produit désactivé, quantité négative, fractionnaire, excessive ou doublons | `400/422` ou `409` selon contrat ; recalcul serveur exclusivement ; COD seul ; aucune écriture partielle, aucun stock modifié ; doublons normalisés ou rejetés selon règle documentée |
| Commande : frais/zone absents, devise non validée, livraison inactive, checkout désactivé | Refus explicite ; aucun zéro implicite ni commande enregistrée ; préproduction utilise des tarifs **fictifs étiquetés** uniquement |
| Commande : changement de prix, zone ou disponibilité après affichage | Conflit `409`, aucun prélèvement stock ni commande ; nouvelle confirmation explicite ; version catalogue/tarif comparée au serveur, sans accepter un montant client comme vérité |
| Commande : injection SQL, taille de corps excessive, Unicode malformé, XSS dans nom/adresse | Validation bornée, requêtes paramétrées, sortie échappée ; refus si hors limites ; aucun script exécuté en admin ou PDF et aucun log sensible |
| Idempotence : deux requêtes simultanées identiques, timeout après commit puis retry | Une commande, une réservation et un historique initial au plus ; même clé/empreinte → même référence ; même clé/données différentes → `409` ; pas de jeton ou PII dans réponse/cache/logs non prévus |
| Stock : deux acheteurs pour la dernière unité ; annulation/expédition simultanées ; deadlock/timeout DB | Une seule réservation possible ; contraintes `0 ≤ reserved ≤ on_hand` toujours vérifiées ; annulation et expédition mutuellement exclusives sous verrou ; transaction perdante intégralement annulée et retentable de façon idempotente |
| Stock : annulation répétée ; refus après expédition ; retour partiel ou répété | Une libération au maximum ; pas de réintégration avant inspection ; aucun double mouvement ; retour partiel bloqué tant que sa politique n’est pas conçue et validée |
| Suivi : numéro valide seul, jeton absent/incorrect, jeton A sur commande B, jeton révoqué | Aucune donnée de commande ; réponse uniforme et non énumérable ; pas de fuite des coordonnées, messages internes, cookies ni PII ; `no-store` |
| Suivi : jeton correct | Uniquement numéro, date, étapes autorisées, montant et résumé ; aucune adresse ni téléphone ; confirmation que les références et jetons ne sont pas copiés dans URL, referrer, journaux ou analytics |
| Anti-abus : essais répétés répartis sur plusieurs instances, limitation indisponible | Compteurs partagés et contrôles en amont effectifs ; `429` sans révéler l’existence d’une commande ; en panne du limiteur, écritures et suivi privé échouent fermés (`503`) ; tester séparément l’endpoint Auth public et ses limites natives |
| Admin : anonyme, JWT expiré, contrefait, mauvaise audience/issuer/signature, `aal1` sans TOTP | Aucune lecture ou mutation ; `401/403` selon contrat ; aucun accès direct aux tables privées/Storage via rôle public ou clé publiable |
| Admin : utilisateur désactivé, rôle retiré, session déconnectée/révoquée mais JWT non expiré | Rejet de la requête suivante pour désactivation/rôle via DB ; vérifier avec Auth le comportement effectif d’une session déconnectée et **bloquer la mise en production si le délai réel de révocation est inacceptable** |
| Rôles : matrice `owner`, `manager`, `fulfillment`, `catalog_editor` sur chaque route/méthode | Refus `403` pour chaque permission absente, notamment PII pour `catalog_editor`, encaissement et facture pour `fulfillment`, gestion de rôles pour non-owner ; tests de lecture comme d’écriture et interdiction d’escalade |
| Administration : suppression dernier propriétaire, création rôle ou retrait MFA par acteur non autorisé | Refus ; aucune modification de rôle/sécurité ; action sensible autorisée uniquement après vérification forte et audit |
| Admin simultané : deux clients, refresh, cache ou variable globale | Aucune fuite croisée, `no-store` y compris erreurs ; un client SDK créé par requête ; changement de permission visible sur requête suivante |
| Fichiers/factures : utilisateur sans droit, token de suivi étranger, upload SVG/polyglotte, clé d’objet devinée | `403/404`, bucket privé inaccessible directement, validation et réencodage des images, aucun fichier publié si contrôle échoue |
| Crash : entre validation et commit, entre réservation et historique, entre écriture PDF et finalisation | Transaction annulée ou entièrement validée ; pas de stock/commande orphelin ; PDF `pending` non téléchargeable, reprise idempotente et réconciliation ; pas d’affirmation de succès avant commit |

### Cohérence migrations, transactions et sauvegardes

- **Source unique** : fichiers SQL horodatés sous `supabase/migrations/`, séquence figée et revue ; `supabase_migrations.schema_migrations` est l’historique du CLI. Pas d’édition de migrations déjà appliquées : nouvelle migration additive. Contrôler les fichiers, versions et permissions dans Git/CI, comparer historique appliqué et attendu avant toute action distante. Toute différence ou ambiguïté stoppe la procédure ; pas de réparation automatique d’historique.
- **Déploiement extensible** : concevoir `expand → backfill contrôlé → vérification → bascule → contract`, contrat destructif seulement avec validation distincte, sauvegarde vérifiée et plan de retour. Tester ancienne/nouvelle version de l’application contre schéma intermédiaire, absence de perte d’écritures et restauration sur une DB jetable. Un rollback du code n’annule pas les données/migrations ; appliquer une migration corrective additive ou restaurer seulement après accord, jamais supposer qu’un `down` est sans perte. Garder les référentiels produits et instantanés de commande même après archivage.
- **Transactions** : création de commande et réservation, changement de statut et mouvement stock, encaissement et événement doivent chacun être atomiques dans une seule transaction DB ; ordonner les verrous, clé unique d’opération, contraintes en DB et version optimiste. En cas de deadlock/erreur sérialisable : rollback, retry borné et même clé d’idempotence. La base et le stockage PDF n’offrent pas de transaction commune : protocole `pending → issued`, reprise et réconciliation comme section 8, sans promesse d’atomicité inter-services.
- **Sauvegardes** : effectuer une sauvegarde vérifiée **avant** toute migration distante autorisée, même en préproduction, conserver objet et configuration séparément et tester sur cible locale fictive. Exports successifs DB/objets non atomiques sans gel des écritures ; rapprocher manifeste et hashes. Ne jamais réinitialiser ou supprimer une base distante sans validation spécifique. Aucun test de migration, transaction ou restauration n’a été exécuté pour cette proposition.

### Migration du catalogue, sans données inventées

1. Inventorier `src/lib/data.ts`, les huit produits, cinq catégories de filtre, quatre collections, traductions, 10 images et tous textes dispersés dans `App.tsx`. Conserver sources et identité visuelle ; conserver `legacy_id` et provenance ; inventaire séparé des textes/avis et coordonnées non vérifiés. Les données existantes ne sont pas la preuve de leur exactitude.
2. Générer plus tard un import **idempotent, versionné, en brouillon** dans une DB locale ou de préproduction ; produire un rapport de correspondance et de différences, sans écraser les modifications administrateur. Produit/variante non publiés ; 50 et 100 ml conservés comme variantes candidates mais sans supposer qu’elles sont commercialisables, et 50 ml jamais calculé à 70 % pour la vente. Les valeurs USD actuelles peuvent être conservées dans un registre de provenance non vendable, jamais interprétées comme LYD.
3. Faire valider par le propriétaire noms, langues, description, disponibilité, photos/droits, variantes, prix dans la devise retenue, stocks, catégories et contenus. Saisir les vrais tarifs et frais sans conversion automatique. Ne publier que les éléments validés. Tant que le schéma est incomplet, le site reste démonstratif et checkout verrouillé.
4. Réaliser des migrations additives et réversibles dans un environnement isolé, contrôles d’intégrité et sauvegarde préalable ; ne jamais lancer de migration destructive ou supprimer des données distantes sans validation explicite. Phase de bascule : comparer l’affichage de l’API avec l’existant, tester, activer lecture dynamique, garder la possibilité de revenir au frontend précédent ; ne pas écraser la production ou réaliser de déploiement sans accord.

## 12. Risques et décisions à valider

1. **Fournisseur et budget :** Supabase Free est choisi pour le seul futur projet de tests/préproduction ; 0 $ de dépenses autorisées. Vercel et production commerciale restent à évaluer et à autoriser séparément, sans changement automatique de plan.
2. **Protection des données :** région, transferts internationaux, fournisseurs, stockage de sauvegarde, rétention et accès à décider avec conseil compétent. En particulier, le choix d’une région n’équivaut pas à une conformité juridique. Conditions Vercel Hobby/essai Pro concernant le traitement des contenus à examiner avant toute donnée réelle.
3. **Facturation :** liste des informations requises, format et numérotation, validité locale, correction/avoir et langue : validation par propriétaire et conseil ; aucune facture définitive avant.
4. **Livraison et opérations :** zones, prix, règles d’expédition, retours partiels, responsabilités, SLA, langue et procédure de récupération du jeton ; aucune valeur par défaut inventée.
5. **RPO/RTO :** Free ne fournit pas de backup automatique ; valider la perte acceptable et un dispositif de sauvegarde/restauration pour la future production avant toute dépense ou création de cible.
6. **Sécurité :** propriétaire initial, utilisateurs et rôles, méthode de récupération MFA, fournisseur SMTP, seuils anti-abus, contrôle des objets et droit d’accès aux clients. Vérifier que fournisseur d’identité, réseau, email et paiement des services sont accessibles depuis la Libye.
7. **Vente :** valider les données catalogue, prix en LYD ou autre devise, stocks et tous les textes, puis autoriser explicitement la mise en service après tests. Ne pas assimiler cette proposition à un système développé ou à une validation de conformité.

**Suite proposée après validation expresse :** réaliser d’abord la preuve PDF locale, puis concevoir les migrations additives et développer les tests/backend localement selon l’ordre approuvé. La création de l’unique projet Free de préproduction et toute prévisualisation distante nécessitent une autorisation préalable ; toute dépense, production ou fusion nécessite une autorisation distincte. Rien n’est implémenté dans cette étape.
