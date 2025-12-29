# Solo Switch API (POC)

This is a minimal Playwright-backed API you can deploy on Render and connect to the Netlify static demo.

## Endpoints

- GET /health
- GET /offers/search?category=internet&postcode=3013&speed=500_50
- GET /redirect?to=<urlencoded>

## Deploy on Render (Docker, no CLI)

1. Create a GitHub repo (web UI is fine) and upload this repository content.
2. Render -> New -> Web Service -> Connect the repo.
3. Environment: Docker.
4. Root Directory: backend
5. Port: 3001 (Render will detect from EXPOSE)
6. Deploy.

After deploy, you will have a URL like:
https://solo-switch-api-xxxx.onrender.com

## Connect the Netlify demo

1. In the Netlify demo, open frontend/config.js
2. Set:
   window.SOLO_CONFIG = { apiBase: "https://YOUR-RENDER-URL", liveOffers: true }
3. Re-zip the frontend folder and drag-drop to Netlify again.

## Notes

- This is a POC scraper. Provider pages can change.
- Use official provider sites only.
