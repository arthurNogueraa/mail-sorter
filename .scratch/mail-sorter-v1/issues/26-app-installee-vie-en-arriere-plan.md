# 26: App installée : vie en arrière-plan

**What to build:** L'app installée trie en arrière-plan, fenêtre fermée, et prévient l'utilisateur. Référence : PRD §3.7.

**Blocked by:** 18 « Alertes, webhook et résumé quotidien », 25 « App installée : coquille Tauri et sidecar »

**Status:** done

- [x] Fermer la fenêtre laisse l'app dans la barre de menus / zone de notification (message la première fois)
- [x] Menu de l'icône : état et dernier Passage, Pause globale, Trier maintenant, Ouvrir, Quitter ; icône en alerte si problème
- [x] Lancement à l'ouverture de session proposé à l'activation de la première Boîte, réglable ensuite
- [x] Notifications système pour les alertes et le résumé quotidien
- [x] Après une veille, un Passage de reprise a lieu

## Comments

- Toute la logique est dans le serveur, testée (`DesktopService`) : état du menu (dernier tri, emails rangés aujourd'hui, alerte, libellé de pause prêt à afficher), file des notifications (remises une seule fois, bornée à 50), lancement à l'ouverture de session (proposé une seule fois quand une Boîte est activée, puis réglable), message de la première fermeture, « Trier maintenant ». Ces routes n'existent qu'en mode app installée. La coquille Rust interroge toutes les 15 s, avec le jeton en en-tête, et ne fait qu'afficher et appliquer.
- Notifications : le service d'alertes (ticket 18) alimente désormais deux sorties, le webhook et la file de l'app installée, avec la même règle d'une notification par heure et par problème. Le résumé quotidien part aussi en notification courte.
- « Trier maintenant » met un Passage en file pour chaque Boîte prête, via une nouvelle méthode `Scheduler.enqueue` qui respecte la limite de Boîtes en parallèle (contrairement au Passage manuel immédiat).
- Après une veille : la règle « un seul Passage de reprise » du planificateur s'applique telle quelle (test ajouté : 3 h sans tick → un seul Passage, puis rythme normal).
- Coquille : plugins Tauri `notification` et `autostart` (LaunchAgent sous macOS). Icône de barre de menus avec une variante à pastille rouge (alerte). La fermeture de la fenêtre la masque, avec une notification la première fois. Le Dock (macOS) ou le clic gauche (Windows, Linux) la rouvrent.
- **Correctif de sûreté découvert en testant** : après une reconstruction, macOS redemande l'accès au trousseau (signature ad hoc), et le serveur attend la réponse. Si l'accès est refusé, l'ancien code se repliait sur un fichier vide : le coffre aurait cru la clé perdue et fait ressaisir tous les secrets. Désormais, l'installation retient où est sa clé (`_app_meta.key_store`), et un trousseau inaccessible alors que la clé s'y trouve **bloque le démarrage** avec un message clair (règle testée dans `chooseKeyStore`). L'écran de démarrage explique la demande d'accès.
- Tests : `desktop-life.test.ts` (menu, notifications regroupées, lancement à l'ouverture de session, message de la première fermeture, Trier maintenant, routes absentes hors app installée), veille dans `scheduler.test.ts`, `key-store-choice.test.ts`. Vérifié sur l'app construite : lancement, puis « Quitter » sans processus restant. Le parcours complet de l'icône de barre de menus (clics) fait partie de la procédure manuelle (`docs/app-installee.md`).
