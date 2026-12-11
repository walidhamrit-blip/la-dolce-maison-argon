> **Mise à jour Mission 10 — sans stock :** ce document conserve ses constats et propositions historiques. Toutes les prescriptions de gestion, vérification, disponibilité calculée, réservation, décrément ou restitution de stock sont remplacées par la décision propriétaire : aucun module ni contrôle de stock en V1. Voir [MISSION-10-SANS-STOCK.md](MISSION-10-SANS-STOCK.md). Les autres protections restent à appliquer.

# Audit initial — La Dolce Maison

Audit effectué sur le commit `da55c32559075f35f507cefa66d83686557faad9`, avant modification du code. Marché confirmé par le propriétaire : Tripoli, Libye. LYD est une devise proposée, modifiable, et non une conversion des prix actuels.

## Périmètre et état initial

Tous les fichiers versionnés ont été inventoriés : application `src/App.tsx`, données et traductions `src/lib/data.ts`, styles, point d'entrée, HTML et scripts intégrés, configuration Vite/TypeScript/ESLint/Vercel, manifeste et verrou npm, README et ressources `public/`. Les images sont des actifs statiques ; leur provenance et leurs droits n'ont pas été vérifiés. Le README est celui du modèle Vite. `src/App.css`, `public/vite.svg` et `src/assets/react.svg` ne constituent pas une boutique supplémentaire.

- Client React 19 / TypeScript / Vite 7, Tailwind 4, Framer Motion, Lucide ; `react-router-dom` est installé mais aucun routage applicatif n'est utilisé. Pas d'API, de backend, de base de données, de migration, de service de stockage, d'authentification ou de tests dans le dépôt.
- `vercel.json` précise uniquement `npm install --ignore-scripts`. Build Vite statique standard ; aucune fonction Vercel, variable d'environnement métier ou configuration de sécurité n'est présente dans le dépôt. La configuration réelle du projet Vercel et ses variables distantes n'ont pas été inspectées.
- Catalogue : huit produits codés en dur, cinq catégories de filtre et quatre collections, images locales, notes, badges, évaluations et prix en dollars. Les variantes 50 ml sont calculées à 70 % du prix 100 ml, avec arrondi ; aucun stock ou état de disponibilité. L'exactitude commerciale de ces données et des témoignages n'est pas confirmée. Ne pas convertir les prix en LYD ni supposer qu'ils sont authentiques.
- Fonctionnalités locales : filtres/recherche, aperçu produit, choix de taille, ajout/suppression/quantité du panier, favoris, quiz, navigation, traduction et animations. Panier et favoris sont initialisés avec des articles et perdus au rechargement. Ce sont des comportements client, pas des ventes ; aucun test navigateur n'a été exécuté pendant cet audit.
- Checkout : le clic vide le panier et affiche un succès, sans formulaire client ni appel réseau. Pas de commande, de paiement, de livraison, de suivi, de facture ou de persistance. Newsletter et réservation de visite affichent également un succès sans service. Les frais gratuits à partir de 150 dollars sont codés en dur sans validation.
- Le contenu fait référence à Tripoli au Liban, à une adresse et à un téléphone/email/horaires non confirmés. Histoire, année de création, fabrication, avis, produits, prix et offres doivent être revus par le propriétaire ; ne pas les traiter comme des faits validés. Aucun champ de configuration commerciale n'existe.

## Sécurité et risques

`index.html` embarque un enregistreur rrweb chargé depuis un CDN, stockant des événements en session ; un message `arena:flush` sans contrôle d'origine retourne les données à son émetteur avec une cible `*`. Un outil d'édition du DOM reçoit également des messages sans contrôle d'origine. Ils ne doivent pas être embarqués dans une boutique qui traite des données personnelles. Une télémétrie tierce et des polices externes sont aussi chargées. Aucun mécanisme de sécurité serveur n'existe : ni contrôle de prix/stock, ni limitation des abus, ni autorisation, ni journal, ni protection des sessions ou des données. Aucune sauvegarde/restauration n'est définie. Pas de fichier `.gitignore` versionné : risque d'ajout accidentel de secrets et d'artefacts.

## Architecture proposée, non encore implémentée

Conserver l'interface Vite et la chaîne GitHub → Vercel. Ajouter des fonctions serveur Vercel et un PostgreSQL managé accessible depuis celles-ci, par exemple Supabase Postgres ; choisir un service d'identité administrateur éprouvé et un stockage contrôlé, après validation des coûts, de la région de stockage et de l'exploitation. Séparer complètement développement, préproduction et production. Les clés serveur ne doivent jamais avoir de préfixe `VITE_` ou `NEXT_PUBLIC_` ; aucune valeur réelle ne doit être versionnée.

- Tables pour paramètres, traductions/textes, catégories, produits/variantes/images, stock, zones et tarifs, commandes/lignes, événements de commande, paiement COD, utilisateurs/rôles, journal d'audit, factures immuables. Prix en unités entières appropriées à la devise et instantanés de prix, de contenu et de coordonnées à la commande/facture.
- Transaction serveur atomique : validation de la zone et du panier, prix recalculés depuis les données actives, stock réservé sous verrou, création unique avec idempotence et historique initial. Livraison non configurée ou paramètres obligatoires absents : refuser la commande. Annulation idempotente : libération unique du stock réservé ; retour : réintégration seulement après contrôle physique. Statuts de livraison et d'encaissement séparés et transitions explicites. Définir avec le propriétaire le traitement financier des retours et les permissions.
- Suivi par numéro et jeton aléatoire de forte entropie stocké haché ; accès minimisé, limité en fréquence, sans coordonnées ; jeton jamais dans des logs ni des URL susceptibles de fuite. Définir avec le propriétaire une procédure sûre de récupération du jeton. Autorisations et protection anti-CSRF côté serveur, cookies sécurisés, contrôle d'origine, throttling partagé, validation stricte et requêtes paramétrées ; audit des actions et révocation des comptes.
- PDF généré côté serveur avec moteur et police correctement compatibles avec l'arabe et RTL ; vérifier le rendu et les licences. Enregistrer un instantané et/ou PDF immuable, versionner toute correction sans réécriture silencieuse. Aucune facture définitive avant validation de l'identité commerciale, des mentions et des règles applicables. Confidentialité des fichiers et téléchargements autorisés uniquement.
- Textes séparés par langue, rendus comme texte échappé ; si du HTML est nécessaire, liste blanche stricte côté serveur et côté rendu. Images : validation du type réel, taille et contenu, noms aléatoires, stockage adapté et contrôle d'accès. Sauvegardes chiffrées, restauration régulièrement testée, rétention et accès définis par le propriétaire.
- Valeurs initiales à configurer : pays Libye, ville de référence Tripoli, devise proposée LYD modifiable. Zones, frais, adresse, contact, identifiants et mentions vides jusqu'à confirmation ; langues non figées. Étiqueter explicitement tout jeu de démonstration et ne jamais activer de vente réelle par défaut.

## Migration et décisions

Aucune base n'est visible dans le dépôt : rien ne permet d'affirmer qu'il n'existe aucune donnée hors dépôt. Avant import, sauvegarder l'existant, vérifier l'origine du catalogue et des images, rapprocher les catégories/variantes et recueillir les vrais prix, stocks et contenus. Aucun import automatique des prix en dollars comme prix LYD. Ne pas supprimer ou modifier de données distantes sans validation. Définir modalités de facturation, numérotation et obligations avec le propriétaire/conseil compétent, puis politique de livraison et devise ; aucune donnée commerciale n'est inventée.

## Vérifications initiales exécutées

En Node 22.22.3 / npm 10.9.8 : `npm ci --ignore-scripts --no-audit --no-fund` réussi ; `npx tsc -b --pretty false` réussi ; `npm run build` réussi ; `npm run lint` échoué (4 erreurs : effet React, expression inutilisée, commentaire TypeScript et bloc vide dans Vite). Aucun script de test n'est défini. Tests de commande, sécurité, persistance, PDF et responsive impossibles sur l'architecture initiale et non exécutés.

## Prochaines étapes

1. Supprimer les faux succès et le code de capture susceptible d'exposer des données ; préserver le catalogue comme contenu non vérifié.
2. Provisionner des services de développement isolés, puis implémenter et tester réellement le backend et ses autorisations, la base et les migrations non destructives.
3. Construire COD/stock, administration, suivi privé, factures et contenu dynamique ; couvrir les quatorze scénarios demandés, concurrence incluse, ainsi que mobile/desktop.
4. Compléter les paramètres réels, restaurer une sauvegarde de test, faire un audit de sécurité et une recette avant toute activation. Cette phase initiale ne constitue pas une boutique prête à vendre.
