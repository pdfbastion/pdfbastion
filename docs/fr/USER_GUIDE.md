# Guide d'utilisation de PDF Bastion

[English](../USER_GUIDE.md) · **Français** · [Español](../es/USER_GUIDE.md) ·
[Deutsch](../de/USER_GUIDE.md) · [Português](../pt/USER_GUIDE.md) · [العربية](../ar/USER_GUIDE.md)

[pdfbastion.com](https://pdfbastion.com/fr) propose des outils PDF gratuits qui fonctionnent dans
votre navigateur. Ce guide explique comment utiliser chaque outil, ce qu'il ne sait pas faire, et
quoi faire en cas de problème.

## Vos fichiers restent sur votre appareil

- Vos fichiers ne sont **jamais envoyés**. Les outils fonctionnent dans votre navigateur, sur
  votre téléphone ou votre ordinateur : personne d'autre ne peut voir vos documents, pas même nous.
- Rien n'est conservé : fermez la page et tout disparaît.
- Pas de compte, pas de publicité, pas de filigrane, pas de limite quotidienne.
- Les outils reposent sur [pdfbastion](https://github.com/pdfbastion/pdfbastion), une
  bibliothèque open source qui ne fait aucune requête réseau. Vous pouvez le vérifier : ouvrez les
  outils de développement de votre navigateur, allez dans l'onglet Réseau et utilisez un outil.
  Aucun fichier n'est envoyé.

## Comment fonctionne chaque outil

1. **Ajoutez vos fichiers.** Déposez-les sur la page, collez-les (Ctrl+V ou ⌘V) ou choisissez-les
   sur votre appareil. Les outils qui prennent plusieurs fichiers acceptent aussi un dossier
   entier.
2. **Choisissez les options** proposées par l'outil et vérifiez l'aperçu.
3. **Téléchargez le résultat.** Quand un outil produit plusieurs fichiers, ils arrivent ensemble
   dans un fichier ZIP.

Si un PDF est protégé par un mot de passe, l'outil vous le demande. Chaque outil s'utilise à la
souris, au doigt ou au clavier, et le site existe en anglais, français, espagnol, allemand,
portugais et arabe.

## Organiser

### Fusionner des PDF

[Fusionner des PDF](https://pdfbastion.com/fr/merge-pdf) réunit plusieurs PDF en un seul. Chaque
page s'affiche en miniature : faites glisser fichiers et pages dans l'ordre voulu, ou déplacez-les
avec les flèches du clavier. Vous pouvez aussi faire pivoter ou supprimer des pages et ajouter des
pages blanches avant la fusion.

- Les champs de formulaire sont conservés. Les champs qui portent le même nom dans deux fichiers
  sont renommés, pour qu'aucun ne se perde.
- Un PDF protégé peut être fusionné si vous connaissez son mot de passe ; le fichier fusionné n'a
  pas de mot de passe.

### Diviser un PDF

[Diviser un PDF](https://pdfbastion.com/fr/split-pdf) découpe un PDF en plusieurs fichiers :

- **chaque page** dans son propre fichier ;
- **toutes les quelques pages**, par exemple toutes les 2 pages ;
- **des plages personnalisées**, séparées par des virgules : `1-3, 5, 8-` donne trois fichiers,
  les pages 1 à 3, la page 5, et de la page 8 à la fin.

Les pages sont copiées telles quelles : rien ne perd en qualité.

### Organiser un PDF

[Organiser un PDF](https://pdfbastion.com/fr/organize-pdf) permet de déplacer, faire pivoter et
supprimer des pages, ou d'ajouter des pages blanches, dans un ou plusieurs PDF. Sélectionnez
plusieurs pages pour les faire pivoter ou les supprimer ensemble. Vous obtenez un nouveau PDF ;
votre fichier d'origine n'est pas modifié.

### Faire pivoter un PDF

[Faire pivoter un PDF](https://pdfbastion.com/fr/rotate-pdf) tourne certaines pages, ou toutes,
vers la gauche ou la droite. La rotation est enregistrée dans le fichier : tous les lecteurs PDF
affichent les pages dans le bon sens. Le contenu de la page n'est pas redessiné et garde sa
qualité.

### Supprimer des pages

[Supprimer des pages](https://pdfbastion.com/fr/delete-pdf-pages) retire les pages que vous
sélectionnez. Elles ont vraiment disparu du nouveau fichier, elles ne sont pas masquées.

### Extraire des pages

[Extraire des pages](https://pdfbastion.com/fr/extract-pdf-pages) ne garde que les pages que vous
choisissez, dans un seul PDF ou un PDF par page. Contrairement à la division, les autres pages sont
laissées de côté.

### Comparer des PDF

[Comparer des PDF](https://pdfbastion.com/fr/compare-pdf) montre ce qui a changé entre deux versions
d'un document, page par page. Vérifiez quel fichier est l'original, inversez-les si besoin, puis
comparez. Ce qui a été supprimé est en rouge, ce qui a été ajouté est en bleu, et les mots supprimés
et ajoutés sont listés. Les pages annotées peuvent être téléchargées.

- Les métadonnées, les pièces jointes et les liens ne sont pas comparés.
- Deux scans d'une même page diffèrent toujours un peu, et les mots d'un scan ne sont listés que
  s'il a été lu par OCR.

## Convertir

### PDF en JPG et PDF en PNG

[PDF en JPG](https://pdfbastion.com/fr/pdf-to-jpg) et
[PDF en PNG](https://pdfbastion.com/fr/pdf-to-png) transforment chaque page en image. Choisissez la
qualité : **Écran** (72 DPI), **Standard** (150 DPI) pour lire à l'écran, ou **Haute** (300 DPI)
pour imprimer.

- Le **JPG** donne des fichiers plus légers, idéal pour les photos.
- Le **PNG** garde le texte et les traits parfaitement nets, avec des fichiers plus lourds.

### JPG, PNG, images et HEIC en PDF

[JPG en PDF](https://pdfbastion.com/fr/jpg-to-pdf), [PNG en PDF](https://pdfbastion.com/fr/png-to-pdf),
[Images en PDF](https://pdfbastion.com/fr/images-to-pdf) et
[HEIC en PDF](https://pdfbastion.com/fr/heic-to-pdf) placent une image par page. Mettez les images
dans l'ordre en les faisant glisser, puis choisissez :

- le **format de page** : celui de chaque image, A4 ou Lettre US ;
- l'**orientation** : automatique, portrait ou paysage ;
- la **marge** autour de l'image : aucune, petite ou grande.

Les photos JPG sont placées telles quelles dans le PDF, sans perte de qualité. Les images PNG
gardent leurs zones transparentes. Images en PDF accepte ensemble des JPG, PNG, WebP et HEIC. Le
HEIC est le format photo des iPhone et des iPad : ajoutez directement les photos, inutile de les
convertir d'abord.

### PDF en texte

[PDF en texte](https://pdfbastion.com/fr/pdf-to-text) affiche le texte de chaque page. Copiez-le
en un clic ou téléchargez-le en fichier `.txt`. Vous obtenez du texte brut dans l'ordre de
lecture, sans polices, mise en page ni images.

Un document scanné est une photo de la page : il ne contient pas de texte à extraire. Utilisez [OCR
PDF](#ocr-pdf) pour le lire.

### OCR PDF

[OCR PDF](https://pdfbastion.com/fr/ocr-pdf) lit le texte des pages scannées (OCR veut dire
reconnaissance de texte).

1. Choisissez la **langue du document** : français, anglais, espagnol, allemand, portugais ou arabe.
2. Choisissez le résultat : un **PDF avec texte**, qui garde le même aspect mais dont le texte peut
   être cherché et copié, ou un **fichier texte**.
3. Vérifiez les noms, les nombres et les dates : des mots peuvent être mal lus.

- Les pages imprimées et nettes sont bien lues. Les mauvais scans, les petits caractères, les
  tableaux et les photos donnent plus d'erreurs, et l'arabe aussi. L'écriture manuscrite n'est pas
  prise en charge.
- Les pages qui ont déjà du texte ne sont pas lues, sauf si vous cochez l'option.
- Le fichier de langue (2 Mo au plus) est téléchargé depuis pdfbastion.com au lancement. Votre
  document n'est pas envoyé.

## Modifier et signer

### Signer un PDF

[Signer un PDF](https://pdfbastion.com/fr/sign-pdf) ajoute votre signature sur une page :

1. **Tapez** votre nom, **dessinez** votre signature à la souris, au doigt ou au stylet, ou
   **importez** une image de votre signature.
2. **Placez-la** sur la page et ajustez sa taille. Vous pouvez la mettre sur une page ou sur toutes,
   et ajouter la date du jour dessous.

C'est une signature visible, comme sur papier. Ce n'est **pas** une signature électronique
certifiée : pour cela, utilisez un service de signature de confiance. Votre signature reste dans
votre navigateur et n'est pas enregistrée.

### Remplir un formulaire PDF

[Remplir un formulaire PDF](https://pdfbastion.com/fr/fill-pdf-form) trouve les champs d'un
formulaire PDF : champs de texte, cases à cocher, choix et listes. Remplissez-les, puis
choisissez :

- **Rendre les réponses définitives** : elles font alors partie de la page, comme du texte
  imprimé, et ne peuvent plus être modifiées ;
- ou garder le formulaire **modifiable**, pour le terminer plus tard.

Si l'outil ne trouve aucun champ, le PDF est un formulaire « à plat », fait pour être imprimé :
utilisez Modifier un PDF pour écrire dessus.

### Modifier un PDF

[Modifier un PDF](https://pdfbastion.com/fr/edit-pdf) ajoute des éléments par-dessus les pages : du
texte (taille et couleur au choix), des images comme un logo, des cadres, des surlignages et des
caches blancs. Placez-les et ajustez leur taille sur chaque page.

- L'outil **ne peut pas modifier le texte déjà présent dans le PDF**. Vous pouvez le recouvrir d'un
  cache blanc et écrire par-dessus.
- Un cache blanc ne fait que **masquer** ce qu'il recouvre : le contenu reste dans le fichier. Pour
  supprimer du contenu pour de bon, utilisez Caviarder un PDF.

### Filigrane PDF

[Filigrane PDF](https://pdfbastion.com/fr/watermark-pdf) écrit un texte comme CONFIDENTIEL,
BROUILLON ou COPIE sur chaque page. Choisissez sa taille, sa couleur, son opacité, sa direction (en
diagonale dans un sens ou dans l'autre, ou horizontale) et l'une des neuf positions. Placez-le
derrière le contenu pour que la page reste lisible. Le filigrane fait partie de la page : pour
empêcher qu'on le retire, utilisez aussi Protéger un PDF.

### Numéroter les pages

[Numéroter les pages](https://pdfbastion.com/fr/add-page-numbers) ajoute un numéro sur chaque page.
Choisissez :

- le **format** : `1`, `1 / 12` ou `- 1 -` ;
- la **position** : en haut ou en bas, à gauche, au centre ou à droite ;
- la **taille** et le **premier numéro**, par exemple pour faire suite à un autre document ;
- **Pas de numéro sur la première page**, pour une page de garde.

## Sécurité

### Protéger un PDF

[Protéger un PDF](https://pdfbastion.com/fr/protect-pdf) ajoute un mot de passe avec un
chiffrement AES-256, le plus fort qu'offrent les PDF. Tapez deux fois le mot de passe, puis
choisissez ce que les lecteurs peuvent faire : imprimer, copier le texte et les images, modifier.

- **Gardez le mot de passe en lieu sûr.** Personne ne peut ouvrir le fichier sans lui, et personne
  ne peut le retrouver pour vous, pas même nous.
- La plupart des lecteurs PDF respectent les restrictions d'impression, de copie et de
  modification, mais certains logiciels les ignorent. Le mot de passe, lui, protège toujours le
  fichier.

### Déverrouiller un PDF

[Déverrouiller un PDF](https://pdfbastion.com/fr/unlock-pdf) retire le mot de passe d'un PDF que
vous pouvez ouvrir. Tapez son mot de passe et vous obtenez une copie sans mot de passe ; l'original
garde le sien. L'outil **a besoin du bon mot de passe** : il ne devine ni ne contourne aucun mot de
passe.

### Caviarder un PDF

[Caviarder un PDF](https://pdfbastion.com/fr/redact-pdf) supprime des informations sensibles **pour
de bon**. Choisissez ce qu'il faut retirer :

- des **mots ou expressions**, un par ligne : chaque occurrence est supprimée ;
- des **données personnelles** : adresses e-mail, numéros de téléphone, numéros de compte bancaire
  (IBAN), numéros de carte, dates de naissance, numéros de sécurité sociale, numéros SIRET et
  SIREN ;
- des **zones** que vous dessinez sur la page.

Vérifiez les cadres dans l'aperçu, puis appliquez. Le texte, les images et les dessins sous chaque
cadre sont supprimés du fichier, pas seulement recouverts, et les champs de formulaire,
commentaires, signets et métadonnées correspondants sont nettoyés aussi. Choisissez des cadres
noirs ou blancs, avec un texte facultatif comme `[CAVIARDÉ]`.

Pourquoi ne pas dessiner un rectangle noir dans un autre logiciel ? Un rectangle noir ne fait que
masquer le texte : n'importe qui peut encore le sélectionner et le copier en dessous.

- Le texte contenu dans des images (scans, photos) n'est trouvé qu'après une lecture avec [OCR
  PDF](#ocr-pdf). Vous pouvez aussi dessiner une zone dessus.
- **Relisez toujours un document caviardé avant de le partager, et gardez votre original.**

### Supprimer les métadonnées

[Supprimer les métadonnées](https://pdfbastion.com/fr/remove-pdf-metadata) retire les données
cachées avant de partager un PDF. Choisissez ce qu'il faut retirer :

| Élément               | Ce que c'est                                               |
| --------------------- | ---------------------------------------------------------- |
| Métadonnées           | Auteur, titre, logiciel, dates                             |
| Scripts               | Du JavaScript exécuté à l'ouverture                        |
| Pièces jointes        | Des fichiers stockés dans le PDF                           |
| Calques cachés        | Du contenu invisible sur la page                           |
| Actions de formulaire | Où les formulaires envoient leurs données                  |
| Liens                 | Des liens vers des sites web                               |
| Miniatures            | Des aperçus des pages stockés dans le fichier              |
| Données privées       | Des données laissées par le logiciel qui a créé le fichier |

Ce qu'affichent les pages ne change pas.

## Optimiser

### Compresser un PDF

[Compresser un PDF](https://pdfbastion.com/fr/compress-pdf) rend un PDF plus léger. Choisissez
**Légère** (meilleure qualité), **Recommandée** ou **Forte** (fichier le plus léger) ; l'outil
affiche la taille avant et après. Les images sont redimensionnées et réencodées, tandis que le
texte et les dessins restent nets. Un PDF fait uniquement de texte est souvent déjà léger : il peut
à peine diminuer.

### Réparer un PDF

[Réparer un PDF](https://pdfbastion.com/fr/repair-pdf) reconstruit la structure d'un PDF endommagé
et sauve ce qui peut encore être lu. Un fichier très endommagé ou tronqué peut perdre des pages, ou
ne pas pouvoir être enregistré du tout. Vous pouvez réparer plusieurs fichiers à la fois.

## En cas de problème

### L'outil demande un mot de passe

Le PDF est protégé. Tapez le mot de passe que vous utilisez pour l'ouvrir. S'il est refusé,
vérifiez la disposition du clavier et le verrouillage des majuscules. Sans le bon mot de passe,
aucun outil ne peut ouvrir le fichier : il n'y a aucun moyen de le contourner.

### Documents scannés

Un scan est une image de la page, pas du texte. C'est pourquoi PDF en texte n'y trouve rien, et
pourquoi Caviarder un PDF ne peut pas y trouver de mots ni de données personnelles. Passez d'abord
le scan dans [OCR PDF](#ocr-pdf), puis ouvrez le résultat dans ces outils.

L'OCR peut mal lire un mot, et Caviarder un PDF ne trouve pas un mot mal lu : relisez chaque page
après le caviardage, et dessinez des zones sur ce qui reste.

### Gros fichiers

Nous ne fixons aucune limite de taille, mais un très gros fichier demande de la mémoire à votre
appareil, et un téléphone en a moins qu'un ordinateur. Si un outil s'arrête ou si la page se
recharge :

- fermez les autres onglets et applications ;
- utilisez un ordinateur plutôt qu'un téléphone ;
- divisez d'abord le fichier, puis travaillez sur les parties ;
- pour les images, choisissez une qualité plus basse.

### La page ne fonctionne pas

Utilisez une version récente de Chrome, Edge, Firefox ou Safari, avec JavaScript activé. Certaines
extensions du navigateur peuvent bloquer les outils : essayez une fenêtre de navigation privée. Les
outils fonctionnent sur téléphone, tablette et ordinateur.

### Le résultat s'affiche différemment dans un autre logiciel

Les lecteurs PDF n'affichent pas tous les fichiers de la même façon. Si quelque chose semble
incorrect, ouvrez le fichier dans un autre lecteur, par exemple votre navigateur. Si le problème
persiste, [signalez-le](https://github.com/pdfbastion/pdfbastion/issues) avec un fichier qui le
montre et qui ne contient aucune donnée personnelle.

## Contact

Questions et suggestions : **contact@pdfbastion.com**. Ne nous envoyez jamais de document
confidentiel.
