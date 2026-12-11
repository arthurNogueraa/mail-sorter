# 06: UI de base et accès Docker

**What to build:** Le binaire sert l'UI React. En Docker, le premier démarrage affiche un code de configuration à usage unique dans les logs, exigé pour créer le compte admin ; ensuite l'UI est protégée par login. Référence : PRD §3.6, ticket de carte « Premier lancement et accès à l'UI ».

**Blocked by:** 03 « Secrets chiffrés et clé maîtresse »

**Status:** ready-for-agent

- [ ] L'UI est embarquée dans le binaire et servie à la racine
- [ ] Sans compte admin, l'UI demande le code de configuration affiché dans les logs avant de créer le compte
- [ ] Mot de passe haché en Argon2id ; session par cookie HttpOnly/SameSite de 30 jours glissants ; cookie Secure derrière un proxy HTTPS déclaré de confiance
- [ ] Limitation des tentatives de connexion
- [ ] TOTP activable et désactivable dans les réglages
- [ ] `mail-sorter reset-admin --data-dir …` affiche un nouveau code et réinitialise mot de passe et 2FA sans toucher aux autres données
- [ ] Avertissement visible en cas d'accès HTTP hors localhost
- [ ] Test Playwright du parcours code → compte → login
