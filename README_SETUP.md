# FreshSense AI — Setup Guide

This workspace runs a live full-stack preview powered by **React + TypeScript + Tailwind CSS + Recharts** and an **Express + SQLite (`sql.js`)** backend on port `3000`.

It also includes a separate **Python FastAPI + SQLAlchemy SQLite** reference backend under `/backend/` matching the requested ML architecture.

## 1. Run the Live Preview App (Node + Express + SQLite)
```bash
npm install
npm run dev
```
The SQLite database file is automatically created and persisted at `data/freshsense.sqlite`.

Environment variables (see `.env.example`):
- `GEMINI_API_KEY`: Enables the AI Kitchen Assistant chat and optional Gemini visual inspection modes.

## 2. Run the Python FastAPI Backend (`/backend`)
```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn main:app --reload --port 8000
```
Interactive OpenAPI docs will be available at `http://localhost:8000/docs`.

## 3. Machine Learning Integration Points (Untrained Placeholders)
No custom ML models are falsely presented as trained. Replace the stubs inside `backend/app/ml/placeholders.py` once you have trained weights:
- **Grocery Photo Detection**: Ultralytics YOLOv8 (`YOLO_MODEL_PATH`)
- **Food Waste Risk Prediction**: scikit-learn pipeline (`WASTE_MODEL_PATH`)
- **Meal Calorie Estimation**: PyTorch segmentation/regressor (`CALORIE_MODEL_PATH`)
- **Produce Freshness Detection**: PyTorch MobileNetV3/ResNet CNN (`FRESHNESS_MODEL_PATH`)
