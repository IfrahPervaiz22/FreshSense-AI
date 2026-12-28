# FreshSense AI

FreshSense AI is a React + TypeScript frontend served during development by Vite,
with a Python FastAPI backend and SQLite database.

## Development

Install the frontend dependencies with `npm install`. Follow
[README_SETUP.md](README_SETUP.md) to create/use a separate development database
copy and start FastAPI and Vite. The frontend calls relative `/api/...` routes;
Vite proxies those requests to FastAPI.

## Gemini configuration

If Gemini features are enabled, set `GEMINI_API_KEY` in the FastAPI process
environment (or in the backend's server-side `.env` file). Do not use a `VITE_`
prefix or place the key in frontend code.

## Production

Build the frontend with `npm run build`, then run FastAPI as documented in
[README_SETUP.md](README_SETUP.md). FastAPI serves only the generated `dist`
frontend and API routes; deploy it behind HTTPS for production use.
