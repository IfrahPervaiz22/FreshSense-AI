# FreshSense AI — Development Setup

The development frontend is **React + TypeScript + Vite** at
`http://localhost:5173`. Vite proxies relative `/api/...` requests to the
**Python FastAPI + SQLAlchemy** backend at `http://127.0.0.1:8000`.
Express remains available as a legacy server and is not removed.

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

## 4. Legacy Express server

The existing Express server remains available with `npm run dev:express`
(port `3000`). It is not used by the Vite-to-FastAPI development setup. Do not
configure Express and FastAPI to write to the same SQLite file.

## Machine-learning integration points

No custom ML models are falsely presented as trained. Replace the stubs inside
`backend/app/ml/placeholders.py` once you have trained weights:

- **Grocery Photo Detection**: Ultralytics YOLOv8 (`YOLO_MODEL_PATH`)
- **Food Waste Risk Prediction**: scikit-learn pipeline (`WASTE_MODEL_PATH`)
- **Meal Calorie Estimation**: PyTorch segmentation/regressor (`CALORIE_MODEL_PATH`)
- **Produce Freshness Detection**: PyTorch MobileNetV3/ResNet CNN (`FRESHNESS_MODEL_PATH`)
