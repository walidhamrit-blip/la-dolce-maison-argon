> **Mise à jour Mission 10 — sans stock :** ce document conserve ses constats et propositions historiques. Toutes les prescriptions de gestion, vérification, disponibilité calculée, réservation, décrément ou restitution de stock sont remplacées par la décision propriétaire : aucun module ni contrôle de stock en V1. Voir [MISSION-10-SANS-STOCK.md](MISSION-10-SANS-STOCK.md). Les autres protections restent à appliquer.

# État du chantier — phase initiale uniquement

Cette branche ne constitue pas une boutique en ligne et ne doit pas être utilisée pour vendre. Elle ne crée aucun compte, commande, facture, service ou base de données.

## Modifications de cette phase

- Audit et proposition d'architecture : voir [AUDIT-INITIAL.md](AUDIT-INITIAL.md).
- Désactivation du checkout, de l'inscription newsletter et de la réservation fictifs : ils ne prétendent plus réussir sans service. Le panier et les favoris démarrent vides et restent en mémoire uniquement.
- Retrait des scripts de capture, télémétrie et édition intégrés au HTML en raison des risques de confidentialité ; les outils d'édition/capture associés ne sont plus disponibles sur ce site.
- Retrait de l'affichage de coordonnées non validées et d'une offre de livraison arbitraire, mention de Tripoli en Libye et bandeau de démonstration. Les données de catalogue préexistantes restent intactes, mais tout le contenu commercial doit être vérifié.
- Protection contre l'ajout accidentel des fichiers d'environnement et artefacts ; correction des quatre erreurs initiales de lint.

## Développement et déploiement

Node 22 et npm : `npm ci --ignore-scripts`, puis `npm run dev` ; `npm run build` et `npm run lint` pour les contrôles existants. Aucune variable d'environnement ou migration n'est ajoutée par cette phase. `vercel.json` est inchangé. Les futurs services, leurs variables secrètes et migrations restent à définir et ne sont pas configurés. Ne pas activer de vente ou publier en production en l'état. La création d'une PR peut déclencher une prévisualisation Vercel selon la configuration extérieure au dépôt.

## Reste obligatoire

Backend et PostgreSQL durables, authentification et permissions serveur, stocks et transactions COD, suivi privé, factures PDF en arabe, administration complète, textes et paramètres persistants, stockage et protection des images, limitations d'abus, sauvegardes/restauration et tous les tests fonctionnels et de sécurité demandés restent à construire. Les informations commerciales, les zones et tarifs de livraison, les règles de facturation et les langues doivent être confirmés. Le contenu hérité (y compris avis, histoire, offres, prix, produits et images) est non vérifié. Le site n'est pas prêt pour la vente.

## Contrôles après modification

`npx tsc -b --pretty false`, `npm run lint` et `npm run build` exécutés avec succès. Le dépôt ne possède pas de script de test. Aucun test réel d'e-commerce, de sécurité, de PDF ou de responsive n'a été exécuté ; aucun n'est déclaré réussi.
