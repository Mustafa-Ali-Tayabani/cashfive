# CashFive — static website

Plain HTML/CSS/JS, no build step. Files:
- index.html — markup + styles
- app.js — interactivity (menu, shop, cart, checkout, repair/sell forms, hero video)
- assets/ — images and videos
- vercel.json — long caching for assets

## Deploy on Vercel
Option A (no terminal): go to https://vercel.com/new, choose "Deploy" from a folder / drag this folder in
(or push it to a GitHub repo and import that repo). Framework preset: "Other". No build command, output directory: ./

Option B (CLI): `npm i -g vercel` then run `vercel --prod` inside this folder.

To test locally: `npx serve .` and open the printed URL.
Note: products, cart and checkout are front-end only (demo data) — not yet connected to WooCommerce.
