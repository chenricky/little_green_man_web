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
Deployed on Vercel from `main` (auto-detects Vite: `npm run build` -> `dist/`).
`ios/` is the separate native Swift port.
