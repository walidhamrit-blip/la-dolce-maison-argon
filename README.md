# La Dolce Maison — boutique et administration

Vitrine React (EN/AR) d'une maison de parfum à Tripoli, et — progressivement — un back-office local permettant au propriétaire de gérer la boutique sans modifier le code.

> **État actuel : Phase 1 terminée.** Le back-office n'est pas encore utilisable : il n'existe que le socle serveur et la base locale. **Les commandes et paiements restent désactivés.** Le catalogue affiché est une démonstration non validée commercialement. Voir [docs/BACKOFFICE-02-PHASE-1-RAPPORT.md](docs/BACKOFFICE-02-PHASE-1-RAPPORT.md).

## Démarrage

Prérequis : Node 22+ et npm.

```bash
npm ci --ignore-scripts

# 1. Configuration locale (une seule fois)
cp .env.example .env
#    puis renseigner APP_SECRET avec la sortie de :
npm run secret

# 2. Base locale + données de démonstration
npm run db:migrate
npm run db:seed

# 3. Lancer la boutique et le serveur d'administration
npm run dev:all
```

- Boutique : http://localhost:5173
- Administration (API système) : http://localhost:8787/api/health

`npm run dev` lance uniquement la boutique ; `npm run dev:server` uniquement le serveur.

## Commandes

| Commande | Effet |
|---|---|
| `npm run dev` | Boutique Vite (proxy `/api` vers le serveur local) |
| `npm run dev:server` | Serveur d'administration local |
| `npm run dev:all` | Les deux ensemble |
| `npm run build` | Build de production |
| `npm run lint` | ESLint |
| `npm test` | Tests unitaires et API |
| `npm run typecheck:server` | TypeScript strict du serveur |
| `npm run db:migrate` / `db:seed` / `db:stats` | Base locale |
| `npm run backup` | Sauvegarde locale vérifiée |
| `npm run secret` | Génère un secret local |

## Structure

```
src/            boutique React (design existant, inchangé)
server/         serveur d'administration local (Phase 1)
  migrations/   schéma SQL local, versionné
  http/         routeur, sécurité, validation, limitation de débit
  repositories/ réglages, audit append-only
  services/     sauvegarde
  cli/          migrations, démonstration, sauvegarde, état
tests/          tests unitaires et API (node --test)
docs/           audit, plan, rapports de phase
data/           base locale et sauvegardes — ignoré par Git, jamais versionné
```

## Sécurité et bonnes pratiques

- **Ne jamais versionner** `.env`, `data/` ou une sauvegarde : le `.gitignore` les ignore.
- `APP_SECRET` doit contenir au moins 32 caractères ; le serveur refuse de démarrer sinon.
- L'API n'est accessible que sous `/api/` ; elle n'expose jamais d'écriture sans authentification (prévue en Phase 2).
- Toute donnée du catalogue actuel est une **démonstration** : prix, produits, avis et images ne sont pas validés.

## Feuille de route

| Phase | Objet | État |
|---|---|---|
| 0 | Audit et plan | Terminée |
| 1 | Fondations locales, base, socle serveur | **Terminée** |
| 2 | Authentification, rôles, journal d'audit | À venir |
| 3 | Administration du catalogue | À venir |
| 4 | Commandes et clients | À venir |
| 5 | Apparence et contenus bilingues | À venir |
| 6 | Informations commerciales et livraison | À venir |
| 7 | Sauvegardes, recette, documentation | À venir |

Détail complet : [docs/BACKOFFICE-01-AUDIT-ET-PLAN.md](docs/BACKOFFICE-01-AUDIT-ET-PLAN.md).
