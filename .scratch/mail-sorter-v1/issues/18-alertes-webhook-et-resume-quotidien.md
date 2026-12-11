# 18: Alertes, webhook et résumé quotidien

**What to build:** L'administrateur est prévenu des problèmes et reçoit un résumé, sans SMTP. Référence : PRD §3.5, ticket de carte « Suivi de l'activité ».

**Blocked by:** 15 « Erreurs et surcharge »

**Status:** ready-for-agent

- [ ] Bandeau et pastille d'alerte dans l'UI (Boîte en pause, Fournisseur en échec, emails abandonnés, budget)
- [ ] Webhook optionnel (JSON générique) avec bouton de test ; au plus une alerte par heure et par problème
- [ ] Résumé quotidien à 18 h (réglable), envoyé seulement s'il y a eu de l'activité : emails rangés par Catégorie et Boîte, laissés en place, coût du jour
- [ ] Logs en texte lisible, JSON avec `--log-format json`, niveau réglable ; jamais de secret ni de contenu d'email
- [ ] Tests du regroupement et du format du webhook
