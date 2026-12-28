# FreshSense AI — Development Setup

The development frontend is **React + TypeScript + Vite** at
`http://localhost:5173`. Vite proxies relative `/api/...` requests to the
**Python FastAPI + SQLAlchemy** backend at `http://127.0.0.1:8000`.

## 1. Prepare a development database copy

Run this once from the repository root in PowerShell. Do not point FastAPI at
`data/freshsense.sqlite`.

```powershell
Copy-Item .\data\freshsense.sqlite .\data\freshsense-dev.sqlite
```

The development copy is ignored by Git.

## 2. Start FastAPI

In a PowerShell terminal from the repository root:

```powershell
$env:FRESHSENSE_DB_PATH = (Resolve-Path .\data\freshsense-dev.sqlite).Path
.\backend\.venv\Scripts\python.exe -m uvicorn main:app --app-dir .\backend --host 127.0.0.1 --port 8000 --reload
```

The database path is set explicitly for this process. Interactive API docs are
available at `http://127.0.0.1:8000/docs`.

## 3. Start the React frontend

In a second terminal from the repository root:

```powershell
npm run dev
```

Open `http://localhost:5173`. The Vite server uses strict port binding and will
report a conflict if port `5173` is occupied instead of selecting another port.
FastAPI likewise reports an error if its configured port `8000` is occupied.

## 4. Production hosting

FastAPI serves the React single-page application from the generated `dist`
directory, including client-side routes, while continuing to serve `/api/...`.
It serves no files from the repository root, backend directory, or `data`
directory. Build the frontend before starting FastAPI for production:

```powershell
npm run build
$env:FRESHSENSE_DB_PATH = 'C:\path\to\the\deployment.sqlite'
$env:APP_URL = 'https://your-public-hostname'
$env:NODE_ENV = 'production'
.\backend\.venv\Scripts\python.exe -m uvicorn main:app --app-dir .\backend --host 127.0.0.1 --port 8000
```

Put a TLS reverse proxy in front of Uvicorn for public deployment. Set
`APP_URL` to the exact public origin and `FRESHSENSE_DB_PATH` to the intended
deployment database; do not point it at either local development database.
FastAPI returns API-style 404 responses for unknown `/api/...` paths.

For local development, continue using the separate Vite and FastAPI commands
above. `npm run dev` starts only Vite.

## Machine-learning integration points

No custom ML models are falsely presented as trained. Replace the stubs inside
`backend/app/ml/placeholders.py` once you have trained weights:

- **Grocery Photo Detection**: Ultralytics YOLOv8 (`YOLO_MODEL_PATH`)
- **Food Waste Risk Prediction**: scikit-learn pipeline (`WASTE_MODEL_PATH`)
- **Meal Calorie Estimation**: PyTorch segmentation/regressor (`CALORIE_MODEL_PATH`)
- **Produce Freshness Detection**: PyTorch MobileNetV3/ResNet CNN (`FRESHNESS_MODEL_PATH`)
