# Little Green Man

Browser platformer (Canvas 2D + Three.js 3D). Play it at the deployed URL on desktop or phone.

## Develop
```
npm install
npm run dev       # local dev server with hot reload
npm run build     # production build -> dist/
npm run preview   # serve the production build locally
```
Source lives in `src/` (ES modules, `three` from npm); static files (icon, manifest, future models/audio) in `public/`.
Pushes to `main` are built and deployed by `.github/workflows/deploy.yml` (GitHub Pages, source: GitHub Actions).
`ios/` is the separate native Swift port.
