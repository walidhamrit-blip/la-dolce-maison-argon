# Mission 10 — Catalogue sans gestion de stock

## Décision et périmètre

La V1 ne comporte aucun module de stock, réservation, décrément, restitution ou contrôle d'une quantité physique. L'approvisionnement est traité manuellement par le propriétaire. Une variante publiée ne devient pas inactive du fait d'un stock inconnu ou nul. Les quantités **commandées** restent distinctes : leur validation préliminaire est conservée, mais aucune création de commande n'est implémentée.

Le schéma SQL local ne contient plus `private.variant_stock`, `private.admin_stock()` ni de colonne `available` calculée dans `public.catalog_variants`. La vue conserve `security_barrier` et filtre explicitement catégories, produits et variantes actifs. Les politiques catalogue, contrôles admin/MFA, commandes, historique et vérifications des privilèges généraux restent présents. Le contrôle des rôles privilégiés vise aussi les propriétaires des objets et fonctions sensibles conservés.

Le catalogue TypeScript public ne contient pas d'état de disponibilité physique. Ses sources réelles futures doivent retourner uniquement les éléments publiés. La source actuelle reste une démonstration locale ; ses prix et tailles ne constituent pas des offres commerciales validées. Le panier est fictif, le checkout désactivé et aucune route de commande n'est créée. Le chemin `/api/admin/stock` n'est plus reconnu par le Worker et répond 404 ; l'absence de repli SPA par Vite/HTTP reste à vérifier avec les dépendances disponibles.

## Références historiques conservées

Les anciens documents d'audit et d'architecture conservent les faits et propositions de leur date. Leurs prescriptions de vérification, réservation, décrément, mouvements ou restitution de stock sont **remplacées** par la décision ci-dessus ; elles ne doivent pas guider l'implémentation future. `docs/DIFF-DURCISSEMENT-JOUR-1.diff` est un diff historique conservé intact, pas une migration à appliquer. Les références restantes dans les tests sont des assertions d'absence ou des données fictives de non-régression ; les commentaires de code mentionnent l'absence de quantité physique, pas une dépendance.

## Limites et sécurité

Le fichier SQL est une préparation locale ; son état sur une éventuelle base distante n'a pas été vérifié. S'il a déjà été appliqué quelque part, une modification locale de ce fichier ne met pas la base à jour : état, sauvegarde, dépendances et migration compatible doivent être examinés avant toute opération autorisée. Aucun projet Supabase ou service distant n'est connecté par cette mission.

La vue et les politiques de publication sont des fondations, pas une validation de commande : aucune transaction de commande n'existe. Avant l'ouverture, une future opération serveur devra vérifier la publication, les prix et frais, les quantités commandées, la devise, l'idempotence et les droits, sans vérification de stock. Les tests locaux et une éventuelle simulation SQL ne prouvent pas les droits effectifs Supabase, Auth/MFA réels, PostgREST ou les courses concurrentes.
