# 06: UI de base et accès Docker

**What to build:** Le binaire sert l'UI React. En Docker, le premier démarrage affiche un code de configuration à usage unique dans les logs, exigé pour créer le compte admin ; ensuite l'UI est protégée par login. Référence : PRD §3.6, ticket de carte « Premier lancement et accès à l'UI ».

**Blocked by:** 03 « Secrets chiffrés et clé maîtresse »

**Status:** done

- [x] L'UI est embarquée dans le binaire et servie à la racine
- [x] Sans compte admin, l'UI demande le code de configuration affiché dans les logs avant de créer le compte
- [x] Mot de passe haché en Argon2id ; session par cookie HttpOnly/SameSite de 30 jours glissants ; cookie Secure derrière un proxy HTTPS déclaré de confiance
- [x] Limitation des tentatives de connexion
- [x] TOTP activable et désactivable dans les réglages
- [x] `mail-sorter reset-admin --data-dir …` affiche un nouveau code et réinitialise mot de passe et 2FA sans toucher aux autres données
- [x] Avertissement visible en cas d'accès HTTP hors localhost
- [x] Test Playwright du parcours code → compte → login

## Comments

2026-12-11 : implémenté en TDD sur 4 seams validés : API d'authentification en mémoire, TOTP (RFC 6238), binaire de bout en bout, Playwright.
- **UI** : React servi par le **bundler HTML de Bun**, embarqué dans le binaire. C'est un écart validé par rapport à « React + Vite » dans la spec : pas d'étape Vite. Écrans : premier lancement (code et mot de passe), connexion (avec TOTP si actif), tableau de bord minimal, Sécurité (activation et désactivation de la 2FA, proxy de confiance), bandeau d'alerte en HTTP hors localhost. Thème clair et sombre.
- **Code de configuration** : `XXXX-XXXX-XXXX`, haché dans `_app_meta`. **Un nouveau code est émis à chaque démarrage tant qu'aucun compte n'existe**, et l'ancien n'est plus valable. Il est affiché dans les logs, encadré.
- **Compte et sessions** :
  - mot de passe d'au moins 12 caractères, haché par `Bun.password` en Argon2id ;
  - jeton de session aléatoire, stocké haché dans la table `sessions` ;
  - cookie `ms_session` en `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age` de 30 jours, glissant à chaque usage ;
  - `Secure` seulement en HTTPS ou derrière un proxy déclaré de confiance (réglage `security.trustProxy`). Les en-têtes `X-Forwarded-*` sont ignorés tant que le proxy n'est pas déclaré.
- **Protection de l'API** : toutes les routes `/api/*` exigent une session, sauf `health`, `auth/status`, `auth/setup` et `auth/login`. Une route inconnue répond 401 aux anonymes et 404 une fois connecté.
- **Limitation** : 5 échecs en 15 minutes, comptés par client (par IP derrière un proxy de confiance), donnent 429 avec `Retry-After`. Elle s'applique à la connexion et au code de configuration.
- **TOTP** : implémentation maison conforme aux vecteurs de la RFC 6238, avec une tolérance de ±1 pas. Secret proposé, activé après confirmation d'un code, exigé à la connexion. La désactivation demande le mot de passe. Les secrets sont dans le coffre.
- **`reset-admin`** : supprime le compte, les sessions et la 2FA, puis affiche un nouveau code. Fournisseurs et Boîtes sont conservés (testé sur le binaire). Si le serveur tourne déjà, ce code est valable tout de suite ; s'il redémarre, c'est le code affiché au démarrage qui compte.
- **Vérifications** : 106 tests `bun test` et 1 parcours Playwright (code → compte → déconnexion → connexion → rechargement), plus `verify-docker.sh`, qui vérifie aussi l'UI et le code dans les logs. Job CI `e2e` ajouté. Biome et `tsc` OK.
- **Écarts TDD** : la durée glissante (codée au cycle 2) et l'UI (écrite avant le test Playwright) n'ont pas eu de phase rouge. Pour Playwright, une mutation volontaire de l'UI a confirmé que le test échoue bien.
