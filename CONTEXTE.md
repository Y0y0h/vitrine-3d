# Contexte du projet Vitrine STL (vitrine-3d)

- **Dépôt GitHub :** `Y0y0h/vitrine-3d`
- **Stack :** Application desktop Windows `.exe` via Electron (`electron-builder`, `electron-updater`) + Next.js en mode `standalone`.
- **Cache local SSD :** `%APPDATA%\vitrine-stl\cache\` (miniatures et fichiers STL).
- **Config locale multi-PC :** `config.json` (identifiants Google Drive) avec import/export JSON intégré dans l'UI.
- **Affichage :** Pleine largeur optimisée pour écran ultrawide `3440×1440` (jusqu'à 6 colonnes, `ITEMS_PER_PAGE = 48`, modale `w-[96vw] h-[94vh]`).
- **Auto-update :** GitHub Releases (`releaseType: "release"`, `latest.yml`, `.exe`, `.blockmap`).
- **Publication :** Script `.\publier.ps1 "message" [patch|minor|major]` (commit + bump version + tag + push + `npm run release`, avec `GH_TOKEN` en variable utilisateur Windows).