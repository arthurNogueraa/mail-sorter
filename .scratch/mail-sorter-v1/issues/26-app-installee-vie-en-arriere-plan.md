# 26: App installée : vie en arrière-plan

**What to build:** L'app installée trie en arrière-plan, fenêtre fermée, et prévient l'utilisateur. Référence : PRD §3.7.

**Blocked by:** 18 « Alertes, webhook et résumé quotidien », 25 « App installée : coquille Tauri et sidecar »

**Status:** ready-for-agent

- [ ] Fermer la fenêtre laisse l'app dans la barre de menus / zone de notification (message la première fois)
- [ ] Menu de l'icône : état et dernier Passage, Pause globale, Trier maintenant, Ouvrir, Quitter ; icône en alerte si problème
- [ ] Lancement à l'ouverture de session proposé à l'activation de la première Boîte, réglable ensuite
- [ ] Notifications système pour les alertes et le résumé quotidien
- [ ] Après une veille, un Passage de reprise a lieu
