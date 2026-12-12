# Sécurité — en-têtes et audit préparatoire

## Portée

Démonstration V1 sans stock ni commande réelle. Aucun endpoint métier n'est activé. Le schéma SQL examiné est préparatoire : cette mission ne l'applique pas et ne vérifie pas une base distante.

## En-têtes et limites de déploiement

`vercel.json` applique aux chemins servis par Vercel une CSP, HSTS (`max-age=31536000` sans `includeSubDomains`), `nosniff`, Referrer-Policy, Permissions-Policy et `X-Frame-Options: DENY`. La CSP bloque aussi l'intégration via `frame-ancestors 'none'`, les objets et les scripts externes ; elle ne contient pas `unsafe-eval`. Les feuilles et polices Google sont explicitement autorisées et les images HTTPS ou data sont admises. `style-src 'unsafe-inline'` est nécessaire aux styles dynamiques React/Framer Motion et reste une concession de sécurité. La suppression future de cette concession exige une migration et des tests visuels séparés. La liste HTTPS des images est volontairement large pour préserver les sources futures autorisées ; la restreindre après inventaire.

Les réponses JSON du Worker portent les mêmes en-têtes et restent `no-store`. Attention : avec Static Assets et `run_worker_first` limité aux routes `/api`, les pages et fichiers statiques Cloudflare ne passent pas nécessairement par le Worker. Les en-têtes Worker **ne protègent pas** ces ressources. Avant toute Preview Cloudflare, prévoir et vérifier séparément une politique d'en-têtes des assets (par exemple fichier `_headers`) et son comportement effectif ; aucune protection des assets Cloudflare n'est déclarée ici. HSTS dépend d'une réception HTTPS par le navigateur ; le header seul ne configure pas TLS ni un domaine.

## Variables et secrets

`.env.example` ne contient que deux variables vides préfixées `VITE_`. La configuration Vite expose aussi `NEXT_PUBLIC_` au bundle ; ces deux préfixes sont publics, jamais adaptés aux mots de passe, jetons privés ou `service_role`. Les données `VITE_`/`NEXT_PUBLIC_` fournies au build peuvent être visibles dans le navigateur. `.gitignore` exclut `.env`, `.env.*` sauf `.env.example`, `node_modules`, `dist`, `.wrangler` et les fichiers d'état TypeScript ; il ne garantit pas l'exclusion de tous les secrets ou copies non suivies. Un balayage par motifs ne prouve pas l'absence de tout secret ni ne remplace la revue d'historique, des environnements CI ou des accès fournisseurs. Ne jamais ajouter de secret dans une PR ou un log.

## Audit statique SQL et limites

- Le schéma `private` retire les droits à `PUBLIC`, `anon`, `authenticated` et `service_role`, puis rend `USAGE` à `authenticated`. Les fonctions `SECURITY DEFINER` étudiées utilisent `search_path = ''` et des noms qualifiés ; les fonctions de trigger sont révoquées des rôles cités.
- **Exception importante :** après révocation, `private.is_admin()` et la fonction privilégiée `private.change_order_status(...)` reçoivent explicitement `EXECUTE` pour `authenticated`. Cette dernière contrôle `is_admin()` (MFA `aal2` et appartenance active), mais il serait faux d'affirmer qu'elle est inexécutable par tous les rôles clients authentifiés. `anon` et `PUBLIC` sont révoqués dans le texte. La sécurité dépend notamment de la non-exposition du schéma et du contrôle interne. Aucun endpoint applicatif ne l'appelle actuellement. Ne pas activer ni exposer cette fonction sans revue et décision de moindre privilège.
- RLS est activée sur les tables ; politiques publiques limitées aux contenus actifs et politiques admin via `private.is_admin()`. La vue publique `catalog_variants` utilise `security_barrier`, et ses filtres explicites sont une barrière critique : le comportement effectif dépend du propriétaire et de la configuration PostgreSQL/Supabase. Les droits du `service_role` sont privilégiés et ne doivent jamais atteindre le navigateur.
- Le SQL contient des contrôles fail-closed des droits effectifs et de l'héritage, mais une lecture statique ne les a pas exécutés et ne prouve pas l'état réel. Avant toute activation, sur une préproduction Supabase distincte et explicitement autorisée, vérifier propriétaires, rôles transitifs et `SET ROLE`, grants et default privileges globaux/par propriétaire, `PUBLIC`, RLS/BYPASSRLS, vue et champs, schémas exposés via PostgREST, RPC et privilèges effectifs, JWT/MFA `aal2`, identité admin active/inactive, accès anon/authenticated/service_role et absence de fuite ou d'écriture. Tester aussi les canaux d'audit et révocation. Aucune migration ou connexion distante n'a été effectuée ici.

## Exigences avant toute future API

Authentifier côté serveur, autoriser chaque opération par rôle et ressource avec MFA pour les actions sensibles, ne jamais se fier au client, valider schémas et limites de taille, limiter fréquence et abus côté serveur, contrôler origine/CSRF selon le mode de session, prévoir journaux sans secrets, erreurs sans divulgation, surveillance et tests d'accès négatifs. Toute intégration commerciale ou mutation demeure hors V1 et requiert une autorisation et une conception distinctes.
