# OpenAccess Studio research notes

This folder contains concise, reviewable notes and the saved Ghidra overview. Large REA Evidence bundles are stored outside the Git checkout so they do not inflate ordinary clones:

- `D:\REA\rea-temp\OpenAccessStudio-research\rea-openaccess-electron-evidence.json` — REA JavaScript/Electron graph for the packaged app; 3 selected application files.
- `D:\REA\rea-temp\OpenAccessStudio-research\rea-openaccess-electron-boundaries.json` — focused REA analysis of Electron main and preload boundaries.
- `D:\REA\rea-temp\OpenAccessStudio-research\rea-release-exposure.json` — first release exposure audit, which found dependency source maps embedded in the package.
- `D:\REA\rea-temp\OpenAccessStudio-research\rea-release-exposure-final.json` — audit of the rebuilt package after source-map exclusion.
- `D:\REA\rea-temp\OpenAccessStudio-research\ghidra-datasheet-string-search.json` — fresh REA/Ghidra search against the currently installed Access executable, when complete.

See [Access and REA findings](access-analysis-notes.md) for provenance, observations, limits and implementation decisions.
