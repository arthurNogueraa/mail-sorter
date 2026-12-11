# 08: Profil de décision : classer un email

**What to build:** Un Profil de décision versionné peut classer un email : l'app construit le prompt à partir de l'arbre de Catégories et des réglages d'entrée, appelle le Fournisseur et renvoie un score par Catégorie et une justification validés. Démontrable par une commande CLI de développement sur un `.eml`. Référence : PRD §3.2, ticket de carte « Contenu d'un Profil de décision ».

**Blocked by:** 04 « Fournisseurs LLM »

**Status:** ready-for-agent

- [ ] Un Profil contient Fournisseur, modèle, modèle de repli, température, réglages d'entrée, consignes libres, arbre de Catégories (identifiants stables), seuils global et par Catégorie, option de masquage
- [ ] Toute modification crée une Version immuable
- [ ] Le modèle (et le modèle de repli) d'un Profil doit être `selectable` chez son Fournisseur (modèle de décision, ou « à tester » validé) ; sinon l'enregistrement est refusé avec un message clair
- [ ] Le corps est converti en texte, nettoyé des citations et tronqué (2 000 caractères par défaut)
- [ ] Le schéma de sortie est aplati (une propriété requise par Catégorie) ; la réponse est validée par zod et les scores bornés 0–1 côté client
- [ ] Règles de l'arbre appliquées après la réponse : feuille visée, parent en repli, enfant prioritaire sur le parent
- [ ] Le modèle de repli est utilisé si le premier échoue
- [ ] Le masquage remplace adresses, téléphones, IBAN et numéros de carte avant l'appel
- [ ] Tests avec un Fournisseur simulé, y compris réponse invalide
