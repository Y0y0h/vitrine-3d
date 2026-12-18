# Contexte du projet Vitrine STL (vitrine-3d)

- **Dépôt GitHub :** `Y0y0h/vitrine-3d`
- **Stack :** Application desktop Windows `.exe` via Electron (`electron-builder`, `electron-updater`) + Next.js 15 en mode `standalone`.
- **Cache local SSD :** `%APPDATA%\vitrine-stl\cache\` (`thumbs`, `images`, `stl`/`.lys`, `json` + `library_index.json`), avec panneau de gestion (occupation disque, purge sélective, indexation & pré-cache progressif).
- **Config locale multi-PC :** `config.json` (identifiants Google Drive) avec import/export JSON intégré dans l'UI.
- **Affichage :** Pleine largeur optimisée pour écran ultrawide `3440×1440` (jusqu'à 6 colonnes, `ITEMS_PER_PAGE = 48`, modale `w-[96vw] h-[94vh]`).
- **Fonctionnalités clés (v2.2+) :**
  - Recherche globale sur toute la bibliothèque (via index SSD) + filtrage par dossier.
  - Vues **Favoris** et **Historique / Imprimés** vivantes : chemin complet dans l'arborescence, bouton **Localiser dans la vitrine**, et propagation automatique des pastilles vertes vers toute la collection.
  - Visionneuse 3D enrichie (`StlViewer`) : profils de plateau configurables (365×295 mm par défaut + Anycubic Photon + personnalisé), rotations 90° X/Y/Z, mode filaire, estimation du volume en cm³ et prise en charge `.lys`.
  - **Mode Édition scindé redimensionnable** (`DriveEditorPanel` + `/api/drive-edit`) : arborescence Google Drive live à droite avec glisser-déposer (déplacer / Ctrl+glisser copier fichier), clic droit (renommer, copier fichier, couper/coller, nouveau dossier, corbeille) et sélection multiple.
  - **Zoom grille vitrine** : `Ctrl + Molette` et boutons `- / +` (2 à 10 colonnes).
- **Slicers installés sur le PC (pour intégration future) :**
  - Anycubic Photon Workshop : `C:\Program Files\AnycubicPhotonWorkshop\AnycubicPhotonWorkshop.exe`
  - Lychee Slicer : `C:\Program Files\Lychee\LycheeSlicer.exe`
- **Auto-update :** GitHub Releases (`releaseType: "release"`, `latest.yml`, `.exe`, `.blockmap`).
- **Publication :** Script `.\publier.ps1 "message" [patch|minor|major]` (commit + bump version + tag + push + `npm run release`, avec `GH_TOKEN` en variable utilisateur Windows).
