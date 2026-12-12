> **Mise à jour Mission 10 — sans stock :** ce document conserve ses constats et propositions historiques. Toutes les prescriptions de gestion, vérification, disponibilité calculée, réservation, décrément ou restitution de stock sont remplacées par la décision propriétaire : aucun module ni contrôle de stock en V1. Voir [MISSION-10-SANS-STOCK.md](MISSION-10-SANS-STOCK.md). Les autres protections restent à appliquer.

# Jour 1 — préparation locale Cloudflare et Supabase

> Cette description initiale est complétée et, concernant les droits de stock et les transitions, remplacée par `docs/CORRECTIONS-JOUR-1.md`. La migration est toujours locale et le checkout reste désactivé.

**Aucune vente, aucun déploiement et aucune application de migration distante ne sont autorisés ou réalisés par cette étape.** Le checkout reste désactivé et le frontend utilise toujours les données historiques non vérifiées.

## Périmètre

- `wrangler.jsonc` prépare les assets Vite et route `/api` et `/api/*` vers `worker/index.ts`. Les routes API répondent toutes 503 sans cache ; il n'existe encore aucune API métier. `workers_dev: false` et `preview_urls: false` ne constituent pas une protection contre un déploiement explicite. Aucun script de déploiement ou intégration Git n'a été ajouté.
- `supabase/migrations/202612090001_initial_schema.sql` est une proposition non appliquée à Supabase. Elle ne contient ni compte, ni produit, ni zone, ni commande. Ne pas l'appliquer à un projet existant sans identification, sauvegarde, revue et autorisation.
- Les tables publiques ont RLS, et les privilèges par défaut possibles sont explicitement révoqués. Seul le catalogue actif est public. Les commandes et l'historique sont lisibles par un membre administrateur actif avec un jeton `aal2` ; les empreintes ne sont pas exposées à l'administrateur client. Les rôles client ne peuvent rien écrire au Jour 1. La première inscription administrateur et MFA restent à concevoir ; aucune identité n'a été créée.
- Le schéma distingue états de commande et paiement, interdit la suppression des commandes et la modification de leurs instantanés, et enregistre les changements de statut dans la même transaction. La protection par triggers et RLS ne remplace pas le contrôle des droits des propriétaires et rôles privilégiés de la base.
- Les colonnes d'empreinte et leurs contraintes préparent le suivi et l'idempotence, et le stock est contraint à être non négatif. **Ce ne sont pas des fonctionnalités opérationnelles.**

## Contrôles locaux reproductibles

Avec Node 22 et les dépendances installées à partir du lockfile :

- `npm test` exécute des tests SQL avec PGlite en mémoire et des données fictives. Les rôles et `auth.uid()`/`auth.jwt()` sont des simulations locales ; ces tests ne prouvent pas le comportement d'un projet Supabase réel.
- `npm run lint`, `npm run typecheck:worker` et `npm run build` vérifient le code présent.
- `npm audit --audit-level=high` ne signalait aucune vulnérabilité au moment de la vérification après mise à jour compatible du lockfile (notamment React Router 7.18.7 et Vite 7.3.8). Ce résultat dépend des avis connus au moment du contrôle et n'est pas une garantie de sécurité.
- Les routes ont été vérifiées avec Wrangler en mode local, sans création de service : `/` et les assets, puis `/api`, `/api/` et `/api/orders` en GET et POST ainsi qu'en navigation. L'API doit rester 503 JSON avec `Cache-Control: no-store`.

## Obligatoire avant toute préproduction ou vente

1. Validation du propriétaire et revue indépendante avant le Jour 2, toute création de service, modification de compte, migration ou preview ; aucune fusion ou déploiement de production par l'agent.
2. Construire une API avec validation d'authentification et contrôle de révocation, permissions administrateur/MFA, protections anti-abus et secrets uniquement côté serveur. `service_role` contourne RLS : la vérification côté Worker reste obligatoire.
3. Implémenter et tester une transaction atomique de commande : relecture prix et zones configurées, vérification et décrément conditionnel du stock, validation de chaque ligne et du total, clé d'idempotence et empreinte de la requête. Un conflit avec une requête différente ne doit pas créer une seconde commande. Aucun calcul de commande n'est implémenté ici.
4. Générer un code de suivi imprévisible, vérifier son empreinte côté serveur et ne retourner que les champs minimaux après contrôle ; éviter les codes dans les logs et appliquer une limitation d'abus partagée. Aucune route de suivi n'est implémentée ici.
5. Définir et tester les transitions de statut et l'identité de l'administrateur à l'origine des changements. `changed_by` peut être nul pour un appel privilégié sans contexte utilisateur ; il ne faut pas le présenter comme un audit d'identité complet.
6. Implémenter un interrupteur serveur fail-closed : ventes désactivées tant que les paramètres commerciaux ne sont pas validés. La présence de la configuration Workers ne signifie pas que le commerce est prêt.
7. Tester la migration et les politiques sur une véritable préproduction Supabase autorisée, y compris le comportement du rôle privilégié et les accès directs PostgREST ; PGlite n'en est pas une preuve.
8. Confirmer produits, prix, devise, stock et livraison sans inventer de données. Vérifier les sauvegardes par une restauration complète et tester le retour arrière sans perte de commandes avant ouverture.

Aucun PDF serveur, service externe, donnée réelle, facture fiscale ou fonctionnalité ERP n'est ajouté.
