# 18: Alertes, webhook et résumé quotidien

**What to build:** L'administrateur est prévenu des problèmes et reçoit un résumé, sans SMTP. Référence : PRD §3.5, ticket de carte « Suivi de l'activité ».

**Blocked by:** 15 « Erreurs et surcharge »

**Status:** done

- [x] Bandeau et pastille d'alerte dans l'UI (Boîte en pause, Fournisseur en échec, emails abandonnés, budget)
- [x] Webhook optionnel (JSON générique) avec bouton de test ; au plus une alerte par heure et par problème
- [x] Résumé quotidien à 18 h (réglable), envoyé seulement s'il y a eu de l'activité : emails rangés par Catégorie et Boîte, laissés en place, coût du jour
- [x] Logs en texte lisible, JSON avec `--log-format json`, niveau réglable ; jamais de secret ni de contenu d'email
- [x] Tests du regroupement et du format du webhook

## Comments

- Problèmes suivis : Boîte en pause, échecs passagers d'affilée (serveur IMAP ou Fournisseur), emails abandonnés, budget à 80 % ou atteint, clé d'API à ressaisir. Chacun a une **clé stable** (`mailbox-paused:3`, `budget-warning:2`…) qui sert au regroupement.
- UI : bandeau au-dessus de chaque écran (premier problème + nombre d'autres, lien « Voir »), pastille sur « À surveiller », et liste complète en tête de cet écran. Rafraîchi toutes les 30 s et à chaque changement d'écran.
- Webhook : JSON générique `{ type, app, sentAt, …, text }`. `type` vaut `alert`, `daily-summary` ou `test`, et `text` est prêt à afficher pour les messageries et automatisations. L'URL est rangée dans le **coffre** (elle contient souvent un jeton) : seule son origine est affichée. Seuls http et https sont acceptés, avec un délai de 10 s et aucune redirection suivie.
- Regroupement : table `alert_notifications`, au plus un envoi par heure et par problème. Le délai court **même si l'envoi échoue**, pour ne pas marteler un webhook en panne toutes les 15 s.
- Résumé quotidien (18 h par défaut, réglable, désactivable) : envoyé une fois par jour après l'heure réglée, dans le fuseau réglé, seulement s'il y a eu de l'activité (décisions ou coût). Il donne, par Boîte, les emails rangés et leurs Catégories, laissés en place, simulés et en échec, plus le coût du jour.
- Tâches de fond (`background()`, à chaque tick) : maintenance, alertes et résumé. Elles ne se chevauchent jamais.
- Logs : texte lisible par défaut, JSON (une ligne par entrée) avec `--log-format json`, y compris les messages de démarrage. Le niveau se règle dans « Réglages » et s'applique sans redémarrage. Filet de sécurité : les champs dont le nom évoque un secret ou un contenu d'email sont masqués. Les appelants ne passent de toute façon que des identifiants et des comptes.
- Nouvel écran « Réglages » : fuseau horaire et rétention du journal (qui n'avaient pas encore d'UI), niveau des logs, webhook (enregistrer, tester, supprimer) et résumé quotidien.
- Tests : `logger.test.ts` (formats, niveau, masquage), `launch-args`, `alerts.test.ts` (liste, URL gardée secrète, test, regroupement à l'heure, format exact du message, résumé à 18 h Europe/Paris et pas de résumé sans activité), binaire `--log-format json`, parcours Playwright `alertes.pw.ts`.
