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
- `index.html` (structure + CSS), `app.js` (toute la logique, une IIFE, sans bibliothèque sauf pdf.js), `sw.js` (hors-ligne), `manifest.webmanifest`, icônes.
- **À chaque modification : augmenter `VERSION` dans `sw.js`** (`bib-v1` → `bib-v2`…). `sw.js` ne supprime que les caches `bib-…` (même domaine github.io que d'autres apps).
- `pdfjs/` : pdf.js 4.10.38 (build legacy, licence Apache 2.0), chargé seulement à l'ouverture d'un PDF.
- Clics : un seul gestionnaire sur `[data-act]`. Fenêtres `sheet()/closeSheet()`, visionneuse `openViewer()`, pile retour Android `pushLayer/popLayer` (history).
- Fichiers seulement dans le téléphone : pas de synchronisation ni sauvegarde pour l'instant.

## Avancement
- Étape 1 faite : PDF, images, autres fichiers (ajout, matière, recherche, filtres, visionneuse PDF/image, partager/télécharger, suppression avec confirmation + Annuler).
- À faire : 2) notes écrites + liens ; 3) notes vocales ; 4) vidéos (de préférence en lien) ; puis sauvegarde/export.

## Tester honnêtement
- `python3 -m http.server`, Playwright + Chromium (360×640). Tout est testé **sur ordinateur seulement**, jamais sur le téléphone d'Ib : le dire. Incertain sur téléphone : bouton retour Android, partage, gros fichiers.
- Après chaque lot : expliquer en arabe ce qui change, ce qui est testé, comment mettre à jour (fusionner → attendre 1-2 min → fermer et rouvrir l'app 2 fois).
