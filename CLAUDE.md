# Ma Bibliothèque — notes pour Claude Code

## Qui et comment
- Ib : médecin et mère, prépare le Résidanat (Algérie, oct. 2027). **Débutante en programmation** → explique simplement, **en arabe**, concise, **honnête sur ce qui est testé ou non**. Interface en **français** (arabe RTL disponible).
- Ib travaille depuis son **téléphone Android** (pas d'ordinateur) : étapes simples, pas de commandes à copier-coller.
- **Application indépendante** : Ib a demandé qu'elle n'ait **aucun lien avec StudyFlow** (autre dépôt). Ne pas les mélanger.
- But : rassembler ses résumés (PDF, images), notes écrites, notes vocales, liens, fichiers et vidéos.

## Règles
1. **Rien n'est supprimé sans confirmation** (carte de confirmation + « Annuler »). Pas de `alert`/`confirm`/`prompt`.
2. Ne retire aucune fonctionnalité sans le dire.
3. Thème **clair rose pastel**, lisible sur 360 px, français LTR et arabe RTL. Tout texte via `tt('français','arabe')`.
4. **Ne casse jamais les données** : IndexedDB `bib_v1` (tables `items`, `blobs`, `thumbs`) + `localStorage bib_set`. Nouveau champ = valeur par défaut, anciennes fiches doivent continuer à marcher. Changer la structure = augmenter la version d'IndexedDB avec migration.
5. Dépôt public : jamais de clé secrète.

## Code (dossier plat, publié par GitHub Pages : https://ibtissemkhames-hue.github.io/ma-bibliotheque/)
- Structure (étape « design ») : **matières** (dossiers sans parent) → 9 sous-dossiers créés automatiquement (`sys` : images, resumes, cours, audios, examens, liens, videos, notes, fav) → fichiers. Dossiers imbriqués à volonté. `fav` = dossier virtuel (favoris de la matière). Listes virtuelles `k:pdf|k:img|k:file`. 14 matières créées au premier lancement (`SET.seeded`).
- Données : `items` ont `folder` et `fav` ; `folders` {id,parent,name,emoji,color,img,sys,order,at} ; image d'un dossier dans `thumbs` clé `f_<id>`. Anciennes fiches sans dossier → rangées par `ensureStructure()` selon `subj`.
- Navigation : onglets `home, etudes, fav, prof` ; dossier ouvert `U.folder` + pile `FSTACK` (history) ; `SKIPPOP` compte les retours provoqués par le code.
- Images de l'illustration (maquette d'Ib) : pas encore fournies → emojis + dossiers dessinés en CSS. Si Ib envoie les images, les ajouter (et à `FILES` de `sw.js`).
- `index.html` (structure + CSS), `app.js` (toute la logique, une IIFE, sans bibliothèque sauf pdf.js), `sw.js` (hors-ligne), `manifest.webmanifest`, icônes.
- **À chaque modification : augmenter `VERSION` dans `sw.js`** (`bib-v1` → `bib-v2`…). `sw.js` ne supprime que les caches `bib-…` (même domaine github.io que d'autres apps).
- `pdfjs/` : pdf.js 4.10.38 (build legacy, licence Apache 2.0), chargé seulement à l'ouverture d'un PDF.
- Clics : un seul gestionnaire sur `[data-act]`. Fenêtres `sheet()/closeSheet()`, visionneuse `openViewer()`, pile retour Android `pushLayer/popLayer` (history).
- Fichiers seulement dans le téléphone : pas de synchronisation ni sauvegarde pour l'instant.

## Avancement
- Fait : fichiers PDF/images/autres + visionneuse ; phase 1 du design (matières, dossiers imbriqués, couleur/icône/image de dossier, déplacer, favoris, recherche globale, onglets, profil).
- Fait (phase 2) : « Ouverts récemment » (`op`), reprise à la dernière page d'un PDF (`pg`), visionneuse comme la maquette (pages ‹ n/N › + zoom en bas, ⬇ et ⋮ en haut).
- Fait (phase 3) : notes `kind:'note'` {title,text,checks[{t,d}],color,up} éditées en post-it (`openNote/drawNote/closeNote`, enregistrement auto en sortant) ; liens `kind:'link'` {url} (`linkSheet/openLink`, miniature YouTube i.ytimg.com) ; partage Android vers l'app (`share_target` du manifeste → `handleShareIn`). Pas encore : image dans une note.
- Fait (phase 4) : notes vocales `kind:'audio'` {dur,pos,memo} : enregistreur `openRecorder/startRec/stopRec/saveRec` (MediaRecorder webm/opus, jamais perdu : retour = sauvegarde auto, « Jeter » avec confirmation), lecteur `openAudio` (±15 s, vitesse, reprise à la dernière position, note écrite avec horodatage). Les anciens fichiers audio `kind:'file'` sont reconnus par `isAudio()`.
- Fait (phase 5) : vidéos `kind:'video'` (aperçu = image à 1 s, lecteur = `openAudio` avec <video>, plein écran) ; liens YouTube lus dans l'app (`openYt`, youtube-nocookie) + bouton « Ouvrir dans YouTube » ; « Mes vidéos » = vidéos + liens YouTube ; ajout dans une matière → sous-dossier selon le type.
- Fait (phase 6) : sauvegarde `.zip` sans compression (écrit/lu par `makeZip/readZip`, sans bibliothèque) : `bibliotheque.json` {app:'ma-bibliotheque', v:1, folders, items} + `fichiers/<id>` + `dossiers/<id>.jpg`. Tout ou une matière ; limite 4 Go (pas de zip64). Restaurer = AJOUTER seulement (ids déjà présents ignorés, dossiers de même nom/parent/sys fusionnés, champs en liste blanche `ITEM_FIELDS/FOLDER_FIELDS` : y ajouter tout nouveau champ !). Rappel sur l'accueil si pas de sauvegarde depuis 14 jours (`SET.lastBackup`).
- Fait (phase 7) : écran de sous-dossier comme la maquette (`subFolderView` : bannière aux couleurs de la matière, titre 2 lignes, puces avec icônes SVG `ico()`, recherche « dans ce dossier » `#fq` + tri `SET.sort` new/old/az/size via `sortSheet/setSort`) ; lignes `.row.r2` (bande de couleur, grande miniature, pastille du type, étoile `favQ`, ⋮) ; bouton + à la couleur du dossier (`body.infold`).
- Fait (phase 8) : images dans une note : `note.imgs = [clés]`, chaque image dans la table `blobs` sous sa clé `ni_…` (réduite à 2000 px si > 1,5 Mo). Retirer = toast « Annuler », effacement réel à l’enregistrement ; suppression de la note / du dossier, sauvegarde (`fichiers/ni_…`), restauration et partage gèrent ces images (`noteImgs()`).
- Fait (phase 9) : appui long (550 ms, `pointerdown` + `lpTarget`) sur une ligne `.row.r2` ou une tuile de dossier (pas une matière) = `moveSheet` ; un doigt qui bouge annule ; le clic qui suit est bloqué (`LPDONE`) ; menu contextuel du navigateur bloqué sur ces éléments.
- Fait (phase 10) : PDF net : pages dessinées à la densité réelle de l’écran (jusqu’à ×4, plafond `PDF_MAXPX` = 12 Mpx par page) ; zoom à deux doigts maison (`touch-action: pan-x pan-y` sur `#vbody`, aperçu CSS `scale` puis `pdfZoomTo` redessine net en gardant le point sous les doigts, 1 à 4) ; l’ancienne image reste affichée jusqu’à la nouvelle ; pages loin de l’écran libérées (mémoire).
- À faire / idées : synchronisation en ligne (non demandée).

## Tester honnêtement
- `python3 -m http.server`, Playwright + Chromium (360×640). Tout est testé **sur ordinateur seulement**, jamais sur le téléphone d'Ib : le dire. Incertain sur téléphone : bouton retour Android, partage, gros fichiers.
- Après chaque lot : expliquer en arabe ce qui change, ce qui est testé, comment mettre à jour (fusionner → attendre 1-2 min → fermer et rouvrir l'app 2 fois).
