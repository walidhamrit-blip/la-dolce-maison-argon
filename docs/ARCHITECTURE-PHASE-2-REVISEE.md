> **Mise à jour Mission 10 — sans stock :** ce document conserve ses constats et propositions historiques. Toutes les prescriptions de gestion, vérification, disponibilité calculée, réservation, décrément ou restitution de stock sont remplacées par la décision propriétaire : aucun module ni contrôle de stock en V1. Voir [MISSION-10-SANS-STOCK.md](MISSION-10-SANS-STOCK.md). Les autres protections restent à appliquer.

# La Dolce Maison — Proposition d’architecture Phase 2 révisée

**Statut : document de décision, à soumettre au propriétaire et à la revue indépendante ; pas d’autorisation de développement, de migration distante ou de mise en ligne.** Date de référence : 9 décembre 2026. Budget actuellement autorisé : **0 USD**.

Cette version corrige la proposition historique `docs/ARCHITECTURE-PHASE-2.md` lorsque celle-ci préconise Vercel, le PDF serveur, les remboursements, des rôles avancés ou un périmètre plus large. Le document historique reste conservé pour traçabilité ; il ne constitue pas l’architecture ou le périmètre approuvés. Le présent document ne modifie ni configuration, ni code, ni service.

## 1. Décisions conservées

| Sujet | Décision déjà retenue / contrainte |
|---|---|
| Produit | Boutique simple, administrable manuellement ; préservation du design et des contenus existants. Catalogue, catégories, photos, descriptions, variantes, prix, stocks, panier, zones de livraison et commandes. |
| Architecture de référence | React/Vite sur **Cloudflare Workers Static Assets**, future API Workers, Supabase PostgreSQL/Auth ; Storage uniquement si nécessaire. Le passage à Vercel n’est pas décidé. |
| Environnements | Local avec données fictives ; un seul projet Supabase Free distant de test/préproduction envisagé **après autorisation distincte**. Une production séparée requiert aussi une autorisation distincte. Aucun service n’est créé ici. |
| Budget | Aucun abonnement, mise à niveau, paiement ou dépense autorisé. Le zéro dépense maintenant ne garantit ni disponibilité, ni prix zéro durable pour une vente réelle. |
| Commerce | Paiement à la livraison uniquement. Checkout désactivé tant que les paramètres commerciaux, les contrôles et l’ouverture ne sont pas validés. Aucune confirmation de commande avant écriture réelle. |
| Données | Tripoli, Libye et LYD sont des propositions modifiables, pas des valeurs imposées. Prix, stocks, frais, coordonnées et mentions ne sont pas inventés. Les langues et traductions restent à valider. |
| Sécurité | Calcul serveur, stock transactionnel, idempotence, MFA et autorisations serveur, historique immuable, suivi par secret, sauvegarde et restauration effectivement testées avant ouverture. |
| Gouvernance | Revue indépendante, validation de chaque étape importante. Aucun push non autorisé, aucune fusion vers `main` ni déploiement sans validation humaine distincte. Avant toute fusion, vérifier les déclenchements de déploiement effectifs. |

## 2. État réel du dépôt

- Le frontend React/Vite conserve son catalogue historique ; les valeurs affichées ne sont pas validées pour la vente. Le panier est en mémoire et le checkout reste désactivé.
- `wrangler.jsonc` et `worker/index.ts` préparent localement Workers/Static Assets. `/api`, `/api/` et `/api/*` répondent actuellement `503` : il n’existe pas d’API de commande, de catalogue dynamique ou d’administration opérationnelle.
- `vercel.json` contient une configuration d’installation préexistante. Sa présence **ne prouve pas** l’existence, le plan ou les réglages d’un service Vercel ni un déploiement automatique ; aucun compte n’a été inspecté dans cette mission.
- La migration SQL est une proposition **locale non appliquée à Supabase**. Les vérifications PGlite simulent les rôles et Auth ; elles ne valident ni PostgREST, ni MFA réel, ni concurrence PostgreSQL réelle. La validation définitive du Jour 1 reste soumise à revue indépendante.
- Aucun compte administrateur, secret de suivi, commande réelle, sauvegarde opérationnelle ou restauration n’a été créé ou exécuté. Ne pas présenter les protections préparatoires comme des fonctionnalités finies.

## 3. Cloudflare Workers et Vercel Functions : comparaison objective

| Critère | Cloudflare Workers + Static Assets | Vercel : statique + Functions | Conséquence pour ce projet |
|---|---|---|---|
| Position actuelle | Architecture de référence approuvée ; routage local préparé. | Alternative hypothétique ; `vercel.json` existant mais aucune API Vercel implémentée. | Ne pas basculer ni supprimer les fichiers existants sans décision et revue. |
| Runtime | Modèle Workers/Web APIs ; compatibilité Node partielle selon API et dépendance. La compatibilité n’est pas une garantie de fonctionnement de chaque bibliothèque. | Functions Node.js, couverture Node plus directe ; limites propres au runtime et à la taille des requêtes. | Tester le pilote DB, crypto, Auth et les dépendances dans le runtime choisi ; ne pas supposer qu’un paquet Node est automatiquement portable. |
| Coût initial et usage commercial | Offre Workers Free à quotas ; les assets servis directement ont une tarification distincte des requêtes qui exécutent le Worker. Vérifier conditions et éligibilité de l’usage envisagé. | Hobby est gratuit dans ses limites, **mais les conditions Vercel réservent Hobby à un usage personnel ou non commercial**. | Les deux peuvent servir à des essais gratuits admissibles ; Vercel Hobby ne doit pas être présenté comme une solution gratuite autorisée pour une boutique commerciale. Aucune montée en gamme n’est autorisée. |
| Limites / disponibilité | Free : 100 000 requêtes Workers/jour et 10 ms CPU par requête selon la documentation consultée ; les appels réseau ne comptent pas comme CPU. Les requêtes API forçant le Worker consomment ce quota. | Hobby : limites de ressources et de durée documentées ; l’usage inclus peut être suspendu en cas de dépassement. | Mesurer CPU, latence et charge réalistes ; prévoir échec fermé et messages d’indisponibilité. Un quota gratuit n’est ni SLA ni garantie de continuité. |
| Routage SPA / API | `run_worker_first` pour `/api` et `/api/*` avant fallback SPA ; configuration préparée et testée localement. | Il faudrait concevoir et tester les règles Vercel pour que `/api` et ses sous-chemins ne deviennent jamais du HTML SPA. | Tests de routes et erreurs JSON requis sur la plateforme finalement autorisée. |
| Déploiement | Une connexion Git Workers Builds peut construire et déployer automatiquement une branche configurée. | L’intégration Git et les previews dépendent du projet et de ses réglages ; ils ne sont pas connus ici. | Contrôler les deux chaînes avant tout push, fusion ou promotion ; préproduction isolée, aucun secret de production dans les previews. |
| Base et sécurité | Supabase commun aux deux options ; connexion et compatibilité Workers à valider, transactions côté base. | Supabase commun aux deux options ; connexion serverless/pooler Node à valider. | Le choix d’hébergement ne remplace ni RLS, ni transactions, ni contrôle d’accès serveur. |
| Données / confidentialité | Examiner régions, journaux, sous-traitants et conditions applicables avant données réelles. | Examiner les mêmes sujets ; les conditions Hobby/trial Pro prévoient notamment un usage possible du contenu pour l’entraînement de modèles et un mécanisme d’opposition. | Aucun jugement de conformité n’est présumé ; vérifier les termes et réglages avec le propriétaire avant données réelles. |

Références officielles consultées : limites Workers [1](https://developers.cloudflare.com/workers/platform/limits/), tarification Workers et assets [2](https://developers.cloudflare.com/workers/platform/pricing/), [compatibilité Node Workers](https://developers.cloudflare.com/workers/runtime-apis/nodejs/), limites Vercel Functions [2](https://vercel.com/docs/functions/limitations), offre Hobby [3](https://vercel.com/docs/plans/hobby) et [conditions Vercel, sections contenu et Hobby](https://vercel.com/legal/terms). Quotas et conditions peuvent évoluer : les revérifier avant toute décision. Aucun fournisseur n’a été contacté pour un engagement contractuel.

### Conséquences d’un éventuel changement Cloudflare → Vercel

Ce scénario est **une analyse, pas une recommandation autorisée ni une action prévue** :

1. Reconcevoir l’entrée API et les réécritures Vercel, ainsi que l’interface entre code métier et runtime ; retester `/api`, `/api/*`, les chemins inconnus et le fallback SPA. La configuration Worker actuelle ne devient pas automatiquement une Function Vercel.
2. Revalider accès Supabase, traitement des secrets, CORS/CSRF selon le modèle de session, protection anti-abus, logs, limites, isolation des previews et versions Node. Ne jamais placer de secret dans `VITE_`, `NEXT_PUBLIC_` ou un bundle client.
3. Vérifier la chaîne GitHub → Vercel et les éventuelles intégrations Cloudflare : un push ou une fusion pourrait déclencher une publication selon leur configuration. Ne rien connecter ni modifier dans cette mission.
4. Préparer des tests de non-régression et un retour arrière applicatif. Un retour arrière du frontend/API ne rétablit pas automatiquement l’état de la base ; une restauration de DB ancienne peut perdre des commandes plus récentes.
5. Vérifier conditions d’usage commercial, coût complet, quotas, stockage et consentements applicables. Si Vercel impose un plan payant pour l’usage retenu, **l’alternative ne peut pas être adoptée sous le budget actuel** ; aucune dépense n’est implicite.

## 4. Périmètre de la première livraison

### Inclus après validations et développement autorisés

- Catalogue et catégories dynamiques ; photos, textes, prix, variantes et disponibilité ; panier et livraison.
- Commande contre paiement à la livraison, confirmation seulement après transaction serveur réelle.
- Administration manuelle des produits, catégories, photos, prix, stocks, commandes et zones de livraison ; pas de gestion avancée des employés.
- Numéro de commande unique, historique de statuts et suivi protégé par numéro plus secret imprévisible.

### Exclus de la première livraison

ERP, caisse, comptabilité, chiffre d’affaires/statistiques financières avancées, graphiques, fidélité, automatisations marketing, SMS, paiement en ligne, gestion des remboursements, retours partiels et états supplémentaires non approuvés. La facture commerciale PDF et sa génération serveur sont hors périmètre tant que les exigences légales ne sont pas confirmées. Le reçu imprimable est également reporté hors première livraison. Aucune règle fiscale ni identité commerciale n’est inventée.

## 5. Commandes, paiement et stock : règles approuvées

### Transitions de commande

| État actuel | État suivant autorisé |
|---|---|
| `pending` | `confirmed` ou `cancelled` |
| `confirmed` | `preparing` ou `cancelled` |
| `preparing` | `shipped` ou `cancelled` |
| `shipped` | `delivered` |
| `delivered` | Aucun changement vers un autre état prévu |
| `cancelled` | Aucun changement vers un autre état prévu |

Une commande payée ne peut pas être annulée. Pas d’annulation depuis `shipped` ou `delivered`, ni de réouverture d’une commande annulée. Les demandes de retour, remboursement ou exception ne sont pas modélisées par de nouveaux statuts dans cette version ; elles nécessitent une décision séparée.

### Paiement distinct de la livraison

- Création : `pending` / `unpaid`.
- `unpaid → paid` seulement après vérification manuelle et attestation par un administrateur autorisé. `delivered` ne signifie pas automatiquement `paid` ; le paiement peut être vérifié indépendamment de la livraison, sauf si la commande est annulée.
- `paid → unpaid` seulement comme **correction administrative motivée**, avec identité et justification dans l’historique ; ce changement ne représente pas un remboursement.
- Une commande annulée ne peut pas être marquée payée. Les changements non autorisés sont refusés côté serveur et journalisés dans la même transaction lorsqu’ils réussissent.

L’attestation administrative n’est pas une preuve indépendante de paiement. L’historique est append-only pour les rôles applicatifs ; un propriétaire ou superutilisateur de base peut techniquement modifier des privilèges/triggers. La protection opérationnelle des accès privilégiés et la conservation restent indispensables.

### Contrat de la future transaction de commande

1. Rejeter les prix, frais et totaux du navigateur comme source de vérité. Relire produits, variantes actives, quantités, stock, devise et zone/frais autorisés côté base ; une zone manquante n’équivaut pas à une livraison gratuite.
2. Recalculer chaque ligne, sous-total, frais et total en unités mineures entières, avec limites et validation de devise/exposant. Créer un instantané versionné immuable comprenant identifiants et libellés produits/variantes, quantités, prix unitaires et lignes, devise, mode/zone/frais, sous-total, total et date.
3. Dans une transaction DB unique, verrouiller ou décrémenter conditionnellement le stock, insérer commande et historique et enregistrer l’idempotence. Deux acheteurs pour la dernière unité ne doivent pas pouvoir acheter deux fois. Sur erreur, tout est annulé ; pas de confirmation avant commit.
4. Une même clé d’idempotence et même empreinte ne doivent pas produire une deuxième commande ; une clé réutilisée pour une requête différente doit être refusée. Concevoir la récupération sûre du secret après un timeout sans le stocker en clair.
5. Une annulation autorisée doit remettre le stock en cohérence **au plus une fois et transactionnellement**. Le mécanisme précis et ses tests concurrents restent à concevoir avant ouverture ; aucune fonction de retour ou remboursement n’est ajoutée.

Ces règles sont le contrat cible. La validation SQL actuelle ne valide que la forme de certains champs et n’exécute pas ces étapes.

## 6. Authentification, accès et suivi

- Admin : création initiale explicite par opérateur de confiance après autorisation, jamais par simple inscription publique. MFA obligatoire ; vérifier côté serveur le jeton, l’identité, l’appartenance active, le niveau d’assurance et les autorisations à chaque opération sensible. Tester réellement la révocation et la récupération MFA.
- Appliquer RLS, grants minimaux et contrôle serveur. `anon` et les utilisateurs `authenticated` non administrateurs ne doivent pas lire les coordonnées clients ni le stock exact. L’administrateur autorisé n’accède qu’aux données nécessaires ; la lecture du stock exact passe par le contrôle admin/MFA, pas par une table publique. Vérifier les appartenances de rôles, les grants hérités et les défauts de privilèges dans le projet cible. `service_role` contourne RLS et ne doit jamais être exposé au client.
- Secret de suivi : valeur aléatoire robuste et imprévisible, empreinte stockée plutôt que secret en clair, contrôle constant et réponse limitée à la commande concernée. Éviter secret et coordonnées dans URL, journaux, analytics et cache ; réponses uniformes et limitation d’abus partagée. Le mécanisme, la transmission et la récupération du secret restent à concevoir et tester ; aucune route de suivi n’existe.
- Valider et borner les entrées, protéger contre XSS et injections, limiter les tentatives et les requêtes abusives, préserver les données personnelles. Si les sessions utilisent des cookies, définir et tester les protections CSRF ; ne pas supposer qu’un hébergement les fournit automatiquement.

## 7. Sauvegarde, restauration et retour arrière

Supabase recommande aux projets Free des exports réguliers hors site ; les sauvegardes DB ne contiennent pas les objets Storage ([documentation Supabase](https://supabase.com/docs/guides/platform/backups)). Les projets Free peuvent aussi être mis en pause en cas de faible activité [1](https://supabase.com/docs/guides/platform/free-project-pausing). Aucun de ces mécanismes ne remplace une procédure de récupération vérifiée.

Avant toute mise en vente, et sans créer de dépense non autorisée :

1. Définir une fréquence, une rétention, les responsables et les pertes/délais acceptables ; identifier une cible isolée et un stockage chiffré hors Git, approuvés par le propriétaire.
2. Exporter de manière contrôlée schémas, données et rôles nécessaires ; traiter séparément les objets Storage s’ils sont utilisés, ainsi que la configuration Auth et les autres éléments non couverts par le dump. Protéger les clés et les données personnelles.
3. **Restaurer réellement** en environnement isolé autorisé, vérifier intégrité, accès, commandes, historique, stock, Auth et objets concernés ; documenter le résultat et répéter l’exercice. Aucun exercice de restauration n’a été réalisé ici.
4. Employer des migrations additives et tester la compatibilité des versions de l’application et du schéma. Une restauration ancienne en production écraserait potentiellement les commandes ultérieures ; préserver, comparer et réconcilier ces écritures avant toute restauration autorisée. Un rollback sans perte ne doit pas être présumé.

Si une sauvegarde et une restauration fiables ne peuvent être mises en place à 0 USD avec les moyens approuvés, **l’ouverture reste bloquée** : aucun abonnement ou dépense n’est déduit de cette proposition.

## 8. Tests et portes de décision avant ouverture

- Tests locaux : TypeScript, lint, build, tests existants, droits et transitions ; PGlite reste une simulation.
- Tests réels dans une préproduction autorisée et fictive : Auth/MFA et révocation, RLS et accès directs Supabase/PostgREST, stock concurrent, prix et frais serveur, idempotence et retry après commit, statuts COD et historique, suivi et anti-abus, protection des données, responsive et restauration complète.
- Vérifier la chaîne GitHub → Vercel/Cloudflare et l’absence de promotion automatique non voulue. PR et revue technique, fusion, création de préproduction et déploiement sont des décisions humaines distinctes.
- Valider catalogue, devise, prix, stocks, livraison, langues, politique de confidentialité et paramètres commerciaux. Garder l’interrupteur serveur fail-closed jusqu’à toutes les validations et l’autorisation expresse d’ouverture.

## 9. Changements proposés dans cette révision

1. **Réaffirmer Cloudflare comme architecture de référence** et présenter Vercel comme comparaison conditionnelle, non comme bascule.
2. Remplacer les états et workflows élargis de la proposition historique par les transitions strictes et la correction de paiement validées par le propriétaire.
3. Retirer remboursements, retours partiels, PDF commercial et fonctions ERP/financières/marketing de la première livraison.
4. Conserver les protections de sécurité et les tests de restauration comme conditions d’ouverture, sans prétendre qu’ils sont déjà opérationnels.
5. Conserver le budget à 0 USD et réserver toute création de service, fusion, déploiement ou dépense à une validation ultérieure distincte.

## 10. Risques et questions nécessitant votre approbation

| Sujet | Risque / question ouverte |
|---|---|
| Hébergement | Confirmez-vous le maintien de Cloudflare après comparaison ? Tout éventuel passage à Vercel nécessite une décision séparée, des tests et un plan commercial compatible avec le budget. |
| Base et environnements | Autoriserez-vous plus tard l’unique projet Free de préproduction fictive ? Quelle séparation de production et quel niveau de disponibilité seront acceptables, sans présumer de dépense ? |
| Sauvegardes | Où stocker les exports chiffrés, qui les détient, quelle fréquence/rétention, quelle perte maximale et quel délai de reprise acceptez-vous ? Comment autoriser une restauration isolée sans coût ? |
| Catalogue et livraison | Quels produits, variantes, langues, devise, quantités, zones et frais sont réels et validés ? Quel mécanisme opérationnel de restitution du stock après annulation convient ? |
| Admin et protection des données | Qui sera le premier administrateur, comment récupérer le MFA et révoquer les sessions, qui peut consulter les coordonnées, quelles durée de conservation et région sont acceptables ? |
| Suivi / abus | Quel canal remet le secret au client et comment le récupérer sûrement après un timeout ? Quels seuils anti-abus et mode de reprise en panne sont acceptables ? |
| Usage commercial et légal | Vérifier conditions des fournisseurs, accès depuis la Libye, mentions et règles applicables avec les personnes compétentes. Toute facture commerciale PDF reste exclue tant que ces exigences ne sont pas confirmées. |

**Arrêt à cette livraison documentaire.** Pas de Jour 2, compte, service, migration distante, dépense, commit, push, fusion ou déploiement. Toute action ultérieure exige votre autorisation explicite et la revue indépendante.
