# Métriques d'une Comparaison multi-étiquettes sur petits Jeux de données

Recherche pour le ticket [`issues/03-metriques-multi-etiquettes.md`](../issues/03-metriques-multi-etiquettes.md). Date : 2026-12-11.

## En bref

- **Métrique principale : l'exact match** (subset accuracy), soit la part des emails dont l'ensemble de Catégories prédit est *identique* à l'ensemble attendu. Le score vaut 0 ou 1 par email, ce qui permet un test apparié simple (McNemar) et un intervalle de confiance binomial. Il ne dépend pas de la Stratégie de rangement.
- **Juste à côté : l'exactitude de l'Action** (bon dossier final). On la calcule sans étiquetage en plus : l'Action attendue est la Stratégie appliquée aux Catégories attendues. C'est le chiffre qui parle le plus à l'utilisateur.
- **En détail** : micro-F1, macro-F1, Jaccard par email, Hamming loss, et un tableau précision / rappel / F1 / support par Catégorie.
- **Pour déclarer un gagnant** : on compare chaque Profil au meilleur, email par email, avec un **test de McNemar en mid-p** sur l'exact match. On affiche la **différence avec son intervalle de confiance**, calculé par bootstrap apparié. Si l'intervalle contient 0, l'écran dit « pas de différence démontrée » et ne désigne pas de vainqueur.
- **Taille conseillée** : 100 emails au minimum, 200 à 300 de préférence. En dessous de 50, les résultats sont affichés comme « indicatifs ».
- **Variance des LLM** : la température 0 ne garantit pas le déterminisme. Il faut évaluer avec la température de production et proposer en option K passes (3 par exemple) en affichant un taux de stabilité. On moyenne les passes *par email* et on ne les mélange jamais en N×K observations.

---

## 1. Quelles métriques, et ce qu'elles mesurent

Notations : un email *i* a un ensemble attendu Y_i et un ensemble prédit Ŷ_i. *q* est le nombre de Catégories.

| Métrique | Définition | Granularité | Source |
|---|---|---|---|
| **Exact match / subset accuracy** | part des emails avec Ŷ_i = Y_i | email, 0/1 | scikit-learn `accuracy_score` : « If the entire set of predicted labels for a sample strictly match with the true set of labels, then the subset accuracy is 1.0; otherwise it is 0.0 » [SK] ; Zhang & Zhou §II-B [ZZ] |
| **Hamming loss** | part des couples (email, Catégorie) mal prédits, c'est-à-dire \|Ŷ_i Δ Y_i\| / q en moyenne | couple email×Catégorie | [SK] §3.4.4.8 ; [ZZ] |
| **Jaccard par email** (`average='samples'`) | \|Y ∩ Ŷ\| / \|Y ∪ Ŷ\| en moyenne sur les emails (= « Accuracy_exam » chez Zhang & Zhou) | email, score dans [0, 1] | [SK] §3.4.4.10 ; [ZZ] |
| **Précision / rappel / F1 par Catégorie** | une matrice 2×2 (VN, FP, FN, VP) par Catégorie | Catégorie | `multilabel_confusion_matrix` [SK-MCM] |
| **Micro-F1** | on additionne VP/FP/FN de toutes les Catégories, puis on calcule F1 | chaque couple email×Catégorie pèse pareil | [SK] §3.4.4.1 |
| **Macro-F1** | moyenne arithmétique des F1 par Catégorie | chaque Catégorie pèse pareil | [SK] §3.4.4.1 |

Points des sources qui comptent pour le choix :

- **L'exact match est sévère.** Il « tends to be overly strict especially when the size of label space (i.e. q) is large » [ZZ §II-B]. Pour mail-sorter, les Catégories sont peu nombreuses (une dizaine) et la plupart des emails en ont une ou deux, donc cette sévérité reste acceptable. Elle correspond même à ce qui compte : une Catégorie en trop ou en moins peut changer l'Action.
- **Aucune métrique ne suffit seule.** Un classifieur optimisé pour l'exact match peut être mauvais en Hamming loss, et inversement. Zhang & Zhou recommandent donc d'évaluer « on a broad range of metrics instead of only on the one being optimized » [ZZ §II-B3].
- **Micro et macro ne répondent pas à la même question.** Le macro « giving equal weight to each class » met en avant les Catégories rares, mais « will over-emphasize the typically low performance on an infrequent class ». Le micro « gives each sample-class pair an equal contribution » et « may be preferred in multilabel settings » [SK §3.4.4.1]. Zhang & Zhou le résument ainsi : macro et micro supposent des « equal weights » pour les labels et pour les exemples respectivement [ZZ].
- **Hamming loss et micro-accuracy sont complémentaires** : Accuracy_micro + hloss = 1 [ZZ]. Afficher les deux serait redondant.
- **Cas des Catégories absentes.** Si une Catégorie n'a aucun exemple ni aucune prédiction, sa précision ou son rappel ne sont pas définis. scikit-learn prend 0 par convention (`zero_division`) [SK §3.4.4.9]. Avec quelques dizaines d'emails, ce cas arrivera : le macro-F1 doit ignorer ces Catégories et l'écran doit l'indiquer, sinon il est tiré vers le bas artificiellement.

### Pourquoi l'exact match comme métrique principale

1. **On peut le tester proprement.** Chaque email donne un résultat juste ou faux, et deux Profils évalués sur les mêmes emails forment des paires. C'est le cadre du test de McNemar (§2). Pour le micro-F1 ou le macro-F1, il faut passer par le bootstrap.
2. **On le comprend tout de suite** : « 82 % des emails reçoivent exactement les bonnes Catégories ».
3. **Il ne dépend pas de la Stratégie de rangement**, qui fait encore l'objet du ticket 04 et peut changer sans qu'il faille réévaluer les Profils.

Le Jaccard par email pourrait servir de métrique principale « douce » (crédit partiel). Mais son score n'est pas binaire, et il récompense un Profil qui ajoute des Catégories en trop alors que l'Action, elle, peut s'en trouver changée. Je le garde comme métrique secondaire.

## 2. Dire honnêtement si un Profil bat l'autre

### Le test : McNemar apparié, en mid-p

- **Dietterich (1998)** a comparé cinq tests pour classifieurs. Seul McNemar garde une erreur de type I acceptable quand chaque système ne peut tourner qu'une fois : « For algorithms that can be executed only once, McNemar's test is the only test with acceptable Type I error » [DIE, résumé]. Le test pour différence de deux proportions, qui suppose à tort que les deux taux sont indépendants alors qu'ils sont mesurés sur le même jeu, est déconseillé [DIE §3.2]. C'est exactement notre situation : un Profil de décision ne se ré-entraîne pas, on le fait tourner sur un Jeu de données fixe.
- Le test ne regarde que les **paires discordantes** : n01 (A juste, B faux) et n10 (A faux, B juste). Sous H0, n01 = n10. La statistique est (|n01 − n10| − 1)² / (n01 + n10) [DIE §3.1]. Les emails où A et B sont tous deux justes, ou tous deux faux, n'apportent aucune information.
- **Petits effectifs** : la version χ² est une approximation pour grands échantillons. La version exacte (binomiale) est celle par défaut dans statsmodels (`mcnemar(table, exact=True)`) [SM-MCN]. Fagerland et al. (2013) montrent que l'exact conditionnel est trop conservateur (« did not perform well for any of the considered scenarios ») et recommandent le **mid-p** : « The easy-to-calculate mid-p test is an excellent alternative to the complex exact unconditional test. Both can be recommended for use in any situation » [FAG]. Le mid-p se calcule en quelques lignes à partir de la loi binomiale (p_exact − P(X = min(n01, n10))).

Ordres de grandeur que j'ai calculés (binomiale, p = 0,5, bilatéral) pour montrer ce que « significatif » demande :

| n01 / n10 | p exact | p mid-p |
|---|---|---|
| 5 / 0 | 0,063 | **0,031** |
| 6 / 0 | **0,031** | **0,016** |
| 8 / 2 | 0,109 | 0,065 |
| 10 / 3 | 0,092 | 0,057 |
| 9 / 1 | **0,021** | **0,012** |
| 15 / 5 | **0,041** | **0,027** |
| 20 / 10 | 0,099 | 0,071 |

Conclusion : un écart de 10 contre 3 emails, qui paraît net, ne suffit pas. Il faut environ 15 contre 5, ou un écart très déséquilibré.

### L'ampleur : intervalle de confiance de la différence

Une p-valeur seule ne dit pas *de combien* un Profil est meilleur. Miller (2024), qui transpose aux évaluations de LLM les pratiques d'analyse d'expérience, recommande d'analyser les **différences appariées** email par email : « we recommend using the paired version of the standard error estimate wherever practicable » [MIL §4.1]. Il demande aussi de publier la différence, son erreur-type appariée et la corrélation entre les deux modèles [MIL §4.2]. Il rappelle que les scores de deux modèles sont « likely to be positively correlated, even across unrelated models » [MIL §4.2], et c'est cette corrélation qui donne son avantage à l'analyse appariée.

Pour les métriques qui ne sont pas une simple moyenne par email (micro-F1, macro-F1), on utilise le **bootstrap apparié** de Koehn (2004). On tire *avec remise* n emails parmi les n du Jeu de données, environ 1000 fois. À chaque tirage, on calcule la métrique pour A et pour B. Si A l'emporte dans au moins 95 % des tirages, on conclut que A est meilleur au seuil de 95 % [KOE §6]. Koehn a vérifié que ces niveaux sont bien calibrés, et même un peu prudents [KOE §7.2, table 4]. Il note aussi que 100 phrases donnent davantage de conclusions fausses, « this might be too small for a test set » [KOE §7.1]. Les mêmes tirages fournissent l'intervalle percentile 2,5 %–97,5 % de la différence.

Pour le score d'un Profil seul (exact match, exactitude de l'Action), l'intervalle binomial à utiliser est **Wilson** (ou Jeffreys) plutôt que Wald (p ± 1,96·√(p(1−p)/n)). Brown, Cai & DasGupta (2001) montrent que la couverture du Wald est « chaotique » même pour des n modérés, et recommandent Wilson ou Jeffreys pour les petits n [BCD]. statsmodels propose `proportion_confint(method="wilson")` [SM-CI].

### Regroupements (expéditeur, fil)

Les emails d'un même expéditeur ou d'un même fil se ressemblent. L'erreur-type naïve suppose des tirages indépendants et sous-estime alors l'incertitude. Miller observe des erreurs-types groupées jusqu'à environ 3 fois plus larges que les naïves [MIL §2.2]. Koehn constate la même chose avec des blocs de phrases consécutives, et conseille d'échantillonner « from different parts of a larger set » [KOE §3.3–3.4]. Ce qu'il faut faire en pratique :

- à l'import du Jeu de données, **limiter le nombre d'emails par expéditeur**, ou au moins afficher la diversité ;
- optionnellement, un **bootstrap par grappes** (on tire des domaines d'expéditeur, pas des emails). C'est l'application directe de l'idée de Miller ; il n'en parle pas sous ce nom.

### Plusieurs Profils dans une même Comparaison

Avec N Profils, faire tous les tests deux à deux multiplie les faux positifs. Le plus simple : comparer chaque Profil **au meilleur** (N − 1 tests) et appliquer une correction de Holm. Les sources lues ici ne traitent pas ce point : c'est une pratique statistique standard, que je propose sur mon propre jugement.

## 3. Taille minimale du Jeu de données

### Précision d'un score isolé (Wilson à 95 %, score observé de 80 %)

| n | intervalle | demi-largeur |
|---|---|---|
| 30 | 63 % – 90 % | ±14 pts |
| 50 | 67 % – 89 % | ±11 pts |
| 100 | 71 % – 87 % | ±8 pts |
| 200 | 74 % – 85 % | ±5,5 pts |
| 300 | 75 % – 84 % | ±4,5 pts |

(Calculé avec la formule de Wilson [BCD].)

### Puissance pour détecter un écart entre deux Profils

Miller donne la taille d'échantillon n = (z_{α/2} + z_β)² · Var(différence) / δ², où δ est l'écart minimal à détecter [MIL §5, éq. 9]. Pour un score 0/1 apparié, la différence par email vaut −1, 0 ou +1. Sa variance est alors p_d − δ², où p_d est la part d'emails discordants (dérivation de ma part). Avec α = 0,05 et une puissance de 80 % :

| part de discordants p_d | écart δ = 10 pts | écart δ = 5 pts |
|---|---|---|
| 10 % | ~71 emails | ~307 emails |
| 20 % | ~150 emails | ~621 emails |

Pour comparaison, Miller recommande au moins 1000 questions pour un benchmark public qui doit détecter des écarts de 3 points [MIL §5]. Card et al. (2020) constatent que beaucoup de comparaisons en TAL sont sous-dimensionnées. Par exemple, sur GLUE, « small test sets mean that most attempted comparisons to state of the art models will not be adequately powered » [CAR].

**Recommandation** :
- **< 50 emails** : afficher les scores, mais **aucun verdict**. Bandeau « Jeu de données trop petit : résultats indicatifs ».
- **50–100** : verdict possible seulement pour de gros écarts (≥ 10–15 pts).
- **100 minimum conseillé, 200–300 confortable** pour départager des Profils proches (5–10 pts).
- **Par Catégorie** : signaler toute Catégorie avec moins de ~10 exemples attendus (seuil de jugement, non sourcé). Sa précision et son rappel ne veulent alors presque rien dire.

## 4. Faut-il mesurer l'exactitude de l'Action ?

**Oui, en complément, sans en faire la métrique principale.**

- C'est ce que l'utilisateur ressent : l'email est-il dans le bon dossier ? Certaines erreurs d'étiquettes ne changent pas l'Action (par exemple une Catégorie secondaire ignorée par la règle de priorité), d'autres la changent du tout au tout.
- **Pas d'étiquetage en plus** : Action attendue = Stratégie de rangement (Catégories attendues). Le score est 0/1 par email, donc il se prête aux mêmes outils (Wilson, McNemar mid-p).
- **Limites** : l'exactitude de l'Action dépend de la Stratégie, encore ouverte (ticket 04). Si la Stratégie appartient à la Boîte et non au Profil, un classement de Profils fondé sur l'Action change dès qu'on modifie la Stratégie. D'où l'exact match des Catégories comme critère principal, stable, et l'Action comme second chiffre.
- Si le ticket 04 rattache la Stratégie au Profil, l'Action peut devenir le critère principal : c'est alors le Profil tout entier qui est comparé. À réexaminer quand le ticket 04 sera tranché.
- Les cas « sous le seuil de confiance / aucune Catégorie » doivent être une Action à part entière (par exemple « laisser dans INBOX »), et l'utilisateur doit pouvoir l'attendre dans le Jeu de données. Sinon l'abstention n'est jamais comptée comme juste.

## 5. Variance des LLM

### La température 0 n'est pas déterministe

- Atil et al. ont fait tourner 5 LLM « configured to be deterministic » 10 fois sur 8 tâches. Ils observent jusqu'à **15 % de variation d'accuracy** d'un run à l'autre, et **70 % d'écart** entre le meilleur et le pire résultat possible. « none of the LLMs consistently delivers repeatable accuracy across all tasks » [ATI]. Ils proposent les métriques TARr@N (accord sur la sortie brute) et TARa@N (accord sur la réponse extraite) [ATI].
- He / Thinking Machines (2025) expliquent la cause : les noyaux GPU ne sont pas invariants à la taille de batch, et celle-ci varie avec la charge du serveur. Sur 1000 complétions d'un même prompt à température 0 (Qwen3-235B), ils obtiennent **environ 80 sorties distinctes** [TM].

### Ce qu'on en tire

- **Évaluer avec la température utilisée en production.** Miller déconseille de baisser la température *dans le seul but* de réduire la variance des scores (« In neither case should the sampling temperature be adjusted for the sake of reducing variance in the scores »). Il fait une exception quand on étudie le modèle à cette température précise [MIL §3.3]. Si mail-sorter tourne à température 0 en production, on évalue à 0 ; sinon à la température du Profil. La température fait partie du Profil.
- **Plusieurs passes (K) en option.** Rééchantillonner chaque email K fois et faire la moyenne réduit la variance [MIL §3.1]. En revanche, compter les N×K réponses comme indépendantes est faux : « multiple answers to the same question would violate the assumption of independent draws » [MIL §3.1]. Il faut donc :
  - un score par email = moyenne de ses K passes (par exemple, exact match à 2/3) ;
  - un intervalle et une comparaison par **bootstrap apparié sur les emails** (McNemar demande un 0/1 : avec K > 1, on passe au bootstrap, ou à McNemar sur le vote majoritaire) ;
  - l'affichage du **taux de stabilité** par Profil : part des emails dont les K passes donnent le même ensemble de Catégories (l'équivalent de TARa@K [ATI]). Un Profil précis mais instable est un problème en production.
- **K par défaut = 1** pour limiter le coût. K = 3 est proposé, en particulier quand deux Profils finissent dans la zone « pas de différence démontrée ». Miller montre qu'en passant de K = 1 à K = 10 avec n = 198, l'écart minimal détectable tombe de 13,2 à 7,5 pts dans son exemple [MIL §5, éq. 10].
- **Mettre en cache** les réponses par (Profil, email, passe) pour qu'une Comparaison relancée ne refasse pas payer les appels.

## 6. Recommandation pour l'écran de résultats d'une Comparaison

**En-tête de la Comparaison**
- Jeu de données : n emails, nombre d'expéditeurs distincts, K passes, date.
- Bandeau d'avertissement si n < 50 (« indicatif ») ou 50 ≤ n < 100 (« seuls les gros écarts sont fiables »).

**Tableau principal (une ligne par Profil, trié par exact match)**

| Profil | Exact match (IC 95 % Wilson) | Δ vs meilleur (IC bootstrap) | p (McNemar mid-p, Holm) | Exactitude Action | Micro-F1 | Macro-F1 | Stabilité (si K > 1) | Coût / latence |
|---|---|---|---|---|---|---|---|---|

- **Verdict en une phrase**, écrit selon le résultat :
  - « **Profil A est meilleur** que B : +8 pts d'exact match [+3 ; +13], p = 0,01 » quand l'IC exclut 0 ;
  - sinon : « **Pas de différence démontrée** entre A et B sur ce Jeu de données (Δ = +4 pts [−2 ; +10]). Départager avec le coût, ou ajouter ~N emails ». N est estimé avec la formule de §3.
- Le tableau des paires discordantes (n01 / n10) s'ouvre en un clic : « A juste et B faux sur 12 emails, l'inverse sur 4 », avec un lien vers ces emails.

**Onglet « Par Catégorie »**
- Précision, rappel, F1 et **support** (nombre d'exemples attendus) pour chaque Profil, avec une alerte sur les Catégories qui ont moins de ~10 exemples.
- Indication des Catégories exclues du macro-F1 (aucun exemple ni prédiction).

**Onglet « Détails »**
- Jaccard par email, Hamming loss.
- Matrice « Action attendue × Action obtenue » (les dossiers où ça se trompe).

**Onglet « Erreurs »**
- Liste des emails mal classés : attendu / prédit / Action, filtrable par Profil et par type d'erreur (Catégorie manquante, en trop, mauvaise Action). Sur des Jeux de cette taille, lire les erreurs une par une en dit souvent plus que les chiffres.

**Règles de calcul à figer dans la spec**
- Score principal 0/1 par email = exact match des Catégories (avec K > 1 : moyenne par email).
- Test : McNemar mid-p si K = 1, bootstrap apparié (1000 tirages, graine fixe) sinon, et pour toutes les métriques F1.
- Intervalles : Wilson pour un score isolé, percentile bootstrap pour les différences.
- Plusieurs Profils : comparaison au meilleur, avec correction de Holm.

## Sources

- **[SK]** scikit-learn, *3.4 Metrics and scoring* (v1.10) : §3.4.4.1 (moyennes), §3.4.4.2 (accuracy/subset accuracy), §3.4.4.8 (Hamming), §3.4.4.9 (précision/rappel/F, `zero_division`), §3.4.4.10 (Jaccard). https://scikit-learn.org/stable/modules/model_evaluation.html
- **[SK-MCM]** scikit-learn, `multilabel_confusion_matrix`. https://scikit-learn.org/stable/modules/generated/sklearn.metrics.multilabel_confusion_matrix.html
- **[ZZ]** M.-L. Zhang, Z.-H. Zhou, « A Review on Multi-Label Learning Algorithms », *IEEE TKDE* 26(8):1819–1837, 2014, doi:10.1109/TKDE.2013.39, §II-B (métriques example-based et label-based). https://palm.seu.edu.cn/zhangml/files/TKDE'13.pdf
- **[DIE]** T. G. Dietterich, « Approximate Statistical Tests for Comparing Supervised Classification Learning Algorithms », *Neural Computation* 10(7):1895–1923, 1998, résumé, §3.1, §3.2. https://web.engr.oregonstate.edu/~tgd/publications/dietterich-approximate-statistical-tests-nc1998.pdf
- **[FAG]** M. W. Fagerland, S. Lydersen, P. Laake, « The McNemar test for binary matched-pairs data: mid-p and asymptotic are better than exact conditional », *BMC Med. Res. Methodol.* 13:91, 2013. https://pmc.ncbi.nlm.nih.gov/articles/PMC3716987/
- **[SM-MCN]** statsmodels, `statsmodels.stats.contingency_tables.mcnemar`. https://www.statsmodels.org/stable/generated/statsmodels.stats.contingency_tables.mcnemar.html
- **[SM-CI]** statsmodels, `statsmodels.stats.proportion.proportion_confint`. https://www.statsmodels.org/stable/generated/statsmodels.stats.proportion.proportion_confint.html
- **[BCD]** L. D. Brown, T. T. Cai, A. DasGupta, « Interval Estimation for a Binomial Proportion », *Statistical Science* 16(2):101–133, 2001, doi:10.1214/ss/1009213286. https://projecteuclid.org/euclid.ss/1009213286
- **[KOE]** P. Koehn, « Statistical Significance Tests for Machine Translation Evaluation », EMNLP 2004, §3.3–3.4, §6, §7. https://aclanthology.org/W04-3250.pdf
- **[MIL]** E. Miller, « Adding Error Bars to Evals: A Statistical Approach to Language Model Evaluations », arXiv:2411.00640, 2024, §2.2, §3.1, §3.3, §4.1–4.2, §5. https://arxiv.org/abs/2411.00640
- **[CAR]** D. Card et al., « With Little Power Comes Great Responsibility », EMNLP 2020. https://aclanthology.org/2020.emnlp-main.745/
- **[ATI]** B. Atil et al., « Non-Determinism of "Deterministic" LLM Settings », arXiv:2408.04667. https://arxiv.org/abs/2408.04667
- **[TM]** H. He / Thinking Machines Lab, « Defeating Nondeterminism in LLM Inference », 10 septembre 2025. https://thinkingmachines.ai/blog/defeating-nondeterminism-in-llm-inference/

### Ce qui n'a pas pu être vérifié

- La documentation de l'API Anthropic sur le non-déterminisme à température 0 : la page du paramètre `temperature` n'a pas pu être lue (seules des citations de seconde main ont été trouvées). Le point est établi par [ATI] et [TM].
- Le texte intégral de Brown, Cai & DasGupta n'a pas été lu. La recommandation Wilson/Jeffreys vient du résumé, via la notice de l'article.
- La correction de Holm, le seuil de ~10 exemples par Catégorie et la formule de variance p_d − δ² viennent de mon jugement ou de mon calcul, pas d'une source citée.
