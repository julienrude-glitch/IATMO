# Contribuer à Quel Air

Merci de votre intérêt. Un signalement précis, une question sur la méthode ou une correction de texte aident autant que du code.

Quel Air est un projet personnel, tenu sur du temps libre : une réponse peut prendre quelques jours. Le [README](README.md) explique comment le projet fonctionne et comment le lancer. Ce guide dit seulement comment proposer quelque chose.

## Signaler un problème ou proposer une idée

[Ouvrir un ticket](https://github.com/julienrude-glitch/IATMO/issues), après avoir regardé s'il existe déjà. Un compte GitHub suffit. Les tickets nommés « Surveillance : … » sont créés et fermés par une tâche automatique.

Pour un problème, indiquer :

- le jour et l'heure de l'observation, et l'heure affichée sur la carte ;
- le lieu ou la station, et le polluant choisi ;
- ce qui s'affiche et ce qui était attendu, avec une capture d'écran si possible ;
- l'appareil et le navigateur.

Les tickets sont publics : ne pas y mettre d'adresse personnelle, ni d'autre donnée privée.

Pour une valeur qui paraît fausse, comparer d'abord avec la station la plus proche, en cochant « Stations de fond » dans les options. La carte estime l'air entre les stations, et une mesure en direct peut être corrigée plus tard par l'organisme qui la publie.

**Une clé ou un mot de passe visible dans le dépôt ?** Ne pas recopier la valeur dans un ticket. Donner seulement le nom du fichier et la ligne.

## Proposer du code

1. **Ouvrir d'abord un ticket** pour tout ce qui dépasse une petite correction, surtout un changement de méthode.
2. Copier le dépôt (« Fork »), puis créer une branche partant de `main`.
3. Faire un seul changement à la fois. Un rangement de code ne change aucune valeur affichée. S'il en change une, c'est une autre proposition.
4. Lancer les tests et la recette sur son ordinateur : voir [tests/LISEZ-MOI.md](tests/LISEZ-MOI.md) et [Démarrer](README.md#démarrer-en-dix-minutes). GitHub ne les lance pas sur les propositions, seulement une fois le code sur `main`.
5. Ouvrir une « pull request » vers `main`. Dire ce qui change, pourquoi, et le résultat des tests.

Pour la page, choisir entre modifier `index.html` et modifier `src/`, comme l'explique [Modifier et publier](README.md#modifier-et-publier).

### Ce qui est demandé

- **Un bug, un test, deux commits.** Toute « pull request » qui corrige un bug contient un test, en deux commits : le premier ajoute le test, qui doit échouer ; le second corrige le bug, et le test doit réussir. On voit ainsi que le test détecte bien le bug.
- **Un changement de méthode, des chiffres.** Comparer l'erreur avant et après, sur plusieurs semaines, en retirant chaque station tour à tour. Dire aussi où le résultat est moins bon.
- **Des données ouvertes.** Donner la source et la licence de toute nouvelle donnée, et compléter l'onglet Sources ou [LICENCES-TIERCES.md](LICENCES-TIERCES.md).
- **Aucune clé, aucun mot de passe, aucune donnée personnelle**, ni dans le code, ni dans les tests, ni dans les captures.
- **Pas de nouvelle bibliothèque dans la page** sans en parler avant.
- **Une donnée absente reste absente.** Ne jamais la remplacer par zéro.

### Style

- Les textes, les commentaires et les noms sont en français.
- Le code est compact et sans outil de mise en forme automatique : suivre le style du fichier.
- Les commentaires disent pourquoi un choix a été fait, avec sa date et le résultat de l'essai s'il y en a un.
- Les textes de la page décrivent la version actuelle, sans raconter les précédentes. L'histoire va dans le [CHANGELOG](CHANGELOG.md).

### Tenir le changelog

Ajouter une ligne à la date du jour, en haut de [CHANGELOG.md](CHANGELOG.md), pour tout changement utile à un visiteur ou à un développeur. L'écrire pour quelqu'un qui ne connaît pas le code. Une faute de frappe corrigée n'y va pas.

## Droits sur le code

Le code de Quel Air n'a pas de licence pour l'instant (voir [Licences](README.md#licences)). Avant de proposer une contribution importante, demander dans le ticket comment elle pourra être utilisée.

En proposant du code ou du texte, vous confirmez en être l'auteur, ou avoir le droit de le partager, et vous acceptez qu'il soit publié et modifié dans Quel Air.
