# 06: File de validation

**What to build:** En mode Avec validation, chaque déplacement proposé attend dans Activité (« À valider ») ; l'utilisateur l'accepte, le refuse ou le range ailleurs, un par un ou en lot, au clavier aussi. Une notification signale les nouvelles propositions.

**Blocked by:** 05 « Trois modes de tri »

**Status:** ready-for-agent

- [ ] Les décisions proposées sont gardées sans rien déplacer, avec leur « Pourquoi »
- [ ] Accepter / refuser / ranger ailleurs, unitaire et en lot ; refuser compte comme une correction (« laisser »)
- [ ] Une proposition dont l'email a bougé entre-temps est signalée, jamais appliquée à l'aveugle
- [ ] Compteur dans la barre latérale et notification système (app installée)
- [ ] Tests serveur et e2e
