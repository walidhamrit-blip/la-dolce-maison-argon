-- 005 : compteur d'échecs TOTP DÉDIÉ.
--
-- Pourquoi une migration plutôt qu'une colonne ajoutée ailleurs : la règle B1
-- exige un compteur de second facteur indépendant du compteur mot de passe
-- (`failed_password`). Réutiliser `failed_password` aurait fait qu'un utilisateur
-- qui se trompe 5 fois de code TOTP verrouillerait aussi sa connexion par mot de
-- passe, et inversement — deux politiques distinctes dans une seule colonne.
--
-- Les migrations 001 à 004 ne sont pas modifiées : cette évolution est additive.
ALTER TABLE admin_users ADD COLUMN failed_totp INTEGER NOT NULL DEFAULT 0;
