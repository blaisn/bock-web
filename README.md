# Bock — version web

Gestion du tournoi annuel de lancer de bouchons : saison à la ronde (3 de 5), séries éliminatoires (grande finale 4 de 7) et consolation. Il s'agit de la reprise du logiciel MS Access `Bock_win v22`, avec les 38 tournois importés.

- **Site statique** (TypeScript + Vite, sans framework) hébergé dans un bucket S3.
- **Un poste de saisie** (le PC) : les données vivent dans son navigateur et sont publiées dans le bucket (`bock.json`).
- **Téléphones en lecture seule** : ils relisent `bock.json` toutes les 30 secondes.
- **Sans wifi** : le PC continue de fonctionner (service worker + stockage local). La publication reprend d'elle-même au retour du réseau.

## Développement

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # moteur + validation contre l'historique Access
npm run build      # dist/
```

`npm test` recalcule les classements des 38 tournois et les compare aux valeurs calculées par Access (`data-import/access-valeurs.json`). Les seuls écarts tolérés sont documentés dans `test/historique.test.ts`.

## Structure

| Dossier | Contenu |
| --- | --- |
| `src/engine/` | Moteur sans interface : fiches, bris d'égalité, classement, meilleur et pire rang, tableau éliminatoire, règles de pointage |
| `src/ui/` | Pages et formulaires |
| `src/store.ts` | Stockage local, lecture de `bock.json`, publication S3 (signature AWS v4 via `aws4fetch`) |
| `data-import/` | Données exportées d'Access (`bock.json`) et valeurs de référence pour les tests |
| `public/bock.json` | Données initiales, déployées une seule fois |
| `aws/` | Politiques IAM et bucket, configuration CORS |
| `src/engine/notifications.ts` | Ce qui a changé au classement entre deux publications : messages des notifications |
| `lambda/` | Fonction Lambda des notifications : abonnements (DynamoDB) et envoi Web Push |

## Les fichiers `bock.json`

Il existe quatre copies des données, chacune avec un rôle précis.

| Copie | Rôle | Qui l'écrit |
| --- | --- | --- |
| `data-import/bock.json` | **Référence de la conversion Access.** Utilisée seulement par les tests, avec `access-valeurs.json`. | Le script d'export, une fois. L'application ne l'écrit jamais. |
| `public/bock.json` | **Données de départ du site.** Copie identique de `data-import/bock.json`, copiée dans `dist/` au build. | Personne, sauf pour réinitialiser l'historique. |
| `bock.json` dans le bucket | **Copie officielle partagée**, lue par les téléphones toutes les 30 secondes. | `npm run deploy -- --avec-donnees` (premier déploiement), puis le PC de saisie à chaque publication. |
| Stockage du navigateur (`localStorage`, clé `bock.donnees`) | **Copie de travail du poste de saisie.** C'est elle qui fait foi. | Chaque saisie sur le PC. Elle est publiée ensuite vers le bucket. |

À noter :

- **Conversion intacte** : c'est `data-import/bock.json`. Une seule retouche y a été faite à la main : les champions inscrits (`championsInscrits`) de 4 tournois (1987, 1989, 1990, 2025), pour reproduire ce qu'Access affichait. La source vraiment brute reste le fichier `.mdb`.
- **Le stockage du navigateur est propre à chaque adresse** (protocole + domaine + port). L'adresse https du bucket, `http://localhost:5173` et `http://localhost:4173` ont chacune leur copie, indépendante des autres.
- **Premier lancement du mode saisie** : la copie de travail est initialisée à partir du `bock.json` servi par l'adresse courante.

### En localhost

| Commande | Fichier lu par l'application |
| --- | --- |
| `npm run dev` (port 5173) | `public/bock.json` |
| `npm run preview` (port 4173) | `dist/bock.json`, copié de `public/` au build |

- **En lecture seule**, l'application lit ce fichier local, donc l'historique Access, et non les résultats du bucket.
- **En mode saisie**, elle en fait une copie dans le stockage de localhost et ne travaille ensuite qu'avec cette copie. Les changements restent en localhost.

> ⚠️ Si vous entrez les clés S3 dans les Réglages de localhost, la publication enverra cette copie de test dans le vrai bucket et **écrasera les résultats officiels**. En développement, laissez les Réglages S3 vides, ou décochez « Publier automatiquement ».

Pour travailler en développement avec les vraies données : sur le PC de saisie, ⚙ Réglages → « Télécharger une sauvegarde », puis en localhost, ⚙ Réglages → « Restaurer une sauvegarde ».

Le service worker (mode hors ligne) n'est pas actif en localhost : il est désinscrit automatiquement, pour éviter de servir une ancienne version en cache entre deux builds. Le mode hors ligne se teste sur le site déployé en https.

### Circuit en production

```
data-import ──(copie)──► public ──(build + --avec-donnees, 1 fois)──► bucket
                                                                        │
                    PC de saisie (localStorage) ◄──(1er lancement)──────┘
                              │
                              └──(publication à chaque saisie)──► bucket ──► téléphones
```

Les déploiements suivants (`npm run deploy`, sans `--avec-donnees`) n'envoient jamais `bock.json` : les résultats publiés par le PC ne sont pas touchés.

## Règles reprises d'Access

- **Classement de saison** : la règle se choisit **par tournoi** (Réglages du tournoi → « Règle de classement »). Les tournois importés d'Access gardent la leur ; un nouveau tournoi reprend celle du précédent.
  1. **MG, MP, PP, PC, fiche relative** (Access) : victoires, défaites, points pour, points contre, fiche relative, blanchissages, supplémentaires, puis matchs à vie entre les joueurs encore à égalité (cote, puis %).
  2. **MG, MP, différentiel, PP, PC, fiche relative** (Access) : idem, avec le différentiel (PP − PC) avant les points pour.
  3. **MG, MP, fiche relative, PP, PC** : victoires, défaites, fiche relative du tournoi (cote, puis %), points pour, points contre, fiche relative à vie (cote, puis %), blanchissages donnés (plus = mieux), puis subis (moins = mieux), et fiche à vie complète (cote, puis %). Quand une fiche relative scinde un groupe en partie, elle est recalculée entre les joueurs encore à égalité, comme le fait l'UEFA. Avec cette règle, les rangs possibles et les statuts C / s / X ne reposent que sur les victoires et défaites, pour être toujours vrais.

  Dans toutes les règles, les matchs à vie entre joueurs à égalité ignorent les absences de confrontation : sans aucun match entre eux, valeurs neutres (.500), puis ordre d'inscription. Un **rang forcé** peut remplacer le rang calculé.
- **Statuts** : C = champion assuré, s = assuré des séries, X = éliminé. Ils sont calculés à partir des fiches minimale et maximale encore possibles.
- **Séries** : tableau de placement 1-8, 4-5, 2-7, 3-6. Il est complété jusqu'à la puissance de 2 suivante, avec des laissez-passer quand il manque des joueurs. Le dernier match est la **Finale**.
- **Consolation** : même tableau pour les joueurs classés après les séries. S'il y a moins de deux joueurs, il n'y a pas de consolation.
- **Pointages** : `max` contre 0 à `max-1`, ou `max+1` contre `max` (supplémentaire). Un 0-0 efface le match.

## Intégrité des données

Les contraintes de la base Access (clés primaires, index uniques, relations) sont reprises dans `src/engine/integrite.ts` :

| Access | Version web |
| --- | --- |
| Clés primaires joueurs et tournois | Identifiants uniques |
| `idx_TournoiJoueur` | Une seule inscription par joueur et par tournoi |
| Participations → Joueurs, Tournois | Le joueur et le tournoi doivent exister |
| Matchs → Participations | Gagnant et perdant inscrits au tournoi |
| `idx_Unicité` | Un seul match par paire de joueurs (ronde) |
| `idx_Éliminatoire` | Un seul match par position du tableau |
| `ValideScore` (VBA) | Pointage valide, blanchissage et supplémentaire cohérents |

La vérification s'applique à quatre endroits :
- **chaque modification** : c'est une transaction, et une modification qui viole une contrainte est annulée avec la liste des problèmes ;
- **le chargement** de `bock.json` ;
- **la restauration** d'une sauvegarde, qui est refusée si le fichier est incohérent ;
- **chaque publication**, qui est bloquée si les données sont incohérentes.

Règles de suppression :
- **Joueur** : seulement s'il n'a joué aucun match. Ses inscriptions sans match sont retirées avec lui.
- **Tournoi** : seulement s'il n'a aucun match. Il faut d'abord supprimer ses matchs, depuis la fenêtre de saisie ou l'onglet Matchs.
- **Participant** : il ne peut pas être décoché s'il a joué au moins un match dans le tournoi.
- **Match des séries ou de la consolation** : il ne peut pas être supprimé ni modifié si le match suivant du tableau est déjà joué.

Le calcul du CAS et les données qui le servaient (poids, volume, alcool) n'ont pas été repris.

## Divisions

Des divisions (essentiellement géographiques) peuvent être définies dans ⚙ Réglages (poste de saisie). Chaque **participation** d'un joueur à un tournoi peut être associée à une division : un joueur peut donc changer de division au fil des ans.

- **Affectation** : l'outil « Affecter un joueur à une division » des Réglages s'applique à toutes les participations d'un joueur sur une période de tournois, ce qui est pratique pour l'historique. La division se modifie aussi tournoi par tournoi dans la fenêtre des participants, et un nouveau tournoi reprend la dernière division de chaque joueur.
- **Onglet Divisions** : la liste des divisions et leurs stats, puis la fiche d'une division (fiche à vie, tartes, évolution, tournoi par tournoi, joueurs).
- **Convention** : la fiche d'une division additionne celles de ses joueurs. Un match entre deux joueurs d'une même division compte pour une victoire et une défaite de la division.
- **Intégrité** : le nom d'une division est unique, et une division utilisée ne peut pas être supprimée.

## Mise en ligne sur S3

1. **Créer le bucket**, par exemple dans `ca-central-1`, puis le configurer pour une lecture publique **par politique** :
   ```bash
   scripts/configurer-bucket.sh NOM-DU-BUCKET
   ```
   Le script garde les ACL publiques bloquées, désactive les ACL (« propriétaire du bucket appliqué ») et applique `aws/politique-bucket.json`. N'utilisez pas les ACL (« Rendre public ») : une ACL est attachée à un objet, et chaque publication ou déploiement remplace l'objet par un nouveau, privé. La politique, elle, couvre tous les objets, présents et futurs.
2. **Ajouter le CORS** (`aws/cors.json`). Il n'est requis que si le site est servi depuis une autre adresse que `https://NOM-DU-BUCKET.s3.REGION.amazonaws.com`, par exemple le point de terminaison « website » ou CloudFront.
3. **Premier déploiement**, qui envoie aussi les données historiques. Le nom du bucket se lit dans le fichier `.env` (non versionné) :
   ```bash
   cp .env.example .env          # puis y inscrire S3_BUCKET=nom-du-bucket
   npm run deploy -- --avec-donnees
   ```
   Pour les déploiements suivants, simplement `npm run deploy` : sans `--avec-donnees`, sinon les résultats publiés par le PC seraient écrasés. Le script (`scripts/deployer.mjs`) fait le build, envoie `dist/` avec l'AWS CLI et affiche l'adresse du site. Il exige Node 20.6 ou plus récent (option `--env-file`).
4. **Adresse à utiliser** : `https://NOM-DU-BUCKET.s3.REGION.amazonaws.com/index.html`. Elle est en HTTPS, ce qui est nécessaire au fonctionnement hors ligne, et c'est la même origine que la publication, donc aucun CORS n'est requis.
5. **Clé de publication** : créer un utilisateur IAM avec la seule politique `aws/politique-publication.json` (`s3:PutObject` sur `bock.json`), puis générer une clé d'accès.
6. **Sur le PC de saisie** : ouvrir le site, aller dans ⚙ Réglages, cliquer « Activer le mode saisie », puis entrer le bucket, la région et la clé. Cliquer « Enregistrer et publier ».

La clé IAM est conservée dans le navigateur du PC seulement. Comme sa seule permission est d'écrire `bock.json`, une fuite ne permettrait, au pire, que de remplacer les résultats. Téléchargez une sauvegarde de temps en temps (⚙ Réglages → « Télécharger une sauvegarde »).

## Notifications

Un téléphone peut suivre un ou plusieurs joueurs. Il reçoit une notification quand le **rang**, le **rang possible** (minimal et maximal) ou le **statut** (C, s, x) d'un joueur suivi change, en saison et dans les séries jouées à la ronde. Une seule notification par joueur reste affichée : la nouvelle remplace la précédente.

**Fonctionnement**

```
Téléphone ──(abonner : joueurs suivis)──► Lambda ──► DynamoDB
PC ──(publication)──► S3
PC ──(messages déjà rédigés, x-bock-secret)──► Lambda ──(Web Push)──► téléphones qui suivent ces joueurs
```

- **Les règles sont dans l'application** : le PC compare la version publiée précédente de `bock.json` avec la nouvelle (`src/engine/notifications.ts`, testé avec Vitest). Il rédige les messages, puis les envoie à la Lambda.
- **La Lambda ne fait qu'enregistrer et pousser.** Elle a trois routes : `/abonner`, `/desabonner` et `/notifier`. La route `/notifier` exige le secret.
- **Après une saisie hors ligne**, la publication suivante compare avec la dernière version publiée : un seul résumé part, pas une notification par match.

**Mise en place** (une fois, avec l'AWS CLI à jour et `S3_BUCKET` dans `.env`)

```bash
npm run notifications:configurer   # table, rôle, fonction, URL publique ; écrit VITE_NOTIF_URL et VITE_VAPID_PUBLIC dans .env
npm run deploy                     # le site embarque l'adresse de la Lambda et la clé publique
```

Le script affiche un **secret**. Sur le PC de saisie, inscrivez-le dans ⚙ Réglages → Notifications, puis utilisez « Envoyer un test à tous les abonnés ». Le script se relance sans risque : il réutilise les clés VAPID et le secret existants. Si le code de la fonction change, `npm run deploy:lambda` suffit.

**Sur les téléphones** : ⚙ Réglages → Notifications, cocher les joueurs, puis « Activer les notifications ».
- **Android (Chrome)** : rien d'autre à faire.
- **iPhone** : il faut iOS 16.4 ou plus récent, et ajouter d'abord le site à l'écran d'accueil (Safari → Partager → « Sur l'écran d'accueil »), puis l'ouvrir depuis son icône. La page l'explique quand elle est ouverte dans Safari.

**Sécurité et coûts**
- **Clé privée VAPID et secret** : ils ne sont que dans la Lambda, et le secret est aussi dans le navigateur du PC.
- **`/abonner`** : public, puisque les téléphones n'ont pas de clé. La route valide tout ce qu'elle reçoit, et la Lambda ne garde que l'abonnement et les numéros des joueurs suivis.
- **Abonnements expirés** : ils sont effacés au premier envoi refusé.
- **Coûts** : quelques centaines d'appels par année restent dans l'offre gratuite de Lambda et de DynamoDB.

## Le soir du tournoi

- **PC** : ouvrir le site au moins une fois avant de perdre le réseau, pour que le service worker le mette en cache. Toute la saisie se fait ensuite sur le PC.
- **Téléphones** : ouvrir l'adresse du site. La pastille en haut à droite indique l'heure de la dernière mise à jour.
- **Sans réseau du tout** : le PC fonctionne normalement. La pastille indique « hors ligne » et la publication se fait au retour du réseau, ou par le bouton « Publier ».
- **Copie 100 % locale** (ex. `npm run preview` sur le PC) : c'est une autre adresse, donc un autre stockage. Transférez les données avec « Télécharger une sauvegarde » puis « Restaurer une sauvegarde ».
